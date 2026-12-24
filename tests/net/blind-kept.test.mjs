// A blind throw to go's sealed batons on this device (src/net/pitch-checked.js; docs/
// MULTIPLAYER.md "The blind throw to go"): one kept for each pitch, old ones taken off,
// and a resignation where one is never shown.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import "./room-engine.mjs";
import { Pitch } from "../../src/net/pitch.js";
import { ModePitch } from "../../src/modes/pitch.js";
import { pruneBlind, resignedStuck } from "../../src/net/pitch-checked.js";
import { tune } from "../../src/net/pitch-tune.js";

const DAY = 24 * 3600 * 1000;
class Storage {
  map = new Map();
  get length() {
    return this.map.size;
  }
  key(i) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k) {
    return this.map.get(k) ?? null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}
const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const stuckMs = tune.togoStuckMs;
const store = () => {
  const value = new Storage();
  Object.defineProperty(globalThis, "localStorage", {
    value,
    configurable: true,
  });
  return value;
};
afterEach(() => {
  tune.togoStuckMs = stuckMs;
  if (had) Object.defineProperty(globalThis, "localStorage", had);
  else delete globalThis.localStorage;
});

const page = (code, n) => {
  const p = Object.create(Pitch.prototype);
  return Object.assign(p, { code, local: { n, seq: 0 }, game: {} });
};
const sealed = (x) =>
  new Map([["1:A", { commit: { c: x }, reveal: { r: x } }]]);

test("two matches at once each keep their own sealed baton", () => {
  store();
  page("k7m2qx4p", 1).keepBlind(sealed("one"));
  page("w3n8rt5z", 4).keepBlind(sealed("two"));
  const back = page("k7m2qx4p", 1);
  back.restoreBlind(1);
  assert.deepEqual(back.game.blindKept, sealed("one"));
  const other = page("w3n8rt5z", 4);
  other.restoreBlind(4);
  assert.deepEqual(other.game.blindKept, sealed("two"));
  // the same pitch's next match has no use for it
  const next = page("k7m2qx4p", 2);
  next.restoreBlind(2);
  assert.equal(next.game.blindKept, undefined);
  assert.equal(localStorage.length, 1);
});

test("sealed batons of long ago, and the oldest of too many, are taken off", () => {
  const s = store();
  const now = 1000 * DAY;
  const put = (code, at) =>
    s.setItem(`kubb.blind.${code}`, JSON.stringify({ n: 1, kept: [], at }));
  put("mine", now - 90 * DAY);
  put("old", now - 31 * DAY);
  put("week", now - 7 * DAY);
  s.setItem("kubb.blind.before", JSON.stringify({ n: 1, kept: [] }));
  s.setItem("kubb.blind.bad", "{");
  s.setItem("kubb.other", "x");
  pruneBlind(s, "kubb.blind.mine", now);
  const names = () => [...s.map.keys()].map((k) => k.slice(11));
  assert.deepEqual(names(), ["mine", "week", "before", ""]);
  for (let i = 0; i < 50; i++) put(`p${i}`, now - i);
  pruneBlind(s, "kubb.blind.mine", now);
  assert.equal(names().length, 41, "39 others, this one and the other key");
  assert.ok(names().includes("p0") && !names().includes("before"));
});

const togo = (over = {}) => ({
  kind: "togo",
  round: 1,
  resignPending: "A",
  blind: { committed: { A: true, B: true } },
  thrown: { A: false, B: false },
  throwers: { A: {}, B: {} },
  ...over,
});
test("a resignation is stuck only where a baton committed is not shown", () => {
  assert.equal(resignedStuck(togo()), true);
  assert.equal(resignedStuck(togo({ thrown: { A: true } })), true);
  assert.equal(resignedStuck(togo({ resignPending: undefined })), false);
  assert.equal(
    resignedStuck(togo({ blind: { committed: { A: true, B: false } } })),
    false,
    "the other side is still to throw",
  );
  assert.equal(resignedStuck(togo({ blind: undefined })), false);
  assert.equal(resignedStuck({ kind: "throw", resignPending: "A" }), false);
});

