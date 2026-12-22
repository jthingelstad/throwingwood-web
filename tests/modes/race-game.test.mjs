// The Game's side of a race (a mode whose module says `pace: "race"`), with a stand-in
// engine: what a frame's actions do, and that each is sent once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";

const need = {
  kind: "throw",
  local: true,
  lane: "A",
  variant: { phase: "race" },
};

function racing(frames) {
  const g = Object.create(Game.prototype);
  const sent = [];
  let fed = 0;
  Object.assign(g, {
    sent,
    mode: "match",
    need,
    phase: "aim",
    modal: 0,
    quiet: false,
    out: {},
    touchSamples: [],
    keys: new Set(),
    modeHost: { holding: false, pace: "race", enter() {} },
    raceGo: 0,
    mayAct: () => true,
    cancelSwipe() {},
    stamp: () => undefined,
    releaseSliced: () => null,
    cpuFactor: () => 1,
    engine: {
      job: null,
      frame: () => frames[Math.min(fed++, frames.length - 1)],
      view: () => ({ need, lanes: {} }),
    },
    emit: (a) => sent.push(a),
    enter() {},
  });
  return g;
}

test("an action another lane made while you aim is sent once, menu open or not", () => {
  const mark = { type: "variant", act: "mark", lane: "B", t: 900 };
  const g = racing([
    { actions: [mark], need },
    { actions: [], need },
  ]);
  g.aimFrame(1 / 60, 0);
  assert.equal(g.sent.length, 1);
  // the menu opens: the aim stands as it was, and nothing is sent again
  g.modal = 1;
  for (let i = 0; i < 4; i++) g.aimFrame(1 / 60, 0);
  g.modal = 0;
  g.aimFrame(1 / 60, 0);
  assert.deepEqual(g.sent, [mark]);
});

test("each action a frame makes is sent with its own hash; a sliced throw's once it is in", () => {
  const mark = { type: "variant", act: "mark", lane: "B", t: 800 };
  const cpu = { type: "variant", act: "throw", lane: "B", t: 850 };
  const own = { type: "variant", act: "throw", lane: "A", t: 900 };
  const g = racing([{ actions: [mark, cpu], hashes: ["h1", "h2"], need }]);
  g.emit = (a, h) => g.sent.push([a.act, a.lane, h]);
  g.aimFrame(1 / 60, 0);
  assert.deepEqual(g.sent, [
    ["mark", "B", "h1"],
    ["throw", "B", "h2"],
  ]);
  // a release sliced: nothing goes until its job completes, then the frame's actions in
  // order, the throw's (false in the frame) with the completion's hash
  g.sent.length = 0;
  g.startPlayback = () => {};
  g.onRelease = null;
  g.engine.frame = () => ({
    event: "release",
    inFlight: true,
    actions: [mark, own],
    hashes: ["h3", false],
    need,
  });
  g.aimFrame(1 / 60, 0);
  assert.deepEqual(g.sent, []);
  g.play = null;
  g.raceSeen = () => {};
  g.raceLanded({ hash: "h4" });
  assert.deepEqual(g.sent, [
    ["mark", "B", "h3"],
    ["throw", "A", "h4"],
  ]);
  g.raceLanded({ hash: "h5" });
  assert.equal(g.sent.length, 2, "sent once");
});

test("in a race of lanes a sliced throw is sent at its release, and only kept once it is in", () => {
  const own = { type: "throw", lane: "A", t: 900 };
  const g = racing([
    {
      event: "release",
      inFlight: true,
      actions: [own],
      hashes: [false],
      need,
    },
  ]);
  const out = [];
  const kept = [];
  g.sendRace = (actions) => (out.push(...actions), true);
  g.track = (a, h) => kept.push([a, h]);
  g.startPlayback = () => {};
  g.onRelease = null;
  g.aimFrame(1 / 60, 0);
  assert.deepEqual(out, [own], "out as it left the hand");
  assert.deepEqual(kept, []);
  g.play = null;
  g.raceSeen = () => {};
  g.raceLanded({ hash: "h1" });
  assert.deepEqual(kept, [[own, "h1"]]);
  assert.deepEqual([out.length, g.sent.length], [1, 0], "sent once");
});

test("the computer waits through this lane's swing and flight, and goes in as it lands", () => {
  const told = [];
  const g = racing([]);
  Object.assign(g, {
    seat: { sides: ["A"], cpu: true },
    raceHeld: false,
    timedSwing: null,
  });
  g.engine.setControl = (c) => told.push(c.cpu);
  const step = (phase, swing = false, local = false) => {
    g.phase = phase;
    g.timedSwing = swing ? {} : null;
    g.play = phase === "play" ? { local } : null;
    g.raceHoldTick();
  };
  step("aim", true);
  assert.deepEqual(told, [false], "held from the pull");
  step("play", false, true);
  step("play", false, true);
  assert.deepEqual(told, [false], "and through the flight");
  // landed, and a swing begun at once: the computer still gets the next frames
  step("aim", true);
  assert.deepEqual(told, [false, true]);
  step("aim", true);
  step("aim", true);
  assert.deepEqual(
    told,
    [false, true, false],
    "then held again for the new swing",
  );
  // a sliced throw in flight: the hold stands until it completes
  g.engine.job = {};
  step("aim");
  step("wait");
  assert.equal(told.length, 3);
  g.engine.job = null;
  step("wait");
  assert.deepEqual(told, [false, true, false, true]);
});

test("a race's own sliced throw is finished whole and sent once RACE_SEND_MS has passed", async () => {
  const { RACE_SEND_MS } = await import("../../src/game/game.js");
  const g = Object.create(Game.prototype);
  const calls = [];
  g.need = {};
  g.quiet = false;
  g.frozen = true;
  g.engine = {
    job: {},
    advance: () => calls.push("advance"),
    finish: () => calls.push("finish"),
  };
  // what tick draws after the slice is beside the point here
  g.resizeIfNeeded = () => {};
  g.sceneryTick = () => {
    throw new Error("stop");
  };
  const tick = () => {
    try {
      g.tick(0.016, 0);
    } catch {
      // (stopped after the slice)
    }
  };
  // just released: a slice a frame
  g.raceSlicedActs = { at: performance.now(), actions: [], hashes: [] };
  tick();
  assert.deepEqual(calls, ["advance"]);
  // past the deadline: the rest at once, so it is sent in time for the pitch's stamp
  g.raceSlicedActs.at = performance.now() - RACE_SEND_MS - 1;
  tick();
  assert.deepEqual(calls, ["advance", "finish"]);
  // a job that is not a race's own throw (a rebuild's, Kubb's) keeps its slices
  g.raceSlicedActs = null;
  tick();
  assert.deepEqual(calls, ["advance", "finish", "advance"]);
});

test("a re-fit while a throw waits to be computed keeps no frame without a camera to draw", () => {
  const g = Object.create(Game.prototype);
  g.mode = "match";
  g.out = null;
  g.stage = { clear() {} };
  let shown = { pending: true, items: [] }; // (a sliced throw, a rebuild in slices)
  g.engine = {
    view: () => ({ aim: null, camera: null }),
    recording: () => null,
    showAt: () => shown,
  };
  g.play = { pending: true, t: 0, bursts: [] };
  g.refetch();
  assert.equal(g.play.last, null, "nothing to draw yet: the pitch as it stood");
  // a frame with its camera is kept as before
  shown = { items: [], camera: { fx: 0, fy: 0, k: 1 } };
  g.refetch();
  assert.equal(g.play.last, shown);
});
