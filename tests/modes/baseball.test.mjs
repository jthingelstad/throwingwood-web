// Baseball Kubb's own page parts (src/modes/baseball/): its words, its line score and its
// park, on the fixture views. Goes with the folder.
import fs from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import fixtures from "../../src/modes/baseball/fixtures.ts";
import {
  markFirst,
  homeIsNear,
  makeBallpark,
} from "../../src/modes/baseball/ballpark.ts";
import { cells, onKings } from "../../src/modes/baseball/score.ts";
import {
  batting,
  brief,
  finish,
  firstLine,
  flash,
  halfCard,
  inningsOf,
  lagSays,
  lastInning,
  ordinal,
  saidOf,
  status,
} from "../../src/modes/baseball/words.ts";
import { SCENES, takesScene } from "../../src/render/scenes.ts";

const name = (X) => (X === "A" ? "Mighty Maple" : "Computer");
const step = (label) => fixtures.steps.find((s) => s.label === label);
const view = (label) => step(label).view;
const event = (v, kind) => v.events.find((e) => e.kind === kind);

// A camera at (x, y, h) that looks at a point of the ground (camera.ts's own fields).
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

test("on a side of several the line names the batter, and a sentence says whose side", () => {
  const view = {
    phase: "play",
    half: "top",
    away: "A",
    inning: 3,
    innings: 6,
    strikes: 0,
    line: { A: { R: 0 }, B: { R: 0 } },
  };
  const need = { kind: "throw", side: "A", setup: { kind: "throw" } };
  const ctx = {
    side: (X) => ({
      name: X === "A" ? "Us" : "Them",
      said: X === "A" ? "Your side" : "The other side",
    }),
  };
  const said = saidOf(ctx);
  assert.equal(status(view, need, said, "Ada"), "Top 3rd · Ada at bat");
  assert.equal(
    status(view, { kind: "raise", side: "B" }, said, "Ada"),
    "Top 3rd · The other side raises",
  );
  assert.equal(saidOf({ side: () => ({ name: "Bo" }) })("B"), "Bo");
});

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

test("a field kubb on the baseline is painted red, on the small map too", () => {
  const items = [
    { kind: "kubb", id: "b1", x: 0, y: 8 },
    { kind: "kubb", id: "a2", x: 1, y: 8 },
    { kind: "king", id: "king", x: 0, y: 4 },
  ];
  assert.equal(markFirst(items, []), items);
  assert.equal(markFirst(items, undefined), items);
  const got = markFirst(items, [{ id: "a2", x: 1, y: 8 }]);
  assert.deepEqual([got[0], got[2]], [items[0], items[2]]);
  assert.ok(got[1].wood && got[1].fill);
  assert.equal(items[1].wood, undefined);
});

test("the batter is told to hit the red kubb first, only when throwing batons", () => {
  const v = { first: [{ id: "a2" }] };
  const bat = { kind: "throw", setup: { kind: "throw" } };
  assert.equal(firstLine(v, bat), "Hit the red kubb first");
  assert.equal(
    firstLine({ first: [{ id: "a2" }, { id: "a3" }] }, bat),
    "Hit the red kubbs first",
  );
  assert.equal(firstLine(v, { kind: "throw", setup: { kind: "toss" } }), "");
  assert.equal(firstLine(v, { kind: "raise" }), "");
  assert.equal(firstLine({ first: [] }, bat), "");
  assert.equal(firstLine({}, bat), "", "an older engine's view");
});

test("the card between halves says who places the kubbs left standing", () => {
  const s = fixtures.steps.find((x) => x.label === "Middle, survivors");
  const half = s.view.events.find((e) => e.kind === "half");
  const rows = (left) =>
    halfCard(
      half,
      { ...s.view, place: { ...s.view.place, left } },
      s.need,
      name,
    ).rows.map((r) => r.text);
  assert.match(
    rows(1).join(" "),
    /One field kubb was left standing\. .+ places it/,
  );
  assert.match(rows(2).join(" "), /Two field kubbs .+ places them/);
  assert.doesNotMatch(rows(2).join(" "), /inkast/i);
});

test("a game of six never says nine, from the view", () => {
  assert.equal(inningsOf(view("At bat")), 6);
  // a view that does not say takes its line's length
  const { innings, ...bare } = view("At bat");
  assert.equal(innings, 6);
  assert.equal(inningsOf(bare), 6);
  assert.equal(lastInning(view("Into the last")), true);
  assert.equal(lastInning(view("At bat")), false);
  for (const s of fixtures.steps) {
    if (s.view.innings === 9) continue;
    for (const said of [
      status(s.view, s.need, name),
      brief(s.view),
      ...(s.view.events ?? []).map((e) =>
        JSON.stringify([
          flash(e, s.view, name),
          e.kind === "half" ? halfCard(e, s.view, s.need, name) : null,
        ]),
      ),
      s.need?.kind === "over"
        ? JSON.stringify(finish(s.need, s.view, name))
        : "",
    ])
      assert.doesNotMatch(String(said), /\bnine\b|ninth|\b9th\b/i, s.label);
  }
});

