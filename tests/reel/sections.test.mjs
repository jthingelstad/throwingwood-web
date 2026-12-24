// A finished game checked in sections (backend/reels/cuts.mjs and sections.mjs,
// backend/api/API.md "Checked in sections"): the same answer as the whole check, its facts
// to the letter, and every way to change the positions, or the game under them, refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { packPositions, unpackPositions } from "../../src/net/positions.js";
import { devCarried, devReelEngines } from "../../tools/reels-dev.mjs";
import { modesEngine } from "../../tools/lua-bundle.mjs";
import {
  chooseCuts,
  joinSections,
  positionsOf,
  sectionsOf,
} from "../../backend/reels/cuts.mjs";
import { checkSection } from "../../backend/reels/sections.mjs";
import { sectionHandler } from "../../backend/reels/handler.mjs";
import { runBadges } from "../../backend/reels/badges.mjs";
import { majorMinor } from "../../backend/reels/tag.mjs";
import { verifyMatch } from "../../backend/reels/verify.mjs";

const carried = devCarried();
const engines = devReelEngines();
const json = (name) =>
  JSON.parse(fs.readFileSync(`tests/fixtures/${name}`, "utf8"));
const copy = (x) => JSON.parse(JSON.stringify(x));
const PITCH = { date: "2026-12-22", where: "pitch" };

async function withEngine(r, fn) {
  const own = carried(majorMinor(r.engine));
  const e = await Engine.create({ sources: own.sources });
  useRoomEngine(e);
  try {
    return await fn(e);
  } finally {
    e.lua.global.close();
  }
}

// The match as its device had it after every `every` actions.
const positionsFor = (r, every) =>
  withEngine(r, (e) => {
    e.call("replayLoad", {
      ...(r.start ? { start: r.start } : { setup: r.setup }),
      log: r.log,
    });
    const list = [];
    for (let i = 1; i < r.log.length; i += 1) {
      e.call("replayStep");
      if (i % every === 0) list.push([i, e.snapshot()]);
    }
    return list;
  });

const playAll = async (list) => {
  const outs = [];
  for (const section of list)
    // as it crosses to the function: JSON
    outs.push(await checkSection({ section: copy(section), carried, engines }));
  return outs;
};
const refused = async (list, step) => {
  const outs = await playAll(list);
  const out = joinSections(outs);
  assert.equal(out.ok, false);
  if (step) assert.equal(out.step, step);
  return outs;
};

const NORTH = json("replay-north-south.json");
let northOnce = null;
const north = () => (northOnce ??= positionsFor(NORTH, 8));
const cut = async (over = {}, positions = null) =>
  sectionsOf({
    replay: NORTH,
    positions: positions ?? (await north()),
    ...over,
  });

test("a pitch's match in sections answers what the whole check answers, facts and all", async () => {
  const series = { of: 3, games: [{ n: 1, win: "A" }] };
  for (const name of [
    "replay-north-south.json",
    "replay-north-south-3.2.json",
  ]) {
    const r = json(name);
    const positions =
      r.engine === NORTH.engine ? await north() : await positionsFor(r, 8);
    const facts = { ...PITCH, series };
    const list = sectionsOf({ replay: JSON.stringify(r), positions, facts });
    assert.ok(list.length >= 5, name);
    const whole = await verifyMatch({
      replay: JSON.stringify(r),
      facts,
      carried,
      engines,
    });
    assert.equal(whole.ok, true, name);
    assert.ok(whole.facts.seats.length, name);
    assert.deepEqual(copy(joinSections(await playAll(list))), copy(whole));
  }
});

test("a match from Home in sections gives the badges job's facts, its positions packed", async () => {
  const solo = json("solo-3.3-seed22.json");
  const r = { engine: "3.3.0", start: solo.start, log: solo.log };
  const at = { date: "2026-12-22", where: "device" };
  const packed = packPositions(r.start, await positionsFor(r, 5));
  const positions = unpackPositions(r.start, copy(packed));
  const list = sectionsOf({ replay: r, positions, facts: at, home: true });
  assert.ok(list.length >= 3);
  const whole = await runBadges({
    job: {
      facts: {
        game: { ...r, actions: r.log.map((x) => x.a), log: undefined },
        ...at,
      },
    },
    carried,
    engines,
  });
  const { engine, facts } = joinSections(await playAll(list));
  assert.deepEqual(copy({ ok: true, engine, ...facts }), {
    ...copy(whole),
    engine,
  });
});

