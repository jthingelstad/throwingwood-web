// A game mode's finished match played again on the modes' engine for its seats' facts
// (backend/reels/verify.mjs, backend/api/API.md "Modes"), and Kubb's checks untouched by it.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import {
  bundleLua,
  carriedEngines,
  modesEngine,
  stagedEngine,
} from "../../tools/lua-bundle.mjs";
import { devCarried } from "../../tools/reels-dev.mjs";
import { engineEntries, reelEngines } from "../../tools/reels-bundle.mjs";
import { revStep, verifyMatch } from "../../backend/reels/verify.mjs";
import { joinSections, sectionsOf } from "../../backend/reels/cuts.mjs";
import { checkSection } from "../../backend/reels/sections.mjs";
import { MODE_CHIPS, payRecord } from "../../backend/api/mode-chips.mjs";
import { VARIANTS, snapFacts } from "../../backend/pitch-server/variants.mjs";
import { homeSeats, homeStart } from "../../backend/api/mode-games.mjs";

const own = modesEngine();
const engines = carriedEngines().map((e) => e.mm);
const carried = devCarried();
const verify = (r) =>
  verifyMatch({ replay: JSON.stringify(r), carried, engines });
const copy = (x) => JSON.parse(JSON.stringify(x));

// A computer match of a mode as the pitch keeps one, which one side gives up after its
// first throws: a whole nine innings takes a quarter of a minute to play again.
async function played(variant, more = {}) {
  const e = await Engine.create({ sources: bundleLua(own.dir) });
  useRoomEngine(e);
  e.call("new", { mode: "match", cpu: "both", variant, seed: 7, ...more });
  const start = e.snapshot();
  const h0 = e.call("hash").hash;
  const log = [];
  for (let f = 0; f < 4000 && log.length < 6; f++) {
    const { action } = e.frame({ dt: 0.1 });
    if (action) log.push({ a: action, h: e.call("hash").hash });
  }
  assert.equal(log.length, 6);
  e.call("finish");
  const a = { type: "resign" };
  e.call("apply", a);
  log.push({ a, h: e.call("hash").hash });
  const r = {
    engine: e.version,
    setup: JSON.parse(start).opts,
    h0,
    log,
    snap: e.snapshot(),
  };
  const modes = e.call("modes").modes;
  e.lua.global.close();
  return { r, modes };
}

test("a mode's match gives each side's facts, and a forged one none", async () => {
  const { r, modes } = await played("baseball");
  const t0 = Date.now();
  const out = await verify(r);
  const ms = Date.now() - t0;
  assert.equal(out.ok, true, out.step);
  assert.equal(out.mode.engine, own.version);
  assert.equal(out.mode.variant, "baseball");
  assert.equal(out.mode.rev, modes.find((m) => m.id === "baseball").rev);
  const { winner } = snapFacts(r.snap);
  for (const side of ["A", "B"]) {
    const facts = out.mode.seats[side];
    assert.equal(facts.result, side === winner ? "won" : "lost");
    const rec = payRecord(facts, r.log.length, MODE_CHIPS.baseball);
    assert.equal(rec.opponent, facts.vsBot);
    assert.deepEqual(
      [rec.resigned, rec.earlyResign],
      [side !== winner, side === winner],
    );
  }
  // inside what the reel function is given for one check
  assert.ok(ms < 20_000, `${ms} ms`);
  const forged = copy(r);
  const snap = JSON.parse(r.snap);
  snap.save.game.winner = winner === "A" ? "B" : "A";
  forged.snap = JSON.stringify(snap);
  assert.equal((await verify(forged)).why, "does-not-replay");
  const cut = { ...copy(r), log: r.log.slice(0, -1) };
  assert.equal((await verify(cut)).why, "does-not-replay");
  // a revision or an engine that is not here gives no verdict
  const old = JSON.parse(r.snap);
  old.opts.variantRev = 999;
  const other = await verify({ ...r, snap: JSON.stringify(old) });
  assert.deepEqual([other.ok, other.why], [false, "engine"]);
  assert.equal((await verify({ ...r, engine: "9.0.0" })).why, "engine");
  // and Kubb's match does not play on the modes' engine
  const { variant: _, variantRev: __, ...setup } = r.setup;
  assert.equal((await verify({ ...r, setup })).why, "engine");
});

