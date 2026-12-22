// A mode's game against the computer (src/modes/solo.js) and the Game's side of a mode's
// computer (engine 4.0's actions with no throw), with a stand-in engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";
import { Game } from "../../src/game/game.js";
import { revOf, soloMatch, startModeSolo } from "../../src/modes/solo.js";

fakeDom();

test("a new game: the person on A, the computer on B at the level picked, the mode's own options", () => {
  const o = soloMatch({
    mod: { id: "one", match: { raising: "auto" } },
    name: "Mighty Maple",
    level: "beginner",
    pro: "club",
    now: new Date(2026, 11, 21, 9, 5),
  });
  assert.equal(o.variant, "one");
  assert.equal(o.raising, "auto");
  assert.equal(o.cpu, "B");
  assert.equal(o.computer, "beginner");
  assert.equal(o.teams.A.players[0].name, "Mighty Maple");
  // Kubb's own options are never in it
  for (const k of ["scene", "wind", "stacking", "surface", "set"])
    assert.equal(k in o, false, k);
});

test("the rules' revision is the engine's", () => {
  const engine = { call: () => ({ modes: [{ id: "one", rev: 3 }] }) };
  assert.equal(revOf(engine, "one"), 3);
  assert.equal(revOf(engine, "two"), null);
  assert.equal(revOf({ call: () => ({}) }, "one"), null);
});

function playing(need, out) {
  const g = Object.create(Game.prototype);
  const did = [];
  return Object.assign(g, {
    did,
    need,
    phase: need.kind === "variant" ? "wait" : "aim",
    modal: 0,
    quiet: false,
    out: {},
    touchSamples: [],
    modeHost: { holding: false },
    mayAct: () => false,
    cancelSwipe() {},
    stamp: () => undefined,
    releaseSliced: () => null,
    cpuFactor: () => 1,
    engine: { job: null, frame: () => out, view: () => "view" },
    emit: (a) => did.push(a.act),
    enter: (v) => did.push(v),
  });
}
const chose = { action: { type: "variant", act: "choose" } };

test("the computer answers a mode's question after a moment, and never the person's", () => {
  const cpu = { kind: "variant", cpu: true, local: true };
  const g = playing(cpu, chose);
  g.variantCpuTick(0.5);
  assert.deepEqual(g.did, []);
  g.variantCpuTick(0.5);
  assert.deepEqual(g.did, ["choose", "view"]);

  const held = playing(cpu, chose);
  held.modeHost.holding = true;
  held.variantCpuTick(5);
  assert.deepEqual(held.did, []);

  for (const need of [
    { kind: "variant", cpu: false, local: true },
    { kind: "variant", cpu: true, local: false },
  ]) {
    const other = playing(need, chose);
    other.variantCpuTick(5);
    assert.deepEqual(other.did, []);
  }
});

test("a mode's action the computer takes before its throw is logged like any other", () => {
  const g = playing({ kind: "throw", cpu: true, local: true }, chose);
  g.aimFrame(1 / 60, 0);
  assert.deepEqual(g.did, ["choose", "view"]);
});

// startModeSolo with a stand-in Game that starts at once and is over when told to be
async function soloGame({ send, mod = {}, options, cards, home }) {
  const start = JSON.stringify({
    opts: {
      seed: Math.random(),
      start: { year: 2026, month: 12, day: 21, hour: 9, min: 5 },
    },
  });
  const at = { actions: null, started: [] };
  const game = {
    engine: {
      version: "4.0.9",
      call: () => ({ modes: [{ id: "one", rev: 1, options }] }),
      need: () => ({ kind: "throw" }),
    },
    newMatch(o) {
      at.started.push(o.variantOptions);
      this.trail = { kind: "match", start, actions: [], hashes: [] };
    },
    useMode: (mod, { actions }) => (at.actions = actions),
  };
  await startModeSolo({
    game,
    cards: { close() {}, tick() {}, notice() {}, ...cards },
    mod: { id: "one", name: "One", end: () => ({}), ...mod },
    you: () => ({ name: "Mighty Maple" }),
    send,
    paid: (kept) => ({ kept }),
    home: home ?? (() => {}),
    games() {},
  });
  return { game, at };
}

