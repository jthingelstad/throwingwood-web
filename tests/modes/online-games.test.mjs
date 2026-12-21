// A mode's games with other people in its Games (src/modes/online-games.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ONLINE_WORDS,
  loadOnline,
  onlineRows,
} from "../../src/modes/online-games.js";

const href = (code) => `/p/${code}`;
const game = (code, n, more) => ({
  variant: "one",
  n,
  started: 10 * n,
  at: 10 * n + 1,
  over: false,
  side: "A",
  turn: "A",
  won: null,
  pitch: { code, faded: false },
  vs: [{ name: "Brave Birch" }],
  ...more,
});

test("whose turn it is, how it ended, and the newest first", () => {
  const rows = onlineRows({
    href,
    games: [
      game("aaaa2222", 1),
      game("bbbb2222", 2, { turn: "B" }),
      game("cccc2222", 3, { over: true, won: true }),
      game("dddd2222", 4, { over: true, won: false }),
      game("eeee2222", 5, { over: true, won: null }),
    ],
  });
  assert.deepEqual(
    rows.map((r) => [r.line, r.open, r.yours]),
    [
      [ONLINE_WORDS.over, false, false],
      [ONLINE_WORDS.lost, false, false],
      [ONLINE_WORDS.won, false, false],
      [ONLINE_WORDS.theirs("Brave Birch"), true, false],
      [ONLINE_WORDS.yours, true, true],
    ],
  );
  assert.equal(rows[0].name, "You vs Brave Birch");
});

test("only a pitch's newest match opens, and never on a faded pitch", () => {
  const rows = onlineRows({
    href,
    games: [
      game("aaaa2222", 2),
      game("aaaa2222", 1, { over: true, won: true }),
      game("bbbb2222", 1, { pitch: { code: "bbbb2222", faded: true } }),
    ],
  });
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.key, r.href])), {
    "aaaa2222:2": "/p/aaaa2222",
    "aaaa2222:1": null,
    "bbbb2222:1": null,
  });
});

test("a pitch nobody has come to yet waits; one with games is not said twice", () => {
  const rows = onlineRows({
    href,
    games: [game("aaaa2222", 1)],
    pitches: [
      { code: "aaaa2222", made: 1, games: 1 },
      { code: "ffff2222", made: 2, games: 0 },
      { code: "gggg2222", made: 3, games: 4 },
      { code: "hhhh2222", made: 4, games: 0, faded: 5 },
    ],
  });
  assert.deepEqual(
    rows.map((r) => r.key),
    ["aaaa2222:1", "ffff2222"],
  );
  assert.equal(rows[1].name, ONLINE_WORDS.waiting);
});

test("the matches are what counts: pitches may fail, matches may not", async () => {
  const no = async () => {
    throw new Error("no");
  };
  assert.deepEqual(
    await loadOnline({ modeGames: async () => [1], modePitches: no }, "one"),
    { games: [1], pitches: [] },
  );
  assert.equal(
    await loadOnline({ modeGames: no, modePitches: async () => [] }, "one"),
    null,
  );
});
