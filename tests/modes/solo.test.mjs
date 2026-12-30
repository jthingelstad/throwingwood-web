// A mode's game against the computer (src/modes/solo.ts) and the Game's side of a mode's
// computer (engine 4.0's actions with no throw), with a stand-in engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";
import { Game } from "../../src/game/game.ts";
import {
  SOLO_WORDS,
  revOf,
  soloMatch,
  startModeSolo,
} from "../../src/modes/solo.ts";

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
async function soloGame({ send, mod = {}, options, cards, home, ...more }) {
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
      has: () => false,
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
    ...more,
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
        has: () => false,
        call: () => ({ modes: [{ id: "one", rev: 2 }] }),
        need: () => ({ kind: "throw" }),
      },
      newPractice() {},
      useMode() {},
    };
    const mod = {
      id: "one",
      name: "One",
      changed: {
        rev: 2,
        title: "New rules, new game",
        text: "Six innings now.",
      },
    };
    const open = () =>
      startModeSolo({
        game,
        cards: { close() {}, tick() {}, notice: (n) => said.push(n) },
        mod,
        you: () => ({ name: "Mighty Maple" }),
        home() {},
        games() {},
      });
    await open();
    assert.equal(said.length, 1);
    assert.equal(said[0].test, "mode-changed");
    assert.equal(said[0].title, "New rules, new game");
    assert.equal(said[0].text, "Six innings now.");
    // rules that moved again since, or another engine: not that change, so not those words
    game.engine.call = () => ({ modes: [{ id: "one", rev: 3 }] });
    await open();
    game.engine.call = () => ({ modes: [{ id: "one", rev: 1 }] });
    game.engine.version = "4.1.2";
    await open();
    assert.deepEqual(
      said.slice(1).map((n) => [n.test, n.title]),
      Array(2).fill(["mode-changed", SOLO_WORDS.changed]),
    );
    assert.match(said[1].text, /^One has changed since you started it/);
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

// The mode's one kept game, and a page opened on it. `locks` stands in for the browser's.
async function openedOn({ held = () => [], broken = false }) {
  const kept = new Map();
  const was = [globalThis.localStorage, globalThis.navigator];
  const save = {
    id: "m1",
    variant: "one",
    engine: "4.0",
    rev: 1,
    start: "{}",
    snap: "{}",
    actions: ["a"],
    hashes: ["h"],
  };
  kept.set("kubb:mode:one:game", JSON.stringify(save));
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      locks: {
        query: async () => ({ held: held() }),
        request: (name, o, fn) => Promise.resolve(fn({ name })),
      },
    },
  });
  const said = [];
  const begun = [];
  const game = {
    engine: {
      version: "4.0.9",
      has: () => false,
      call: (what) =>
        what === "modes" ? { modes: [{ id: "one", rev: 1 }] } : {},
      need: () => ({ kind: "throw" }),
    },
    newPractice() {},
    newMatch: () => begun.push(1),
    resumeMatch() {
      if (broken) throw new Error("unreadable");
      begun.push("resumed");
    },
    useMode() {},
  };
  await startModeSolo({
    game,
    cards: { close() {}, tick() {}, notice: (n) => said.push(n) },
    mod: { id: "one", name: "One", end: () => ({}) },
    you: () => ({ name: "Mighty Maple" }),
    home() {},
    games() {},
  });
  const press = async (label) => {
    await said
      .at(-1)
      .actions.find(([l]) => l === label)[1]();
    await new Promise((r) => setTimeout(r));
  };
  return {
    said,
    begun,
    press,
    slot: () => JSON.parse(kept.get("kubb:mode:one:game") ?? "null"),
    done() {
      globalThis.localStorage = was[0];
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: was[1],
      });
    },
  };
}

test("a game open in another tab is left to it, and picked up here once that tab closes", async () => {
  let held = [{ name: "kubb:solo:m1" }];
  const p = await openedOn({ held: () => held });
  try {
    assert.equal(p.said.at(-1).test, "mode-elsewhere");
    assert.deepEqual(p.begun, [], "no new game takes its place");
    assert.equal(p.slot().id, "m1");
    await p.press("TRY AGAIN");
    assert.equal(p.said.at(-1).test, "mode-elsewhere", "still there");
    held = [];
    await p.press("TRY AGAIN");
    assert.equal(p.said.at(-1).test, "mode-resume");
  } finally {
    p.done();
  }
});

test("a kept game that cannot be read is said to be lost before a new one begins", async () => {
  const p = await openedOn({ broken: true });
  try {
    await p.press("RESUME");
    assert.equal(p.said.at(-1).test, "mode-unread");
    assert.equal(p.said.at(-1).text, SOLO_WORDS.unreadText);
    assert.deepEqual(p.begun, []);
    assert.equal(p.slot(), null);
  } finally {
    p.done();
  }
});

test("a game begun before the page knows who is signed in goes to them once it does", async () => {
  for (const [who, sends] of [
    ["birch", 1],
    [null, 0], // a guest
  ]) {
    let id = null;
    let tell;
    const sent = [];
    const { game } = await soloGame({
      send: (o) => (sent.push(o.id), Promise.resolve({ ok: true })),
      account: () => id,
      accountAsked: new Promise((done) => (tell = done)),
    });
    id = who;
    tell();
    await new Promise((done) => setTimeout(done));
    game.onNeed({ kind: "over" });
    assert.equal(sent.length, sends, String(who));
  }
});