function stuckPage(Kind, host = true) {
  const did = [];
  const p = Object.create(Kind.prototype);
  Object.assign(p, {
    mode: "match",
    local: { n: 3, seq: 4 },
    room: { status: "open", pending: [], isHost: () => host },
    game: { need: togo() },
    lobby: { say: (x) => did.push(x) },
    note() {},
    renderNet() {},
    async write(fn) {
      did.push(fn({ n: 3, started: true, teams: { A: ["a"], B: ["b"] } }));
      this.mode = "lobby";
    },
  });
  return { p, did };
}
test("a resigned throw to go that is lost says there is no result, to both", async () => {
  const say = tune.togoSayMs;
  tune.togoSayMs = 5;
  try {
    for (const host of [true, false]) {
      const { p } = stuckPage(Pitch, host);
      let drawn = 0;
      p.renderNet = () => drawn++;
      p.togoTimer = null;
      p.watchTogo();
      assert.equal(p.resignLine(), "", "its first moment");
      await soon();
      clearTimeout(p.togoTimer);
      assert.equal(drawn, 1);
      assert.match(p.resignLine(), /no result/);
      // shown after all: the resignation ends the game as any other
      p.game.need = togo({ thrown: { A: true, B: true } });
      p.watchTogo();
      assert.equal(p.togoLost, null);
      assert.equal(p.togoLostLine(p.game.need), null);
    }
  } finally {
    tune.togoSayMs = say;
  }
});

const soon = () => new Promise((r) => setTimeout(r, 30));

test("the host's page ends a resigned match whose throw to go cannot be", async () => {
  tune.togoStuckMs = 5;
  const { p, did } = stuckPage(Pitch);
  p.watchTogo();
  await soon();
  assert.equal(did[0].started, false);
  assert.match(did[1], /no result/);
  // shown in time: nothing
  const shown = stuckPage(Pitch);
  shown.p.watchTogo();
  shown.p.game.need = { kind: "throw", side: "B", resignPending: "A" };
  shown.p.watchTogo();
  await soon();
  assert.deepEqual(shown.did, []);
  // resigned here: from the pitch's answer on
  const own = stuckPage(Pitch);
  own.p.room.pending.push({ id: "a1" });
  own.p.watchTogo();
  await soon();
  assert.deepEqual(own.did, []);
  own.p.room.pending.length = 0;
  own.p.onOk({ seq: 5 });
  await soon();
  assert.equal(own.did[0].started, false);
  // not the host's to do
  const guest = stuckPage(Pitch, false);
  guest.p.watchTogo();
  await soon();
  assert.deepEqual(guest.did, []);
  // a mode's lobby does not begin the next game by itself
  const mode = stuckPage(ModePitch);
  mode.p.watchTogo();
  await soon();
  assert.equal(mode.did[0].started, false);
  assert.equal(mode.p.begunFor, 3);
});

test("only the owner of a lost committed seal gets the 4.1 no-result option", () => {
  const { p } = stuckPage(Pitch);
  const n = togo({
    resignPending: null,
    owe: [],
    throwers: { A: { key: "a" }, B: { key: "b" } },
  });
  const players = { A: [{ id: "a" }, { id: "mate" }], B: [{ id: "b" }] };
  p.match = { players };
  p.room.members = ["a", "mate", "b"].map((id) => ({ id, connected: true }));
  p.room.you = "a";
  p.game = {
    need: n,
    engine: { version: "4.1.2" },
    localSide: "A",
    blindKept: new Map(),
  };
  const actions = [];
  p.cards = {
    notice: (card) => {
      actions.push(card);
      return () => {};
    },
  };
  p.room.you = "mate";
  p.watchTogo();
  assert.equal(actions.length, 0, "another teammate has the seal");
  p.room.log = {
    n: 3,
    acts: [{ m: "a", a: { type: "togoCommit", side: "A", round: 1 } }],
  };
  const members = p.room.members;
  p.room.members = members.slice(1);
  p.watchTogo();
  assert.equal(actions.length, 0, "the thrower disconnected after committing");
  p.room.members = members;
  p.room.you = "a";
  p.watchTogo();
  p.room.log = null;
  p.watchTogo();
  assert.equal(actions.length, 1);
  assert.equal(actions[0].test, "opening-lost");
  p.observe = true;
  assert.equal(p.missingSeal(), null);
  p.observe = false;
  p.game.blindKept.set("1:A", { reveal: { type: "togoReveal", side: "A" } });
  assert.equal(p.missingSeal(), null);
  p.game.blindKept.clear();
  n.thrown.A = true;
  assert.equal(p.missingSeal(), null);
  actions[0].actions[0][1](); // no resignation on a stale card
  n.thrown.A = false;
  p.game.engine.version = "3.3.4";
  assert.equal(p.missingSeal(), null);
});