test("the line score: the inning being played, what is not played, the last not needed", () => {
  const mid = view("At bat");
  assert.deepEqual(
    cells(mid, "A").map((c) => c.text),
    [0, 2, 0, 1, "", ""],
  );
  assert.deepEqual(
    cells(mid, "A").map((c) => c.now),
    [false, false, false, true, false, false],
  );
  assert.ok(cells(mid, "B").every((c) => !c.now));
  assert.equal(cells(view("Final"), "A")[5].text, "X");
  assert.equal(cells(view("Final"), "B")[5].text, 0);
  // a top-half early king: home's half begins with the run it was given, in its cell
  const early = view("Early king");
  assert.equal(cells(early, "A")[4].text, 1);
  assert.equal(cells(early, "A")[4].now, true);
  assert.equal(cells(early, "B")[4].text, 0);
});

test("who bats", () => {
  assert.equal(batting(view("At bat")), "A");
  assert.equal(batting(view("End, no runs")), "B");
  assert.equal(batting(view("Tied after six")), "B");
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
  // unless it was the half's last baton
  const last = structuredClone(view("Strike two"));
  last.events.push({ kind: "half" });
  assert.equal(flash(event(last, "strike"), last, name).sub, null);
  assert.equal(said("The king", "king").sub, "+1 run · +1 king");
  assert.match(said("King on the rebound", "king").sub, /On the rebound/);
  // the early king: who got the run, said plainly
  assert.equal(said("Early king", "early").word, "Early king");
  assert.equal(
    said("Early king", "early").sub,
    "Mighty Maple gets a run and a king",
  );
  // a base back up because the baton hit it before the last field kubb
  assert.equal(said("No run", "returned").word, "No run");
  assert.match(said("No run", "returned").sub, /before the last field kubb/);
  // its field event is not said: the one moment is "No run"
  assert.equal(said("No run", "field"), null);
  // a base that fell while a field kubb stands is said only when there is no strike
  const standing = structuredClone(view("No run"));
  standing.events = [
    { kind: "returned", kubbs: ["b4"], why: "field" },
    { kind: "strike", n: 1, why: "base" },
  ];
  const ev = standing.events[0];
  assert.equal(flash(ev, standing, name), null);
  assert.match(said("Six more", "refill").sub, /last inning/);
  assert.equal(said("Walk-off", "half").word, "Walk-off!");
  assert.equal(said("Walk-off", "final"), null);
  // a kubb placed by hand was seen to be placed
  const placed = {
    ...view("At bat"),
    events: [{ kind: "joined", kubbs: ["a2"] }],
  };
  assert.equal(flash(placed.events[0], placed, name), null);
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
  assert.match(four.rows[1].text, /Mighty Maple places them on the baseline/);
  // the inkast is not said until they stand
  assert.equal(four.rows.length, 2);
  const five = card("End, no runs");
  assert.equal(five.title, "End of the 4th");
  assert.equal(five.go, "Top of the 5th");
  assert.match(card("Into the last").rows.at(-1).text, /one to tie and two/);
  assert.equal(card("Into the last").rows.at(-1).mark, "6");
  assert.equal(card("Tied after six").title, "Throw-off");
  assert.equal(card("Tied after six").eyebrow, "Tied after six");
  assert.match(card("Tied after six").rows.at(-1).text, /kings are level/);
  const early = card("Early king");
  assert.equal(early.eyebrow, "Early king");
  assert.equal(early.title, "Middle of the 5th");
  assert.match(
    early.rows.find((r) => r.mark === "K").text,
    /Mighty Maple gets a run and a king/,
  );
  // a game that is over has its own page
  assert.equal(card("Walk-off"), null);
});

