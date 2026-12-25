// Speed Kubb's words on the page (src/modes/speed/words.ts): how a race time is written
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
} from "../../src/modes/speed/words.ts";
import { bigTime } from "../../src/modes/speed/pages.ts";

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

test("the end's big time: yours, the winner's when you lost, and none for a win with no time", () => {
  const nameOf = (X) => (X === "A" ? "You" : "Bo Ash");
  const lanes = {
    A: { time: null, downs: 3, splits: [1, 2, 3] },
    B: { time: null, out: "left" },
  };
  const big = (over, L = lanes, player = "A") =>
    bigTime({
      need: { over },
      view: { kubbs: 5, lanes: L },
      side: "A",
      player,
      nameOf,
    });
  // the other left, or went out with an early king, before you finished
  assert.deepEqual(big({ winner: "A", how: "last" }), {
    big: null,
    under: null,
  });
  assert.deepEqual(big({ winner: "A", how: "last" }, lanes, null), {
    big: null,
    under: null,
  });
  const lost = big(
    { winner: "B", how: "king" },
    { ...lanes, B: { time: 61230 } },
  );
  assert.equal(lost.big, "1:01.23");
  assert.match(lost.under, /^Bo Ash's time\. You had \d of 5 kubbs down\.$/);
  // nobody's king fell in the five minutes, and the kubbs were level
  for (const player of ["A", null])
    assert.deepEqual(
      big(
        { winner: null, how: "dead heat" },
        { ...lanes, B: { time: null, downs: 3, splits: [1, 2, 3] } },
        player,
      ),
      { big: null, under: null },
    );
  const won = big(
    { winner: "A", how: "king" },
    { ...lanes, A: { time: 50000 } },
  );
  assert.deepEqual(won, { big: "50.00", under: null });
});
