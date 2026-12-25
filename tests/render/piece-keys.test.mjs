// A race's lane keeps every baton thrown, each with the engine's one id ("baton1"): the
// throw's blur and the Speedway must tell them apart, or the baton lying where the last
// throw fell is drawn as a row of batons out to the one in flight (Jamie, 2026-12-22:
// "The baton has multiple images when rotating").
import { test } from "node:test";
import assert from "node:assert/strict";
import { pieceKeys } from "../../src/render/piece-keys.ts";
import { Stage } from "../../src/render/scenes.ts";
import { tune } from "../../src/render/world.ts";
import { Rivals } from "../../src/modes/speed/rivals.ts";

// a turn of `deg` about x as a quaternion
const turn = (deg) => {
  const h = (deg * Math.PI) / 360;
  return { qw: Math.cos(h), qx: -Math.sin(h), qy: 0, qz: 0 };
};
// the last throw's baton where it fell, flat, and this throw's in the air
const lying = {
  id: "baton1",
  kind: "baton",
  x: 0,
  y: 7.85,
  z: 0.02,
  ...turn(270),
};
const flying = (i, step) => ({
  id: "baton1",
  kind: "baton",
  x: -1,
  y: 1.7 + 0.15 * i,
  z: 1.1,
  ...turn(140 + step * i),
});

// The batons the renderer draws for a frame: each once, and a blurred one
// (render/world.ts drawSpin) tune.spinGhosts times more.
const drawn = (items) =>
  items
    .filter((it) => it.kind === "baton")
    .reduce((n, it) => n + 1 + (it.spin > 0 ? tune.spinGhosts : 0), 0);

function flight(step, frames = 40) {
  const stage = new Stage({ reduced: false });
  stage.watch({});
  const counts = [];
  for (let i = 0; i < frames; i++) {
    const items = [lying, flying(i, step)];
    stage.observe(items, i / 60);
    const shown = stage.spun(items);
    assert.equal(
      shown[0].spin ?? 0,
      0,
      `frame ${i}: the baton lying still is not blurred`,
    );
    counts.push(drawn(shown));
  }
  return counts;
}

test("pieceKeys: an id met again gets its own key", () => {
  assert.deepEqual(
    pieceKeys([
      { id: "baton1" },
      { id: "a1" },
      { id: "baton1" },
      {},
      { id: "baton1" },
    ]),
    ["baton1", "a1", "baton1#2", null, "baton1#3"],
  );
});

test("a throw's flight with the last baton lying on the pitch: two batons each frame", () => {
  // the baton's own turn at race speed, about 7 degrees a frame (a recorded race throw)
  assert.deepEqual(flight(7.4), Array(40).fill(2));
});

test("a baton turning faster than the frames show is still blurred, alone", () => {
  // 120 degrees a frame: the one in flight sweeps, the one lying is drawn once
  const counts = flight(120);
  assert.ok(
    counts.slice(1).every((n) => n === 2 + tune.spinGhosts),
    String(counts),
  );
});

test("the Speedway eases each baton from its own place, not another's", () => {
  const rivals = new Rivals();
  const at = 1000;
  rivals.take("B", {}, [lying], 0, at);
  rivals.at("B", 0, at);
  rivals.take("B", {}, [lying, { ...lying, y: 7.2, z: 0.02 }], 0, at);
  const mid = rivals.at("B", 0, at + 100);
  assert.equal(mid[0].y, 7.85, "the old baton stays put");
  assert.equal(
    mid[1].y,
    7.2,
    "the new one, met for the first time, is where it is",
  );
});
