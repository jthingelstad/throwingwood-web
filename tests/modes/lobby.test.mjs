// The pitch's lobby as a game mode has it (src/ui/lobby.ts `play`, ModePitch.playFacts): the
// mode's own rows, up to six a side, and one list for a game with a lane for each player. On
// the engine shared games are played with (vendor/engine-served).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";
import { Engine } from "../../src/engine/index.ts";
import { joinTeam, setGame, useRoomEngine } from "../../src/net/lobby.ts";
import { bundleLua, servedEngine } from "../../tools/lua-bundle.mjs";

const engine = await Engine.create({ sources: bundleLua(servedEngine().dir) });
useRoomEngine(engine);
fakeDom();
const { ModePitch, freeSide } = await import("../../src/modes/pitch.ts");
const { Lobby } = await import("../../src/ui/lobby.ts");
const { hintOf } = await import("../../src/ui/lobby.tsx");
const { lineup } = await import("../../src/net/lobby.ts");
const { language } = await import("../../src/game/language.ts");
const { checkedLineup, withCardNames } =
  await import("../../src/net/pitch-names.ts");
const { LANE, sidesIn } = await import("../../src/net/sides.ts");
const server = await import("../../backend/pitch-server/variants.ts");

const SPEED = [
  { id: "kingrace", name: "King Race" },
  { id: "many", name: "Kubb 99" },
];
const seated = (n, game) => {
  let doc = null;
  for (let i = 0; i < n; i++)
    doc = joinTeam(doc, `m${i}`, i % 2 ? "B" : "A") ?? doc;
  return setGame(doc, game) ?? doc;
};
// what the lobby holds for `you`, with the first `n` of `members` people on their places
function lobbyOn(doc, { you = "m0", people = 2, watching = [] } = {}) {
  const members = [
    ...Array.from({ length: people }, (_, i) => `m${i}`),
    ...watching,
  ].map((id) => ({ id, connected: true, me: { name: id } }));
  const pitch = Object.create(ModePitch.prototype);
  Object.assign(pitch, {
    game: { engine },
    variant: doc.variant,
    gameId: doc.game ?? null,
    mod: {
      name: { power: "Power Kubb", baseball: "Baseball Kubb" }[doc.variant],
      ...(doc.variant === "speed" ? { name: "Speed Kubb" } : {}),
      home: { place: "The Yard" },
      pitchGames: doc.variant === "speed" ? SPEED : null,
      beta: true,
    },
    room: { doc, members },
    lobbyLineup: () => lineup(doc, members),
  });
  const lobby = new Lobby(
    { show: () => () => {} },
    { names: { clean: (x) => x }, showScene() {} },
    {},
    { code: "x" },
  );
  lobby.update({
    play: pitch.playFacts(),
    you,
    host: "m0",
    members,
    doc,
    status: "open",
    nameOf: (id) => id,
    seatIsBot: () => true,
    seatName: () => "Club Bot",
    cardOf: () => null,
  });
  return lobby;
}

test("Power and Baseball seat six a side, with their own rows and no Kubb ones", () => {
  const doc = seated(12, { variant: "baseball" });
  assert.equal(doc.teams.A.length, 6);
  assert.equal(freeSide(doc, "late", 6), null);
  const { base } = lobbyOn(doc, { people: 12 });
  assert.equal(base.seatMax, 6);
  assert.deepEqual([base.counts.A, base.counts.B], [6, 6]);
  assert.equal(base.list, null);
  assert.deepEqual(
    base.optRows.map((r) => r.k),
    ["innings"],
  );
  assert.equal(base.options.innings, 6);
  assert.deepEqual(base.newerRows, []);
  assert.equal(base.gameLine, "Baseball Kubb · 6 v 6 · 6 innings");
});

test("a side with nobody on it is the computer's, and PLAY says so", () => {
  const { base } = lobbyOn(seated(1, { variant: "power" }), { people: 1 });
  assert.deepEqual(base.emptySides, ["B"]);
  assert.equal(base.openSeats, 0);
  assert.match(hintOf({ ...base, ready: 0 }), /: (Bot|Computer) plays$/);
});

for (const [game, fill, alone] of [
  ["many", 8, 7],
  ["kingrace", 2, 1],
])
  test(`${game} is one list: the people as they take their lanes, then the computers`, () => {
    const one = lobbyOn(seated(1, { variant: "speed", game }), { people: 1 });
    const kinds = (l) => l.base.list.map((s) => s.kind);
    assert.deepEqual(kinds(one), ["you", "open", ...Array(alone).fill("fill")]);
    assert.equal(one.base.openSeats, 0, "PLAY waits for nobody");
    assert.deepEqual(one.base.emptySides, []);
    const five = lobbyOn(seated(5, { variant: "speed", game }), { people: 5 });
    assert.deepEqual(
      five.base.list.filter((s) => s.id).map((s) => s.id),
      ["m0", "m1", "m2", "m3", "m4"],
    );
    assert.equal(
      kinds(five).filter((k) => k === "fill").length,
      Math.max(0, fill - 5),
    );
    // twelve race; the next one finds no place and watches
    const full = lobbyOn(seated(12, { variant: "speed", game }), {
      people: 12,
      you: "late",
      watching: ["late"],
    });
    assert.equal(full.base.list.length, 12);
    assert.ok(!kinds(full).includes("open"));
  });

for (const game of ["many", "kingrace"])
  test(`everyone of twelve in ${game} is in the match PLAY makes`, () => {
    const members = Array.from({ length: 12 }, (_, i) => ({
      id: `m${i}`,
      me: { name: `Player ${i + 1}` },
    }));
    const lu = lineup(
      seated(12, { variant: "speed", game }),
      members,
      engine.version,
    );
    const everyone = members.map((m) => m.id);
    const racers = (l) => sidesIn(l.players).map((s) => l.players[s][0].id);
    assert.deepEqual(racers(lu), everyone);
    const cards = new Map(members.map((m) => [m.id, "Tall Pine"]));
    const named = withCardNames(lu, cards);
    assert.deepEqual(racers(named), everyone);
    const checked = checkedLineup(named, {
      passing: new Set(),
      passes: () => true,
      fallback: (k) => `Player ${k}`,
    });
    assert.deepEqual(racers(checked), everyone);
    assert.equal(Object.keys(checked.players).length, 12);
  });

test("the computers in the list are named in the player's language", () => {
  language.deviceChanged(["de"]);
  const { base } = lobbyOn(seated(1, { variant: "speed", game: "many" }), {
    people: 1,
  });
  language.deviceChanged(["en-US"]);
  const names = base.list.filter((s) => s.kind === "fill").map((s) => s.name);
  assert.deepEqual(names.slice(0, 2), ["Anfängerbot", "Anfängerbot 2"]);
});

test("a paused mode says so over PLAY, whatever is drawn after", () => {
  const lobby = lobbyOn(seated(2, { variant: "power" }));
  lobby.shut("This mode is currently unavailable.");
  lobby.say("Something else");
  assert.equal(
    lobby.view.value.engineNote,
    "This mode is currently unavailable.",
  );
  lobby.shut(null);
  assert.equal(lobby.view.value.engineNote || null, null);
});

test("the page and the pitch server read the same lanes", () => {
  assert.equal(String(LANE), String(server.LANE));
});