test("a comeback is what the engine that played the match says it is", async () => {
  const facts = {
    seats: [
      { side: "A", result: "won", behind: 0, tightDrills: 0 },
      { side: "B", result: "lost", behind: 0, tightDrills: 0 },
    ],
  };
  const joined = (behind, comebackFrom) =>
    joinSections(
      [{}, { facts }].map((x) => ({
        ok: true,
        engine: "3.3.2",
        watched: { behind: { A: behind, B: 5 }, comebackFrom, tight: [] },
        ...x,
      })),
    ).facts.seats.map((s) => [s.behind, s.comeback]);
  assert.deepEqual(joined(3, 3), [
    [3, true],
    [5, false],
  ]);
  assert.equal(joined(3, 4)[0][1], false);
  // each carried engine gives its number
  for (const mm of [...engines, modesEngine().mm])
    await withEngine({ engine: `${mm}.0` }, (e) =>
      assert.equal(e.lua.global.get("tw").web.badgefacts.BEHIND, 3),
    );
});

// ---------- changed positions ----------

// The engine's hash of a snapshot (session/fnv.lua: FNV-1a, 32 bits), here for ASCII.
const PRIME = 0x01000193;
const fnv = (text, h = 0x811c9dc5) => {
  for (let i = 0; i < text.length; i += 1)
    h = Math.imul(h ^ text.charCodeAt(i), PRIME) >>> 0;
  return h;
};
// `text`, a JSON object, with a field added that gives it the hash of `target`: ten
// letters, five found forwards from the front and five backwards from the hash.
function withHashOf(target, text) {
  let inverse = 1;
  for (let i = 0; i < 5; i += 1)
    inverse = Math.imul(inverse, 2 - Math.imul(PRIME, inverse));
  const back = (h, piece) => {
    for (let i = piece.length - 1; i >= 0; i -= 1)
      h = (Math.imul(h, inverse) ^ piece.charCodeAt(i)) >>> 0;
    return h;
  };
  const front = '{"unknown":"';
  const rest = `",${text.slice(1)}`;
  const word = (n) =>
    [0, 4, 8, 12, 16]
      .map((bits) => String.fromCharCode(97 + ((n >> bits) & 15)))
      .join("");
  const a = new Map();
  const from = fnv(front);
  for (let n = 0; n < 1 << 18; n += 1) a.set(fnv(word(n), from), word(n));
  const to = back(fnv(target), rest);
  for (let n = 0; n < 1 << 18; n += 1) {
    const found = a.get(back(to, word(n)));
    if (found) return front + found + word(n) + rest;
  }
  throw new Error("no such field");
}

test("a changed position is refused, one with the same hash too", async () => {
  const good = await north();
  const changed = async (change) => {
    const d = JSON.parse(good[2][1]);
    change(d);
    const positions = copy(good);
    positions[2][1] = JSON.stringify(d);
    return positions;
  };
  // sections 2 and 3 (from 0) end on it and begin from it
  const only = async (positions) => (await cut({}, positions)).slice(2, 4);
  // a kubb moved
  const moved = await changed((d) => {
    const kubbs = JSON.stringify(d).match(/"x":-?\d+\.\d+/g);
    assert.ok(kubbs.length);
  });
  moved[2][1] = moved[2][1].replace(
    /("x":-?\d+\.)(\d)/,
    (_, a, b) => a + ((Number(b) + 1) % 10),
  );
  assert.notEqual(moved[2][1], good[2][1]);
  assert.equal((await refused(await only(moved)))[0].ok, false);
  // something more in its score sheet
  const more = await changed((d) => {
    d.save.game.sheet = { ...d.save.game.sheet, extra: "more" };
  });
  assert.equal((await refused(await only(more)))[0].step, "position");
  // the kubb moved, and a field beside it that brings the engine's 32-bit hash back to the
  // true position's: a hash would let it by, the text does not
  const same = copy(good);
  same[2][1] = withHashOf(good[2][1], moved[2][1]);
  assert.notEqual(same[2][1], good[2][1]);
  assert.equal(fnv(same[2][1]), fnv(good[2][1]));
  const own = await withEngine(NORTH, (e) => {
    e.restore(good[2][1]);
    return e.hash().hash;
  });
  assert.equal(own, fnv(good[2][1]).toString(16).padStart(8, "0"));
  assert.equal((await refused(await only(same)))[0].step, "position");
  // the same position written another way is not the engine's own text
  const spaced = copy(good);
  spaced[2][1] = spaced[2][1].replace("{", "{ ");
  assert.equal((await refused(await only(spaced)))[0].step, "position");
  // no snapshot at all
  const junk = copy(good);
  junk[2][1] = "junk";
  assert.equal((await refused(await only(junk)))[0].step, "position");
});

