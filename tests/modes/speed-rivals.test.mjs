// A rival's throw as the Speedway shows it (src/modes/speed/rivals.ts): flown from the real
// engine's own record of it, on the race's clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.ts";
import { bundleLua, modesEngine } from "../../tools/lua-bundle.mjs";
import { Rivals, tune } from "../../src/modes/speed/rivals.ts";
import { Race } from "../../src/modes/speed/race.ts";
import { tune as fieldTune } from "../../src/modes/speed/field.ts";

const sources = bundleLua(modesEngine().dir);

// A King Race with a Pro computer in lane B, run until its first throw that fells a kubb.
async function race() {
  const engine = await Engine.create({ sources });
  engine.call("new", {
    seed: 77,
    mode: "match",
    variant: "speed",
    teams: {
      A: { players: [{ name: "Test Oak" }] },
      B: { players: [{ name: "Pro Bot", cpu: true, level: "pro" }] },
    },
    control: { sides: ["A"], cpu: true },
    scene: "speedway",
  });
  let was = engine.view();
  for (let now = 0; now < 60000; now += 16) {
    if (!engine.frame({ dt: 0.016, now }).actions?.length) continue;
    const view = engine.view();
    if (view.need.variant.lanes.B.last?.down.length)
      return { engine, was, view, now };
    was = view;
  }
  throw new Error("no kubb fell");
}
const lane = (v) => v.need.variant.lanes.B;
const batons = (list) => list.filter((p) => p.kind === "baton");
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test("a rival's baton flies, turns and fells its kubb on the race's clock", async () => {
  const { engine, was, view, now } = await race();
  const rivals = new Rivals();
  rivals.ask = (L, s) => engine.showAt(s, L);
  rivals.take("B", lane(was), was.lanes.B.items, now - 100, 0);
  const before = rivals.at("B", now - 20, 0);
  rivals.take("B", lane(view), view.lanes.B.items, now, 16);
  const { t, down } = lane(view).last;
  const id = down[0];
  let last = before;
  let highest = 0;
  let turned = false;
  let fell = null;
  let flying = null;
  for (let ms = now; ms < t + 4000; ms += 16) {
    const list = rivals.at("B", ms, ms - now + 16);
    // nothing that stood on the pitch ever jumps
    for (const p of list.filter(
      (p) => p.kind === "kubb" || p.kind === "king",
    )) {
      const q = last.find((q) => q.id === p.id);
      assert.ok(far(p, q) < 0.3, `${p.id} at ${ms - t} ms: ${far(p, q)} m`);
    }
    const thrown = batons(list).find((p) => p.z > 0.4);
    if (thrown) {
      highest = Math.max(highest, thrown.z);
      turned ||= !!flying && Math.abs(thrown.qw - flying.qw) > 0.01;
      flying = thrown;
    }
    if (fell == null && list.find((p) => p.id === id).z < 0.06) fell = ms;
    last = list;
  }
  assert.ok(highest > 0.8 && turned, "the baton is in the air and turning");
  assert.ok(
    fell > t + 500 && fell <= lane(view).known + 300,
    `fell ${fell - t}`,
  );
  // it ends as the race has it
  for (const p of view.lanes.B.items)
    if (p.kind === "kubb")
      assert.ok(
        far(
          p,
          last.find((q) => q.id === p.id),
        ) < 1e-3,
      );
});

test("held, the baton hangs where it is; heard of late, it catches up; too late, it slides", async () => {
  const { engine, was, view, now } = await race();
  const start = (clock) => {
    const rivals = new Rivals();
    const asked = [];
    rivals.ask = (L, s) => (asked.push(s), engine.showAt(s, L));
    rivals.take("B", lane(was), was.lanes.B.items, clock - 100, 0);
    rivals.at("B", clock - 20, 0);
    rivals.take("B", lane(view), view.lanes.B.items, clock, 16);
    return { rivals, asked };
  };
  const { t } = lane(view).last;
  const held = start(now);
  held.rivals.at("B", t + 600, 600);
  const a = held.rivals.at("B", t + 600, 1200);
  assert.deepEqual(held.rivals.at("B", t + 600, 9000), a);

  const late = start(t + 700);
  for (let ms = 0; ms <= 1300; ms += 20)
    late.rivals.at("B", t + 700 + ms, 16 + ms);
  assert.equal(late.asked[0], 0, "it starts at its release");
  assert.ok(
    late.asked.every(
      (s, i) => !i || s - late.asked[i - 1] <= 0.0201 * tune.catchUp,
    ),
  );
  assert.ok(Math.abs(late.asked.at(-1) - (0.7 + 1.3)) < 0.09, "level by then");

  const gone = start(t + 1000 * tune.tooLate + 1);
  const first = gone.rivals.at("B", t + 2001, 16);
  assert.equal(gone.asked.length, 0);
  const id = lane(view).last.down[0];
  const stood = was.lanes.B.items.find((p) => p.id === id);
  assert.ok(
    far(
      first.find((p) => p.id === id),
      stood,
    ) < 1e-6,
  );
});

