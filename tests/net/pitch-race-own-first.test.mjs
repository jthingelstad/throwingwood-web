// A race's own throw still being computed when another lane's action comes in
// (Pitch.onActs): it is finished, and so sent, before the other's action is counted, so
// it goes on the sequence it was thrown on. Finished inside the count, it went with the
// next number and a hash that lacked the other's action: the pitch took it, and every
// member's rebuild then refused the log (both out of step at the race's end).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Pitch } from "../../src/net/pitch.js";

const pitchWith = (game) => {
  const p = Object.create(Pitch.prototype);
  p.mode = "match";
  p.local = { n: 1, seq: 3 };
  p.queue = [];
  p.acts = [];
  p.game = game;
  return p;
};
const theirs = {
  n: 1,
  seq: 4,
  a: { type: "throw", lane: "B", t: 5500 },
  h: "h4",
};

test("race: your sliced throw goes out before another lane's action is counted", () => {
  let sentOn = null;
  const game = {
    racing: true,
    raceSlicedActs: {
      actions: [{ type: "throw", lane: "A" }],
      hashes: [false],
    },
    engine: {
      job: { done() {} },
      finish() {
        // what Game.raceLanded sends: on the sequence this browser has now
        sentOn = p.local.seq;
        game.raceSlicedActs = null;
        this.job = null;
      },
    },
  };
  const p = pitchWith(game);
  try {
    p.onActs([theirs]);
  } catch {
    // (the rest of the count needs a whole game: only the order is asked here)
  }
  assert.equal(sentOn, 3, "sent before the other's action made it 4");
});

test("race: a job that is not your throw (a rebuild's) is left to its own slices", () => {
  let finished = false;
  const game = {
    racing: true,
    raceSlicedActs: null,
    engine: {
      job: { done() {} },
      finish() {
        finished = true;
      },
    },
  };
  try {
    pitchWith(game).onActs([{ ...theirs, n: 2 }]);
  } catch {
    // (as above)
  }
  assert.equal(finished, false);
});
