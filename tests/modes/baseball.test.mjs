// Baseball Kubb's own page parts (src/modes/baseball/): its words, its line score and its
// park, on the fixture views. Goes with the folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import fixtures from "../../src/modes/baseball/fixtures.js";
import {
  bagPlaces,
  homeIsNear,
  makeBallpark,
} from "../../src/modes/baseball/ballpark.js";
import { cells } from "../../src/modes/baseball/score.js";
import {
  batting,
  brief,
  finish,
  flash,
  halfCard,
  ordinal,
  status,
} from "../../src/modes/baseball/words.js";
import { SCENES, takesScene } from "../../src/render/scenes.js";

const name = (X) => (X === "A" ? "Mighty Maple" : "Computer");
const step = (label) => fixtures.steps.find((s) => s.label === label);
const view = (label) => step(label).view;
const event = (v, kind) => v.events.find((e) => e.kind === kind);

// A camera at (x, y, h) that looks at a point of the ground (camera.js's own fields).
function lookAt({ x, y, h, tx, ty, f }) {
  const [dx, dy, dz] = [tx - x, ty - y, -h];
  const l = Math.hypot(dx, dy, dz);
  const [fx, fy, fz] = [dx / l, dy / l, dz / l];
  const flat = Math.hypot(fx, fy) || 1;
  const [rx, ry] = [fy / flat, -fx / flat];
  const up = { ux: ry * fz, uy: -rx * fz, uz: rx * fy - ry * fx };
  return {
    px: x,
    py: y,
    pz: h,
    fx,
    fy,
    fz,
    rx,
    ry,
    rz: 0,
    ...up,
    f,
    cx: 200,
    cy: 120,
  };
}

test("the ballpark is no scene of Kubb's", () => {
  assert.equal(makeBallpark().id, "ballpark");
  assert.equal(takesScene("ballpark"), false);
  assert.ok(!JSON.stringify(SCENES).includes("ballpark"));
});

test("home plate is behind the home side's end, whoever throws", () => {
  const v = view("At bat"); // A is home
  assert.equal(homeIsNear({ variant: v, pitchFrame: "A" }), true);
  assert.equal(homeIsNear({ variant: v, pitchFrame: "B" }), false);
  // nobody is home before the choice
  assert.equal(homeIsNear({ variant: view("Lag"), pitchFrame: "B" }), true);
});

test("the park draws from any camera, near or far, level or looking down", () => {
  const ctx = new Proxy(
    {},
    {
      get: (_, k) =>
        k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {},
      set: () => true,
    },
  );
  const look = makeBallpark();
  const B = { left: -200, right: 600, top: -200, bottom: 440 };
  for (const y of [-6, -3, 0, 3, 5, 8, 11])
    for (const h of [0.6, 1.8, 3.4, 9])
      for (const x of [-6, 0, 2, 7])
        for (const [tx, ty] of [
          [0, 4],
          [0, 8],
          [2, 0],
          [-3, 5],
        ]) {
          const cam = lookAt({ x, y, h, tx, ty, f: 420 });
          for (const pitchFrame of ["A", "B"]) {
            const scene = { variant: view("At bat"), pitchFrame, items: [] };
            for (const part of ["sky", "beyond", "scenery"])
              look[part](ctx, cam, 1, B, {}, scene);
          }
        }
});

test("a bag lies at each place of both baselines, and under a kubb that joined", () => {
  assert.equal(bagPlaces([]).length, 10);
  const joined = { kind: "kubb", x: 0.5, y: 8 };
  assert.equal(bagPlaces([joined]).length, 11);
  assert.equal(bagPlaces([{ ...joined, x: 1.02 }]).length, 10);
  // on its side, and in the field
  assert.equal(bagPlaces([{ ...joined, qx: 0.7071 }]).length, 10);
  assert.equal(bagPlaces([{ ...joined, y: 6 }]).length, 10);
});