test("every length of a Baseball game is checked, and only as the length it was", async () => {
  for (const innings of [6, 7, 8, 9]) {
    const { r } = await played("baseball", { variantOptions: { innings } });
    const out = await verify(r);
    assert.equal(out.ok, true, `${innings}: ${out.step}`);
    for (const side of ["A", "B"])
      assert.equal(out.mode.seats[side].length, innings);
    const other = copy(r);
    other.setup.variantOptions = { innings: innings === 9 ? 8 : 9 };
    assert.equal((await verify(other)).ok, false);
  }
});

test("the package carries the preview and staged engine outside shipping Kubb's list", () => {
  const names = engineEntries().map((e) => e.name);
  const extra = [own.mm, stagedEngine().mm];
  assert.deepEqual(
    names,
    [...engines, ...extra].map((mm) => `engines/${mm}.json`),
  );
  assert.deepEqual(reelEngines().split(","), engines);
});

test("every mode has its own chip rules", () => {
  const { about: _, ...rules } = MODE_CHIPS;
  assert.deepEqual(Object.keys(rules).sort(), [...VARIANTS].sort());
  const whole = (x) => Number.isInteger(x) && x > 0;
  for (const own of Object.values(rules)) {
    assert.ok(own.perDay === null || whole(own.perDay));
    for (const x of [
      own.played,
      own.streak.step,
      own.streak.cap,
      own.resign.minActions,
      ...["beginner", "club", "pro", "person"].map((k) => own.win[k]),
    ])
      assert.ok(whole(x), JSON.stringify(own));
  }
});

// A match from Home: its start and its actions alone. The person's throws are made on the
// throwing hand, as a page makes them (a throw has to carry its swing).
async function fromHome(variant, upTo) {
  const e = await Engine.create({ sources: bundleLua(own.dir) });
  useRoomEngine(e);
  const team = (name, level) => ({ name, players: [{ name, level }] });
  e.call("new", {
    mode: "match",
    cpu: "B",
    computer: "beginner",
    variant,
    // Leave a turn for the person to resign after the computer buys a move.
    seed: variant === "power" ? 1 : 7,
    first: "B",
    teams: { A: team("Brave Birch"), B: team("Beginner Bot", "beginner") },
  });
  const start = e.snapshot();
  const log = [];
  const apply = (a) => {
    e.call("apply", a);
    log.push({ a });
  };
  let i = 0;
  for (let f = 0; f < 60_000 && !upTo(e, log); f++) {
    const need = e.need();
    assert.notEqual(need.kind, "over", "game ended before the requested turn");
    const mine = need.side === "A" && !need.cpu;
    if (mine && need.kind === "variant") {
      // Baseball: the person won the throw to go, and has the computer up first
      apply({ type: "variant", act: "choose", bat: "last" });
      continue;
    }
    i = mine ? (i + 1) % 110 : 0;
    // back over half a second, then through
    const arm =
      i === 0 || i > 40 ? null : i <= 30 ? -4 * i : -120 + 21 * (i - 30);
    const { action } = e.frame({
      dt: 1 / 60,
      speed: mine ? 1 : 8,
      ...(arm === null ? {} : { arm }),
    });
    if (action) {
      log.push({ a: action });
      i = 0;
    }
  }
  const resign = () => {
    e.call("finish");
    apply({ type: "resign" });
  };
  return { e, start, log, resign };
}
// the computer's throws so far
const threw = (log) => log.filter((x) => x.a.scripted === true).length;
// (checked whole, and again in sections with the positions its sender would have had: the
// same answer, and never a yes to what the whole check refuses)
const home = async (e, start, log) => {
  const replay = JSON.stringify({ engine: e.version, start, log });
  const out = await verifyMatch({ replay, home: true, carried, engines });
  const positions = await positionsOf(start, log);
  const list = sectionsOf({ replay, positions, home: true, most: 4 });
  if (!list) return out;
  const outs = [];
  for (const section of list)
    outs.push(await checkSection({ section: copy(section), carried, engines }));
  const joined = joinSections(outs);
  if (out.ok) assert.deepEqual(copy(joined), copy(out));
  else
    assert.equal(joined.ok, false, `sections took what fails at ${out.step}`);
  return out;
};
async function positionsOf(start, log) {
  const x = await Engine.create({ sources: bundleLua(own.dir) });
  useRoomEngine(x);
  const list = [];
  try {
    x.restore(start);
    for (const [i, { a }] of log.slice(0, -1).entries()) {
      x.call("apply", a);
      list.push([i + 1, x.snapshot()]);
    }
  } catch {
    // the engine takes no more of it
  }
  x.lua.global.close();
  return list;
}

