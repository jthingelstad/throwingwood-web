import { counter } from "../../src/net/counts.js";
import test from "node:test";
import assert from "node:assert/strict";
import { handLearning } from "../../src/game/hand-learning.js";

const game = {
  engine: { version: "4.1.0" },
  mode: "match",
  localSide: "A",
  hand4: true,
};
const action = { type: "throw", how: "baton" };
const knock = { legal: true, down: 1 };
function setup() {
  const events = [];
  const store = new Map();
  const learn = () => handLearning(store, (n) => events.push(n));
  return { events, store, learn };
}

for (const [n, bin] of [
  [1, 1],
  [2, 3],
  [3, 3],
  [4, 6],
  [6, 6],
  [7, 12],
  [12, 12],
  [13, null],
]) {
  test(
    "first legal hit on throw " + n + " counts in only its bin, across visits",
    () => {
      const { learn, events } = setup();
      for (let i = 1; i <= 14; i++) {
        const l = learn();
        const index = l.released({ ...game, mode: "practice" }, action);
        l.landed(index, i >= n ? knock : { legal: false, down: 1 });
        if (i === n) l.landed(index, knock);
      }
      assert.deepEqual(events, [
        "hand_started",
        ...(bin ? ["hand_hit_" + bin] : []),
      ]);
    },
  );
}
test("watching, guided throws, let-downs, race, opening and CPU do not spend a throw", () => {
  const { learn, events, store } = setup();
  const l = learn();
  for (const opts of [
    { lesson: "field" },
    { racing: true },
    { observing: true },
    { driver: () => {} },
    { need: { cpu: true } },
    { hand4: false },
    { engine: { version: "4.0.18" } },
  ])
    l.landed(l.released({ ...game, ...opts }, action), knock);
  for (const opts of [
    { type: "togo" },
    { how: "kubb" },
    { scripted: true },
    { cpu: true },
  ])
    l.landed(l.released(game, { ...action, ...opts }), knock);
  assert.equal(store.size, 0);
  l.lesson(game, false);
  l.lesson(game, true);
  l.letDown(game);
  l.levelChanged();
  for (const opts of [
    { observing: true },
    { driver: () => {} },
    { mode: "practice" },
    { localSide: null },
  ])
    l.finished({ ...game, ...opts });
  assert.equal(store.get("handProgress").finished, undefined);
  l.finished(game);
  learn().finished(game);
  assert.deepEqual(events, [
    "hand_lesson_skip",
    "hand_let_down",
    "hand_level_changed",
    "hand_game_finished",
  ]);
  assert.deepEqual(store.get("handProgress"), { lesson: true, finished: true });
});

test("Kid pitches neither consume the first 4.1 throw nor record a milestone", () => {
  const { events, learn, store } = setup();
  const l = learn();
  counter().setKid(true);
  try {
    l.lesson(game, true);
    l.landed(l.released(game, action), knock);
    l.finished(game);
    l.letDown(game);
    assert.equal(store.size, 0);
    assert.deepEqual(events, []);
  } finally {
    counter().setKid(false);
  }
  l.landed(l.released(game, action), knock);
  assert.deepEqual(events, ["hand_started", "hand_hit_1"]);
});
