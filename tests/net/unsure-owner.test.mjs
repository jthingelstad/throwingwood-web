// A game finished while the page does not know who is signed in (offline, or a failed account
// read): kept on the device, never sent as a guest's, and settled by the next answer
// (src/net/solo-recording.js). The tests run in the order a player's days go: nobody known,
// then signed out, then signed in.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  finishSolo,
  resendPending,
  settleGuests,
} from "../../src/net/solo-recording.js";
import {
  dropPending,
  holdPending,
  pendingRecords,
} from "../../src/game/solo-save.js";
import { resendGame } from "../../src/net/record.js";
import { profileSignedIn, setProfile } from "../../src/game/profile.js";

const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
};
const json = (body) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });
const offline = async () => {
  throw new TypeError("offline");
};
const entry = (id) => pendingRecords().find((r) => r.id === id);
const guests = () => JSON.parse(memory.get("kubb:guestGames") ?? "[]");

// `work` done with fetch answered by `reply`: the games it sent
async function sent(reply, work) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/game"))
      calls.push({
        body: JSON.parse(init.body),
        credentials: init.credentials,
      });
    return reply();
  };
  try {
    await work();
    await new Promise((r) => setTimeout(r, 20));
  } finally {
    globalThis.fetch = real;
  }
  return calls;
}
let ended = Date.now();
const finish = (id, { ref = {}, owner } = {}) =>
  finishSolo({
    id,
    record: ({ forAccount, onMessage, send }) => {
      const message = { t: "game", id: 1, g: { start: "{}", id } };
      if (forAccount) message.forAccount = forAccount;
      onMessage(message);
      return resendGame({ url: "/api", message, send });
    },
    badges: null,
    mine: true,
    owner,
    profileAsked: Promise.resolve(null),
    guest: (message) => ({ kind: "device", at: ++ended, ...ref, message }),
    release() {},
  }).kept;

test("nobody known: the game is kept, never sent without an owner, and costs no try", async () => {
  assert.equal(profileSignedIn(), null);
  const went = await sent(offline, async () => {
    const r = await finish("kubb");
    assert.deepEqual([r.ok, r.code], [false, "unsure"]);
    await finish("mode", { ref: { variant: "two", game: "mode" } });
  });
  assert.deepEqual(went, []);
  for (let i = 0; i < 3; i++)
    assert.deepEqual(await sent(offline, () => resendPending("/api")), []);
  for (const id of ["kubb", "mode"])
    assert.deepEqual([entry(id)?.unsure, entry(id)?.tries], [true, 0], id);
  assert.deepEqual(guests(), [], "nor is it called a guest's yet");
});

test("a mode game known to be an account's stays that account's when it ends offline", async () => {
  await sent(offline, () => finish("hers", { owner: "me" }));
  assert.equal(entry("hers").message.forAccount, "me");
  assert.ok(!entry("hers").unsure);
  assert.deepEqual(await sent(offline, () => resendPending("/api")), []);
  dropPending("hers");
});

test("signed out after all: Kubb's goes as a guest's, a mode's waits for a sign-in today", async () => {
  setProfile(null);
  const went = await sent(
    () => json({ ok: true }),
    () => settleGuests("/api"),
  );
  assert.deepEqual(
    went.map((c) => [c.body.g.id, c.body.forAccount, c.credentials]),
    [["kubb", undefined, "omit"]],
  );
  assert.deepEqual([entry("kubb"), entry("mode")], [undefined, undefined]);
  assert.deepEqual(
    guests()
      .map((g) => `${g.variant ?? "kubb"}:${g.message.g.id}`)
      .sort(),
    ["kubb:kubb", "two:mode"],
  );
});

test("signed in: the game goes to the account that answers", async () => {
  holdPending("off", { g: { start: "{}" } });
  setProfile({ id: "me", card: { name: "Mighty Maple", king: "day" } });
  const ids = [];
  const went = await sent(
    () => json({ ok: true, id: "aa" }),
    () =>
      resendPending("/api", "me", { onId: (id, api) => ids.push([id, api]) }),
  );
  assert.deepEqual(
    went.map((c) => [c.body.forAccount, c.credentials]),
    [["me", "same-origin"]],
  );
  assert.deepEqual(ids, [["off", "aa"]]);
  assert.equal(entry("off"), undefined);
});

test("one bound to an account whose send fails is that account's from then on", async () => {
  holdPending("bound", { g: { start: "{}" } });
  await sent(offline, () => resendPending("/api", "me"));
  assert.equal(entry("bound").message.forAccount, "me");
  assert.deepEqual(
    [entry("bound").unsure, entry("bound").tries],
    [undefined, 1],
  );
  dropPending("bound");
});

test("games waiting to learn whose they are keep within the device's room", () => {
  for (let i = 0; i < 12; i++)
    holdPending(`n${i}`, { g: { start: "{}", positions: "x" } });
  const list = pendingRecords();
  assert.deepEqual(
    list.map((r) => r.id),
    ["n4", "n5", "n6", "n7", "n8", "n9", "n10", "n11"],
  );
  assert.ok(list.every((r) => !r.message.g.positions));
});
