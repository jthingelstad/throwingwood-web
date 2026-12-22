// The Game's side of a race (a mode whose module says `pace: "race"`), with a stand-in
// engine: what a frame's actions do, and that each is sent once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";

const need = {
  kind: "throw",
  local: true,
  lane: "A",
  variant: { phase: "race" },
};

function racing(frames) {
  const g = Object.create(Game.prototype);
  const sent = [];
  let fed = 0;
  Object.assign(g, {
    sent,
    mode: "match",
    need,
    phase: "aim",
    modal: 0,
    quiet: false,
    out: {},
    touchSamples: [],
    keys: new Set(),
    modeHost: { holding: false, pace: "race", enter() {} },
    raceGo: 0,
    mayAct: () => true,
    cancelSwipe() {},
    stamp: () => undefined,
    releaseSliced: () => null,
    cpuFactor: () => 1,
    engine: {
      job: null,
      frame: () => frames[Math.min(fed++, frames.length - 1)],
      view: () => ({ need, lanes: {} }),
    },
    emit: (a) => sent.push(a),
    enter() {},
  });
  return g;
}

test("an action another lane made while you aim is sent once, menu open or not", () => {
  const mark = { type: "variant", act: "mark", lane: "B", t: 900 };
  const g = racing([
    { actions: [mark], need },
    { actions: [], need },
  ]);
  g.aimFrame(1 / 60, 0);
  assert.equal(g.sent.length, 1);
  // the menu opens: the aim stands as it was, and nothing is sent again
  g.modal = 1;
  for (let i = 0; i < 4; i++) g.aimFrame(1 / 60, 0);
  g.modal = 0;
  g.aimFrame(1 / 60, 0);
  assert.deepEqual(g.sent, [mark]);
});
