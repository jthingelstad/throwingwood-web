// Speed Kubb's second game told to its player (src/modes/speed/many-view.ts, race.ts,
// field.ts, pages.ts): your place, how full your field is, who is in trouble, the callouts,
// and whose each sent kubb is. The views are the module's own fixtures.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Callouts,
  MINE,
  RIVALS,
  besides,
  byTrouble,
  callouts,
  colourOf,
  crackComing,
  danger,
  fieldOf,
  placeNow,
  shortName,
  tagOf,
  waitingFrom,
} from "../../src/modes/speed/many-view.ts";
import { layTags, makeField } from "../../src/modes/speed/field.ts";
import { kingRules, manyRules } from "../../src/modes/speed/pages.ts";
import { manyName } from "../../src/modes/speed/many-hud.ts";
import { Race } from "../../src/modes/speed/race.ts";
import fixtures from "../../src/modes/speed/fixtures.ts";

const step = (words) =>
  structuredClone(
    fixtures.steps.find((s) => s.label === `Second game: ${words}`).view,
  );
const calm = step("calm");
const full = step("full, a crack coming");
const cracked = step("cracked, one left");
// a race of engine 4.1, whose kubbs land with their lane's next baton
const batonwise = (words) => {
  const v = step(words);
  delete v.many.landGap;
  v.many.landMax = 2;
  return v;
};

test("your place and your field are the engine's", () => {
  assert.equal(placeNow(calm), 2);
  assert.deepEqual(fieldOf(calm, calm.lanes.A), { n: 1, max: 5 });
  assert.deepEqual(waitingFrom(full.lanes.A), ["H", "H"]);
});

test("a crack is seen coming: a full field and more on the way, after the grace", () => {
  assert.equal(crackComing(calm, calm.lanes.A), false);
  assert.equal(crackComing(full, full.lanes.A, 94000), true);
  const early = batonwise("full, a crack coming");
  early.many.graceUntil = 20000;
  assert.equal(crackComing(early, early.lanes.A, 19000), false, "the grace");
  // no more than landMax land on one baton
  const v = batonwise("calm");
  v.lanes.A.field = full.lanes.A.field.slice(0, 3);
  v.lanes.A.waiting = [{ from: "H", n: 9, at: 30000 }];
  assert.equal(crackComing(v, v.lanes.A), false);
  v.lanes.A.field = full.lanes.A.field.slice(0, 4);
  assert.equal(crackComing(v, v.lanes.A), true);
});

test("the warning: none, one crack left, the last one coming", () => {
  assert.equal(danger(full, "A", 94000), 0);
  assert.equal(danger(cracked, "A", 96000), 1);
  const v = step("full, a crack coming");
  v.lanes.A.cracks = 2;
  assert.equal(danger(v, "A", 94000), 2);
  v.lanes.A.out = "cracked";
  assert.equal(danger(v, "A", 94000), 0, "out: nothing left to warn of");
});

test("the tiles: the most cracks first, then the fullest, those out last", () => {
  assert.deepEqual(byTrouble(calm).slice(0, 2), ["B", "C"]);
  assert.equal(byTrouble(calm).at(-1), "D");
  assert.equal(byTrouble(calm).length, 7);
});

test("every rival has a colour and a number of its own", () => {
  const L = [..."BCDEFGH"];
  assert.deepEqual(
    L.map((X) => tagOf(calm.lanes[X], X)),
    ["1", "2", "3", "4", "5", "6", "7"],
  );
  assert.equal(new Set(L.map((X) => colourOf(calm, X))).size, 7);
  assert.deepEqual(
    L.map((X) => colourOf(calm, X)),
    RIVALS.slice(0, 7),
  );
  assert.equal(colourOf(calm, "A"), MINE);
  assert.equal(shortName(calm.lanes.E, "E"), "Bot 4");
  assert.equal(tagOf({ name: "Ada Birch" }, "B"), "AB");
  assert.equal(shortName({ name: "Ada Birch" }, "B"), "Ada Birch");
});

test("the two beside you are the nearest still in, and stay while they are", () => {
  assert.deepEqual(besides(calm), ["H", "B"]);
  const v = step("calm");
  v.lanes.B.out = "cracked";
  assert.deepEqual(besides(v, "A", ["H", "B"]), ["H", "C"]);
  for (const L of "CDEFG") v.lanes[L].out = "cracked";
  assert.deepEqual(besides(v, "A", ["H", "C"]), ["H", "C"], "one left");
});

