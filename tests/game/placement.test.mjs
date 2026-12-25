import test from "node:test";
import assert from "node:assert/strict";
import { modePlace, onLine } from "../../src/game/placement.ts";

const free = [
  { x0: -2, y0: 0, x1: -1, y1: 0 },
  { x0: 0, y0: 0, x1: 0.5, y1: 0 },
  { x0: 1.5, y0: 0, x1: 2, y1: 0 },
];

test("a place pointed at is the nearest free one on the line", () => {
  assert.deepEqual(onLine(free, -1.4), { x: -1.4, y: 0 });
  assert.deepEqual(onLine(free, -0.7), { x: -1, y: 0 });
  assert.deepEqual(onLine(free, -0.3), { x: 0, y: 0 });
  assert.deepEqual(onLine(free, 9), { x: 2, y: 0 });
});

test("a step goes past a taken stretch, both ways, and stops at the ends", () => {
  assert.equal(onLine(free, -0.95, -1).x, 0);
  assert.equal(onLine(free, -0.05, 0).x, -1);
  assert.equal(onLine(free, 0.55, 0.5).x, 1.5);
  assert.equal(onLine(free, 1.45, 1.5).x, 0.5);
  assert.equal(onLine(free, 2.05, 2).x, 2);
  assert.equal(onLine(free, -2.05, -2).x, -2);
  assert.equal(onLine(free, 0, 0).x, 0, "a step up or down");
});

test("stretches seen from the other end, right to left", () => {
  const turned = free.map((s) => ({
    x0: 0 - s.x0,
    y0: 8,
    x1: 0 - s.x1,
    y1: 8,
  }));
  assert.deepEqual(onLine(turned, 1.4), { x: 1.4, y: 8 });
  assert.equal(onLine(turned, 0.95, 1).x, 0);
});

test("only a mode's question with somewhere to stand is a kubb to place", () => {
  const place = { kubb: "a2", at: { x: 0, y: 0 }, free };
  assert.equal(modePlace({ kind: "variant", variant: { place } }), place);
  assert.equal(modePlace({ kind: "variant", variant: {} }), null);
  assert.equal(modePlace({ kind: "throw", variant: { place } }), null);
  assert.equal(modePlace({ kind: "punish" }), null);
  assert.equal(modePlace(null), null);
});
