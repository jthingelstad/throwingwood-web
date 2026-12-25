// Every mode changed revision with the computer hand. Keep the original
// 4.0.8 fixtures intact and exercise the current hand on a new game too.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Engine } from "../../src/engine/index.ts";
import { bundleLua, modesEngine } from "../../tools/lua-bundle.mjs";
import {
  gameOfSave,
  revOf,
  rulesRefused,
  startModeSolo,
} from "../../src/modes/solo.ts";
import { keptModeGame } from "../../src/modes/saves.ts";
import speed from "../../src/modes/speed/index.ts";

// (its lanes' names are ones the page's own door does not take)
const OLD = JSON.parse(
  fs
    .readFileSync("tests/fixtures/speed-4.0.8.json", "utf8")
    .replaceAll("Bot A", "Mighty Maple")
    .replaceAll("bot_a", "mighty_maple")
    .replaceAll("Bot B", "Epic Hickory")
    .replaceAll("bot_b", "epic_hickory"),
);
const sources = bundleLua(modesEngine().dir);
const KEY = "kubb:mode:speed:game";

const was = globalThis.localStorage;
let kept;
beforeEach(() => {
  kept = new Map();
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
  };
});
afterEach(() => {
  globalThis.localStorage = was;
});

const saveOf = (which, engine, more = {}) => ({
  id: `kept-${which}`,
  variant: "speed",
  engine: "4.0",
  rev: revOf(engine, "speed"),
  start: OLD[which].start,
  snap: OLD[which].snap,
  actions: OLD[which].log.map((x) => x.a),
  hashes: OLD[which].log.map((x) => x.h),
  brief: "2 of 5 down",
  ...more,
});

// The page opened on Speed Kubb with a game kept: what it says and plays.
async function opened(which, { resume = false, blind = false, over } = {}) {
  const engine = await Engine.create({ sources });
  const save = saveOf(which, engine, over ? { over: true } : {});
  if (which === "kingrace") save.rev = JSON.parse(save.start).opts.variantRev;
  kept.set(KEY, JSON.stringify(save));
  const said = [];
  const began = [];
  const resumed = [];
  const real = engine.call.bind(engine);
  if (blind)
    engine.call = (m, a) => (m === "modeFacts" ? { ok: true } : real(m, a));
  const game = {
    engine,
    need: null,
    trail: null,
    newPractice() {},
    useMode() {},
    newMatch(o) {
      began.push(o);
      engine.newMatch(o);
    },
    resumeMatch(s) {
      engine.restoreChecked(s.snap);
      resumed.push(s.id);
    },
  };
  await startModeSolo({
    game,
    mod: speed,
    cards: {
      close() {},
      tick() {},
      show: () => assert.fail("no choice of games is asked"),
      notice: (n) => said.push(n),
    },
    you: () => ({ name: "Mighty Maple" }),
    resume,
    home() {},
    games() {},
  });
  return { engine, save, said, began, resumed };
}

const tap = (notice, word) =>
  notice.actions.find(([label]) => label === word)[1]();

test("the engine's code says which kept game its rules refuse", async () => {
  const engine = await Engine.create({ sources });
  const name = engine
    .call("modes", {})
    .modes.find((m) => m.id === "speed").name;
  assert.equal(rulesRefused(engine, saveOf("many", engine)), true);
  assert.equal(rulesRefused(engine, saveOf("kingrace", engine)), true);
  assert.equal(gameOfSave(saveOf("many", engine)), "many");
  assert.equal(gameOfSave({ start: "not json" }), null);
  assert.throws(
    () => engine.restoreChecked(OLD.many.snap),
    (err) => err.code === "rules" && err.message.includes(name),
  );
  assert.throws(
    () => engine.restoreChecked(OLD.kingrace.snap),
    (err) => err.code === "rules" && err.message.includes(name),
  );
  // a mode with no such game, or a start that is not one: not the rules
  assert.equal(rulesRefused(engine, { start: "{}" }), false);
});

for (const [how, o] of [
  ["opened", {}],
  ["gone on with from Games", { resume: true }],
  ["refused only as it is restored", { resume: true, blind: true }],
])
  test(`the second game kept from 4.0.8, ${how}: said, dropped, begun again`, async () => {
    const { engine, said, began, resumed } = await opened("many", o);
    const many = engine
      .call("modes", {})
      .modes.find((m) => m.id === "speed")
      .games.find((g) => g.id === "many");
    assert.deepEqual(
      said.map((n) => n.test),
      ["mode-changed"],
    );
    assert.ok(said[0].text.startsWith(`${many.name} has changed`));
    assert.equal(JSON.parse(kept.get(KEY) ?? "null"), null, "dropped");
    assert.deepEqual([began.length, resumed.length], [0, 0]);
    await tap(said[0], "NEW GAME");
    assert.equal(began.length, 1);
    assert.equal(began[0].game, "many", "the same game, not King Race");
    assert.equal(began[0].variantOptions.players.length, 8);
  });

test("an older King Race offers another King Race and does not resume stale throws", async () => {
  const { engine, said, began, resumed } = await opened("kingrace", {
    resume: true,
  });
  assert.deepEqual(
    said.map((n) => n.test),
    ["mode-changed"],
  );
  assert.ok(said[0].text.startsWith("King Race has changed"));
  assert.equal(resumed.length, 0);
  await tap(said[0], "NEW GAME");
  assert.equal(began.length, 1);
  assert.equal(JSON.parse(engine.snapshot()).opts.game, "kingrace");
});

const TURNS = JSON.parse(
  fs.readFileSync("tests/fixtures/modes-4.0.8.json", "utf8"),
);
for (const id of ["baseball", "power"]) {
  test(`a ${id} game kept on the earlier hand cannot mix computer inputs`, async () => {
    const engine = await Engine.create({ sources });
    const old = TURNS[id];
    const rev = revOf(engine, id);
    assert.ok(old.rev < rev);
    assert.equal(
      keptModeGame(id, { engine: "4.0", rev }, { get: () => old }).refused,
      true,
    );
    assert.throws(() => engine.restoreChecked(old.snap), /another version/);
  });

  test(`a current ${id} game restores and replays each computer action`, async () => {
    const engine = await Engine.create({ sources });
    engine.newMatch({ variant: id, cpu: "both", seed: 7 });
    const start = engine.snapshot();
    const log = [];
    for (let f = 0; f < 1000 && log.length < 3; f++) {
      const { action } = engine.frame({ dt: 0.1, speed: 8 });
      if (action) log.push({ a: action, h: engine.call("hash").hash });
    }
    assert.equal(log.length, 3);
    assert.ok(log.some(({ a }) => a.type === "throw"));
    engine.call("finish");
    const { snap, hash } = engine.snapshotWithHash();
    assert.equal(rulesRefused(engine, { start }), false);
    engine.restoreChecked(snap);
    assert.equal(engine.call("hash").hash, hash);
    assert.equal(engine.need().variant.id, id);
    const why = () => engine.call("modeFacts", { start, log }).why;
    assert.match(why(), /not over/);
    log.at(-1).h = "00000000";
    assert.doesNotMatch(why(), /not over/);
  });
}
