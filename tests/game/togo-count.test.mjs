// The throw to go with both sides at once (src/game/togo-count.ts): the count, the swing
// that starts by itself, a swing let go by, and a baton that is out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TogoCount, countShown } from "../../src/game/togo-count.ts";

const need = (over = {}) => ({
  kind: "togo",
  round: 1,
  side: "A",
  owe: ["A", "B"],
  together: { count: 3000 },
  ...over,
});
function table({ clock = null, ...over } = {}) {
  const did = [];
  const g = {
    mode: "match",
    phase: "aim",
    need: need(),
    engine: { view: () => ({}) },
    timedSwing: null,
    timedLast: null,
    mayAct: () => true,
    togoClock: clock,
    startDescent(t) {
      did.push(["swing", t]);
      g.timedSwing = {};
      return true;
    },
    sendBaton(a) {
      did.push(["send", a.type]);
      g.togo.sent.add(`${a.round}:${a.side}`);
      g.phase = "wait";
    },
    enter() {
      did.push(["enter"]);
      g.phase = "wait";
    },
    ...over,
  };
  g.togo = new TogoCount(g);
  return { g, did, tick: (t) => g.togo.tick(t) };
}

test("the count shows 3, 2, 1, then GO, a second each", () => {
  const at = [-3001, -3000, -2001, -2000, -1000, -1, 0, 699, 700];
  assert.deepEqual(
    at.map((t) => countShown(t)),
    [null, 3, 3, 2, 1, 1, 0, 0, null],
  );
  assert.equal(countShown(null), null);
});

test("on one device: the swing starts by itself, and THROW does nothing before it", () => {
  const { g, did, tick } = table();
  tick(1000);
  assert.equal(g.togo.at, 5500);
  assert.equal(g.togo.waits(), true);
  tick(5499);
  assert.deepEqual(did, []);
  tick(5510);
  assert.deepEqual(did, [["swing", 5.5]], "from GO itself");
  assert.equal(g.togo.waits(), false, "its taps are the player's");
  // let go by
  g.timedSwing = null;
  g.timedLast = { letDown: true, at: 7000 };
  tick(7010);
  tick(7020);
  assert.deepEqual(did.slice(1), [["send", "togoMiss"]]);
});

test("on one device a card over the pitch begins the count again", () => {
  const { g, did, tick } = table();
  tick(1000);
  g.modal = true;
  tick(5600);
  assert.equal(g.togo.at, null);
  g.modal = false;
  tick(9000);
  assert.equal(g.togo.at, 13500);
  assert.deepEqual(did, []);
});

test("on a pitch the count is the pitch's, whatever is over the page", () => {
  let c = { round: null, at: null, held: [] };
  const { g, did, tick } = table({ clock: () => c });
  tick(1000);
  assert.equal(g.togo.at, null, "somebody is awaited");
  c = { round: 1, at: 5000, held: [] };
  g.modal = true;
  tick(5100);
  assert.deepEqual(did, []);
  tick(7600);
  assert.deepEqual(did, [["send", "togoMiss"]], "too late to start one");
  assert.deepEqual(g.togo.owe(g.need), ["B"]);
  // the next round is counted afresh
  g.need = need({ round: 2 });
  g.phase = "aim";
  g.modal = false;
  c = { round: 2, at: 20000, held: ["B"] };
  tick(20001);
  assert.deepEqual(did.at(-1), ["swing", 20]);
  assert.deepEqual(g.togo.owe(g.need), ["A"]);
});

test("a page that comes back while its baton is out waits, and throws no other", () => {
  const c = { round: 1, at: 5000, held: ["A"] };
  const { g, did, tick } = table({ clock: () => c });
  assert.equal(g.togo.done(), true);
  tick(5100);
  assert.deepEqual(did, [["enter"]]);
});
