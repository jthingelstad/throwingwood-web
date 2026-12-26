// Kubb 99 with other people (docs/MODES.md "With a friend"): the eight places, its own row in
// Play something else, who watches which lane, the end for a watcher, and a player who is away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "../ui/fake-dom.mjs";
import "../net/room-engine.mjs";
import { ModePitch, freeSide, pitchHref } from "../../src/modes/pitch.ts";
import { HallLobby, hallPeople } from "../../src/modes/hall-lobby.ts";
import { gameRows, moveEveryone, rowOf } from "../../src/modes/other.ts";
import { onlineRows } from "../../src/modes/online-games.ts";
import { hallIn, optionsIn } from "../../src/modes/options.ts";
import { manyHead } from "../../src/modes/speed/many-end.ts";
import {
  callouts,
  colourOf,
  MINE,
  tagOf,
  tellApart,
} from "../../src/modes/speed/many-view.ts";
import { Watch, WATCH } from "../../src/modes/speed/many-watch.ts";
import { Race } from "../../src/modes/speed/race.ts";
import { sidesIn } from "../../src/net/sides.ts";
import { language } from "../../src/game/language.ts";
import fixtures from "../../src/modes/speed/fixtures.ts";

const calm = () =>
  structuredClone(
    fixtures.steps.find((s) => s.label === "Second game: calm").view,
  );
fakeDom();

// A, B and C are people's, the rest computers'
const shared = () => {
  const v = calm();
  for (const L of Object.keys(v.lanes)) v.lanes[L].cpu = L > "C";
  return v;
};
const doc = (A, B) => ({ variant: "speed", game: "many", teams: { A, B } });

test("eight people take places on the side with fewer; a ninth watches", () => {
  const d = doc([], []);
  const got = [];
  for (let i = 0; i < 9; i++) {
    const side = freeSide(d, `m${i}`, 4);
    got.push(side);
    if (side) d.teams[side].push(`m${i}`);
  }
  assert.equal(got.join(""), "ABABABAB");
  assert.equal(got[8], null);
  // the order they came is the order of the list
  const all = new Set([...d.teams.A, ...d.teams.B]);
  assert.deepEqual(
    hallPeople(d, all),
    [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `m${i}`),
  );
  all.delete("m2");
  assert.equal(hallPeople(d, all).includes("m2"), false);
  assert.deepEqual(sidesIn({ C: [], H: [], x: [] }), ["A", "B", "C", "H"]);
});

test("the lobby is one list of eight; the host starts it with whoever is here", () => {
  const cpu = (n) => [{ id: `cpu:${n}`, name: `Bot ${n}`, cpu: true }];
  const lobby = new HallLobby(
    { show() {} },
    { name: "Speed Kubb" },
    {
      hall: () => ({ seats: 4, lanes: 8 }),
      gameName: () => "Kubb 99",
      lineup: () => ({
        players: { A: [{ id: "ann" }], C: cpu(1), D: cpu(2), E: cpu(3) },
      }),
    },
  );
  const draw = (you, d, gone = []) => {
    lobby.update({
      you,
      host: "ann",
      status: "open",
      nameOf: (id) => id,
      members: ["ann", "bo", "cy"].map((id) => ({
        id,
        connected: !gone.includes(id),
      })),
      doc: d,
    });
    return lobby.places.children.map((li) => li.textContent);
  };
  const two = doc(["ann"], ["bo"]);
  const rows = draw("ann", two, ["bo"]);
  assert.equal(rows.length, 5);
  assert.match(rows[0], /ann/);
  assert.match(rows[1], /bo \(away\)/);
  assert.deepEqual(rows.slice(2), ["Bot 1", "Bot 2", "Bot 3"]);
  const start = byTest(lobby.el, "mode-start");
  assert.equal(start.hidden, false);
  draw("bo", two);
  assert.equal(start.hidden, true);
  assert.equal(lobby.title.textContent, "Waiting for ann to start");
  draw("cy", two);
  assert.equal(lobby.title.textContent, "You are watching");
});

