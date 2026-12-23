// The throw drawn as a hand (src/render/throw-hand.js): where it stands and what it says.
import test from "node:test";
import assert from "node:assert/strict";
import { handAt, handBox, handWords } from "../../src/render/throw-hand.js";

const bands = { powerLo: 127, powerHi: 131, releaseLo: 55, releaseHi: 65 };
const phone = { pitch: { x0: 0, x1: 390, y1: 770 }, top: 0, floor: 762 };

test("the swing fits the pitch: its marks inside both edges and over the controls", () => {
  for (const place of [
    phone,
    { pitch: { x0: 0, x1: 320, y1: 480 }, top: 0, floor: 472 },
    { pitch: { x0: 0, x1: 1000, y1: 800 }, top: 0, floor: 792 },
  ]) {
    const b = handBox(place);
    assert.ok(b.k > 0);
    assert.ok(b.x - b.reach >= place.pitch.x0);
    assert.ok(b.x + b.reach <= place.pitch.x1);
    assert.ok(b.y + b.reach <= place.floor);
  }
});

test("0 hangs down, the backswing goes left and the forward swing right", () => {
  const b = { x: 100, y: 100, k: 1 };
  const [x0, y0] = handAt(b, 0, 50);
  assert.ok(Math.abs(x0 - 100) < 1e-9 && y0 === 150);
  assert.ok(handAt(b, -90, 50)[0] < 100);
  assert.ok(handAt(b, 60, 50)[0] > 100);
});

test("each missed tap says which it was", () => {
  const said = ["start", "power", "soon", "release"].map((miss) =>
    handWords({ ...bands, miss }).join(" "),
  );
  assert.equal(new Set(said).size, 4);
  assert.match(said[1], /POWER/);
  assert.match(said[3], /RELEASE/);
});

test("a throw says what its taps did: early goes right, late goes left", () => {
  const say = (back, arm) => handWords({ ...bands, thrown: 0, back, arm });
  assert.deepEqual(say(129, 60), ["GOOD THROW"]);
  assert.match(say(129, 40)[0], /SOON: RIGHT/);
  assert.match(say(129, 80)[0], /LATE: LEFT/);
  assert.match(say(110, 60)[0], /SHORT/);
  assert.match(say(150, 60)[0], /LONG/);
  assert.equal(say(110, 80).length, 2);
  assert.equal(handWords({ ...bands }), null);
});
