// A guest's games of today (src/net/guest-games.js): kept on the device, today's only,
// at most MOST_KEPT, and sent once when someone signs in.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  keepGuestGame,
  guestGamesToday,
  sendGuestGames,
  MODES_KEPT,
  MOST_KEPT,
} from "../../src/net/guest-games.js";

const store = () => {
  const m = new Map();
  return {
    get: (k, d) => (m.has(k) ? JSON.parse(m.get(k)) : d),
    set: (k, v) => m.set(k, JSON.stringify(v)),
  };
};
const NOW = new Date(2026, 11, 11, 20).getTime();
const PROOF = "a".repeat(64);

test("kept today, newest first; a game sent twice is kept once", () => {
  const s = store();
  keepGuestGame(
    { kind: "device", at: NOW - 60e3, won: true, vs: ["Club Bot"] },
    NOW,
    s,
  );
  keepGuestGame(
    {
      kind: "pitch",
      at: NOW - 30e3,
      won: false,
      vs: ["Jo"],
      code: "abc",
      n: 1,
      proof: PROOF,
    },
    NOW,
    s,
  );
  keepGuestGame(
    {
      kind: "pitch",
      at: NOW - 20e3,
      won: false,
      vs: ["Jo"],
      code: "abc",
      n: 1,
      proof: PROOF,
    },
    NOW,
    s,
  );
  const list = guestGamesToday(NOW, s);
  assert.deepEqual(
    list.map((g) => g.kind),
    ["pitch", "device"],
  );
  // yesterday's are not today's
  assert.deepEqual(guestGamesToday(NOW + 86400e3, s), []);
});

test("a kept game's record leaves its positions behind", () => {
  const s = store();
  const g = { mode: "solo", start: "s", positions: [[1, ["p"]]] };
  keepGuestGame({ kind: "device", at: NOW, message: { t: "game", g } }, NOW, s);
  const [kept] = guestGamesToday(NOW, s);
  assert.deepEqual(kept.message.g, { mode: "solo", start: "s" });
  assert.ok(g.positions, "the one on its way keeps them");
});

test("nothing odd is kept, and never more than a day's worth", () => {
  const s = store();
  keepGuestGame({ kind: "elsewhere", at: NOW }, NOW, s);
  keepGuestGame({ kind: "pitch", at: NOW }, NOW, s); // no code
  assert.deepEqual(guestGamesToday(NOW, s), []);
  for (let i = 0; i < MOST_KEPT + 3; i++)
    keepGuestGame({ kind: "device", at: NOW - i * 1000, won: true }, NOW, s);
  assert.equal(guestGamesToday(NOW, s).length, MOST_KEPT);
});

test("signed in: each sent once, then forgotten", async () => {
  const s = store();
  keepGuestGame(
    { kind: "device", at: NOW - 2000, won: true, message: { a: 1 } },
    NOW,
    s,
  );
  keepGuestGame(
    {
      kind: "pitch",
      at: NOW - 1000,
      won: true,
      code: "abc",
      n: 2,
      proof: PROOF,
    },
    NOW,
    s,
  );
  const sent = [];
  const claims = [];
  const kept = await sendGuestGames({
    forAccount: "anna",
    url: "http://127.0.0.1/api",
    now: NOW,
    store: s,
    resend: async (m) => (sent.push(m.message), true),
    claim: async (c) => claims.push(c),
  });
  assert.equal(kept, 2);
  assert.deepEqual(sent, [{ a: 1 }]);
  assert.deepEqual(claims, [
    { pitch: "abc", n: 2, proof: PROOF, forAccount: "anna" },
  ]);
  assert.deepEqual(guestGamesToday(NOW, s), []);
  assert.equal(
    await sendGuestGames({
      forAccount: "anna",
      url: "http://127.0.0.1/api",
      now: NOW,
      store: s,
    }),
    0,
  );
});

test("an interruption leaves only unfinished games for the same player today", async () => {
  const s = store();
  keepGuestGame({ kind: "pitch", code: "abc", n: 1, proof: PROOF }, NOW - 2, s);
  keepGuestGame({ kind: "device", message: { g: 1 } }, NOW - 1, s);
  const opts = { url: "/api", now: NOW, store: s, forAccount: "anna" };
  const seen = [];
  const again = async ({ message, forAccount }) => {
    seen.push([message.g, forAccount]);
    return true;
  };
  const first = sendGuestGames({
    ...opts,
    resend: async () => {
      keepGuestGame({ kind: "device", message: { g: 2 } }, NOW, s);
      throw new Error("offline");
    },
    claim: async () => {
      throw { code: "not-yet" };
    },
  });
  assert.equal(await first, 0);
  assert.deepEqual(
    guestGamesToday(NOW, s).map((g) => g.message.g),
    [2],
  );
  assert.equal(
    await sendGuestGames({ ...opts, forAccount: "jo", resend: again }),
    1,
  );
  assert.equal(
    await sendGuestGames({
      ...opts,
      resend: again,
      claim: async () => ({ pending: true }),
    }),
    2,
  );
  assert.deepEqual(seen, [
    [2, "jo"],
    [1, "anna"],
  ]);
  assert.deepEqual(s.get("guestGames"), []);
});

test("a failed reservation sends nothing", async () => {
  const s = store();
  keepGuestGame({ kind: "device", message: { g: 1 } }, NOW, s);
  s.set = () => {};
  let sent = false;
  await sendGuestGames({
    url: "/api",
    now: NOW,
    store: s,
    forAccount: "anna",
    resend: async () => {
      sent = true;
    },
  });
  assert.equal(sent, false);
});

test("a game mode's games go with a sign-in too, and are not in Your games", async () => {
  const s = store();
  const mode = (i) => ({
    kind: "device",
    variant: "speed",
    game: `g${i}`,
    at: NOW - i,
    message: { g: i },
  });
  keepGuestGame(
    { kind: "device", at: NOW - 50, message: { g: "kubb" } },
    NOW,
    s,
  );
  for (let i = 9; i >= 0; i--) keepGuestGame(mode(i), NOW, s);
  // many races never push out a match of Kubb
  assert.equal(guestGamesToday(NOW, s).length, 1);
  const got = [];
  const kept = await sendGuestGames({
    url: "/api",
    forAccount: "me",
    now: NOW,
    store: s,
    resend: async ({ message, onId }) => {
      onId?.(`api${message.g}`);
      return true;
    },
    onId: (g, id) => got.push([g.variant, g.game, id]),
  });
  assert.equal(kept, 1 + MODES_KEPT);
  assert.deepEqual(got[0], ["speed", "g0", "api0"]);
  assert.equal(got.length, MODES_KEPT);
});