test("a match from Home is checked from its start and actions", async () => {
  for (const variant of ["baseball", "power"]) {
    // to the person's first turn after one of the computer's, which they give up on
    const { e, start, log, resign } = await fromHome(
      variant,
      (x, l) => threw(l) > 0 && x.need().side === "A" && !x.need().cpu,
    );
    const open = await home(e, start, log);
    assert.equal(open.ok, false, "a match that is not over");
    assert.equal(open.why, "does-not-replay");
    resign();
    const out = await home(e, start, log);
    assert.equal(out.ok, true, `${variant} ${out.step}`);
    assert.equal(out.mode.variant, variant);
    assert.deepEqual(
      [out.mode.seats.A.result, out.mode.seats.A.resigned],
      ["lost", true],
    );
    assert.equal(out.mode.seats.A.vsBot, "beginner");
    // a computer's throw that is not the one it makes
    const forged = copy(log);
    const i = forged.findIndex((x) => x.a.scripted === true);
    forged[i].a.launch.speed *= 0.9;
    assert.equal((await home(e, start, forged)).ok, false);
    e.lua.global.close();
  }
});

// The log with the hash after each action, and whose each was: true for the computer's.
async function withHashes(start, log) {
  const x = await Engine.create({ sources: bundleLua(own.dir) });
  useRoomEngine(x);
  x.restore(start);
  const cpu = [];
  const hashed = log.map(({ a }) => {
    cpu.push(x.need().cpu === true);
    x.call("apply", a);
    return { a, h: x.call("hash").hash };
  });
  x.lua.global.close();
  return { hashed, cpu };
}

test("the computer's actions made in one frame may share a hash", async () => {
  for (const variant of ["baseball", "power"]) {
    // Power Kubb's computer buys a move and throws with it
    const { e, start, log, resign } = await fromHome(
      variant,
      (x, l) =>
        threw(l) > 1 &&
        x.need().side === "A" &&
        !x.need().cpu &&
        (variant !== "power" || l.some(({ a }) => a.act === "buy")),
    );
    resign();
    const { hashed, cpu } = await withHashes(start, log);
    assert.equal((await home(e, start, hashed)).ok, true, variant);
    const shared = copy(hashed);
    for (let i = shared.length - 2; i >= 0; i--)
      if (cpu[i] && cpu[i + 1]) shared[i].h = shared[i + 1].h;
    assert.notDeepEqual(shared, hashed);
    if (variant === "power") {
      const buy = log.findIndex(({ a }) => a.act === "buy");
      assert.equal(shared[buy].h, shared[buy + 1].h);
    }
    const out = await home(e, start, shared);
    assert.equal(out.ok, true, `${variant} ${out.step}`);
    // the last has to be the device's own, and every throw the one that was made
    const end = copy(hashed);
    end.at(-1).h = end[0].h;
    assert.equal((await home(e, start, end)).ok, false);
    const forged = copy(shared);
    forged.find((x) => x.a.scripted === true).a.launch.speed *= 0.9;
    assert.equal((await home(e, start, forged)).ok, false);
    e.lua.global.close();
  }
});

test("the computer never gives up a match from Home", async () => {
  const { e, start, log, resign } = await fromHome(
    "baseball",
    (x, l) => threw(l) === 2,
  );
  assert.deepEqual([e.need().side, e.need().cpu], ["B", true]);
  resign();
  assert.equal(snapFacts(e.snapshot()).winner, "A");
  const out = await home(e, start, log);
  assert.deepEqual([out.ok, out.step], [false, "computer"]);
  // nor with its side named, as a page names the side that resigns
  const named = log.slice(0, -1).concat({ a: { type: "resign", side: "B" } });
  assert.equal((await home(e, start, named)).step, "computer");
  e.lua.global.close();
});

