// The Speedway's walls (src/modes/speed/hall.js): set out once, in metres.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL, setOut, tune } from "../../src/modes/speed/hall.js";
import { tune as place } from "../../src/modes/speed/speedway.js";

test("a wall stays inside its own length and height, and no chequers stand behind a timing board", () => {
  const layers = setOut(2 * place.sideX, place.spacing, place.wallH);
  const { from, square } = tune.chequer;
  const inside = (walls, half) => {
    for (const [colour, polys] of walls) {
      assert.ok(polys.length, colour);
      for (const p of polys)
        for (let i = 0; i < p.length; i += 2) {
          assert.ok(Math.abs(p[i]) <= half + 1e-6, `${colour} ${p[i]}`);
          assert.ok(p[i + 1] >= 0 && p[i + 1] <= place.wallH + 1e-6);
        }
    }
  };
  inside(layers, place.sideX);
  const length = place.wallY - place.backY;
  inside(setOut(length, place.sideBay, place.wallH), length / 2);
  const band = layers
    .filter(([colour]) => HALL.chequer.includes(colour))
    .flatMap(([, polys]) => polys)
    .filter((p) => p[1] >= from - 1e-9 && p[1] < from + 2 * square);
  assert.ok(band.length > 50);
  for (const lane of [-2, -1, 0, 1, 2]) {
    const x = lane * place.spacing;
    const { half, edge } = place.board;
    for (const p of band)
      assert.ok(
        Math.max(p[0], p[2]) <= x - half - edge ||
          Math.min(p[0], p[2]) >= x + half + edge,
      );
  }
});
