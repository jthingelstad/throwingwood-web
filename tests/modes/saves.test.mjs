// A mode's games against the computer, kept on the device (src/modes/saves.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FINISHED,
  dropModeGame,
  finishModeGame,
  finishedModeGames,
  keepModeGame,
  keptModeGame,
  modeLevel,
  modeOfRecord,
  modeOptions,
  sentModeGame,
  setModeLevel,
  setModeOption,
  wholeRecord,
} from "../../src/modes/saves.ts";

const memory = () => {
  const m = new Map();
  return {
    keys: () => [...m.keys()],
    get: (k, d) => (m.has(k) ? structuredClone(m.get(k)) : d),
    set: (k, v) => m.set(k, structuredClone(v)),
  };
};
// a game as saveOf reads it (src/game/solo-save.ts)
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

test("a finished game whose end the full device never kept leaves the slot all the same", () => {
  const store = memory();
  keepModeGame("one", game(), "4.0", about, store);
  const id = keptModeGame("one", {}, store).id;
  const last = { over: true, brief: "Won" };
  assert.equal(finishModeGame("one", "another", store, last), false);
  assert.equal(finishModeGame("one", id, store, { over: false }), false);
  assert.ok(finishModeGame("one", id, store, last));
  assert.equal(keptModeGame("one", {}, store), null);
  assert.deepEqual(
    finishedModeGames("one", store).map((g) => [g.id, g.brief]),
    [[id, "Won"]],
  );
});

test("a finished game leaves the slot for the finished ones once its end is shown", () => {
  const store = memory();
  keepModeGame("one", game(), "4.0", about, store);
  const playing = keptModeGame("one", {}, store).id;
  assert.equal(finishModeGame("one", playing, store), false);
  const over = game({ over: true });
  keepModeGame("one", over, "4.0", { ...about, brief: "Won", now: 9 }, store);
  // a page closed now finds it again, over
  assert.equal(keptModeGame("one", {}, store).over, true);
  assert.equal(finishedModeGames("one", store).length, 0);
  assert.equal(finishModeGame("one", "another", store), false);
  assert.ok(finishModeGame("one", playing, store));
  assert.equal(finishModeGame("one", playing, store), false);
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

test("a record's mode, whether it is whole, and the id the api gave the game", () => {
  const start = JSON.stringify({ opts: { variant: "one" } });
  assert.equal(modeOfRecord({ g: { start } }), "one");
  assert.equal(modeOfRecord({ g: { start: '{"opts":{}}' } }), null);
  assert.equal(modeOfRecord({ g: { start: "-" } }), null);
  assert.ok(wholeRecord({ g: { dropped: ["final", "hashes", "file"] } }));
  assert.ok(wholeRecord({ g: {} }));
  assert.equal(wholeRecord({ g: { dropped: ["history"] } }), false);
  const store = memory();
  keepModeGame("one", game({ over: true }), "4.0", about, store);
  const id = keptModeGame("one", {}, store).id;
  finishModeGame("one", id, store);
  assert.equal(sentModeGame("one", "another", "aa", store), false);
  assert.ok(sentModeGame("one", id, "aa", store));
  assert.equal(finishedModeGames("one", store)[0].sent, "aa");
});

test("what was picked last of a mode's options is kept, each mode's its own", () => {
  const store = memory();
  assert.deepEqual(modeOptions("one", store), {});
  setModeOption("one", "innings", 9, store);
  setModeOption("one", "other", "x", store);
  setModeOption("two", "innings", 7, store);
  assert.deepEqual(modeOptions("one", store), { innings: 9, other: "x" });
  assert.deepEqual(modeOptions("two", store), { innings: 7 });
});

test("a game keeps what was picked for it, and so does its line when it is over", () => {
  const store = memory();
  const options = { innings: 9 };
  keepModeGame(
    "one",
    game({ over: true }),
    "4.0",
    { ...about, options },
    store,
  );
  const kept = keptModeGame("one", {}, store);
  assert.deepEqual(kept.options, options);
  finishModeGame("one", kept.id, store);
  assert.deepEqual(finishedModeGames("one", store)[0].options, options);
});