test("a finished game is sent once, whoever asks first, and its line follows it", async () => {
  const sent = [];
  const kept = Promise.resolve(true);
  const { game, at } = await soloGame({
    send: (o) => (sent.push(o.id), kept),
  });
  assert.deepEqual(sent, []);
  const line = at.actions.paid();
  game.onNeed({ kind: "over" });
  assert.equal(at.actions.paid().kept, kept);
  assert.equal(line.kept, kept);
  assert.equal(sent.length, 1);
});

test("signed out, a finished game goes nowhere and the end screen has no line", async () => {
  const { game, at } = await soloGame({ send: () => null });
  game.onNeed({ kind: "over" });
  assert.equal(at.actions.paid(), null);
});

test("a race against the computer is sent like any other game", async () => {
  const sent = [];
  const kept = Promise.resolve({ ok: true, id: "g1" });
  const { game, at } = await soloGame({
    send: (o) => (sent.push(o.id), kept),
    mod: { pace: "race" },
  });
  game.onNeed({ kind: "over" });
  assert.equal(sent.length, 1);
  assert.equal(at.actions.paid().kept, kept, "and its end screen has the line");
});

test("a game kept under older rules is refused in the mode's own words", async () => {
  const kept = new Map();
  const was = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
  };
  try {
    kept.set(
      "kubb:mode:one:game",
      JSON.stringify({
        id: "m1",
        variant: "one",
        engine: "4.0",
        rev: 1,
        start: "{}",
        snap: "{}",
        actions: ["a"],
        hashes: ["h"],
        brief: "Top of the 4th, 3 to 3",
      }),
    );
    const said = [];
    const game = {
      engine: {
        version: "4.0.9",
        call: () => ({ modes: [{ id: "one", rev: 2 }] }),
        need: () => ({ kind: "throw" }),
      },
      newPractice() {},
      useMode() {},
    };
    const mod = {
      id: "one",
      name: "One",
      changed: { title: "New rules, new game", text: "Six innings now." },
    };
    await startModeSolo({
      game,
      cards: { close() {}, tick() {}, notice: (n) => said.push(n) },
      mod,
      you: () => ({ name: "Mighty Maple" }),
      home() {},
      games() {},
    });
    assert.equal(said.length, 1);
    assert.equal(said[0].test, "mode-changed");
    assert.equal(said[0].title, "New rules, new game");
    assert.equal(said[0].text, "Six innings now.");
  } finally {
    globalThis.localStorage = was;
  }
});

test("a mode with options is set up on a card before its game, open on the last choice", async () => {
  const was = globalThis.localStorage;
  const kept = new Map([["kubb:modeOptions", '{"one":{"innings":9,"old":1}}']]);
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
  };
  const choices = [6, 7, 9].map((n) => ({
    value: n,
    label: `${n}`,
    text: `${n} innings`,
  }));
  const options = [{ id: "innings", name: "Innings", default: 6, choices }];
  const left = [];
  const begin = async () => {
    const shown = [];
    const cards = { show: (el) => (shown.push(el), () => {}) };
    // (it stays on its card until the button)
    const done = soloGame({
      send: () => null,
      options,
      cards,
      home: () => left.push(1),
    });
    await new Promise((r) => setTimeout(r));
    return { done, shown };
  };
  const press = (el, test) =>
    el
      .all("button")
      .find((b) => b.dataset.test === test || b.dataset.value === test)
      .dispatch("click", {});
  const on = (el) =>
    el
      .all("[data-value]")
      .filter((b) => b.getAttribute("aria-pressed") === "true")
      .map((b) => b.dataset.value);
  try {
    const a = await begin();
    assert.deepEqual(on(a.shown[0]), ["9"]);
    press(a.shown[0], "7");
    assert.deepEqual(on(a.shown[0]), ["7"]);
    press(a.shown[0], "setup-go");
    const { at } = await a.done;
    // picked for another game since, in another tab
    kept.set("kubb:modeOptions", '{"one":{"innings":6}}');
    await at.actions.again();
    assert.deepEqual(at.started, [{ innings: 7 }, { innings: 7 }]);
    assert.equal(a.shown.length, 1, "a rematch asks nothing");
    const six = await begin();
    press(six.shown[0], "setup-back");
    assert.deepEqual(left, [1]);
    press(six.shown[0], "setup-go");
    assert.deepEqual((await six.done).at.started, [undefined]);
  } finally {
    globalThis.localStorage = was;
  }
});
