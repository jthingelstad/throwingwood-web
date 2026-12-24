// The seam between the game and a mode's module (docs/MODES.md), with a made-up mode: no
// mode is named here.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  MOMENT_MAX_MS,
  ModeHost,
  sceneMaker,
} from "../../src/game/mode-host.js";
import { hasMode, loadMode, modeIds, modesFor } from "../../src/modes/index.js";

// Just enough of a page for the host's own elements.
class El {
  constructor(tag) {
    this.tag = tag;
    this.dataset = {};
    this.children = [];
    this.on = {};
  }
  setAttribute() {}
  append(...c) {
    for (const e of c) if (e instanceof El) e.parent = this;
    this.children.push(...c);
  }
  prepend(...c) {
    for (const e of c) if (e instanceof El) e.parent = this;
    this.children.unshift(...c);
  }
  replaceChildren() {
    this.children = [];
  }
  remove() {
    const c = this.parent?.children;
    c?.splice(c.indexOf(this), 1);
  }
  addEventListener(ev, fn) {
    this.on[ev] = fn;
  }
}
const kept = {};
beforeEach(() => {
  for (const k of [
    "document",
    "Node",
    "addEventListener",
    "removeEventListener",
  ])
    kept[k] = globalThis[k];
  globalThis.document = { createElement: (t) => new El(t) };
  globalThis.Node = El;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
});
afterEach(() => {
  for (const [k, v] of Object.entries(kept))
    if (v === undefined) delete globalThis[k];
    else globalThis[k] = v;
});

const fakeGame = (more = {}) => ({
  trail: { start: "s", actions: [] },
  need: null,
  modal: 0,
  items: [],
  looks: [],
  canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
  useLook(l) {
    this.looks.push(l);
  },
  mayAct: () => true,
  mySide: () => "A",
  sideLook: () => ({}),
  actVariant: (a) => ({ ok: true, a }),
  ...more,
});
const settle = () => new Promise((r) => setTimeout(r, 5));
const take = (game, host, need) => {
  game.need = need;
  host.enter(need);
};

test("each action's events play once, in order, and the game stands still meanwhile", async () => {
  const played = [];
  const views = [];
  let done;
  let released = 0;
  const game = fakeGame({ modeReleased: () => released++ });
  const host = new ModeHost(
    game,
    {
      id: "x",
      hud: () => ({ update: (v) => views.push(v.n) }),
      moments: () => ({
        play: (e) => {
          played.push(e.kind);
          return new Promise((r) => (done = r));
        },
      }),
    },
    { root: new El("div") },
  );
  take(game, host, { kind: "throw", variant: { n: 0, events: [] } });
  assert.equal(host.holding, false);
  game.trail.actions.push({});
  const need = {
    kind: "throw",
    variant: { n: 1, events: [{ kind: "a" }, { kind: "b" }] },
  };
  take(game, host, need);
  assert.deepEqual(played, ["a"]);
  assert.equal(host.holding, true);
  assert.deepEqual(host.act({ act: "z" }), { ok: false, why: "wait" });
  // the same view again (a new camera, a new seat) plays nothing and lets nothing go
  take(game, host, need);
  assert.equal(host.holding, true);
  done();
  await settle();
  assert.deepEqual(played, ["a", "b"]);
  assert.equal(released, 0);
  done();
  await settle();
  assert.equal(host.holding, false);
  // what waited for the moment (another player's actions) goes on
  assert.equal(released, 1);
  assert.equal(host.act({ act: "z" }).ok, true);
  assert.deepEqual(views, [0, 1, 1]);
});

test("a match opened part way does not play its last moment again", () => {
  const played = [];
  const game = fakeGame({ trail: { start: "s", actions: [{}, {}] } });
  const host = new ModeHost(
    game,
    { id: "x", moments: () => ({ play: (e) => played.push(e.kind) }) },
    { root: new El("div") },
  );
  take(game, host, { kind: "throw", variant: { events: [{ kind: "old" }] } });
  assert.deepEqual(played, []);
});

test("a shared match joined part way, which comes with no actions, does not play its last moment again", () => {
  const played = [];
  const mod = {
    id: "x",
    moments: () => ({ play: (e) => played.push(e.kind) }),
  };
  const open = (partWay) => {
    const game = fakeGame({ trail: { start: "s", actions: [], partWay } });
    const host = new ModeHost(game, mod, { root: new El("div") });
    take(game, host, { kind: "throw", variant: { events: [{ kind: "old" }] } });
    return { game, host };
  };
  const { game, host } = open(true);
  assert.deepEqual(played, []);
  assert.equal(host.holding, false);
  // the next action's does play
  game.trail.actions.push({});
  take(game, host, { kind: "throw", variant: { events: [{ kind: "new" }] } });
  assert.deepEqual(played, ["new"]);
  // and a new game's first
  open(false);
  assert.deepEqual(played, ["new", "old"]);
});