test("only a mode's match is checked as one from Home", async () => {
  const { r } = await played("baseball");
  const start = JSON.stringify({ opts: { ...r.setup, variant: undefined } });
  const out = await verifyMatch({
    replay: JSON.stringify({ engine: r.engine, start, log: r.log }),
    home: true,
    carried,
    engines,
  });
  assert.equal(out.ok, false);
});

// A race against the computer, the person's lane on the throwing hand: as the device that
// plays both lanes logs it.
async function raced({ level, seed, think }) {
  const e = await Engine.create({ sources: bundleLua(own.dir) });
  useRoomEngine(e);
  const team = (name, x) => ({ name, players: [{ name, level: x }] });
  const bot = { beginner: "Beginner Bot", pro: "Pro Bot" }[level];
  const setup = {
    mode: "match",
    variant: "speed",
    game: "kingrace",
    cpu: "B",
    computer: level,
    seed,
    first: "A",
    teams: { A: team("Brave Birch"), B: team(bot, level) },
  };
  e.call("new", setup);
  const start = e.snapshot();
  const h0 = e.call("hash").hash;
  const log = [];
  let i = 0;
  let ready = 0;
  let dial = null;
  for (let f = 0; f < 60 * 200 && e.need().kind !== "over"; f++) {
    const now = Math.floor((f * 1000) / 60) - 3000;
    i = now > ready && e.need().kind === "throw" ? (i + 1) % 110 : 0;
    const back =
      ((dial?.powerLo ?? 112) + (dial?.powerHi ?? 130)) / 2 +
      ((log.length % 5) - 2) * 2;
    const stop = ((dial?.releaseLo ?? 72) + (dial?.releaseHi ?? 108)) / 2;
    const arm =
      i === 0 || i > 40
        ? null
        : i <= 30
          ? (-back * i) / 30
          : -back + ((back + stop) * (i - 30)) / 10;
    const out = e.call("frame", {
      dt: 1 / 60,
      now,
      ...(arm === null ? {} : { arm }),
    });
    dial = out.dial ?? dial;
    for (const a of out.actions ?? []) {
      log.push({ a });
      if (a.lane !== "A") continue;
      i = 0;
      ready = JSON.parse(e.snapshot()).race.rec.A.known + think;
    }
  }
  assert.equal(e.need().kind, "over");
  const { race } = JSON.parse(e.snapshot());
  e.lua.global.close();
  return { e: { version: e.version }, start, h0, log, race };
}
// The same race as the pitch keeps it: every action at its time on the server's clock.
// `late(a, i)`: ms more its message took, or null for one that came with no time.
async function onPitch({ e, start, h0 }, log, late = () => 0) {
  const x = await Engine.create({ sources: bundleLua(own.dir) });
  useRoomEngine(x);
  const setup = JSON.parse(start).opts;
  x.call("new", { mode: "match", ...setup });
  const { countdown } = x.need().variant;
  const started = 1_797_900_000_000;
  let ts = 0;
  const kept = log.map(({ a }, i) => {
    assert.notEqual(x.call("apply", a).ok, false);
    const more = late(a, i);
    ts = Math.max(ts, started + countdown + a.t + 40 + (more ?? 0));
    return { a, h: x.call("hash").hash, ...(more === null ? {} : { ts }) };
  });
  const snap = x.snapshot();
  x.lua.global.close();
  return verifyMatch({
    replay: JSON.stringify({ engine: e.version, setup, h0, log: kept, snap }),
    started,
    carried,
    engines,
  });
}
const closeAt = (t) => ({ a: { type: "variant", act: "close", t } });
const bots = (x) => x.a.lane === "B";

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

