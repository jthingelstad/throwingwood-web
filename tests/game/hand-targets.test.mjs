// The hand's trial in practice: larger marks that throw what they show.
import test from "node:test";
import assert from "node:assert/strict";
import { nearerTaps, widerBands } from "../../src/game/hand-targets.js";

const far = { powerLo: 127, powerHi: 131, releaseLo: 55, releaseHi: 65 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);

test("a tap at the drawn mark's edge throws what the real edge does", () => {
  for (const size of [1, 1.5, 2]) {
    const w = widerBands(far, size);
    close(w.releaseHi - w.releaseLo, 10 * size);
    close(w.powerHi - w.powerLo, 4 * size);
    for (const [p, r] of [
      ["powerLo", "releaseLo"],
      ["powerHi", "releaseHi"],
    ]) {
      const t = nearerTaps({ back: w[p], stop: w[r] }, far, size);
      close(t.back, far[p]);
      close(t.stop, far[r]);
    }
    const mid = nearerTaps({ back: 129, stop: 60 }, far, size);
    close(mid.back, 129);
    close(mid.stop, 60);
  }
});

test("a mark already wide stays as it is, and a missing one is left alone", () => {
  const near = { powerLo: 100, powerHi: 116, releaseLo: 0, releaseHi: 30 };
  assert.deepEqual(widerBands(near, 2), near);
  assert.deepEqual(widerBands({}, 2), {});
  assert.deepEqual(nearerTaps({ back: 90, stop: 40 }, {}, 2), {
    back: 90,
    stop: 40,
  });
});
