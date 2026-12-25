// A mode's games with other people in its Games (src/modes/online-games.ts).
import { findingApi } from "../../src/net/finding.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ONLINE_WORDS,
  loadOnline,
  onlineRows,
  underWay,
} from "../../src/modes/online-games.ts";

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

test("a mode's games are read past the first page, and a page that fails leaves what came", async () => {
  const asked = [];
  const answers = (pages) => async (url) => {
    const at = new URL(url, "http://127.0.0.1").searchParams;
    asked.push([at.get("variant"), at.get("cursor")]);
    const r = pages[asked.length - 1];
    return new Response(JSON.stringify(r ?? {}), { status: r ? 200 : 503 });
  };
  const read = async (pages, opts) => {
    asked.length = 0;
    const fetch = answers(pages);
    return findingApi({ base: "/api", fetch }).modeGames("one", opts);
  };
  const pages = [
    { games: [1, 2], next: "c1" },
    { games: [3], next: null },
  ];
  assert.deepEqual(await read(pages), [1, 2, 3]);
  assert.deepEqual(asked, [
    ["one", null],
    ["one", "c1"],
  ]);
  assert.deepEqual(await read(pages, { pages: 1 }), [1, 2]);
  assert.deepEqual(await read(pages.slice(0, 1)), [1, 2]);
  await assert.rejects(read([]));
});

test("a game against the computer is listed once: by this device when it has it", () => {
  const game = (id, over = {}) => ({
    id,
    pitch: null,
    n: null,
    over: true,
    at: 5,
    won: true,
    vs: [{ bot: "club" }],
    ...over,
  });
  const rows = onlineRows({
    games: [game("aa"), game("bb"), game("cc", { won: null, checked: false })],
    here: ["aa", undefined],
    bot: (level) => `The ${level} bot`,
    href: (code) => code,
  });
  assert.deepEqual(
    rows.map((r) => [r.key, r.name, r.line, r.open, r.href]),
    [
      ["bb", "You vs The club bot", "You won", false, null],
      ["cc", "You vs The club bot", "Finished", false, null],
    ],
  );
});

test("a game the mode's rules changed under says so, and that it paid nothing", () => {
  const rows = onlineRows({
    href,
    games: [
      game("aaaa2222", 1, { over: true, won: true, old: true, chips: 0 }),
      game("bbbb2222", 2, { over: true, won: true, chips: 0 }),
    ],
  });
  assert.deepEqual(
    rows.map((r) => r.line),
    [ONLINE_WORDS.won, "You won · Old rules, no chips"],
  );
});

test("what was picked for a game is said after its line, whoever it was against", () => {
  const rows = onlineRows({
    href,
    games: [
      game("aaaa2222", 1, { over: true, won: true, options: { innings: 9 } }),
      game("bbbb2222", 2, { over: true, won: true }),
      {
        id: "cc",
        pitch: null,
        over: true,
        at: 1,
        won: false,
        vs: [{ bot: "club" }],
        options: { innings: 7 },
      },
    ],
    words: (line, options) => (options ? `${line}, ${options.innings}` : line),
  });
  assert.deepEqual(rows.map((r) => r.line).sort(), [
    "You lost, 7",
    "You won",
    "You won, 9",
  ]);
});

test("the game to go back to is one under way, this player's turn first", () => {
  const theirs = game("aaaa2222", 2, { turn: "B" });
  const mine = game("bbbb3333", 1);
  assert.equal(underWay({ games: [theirs, mine] }, href), "/p/bbbb3333");
  assert.equal(underWay({ games: [theirs] }, href), "/p/aaaa2222");
  // not one that is over, nor a pitch nobody else has come to
  const over = game("cccc4444", 1, { over: true, won: true });
  const empty = [{ code: "dddd5555", faded: null, games: 0 }];
  assert.equal(underWay({ games: [over], pitches: empty }, href), null);
  assert.equal(underWay(undefined, href), null);
});