test("one who goes out stays beside you a moment", () => {
  const race = new Race();
  race.take(step("calm"), "A");
  assert.deepEqual(race.beside(1000), ["H", "B"]);
  const v = step("calm");
  v.lanes.B.out = "cracked";
  race.take(v, "A");
  assert.deepEqual(race.beside(2000), ["H", "B"]);
  assert.deepEqual(race.beside(4900), ["H", "B"]);
  assert.deepEqual(race.beside(5100), ["H", "C"]);
});

test("your throw's outcome is told when its wood has done it", () => {
  const race = new Race();
  let t = 31000;
  race.source = () => t;
  const first = step("calm");
  race.take(first, "A");
  assert.equal(race.seen(), first);
  const next = step("calm");
  next.lanes.A.batons++;
  next.lanes.A.known = 32500;
  race.take(next, "A");
  assert.equal(race.seen(), first, "still in the air");
  t = 32500;
  assert.equal(race.seen(), next);
});

const said = (was, view) => callouts(was, view).map((c) => c.text);

test("the callouts: who cracked whom, who is out, what was sent", () => {
  assert.deepEqual(said(null, calm), []);
  assert.deepEqual(said(calm, calm), []);
  assert.deepEqual(said(full, cracked), ["Field full: cracked · 1 left"]);

  const mine = step("calm");
  mine.lanes.E.cracks = 1;
  mine.events = [{ kind: "crack", lane: "E", by: "A", at: 1, cracks: 1 }];
  assert.deepEqual(said(calm, mine), ["You cracked Bot 4"]);
  // a rival cracked by another rival is not worth a line
  mine.events[0].by = "C";
  assert.deepEqual(said(calm, mine), []);

  const out = step("calm");
  Object.assign(out.lanes.H, { out: "cracked", by: "C" });
  assert.deepEqual(said(calm, out), ["Bot 7 is out"]);
  out.lanes.H.by = "A";
  assert.deepEqual(said(calm, out), ["You put Bot 7 out"]);

  // a base kubb struck too early stands again: why, once
  const early = step("calm");
  early.lanes.A.last = { t: 30000, down: [], field: [], early: ["b2"] };
  assert.deepEqual(said(calm, early), ["Field kubbs first"]);
  assert.deepEqual(said(early, structuredClone(early)), []);

  const sent = step("calm");
  sent.many.attacks = [
    { from: "A", to: "C", n: 1, at: 32000 },
    { from: "F", to: "A", n: 2, at: 32500 },
    { from: "F", to: "G", n: 2, at: 32600 },
  ];
  assert.deepEqual(said(calm, sent), ["Bot 5 sent you 2", "Sent 1 to Bot 2"]);
});

test("two with one baton: said, unless what it did is the bigger news", () => {
  const took = (n, more) => {
    const v = step("calm");
    v.lanes.A.last = { t: 30000, down: [], field: [], early: [], took: n };
    v.many.attacks = [{ from: "A", to: "C", n, at: 32000 }];
    more?.(v);
    return v;
  };
  assert.deepEqual(said(calm, took(1)), ["Sent 1 to Bot 2"]);
  assert.deepEqual(said(calm, took(2)), ["Double!"]);
  assert.deepEqual(said(calm, took(3)), ["Triple!"]);
  assert.deepEqual(said(calm, took(4)), ["4 with one baton!"]);
  assert.deepEqual(said(took(2), took(2)), [], "once");
  // BACK in a replay, from a later throw to this one
  const later = took(1, (v) => (v.lanes.A.batons += 1));
  later.lanes.A.last.t = 33000;
  assert.deepEqual(said(later, took(2)), []);
  const cracked = took(2, (v) => {
    v.lanes.E.cracks = 1;
    v.events = [{ kind: "crack", lane: "E", by: "A", at: 1, cracks: 1 }];
  });
  assert.deepEqual(said(calm, cracked), ["You cracked Bot 4"]);
  const mine = took(2, (v) => {
    v.lanes.A.cracks = 1;
    v.events = [{ kind: "crack", lane: "A", by: "H", at: 1, cracks: 1 }];
  });
  assert.deepEqual(said(calm, mine), ["Field full: cracked · 2 left"]);
  const early = took(2, (v) => (v.lanes.A.last.early = ["b1"]));
  assert.deepEqual(said(calm, early), ["Double!"]);
});

