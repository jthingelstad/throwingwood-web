// The Game's side of a race (a mode whose module says `pace: "race"`), with a stand-in
// engine: what a frame's actions do, and that each is sent once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.ts";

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

test("a race's frames are given a slice while its own flight plays; a hidden tab's are whole", () => {
  const cpu = { type: "throw", lane: "B", t: 850 };
  const g = racing([]);
  const dones = [];
  g.engine.frame = (input, done) => {
    dones.push([input.now != null, typeof done]);
    return { actions: [cpu], hashes: ["h1"], need };
  };
  g.emit = (a, h) => g.sent.push([a.lane, h]);
  g.phase = "play";
  g.play = { local: true };
  g.raceTick(1 / 60);
  g.quiet = true;
  g.raceTick(1 / 60);
  assert.deepEqual(dones, [
    [true, "function"],
    [true, "object"],
  ]);
  assert.deepEqual(g.sent, [
    ["B", "h1"],
    ["B", "h1"],
  ]);
});

// Done while it aims: by RESIGN, or by the crack that puts it out as other lanes throw.
for (const how of ["resigns", "is put out"])
  test(`a lane that ${how} while it aims lets the rest of the race run on fast`, () => {
    const aiming = {
      ...need,
      variant: { phase: "race", computersOnly: false },
    };
    const done = {
      ...need,
      kind: "wait",
      variant: { phase: "race", computersOnly: true },
    };
    let now = aiming;
    const g = racing([]);
    delete g.enter; // the Game's own
    Object.assign(g, {
      need: aiming,
      raceGo: performance.now() - 5000,
      applySideView: () => false,
      adoptView() {},
      showCard() {},
      emit: (a) => g.sent.push(a.t),
    });
    g.engine.need = () => now;
    g.engine.view = () => ({ need: now, lanes: {} });
    g.engine.frame = () => {
      now = done;
      return { actions: [{ t: 1 }], hashes: ["h1"], need: now };
    };
    g.engine.apply = () => {
      now = done;
      return { ok: true, need: now };
    };
    let asked = 0;
    g.engine.cpuPlay = () => (asked++, { steps: [], need: done });
    // (the mode's host starts the rush as it shows the early end)
    g.modeHost.enter = (n) => n.kind === "wait" && g.raceRush();
    if (how === "resigns") {
      g.engine.apply({ type: "resign", side: "A" });
      g.enter(g.engine.view());
    } else g.aimFrame(1 / 60, 0);
    assert.equal(g.phase, "wait", "no aim is left to run");
    assert.equal(g.raceRushing, true);
    g.raceTick(1 / 60);
    assert.equal(asked, 1, "the computers play on");
  });

test("the rush plays the computers on in slices, each action sent once with its hash", () => {
  const over = { kind: "over", variant: {} };
  const g = racing([]);
  let alone = false;
  const asked = [];
  g.emit = (a, h) => g.sent.push([a.t, h]);
  g.phase = "wait";
  g.need = { ...need, kind: "wait" };
  g.raceSeen = () => {};
  g.raceRushing = true;
  g.raceGo = performance.now() - 20000;
  g.engine.need = () => ({ variant: { computersOnly: alone } });
  g.engine.frame = () => ({ actions: [], hashes: [], need: g.need });
  let done = null;
  g.engine.cpuPlay = (o, then) => {
    asked.push(o.now);
    done = then;
    return { inFlight: true };
  };
  g.raceTick(1 / 60);
  assert.equal(asked.length, 0, "a person is still racing");
  alone = true;
  g.phase = "play";
  g.raceTick(1 / 60);
  assert.equal(asked.length, 0, "this lane's last throw still plays");
  g.phase = "wait";
  g.raceTick(1 / 60);
  assert.ok(asked[0] >= 20999 && asked[0] < 22000, `run on 1 s: ${asked[0]}`);
  assert.equal(g.raceRushJob, true);
  assert.deepEqual(g.sent, []);
  done({ steps: [{ a: { t: 1 }, h: "h1" }], need: g.need });
  assert.deepEqual([g.raceRushJob, g.raceRushing], [false, true]);
  g.raceTick(1 / 60);
  assert.ok(asked[1] >= asked[0] + 1000, "and on from there");
  done({ steps: [{ a: { t: 2 }, h: "h2" }], need: over });
  assert.equal(g.raceRushing, false, "over: the clock stands");
  assert.deepEqual(g.sent, [
    [1, "h1"],
    [2, "h2"],
  ]);
});

test("a race's own sliced throw is finished whole and sent once RACE_SEND_MS has passed", async () => {
  const { RACE_SEND_MS } = await import("../../src/game/game.ts");
  const g = Object.create(Game.prototype);
  const calls = [];
  g.need = {};
  g.quiet = false;
  g.frozen = true;
  g.raceSince = () => 5000; // a shared pitch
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
  // at Home no pitch waits for it: its slices go on
  g.raceSince = () => null;
  tick();
  assert.deepEqual(calls, ["advance", "finish", "advance"]);
  // a job that is not a race's own throw (a rebuild's, Kubb's) keeps its slices
  g.raceSlicedActs = null;
  tick();
  assert.deepEqual(calls, ["advance", "finish", "advance", "advance"]);
});

test("a race's own job has half the frame, and its last frame does nothing else", async () => {
  const { RACE_JOB_MS } = await import("../../src/game/game.ts");
  const g = racing([]);
  const calls = [];
  Object.assign(g, {
    phase: "wait",
    frozen: false,
    timeScale: 1,
    raceSince: () => null,
    resizeIfNeeded() {},
    sceneryTick() {},
    stage: { tick() {} },
    raceTick: () => calls.push("race"),
    drawStill() {
      throw new Error("stop"); // what tick does after the race is beside the point
    },
  });
  const tick = (dt) => assert.throws(() => g.tick(dt, 0), /stop/);
  g.engine.job = {};
  g.engine.advance = (ms) => calls.push(ms);
  g.raceSlicedActs = { at: 0, actions: [], hashes: [] };
  tick(0.016);
  tick(1);
  assert.deepEqual(calls, [8, RACE_JOB_MS]);
  // the rush, behind the end card, has twice that
  g.raceSlicedActs = null;
  g.raceRushJob = true;
  tick(0.016);
  assert.equal(calls.pop(), 16);
  g.raceRushJob = false;
  g.raceSlicedActs = { at: 0, actions: [], hashes: [] };
  // its last slice: the computers' actions wait for the next frame
  g.engine.advance = () => {
    calls.push("done");
    g.engine.job = null;
    g.raceSlicedActs = null;
  };
  tick(0.016);
  tick(0.016);
  assert.deepEqual(calls.slice(2), ["done", "race"]);
  // a job that is not the race's (a rebuild's) keeps the engine's slice
  g.engine.job = {};
  g.engine.advance = (ms) => calls.push(ms);
  tick(0.016);
  assert.equal(calls.at(-1), undefined);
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