test("the lobby names its computers in the player's language", () => {
  language.deviceChanged(["de"]);
  const lobby = new HallLobby(
    { show() {} },
    { name: "Speed Kubb" },
    {
      hall: () => ({ seats: 1, lanes: 3 }),
      gameName: () => "Kubb 99",
      lineup: () => ({
        players: {
          B: [
            { id: "cpu:1", name: "Beginner Bot", level: "beginner", cpu: true },
          ],
          C: [{ id: "cpu:2", name: "Club Bot 2", level: "club", cpu: true }],
        },
      }),
    },
  );
  lobby.update({
    you: "ann",
    host: "ann",
    status: "open",
    nameOf: (id) => id,
    members: [{ id: "ann", connected: true }],
    doc: doc(["ann"], []),
  });
  const rows = lobby.places.children.map((li) => li.textContent);
  language.deviceChanged(["en-US"]);
  assert.deepEqual(rows.slice(1), ["Anfängerbot", "Vereinsbot 2"]);
});

test("the engine says which games are played in lanes, and their options", () => {
  const pitch = { seats: 4, lanes: 8, options: [{ id: "level" }] };
  const modes = [
    { id: "speed", games: [{ id: "kingrace" }, { id: "many", pitch }] },
  ];
  const engine = { call: () => ({ modes }) };
  assert.equal(hallIn(engine, "speed", "many").seats, 4);
  assert.deepEqual(optionsIn(engine, "speed", "many"), pitch.options);
  assert.equal(hallIn(engine, "speed", "kingrace"), null);
  assert.equal(hallIn(engine, "speed", null), null);
});

test("Play something else has a row for each of a mode's games but this one", async () => {
  const mod = {
    id: "speed",
    name: "Speed Kubb",
    pitchGames: [
      { id: "kingrace", name: "King Race" },
      { id: "many", name: "Kubb 99" },
    ],
  };
  const names = (here) => gameRows(mod, here).map((r) => r.name);
  assert.deepEqual(names({}), ["King Race", "Kubb 99"]);
  assert.deepEqual(names({ variant: "speed", game: "many" }), ["King Race"]);
  assert.deepEqual(names({ variant: "speed", game: null }), ["Kubb 99"]);
  assert.deepEqual(rowOf("speed/many"), { variant: "speed", game: "many" });
  assert.deepEqual(rowOf("speed"), { variant: "speed", game: null });
  // the pitch is made for the game, and the address and the move name it
  const asked = [];
  const told = [];
  await moveEveryone({
    room: { move: async (...a) => told.push(a) },
    api: {
      makePitch: async (b) => (asked.push(b), { code: "k7m2qx4p" }),
    },
    variant: "speed",
    game: "many",
  });
  assert.deepEqual(asked, [{ mode: "invite", variant: "speed", game: "many" }]);
  assert.deepEqual(told, [["k7m2qx4p", "speed", "many"]]);
  assert.match(
    pitchHref("k7m2qx4p", "speed", { here: { search: "" }, game: "many" }),
    /variant=speed.*game=many/,
  );
});

test("a watcher sees a person's lane, and goes where something happens", () => {
  const w = new Watch();
  const v = shared();
  assert.deepEqual(Watch.from(v), ["A", "B", "C"]);
  assert.equal(w.at(v, 0, 0), "A");
  // C is cracked: turned to, but no sooner than the least a lane is shown
  const hit = structuredClone(v);
  hit.lanes.C.cracks = (hit.lanes.C.cracks ?? 0) + 1;
  assert.equal(w.at(hit, 0, 2000), "A");
  assert.equal(w.at(hit, 0, WATCH.least), "C");
  // a computer's crack turns nobody while people are in
  const bot = structuredClone(hit);
  bot.lanes.F.cracks = 2;
  assert.equal(w.at(bot, 0, WATCH.least + 5000), "C");
  // nothing anywhere: round to the next in time
  assert.notEqual(w.at(bot, 0, WATCH.least + WATCH.most + 1), "C");
  // with every person out, the computers'
  for (const L of "ABC") bot.lanes[L].out = "cracked";
  assert.ok(Watch.from(bot).every((L) => L > "C"));
});

