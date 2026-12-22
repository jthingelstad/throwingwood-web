// Speed Kubb's words on the page (src/modes/speed/words.js): how a race time is written
// and who is ahead, the two things a racer reads without looking away from the throw.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clock,
  finish,
  finishes,
  keepBest,
  progressOf,
  standing,
} from "../../src/modes/speed/words.js";

test("a race time reads like a stopwatch, tenths cut", () => {
  assert.equal(clock(0), "0.0");
  assert.equal(clock(42399), "42.3");
  assert.equal(clock(67900), "1:07.9");
  assert.equal(clock(300000, { tenths: false }), "5:00");
  assert.equal(clock(null), "–");
});

test("a finished time reads in hundredths, cut; two that read the same, in thousandths", () => {
  assert.equal(finish(21608), "21.60");
  assert.equal(finish(21599), "21.59");
  assert.equal(finish(67905), "1:07.90");
  assert.deepEqual(finishes(21608, 21631), ["21.60", "21.63"]);
  // the same in hundredths: both in thousandths, each its own
  assert.deepEqual(finishes(21608, 21604), ["21.608", "21.604"]);
  assert.deepEqual(finishes(21608, null), ["21.60", "–"]);
});

test("progress counts the five, then the king", () => {
  assert.equal(progressOf({ left: 5, splits: [] }), 0);
  assert.equal(progressOf({ left: 2, splits: [1, 2, 3] }), 3);
  assert.equal(progressOf({ left: 0, splits: [1, 2, 3, 4, 5, 6] }), 6);
});

test("more kubbs down is ahead; level, the sooner split is", () => {
  const a = { left: 3, splits: [6200, 11800] };
  const b = { left: 2, splits: [4100, 9300, 13900] };
  assert.deepEqual(standing(a, b), {
    lead: -1,
    kubbs: 1,
    words: "1 kubb behind",
  });
  assert.equal(standing(b, a).words, "1 kubb ahead");
  const c = { left: 3, splits: [6200, 13300] };
  assert.equal(
    standing(c, { left: 3, splits: [5000, 11800] }).words,
    "1.5 s behind",
  );
  assert.equal(
    standing({ left: 5, splits: [] }, { left: 5, splits: [] }).lead,
    0,
  );
});

test("a best is kept only when it is beaten", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  assert.equal(keepBest("kingrace", 40000), null);
  assert.equal(keepBest("kingrace", 45000), 40000);
  assert.equal(keepBest("kingrace", 38000), 40000);
  assert.equal(store.get("tw.speed.best.kingrace"), "38000");
  assert.equal(keepBest("kingrace", undefined), 38000);
  delete globalThis.localStorage;
});

test("an engine piece is drawn by its long axis, turned by its rotation", async () => {
  const { posed } = await import("../../src/modes/speed/race.js");
  const up = posed({
    id: "b1",
    kind: "kubb",
    x: 1,
    y: 8,
    z: 0.075,
    qw: 1,
    qx: 0,
    qy: 0,
    qz: 0,
  });
  assert.deepEqual(up.axis, [0, 0, 1]);
  const r = Math.SQRT1_2;
  const lying = posed({
    id: "b1",
    kind: "kubb",
    x: 1,
    y: 8,
    z: 0.035,
    qw: r,
    qx: -r,
    qy: 0,
    qz: 0,
  });
  assert.ok(
    Math.abs(lying.axis[1] - 1) < 1e-9 && Math.abs(lying.axis[2]) < 1e-9,
  );
});