test("a race is closed only once every computer lane is done", async () => {
  const r = await raced({ level: "beginner", seed: 7, think: 300 });
  const { e, start, log, race } = r;
  assert.equal(race.winner, "A");
  const T = race.decided;
  const throws = log.filter((x) => x.a.type === "throw");
  const last = throws.findLast(bots);
  assert.ok(last.a.t <= T);
  const close = closeAt(T + 20_000);
  // the computer's next throw comes after the finish: closed, its mark never sent
  const later = [...throws, close];
  assert.equal((await home(e, start, later)).ok, true);
  // its last throw, due before the finish, reaches the log after it: the client held it
  // while the person swung, or the host was away
  const others = throws.filter((x) => x !== last);
  const held = await onPitch(r, [...others, last, close]);
  assert.equal(held.ok, true, held.step);
  assert.equal(held.mode.seats.A.result, "won");
  assert.equal("ownClock" in held.mode.seats.A, false);
  // a throw it owed that is not there
  assert.equal((await onPitch(r, [...others, close])).step, "close");
  const none = [...throws.filter((x) => !bots(x)), close];
  assert.equal((await home(e, start, none)).step, "close");
});

test("a race whose throws came late stands while they decided nothing", async () => {
  const r = await raced({ level: "beginner", seed: 7, think: 300 });
  const { log, race } = r;
  const mine = log.filter((x) => x.a.type === "throw" && !bots(x));
  const [first, last] = [mine[1].a, mine.at(-1).a];
  const by = (a, ms) => onPitch(r, log, (x) => (x === a ? ms : 0));
  assert.equal(race.winner, "A");
  for (const ms of [2500, 6000]) {
    const out = await by(first, ms);
    assert.equal(out.ok, true, `${ms}: ${out.step}`);
    const { A, B } = out.mode.seats;
    assert.deepEqual([A.result, B.result], ["won", "lost"]);
    // the late racer's times are their own device's word, and nobody else's are
    assert.deepEqual([A.ownClock, B.ownClock], [true, undefined]);
  }
  const prompt = await by(first, 1000);
  assert.equal(prompt.mode.seats.A.ownClock, undefined);
  const step = async (out) => [(await out).why, (await out).step];
  // against the computer, whose times are the seed's, the winning throw may be late too
  assert.equal((await by(last, 8000)).mode.seats.A.result, "won");
  // one later than any slow line
  assert.deepEqual(await step(by(first, 25_000)), [
    "does-not-replay",
    "stamps",
  ]);
  // one with no time: no verdict
  assert.deepEqual(await step(by(first, null)), ["engine", "stamps"]);
});

test("a race a slow line alone decided has no winner, and pays both", async () => {
  // one person's race, and the same throws again in a second person's lane, `gap` ms later
  const { e, start, log } = await raced({
    level: "beginner",
    seed: 7,
    think: 300,
  });
  const mine = log.filter((x) => x.a.type === "throw" && !bots(x));
  const opts = JSON.parse(start).opts;
  const { cpu: _, computer: __, ...rest } = opts;
  const team = (name) => ({ name, players: [{ name }] });
  const race = async (gap, late) => {
    const x = await Engine.create({ sources: bundleLua(own.dir) });
    useRoomEngine(x);
    x.call("new", {
      mode: "match",
      ...rest,
      variantOptions: undefined,
      teams: { A: team("Brave Birch"), B: team("Calm Cedar") },
    });
    const first = x.snapshot();
    const h0 = x.call("hash").hash;
    x.lua.global.close();
    const both = mine
      .flatMap(({ a }) => [
        { a: { ...a, lane: "A" } },
        { a: { ...a, lane: "B", t: a.t + gap } },
      ])
      .sort((p, q) => p.a.t + late[p.a.lane] - (q.a.t + late[q.a.lane]));
    return onPitch({ e, start: first, h0 }, both, (a) => late[a.lane]);
  };
  const results = (out) => {
    assert.equal(out.ok, true, out.step);
    const { A, B } = out.mode.seats;
    return [A.result, B.result, A.how, A.ownClock, B.ownClock];
  };
  // a fifth of a second between them
  const won = ["won", "lost", "king", undefined, undefined];
  assert.deepEqual(results(await race(200, { A: 0, B: 0 })), won);
  assert.deepEqual(results(await race(200, { A: 150, B: 0 })), won);
  assert.deepEqual(results(await race(200, { A: 0, B: 900 })), won);
  const close = await race(200, { A: 260, B: 0 });
  assert.deepEqual(results(close), ["tied", "tied", "too-close", true, true]);
  for (const side of ["A", "B"]) {
    const facts = close.mode.seats[side];
    assert.equal(facts.won, false);
    const rec = payRecord(facts, 40, MODE_CHIPS.speed);
    assert.deepEqual([rec.result, rec.earlyResign], ["won", true]);
  }
  // a throw over 2 s late that decided nothing, and one that did
  const ahead = results(await race(5000, { A: 3000, B: 0 }));
  assert.deepEqual(ahead, ["won", "lost", "king", true, undefined]);
  const took = results(await race(2000, { A: 3000, B: 0 }));
  assert.deepEqual(took, ["tied", "tied", "too-close", true, true]);
});

