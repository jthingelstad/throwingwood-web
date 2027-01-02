// src/game/solo-save.ts, the pure part: what is kept of a match against the computer,
// whose it is, what is offered back, and the records waiting to be sent. The browser
// half (reloads, RESUME, NEW MATCH, PLAY NOW, REMATCH mid-send, two tabs, blocked
// storage) is in client.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  saveOf,
  readSave,
  keptSave,
  engineKeeps,
  keepSave,
  clearSave,
  matchId,
  addPending,
  bindPending,
  dropPending,
  pendingRecords,
  RESUME_WORDS,
  OLD_SAVE_WORDS,
  SAVE_VERSION,
} from "../../src/game/solo-save.ts";
import { OLD_REPLAY } from "../../src/replay/player.ts";

const memory = () => {
  const m = new Map();
  return {
    get: (k, f = null) => (m.has(k) ? JSON.parse(m.get(k)) : f),
    set: (k, v) => m.set(k, JSON.stringify(v)),
  };
};
const startOf = (seed, min = 5) =>
  JSON.stringify({
    v: 1,
    opts: { seed, start: { year: 2026, month: 11, day: 22, hour: 14, min } },
  });
// over: the engine's need (the page's may still be the throw before, mid-playback)
const game = ({ seed = 7, over = false } = {}) => ({
  mode: "match",
  need: { kind: "throw", turn: 3 },
  engine: { need: () => ({ kind: over ? "over" : "throw" }) },
  viewData: { scene: "beach" },
  trail: {
    kind: "match",
    start: startOf(seed),
    actions: [{ type: "throw" }],
    hashes: ["h1"],
    now: "{snap}",
  },
});

test("a match's identity is its seed and start", () => {
  assert.equal(matchId(startOf(7)), "7@2026-11-22T14:5");
  assert.notEqual(matchId(startOf(7)), matchId(startOf(8)));
  assert.notEqual(matchId(startOf(7, 5)), matchId(startOf(7, 6)));
  assert.equal(matchId("not json"), null);
});

test("a match is kept as it is played, with its id, and marked over by the engine", () => {
  const s = saveOf(game(), "0.15");
  assert.equal(s.v, SAVE_VERSION);
  assert.equal(s.id, "7@2026-11-22T14:5");
  assert.equal(s.over, false);
  assert.equal(s.turn, 3);
  assert.equal(saveOf(game({ over: true }), "0.15").over, true);
  assert.equal(saveOf({ ...game(), mode: "practice" }, "0.15"), null);
});

test("one slot, the newest wins: a claim takes it, a later write only while it is its own", () => {
  const store = memory();
  const a = saveOf(game({ seed: 1 }), "0.15");
  const b = saveOf(game({ seed: 2 }), "0.15");
  assert.equal(keepSave(a, { claim: true }, store), true);
  assert.equal(keepSave(a, {}, store), true, "its own");
  assert.equal(
    keepSave(b, { claim: true }, store),
    true,
    "a newer match claims it",
  );
  assert.equal(keepSave(a, {}, store), false, "the older one yields");
  assert.equal(readSave("0.15", store).id, b.id);
  // clearing is by id: the older match's end never clears the newer one's save
  assert.equal(clearSave(a.id, store), false);
  assert.equal(readSave("0.15", store).id, b.id);
  assert.equal(clearSave(b.id, store), true);
  assert.equal(readSave("0.15", store), null);
  assert.equal(keepSave(a, {}, store), true, "an empty slot is anyone's");
  // a tab may always replace its own earlier match, never another tab's
  assert.equal(keepSave(a, { claim: true, tab: "t1" }, store), true);
  assert.equal(
    keepSave(b, { tab: "t1" }, store),
    true,
    "the same tab's next match",
  );
  assert.equal(
    keepSave(a, { tab: "t2" }, store),
    false,
    "another tab's other match",
  );
  assert.equal(readSave("0.15", store).tab, "t1");
});

test("only a whole save on this engine is offered; anything else is dropped", () => {
  const store = memory();
  keepSave(saveOf(game(), "0.15"), { claim: true }, store);
  assert.ok(readSave("0.15", store));
  // a match kept on an older engine the page still carries is offered on it
  assert.ok(readSave(["0.16", "0.15"], store), "a carried older engine");
  assert.equal(readSave("0.16", store), null, "another engine");
  assert.equal(store.get("soloMatch"), null, "and dropped");
  keepSave({ ...saveOf(game(), "0.15"), hashes: [] }, { claim: true }, store);
  assert.equal(readSave("0.15", store), null, "a hash short");
  keepSave({ ...saveOf(game(), "0.15"), id: "other" }, { claim: true }, store);
  assert.equal(readSave("0.15", store), null, "an id that is not its start's");
});

