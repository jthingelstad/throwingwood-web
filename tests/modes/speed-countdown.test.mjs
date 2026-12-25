// The count to GO of both of Speed's games (src/modes/speed/countdown.ts), and a mode's
// rules opened from the home told whether motion is wanted (src/modes/how.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";
import { countdown } from "../../src/modes/speed/countdown.ts";
import { openHow } from "../../src/modes/how.ts";

fakeDom();

function counting() {
  let now = 50000;
  const heard = [];
  const lights = countdown(
    { sound: { chord: () => heard.push("GO"), zap: () => heard.push("zap") } },
    () => now,
  );
  // the race's clock at `t`, the page's moving with it
  const at = (t, phase = t < 0 ? "countdown" : "race") => {
    now = 60000 + t;
    lights.tick({ phase, countdown: 3000 }, t);
    return lights.el.hidden ? null : lights.el.textContent;
  };
  return { at, heard };
}

test("3, 2, 1, then GO stands most of a second", () => {
  const { at, heard } = counting();
  assert.deepEqual(
    [-2900, -1900, -900, 16, 400, 880, 920, 5000].map((t) => at(t)),
    ["3", "2", "1", "GO", "GO", "GO", null, null],
  );
  assert.deepEqual(heard, ["zap", "zap", "zap", "GO"]);
});

test("a rematch counts again, and a race joined partway shows no GO", () => {
  const again = counting();
  for (const t of [-500, 10, 3000]) again.at(t);
  assert.deepEqual(
    [-900, 16, 800, 1000].map((t) => again.at(t)),
    ["1", "GO", "GO", null],
  );
  const late = counting();
  assert.equal(late.at(20000), null);
  assert.deepEqual(late.heard, []);
});

test("the rules opened from the home know when motion is not wanted", () => {
  const was = globalThis.matchMedia;
  try {
    for (const reduce of [true, false]) {
      globalThis.matchMedia = (q) => ({
        matches: reduce && /prefers-reduced-motion/.test(q),
      });
      let told = null;
      const close = openHow(
        { how: (ctx) => void (told = ctx.reduced()) },
        document.createElement("div"),
      );
      close();
      assert.equal(told, reduce);
    }
  } finally {
    globalThis.matchMedia = was;
  }
});
