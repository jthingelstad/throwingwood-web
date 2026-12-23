import test from "node:test";
import assert from "node:assert/strict";
import {
  handWords,
  handLine,
  handCue,
  correction,
  atMark,
} from "../../src/game/hand.js";
import { loadHand, loadThrow, saveThrow } from "../../src/game/throw-level.js";
import {
  beginDescent,
  timedArm,
  timedLate,
  powerTap,
  timedRelease,
} from "../../src/game/timed.js";

test("the guide can wait at both marks, a live throw runs past them", () => {
  const stroke = beginDescent(0, "easy");
  stroke.guide = { back: 108, stop: 12 };
  assert.equal(atMark(stroke, 1.5), false);
  assert.equal(atMark(stroke, 2), true);
  assert.equal(timedLate(stroke, 20), false);
  assert.equal(timedArm(stroke, 20), -108);
  assert.deepEqual(powerTap(stroke, 20), { back: 108 });
  assert.equal(atMark(stroke, 20.4), false);
  assert.equal(atMark(stroke, 20.5), true);
  assert.deepEqual(timedRelease(stroke, 30), { back: 108, stop: 12 });
  delete stroke.guide;
  assert.equal(timedLate(stroke, 30), true);
  assert.equal(timedRelease(stroke, 30).why, "late");
});
test("hand levels inherit an explicit choice and keep the old preference intact", () => {
  const data = {};
  const prefs = { get: (k) => data[k], set: (k, v) => (data[k] = v) };
  assert.equal(loadHand(prefs), "easy");
  assert.equal(loadThrow(prefs), "standard");
  saveThrow(prefs, "hard");
  assert.equal(loadHand(prefs), "hard");
  saveThrow(prefs, "standard", true);
  assert.equal(loadHand(prefs), "standard");
  assert.equal(loadThrow(prefs), "hard");
});
test("only an unambiguous miss gets a correction, tied to the previous line", () => {
  const a = {
    marker: { on: "b5", x: 2, y: 8 },
    thrower: { x: 2, y: 0 },
    projectile: "baton",
  };
  const line = handLine(a);
  const verdicts = { powerV: 0, releaseV: 1, sideV: -1 };
  assert.equal(correction(line, { verdicts }), "left");
  assert.equal(correction(line, { verdicts, down: 1 }), null);
  assert.equal(correction(line, { verdicts, hit: "b2" }), null);
  assert.equal(
    correction(line, { verdicts: { ...verdicts, powerV: -1 } }),
    null,
  );
  assert.equal(
    correction(line, { verdicts: { powerV: -1, releaseV: 0 } }),
    "short",
  );
  assert.equal(
    correction(line, { verdicts: { powerV: 0, releaseV: 0 } }),
    "aimAgain",
  );
  assert.equal(
    correction(line, { verdicts: { powerV: 0, releaseV: -1, sideV: 1 } }),
    "right",
  );
  assert.equal(correction(line, { verdicts, togo: true }), null);
  a.thrower.x = 1;
  assert.notEqual(handLine(a).key, line.key);
  assert.equal(
    handCue({ comparison: { hint: "left" }, activeThrowLevel: "hard" }, 1),
    null,
  );
});
test("the button, marks and guide share a vocabulary with per-key fallback", () => {
  const say = handWords({ throw: "KASTA" });
  assert.equal(say("throw"), "KASTA");
  assert.equal(say("power"), "POWER");
  assert.equal(say("ready"), "Press THROW. Watch the tip.");
});
