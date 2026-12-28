// What became of the kubbs sent to you in Speed Kubb's second game: blocked, landed, or the
// one too many (src/modes/speed/many-view.ts landing, nextBaton, callouts; race.ts cracking;
// field.ts). tests/fixtures/speed-many-batons.json is the engine's own views (4.0.12) just
// before and after five batons of one game of eight computers, slimmed to what the page reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  Callouts,
  callouts,
  comingWords,
  landing,
  nextBaton,
  sentTo,
} from "../../src/modes/speed/many-view.ts";
import { CRACK_SHOW, Race } from "../../src/modes/speed/race.ts";
import { makeField } from "../../src/modes/speed/field.ts";

const BATONS = JSON.parse(
  fs.readFileSync("tests/fixtures/speed-many-batons.json", "utf8"),
);
const baton = (name) => structuredClone(BATONS[name]);
const news = ({ was, view }) => callouts(was, view)[0].text;

test("what a baton did to the kubbs sent is what the engine says it did", () => {
  for (const [name, { was, view }] of Object.entries(BATONS)) {
    const said = (kind) => view.events.filter((e) => e.kind === kind);
    const [land] = said("land");
    const got = landing(was, view);
    assert.equal(got.blocked, said("cancel")[0]?.n ?? 0, `${name}: blocked`);
    assert.equal(got.landed, land?.n ?? 0, `${name}: landed`);
    assert.equal(got.cracked, said("crack").length, `${name}: cracked`);
    assert.equal(got.by, said("crack")[0]?.by ?? null, `${name}: by`);
    assert.deepEqual(
      got.stood,
      (land?.kubbs ?? []).slice(0, got.stood.length).map((k) => k.from),
      `${name}: whose`,
    );
  }
  const { was } = baton("double");
  assert.equal(landing(was, was), null, "no baton of yours");
});

test("one line for a baton: how many it took, what that blocked, and why you cracked", () => {
  assert.equal(news(baton("double")), "Double! Blocked 2");
  assert.equal(news(baton("triple")), "Triple! Blocked 12");
  assert.equal(news(baton("cracked")), "Field full: cracked · 2 left");
  assert.equal(
    news(baton("blockedThenCracked")),
    "Blocked 4, then cracked · 2 left",
  );
  assert.equal(news(baton("cleared")), "Cleared, crack healed, blocked 9!");
  // what a rival did meanwhile never comes before it
  for (const b of Object.values(BATONS))
    assert.ok(callouts(b.was, b.view)[0].rank >= 3.5);
});

test("the count is what your next throw brings; those in the air are apart", () => {
  const { was } = baton("cracked");
  const me = was.lanes[was.lane];
  const t = BATONS.cracked.view.lanes[was.lane].last.t;
  const { due, air } = sentTo(me, t);
  assert.equal(due + air, me.incoming);
  assert.ok(air > 0 && due > 0, `${due} due, ${air} in the air`);
  // a throw at `t` landed at most what was due then
  const { landed } = landing(BATONS.cracked.was, BATONS.cracked.view);
  assert.ok(landed <= due);
  assert.equal(landed, Math.min(due, BATONS.cracked.view.many.landMax));

  const view = {
    many: { fieldMax: 5, landMax: 2, graceUntil: 20000 },
  };
  const lane = (n, ...waiting) => ({
    field: Array.from({ length: n }, () => ({})),
    waiting: waiting.map(([k, at]) => ({ from: "B", n: k, at })),
  });
  const say = (l, at = 30000) => comingWords(view, l, at);
  assert.deepEqual(say(lane(1)), { line: "", more: "" });
  assert.deepEqual(say(lane(1, [4, 31000])), {
    line: "4 in the air",
    more: "",
  });
  assert.deepEqual(say(lane(1, [1, 29000])), {
    line: "Next throw: 1 lands",
    more: "",
  });
  assert.deepEqual(say(lane(1, [6, 29000], [6, 31000])), {
    line: "Next throw: 2 land",
    more: "4 wait, 6 in air",
  });
  assert.equal(say(lane(4, [2, 29000])).line, "Next throw: crack");
  assert.equal(say(lane(4, [2, 31000])).line, "2 in the air", "not due yet");
  // no crack before the grace is over: there is room for one
  assert.equal(say(lane(4, [2, 10000]), 19000).line, "Next throw: 1 lands");
  assert.equal(nextBaton(view, lane(5, [2, 10000]), 19000).lands, 0);
});

