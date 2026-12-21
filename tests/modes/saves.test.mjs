// A mode's games against the computer, kept on the device (src/modes/saves.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FINISHED,
  dropModeGame,
  finishedModeGames,
  keepModeGame,
  keptModeGame,
  modeLevel,
  setModeLevel,
} from "../../src/modes/saves.js";

const memory = () => {
  const m = new Map();
  return {
    keys: () => [...m.keys()],
    get: (k, d) => (m.has(k) ? structuredClone(m.get(k)) : d),
    set: (k, v) => m.set(k, structuredClone(v)),
  };
};
// a game as saveOf reads it (src/game/solo-save.js)
const game = ({ seed = 7, over = false, hash = "h1" } = {}) => ({
  mode: "match",
  need: { kind: "throw", turn: 3 },
  engine: { need: () => ({ kind: over ? "over" : "throw" }) },
  trail: {
    kind: "match",
    start: JSON.stringify({
      opts: {
        seed,
        start: { year: 2026, month: 12, day: 21, hour: 9, min: 5 },
      },
    }),
    actions: [{ type: "throw" }],
    hashes: [hash],
    now: "{snap}",
  },
});
const about = { rev: 1, brief: "Top of the 2nd", level: "beginner" };

test("a mode's game is kept under its own key, never in Kubb's slot", () => {
  const store = memory();
  assert.ok(keepModeGame("one", game(), "4.0", { ...about, now: 5 }, store));
  assert.deepEqual(store.keys(), ["mode:one:game"]);
  const kept = keptModeGame("one", { engine: "4.0", rev: 1 }, store);
  assert.equal(kept.brief, "Top of the 2nd");
  assert.equal(kept.at, 5);
  assert.equal(kept.refused, undefined);
  assert.equal(keptModeGame("two", {}, store), null);
});

test("a game begun in another tab since is never written over by the older one", () => {
  const store = memory();
  const old = game({ seed: 1 });
  const newer = game({ seed: 2 });
  keepModeGame("one", old, "4.0", { ...about, claim: true }, store);
  keepModeGame("one", newer, "4.0", { ...about, claim: true }, store);
  const id = keptModeGame("one", {}, store).id;
  assert.equal(keepModeGame("one", old, "4.0", about, store), false);
  assert.equal(keptModeGame("one", {}, store).id, id);
  assert.ok(keepModeGame("one", newer, "4.0", about, store));
  // the older one finished is still among the finished, and the newer one stays
  keepModeGame("one", game({ seed: 1, over: true }), "4.0", about, store);
  assert.equal(finishedModeGames("one", store).length, 1);
  assert.equal(keptModeGame("one", {}, store).id, id);
});

test("other rules or another engine: the game is there and cannot go on", () => {
  const store = memory();
  keepModeGame("one", game(), "4.0", about, store);
  assert.equal(
    keptModeGame("one", { engine: "4.0", rev: 2 }, store).refused,
    true,
  );
  assert.equal(
    keptModeGame("one", { engine: "4.1", rev: 1 }, store).refused,
    true,
  );
  dropModeGame("one", store);
  assert.equal(keptModeGame("one", {}, store), null);
});

test("a finished game leaves the slot for the finished ones, newest first, once", () => {
  const store = memory();
  keepModeGame("one", game(), "4.0", about, store);
  const over = game({ over: true });
  keepModeGame("one", over, "4.0", { ...about, brief: "Won", now: 9 }, store);
  keepModeGame("one", over, "4.0", { ...about, brief: "Won", now: 9 }, store);
  assert.equal(keptModeGame("one", {}, store), null);
  assert.deepEqual(
    finishedModeGames("one", store).map((g) => [g.brief, g.at]),
    [["Won", 9]],
  );
  // another game's end leaves the one being played alone
  keepModeGame(
    "one",
    game({ seed: 8 }),
    "4.0",
    { ...about, claim: true },
    store,
  );
  keepModeGame("one", over, "4.0", about, store);
  assert.ok(keptModeGame("one", {}, store));
  for (let seed = 20; seed < 20 + FINISHED + 3; seed++)
    keepModeGame("one", game({ seed, over: true }), "4.0", about, store);
  assert.equal(finishedModeGames("one", store).length, FINISHED);
});

test("the computer's level: the one picked, else the mode's own", () => {
  const store = memory();
  const mod = { id: "one", home: { level: "club" } };
  assert.equal(modeLevel(mod, store), "club");
  assert.equal(modeLevel({ id: "two" }, store), "beginner");
  setModeLevel("one", "pro", store);
  assert.equal(modeLevel(mod, store), "pro");
  assert.equal(modeLevel({ id: "two" }, store), "beginner");
});