test("a mode's match with a turn limit is not taken", async () => {
  for (const variant of ["baseball", "power"]) {
    const { r } = await played(variant);
    const limited = { ...r, setup: { ...r.setup, maxTurns: 40 } };
    assert.equal((await verify(limited)).step, "options");
    const start = JSON.stringify({ opts: { ...r.setup, maxTurns: 40 } });
    const replay = JSON.stringify({ engine: r.engine, start, log: r.log });
    const out = await verifyMatch({ replay, home: true, carried, engines });
    assert.equal(out.step, "options");
  }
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

test("a revision played before the rules changed is old; one not here yet is not", () => {
  const modes = [
    { id: "baseball", rev: 3 },
    { id: "speed", rev: 1 },
  ];
  const step = (id, rev) => revStep(modes, id, rev);
  assert.equal(step("baseball", 3), null);
  assert.deepEqual([step("baseball", 1), step("baseball", 2)], ["old", "old"]);
  // newer, another mode, or no revision at all: no verdict, asked again
  assert.equal(step("baseball", 4), "engine");
  assert.equal(step("power", 1), "engine");
  for (const rev of [null, undefined, 0, -1, 1.5, "1"])
    assert.equal(step("baseball", rev), "engine");
});

test("a game with rules of its own is held to their number", () => {
  const games = [{ id: "kingrace" }, { id: "many", rules: 3 }];
  const modes = [
    { id: "power", rev: 1 },
    { id: "speed", rev: 1, games },
  ];
  const step = (game, rules) => revStep(modes, "speed", 1, { game, rules });
  assert.equal(step("many", 3), null);
  // the first rules wrote no number
  assert.deepEqual([step("many", 2), step("many")], ["old", "old"]);
  assert.deepEqual([step("many", 4), step("many", "3")], ["engine", "engine"]);
  assert.equal(step("kingrace"), null);
  assert.equal(step("relay"), "engine");
  assert.equal(step(undefined), null);
  assert.equal(revStep(modes, "power", 1, { game: undefined }), null);
});

test("a game made under other rules is old, or waits for the engine that has them", async () => {
  const kept = JSON.parse(
    fs.readFileSync("tests/fixtures/speed-4.0.8.json", "utf8"),
  ).many;
  const check = async (start) => {
    const { log } = kept;
    const replay = JSON.stringify({ engine: "4.0.8", start, log });
    const whole = await verifyMatch({ replay, home: true, carried, engines });
    const x = JSON.parse(start);
    const list = sectionsOf({
      replay,
      positions: [[3, "{}"]],
      home: true,
    });
    for (const section of list ?? [])
      assert.equal(
        (await checkSection({ section, carried, engines })).step,
        whole.step,
      );
    return [whole.why, whole.step, x.opts.variantOptions.rules];
  };
  assert.deepEqual(await check(kept.start), ["engine", "old", undefined]);
  const next = JSON.parse(kept.start);
  // Test a future game within the current Speed revision. The old revision
  // itself is refused before the checker reaches the game's own rules.
  next.opts.variantRev = 2;
  next.opts.variantOptions.rules = 99;
  assert.deepEqual(await check(JSON.stringify(next)), ["engine", "engine", 99]);
});
