// What names a finished match on one device (backend/api/game-id.mjs): what was played.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gameId, gameIds, sentId } from "../../backend/api/game-id.mjs";

const throwOf = (speed, more = {}) => ({
  type: "throw",
  seq: 0,
  how: "baton",
  launch: { speed, loft: 22, tilt: 0 },
  stance: { x: -2, y: 0 },
  swing: { back: 129, stop: 62 },
  target: { x: -2, y: 8, on: "b1" },
  ...more,
});
const bot = (speed, more) => throwOf(speed, { scripted: true, ...more });
const game = ({ opts = {}, engine = "3.3.3", actions } = {}) => ({
  engine,
  start: JSON.stringify({
    opts: { mode: "match", seed: 7, start: { day: 10 }, ...opts },
  }),
  actions: actions ?? [throwOf(10.1), bot(10.2), throwOf(9.9), bot(10.4)],
});

test("one game has one id, however its recording is written", () => {
  const id = gameId(game());
  assert.match(id, /^[0-9a-f]{32}$/);
  const [mine, first, ...rest] = game().actions;
  const turned = Object.fromEntries(Object.entries(first).reverse());
  for (const [what, g] of [
    ["another patch of its engine", game({ engine: "3.3.9" })],
    ["another date", game({ opts: { start: { day: 11 } } })],
    ["names", game({ opts: { teams: { A: { name: "Calm Cedar" } } } })],
    [
      "a field no engine reads",
      game({ actions: [{ ...mine, note: "x" }, first, ...rest] }),
    ],
    [
      "the time of an action",
      game({ actions: [mine, { ...first, at: { hour: 3 } }, ...rest] }),
    ],
    ["the order of its fields", game({ actions: [mine, turned, ...rest] })],
    [
      "a field that is null",
      game({
        actions: [
          mine,
          { ...first, launch: { ...first.launch, spin: null } },
          ...rest,
        ],
      }),
    ],
    ["no lane", game({ actions: [mine, { ...first, lane: null }, ...rest] })],
  ]) {
    assert.equal(gameId(g), id, what);
    assert.notEqual(sentId(g), sentId(game()), what);
  }
});

test("another game has another id", () => {
  const ids = [
    game(),
    game({ opts: { seed: 8 } }),
    game({ opts: { variant: "power" } }),
    game({ opts: { variant: "speed", game: "kingrace" } }),
    // the same seed by chance: the computer's first throw tells
    game({ actions: [throwOf(10.1), bot(11.3)] }),
    game({ actions: [throwOf(10.1)] }),
  ].map(gameId);
  assert.equal(new Set(ids).size, ids.length);
});

test("a race is its seed's alone, and a start with no seed is as it was sent", () => {
  const race = (actions, seed = 7) =>
    gameId(
      game({ opts: { variant: "speed", game: "kingrace", seed }, actions }),
    );
  const lane = (s) => bot(s, { lane: "B" });
  assert.equal(race([lane(10)]), race([throwOf(9, { lane: "A" }), lane(11)]));
  assert.notEqual(race([lane(10)]), race([lane(10)], 8));
  const none = { engine: "3.3.3", start: "{}", actions: [] };
  assert.deepEqual(gameIds(none), [sentId(none)]);
  assert.deepEqual(gameIds(game()), [gameId(game()), sentId(game())]);
});
