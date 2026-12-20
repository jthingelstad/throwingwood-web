// A device no longer in use (server 42; PROTOCOL.md section 5 "release", backend/api/API.md
// "The device in use"): the api tells the pitch a device's account went to another
// device, with the account's move number. That device's players are told `elsewhere`,
// closed and left away; its observers watch on without the card; its cards with a lower
// move number are refused a player's join, and a newer one (USE HERE again) is taken.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Harness, id, start } from "./harness.mjs";
import { step } from "../../backend/pitch-server/core.mjs";
import { CARD, readCard, signCard } from "../../backend/pitch-server/card.mjs";
import { releaseOk } from "../../backend/pitch-server/src/release.mjs";
import { pitchReleaser, releaseSignature } from "../../backend/api/release.mjs";

const KEY = "test-card-key-not-a-secret";
const NOW = 1_000_000;
const ACCT = "AbCdEfGhIjKlMnOp";
const OLD = "0123456789abcdef"; // the device that was in use
const NEW = "fedcba9876543210"; // the device that took it
const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();
const card = (d, u = 1, iat = Math.floor(NOW / 1000)) =>
  signCard(
    {
      acct: ACCT,
      name: "Brave Birch",
      king: "snow",
      country: "Sweden",
      d,
      u,
      iat,
      exp: iat + CARD.ttl,
    },
    KEY,
    nodeMac,
  );
const pitch = () => new Harness({ options: { cardKey: KEY } });
const release = (h, d, u, dt = 0) => {
  h.now += dt;
  const r = step(h.state, {
    type: "release",
    acct: ACCT,
    d,
    u,
    now: h.now,
  });
  h.apply(r.effects);
  return r.effects;
};
const S = Math.floor(NOW / 1000);

test("the card carries the device, and the pitch reads it", () => {
  const r = readCard(card(OLD, 3), KEY, NOW);
  assert.equal(r.card.d, OLD);
  assert.equal(r.card.u, 3);
  // a `d` of another shape is left off, and the card stands
  const odd = signCard(
    {
      acct: ACCT,
      name: "Brave Birch",
      king: "snow",
      d: "x",
      u: -1,
      iat: S,
      exp: S + 60,
    },
    KEY,
    nodeMac,
  );
  assert.equal(readCard(odd, KEY, NOW).card.d, undefined);
  assert.equal(readCard(odd, KEY, NOW).card.u, undefined);
});

test("the released device's player is told, closed and left away; the others stay", () => {
  const h = pitch();
  h.join("web", "web", { rev: 3, card: card(OLD) });
  h.join("a", "anna", { rev: 3 });
  h.take("a");
  release(h, OLD, 2, 10_000);
  const told = h.take("web");
  assert.ok(told.some((f) => f.t === "error" && f.code === "elsewhere"));
  assert.ok(h.closed.some((e) => e.conn === "web" && e.reason === "elsewhere"));
  const m = h.state.members.get(id("web"));
  assert.ok(m, "still a member, away");
  assert.equal(m.conn, null);
  // anna was told web is away
  assert.ok(
    h.take("a").some((f) => f.t === "member" && f.member.id === id("web")),
  );
  // a second release of the same device changes nothing for anna
  release(h, OLD, 2);
  assert.deepEqual(h.take("a"), []);
});

test("another device of the account, and its newer cards, are left alone", () => {
  const h = pitch();
  h.join("phone", "phone", { rev: 3, card: card(NEW, 2) });
  h.join("web", "web", { rev: 3, card: card(OLD, 3) }, { dt: 20_000 });
  // told late of the move to 2: the web's card is from move 3 (USE HERE again)
  release(h, OLD, 2);
  assert.ok(h.state.members.get(id("web")).conn);
  assert.ok(h.state.members.get(id("phone")).conn);
  assert.equal(h.closed.length, 0);
});

test("a player's join with a card made before the release is refused; a newer one joins", () => {
  const h = pitch();
  h.join("a", "anna", { rev: 3 });
  release(h, OLD, 2, 10_000);
  const refused = h.join("web", "web", { rev: 3, card: card(OLD) });
  assert.equal(refused.t, "error");
  assert.equal(refused.code, "elsewhere");
  assert.ok(!h.state.members.has(id("web")));
  // the same device, its card from the move it made back (USE HERE), even in the
  // same second
  const back = h.join("web2", "web", { rev: 3, card: card(OLD, 3) });
  assert.equal(back.t, "joined");
  assert.equal(back.card.taken, true);
  // a guest join from that device is not refused (nothing names the account)
  assert.equal(h.join("g", "guest", { rev: 3 }).t, "joined");
});

test("releases that arrive out of order keep the highest move number (Codex on #556)", () => {
  const h = pitch();
  h.join("a", "anna", { rev: 3 });
  release(h, OLD, 4, 10_000);
  release(h, OLD, 2, 1_000);
  assert.equal(h.state.released.find((r) => r.d === OLD).u, 4);
  const refused = h.join("web", "web", { rev: 3, card: card(OLD, 3) });
  assert.equal(refused.t, "error");
  assert.equal(refused.code, "elsewhere");
  assert.equal(
    h.join("web2", "web", { rev: 3, card: card(OLD, 4) }).t,
    "joined",
  );
});