test("a position from a better game breaks, whatever follows from it truly", async () => {
  // from the third position on, the match as it would have gone with another throw there
  const good = await north();
  const [at] = good[2];
  const log = copy(NORTH.log);
  for (const x of log.slice(at, at + 8)) x.a.launch.speed *= 0.8;
  const other = await withEngine(NORTH, (e) => {
    e.restore(good[2][1]);
    for (const x of log.slice(at, at + 8)) e.call("apply", x.a);
    return e.snapshot();
  });
  assert.notEqual(other, good[3][1]);
  const positions = copy(good);
  positions[3][1] = other;
  // the throw as it was thrown does not lead there, and the changed throw is not the
  // computer's
  assert.equal(
    (await refused((await cut({}, positions)).slice(3, 4)))[0].step,
    "position",
  );
  const forged = { ...NORTH, log };
  await refused(sectionsOf({ replay: forged, positions }).slice(3, 4));
});

// ---------- sections that are not the game's ----------

test("sections swapped, left out, repeated, out of order or another game's are refused", async () => {
  const good = await north();
  // a position given as another's: the list has to rise, and each to be where it says
  const swapped = copy(good);
  [swapped[1][1], swapped[2][1]] = [swapped[2][1], swapped[1][1]];
  await refused((await cut({}, swapped)).slice(1, 3), "position");
  const reordered = [good[1], good[0], ...good.slice(2)];
  assert.equal(await cut({}, reordered), null);
  assert.equal(await cut({}, [good[0], good[0], ...good.slice(1)]), null);
  // one left out only makes a section longer: the actions are all still played
  const less = await cut(
    {},
    good.filter((_, k) => k !== 2),
  );
  assert.equal(
    less.reduce((n, s) => n + s.log.length, 0),
    NORTH.log.length,
  );
  // actions left out, repeated or swapped break the section they were in
  const log = NORTH.log;
  for (const bad of [
    [...log.slice(0, 9), ...log.slice(10)],
    [...log.slice(0, 9), log[8], ...log.slice(9)],
    [...log.slice(0, 9), log[10], log[9], ...log.slice(11)],
  ])
    await refused((await cut({ replay: { ...NORTH, log: bad } })).slice(1, 2));
  // another game's position, true in its own
  const other = await withEngine(NORTH, (e) => {
    e.call("replayLoad", { setup: { ...NORTH.setup, seed: 99 }, log: [] });
    return e.snapshot();
  });
  const theirs = copy(good);
  theirs[2][1] = other;
  await refused((await cut({}, theirs)).slice(2, 3), "position");
  // an answer missing or not one: nothing is proved
  assert.equal(joinSections([]).ok, false);
  assert.equal(
    joinSections([{ ok: true, engine: "3.3.2" }, undefined]).ok,
    false,
  );
  assert.equal(
    joinSections([
      { ok: true, engine: "3.3.2" },
      ,
      { ok: true, engine: "3.3.2" },
    ]).ok,
    false,
  ); // eslint-disable-line no-sparse-arrays
  assert.equal(joinSections([null, { ok: true, engine: "3.3.2" }]).ok, false);
});

// ---------- the forgeries the whole check refuses ----------

test("a forged throw, start or end is refused in sections too", async () => {
  // a computer's throw made harder, in every section in turn
  const list = await cut();
  for (const k of [0, 2, list.length - 1]) {
    const s = copy(list[k]);
    const x = s.log.find((y) => y.a.launch?.speed);
    x.a.launch.speed *= 1.1;
    await refused([s]);
    // and with the hashes left out, so only the engine's own play tells
    for (const y of s.log) delete y.h;
    await refused([s]);
  }
  // the first thing wrong is the answer: the actions after it are not played
  const facts = copy((await cut({ facts: PITCH }))[0]);
  const bent = facts.log.findIndex((y) => y.a.scripted);
  facts.log[bent].a.launch.speed *= 1.1;
  facts.log = facts.log.slice(0, bent + 1).map(({ a }) => ({ a }));
  facts.log.push({ a: { type: "none" } });
  await refused([facts], "computer");
  // the winner changed at the end
  const end = JSON.parse(NORTH.snap);
  end.save.game.winner = end.save.game.winner === "A" ? "B" : "A";
  const won = await cut({ replay: { ...NORTH, snap: JSON.stringify(end) } });
  await refused(won.slice(-1), "snap");
  // not over at the last action
  const short = { ...NORTH, log: NORTH.log.slice(0, -1) };
  await refused((await cut({ replay: short })).slice(-1), "not-over");
  // a start that is no match's first
  const good = await north();
  const { setup: _, ...rest } = NORTH;
  const from = sectionsOf({
    replay: { ...rest, start: good[0][1], log: NORTH.log.slice(good[0][0]) },
    positions: good.slice(1).map(([i, s]) => [i - good[0][0], s]),
  });
  await refused(from.slice(0, 1), "start");
  // the computer said to be on another side than the match's
  await refused(
    (await cut({ replay: { ...NORTH, cpu: "A" } })).slice(0, 1),
    "computer-side",
  );
});