test("the end comes after the last moment, once, and goes with a new game", async () => {
  const log = [];
  const game = fakeGame();
  const host = new ModeHost(
    game,
    {
      id: "x",
      moments: () => ({ play: async () => log.push("moment") }),
      end: () => ({
        show: () => log.push("end"),
        destroy: () => log.push("gone"),
      }),
    },
    { root: new El("div") },
  );
  const over = { kind: "over", variant: { events: [{ kind: "final" }] } };
  take(game, host, over);
  await settle();
  take(game, host, over);
  await settle();
  assert.deepEqual(log, ["moment", "end"]);
  game.trail = { start: "t", actions: [] };
  take(game, host, { kind: "throw", variant: { events: [] } });
  await settle();
  assert.deepEqual(log, ["moment", "end", "gone"]);
});

test("a match over another way than its end shows has the right end: once each", async () => {
  const log = [];
  const game = fakeGame();
  const host = new ModeHost(
    game,
    {
      id: "x",
      end: () => ({
        show: (need) => log.push(need.winner.winner),
        destroy: ({ replaced }) => log.push(replaced ? "replaced" : "gone"),
      }),
    },
    { root: new El("div") },
  );
  const over = (winner, how = "king") => ({
    kind: "over",
    winner: { winner, how },
    variant: { events: [] },
  });
  take(game, host, over("A"));
  await settle();
  take(game, host, over("A"));
  await settle();
  assert.deepEqual(log, ["A"]);
  take(game, host, over("B"));
  await settle();
  take(game, host, over("B"));
  await settle();
  assert.deepEqual(log, ["A", "replaced", "B"]);
  // a new match on the page is no other result: that end only goes
  take(game, host, { kind: "throw", variant: { events: [] } });
  assert.deepEqual(log, ["A", "replaced", "B", "gone"]);
});

test("a part that throws does not stop the game", async () => {
  const errors = [];
  const game = fakeGame({ onError: (e) => errors.push(e.message) });
  const host = new ModeHost(
    game,
    {
      id: "x",
      moments: () => ({
        play: () => {
          throw new Error("oops");
        },
      }),
    },
    { root: new El("div") },
  );
  take(game, host, { kind: "throw", variant: { events: [{ kind: "a" }] } });
  await settle();
  assert.deepEqual(errors, ["oops"]);
  assert.equal(host.holding, false);
});

test("skip ends the moment that is playing, where the mode's moments can be", async () => {
  const start = async (moments) => {
    const game = fakeGame();
    const host = new ModeHost(
      game,
      { id: "x", moments },
      { root: new El("div") },
    );
    take(game, host, { kind: "throw", variant: { events: [{ kind: "a" }] } });
    await settle();
    return host;
  };
  let end;
  const play = () => new Promise((done) => (end = done));
  const host = await start(() => ({ play, skip: () => end() }));
  assert.equal(host.holding, true);
  assert.equal(host.skip(), true);
  await settle();
  assert.equal(host.holding, false);
  assert.equal(host.skip(), false, "nothing is playing");
  const fixed = await start(() => ({ play }));
  assert.equal(fixed.skip(), false);
  assert.equal(fixed.holding, true);
});

test("a pick answers the next tap that finds something, or null when it is given up", async () => {
  const game = fakeGame({
    items: [{ kind: "kubb", id: "k1" }],
    pieceBox: () => ({ x: 100, y: 100, width: 10, height: 20 }),
    ground: (x, y) => ({ x, y, z: 0 }),
  });
  const host = new ModeHost(game, { id: "x" }, { root: new El("div") });
  const tap = (x, y) =>
    host.layer.children[0].on.pointerup({ clientX: x, clientY: y });
  const kubb = host.pick("kubb");
  tap(300, 300); // nothing there: still picking
  tap(105, 118);
  assert.deepEqual(await kubb, { kubb: "k1" });
  const point = host.pick("point");
  tap(3, 4);
  assert.deepEqual(await point, { x: 3, y: 4 });
  const never = host.pick("point");
  host.enter({ kind: "throw", variant: { events: [] } });
  assert.equal(await never, null);
});