test("an observer of the released device watches on without the card", () => {
  const h = pitch();
  h.join("a", "anna", { rev: 3 });
  h.join("tv", "watcher", { rev: 3, role: "observer", card: card(OLD) });
  assert.ok(h.state.members.get(id("watcher")).card);
  release(h, OLD, 2, 10_000);
  const m = h.state.members.get(id("watcher"));
  assert.ok(m.conn, "still watching");
  assert.equal(m.card, undefined);
  assert.ok(h.take("tv").some((f) => f.code === "elsewhere"));
  // its old card on a new join as an observer is not taken
  const j = h.join("tv2", "watcher2", {
    rev: 3,
    role: "observer",
    card: card(OLD),
  });
  assert.equal(j.t, "joined");
  assert.equal(j.card.taken, false);
  assert.equal(j.card.why, "elsewhere");
});

test("a seat in a running match stays, away; the new device may not take it mid-match", () => {
  const h = pitch();
  h.join("web", "web", { rev: 3, card: card(OLD) });
  h.join("b", "bert", { rev: 3 });
  const doc = {
    teams: { A: [id("web")], B: [id("bert")] },
    started: true,
    n: 1,
    match: {
      n: 1,
      players: { A: [{ id: id("web") }], B: [{ id: id("bert") }] },
    },
  };
  h.send("web", start(h.state.doc.v, 1, { doc }));
  release(h, OLD, 2, 10_000);
  assert.ok(h.state.members.has(id("web")), "the seat's member stays");
  assert.equal(h.state.members.get(id("web")).conn, null);
  const j = h.join("phone", "phone", { rev: 3, card: card(NEW, 2) });
  assert.equal(j.t, "joined");
  assert.ok(h.state.members.has(id("web")), "never taken in a running match");
});

test("the release is remembered across a restart, for a card's hour", () => {
  const h = pitch();
  h.join("a", "anna", { rev: 3 });
  release(h, OLD, 2, 10_000);
  h.wake();
  assert.equal(
    h.join("web", "web", { rev: 3, card: card(OLD) }).code,
    "elsewhere",
  );
  // past the hour every card made before the release has run out anyway
  h.tick(CARD.ttl * 1000);
  release(h, NEW, 3);
  assert.deepEqual(
    h.state.released.map((r) => r.d),
    [NEW],
  );
});

test("POST /release is signed like /live, over its fields", async () => {
  const body = { pitch: "k7mpq2rstw", acct: ACCT, d: OLD, u: 2 };
  const at = String(NOW);
  const req = (sig, when = at) =>
    new Request("https://x/release", {
      method: "POST",
      headers: { "x-release-at": when, "x-release-signature": sig },
    });
  const good = releaseSignature(KEY, { at: NOW, ...body });
  assert.equal(await releaseOk(req(good), KEY, body, NOW), true);
  assert.equal(
    await releaseOk(req(good), KEY, { ...body, d: NEW }, NOW),
    false,
    "a signature over another device",
  );
  assert.equal(await releaseOk(req(good), null, body, NOW), false);
  assert.equal(
    await releaseOk(req(good), KEY, body, NOW + 6 * 60 * 1000),
    false,
    "too old",
  );
});

test("the api's releaser sends what the Worker checks, and never fails the call", async () => {
  const sent = [];
  const lines = [];
  const r = pitchReleaser({
    key: async () => KEY,
    now: () => NOW,
    fetch: async (url, init) => {
      sent.push({ url, init });
      return new Response(null, { status: 204 });
    },
    log: (l) => lines.push(l),
  });
  await r({ pitch: "k7mpq2rstw", acct: ACCT, d: OLD, u: 2 });
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /\/release$/);
  const body = JSON.parse(sent[0].init.body);
  assert.deepEqual(body, { pitch: "k7mpq2rstw", acct: ACCT, d: OLD, u: 2 });
  const request = new Request("https://x/release", {
    method: "POST",
    headers: sent[0].init.headers,
  });
  assert.equal(await releaseOk(request, KEY, body, NOW), true);
  // a pitch server that does not answer is a warning, not a failure
  const down = pitchReleaser({
    key: async () => KEY,
    fetch: async () => {
      throw new Error("down");
    },
    log: (l) => lines.push(l),
  });
  await down({ pitch: "k7mpq2rstw", acct: ACCT, d: OLD, u: 2 });
  assert.equal(lines.at(-1).warn, "release");
  // no key: nothing is sent
  const none = pitchReleaser({
    key: async () => null,
    fetch: async () => assert.fail(),
  });
  await none({ pitch: "k7mpq2rstw", acct: ACCT, d: OLD, u: 2 });
});
