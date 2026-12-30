// A full snapshot after a reconnect (Pitch.onState): this browser's own actions the
// pitch has not answered, which the pitch client sends again, are kept on top of the
// head rather than undone (Pitch.ownAhead).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Pitch } from "../../src/net/pitch.ts";

const pitchWith = (pending) => {
  const p = Object.create(Pitch.prototype);
  p.room = { pending };
  return p;
};
const own = (n, seq, h) => ({ id: `a${seq}`, n, seq, msg: { h } });

test("pitch: own unanswered actions that follow the head are kept on top of it", () => {
  const p = pitchWith([own(1, 2, "h2"), own(1, 1, "h1")]);
  assert.deepEqual(p.ownAhead({ n: 1, seq: 0 }), [
    { seq: 1, h: "h1" },
    { seq: 2, h: "h2" },
  ]);
  // the head already holds the first: only the second is ahead
  assert.deepEqual(p.ownAhead({ n: 1, seq: 1 }), [{ seq: 2, h: "h2" }]);
  // another match's, or a gap, keeps nothing
  assert.deepEqual(p.ownAhead({ n: 2, seq: 0 }), []);
  assert.deepEqual(pitchWith([own(1, 3, "h3")]).ownAhead({ n: 1, seq: 1 }), []);
  assert.deepEqual(pitchWith([]).ownAhead({ n: 1, seq: 1 }), []);
});

test("pitch: a throw still being computed as the whole match comes is this browser's own", () => {
  const p = pitchWith([own(1, 1, "h1")]);
  const taken = [];
  Object.assign(p, {
    mode: "match",
    local: { n: 1, seq: 1 },
    followGame: () => false,
    trusted: () => false,
    adoptMatch: () => taken.push("adopted"),
    retryTogo() {},
    retryRace() {},
    onMembers() {},
    note() {},
  });
  // asking the engine for its hash ends the throw, which is committed as it ends
  p.game = {
    engine: {
      hash() {
        if (p.local.seq === 1) {
          p.local.seq = 2;
          p.room.pending.push(own(1, 2, "h2"));
        }
        return { hash: "h2" };
      },
    },
  };
  p.onState({
    doc: { started: true, match: {} },
    match: { full: true, n: 1, seq: 0, h: "h0", snap: "s" },
  });
  assert.deepEqual(taken, []);
});