// QA play-through 2026-12-02: a match kept on engine 1.10, opened on a page that
// carries 1.11 alone, went without a word. A whole save on an older engine is told
// apart from a broken one, so the page can say so once; either way it is dropped.
test("a whole save on an older engine is refused as old; a broken one is not", () => {
  const store = memory();
  keepSave(saveOf(game(), "1.10"), { claim: true }, store);
  assert.deepEqual(keptSave(["1.13"], store), {
    save: null,
    old: true,
    newer: false,
  });
  assert.equal(store.get("soloMatch"), null, "dropped");
  assert.deepEqual(
    keptSave(["1.13"], store),
    { save: null, old: false, newer: false },
    "told once: the slot is empty now",
  );
  // the same match on a carried engine is offered, not old
  keepSave(saveOf(game(), "1.13"), { claim: true }, store);
  assert.equal(keptSave(["1.13"], store).save?.engine, "1.13");
  assert.equal(keptSave(["1.13"], store).old, false);
  // broken saves on an older engine are dropped without a word
  keepSave({ ...saveOf(game(), "1.10"), hashes: [] }, { claim: true }, store);
  assert.deepEqual(keptSave(["1.13"], store), {
    save: null,
    old: false,
    newer: false,
  });
  keepSave({ ...saveOf(game(), "1.10"), id: "x" }, { claim: true }, store);
  assert.deepEqual(keptSave(["1.13"], store), {
    save: null,
    old: false,
    newer: false,
  });
  // "0.9" is older than "0.10"
  keepSave(saveOf(game(), "0.9"), { claim: true }, store);
  assert.equal(keptSave(["0.10"], store).old, true);
});

// The page of the version before, after a newer one was open here (a tab or an installed
// game that has not updated, or a page taken back): the newer match was deleted unsaid.
test("a whole save on a newer engine stays, and comes back on a page that carries it", () => {
  const store = memory();
  const newer = { ...saveOf(game({ seed: 1 }), "4.1"), tab: "t1" };
  const other = saveOf(game({ seed: 2 }), "3.3");
  const old = ["3.3", "3.2"];
  const claim = { claim: true, tab: "t2", engines: old };
  keepSave(newer, { claim: true }, store);
  for (let i = 0; i < 2; i++)
    assert.deepEqual(keptSave(old, store), {
      save: null,
      old: false,
      newer: true,
    });
  assert.deepEqual(store.get("soloMatch"), newer, "left as it was");
  // another match takes the slot, and the newer one is set aside
  assert.equal(keepSave(other, claim, store), true);
  assert.equal(readSave(old, store).id, other.id);
  assert.deepEqual(store.get("soloMatchNewer"), newer);
  // that match's end clears its own save alone, and the next is not told of the newer one
  assert.equal(clearSave(other.id, store), true);
  assert.deepEqual(keptSave(old, store), {
    save: null,
    old: false,
    newer: false,
  });
  assert.deepEqual(store.get("soloMatchNewer"), newer);
  // back on the newer page, once nothing is in the slot
  assert.deepEqual(readSave(["4.1", ...old], store), newer);
  assert.equal(store.get("soloMatchNewer"), null);
  assert.equal(clearSave(newer.id, store), true);
  assert.equal(readSave(["4.1", ...old], store), null);
});

test("a match set aside goes when it ends in the tab still playing it", () => {
  const store = memory();
  const newer = saveOf(game({ seed: 1 }), "4.1");
  const other = saveOf(game({ seed: 2 }), "3.3");
  keepSave(newer, { claim: true }, store);
  keepSave(other, { claim: true, engines: ["3.3"] }, store);
  clearSave(newer.id, store);
  assert.equal(store.get("soloMatchNewer"), null);
  assert.equal(readSave("3.3", store).id, other.id);
});

// prefs.ts drops a write that does not fit without a word (Codex on web #832).
test("with no room for a second copy, a newer save is neither lost nor written over", () => {
  const m = new Map();
  let room = Infinity;
  const store = {
    get: (k, f = null) => (m.has(k) ? JSON.parse(m.get(k)) : f),
    set: (k, v) => {
      const text = JSON.stringify(v);
      let used = text.length;
      for (const [key, had] of m) if (key !== k) used += had.length;
      if (used <= room) m.set(k, text);
    },
  };
  const newer = saveOf(game({ seed: 1 }), "4.1");
  const other = saveOf(game({ seed: 2 }), "3.3");
  keepSave(newer, { claim: true }, store);
  room = JSON.stringify(newer).length + 20;
  assert.equal(
    keepSave(other, { claim: true, engines: ["3.3"] }, store),
    "unkept",
  );
  assert.deepEqual(store.get("soloMatch"), newer);
  // set aside, and no room to bring it back: offered all the same, and still there
  m.clear();
  m.set("soloMatchNewer", JSON.stringify(newer));
  for (let i = 0; i < 2; i++)
    assert.deepEqual(readSave(["4.1", "3.3"], store), newer);
  assert.deepEqual(store.get("soloMatchNewer"), newer);
});

