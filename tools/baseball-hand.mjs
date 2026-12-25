// A short Baseball game on the web reference engine. Only raw input, names,
// seeds and the save point are scripted. Keep Lua's canonical snapshots as text.
import assert from "node:assert/strict";
import { Engine } from "../src/engine/index.ts";
import { handCue, atMark } from "../src/game/hand.ts";
import {
  beginDescent,
  powerTap,
  timedRelease,
  timedRearmed,
} from "../src/game/timed.ts";
import { bundleLua, modesEngine } from "./lua-bundle.mjs";

const at = { year: 2026, month: 12, day: 23, hour: 8, min: 0 };
const practice = {
  mode: "practice",
  throw: "easy",
  scene: "day",
  lesson: "field",
  seed: 7,
};
const setup = {
  mode: "match",
  variant: "baseball",
  seed: 7,
  first: "B",
  cpu: "B",
  computer: "beginner",
  start: at,
  teams: {
    A: {
      name: "Brave Birch",
      players: [{ name: "Brave Birch", throw: "easy" }],
    },
    B: {
      name: "Beginner Bot",
      players: [{ name: "Beginner Bot", level: "beginner" }],
    },
  },
};

function press(engine, id, pressesMs, lagMs = 0) {
  const guided = id === "guided";
  const level = "easy";
  const { dial } = engine.view();
  const { timing, deadDeg } = dial;
  const [start, power, release] = pressesMs;
  // Only the presses judged against the display have their latency removed.
  const turn = power / 1000 - lagMs / 1000;
  const end = release / 1000 - lagMs / 1000;
  const stroke = beginDescent(start / 1000, level);
  stroke.descent = timing.descent;
  stroke.sweep = timing.sweep;
  if (guided) stroke.guide = timing;
  const game = { timedSwing: stroke, activeThrowLevel: level };
  const cue = (t) => "timedHand." + handCue(game, t);
  if (guided) assert.ok(atMark(stroke, turn));
  const cues = [cue(turn)];
  assert.equal(powerTap(stroke, turn, dial).why, undefined);
  if (guided) assert.ok(atMark(stroke, end));
  cues.push(cue(end));
  const result = timedRelease(stroke, end);
  const hand = result.why ? null : result;
  const input = {
    id,
    level,
    guided,
    deadDeg,
    timing,
    pressesMs,
    lagMs,
    cues,
    hand,
  };
  if (!hand) {
    assert.equal(result.why, "early");
    const last = { at: release, letDown: true, miss: "soon" };
    assert.ok(!timedRearmed(last, release + 499));
    assert.ok(timedRearmed(last, release + 500));
    game.timedSwing = null;
    game.timedLast = last;
    cues.push(cue(release / 1000));
    return { ...input, event: "letdown", action: null, rearmMs: 500 };
  }
  const { event, action, recording } = engine.frame({ hand, dt: 1 / 60, at });
  assert.equal(event, "release");
  engine.call("finish");
  return { ...input, event, action, down: recording.result.down };
}

export async function baseballHand({
  sources = bundleLua(modesEngine().dir),
} = {}) {
  const engine = await Engine.create({ sources });
  const resumed = await Engine.create({ sources });
  try {
    engine.newPractice(practice);
    const guided = press(engine, "guided", [1000, 3500, 4700]);
    const field = engine.newPractice(practice);
    const { x, y } = field.aim.marker;
    const reset = { x, y, toppled: field.items[0].toppled };
    const early = press(engine, "early", [9000, 10948, 11028], 24);
    const repeat = press(engine, "repeat", [12000, 13948, 14548], 24);
    assert.equal(guided.down, 1);
    assert.equal(repeat.down, 1);

    engine.newMatch(setup);
    const { snap: start, hash: h0 } = engine.snapshotWithHash();
    const log = [];
    function record(e, a) {
      log.push({ a, h: e.hash().hash });
    }
    function apply(e, a) {
      e.call("apply", a);
      record(e, a);
    }
    const opening = press(engine, "opening", [20000, 21505, 22089], 20);
    record(engine, opening.action);
    assert.equal(engine.need().kind, "variant");
    apply(engine, { type: "variant", act: "choose", bat: "last" });
    function bot(e) {
      assert.ok(e.need().cpu);
      for (let i = 0; i < 300; i++) {
        const { action } = e.frame({ dt: 1 / 60, speed: 8, at });
        if (!action) continue;
        assert.ok(action.scripted && action.swing);
        record(e, action);
        e.call("finish");
        return;
      }
      assert.fail("bot did not play");
    }
    bot(engine);
    const save = { after: log.length, ...engine.snapshotWithHash() };
    resumed.restoreChecked(save.snap);
    assert.equal(resumed.hash().hash, save.hash);
    while (resumed.need().cpu && log.length < 12) bot(resumed);
    assert.equal(resumed.need().side, "A");
    apply(resumed, { type: "resign" });
    const facts = engine.call("modeFacts", { start, log });
    assert.ok(facts.ok, facts.why);
    return {
      schema: 1,
      engine: engine.version,
      practice,
      reset,
      strokes: [guided, early, repeat, opening],
      setup,
      start,
      h0,
      log,
      save,
      facts,
    };
  } finally {
    resumed.lua.global.close();
    engine.lua.global.close();
  }
}
