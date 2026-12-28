// The types of the engine's answers (src/engine/answers.ts) against the answers of every
// engine the site carries: each plays a practice pitch, a match of its own computers and a
// person's turn, is looked back at and restored, and every differently shaped answer on the
// way is given to the compiler with the type its call has. A field an engine starts or
// stops sending fails here, before the page meets it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { compileAnswers } from "../../tools/answer-types.mjs";
import { Engine } from "../../src/engine/index.ts";
import {
  bundleLua,
  carriedEngines,
  modesEngine,
  servedEngine,
  stagedEngine,
} from "../../tools/lua-bundle.mjs";
import { SETUP } from "../../tools/replay-fixture.mjs";

const TYPES = new URL("../../src/engine/answers.ts", import.meta.url).pathname;
const TYPED = new Set(
  [
    ...fs
      .readFileSync(TYPES, "utf8")
      .split("export type EngineAnswers")[1]
      .matchAll(/^ {2}(\w+): /gm),
  ].map((m) => m[1]),
);

// Two answers of one shape need compiling once: the names and kinds, never the values.
function shapeOf(v) {
  if (v === null || typeof v !== "object") return v === null ? "0" : typeof v;
  if (Array.isArray(v)) return `[${[...new Set(v.map(shapeOf))].sort()}]`;
  return `{${Object.keys(v)
    .sort()
    .map((k) => `${k}:${shapeOf(v[k])}`)}}`;
}

// The same answer with one of each differently shaped entry in its lists.
function brief(v) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) {
    const seen = new Map(v.map((x) => [shapeOf(x), x]));
    return [...seen.values()].map(brief);
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, brief(x)]));
}

const nameOf = (dir) => dir.split("/vendor/").at(-1);

async function recorded(dir, play) {
  const engine = await Engine.create({ sources: bundleLua(dir) });
  const kept = new Map();
  const { call } = engine;
  engine.call = (method, args) => {
    const value = call.call(engine, method, args);
    if (TYPED.has(method)) {
      const key = `${method} ${shapeOf(value)}`;
      if (!kept.has(key))
        kept.set(key, { key: method, value: brief(value), about: nameOf(dir) });
    }
    return value;
  };
  try {
    await play(engine);
  } finally {
    engine.close();
  }
  return [...kept.values()];
}

// A person's throw with a swing: back, then through to the bottom.
function swing(engine) {
  engine.view();
  for (let arm = 0; arm >= -90; arm -= 6) engine.frame({ dt: 1 / 60, arm });
  for (let arm = -90; arm <= 40; arm += 10) {
    const out = engine.frame({ dt: 1 / 60, arm });
    if (out.action) return out;
  }
  return engine.frame({ dt: 1 / 60 });
}

function watch(engine) {
  const { duration } = engine.recording();
  for (const t of [0, duration / 2, duration]) engine.showAt(t);
}

async function playAll(engine) {
  // practice: nothing thrown yet, the aim by hand, a throw, a drill
  engine.newPractice({ surface: "grass" });
  engine.recording();
  engine.sheet();
  engine.setTarget(0.2, 4, true);
  engine.setStance(0.3, 0);
  engine.setArc(30);
  assert.ok(swing(engine).recording, "the practice throw was made");
  watch(engine);
  engine.aim();
  engine.setDrill(true);
  engine.reset();

  // the computers' match, from both cameras, to its end
  const setup = { ...SETUP, seed: 12, maxTurns: 4 };
  engine.newMatch(setup);
  const h0 = engine.hash().hash;
  const log = [];
  for (let i = 0; engine.need().kind !== "over"; i++) {
    assert.ok(i < 40000, "the match never ended");
    const out = engine.frame({ dt: 1 / 20 });
    if (!out.action) continue;
    log.push({ a: out.action, h: engine.hash().hash });
    engine.view();
    engine.frameView();
    if (out.recording && log.length < 4) watch(engine);
  }
  engine.sheet();
  const snap = engine.snapshot();
  engine.snapshotWithHash();
  engine.setWide({ left: -400, right: 400, top: 250, bottom: -250 });
  engine.view();
  engine.setWide(null);

  // looked back at, forward and back, then made again from its actions
  engine.replayLoad({ setup, log, h0, hash: log.at(-1).h, snap });
  for (let i = 0; i < 6; i++) engine.replayStep();
  engine.replayInfo();
  engine.replayBack();
  engine.replayRewind();
  engine.replayEnd();
  engine.rebuild({ setup, h0, log, ctx: { host: "p1" } });

  // a person against the computer: every kind of turn, by hand, on both sides
  engine.newMatch({ ...setup, cpu: "B", raising: "hand", maxTurns: 6 });
  engine.setControl({ sides: ["A"], cpu: true });
  for (let i = 0; i < 40000; i++) {
    const need = engine.need();
    if (need.kind === "over") break;
    if (need.kind === "raise" && !need.cpu)
      engine.apply({ type: "raise", kubb: need.kubb, which: need.default });
    else if (need.kind === "punish" && !need.cpu)
      engine.apply({ type: "punish", x: need.cursor.x, y: need.cursor.y });
    else if (need.kind === "throw" && !need.cpu) swing(engine);
    else engine.frame({ dt: 1 / 20 });
    engine.view();
  }
  engine.restore(snap);
}

const engines = [
  ...carriedEngines().map(({ dir }) => dir),
  ...[modesEngine(), stagedEngine(), servedEngine()]
    .filter(Boolean)
    .map(({ dir }) => dir),
];

for (const dir of engines) {
  test(`${nameOf(dir)}: every answer is what its type says`, async () => {
    const answers = await recorded(dir, playAll);
    const asked = new Set(answers.map((a) => a.key));
    for (const call of ["view", "need", "frame", "recording", "showAt"])
      assert.ok(asked.has(call), call);
    assert.deepEqual(compileAnswers(TYPES, "EngineAnswers", answers), []);
  });
}
