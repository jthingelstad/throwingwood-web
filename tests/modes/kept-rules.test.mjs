// Speed Kubb's games kept on a device from engine 4.0.8, opened on the engine this page
// carries (src/modes/solo.js): the second game's rules changed, so its kept game is said to
// have changed, dropped, and a new one is the same game; King Race's goes on as it was. The
// games are the engine's own fixture (kubb-engine tests/fixtures/speed-4.0.8). Baseball's and
// Power's were kept by this site on 4.0.8, and go on under 4.0.11's baseline order.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Engine } from "../../src/engine/index.js";
import { bundleLua, modesEngine } from "../../tools/lua-bundle.mjs";
import {
  gameOfSave,
  revOf,
  rulesRefused,
  startModeSolo,
} from "../../src/modes/solo.js";
import speed from "../../src/modes/speed/index.js";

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
    .modes.find((m) => m.id === "speed")
    .games.find((g) => g.id === "many").name;
  assert.equal(rulesRefused(engine, saveOf("many", engine)), true);
  assert.equal(rulesRefused(engine, saveOf("kingrace", engine)), false);
  assert.equal(gameOfSave(saveOf("many", engine)), "many");
  assert.equal(gameOfSave({ start: "not json" }), null);
  assert.throws(
    () => engine.restoreChecked(OLD.many.snap),
    (err) => err.code === "rules" && err.message.includes(name),
  );
  engine.restoreChecked(OLD.kingrace.snap);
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

test("King Race kept from 4.0.8 waits, and goes on", async () => {
  const { said, began, resumed } = await opened("kingrace");
  assert.deepEqual(
    said.map((n) => n.test),
    ["mode-resume"],
  );
  assert.equal(said[0].text, "2 of 5 down");
  await tap(said[0], "RESUME");
  assert.deepEqual(resumed, ["kept-kingrace"]);
  assert.equal(began.length, 0);
});

const TURNS = JSON.parse(
  fs.readFileSync("tests/fixtures/modes-4.0.8.json", "utf8"),
);
for (const id of ["baseball", "power"])
  test(`a ${id} game kept from 4.0.8 goes on, every action as it was`, async () => {
    const engine = await Engine.create({ sources });
    const save = TURNS[id];
    assert.equal(save.rev, revOf(engine, id));
    assert.equal(save.engine, "4.0");
    assert.equal(rulesRefused(engine, save), false);
    engine.restoreChecked(save.snap);
    assert.equal(engine.need().variant.id, id);
    // played again from its start, as the api checks it once it is over: every action and
    // hash holds, and all that is missing is the end
    const why = (hashes) =>
      engine.call("modeFacts", {
        start: save.start,
        log: save.actions.map((a, i) => ({ a, h: hashes[i] })),
      }).why;
    assert.match(why(save.hashes), /not over/);
    const wrong = [...save.hashes.slice(0, -1), "00000000"];
    assert.doesNotMatch(why(wrong), /not over/);
  });