test("a section of no shape, or of an engine not carried, is refused", async () => {
  const [first] = await cut();
  for (const bad of [null, {}, { ...first, log: null }, { ...first, head: 1 }])
    await refused([bad], "shape");
  await refused([{ ...first, engine: "9.9.9" }], "engine");
});

// ---------- a game mode's ----------

test("a game mode's match from Home in sections gives the whole check's facts", async () => {
  const own = modesEngine();
  const base = { engine: own.version };
  const played = await withEngine(base, (e) => {
    e.call("new", {
      mode: "match",
      cpu: "B",
      first: "B",
      variant: "power",
      seed: 7,
    });
    const start = e.snapshot();
    const log = [];
    const list = [];
    const add = (a) => {
      log.push({ a, h: e.hash().hash });
      list.push([log.length, e.snapshot()]);
    };
    for (let f = 0; f < 4000 && log.length < 6; f += 1) {
      const need = e.need();
      if (need.kind === "throw" && !need.cpu) break;
      const { action } = e.frame({ dt: 0.1 });
      if (action) add(action);
    }
    const resign = { type: "resign" };
    e.call("apply", resign);
    add(resign);
    return { start, log, list };
  });
  const r = { ...base, start: played.start, log: played.log };
  const whole = await verifyMatch({
    replay: JSON.stringify(r),
    home: true,
    carried,
    engines,
  });
  const list = sectionsOf({
    replay: r,
    positions: played.list.slice(0, -1),
    home: true,
  });
  assert.equal(whole.ok, true, whole.step);
  assert.equal(list.length, played.log.length);
  const outs = await playAll(list);
  assert.deepEqual(copy(joinSections(outs)), copy(whole));
  // the last hash has to be the device's own
  const last = copy(list.at(-1));
  last.log.at(-1).h = "00000000";
  await refused([last], "hash");
});

// ---------- where it is cut ----------

test("what cannot be cut is checked whole", async () => {
  const good = await north();
  const none = async (positions) =>
    assert.equal(await cut({}, positions), null);
  await none([]);
  await none("text");
  await none([[0, "a"]]);
  await none([[NORTH.log.length, "a"]]);
  await none([[1.5, "a"]]);
  await none([[3, ""]]);
  await none([[3, "a", 1]]);
  assert.equal(sectionsOf({ replay: "{", positions: good }), null);
  // a race on a pitch: only the whole check holds the pitch server's stamps
  const race = {
    ...NORTH,
    setup: { ...NORTH.setup, variant: "speed", variantRev: 1 },
    snap: JSON.stringify({
      race: {},
      opts: { variant: "speed", variantRev: 1 },
    }),
  };
  assert.equal(sectionsOf({ replay: race, positions: good }), null);
});

test("the cuts keep the dearest section as cheap as they can, by its throws", () => {
  const log = Array.from({ length: 60 }, (_, i) => ({
    a: { type: i < 20 ? "raise" : "throw" },
  }));
  const positions = log.slice(1).map((_, i) => [i + 1, "s"]);
  assert.equal(positionsOf(positions, 60), positions);
  const at = chooseCuts(positions, log, 8).map(([i]) => i);
  assert.ok(at.length <= 7);
  const ends = [...at, 60];
  const throws = ends.map((end, k) => {
    const from = k ? ends[k - 1] : 0;
    return log.slice(from, end).filter((x) => x.a.type === "throw").length;
  });
  assert.ok(Math.max(...throws) <= 6, throws.join());
  assert.equal(chooseCuts(positions.slice(0, 1), log, 8).length, 1);
});

test("the function's section event answers and logs no name", async () => {
  const [section] = await cut();
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(String(line));
  let out;
  try {
    out = await sectionHandler(
      { section: copy(section) },
      { carried, engines },
    );
  } finally {
    console.log = log;
  }
  assert.equal(out.ok, true);
  const line = JSON.parse(lines.find((l) => l.includes('"section"')));
  assert.deepEqual(
    [line.event, line.section, line.step, line.actions],
    ["section", "ok", null, section.log.length],
  );
  const { teams } = JSON.parse(NORTH.snap).save.game;
  for (const { name } of Object.values(teams).filter((t) => t.name))
    assert.ok(!lines.join("\n").includes(name));
});
