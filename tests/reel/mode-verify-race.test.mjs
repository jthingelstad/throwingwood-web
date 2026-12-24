// A race played at Home, checked as the device that ran every lane logs it
// (backend/reels/verify.mjs). Its own file so the runner plays it beside the others.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { verifyMatch } from "../../backend/reels/verify.mjs";
import { sectionsOf } from "../../backend/reels/cuts.mjs";
import { checkSection } from "../../backend/reels/sections.mjs";
import { homeSeats, homeStart } from "../../backend/api/mode-games.mjs";
import {
  own,
  engines,
  carried,
  copy,
  played,
  home,
  positionsOf,
  withHashes,
  raced,
  bots,
} from "./mode-verify-setup.mjs";

test("a race from Home is checked, and says its times are its own", async () => {
  const { e, start, log } = await raced({ level: "pro", seed: 9, think: 300 });
  const out = await home(e, start, log);
  assert.equal(out.ok, true, out.step);
  const { A, B } = out.mode.seats;
  assert.deepEqual([A.ownClock, B.ownClock], [true, true]);
  assert.equal(A.vsBot, "pro");
  assert.deepEqual([A.result, B.result], ["lost", "won"]);
  // a page that was stalled makes several actions in one frame, each with the last's hash
  const { hashed } = await withHashes(start, log);
  hashed[1].h = hashed[2].h = hashed[3].h;
  assert.equal((await home(e, start, hashed)).ok, true);
  hashed.at(-1).h = hashed[0].h;
  assert.equal((await home(e, start, hashed)).ok, false);
  const late = copy(log);
  late[late.findIndex((x) => bots(x) && x.a.launch)].a.t += 50;
  for (const [name, forged] of Object.entries({
    late,
    without: log.filter((x) => !bots(x)),
    short: log.slice(0, -1),
  }))
    assert.equal((await home(e, start, forged)).ok, false, name);
});

test("a match from one device is checked as one that device played", async () => {
  const { e, start, log } = await raced({ level: "pro", seed: 9, think: 300 });
  // an engine whose `door` refuses a log it is not told that of
  const told = (file, door) => (mm) => {
    const { engine, sources } = carried(mm);
    const name = Object.keys(sources).find((k) => k.includes(file));
    const text = sources[name];
    assert.ok(text.includes(door));
    const asks = `${door}\n\tassert(d.oneDevice == true or #d.log == 0)`;
    return {
      engine,
      sources: { ...sources, [name]: text.replace(door, asks) },
    };
  };
  const replay = JSON.stringify({ engine: e.version, start, log });
  const out = await verifyMatch({
    replay,
    home: true,
    carried: told("session/badgefacts", "function badgefacts.ofMode(d)"),
    engines,
  });
  assert.equal(out.ok, true, out.step);
  const positions = await positionsOf(start, log);
  const [section] = sectionsOf({ replay, positions, home: true, most: 3 });
  const first = await checkSection({
    section: copy(section),
    carried: told("session/replay", "function replay.new(d, forwardOnly)"),
    engines,
  });
  assert.equal(first.ok, true, first.step);
});

test("a race from Home is held to the seats it was played with", async () => {
  const person = { name: "Brave Birch" };
  const friend = { name: "Calm Cedar" };
  const bot = { name: "Beginner Bot", level: "beginner", cpu: true };
  // every start says side B is the computer's; the mode's own list may say another thing
  for (const [name, players, held] of [
    ["as it says", [person, bot], true],
    ["turned round", [bot, person], false],
    ["two people", [person, friend], false],
    [
      "the computer alone",
      [{ name: "Pro Bot", level: "pro", cpu: true }, bot],
      false,
    ],
    ["a third lane", [person, bot, friend], false],
  ]) {
    const e = await Engine.create({ sources: bundleLua(own.dir) });
    useRoomEngine(e);
    const side = (p) => ({ name: p.name, players: [{ name: p.name }] });
    e.call("new", {
      mode: "match",
      variant: "speed",
      game: "kingrace",
      cpu: "B",
      computer: "beginner",
      seed: 7,
      // names the engine's own check takes for these players
      teams: {
        A: side(players.includes(person) ? person : players[0]),
        B: side(players.includes(bot) ? bot : friend),
      },
      variantOptions: { game: "kingrace", players },
    });
    const start = e.snapshot();
    const log = [];
    // the people leave at ten seconds, and the computer plays on
    for (let f = 0; f < 60 * 300 && e.need().kind !== "over"; f++) {
      const now = Math.floor((f * 1000) / 60) - 3000;
      const out = e.call("frame", { dt: 1 / 60, now });
      for (const a of out.actions ?? []) log.push({ a });
      if (now < 10_000 || log.some((x) => x.a.act === "leave")) continue;
      players.forEach((p, i) => {
        if (p.cpu) return;
        const a = { type: "variant", act: "leave", lane: "ABC"[i], t: now };
        if (e.call("apply", a).ok !== false) log.push({ a });
      });
    }
    assert.equal(e.need().kind, "over", name);
    const from = homeStart(start);
    const out = await home(e, start, log);
    if (players.length > 2) {
      // two people among the lanes; and an engine before 4.0.8 does not say which are the
      // computer's: no verdict
      assert.equal(from, null, name);
      if (out.ok)
        assert.deepEqual(
          Object.values(out.mode.seats).map((x) => x.cpu === true),
          players.map((p) => p.cpu === true),
          name,
        );
      else assert.deepEqual([out.why, out.step], ["engine", "seats"], name);
      e.lua.global.close();
      continue;
    }
    assert.deepEqual([from.side, from.bot], ["A", "B"], name);
    assert.equal(out.ok, true, `${name}: ${out.step}`);
    assert.equal(homeSeats(from, out.mode.seats), held, name);
    e.lua.global.close();
  }
});

test("a race of many lanes is one person's among the computer's", () => {
  const person = { name: "Brave Birch" };
  const bot = (level) => ({ name: "A Bot", level, cpu: true });
  const from = (players) =>
    homeStart(
      JSON.stringify({
        // (the two sides say another thing: the lanes are the seats)
        opts: { variant: "speed", cpu: "B", variantOptions: { players } },
      }),
    );
  const seat = { result: "won", vsBot: "pro" };
  const lane = { result: "lost", vsBot: "pro", cpu: true };
  const one = from([person, bot("pro"), bot("club"), bot("odd")]);
  assert.deepEqual(
    [one.side, one.bot, one.bots],
    ["A", "B", { B: "pro", C: "club", D: "club" }],
  );
  const seats = { A: seat, B: lane, C: lane, D: lane };
  assert.equal(homeSeats(one, seats), true);
  for (const [name, x] of Object.entries({
    "a lane fewer": { A: seat, B: lane, C: lane },
    "a lane more": { ...seats, E: lane },
    "another person": { ...seats, C: seat },
    "the computer's own": { ...seats, A: lane },
    "nobody met": { ...seats, A: { result: "won" } },
    "no seats": null,
  }))
    assert.equal(homeSeats(one, x), false, name);
  const third = from([bot("pro"), bot("pro"), person]);
  assert.deepEqual([third.side, third.bot], ["C", "A"]);
  assert.equal(homeSeats(third, { A: lane, B: lane, C: seat }), true);
  assert.equal(from([person, person, bot("pro")]), null);
  assert.equal(from([bot("pro"), bot("pro"), bot("pro")]), null);
  assert.equal(from([person, ...Array(20).fill(bot("pro"))]), null);
});