test("the line score: the inning being played, what is not played, the ninth not needed", () => {
  const mid = view("At bat");
  assert.deepEqual(
    cells(mid, "A").map((c) => c.text),
    [0, 2, 0, 1, "", "", "", "", ""],
  );
  assert.deepEqual(
    cells(mid, "A").map((c) => c.now),
    [false, false, false, true, false, false, false, false, false],
  );
  assert.ok(cells(mid, "B").every((c) => !c.now));
  assert.equal(cells(view("Final"), "A")[8].text, "X");
  assert.equal(cells(view("Final"), "B")[8].text, 2);
});

test("who bats", () => {
  assert.equal(batting(view("At bat")), "A");
  assert.equal(batting(view("End, no runs")), "B");
  assert.equal(batting(view("Tied after nine")), "B");
  assert.equal(batting(view("Throw-off hit")), "A");
});

test("the line under the score", () => {
  const say = (label) => status(view(label), step(label).need, name);
  assert.equal(say("At bat"), "Bottom 4th · Mighty Maple at bat");
  assert.equal(say("Inkast"), "Bottom 4th · Mighty Maple inkasts, 2 of 3");
  assert.equal(
    say("Strike two"),
    "Bottom 4th · Mighty Maple, one strike to go",
  );
  assert.equal(say("Throw-off hit"), "Throw-off, round 1 · Mighty Maple");
  assert.equal(say("Final"), "Final");
});

test("each event is said once, or not at all", () => {
  const said = (label, kind) => {
    const v = view(label);
    return flash(event(v, kind), v, name);
  };
  assert.equal(said("A run", "run").word, "Run!");
  assert.equal(said("A run", "run").sub, "+1 · 2 this inning");
  assert.equal(said("Three runs", "run").word, "3 runs!");
  assert.equal(said("Strike two", "strike").sub, "One more ends the half");
  assert.match(said("The king too soon", "strike").sub, /too soon/);
  assert.equal(said("Walk-off", "half").word, "Walk-off!");
  assert.equal(said("Walk-off", "final"), null);
  assert.equal(said("Middle, survivors", "joined"), null);
  assert.equal(said("Middle, survivors", "half"), null);
  // the base stood up again: the strike says so, or this does
  const v = {
    ...view("At bat"),
    events: [{ kind: "returned", kubbs: ["b1"] }],
  };
  assert.equal(flash(v.events[0], v, name).word, "Too soon");
  v.events.push({ kind: "strike", n: 1, why: "base" });
  assert.equal(flash(v.events[0], v, name), null);
});

test("the card between halves names the half just played", () => {
  const card = (label) => {
    const v = view(label);
    return halfCard(event(v, "half"), v, step(label).need, name);
  };
  const four = card("Middle, survivors");
  assert.equal(four.title, "Middle of the 4th");
  assert.equal(four.go, "Bottom of the 4th");
  assert.match(four.rows[1].text, /They join Mighty Maple’s baseline/);
  assert.match(four.rows[2].text, /inkasts four kubbs/);
  const five = card("End, no runs");
  assert.equal(five.title, "End of the 4th");
  assert.equal(five.go, "Top of the 5th");
  assert.match(card("Into the ninth").rows.at(-1).text, /one to tie and two/);
  assert.equal(card("Tied after nine").title, "Throw-off");
  // a game that is over has its own page
  assert.equal(card("Walk-off"), null);
});

test("the final says who won and how", () => {
  const end = (label, me) => {
    const s = step(label);
    return finish(s.need, s.view, name, me);
  };
  assert.equal(end("Final").title, "Mighty Maple wins 13 to 11");
  assert.equal(end("Final", "A").title, "You win 13 to 11");
  assert.match(end("Final").line, /bottom was not needed/);
  assert.match(end("Walk-off").line, /walk-off/);
  assert.equal(end("Final, throw-off").title, "Computer wins the throw-off");
  assert.match(end("Final, throw-off").line, /round 2/);
});

test("a game in a few words", () => {
  assert.equal(brief(view("At bat")), "Bottom of the 4th, 3 to 3");
  assert.equal(brief(view("Final")), "Final, 13 to 11");
  assert.equal(brief(view("Lag")), "The lag");
});

test("ordinals", () => {
  assert.deepEqual([1, 2, 3, 4, 9, 11].map(ordinal), [
    "1st",
    "2nd",
    "3rd",
    "4th",
    "9th",
    "11th",
  ]);
});