test("a kubb sent to a rival drops in when it lands, its sender's", () => {
  const rivals = new Rivals();
  const kubb = { id: "a6", kind: "kubb", x: 0.3, y: 5.5, z: 0.075 };
  rivals.take("B", { last: { t: 1000 } }, [], 1000, 0);
  rivals.at("B", 1000, 0);
  const field = [{ id: "a6", from: "C", at: 5400, x: 0.3, y: 5.5 }];
  const items = [kubb];
  rivals.ask = (L, s) => ({ items: [], done: s > 1.6 });
  rivals.take(
    "B",
    { last: { t: 4000 }, field, known: 5400 },
    items,
    4000,
    3000,
  );
  assert.deepEqual(rivals.at("B", 5300, 4300), []);
  const [up] = rivals.at("B", 5410, 4410);
  assert.ok(up.z > 2 && up.owner === "C");
  const [down] = rivals.at("B", 5400 + fieldTune.drop, 4900);
  assert.equal(down.z, 0.075);
  assert.equal(rivals.at("B", 9000, 8000)[0].owner, "C");
});

test("reduced motion: nothing flies, and the wood lies there once the throw is known", () => {
  const rivals = new Rivals();
  rivals.reduced = true;
  rivals.ask = () => assert.fail("asked for a flight");
  const up = { id: "b1", kind: "kubb", x: 0, y: 8, z: 0.075 };
  const lying = { ...up, y: 8.1, z: 0.035 };
  rivals.take("B", { last: { t: 0 }, known: 0 }, [up], 0, 0);
  rivals.at("B", 0, 0);
  rivals.take("B", { last: { t: 1000 }, known: 2300 }, [lying], 1000, 1000);
  assert.equal(rivals.at("B", 2200, 2200)[0].y, 8);
  assert.equal(rivals.at("B", 2310, 2310)[0].y, 8.1);
});

test("King Race's other lane is told what its baton did when it has done it", () => {
  const race = new Race();
  let t = 900;
  race.source = () => t;
  race.rivals.ask = () => ({ items: [], done: false });
  const view = (left, thrown, known) => ({
    phase: "race",
    lane: "A",
    lanes: {
      A: { left: 5 },
      B: { left, known, last: { t: thrown }, items: [] },
    },
  });
  race.take(view(5, 0, 0), "A");
  t = 1000;
  race.take(view(4, 1000, 2400), "A");
  assert.equal(race.theirs.left, 5);
  assert.equal(race.unseen("B"), 1400);
  t = 2400;
  assert.equal(race.theirs.left, 4);
});

test("the picture swung to the far end: the throw goes on from there, and nothing slides across", () => {
  const wood = (y) => [
    { id: "a1", kind: "kubb", team: "A", x: y ? 2 : -2, y, z: 0.075 },
  ];
  const last = { last: { t: 1000 }, known: 2300 };
  const rivals = new Rivals();
  let view = "A";
  rivals.ask = () => ({ view, items: wood(view === "B" ? 8 : 0) });
  rivals.take("B", { last: null, known: 0 }, wood(0), 900, 0);
  rivals.take("B", last, wood(0), 1000, 10);
  assert.equal(rivals.at("B", 1400, 400)[0].y, 0);
  view = "B"; // the engine's record first, its view a frame later
  assert.equal(rivals.at("B", 1410, 410)[0].y, 0);
  rivals.take("B", last, wood(8), 1420, 420, "B");
  for (const ms of [1420, 1500, 1600])
    assert.equal(rivals.at("B", ms, ms - 1000)[0].y, 8);
});

test("a throw heard of late is told when it is seen to land, not before", () => {
  const rivals = new Rivals();
  rivals.ask = () => ({ items: [] });
  rivals.take("B", { last: null, known: 0, down: [] }, [], 900, 0);
  rivals.take("B", { last: { t: 1000 }, known: 2400 }, [], 1700, 800);
  // 0.7 s late and 1.6 times as fast: its 1.4 s are seen 0.875 s after it was heard of
  assert.ok(Math.abs(rivals.unseen("B", 1700) - 875) < 1);
  assert.ok(rivals.unseen("B", 2400) > 0);
  assert.equal(rivals.unseen("B", 2600), 0);
});