test("a moment a person is reading holds past the limit, and the limit runs again after", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const turn = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  const game = fakeGame();
  let let_go;
  const host = new ModeHost(
    game,
    {
      id: "x",
      moments: (ctx) => ({
        play: () => {
          let_go = ctx.hold();
          return new Promise(() => {});
        },
      }),
    },
    { root: new El("div") },
  );
  game.need = { kind: "throw", variant: { events: [{}] } };
  host.enter(game.need);
  await turn();
  t.mock.timers.tick(MOMENT_MAX_MS * 5);
  await turn();
  assert.equal(host.holding, true);
  let_go();
  let_go(); // twice is once
  t.mock.timers.tick(MOMENT_MAX_MS - 1);
  await turn();
  assert.equal(host.holding, true);
  t.mock.timers.tick(1);
  await turn();
  assert.equal(host.holding, false);
});

test("the whole pitch while a move is aimed, and this device's own view after", () => {
  const game = fakeGame({
    pitchView: null,
    setPitchView(on) {
      this.pitchView = !!on;
    },
  });
  let ctx;
  const hud = (c) => ((ctx = c), {});
  const host = new ModeHost(game, { id: "x", hud }, { root: new El("div") });
  ctx.whole(true);
  ctx.whole(true);
  assert.equal(game.pitchView, true);
  ctx.whole(false);
  assert.equal(game.pitchView, null);
  ctx.whole(true);
  host.enter({ kind: "throw", variant: { events: [] } });
  assert.equal(game.pitchView, null, "the next view puts it back");
  ctx.whole(true);
  host.destroy();
  assert.equal(game.pitchView, null, "so does the mode going");
});

test("Escape is the mode's while it has something to close, then the menu's", async () => {
  const game = fakeGame();
  let open = true;
  const hud = () => ({ back: () => open && !(open = false) });
  const how = () => ({});
  const root = new El("div");
  const host = new ModeHost(game, { id: "x", hud, how }, { root });
  host.showHow();
  const pick = host.pick("point");
  assert.equal(host.back(), true);
  assert.equal(game.modal, 0, "the rules first");
  assert.equal(host.back(), true);
  assert.equal(await pick, null);
  assert.equal(host.back(), true);
  assert.equal(open, false);
  assert.equal(host.back(), false);
});

test("the scene a match names when the mode has it, else the mode's first", () => {
  const one = () => "one";
  const two = () => "two";
  const mod = { scenes: { one, two } };
  assert.equal(sceneMaker(mod, "two"), two);
  assert.equal(sceneMaker(mod, "day"), one);
  assert.equal(sceneMaker(mod), one);
  assert.equal(sceneMaker(null), null);
});

test("the scene is the mode's while it is open, and the page is as it was after", () => {
  const root = new El("div");
  const game = fakeGame();
  const look = { id: "somewhere" };
  const host = new ModeHost(
    game,
    { id: "x", strip: false, css: ".a{}", scenes: { here: () => look } },
    { root },
  );
  assert.equal(root.dataset.variant, "x");
  host.showHow(); // no rules: nothing opens
  assert.equal(game.modal, 0);
  host.destroy();
  assert.deepEqual(game.looks, [look, null]);
  assert.deepEqual(root.dataset, {});
  assert.equal(root.children.length, 0);
});

test("only an account's own modes, and only the ones this page carries", () => {
  assert.deepEqual(modesFor(null), []);
  assert.deepEqual(modesFor({}), []);
  assert.deepEqual(modesFor({ modes: ["nope", modeIds()[1]] }), [modeIds()[1]]);
  assert.equal(hasMode("constructor"), false);
});

test("each mode's module keeps to the seam", async () => {
  await assert.rejects(loadMode("nope"));
  for (const id of modeIds()) {
    const mod = await loadMode(id);
    assert.equal(mod.id, id);
    assert.ok(mod.name);
    for (const make of Object.values(mod.scenes ?? {}))
      assert.equal(typeof make, "function");
    for (const part of ["hud", "moments", "end", "how", "fixtures"])
      assert.ok(["undefined", "function"].includes(typeof mod[part]), part);
    const { default: fixtures } = await mod.fixtures();
    for (const s of fixtures.steps) assert.equal(s.view.id, id, s.label);
  }
});

test("a corrected lane time refreshes a race result even when its winner stays the same", async () => {
  const log = [];
  const game = fakeGame();
  const host = new ModeHost(
    game,
    {
      id: "x",
      end: () => ({
        show: (need) => log.push(need.variant.lanes.A.time),
        destroy: ({ replaced }) => log.push(replaced),
      }),
    },
    { root: new El("div") },
  );
  for (const time of [11000, 11000, 11002]) {
    take(game, host, {
      kind: "over",
      winner: "A",
      how: "king",
      variant: { events: [], lanes: { A: { time }, B: { time: 12000 } } },
    });
    await settle();
  }
  assert.deepEqual(log, [11000, true, 11002]);
});
