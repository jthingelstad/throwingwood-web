// A finished mode game against the computer on its way to the account, by Kubb's own path
// (src/net/solo-recording.js finishSolo, src/net/record.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  finishSolo,
  keepGuestMode,
  sendGuestMode,
} from "../../src/net/solo-recording.js";
import { pendingRecords } from "../../src/game/solo-save.js";
import { resendGame } from "../../src/net/record.js";
import { setProfile } from "../../src/game/profile.js";
import { wholeRecord } from "../../src/modes/saves.js";

const memory = new Map();
globalThis.localStorage ??= {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
};
const answer = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

// one finished game sent, with the api answering `reply`
async function finish(id, reply, dropped = []) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ body: JSON.parse(init.body), credentials: init.credentials });
    return reply();
  };
  let released = 0;
  try {
    const kept = await finishSolo({
      id,
      record: ({ forAccount, onMessage, send }) => {
        const message = { t: "game", id: 1, g: { start: "{}", dropped } };
        message.forAccount = forAccount;
        onMessage(message);
        return resendGame({ url: "/api", message, send });
      },
      badges: null,
      mine: true,
      usable: wholeRecord,
      profileAsked: Promise.resolve(),
      guest: () => null,
      release: () => released++,
    }).kept;
    return { kept, calls, released };
  } finally {
    globalThis.fetch = real;
  }
}
const waiting = (id) => pendingRecords().some((r) => r.id === id);

test("it goes with the account's own cookie and brings back the api's id", async () => {
  setProfile({ id: "me", card: { name: "Mighty Maple", king: "day" } });
  const r = await finish("a", () => answer(200, { ok: true, id: "aa" }));
  assert.deepEqual(r.kept, { ok: true, id: "aa", code: null });
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].body.forAccount, "me");
  assert.equal(r.calls[0].credentials, "same-origin");
  assert.equal(r.released, 1);
  assert.equal(waiting("a"), false);
});

test("one the api did not take waits on the device and says why", async () => {
  const r = await finish("b", () => answer(403, { error: "variant" }));
  assert.equal(r.kept.ok, false);
  assert.equal(r.kept.code, "variant");
  assert.equal(waiting("b"), true);
});

test("one cut too short to be played again is never sent, nor kept to send", async () => {
  const r = await finish("c", () => answer(200, { ok: true }), ["history"]);
  assert.deepEqual(r.kept, { ok: false, id: null, code: "too-big" });
  assert.equal(r.calls.length, 0);
  assert.equal(waiting("c"), false);
});

test("a guest's game waits on the device, and goes to the account they sign in to", async () => {
  const record = (dropped) => (o) => {
    o.onMessage({ t: "game", id: 1, g: { start: "{}", dropped } });
    return o.send({});
  };
  const ref = { variant: "two", game: "guest" };
  const keep = (dropped) =>
    keepGuestMode({ record: record(dropped), usable: wholeRecord, ref });
  assert.equal(keep(["late-actions"]), null);
  const message = keep([]);
  assert.equal(message.g.start, "{}");
  assert.equal(waiting("guest"), false);
  setProfile({ id: "me", card: { name: "Mighty Maple", king: "day" } });
  const go = (send) =>
    sendGuestMode({ url: "/api", id: "guest", message, owner: "me", send });
  // not taken: it waits for this account alone
  const away = Object.assign(new Error("away"), { code: "unavailable" });
  const no = await go(async () => {
    throw away;
  });
  assert.deepEqual(no, { ok: false, id: null, code: "unavailable" });
  const [p] = pendingRecords().filter((r) => r.id === "guest");
  assert.equal(p.message.forAccount, "me");
  const yes = await go(async (o) => {
    assert.deepEqual([o.forAccount, o.credentials], ["me", "same-origin"]);
    o.onId("aa");
  });
  assert.deepEqual(yes, { ok: true, id: "aa", code: null });
  assert.equal(waiting("guest"), false);
});