test("nobody watches the empty pitch of somebody who is away while another is in", () => {
  const v = shared();
  const gone = (...lanes) => [v, (L) => lanes.includes(L)];
  assert.deepEqual(Watch.from(...gone("A")), ["B", "C"]);
  // every person away: the computers still in (D is out)
  assert.deepEqual(Watch.from(...gone("A", "B", "C")), [..."EFGH"]);
  assert.deepEqual(Watch.from(...gone(..."ABCDEFGH")), [..."ABCEFGH"]);
  // the one shown goes away: turned from at once, however new it is
  const w = new Watch();
  assert.equal(w.at(v, 0, 0), "A");
  assert.notEqual(
    w.at(v, 0, 100, (L) => L === "A"),
    "A",
  );
});

test("two people with one name are told apart in the race as in the lobby", () => {
  const v = shared();
  for (const L of "AC") v.lanes[L].name = "Lucky Larch";
  v.lanes.B.name = "Kind Willow";
  tellApart(tellApart(v));
  assert.deepEqual(
    [..."ABC"].map((L) => [v.lanes[L].name, tagOf(v.lanes[L], L)]),
    [
      ["Lucky Larch", "LL"],
      ["Kind Willow", "KW"],
      ["Lucky Larch II", "L2"],
    ],
  );
  // the lobby's order is the lanes', whoever came first
  const p = Object.create(ModePitch.prototype);
  Object.defineProperty(p, "hall", { value: { seats: 4, lanes: 8 } });
  Object.assign(p, {
    mode: "lobby",
    room: {
      doc: doc(["x", "z"], ["y"]),
      members: ["z", "y", "x"].map((id) => ({ id })),
    },
  });
  assert.deepEqual(p.apartFirst(), ["x", "y", "z"]);
});

test("a watcher has no lane; a player who is out watches the others", () => {
  const race = new Race();
  race.shared = true;
  const v = shared();
  delete v.lane;
  race.take(v, null, null);
  assert.equal(race.own, null);
  assert.ok(race.watch);
  assert.equal(race.side, "A");
  assert.notEqual(race.colour("A"), MINE);
  // a player, in: their own lane, in gold, whichever it is
  const mine = new Race();
  mine.shared = true;
  const c = { ...shared(), lane: "C" };
  mine.take(c, "C", null);
  assert.deepEqual([mine.own, mine.side, mine.watch], ["C", "C", null]);
  assert.equal(mine.colour("C"), MINE);
  // out: their own a moment, then a person's who is in
  const out = structuredClone(c);
  out.lanes.C.out = "cracked";
  mine.take(out, "C", null);
  assert.equal(mine.side, "C");
  mine.look(performance.now() + WATCH.gone + WATCH.least);
  mine.look(performance.now() + 2 * (WATCH.gone + WATCH.least));
  assert.ok(["A", "B"].includes(mine.side));
  assert.equal(mine.own, "C");
  // at Home nobody is turned away from their own pitch
  const home = new Race();
  home.take(out, "C", null);
  assert.deepEqual([home.side, home.watch], ["C", null]);
});

test("eight lanes have eight colours for a watcher", () => {
  const v = shared();
  const all = Object.keys(v.lanes).map((L) => colourOf(v, L, null));
  assert.equal(new Set(all).size, 8);
});