test("a crack is seen in order: they land, too many, it cracks, they are swept", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  let now = 1000;
  t.mock.method(performance, "now", () => now);
  const { was, view } = baton("cracked");
  const me = view.lanes[view.lane];
  const race = new Race();
  let clock = me.last.t;
  race.source = () => clock;
  const field = makeField(race, { reduced: true });
  const items = me.field.map((k) => ({
    id: k.id,
    kind: "kubb",
    team: "A",
    x: k.x,
    y: k.y,
    z: 0.075,
  }));
  const standing = () => field.pieces(items).length;
  race.take(was, was.lane);
  race.seen();
  race.take(view, view.lane);
  assert.equal(race.seen(), was, "the baton is in the air");
  assert.equal(race.cracking(), null);
  assert.equal(race.dueAt(), me.last.t);
  // its result: five stand, the field too full
  clock = me.known;
  assert.equal(race.seen(), view);
  assert.equal(race.cracking().stage, 0);
  assert.equal(race.cracking().cracks, was.lanes[was.lane].cracks);
  assert.equal(standing(), 5, "all five, and not the one after the crack");
  now += CRACK_SHOW.cracks;
  assert.equal(race.cracking().stage, 1);
  assert.equal(standing(), 5);
  now += CRACK_SHOW.swept - CRACK_SHOW.cracks;
  assert.equal(race.cracking(), null);
  assert.equal(standing(), me.field.length, "swept: what came after stands");
});

test("a crack still showing gives way to your next throw", () => {
  const { was, view } = baton("cracked");
  const race = new Race();
  race.source = () => 1e9;
  race.take(was, was.lane);
  race.seen();
  race.take(view, view.lane);
  race.seen();
  assert.ok(race.cracking());
  const next = structuredClone(view);
  next.lanes[view.lane].batons++;
  race.take(next, next.lane);
  assert.equal(race.cracking(), null);
});

test("your own news cuts a lesser line short, and is not dropped as old", () => {
  const c = new Callouts();
  c.push([{ rank: 2, text: "Bot 5 sent you 2" }], 0);
  assert.equal(c.at(0).text, "Bot 5 sent you 2");
  c.push([{ rank: 3.5, text: "Blocked 4!" }], 100);
  assert.equal(c.at(200).text, "Bot 5 sent you 2");
  assert.equal(c.at(400).text, "Blocked 4!");
  // two of yours on the next baton: each has its time
  c.push(
    [
      { rank: 4, text: "crack", after: 450 },
      { rank: 3, text: "Only Bot 2 left" },
    ],
    500,
  );
  assert.equal(c.at(850).text, "Blocked 4!");
  assert.equal(c.at(950).text, "crack");
  assert.equal(c.at(2250).text, "Only Bot 2 left");
  // and one of a rival's as old as that is
  c.push([{ rank: 1, text: "old" }], 2300);
  assert.notEqual(c.at(4900)?.text, "old");
});

test("before the grace is over, a kubb a full field has no room for is not a block", () => {
  // by the engine's rule (many.lua record): five stand, four are due. One hit blocks one,
  // two more come: one stands in the gap, the other is gone
  const kubb = (id) => ({ id, from: "B", x: 0, y: 5, at: 9000 });
  const view = (batons, field, incoming, last) => ({
    lane: "A",
    many: {
      fieldMax: 5,
      landMax: 2,
      pressure: 1,
      graceUntil: 20000,
      attacks: [{ from: "B", to: "A", n: 9, at: 15000 }],
    },
    lanes: {
      A: {
        batons,
        cracks: 0,
        clears: 0,
        field: field.map(kubb),
        incoming,
        last,
      },
      B: { batons: 0, cracks: 0, clears: 0, field: [], incoming: 0 },
    },
    events: [],
  });
  const was = view(5, ["a6", "a7", "a8", "a9", "a10"], 4, null);
  const now = view(6, ["a7", "a8", "a9", "a10", "a6"], 1, {
    t: 19000,
    took: 1,
    field: ["a6"],
  });
  const { blocked, landed, cracked } = landing(was, now);
  assert.deepEqual([blocked, landed, cracked], [1, 1, 0]);
});

// Engine 4.2 on: each kubb sent lands by itself (`many.landGap`; the lane's `next`).
const lands = (n, next, more = {}) => {
  const lane = { field: Array(n).fill({}), cracks: 0, next, ...more };
  return { v: { lane: "A", many: { landGap: 900 }, lanes: { A: lane } }, lane };
};

test("where kubbs land by themselves, the line counts down to the next one", () => {
  const next = [
    { at: 5000, from: "B" },
    { at: 5900, from: "C", cracks: true },
  ];
  const { v, lane } = lands(4, next, { incoming: 3 });
  assert.deepEqual(nextBaton(v, lane, 2100), {
    lands: 1,
    crack: false,
    wait: 0,
    air: 0,
  });
  assert.deepEqual(comingWords(v, lane, 2100), {
    line: "Kubb in 3",
    more: "2 more",
  });
  const full = lands(5, next.slice(1), { incoming: 1 });
  assert.equal(nextBaton(full.v, full.lane, 5000).crack, true);
  assert.deepEqual(comingWords(full.v, full.lane, 5000), {
    line: "Crack in 1",
    more: "",
  });
  assert.deepEqual(comingWords(lands(2, []).v, lands(2, []).lane), {
    line: "",
    more: "",
  });
});

test("where kubbs land by themselves, a baton in the air does not stop the count", () => {
  const { v } = lands(2, [], { last: { t: 1000 } });
  const race = Object.create(Race.prototype);
  Object.defineProperty(race, "mine", { get: () => v.lanes.A });
  Object.assign(race, { view: v, told: null, race: () => 4000 });
  assert.equal(race.dueAt(), 4000);
  delete v.many.landGap;
  assert.equal(race.dueAt(), 1000);
});