test("the final says who won and how", () => {
  const end = (label, me) => {
    const s = step(label);
    return finish(s.need, s.view, name, me);
  };
  assert.equal(end("Final").title, "Mighty Maple wins 9 to 7");
  assert.equal(end("Final", "A").title, "You win 9 to 7");
  assert.equal(
    end("Final").line,
    "Home led after the top of the 6th, so the bottom was not needed.",
  );
  assert.equal(end("Walk-off").line, "A walk-off in the bottom of the 6th.");
  // given up: by the only player of a side, and by one of several for all of it
  const gaveUp = (named) => {
    const s = step("Final");
    const view = { ...s.view, how: "resigned", inning: 1 };
    return finish(
      { ...s.need, winner: "B" },
      { ...view, events: [] },
      named,
      "A",
    );
  };
  assert.equal(gaveUp(name).line, "You resigned in the 1st.");
  assert.equal(
    gaveUp((X) => (X === "A" ? "Your side" : "Ada")).line,
    "Your side resigned in the 1st.",
  );
  assert.equal(end("Final, throw-off").title, "Computer wins the throw-off");
  assert.match(end("Final, throw-off").line, /level on kings.*round 2/);
  // tied on runs, the most kings wins
  assert.equal(end("Final, on kings", "A").title, "You win on kings");
  // and the line and box scores mark the kings that did it
  assert.equal(onKings(view("Final, on kings")), "A");
  assert.equal(onKings(view("Final")), null);
  assert.equal(
    end("Final, on kings").line,
    "Tied 10 to 10 after six. Two kings to one settles it.",
  );
});

test("a game in a few words", () => {
  assert.equal(brief(view("At bat")), "Bottom of the 4th, 3 to 3");
  assert.equal(brief(view("Final")), "Final, 9 to 7");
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

// The engine's own views of rev 2 (kubb-engine 4.0.7, engine-baseball's tools): need()
// after every action of a whole computer game, and a scripted one with an early king in
// the top, a base struck before the last field kubb, and a king on the rebound.
const engineViews = (file) =>
  fs
    .readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

test("the engine's own views: six cells, every word said, never nine", () => {
  const game = engineViews("baseball-rev2-game.jsonl").map((need) => ({
    need,
    view: need.variant,
  }));
  const early = engineViews("baseball-rev2-early.jsonl").map(({ view }) => ({
    need: { kind: "throw" },
    view,
  }));
  const said = [];
  for (const { need, view } of [...game, ...early]) {
    for (const side of ["A", "B"]) assert.equal(cells(view, side).length, 6);
    said.push(status(view, need, name), brief(view, need));
    for (const e of view.events ?? []) {
      const f = flash(e, view, name);
      if (f) said.push(f.word, f.sub);
      const c = e.kind === "half" ? halfCard(e, view, need, name) : null;
      if (c) said.push(c.eyebrow, c.title, ...c.rows.map((r) => r.text));
    }
    if (need.kind === "over") said.push(finish(need, view, name, "A").line);
  }
  for (const t of said.filter(Boolean))
    assert.doesNotMatch(t, /\bnine\b|ninth|\b9th\b/i);
  const all = said.join("\n");
  assert.match(
    all,
    /Early king\nMighty Maple gets a run and a king|Early king\nComputer gets a run and a king/,
  );
  assert.match(
    all,
    /No run\nThe baton hit the base before the last field kubb/,
  );
  assert.match(all, /On the rebound · \+1 run · \+1 king/);
  assert.match(all, /A walk-off in the bottom of the 6th/);
  // the early king in the top: home's half begins with its run in its cell
  const given = early.find(({ view }) =>
    view.events?.some((e) => e.kind === "early"),
  ).view;
  const home = given.away === "A" ? "B" : "A";
  assert.equal(cells(given, home)[0].text, 1);
});

test("a game of nine is said as nine, to its last inning", () => {
  const last = view("Nine innings, last half");
  assert.equal(inningsOf(last), 9);
  assert.equal(lastInning(last), true);
  assert.equal(lastInning({ ...last, inning: 6 }), false);
  assert.equal(brief(last), "Bottom of the 9th, 19 to 22");
  const over = fixtures.steps.find((s) => s.label === "Nine innings, final");
  assert.equal(finish(over.need, over.view, name).line, "Nine full innings.");
});

test("the lag, once chosen: who won it and whether they bat first or last", () => {
  assert.equal(
    lagSays("B", { away: "A" }, name),
    "Computer won the lag and bats last",
  );
  assert.equal(
    lagSays("A", { away: "A" }, name),
    "Mighty Maple won the lag and bats first",
  );
});

test("a last inning ended by the away side's early king: the bottom was not needed", () => {
  const s = step("Final");
  const view = structuredClone(s.view);
  assert.equal(view.half, "top");
  // the run the early king gave is in home's cell, though home never batted
  view.line[view.away === "A" ? "B" : "A"].innings[5] = 1;
  assert.equal(
    finish(s.need, view, name).line,
    "Home led after the top of the 6th, so the bottom was not needed.",
  );
});