test("a guest's game stays theirs when somebody signs in during it", async () => {
  let id = null;
  const sent = [];
  const { game } = await soloGame({
    send: (o) => (sent.push(o.id), Promise.resolve({ ok: true })),
    account: () => id,
    accountAsked: Promise.resolve(),
  });
  id = "birch";
  await new Promise((done) => setTimeout(done));
  game.onNeed({ kind: "over" });
  assert.equal(sent.length, 0);
});

test("a guest's finished game is not sent, and its end screen asks them to sign in", async () => {
  const strip = {};
  const asked = [];
  const sent = [];
  const { game, at } = await soloGame({
    send: (o) => (sent.push(o.id), null),
    account: () => null,
    guest: (o) => (asked.push(o.id), strip),
  });
  assert.equal(at.actions.paid(), strip);
  game.onNeed({ kind: "over" });
  assert.equal(at.actions.paid(), strip);
  assert.deepEqual([asked.length, sent.length], [1, 0]);
  // an account's own game never asks
  const mine = await soloGame({
    send: () => Promise.resolve({ ok: true }),
    account: () => "me",
    guest: () => assert.fail("asked"),
  });
  assert.ok(mine.at.actions.paid().kept);
});

// One game in a page of its own on `kept`, the device's memory: begun, or gone on with
// (`resume`), then finished. What was sent, and what a guest's end asked.
async function onDevice(
  kept,
  { resume = false, who, finish = true, games, pick, again = false },
) {
  const was = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
  };
  const start = JSON.stringify({
    opts: {
      seed: 7,
      start: { year: 2026, month: 12, day: 24, hour: 9, min: 5 },
      ...(games && { game: resume ? games[0].id : (pick ?? games[0].id) }),
    },
  });
  const sent = [];
  const asked = [];
  const begun = [];
  const need = { kind: "throw" };
  const trail = { kind: "match", start, now: "{}", actions: [], hashes: [] };
  const game = {
    mode: "match",
    engine: {
      version: "4.0.9",
      has: () => false,
      call: () => ({ modes: [{ id: "one", rev: 1, games }] }),
      need: () => need,
    },
    newMatch(opts) {
      begun.push(opts.game ?? "first");
      this.trail = trail;
    },
    resumeMatch() {
      this.trail = trail;
    },
    newPractice() {},
    useMode(_, o) {
      actions = o.actions;
    },
  };
  let actions;
  try {
    await startModeSolo({
      game,
      cards: { close() {}, tick() {}, notice() {} },
      mod: {
        id: "one",
        name: "One",
        end: () => ({}),
        games: games?.map((g) => g.id),
      },
      you: () => ({ name: "Mighty Maple" }),
      resume,
      pick,
      send: (o) => (sent.push(o.owner ?? null), Promise.resolve({ ok: false })),
      guest: (o) => (asked.push(o.id), null),
      home() {},
      games() {},
      ...who,
    });
    if (finish) {
      need.kind = "over";
      game.onNeed({ kind: "over" });
      await new Promise((done) => setTimeout(done));
    }
    if (again) await actions.again();
  } finally {
    globalThis.localStorage = was;
  }
  return { sent, asked, ...(games && { begun }) };
}
const never = new Promise(() => {});
const unknown = {
  account: () => null,
  known: () => false,
  accountAsked: never,
};
const knownAs = (id) => ({
  account: () => id,
  known: () => true,
  accountAsked: Promise.resolve(),
});

test("Play Again after a kept game plays that game, whatever the link named", async () => {
  const kept = new Map();
  const games = [
    { id: "first", name: "First" },
    { id: "other", name: "Other" },
  ];
  await onDevice(kept, { who: unknown, finish: false, games, pick: "first" });
  const r = await onDevice(kept, {
    resume: true,
    who: unknown,
    games,
    pick: "other",
    again: true,
  });
  assert.deepEqual(r.begun, ["first"]);
});

test("a game reloaded before the account answered goes to the account once it has", async () => {
  const kept = new Map();
  await onDevice(kept, { who: unknown, finish: false });
  const r = await onDevice(kept, { resume: true, who: knownAs("birch") });
  assert.deepEqual(r, { sent: ["birch"], asked: [] });
});

test("one reloaded by a guest after all is still a guest's", async () => {
  const kept = new Map();
  await onDevice(kept, { who: unknown, finish: false });
  const r = await onDevice(kept, { resume: true, who: knownAs(null) });
  assert.equal(r.sent.length, 0);
  assert.equal(r.asked.length, 1);
});

test("a game finished with nobody known is handed on to be kept, not dropped as a guest's", async () => {
  const failed = { ...unknown, accountAsked: Promise.resolve() };
  assert.deepEqual(await onDevice(new Map(), { who: failed }), {
    sent: [null],
    asked: [],
  });
});

test("an account's game gone on with and finished offline is kept for that account", async () => {
  const kept = new Map();
  await onDevice(kept, { who: knownAs("birch"), finish: false });
  const r = await onDevice(kept, { resume: true, who: unknown });
  assert.deepEqual(r, { sent: ["birch"], asked: [] });
});
