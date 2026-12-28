// One pitch, any game (PROTOCOL.md section 4f): the host's pick is a write of the lobby's
// document, and every page follows it (src/net/pitch.ts followGame, playNext).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";
import { Engine } from "../../src/engine/index.ts";
import { bundleLua, servedEngine } from "../../tools/lua-bundle.mjs";
import { gameIn, lobbyOf, useRoomEngine } from "../../src/net/lobby.ts";
import { rowOf } from "../../src/modes/other.ts";
import { ModePitch } from "../../src/modes/pitch.ts";
import { Pitch } from "../../src/net/pitch.ts";

before(async () => {
  useRoomEngine(
    await Engine.create({ sources: bundleLua(servedEngine().dir) }),
  );
});

function page(Of, { you = "ann", host = "ann", doc, ...more } = {}) {
  const { body: ui } = fakeDom();
  const p = Object.create(Of.prototype);
  const went = [];
  const room = {
    you,
    doc,
    members: [],
    isHost: () => you === host,
    close() {},
  };
  Object.assign(p, {
    ui,
    went,
    room,
    mode: "lobby",
    pitches: true,
    code: "k7m2qx4p",
    variant: null,
    gameId: null,
    others: { any: () => true, go: (...a) => went.push(a) },
    home: () => {},
    shut() {
      p.mode = "gone";
    },
    write: async (f) => {
      const next = f(room.doc);
      if (next) room.doc = next;
      return next ?? null;
    },
    ...more,
  });
  return p;
}
const speed = {
  mod: {
    id: "speed",
    pitchGames: [{ id: "kingrace" }, { id: "many" }],
  },
  variant: "speed",
};
const seated = () => {
  const d = lobbyOf(null);
  d.teams = { A: ["ann"], B: ["bo"] };
  return d;
};

test("the host's pick is written on the same pitch, and everybody keeps their seat", async () => {
  const p = page(Pitch, { doc: seated() });
  const { teams } = structuredClone(p.room.doc);
  assert.equal(await p.playNext({ variant: "speed", game: "many" }), true);
  assert.deepEqual(gameIn(p.room.doc), { variant: "speed", game: "many" });
  assert.deepEqual(p.room.doc.teams, teams);
  assert.equal(await p.playNext({ variant: "kubb", scene: "night" }), true);
  assert.deepEqual(gameIn(p.room.doc), { variant: null, game: null });
  assert.equal(p.room.doc.settings.scene, "night");
  // nobody else's to pick
  const bo = page(Pitch, { you: "bo", doc: seated() });
  assert.equal(await bo.playNext({ variant: "power" }), false);
  assert.equal(bo.picksGame(), false);
  assert.equal(bo.playOther(), null);
});

test("a page goes where the pitch does, and stays while it plays its own game", async () => {
  const p = page(Pitch, { doc: seated() });
  assert.equal(p.followGame(), false);
  await p.playNext({ variant: "speed", game: "many" });
  assert.equal(p.followGame(), true);
  assert.equal(p.followGame(), true, "once");
  assert.deepEqual(p.went, [
    ["k7m2qx4p", "speed", { game: "many", moved: true, out: false }],
  ]);

  // the mode's own page, on that game and on the mode's first by either name
  const { doc } = p.room;
  const many = page(ModePitch, { ...speed, gameId: "many", doc });
  assert.equal(many.followGame(), false);
  // the row for a mode's first game names no game (rowOf), as a page that came to play it
  assert.equal(await many.playNext(rowOf("speed")), true);
  assert.equal(gameIn(many.room.doc).game, "kingrace");
  for (const gameId of [null, "kingrace"]) {
    const race = page(ModePitch, { ...speed, gameId, doc: many.room.doc });
    race.ready = true;
    assert.equal(race.followGame(), false, String(gameId));
  }
  many.ready = true;
  assert.equal(many.followGame(), true);

  // somebody with no place once a game was played is given none there; a watcher and one on the welcome are not
  // told apart
  const go = (more) => {
    const q = page(ModePitch, { ...speed, you: "cy", ready: true, ...more });
    q.followGame({ ...seated(), n: 1 });
    return q.went[0][2];
  };
  assert.deepEqual(go(), { game: null, moved: true, out: true });
  assert.deepEqual(go({ observe: true }), {
    game: null,
    moved: true,
    out: false,
  });
  assert.deepEqual(go({ welcoming: true }), {
    game: null,
    moved: false,
    out: false,
  });
});

test("before its lobby is shown a page takes another game of its mode as its own", () => {
  const doc = { variant: "speed", game: "many", teams: { A: [], B: [] } };
  const p = page(ModePitch, { ...speed, doc });
  assert.equal(p.followGame(), false);
  assert.equal(p.gameId, "many");
  assert.deepEqual(p.went, []);
});

test("a page that carries no modes says nothing of them, and offers nothing else", () => {
  const p = page(Pitch, { doc: seated() });
  assert.equal(p.joinWith().variant, "any");
  assert.equal(typeof p.playOther(), "function");
  p.others.any = () => false;
  assert.deepEqual(p.joinWith(), {});
  assert.equal(p.playOther(), null);
  assert.equal(p.followGame({ variant: "speed" }), false);
});

test("who is left behind: whoever is here on an app that does not play every game", () => {
  const p = page(Pitch, { doc: seated(), nameOf: (id) => id.toUpperCase() });
  p.room.members = [
    { id: "ann", connected: true },
    { id: "bo", connected: true, any: true },
    { id: "cy", connected: true },
    { id: "di", connected: false },
  ];
  assert.deepEqual(p.leftBehind(), ["CY"]);
});

test("a page that came to play its own game has the host's pitch play it, once", async () => {
  const come = async (more, Of = ModePitch) => {
    const p = page(Of, {
      doc: seated(),
      gameId: "many",
      ...speed,
      wants: true,
      takeCode: (code) => p.went.push(code),
      ...more,
    });
    await p.pickOnComing();
    const { variant = null, game = null } = p.room.doc ?? {};
    return { p, plays: [variant, game], wants: p.wants };
  };
  const host = await come({});
  assert.deepEqual([host.plays, host.wants], [["speed", "many"], false]);
  assert.deepEqual(host.p.went, ["k7m2qx4p"], "a reload follows the pitch");

  const guest = await come({ you: "bo" });
  assert.deepEqual([guest.plays, guest.wants], [[null, null], false]);
  const running = await come({ doc: { ...seated(), started: true } });
  assert.deepEqual(running.plays, [null, null]);
  const other = await come({ wants: false });
  assert.deepEqual([other.plays, other.p.went], [[null, null], []]);
  // nobody has been on it: its document is written first, then the pick
  const fresh = await come({ doc: null });
  assert.deepEqual(fresh.plays, ["speed", "many"]);
});
