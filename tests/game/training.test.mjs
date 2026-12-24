// Training's words and its call camera (src/training/), without a page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { projectView, unprojectView } from "../../src/render/camera.js";
import { callCamera, FIT } from "../../src/training/camera.js";
import { bothOf, lines, markLine, title } from "../../src/training/words.js";

const choices = [
  { id: "across", name: "Step across", x: -1.3, y: 0, batons: 1.11 },
  { id: "half", name: "Half a step", x: -0.15, y: 0, batons: 2.05 },
  { id: "behind", name: "Straight behind", x: 1, y: 0, batons: 1.85 },
];
const over = (choice, more = {}) => ({
  of: 2,
  score: 0,
  goal: 2,
  choices,
  call: { choice, best: "across", right: choice === "across" },
  ...more,
});

test("the call and the throw are marked apart", () => {
  const missed = over("across");
  assert.equal(title(missed), "Good call");
  assert.deepEqual(lines(missed), [
    "Your call: Step across. Right.",
    "Your throw: 0 kubbs of 2 down.",
  ]);
  const lucky = over("behind", { score: 2 });
  assert.equal(title(lucky), "Not that spot");
  assert.match(lines(lucky)[0], /Step across is better/);
  assert.match(lines(lucky)[1], /2 kubbs of 2 down/);
});

test("WATCH BOTH always has two to compare, the best first", () => {
  assert.deepEqual(bothOf(over("behind")), ["across", "behind"]);
  assert.deepEqual(bothOf(over("across")), ["across", "half"]);
  assert.deepEqual(bothOf({ score: 3, of: 5 }), []);
});

test("a throwing drill says its score, its goal and whose mark is whose", () => {
  const t = { of: 5, score: 2, goal: 3, met: false };
  assert.equal(title(t), "2 of 5");
  assert.deepEqual(lines(t), ["The goal is 3."]);
  assert.equal(title({ ...t, king: true }), "The king fell");
  const posted = { kind: "posted", unit: "kubbs", measured: 2.52, who: "A B" };
  assert.equal(markLine(posted, t), "A B posted 2.52 in six.");
});

test("every spot and kubb of a call is in its box, and where the ground is", () => {
  const points = [...choices, { x: 1, y: 4.6 }, { x: 1.12, y: 4.84 }];
  for (const box of [
    { left: 64, right: 311, top: 290, bottom: 690 },
    { left: 64, right: 780, top: 130, bottom: 306 },
    { left: 64, right: 1216, top: 270, bottom: 700 },
  ]) {
    const cam = callCamera(points, box);
    for (const p of points) {
      const [x, y] = projectView({ fit: FIT }, cam, p.x, p.y, 0);
      assert.ok(x >= box.left - 1 && x <= box.right + 1, `x ${x}`);
      assert.ok(y >= box.top - 1 && y <= box.bottom + 1, `y ${y}`);
      const back = unprojectView({ fit: FIT }, cam, x, y);
      assert.ok(Math.hypot(back.x - p.x, back.y - p.y) < 1e-6);
    }
    const xs = choices.map(
      (c) => projectView({ fit: FIT }, cam, c.x, c.y, 0)[0],
    );
    assert.ok(xs[1] - xs[0] >= 48, "a thumb between the spots");
  }
});
