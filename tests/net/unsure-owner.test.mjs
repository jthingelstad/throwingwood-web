// A match against the computer finished while the page does not know who is signed in
// (offline, or a failed account read): kept on the device, never sent as a guest's, and
// settled by the next answer (src/net/solo-recording.js). The tests run in the order a
// player's days go: nobody known, then signed out, then signed in.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as recording from "../../src/net/solo-recording.js";
import * as saves from "../../src/game/solo-save.js";
import { resendGame } from "../../src/net/record.js";
import { profileSignedIn, setProfile } from "../../src/game/profile.js";

const { finishSolo, resendPending } = recording;
const { dropPending, pendingRecords } = saves;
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
const finish = (id) =>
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
    profileAsked: Promise.resolve(null),
    guest: (message) => ({ kind: "device", at: Date.now(), message }),
    release() {},
  }).kept;

test("nobody known: the match is kept, never sent without an owner, and costs no try", async () => {
  assert.equal(profileSignedIn(), null);
  const went = await sent(offline, async () => {
    const r = await finish("one");
    assert.deepEqual([r.ok, r.code], [false, "unsure"]);
  });
  assert.deepEqual(went, []);
  for (let i = 0; i < 3; i++)
    assert.deepEqual(await sent(offline, () => resendPending("/api")), []);
  assert.deepEqual([entry("one")?.unsure, entry("one")?.tries], [true, 0]);
  assert.deepEqual(guests(), [], "nor is it called a guest's yet");
});

test("signed out after all: it goes as a guest's", async () => {
  setProfile(null);
  const went = await sent(
    () => json({ ok: true }),
    () => recording.settleGuests("/api"),
  );
  assert.deepEqual(
    went.map((c) => [c.body.g.id, c.body.forAccount, c.credentials]),
    [["one", undefined, "omit"]],
  );
  assert.equal(entry("one"), undefined);
  assert.deepEqual(
    guests().map((g) => g.message.g.id),
    ["one"],
  );
});

test("signed in: it goes to the account that answers", async () => {
  saves.holdPending("off", { g: { start: "{}" } });
  setProfile({ id: "me", card: { name: "Mighty Maple", king: "day" } });
  const went = await sent(
    () => json({ ok: true, id: "aa" }),
    () => resendPending("/api", "me"),
  );
  assert.deepEqual(
    went.map((c) => [c.body.forAccount, c.credentials]),
    [["me", "same-origin"]],
  );
  assert.equal(entry("off"), undefined);
});

test("one bound to an account whose send fails is that account's from then on", async () => {
  saves.holdPending("bound", { g: { start: "{}" } });
  await sent(offline, () => resendPending("/api", "me"));
  assert.equal(entry("bound").message.forAccount, "me");
  assert.deepEqual(
    [entry("bound").unsure, entry("bound").tries],
    [undefined, 1],
  );
  dropPending("bound");
});

test("matches waiting to learn whose they are keep within the device's room", () => {
  for (let i = 0; i < 12; i++)
    saves.holdPending(`n${i}`, { g: { start: "{}", positions: "x" } });
  const list = pendingRecords();
  assert.deepEqual(
    list.map((r) => r.id),
    ["n4", "n5", "n6", "n7", "n8", "n9", "n10", "n11"],
  );
  assert.ok(list.every((r) => !r.message.g.positions));
});