test("a broken save on a newer engine is dropped, and an older match is never set aside", () => {
  const store = memory();
  keepSave({ ...saveOf(game(), "4.1"), hashes: [] }, { claim: true }, store);
  assert.deepEqual(keptSave(["3.3"], store), {
    save: null,
    old: false,
    newer: false,
  });
  assert.equal(store.get("soloMatch"), null);
  keepSave(saveOf(game({ seed: 1 }), "3.2"), { claim: true }, store);
  keepSave(
    saveOf(game({ seed: 2 }), "3.3"),
    { claim: true, engines: ["3.3", "3.2"] },
    store,
  );
  assert.equal(store.get("soloMatchNewer"), null);
});

test("the old save's words are the old replay's, said of a match to continue", () => {
  assert.equal(
    OLD_SAVE_WORDS.text,
    OLD_REPLAY.replace("replayed", "continued"),
  );
});

test("an owner resolved after saving binds once and the retry is still available", () => {
  const store = memory();
  addPending("a", { g: 1 }, store);
  bindPending("a", "anna", store);
  bindPending("a", "bert", store);
  bindPending("other", "bert", store);
  assert.deepEqual(pendingRecords(store), [
    { id: "a", message: { g: 1, forAccount: "anna" }, tries: 1 },
  ]);
});

test("records waiting: by id, the try counted before each send", () => {
  const store = memory();
  assert.equal(addPending("a", { g: 1 }, store), 1);
  assert.equal(addPending("b", { g: 2 }, store), 1);
  assert.equal(addPending("a", { g: 1 }, store), 2);
  assert.deepEqual(
    pendingRecords(store).map((p) => [p.id, p.tries]),
    [
      ["a", 2],
      ["b", 1],
    ],
  );
  dropPending("a", store);
  assert.deepEqual(
    pendingRecords(store).map((p) => p.id),
    ["b"],
  );
});

test("storage that throws never stops play", () => {
  const was = globalThis.localStorage;
  globalThis.localStorage = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("full");
    },
  };
  try {
    assert.doesNotThrow(() =>
      keepSave(saveOf(game(), "0.15"), { claim: true }),
    );
    assert.equal(readSave("0.15"), null);
    assert.doesNotThrow(() => clearSave("x"));
    assert.doesNotThrow(() => addPending("x", {}));
    assert.deepEqual(pendingRecords(), []);
  } finally {
    globalThis.localStorage = was;
  }
});

test("the resume card's words", () => {
  assert.equal(RESUME_WORDS.title, "Your match is waiting");
  assert.equal(
    RESUME_WORDS.text({ turn: 4 }, "Park"),
    "A match against the computer is kept on this device (Park, turn 4). Carry on where you left off, or start a new one.",
  );
});

test("the same match cannot be reclaimed through an earlier resume dialog after it advances", async () => {
  const { takeSlot } = await import("../../src/game/match-lock.ts");
  const offered = { id: "same", snap: "start", actions: [], hashes: [] };
  const moved = {
    ...offered,
    snap: "finished",
    actions: [{}],
    hashes: ["last"],
  };
  assert.equal(await takeSlot("kubb", offered, () => moved, null), null);
  const release = await takeSlot("kubb", offered, () => offered, null);
  assert.equal(typeof release, "function");
  release();
});

test("a trial of another engine never makes a newer version's match look old", () => {
  const store = memory();
  const found = (trials) =>
    keptSave(engineKeeps(trials, ["4.3"], store), store);
  keepSave(saveOf(game(), "4.4"), { claim: true }, store);
  // its own trial over and a newer one here: left where it is, and told
  assert.deepEqual(found(["4.5"]), { save: null, old: false, newer: true });
  // its own here: it goes on
  assert.equal(found(["4.5", "4.4"]).save?.engine, "4.4");
  // another match sets it aside, never writes over it
  const next = saveOf(game({ seed: 8 }), "4.3");
  const engines = engineKeeps(["4.5"], ["4.3"], store);
  keepSave(next, { claim: true, engines }, store);
  clearSave(next.id, store);
  assert.equal(found(["4.4"]).save?.engine, "4.4");
});