test("a watcher is told who cracked whom, a player only of their own", () => {
  const a = shared();
  const b = structuredClone(a);
  b.lanes.B.cracks = (b.lanes.B.cracks ?? 0) + 1;
  b.lanes.B.by = "A";
  const said = (me) => callouts(a, b, me).map((c) => c.text);
  assert.equal(said(null).length, 1);
  assert.match(said(null)[0], / cracked /);
  assert.deepEqual(said("C"), []);
  assert.match(said("A")[0], /^You cracked /);
});

test("the end for somebody who only watched names the winner", () => {
  const v = { ...shared(), winner: "C", how: "last" };
  const head = manyHead(v, null, (L) => `Lane ${L}`);
  assert.deepEqual(
    [head.won, head.title, head.why],
    [false, "Lane C wins", "The last one in"],
  );
  assert.equal(manyHead(v, "C", () => "x").won, true);
});

test("Games names the people of a Kubb 99, or its computers", () => {
  const row = (vs) =>
    onlineRows({
      games: [{ pitch: { code: "k7m2qx4p" }, n: 1, at: 1, over: true, vs }],
      href: (c) => c,
      bot: (l) => `${l} Bot`,
    })[0].name;
  const bot = { name: null, bot: "club" };
  const kai = { name: "Kai", bot: null };
  assert.equal(row([bot, kai, bot]), "You vs Kai");
  assert.equal(
    row([kai, bot, { name: "Mia", bot: null }, { name: "Bo", bot: null }]),
    "You vs Kai and 2 more",
  );
  assert.equal(row([bot, bot, bot]), "You vs club Bot and 2 more");
  assert.equal(row([kai]), "You vs Kai");
});

test("the host's page puts out who has been away, by their lane's own clock", () => {
  const sent = [];
  const applied = [];
  const lanes = {
    A: { clock: 9000 },
    B: { clock: -1 },
    C: { clock: 4200 },
    D: { clock: 100, cpu: true },
  };
  const members = [
    { id: "a", connected: true, since: 0 },
    { id: "b", connected: false, since: 100_000 },
    { id: "c", connected: false, since: 120_000 },
  ];
  let now = 0;
  let host = true;
  const p = Object.create(ModePitch.prototype);
  Object.defineProperties(p, {
    hall: { value: { seats: 4, lanes: 8 } },
    you: { value: "a" },
  });
  Object.assign(p, {
    lanes: { here: {} },
    mode: "match",
    queue: [],
    match: {
      players: {
        A: [{ id: "a" }],
        B: [{ id: "b" }],
        C: [{ id: "c" }],
        D: [{ id: "cpu:1", cpu: true }],
      },
    },
    room: {
      status: "open",
      members,
      isHost: () => host,
      serverNow: () => now,
    },
    game: {
      racing: true,
      engine: { job: null, need: () => ({ variant: { lanes } }) },
      applyRemote: (a) => (applied.push(a), { ok: true }),
    },
    onAction: (a) => {
      sent.push(a);
      lanes[a.lane].out = "left";
    },
  });
  assert.equal(p.laneAway("B"), true);
  assert.equal(p.laneAway("A"), false);
  assert.equal(p.laneAway("D"), false);
  now = 129_000;
  p.putOutAway();
  assert.deepEqual(sent, []);
  now = 131_100;
  host = false;
  p.putOutAway();
  assert.deepEqual(sent, []);
  host = true;
  p.putOutAway();
  // one who never threw: from the start, so everybody who went out since came after
  assert.deepEqual(sent, [{ type: "variant", act: "leave", lane: "B", t: 0 }]);
  p.putOutAway();
  assert.equal(sent.length, 1);
  // back in time, and away again: counted anew
  members[2].connected = true;
  now = 140_000;
  p.putOutAway();
  Object.assign(members[2], { connected: false, since: 145_000 });
  now = 170_000;
  p.putOutAway();
  assert.equal(sent.length, 1);
  now = 176_100;
  p.putOutAway();
  assert.deepEqual(sent.at(-1), {
    type: "variant",
    act: "leave",
    lane: "C",
    t: 4200,
  });
  assert.deepEqual(applied, sent);
});
