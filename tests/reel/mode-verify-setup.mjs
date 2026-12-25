// What the mode-verify tests share: matches of a mode played here as a pitch or a device
// keeps them, and the game check asked about them.
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.ts";
import { useRoomEngine } from "../../src/net/lobby.ts";
import {
  bundleLua,
  carriedEngines,
  modesEngine,
} from "../../tools/lua-bundle.mjs";
import { devCarried } from "../../tools/reels-dev.mjs";
import { verifyMatch } from "../../backend/reels/verify.ts";
import { joinSections, sectionsOf } from "../../backend/reels/cuts.ts";
import { checkSection } from "../../backend/reels/sections.ts";

export const own = modesEngine();

export const engines = carriedEngines().map((e) => e.mm);

export const carried = devCarried();

export const verify = (r) =>
  verifyMatch({ replay: JSON.stringify(r), carried, engines });

export const copy = (x) => JSON.parse(JSON.stringify(x));

// A computer match of a mode as the pitch keeps one, which one side gives up after its
// first throws: a whole nine innings takes a quarter of a minute to play again.
export async function played(variant, more = {}) {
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

// A match from Home: its start and its actions alone. The person's throws are made on the
// throwing hand, as a page makes them (a throw has to carry its swing).
export async function fromHome(variant, upTo) {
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
export const threw = (log) => log.filter((x) => x.a.scripted === true).length;

// (checked whole, and again in sections with the positions its sender would have had: the
// same answer, and never a yes to what the whole check refuses)
export const home = async (e, start, log) => {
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

export async function positionsOf(start, log) {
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

// The log with the hash after each action, and whose each was: true for the computer's.
export async function withHashes(start, log) {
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

// A race against the computer, the person's lane on the throwing hand: as the device that
// plays both lanes logs it.
export async function raced({ level, seed, think }) {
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
// `late(a, i)`: ms more its message took, or null for one that came with no time. `meta`:
// the setup and the players a pitch's own start names, for a race of many lanes, whose
// engine is in `dir`.
export async function onPitch(
  { e, start, h0, meta, dir = own.dir },
  log,
  late = () => 0,
) {
  const x = await Engine.create({ sources: bundleLua(dir) });
  useRoomEngine(x);
  const setup = meta?.setup ?? JSON.parse(start).opts;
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
    replay: JSON.stringify({
      engine: e.version,
      setup,
      ...(meta ? { players: meta.players } : {}),
      h0,
      log: kept,
      snap,
    }),
    started,
    carried,
    engines,
  });
}

export const closeAt = (t) => ({ a: { type: "variant", act: "close", t } });

export const bots = (x) => x.a.lane === "B";
