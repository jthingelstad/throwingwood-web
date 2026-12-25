// Game.resize lays the screen out again when the header's height changes, asked from an
// observer that runs after the frame is drawn. Setting a canvas's size wipes it, even to
// the same size, so the pitch showed as an empty page for a frame each time a pill came or
// went (found by playing a shared match, 2026-12-25).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.ts";

test("a new header height keeps the picture; a new window size sizes the canvas", (t) => {
  const kept = {
    window: globalThis.window,
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  };
  t.after(() => Object.assign(globalThis, kept));
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.document = { documentElement: {} };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "0" });
  const wiped = [];
  const size = { width: 0, height: 0 };
  const canvas = {};
  for (const k of ["width", "height"])
    Object.defineProperty(canvas, k, {
      get: () => size[k],
      set: (v) => {
        size[k] = v;
        wiped.push(k);
      },
    });
  let page = { W: 1194, H: 834 };
  const game = Object.assign(Object.create(Game.prototype), {
    canvas,
    pageSize: () => page,
    pitchOn: () => true,
    cancelSwipe: () => {},
    placeRoom: () => {},
    railH: 60,
  });
  game.resize();
  assert.deepEqual(size, { width: 2388, height: 1668 });
  wiped.length = 0;
  game.setRailH(96);
  assert.equal(game.railH, 96);
  assert.deepEqual(wiped, []);
  page = { W: 834, H: 1194 };
  game.resize();
  assert.deepEqual(size, { width: 1668, height: 2388 });
});
