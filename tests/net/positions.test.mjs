// The positions a match on one device keeps and sends (src/net/positions.js, API.md
// "game", "positions"): few enough whatever its length, packed small, and read back to the
// letter or not at all.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  POSITIONS_MAX,
  keepPosition,
  packPositions,
  positionsOfTrail,
  unpackPositions,
} from "../../src/net/positions.js";

const start = JSON.stringify({ opts: { teams: "Brave Birch".repeat(50) } });
const at = (i) =>
  `${start.slice(0, -1)},"at":${i},"sheet":"${"@a 1.5 é\n".repeat(i)}"}`;
const trailOf = () => ({
  kind: "match",
  start,
  actions: [],
  hashes: [],
  now: start,
});
const engineAt = (trail) => ({
  hash: () => ({ hash: `h${trail.now.length}` }),
});
function play(trail, n, type = "throw") {
  const engine = engineAt(trail);
  for (let k = 0; k < n; k += 1) {
    trail.actions.push({ type });
    trail.now = at(trail.actions.length);
    trail.hashes.push(engine.hash().hash);
    keepPosition(trail, engine);
  }
}

test("a match keeps a position every few throws, further apart as it grows", () => {
  const trail = trailOf();
  play(trail, 30);
  assert.deepEqual(
    positionsOfTrail(trail).map(([i]) => i),
    [3, 6, 9, 12, 15, 18, 21, 24, 27],
    "none after the last action",
  );
  play(trail, 600);
  const list = positionsOfTrail(trail);
  assert.ok(
    list.length <= POSITIONS_MAX && list.length >= POSITIONS_MAX / 2 - 1,
  );
  const gaps = list.map(([i], k) => i - (list[k - 1]?.[0] ?? 0));
  assert.equal(Math.max(...gaps), Math.min(...gaps), "evenly");
  for (const [i, text] of list) assert.equal(text, at(i));
  // what is no throw costs a check nothing, and is not counted
  const raises = trailOf();
  play(raises, 50, "raise");
  assert.deepEqual(positionsOfTrail(raises), []);
  assert.equal(keepPosition({ kind: "practice" }), false);
  assert.equal(keepPosition(null), false);
});

test("a frame's several actions have one position, after the last of them", () => {
  const trail = trailOf();
  const now = at(4);
  trail.now = now;
  const engine = engineAt(trail);
  for (const hash of ["other", "another", "third", engine.hash().hash]) {
    trail.actions.push({ type: "throw" });
    trail.hashes.push(hash);
    keepPosition(trail, engine);
  }
  assert.deepEqual(trail.positions.list, [[4, now]]);
});

test("packed positions read back to the letter, and small", () => {
  const list = [3, 6, 9, 40].map((i) => [i, at(i)]);
  const packed = JSON.parse(JSON.stringify(packPositions(start, list)));
  assert.deepEqual(unpackPositions(start, packed), list);
  assert.ok(
    JSON.stringify(packed).length < JSON.stringify(list).length / 4,
    JSON.stringify(packed).length,
  );
  // a client that packs nothing sends whole snapshots the same way
  assert.deepEqual(unpackPositions(start, [[3, ["whole"]]]), [[3, "whole"]]);
});

test("what is not a list of positions reads as none", () => {
  for (const bad of [
    null,
    "x",
    {},
    [],
    [null],
    [[1]],
    [[1, "x"]],
    [[1, [0]]],
    [[1, [0, 0]]],
    [[1, [-1, 5]]],
    [[1, [0, start.length + 1]]],
    [[1, [0.5, 2]]],
    [[1, [null, 2]]],
    Array(65).fill([1, ["x"]]),
    // text that doubles and doubles
    Array.from({ length: 40 }, (_, k) => [
      k + 1,
      k ? [0, 2 ** (k + 9), 0, 2 ** (k + 9)] : ["x".repeat(1024)],
    ]),
  ])
    assert.equal(unpackPositions(start, bad), null);
  assert.equal(unpackPositions(null, [[1, ["x"]]]), null);
});
