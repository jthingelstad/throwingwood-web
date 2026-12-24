// Kubb 99's additions as the screen tells them (src/modes/speed/many-extras.js), from views
// shaped as kubb-engine#221 gives them. The engine in vendor/ has none of them yet.
import assert from "node:assert/strict";
import test from "node:test";
import {
  Banners,
  duelOf,
  hasExtras,
  knockoutBanner,
  newAttacks,
  newKnockouts,
  pressureAt,
} from "../../src/modes/speed/many-extras.js";
import { rampOption } from "../../src/modes/speed/many-ramp.js";
import { landing, nextBaton } from "../../src/modes/speed/many-view.js";

const lane = (more = {}) => ({
  cracks: 0,
  place: 1,
  field: [],
  incoming: 0,
  ...more,
});
const view = (many, lanes) => ({
  lane: "A",
  many: { ramp: true, spill: true, pressure: 1, fieldMax: 5, ...many },
  lanes: { A: lane(), B: lane({ name: "Bot 1", place: 2 }), ...lanes },
});

test("a game without the additions is told as before", () => {
  const v = { many: { pressure: 2 }, lanes: { A: lane(), B: lane() } };
  assert.equal(hasExtras(v), false);
  assert.equal(hasExtras(view()), true);
});

test("the pressure rises on the clock between views, and a showdown has its own", () => {
  const v = view({ pressure: 1, pressureNext: 45000 });
  assert.equal(pressureAt(v, v.lanes.A, 44999).p, 1);
  assert.equal(pressureAt(v, v.lanes.A, 45000).p, 2);
  const duel = { showdown: { pressure: 3, pressureNext: 90000 } };
  assert.equal(pressureAt(v, duel, 80000).p, 3);
  // on, and your first throw in it still to come
  v.many.showdown = { from: 46000, pressure: 3, step: 10000 };
  assert.equal(pressureAt(v, v.lanes.A, 47000).p, 3);
  assert.equal(pressureAt(v, v.lanes.A, 56000).p, 4);
});

test("the showdown says who is ahead, and is nobody's once you are out", () => {
  const v = view({ showdown: { from: 1000 } });
  assert.deepEqual(duelOf(v, "A", 999), {
    them: "B",
    from: 1000,
    on: false,
    entered: false,
    place: 1,
  });
  assert.equal(duelOf(v, "B", 1000).place, -1);
  v.lanes.A.out = "cracked";
  assert.equal(duelOf(v, "A", 1000), null);
});

test("the first throw of the showdown is on a clean pitch and blocks nothing", () => {
  const v = view({ showdown: { from: 1000 } });
  const a = lane({ next: [{ at: 0, air: 0, lands: 0, cracks: 0, wait: 0 }] });
  assert.equal(nextBaton(v, a, 1500).fresh, true);
  const now = view({ showdown: { from: 1000 } });
  now.lanes.A = lane({ batons: 9, showdown: { from: 1000 } });
  v.lanes.A = lane({ batons: 8, incoming: 12 });
  assert.equal(landing(v, now).blocked, 0);
});

test("two lots alike at one moment are two, and a field sent on is known", () => {
  const a = { from: "B", to: "A", at: 5000, n: 5 };
  const was = view({ attacks: [a] });
  const now = view({
    attacks: [a, a],
    knockouts: [{ lane: "B", by: "A", to: "A", n: 5, lands: 5000 }],
  });
  const sent = newAttacks(was, now);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].spill, true);
  assert.equal(newKnockouts(was, now).length, 1);
  assert.equal(newKnockouts(now, now).length, 0);
});

test("a knockout is a danger when its field comes at you, small when it is not yours", () => {
  const v = view(
    {},
    { C: lane({ name: "Bot 2" }), D: lane({ name: "Bot 3" }) },
  );
  const k = { lane: "B", by: "A", to: "A", n: 5 };
  assert.equal(knockoutBanner(v, k, "A").kind, "danger");
  assert.equal(knockoutBanner(v, { ...k, to: "C" }, "A").kind, "good");
  assert.equal(knockoutBanner(v, { ...k, by: "D", to: "C" }, "A").small, true);
  assert.equal(knockoutBanner(v, { ...k, lane: "A" }, "A"), null);
});

test("banners come one at a time, the showdown first, stale ones never", () => {
  const b = new Banners({ stale: 3000 });
  b.push({ kind: "out", ms: 1500, small: true }, 0);
  assert.equal(b.at(0).kind, "out");
  b.push({ kind: "good", ms: 2000 }, 100);
  assert.equal(b.at(100).kind, "good");
  b.push({ kind: "ramp", ms: 2000 }, 200);
  b.push({ kind: "showdown", ms: 3000, first: true }, 300);
  assert.equal(b.at(1000).kind, "good");
  assert.equal(b.at(2100).kind, "showdown");
  assert.equal(b.at(5100), null);
  b.push({ kind: "out", ms: 1500 }, 5200);
  assert.equal(b.at(9000), null);
});

test("the ramp is quick unless another is named, and steady is the engine's own", () => {
  assert.equal(rampOption(""), "quick");
  assert.equal(rampOption("?ramp=slow"), "slow");
  assert.equal(rampOption("?ramp=steady"), true);
  assert.equal(rampOption("?ramp=wild"), "quick");
});