test("the numbers over sent kubbs stay clear of each other and of the kubbs", () => {
  // five close together, as they land (11 cm apart at the nearest)
  const at = [
    [100, 200, 5.0],
    [111, 192, 5.2],
    [108, 186, 5.3],
    [125, 190, 5.25],
    [96, 170, 5.8],
  ];
  const tags = at.map(([x, y, far], i) => ({
    it: { id: `a${6 + i}`, y: far },
    x,
    y,
    w: 20,
    h: 20,
  }));
  const bodies = tags.map((t) => ({
    it: t.it,
    x0: t.x - 4,
    x1: t.x + 4,
    y0: t.y,
    y1: t.y + 18,
  }));
  const laid = layTags(tags, bodies, 2);
  assert.equal(laid.length, 5);
  const box = (l) => [l.x - 10, l.y - 10, l.x + 10, l.y + 10];
  const over = (a, b) =>
    a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  laid.forEach((l, i) => {
    assert.ok(l.y + 10 < l.top, "over its own kubb");
    for (const m of laid.slice(i + 1))
      assert.ok(!over(box(l), box(m)), `${l.it.id} over ${m.it.id}`);
    for (const b of bodies)
      assert.ok(!over(box(l), [b.x0, b.y0, b.x1, b.y1]), "over a kubb");
  });
  // one alone stands right over its kubb
  const [one] = layTags(tags.slice(0, 1), bodies.slice(0, 1), 2);
  assert.equal(one.y, 200 - 2 - 10);
});

test("one callout at a time, the weightier first, none about long ago", () => {
  const c = new Callouts({ hold: 1000, stay: 2000, stale: 1500 });
  c.push(
    [
      { rank: 1, text: "small" },
      { rank: 3, text: "big" },
    ],
    0,
  );
  assert.equal(c.at(0).text, "big");
  assert.equal(c.at(500).text, "big", "held");
  assert.equal(c.at(1000).text, "small");
  c.push([{ rank: 2, text: "old" }], 1100);
  assert.equal(c.at(2700)?.text, "small", "stale by the time there is room");
  assert.equal(c.at(3000), null);
});

test("a sent kubb is in its sender's colour and number, and not there until it lands", () => {
  const race = new Race();
  let t = 0;
  race.source = () => t;
  const v = step("calm"); // one from H, landing at 0
  v.lanes.A.field[0].at = 500;
  race.take(v, "A");
  const field = makeField(race, { reduced: true });
  const k = v.lanes.A.field[0];
  const items = [
    { id: "b1", kind: "kubb", team: "B", x: 0, y: 8, z: 0.075 },
    { id: k.id, kind: "kubb", team: "A", x: k.x, y: k.y, z: 0.075 },
  ];
  assert.deepEqual(
    field.pieces(items).map((p) => p.id),
    ["b1"],
    "still in the air",
  );
  t = 500;
  const [base, sent] = field.pieces(items);
  assert.equal(base, items[0], "a kubb of the baseline is as it was");
  assert.equal(sent.fill, colourOf(v, "H"));
  assert.equal(sent.sent.tag, "7");
  // knocked down, it keeps its colour and has no number over it
  v.lanes.A.field = [];
  const down = field.pieces([{ ...items[1], toppled: true }])[0];
  assert.equal(down.fill, colourOf(v, "H"));
  assert.equal(down.sent, undefined);
  // King Race's pieces are its own
  race.take(fixtures.steps[3].view, "A");
  assert.equal(field.pieces(items), items);
});

test("How it plays says the rules of the game you are in", () => {
  const words = manyRules(calm).join(" ");
  assert.match(words, /^8 players/);
  assert.match(words, /field holds 5/);
  assert.match(words, /3 cracks and you are out/);
  const v = step("calm");
  v.many.fieldMax = 6;
  assert.match(manyRules(v).join(" "), /field holds 6/, "the view's numbers");
  assert.match(manyRules(null).join(" "), /^8 players/, "from Home, no view");
  assert.match(kingRules().join(" "), /First king down wins/);
});

test("a computer has one name all through the second game, its end included", () => {
  const view = {
    lanes: {
      A: { name: "Ada" },
      B: { cpu: true, name: "Beginner Bot" },
      C: { name: "Oak" },
    },
  };
  assert.equal(manyName(null, view, "A", "A"), "You");
  assert.equal(manyName(null, view, "B", "A"), shortName(view.lanes.B, "B"));
  assert.equal(manyName(null, view, "C", "A"), "Oak");
});
