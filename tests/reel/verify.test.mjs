// The renderer's check of a finished pitch match before its result is shown
// (backend/reels/verify.mjs, backend/api/API.md "Verified results"): the kept replay of a
// real match (tests/fixtures/replay-north-south.json, the computer on both sides) plays
// again to its own final snapshot, and each kind of forgery is refused.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { playSolo, soloSetup } from "../../tools/solo-match.mjs";
import { checkSection } from "../../backend/reels/sections.mjs";
import { verifyMatch } from "../../backend/reels/verify.mjs";
import { devCarried, devVerifier } from "../../tools/reels-dev.mjs";
import { verifyHandler } from "../../backend/reels/handler.mjs";
import engineInfo from "../../vendor/engine.json" with { type: "json" };

const sources = bundleLua();
const ENGINE = engineInfo.tag.replace(/^v/, "");
const MINOR = ENGINE.split(".").slice(0, 2).join(".");
const REPLAY = JSON.parse(
  fs.readFileSync("tests/fixtures/replay-north-south.json", "utf8"),
);
const copy = (x) => JSON.parse(JSON.stringify(x));
const verify = (r, engines = [MINOR]) =>
  verifyMatch({
    replay: typeof r === "string" ? r : JSON.stringify(r),
    sources,
    engine: ENGINE,
    engines,
  });

test("a kept match plays again to its own final snapshot", async () => {
  assert.equal(REPLAY.engine.split(".").slice(0, 2).join("."), MINOR);
  const out = await verify(REPLAY);
  assert.equal(out.ok, true);
});

test("a replay from its first snapshot plays again too", async () => {
  const played = await playSolo(soloSetup(2), sources);
  const e = await Engine.create({ sources });
  useRoomEngine(e);
  e.call("replayLoad", { start: played.start, log: played.log });
  e.call("replayFinish");
  const snap = e.snapshot();
  e.lua.global.close();
  const r = { engine: ENGINE, start: played.start, log: played.log, snap };
  assert.equal((await verify(r)).ok, true);
  const opts = JSON.parse(played.start).opts;
  assert.equal((await verify({ ...r, cpu: "B", setup: opts })).ok, true);
  // a setup beside it that says another computer than the start plays (Codex on web
  // PR #298): the link would read the setup's
  const pro = copy(opts);
  pro.teams.B.players[0].level = "pro";
  assert.deepEqual(await verify({ ...r, cpu: "B", setup: pro }), {
    ok: false,
    why: "does-not-replay",
    step: "computer-side",
  });
  assert.deepEqual(await verify({ ...r, cpu: "A", setup: opts }), {
    ok: false,
    why: "does-not-replay",
    step: "computer-side",
  });
});

test("a match its turn limit ended has no winner", async () => {
  // two people, neither of whom throws well enough to win in five turns
  const limited = async (maxTurns) => {
    const e = await Engine.create({ sources });
    useRoomEngine(e);
    const team = (name) => ({ name, players: [{ name }] });
    e.call("new", {
      mode: "match",
      seed: 7,
      first: "A",
      maxTurns,
      teams: { A: team("Brave Birch"), B: team("Calm Cedar") },
    });
    const setup = JSON.parse(e.snapshot()).opts;
    const h0 = e.call("hash").hash;
    const log = [];
    // back to 100 degrees in half a second, then through to 90
    for (let i = 1; e.need().kind !== "over" && log.length < 60; i++) {
      const arm = i <= 30 ? (-100 * i) / 30 : -100 + 19 * (i - 30);
      const { action } = e.frame({ dt: 1 / 60, ...(i > 40 ? {} : { arm }) });
      if (action) log.push({ a: action, h: e.call("hash").hash });
      if (action || i > 110) i = 0;
      if (log.length === 13 && maxTurns > 5) {
        const a = { type: "resign", side: "B" };
        e.call("apply", a);
        log.push({ a, h: e.call("hash").hash });
      }
    }
    const snap = e.snapshot();
    e.lua.global.close();
    assert.equal(JSON.parse(snap).save.game.how, "resigned");
    return { engine: ENGINE, setup, h0, log, snap };
  };
  const at = await limited(2);
  assert.equal((await verify(at)).step, "options");
  // and the same of a section that ends it
  const lastOf = async ({ snap, log, ...head }) =>
    checkSection({
      section: { engine: ENGINE, home: false, head, last: { snap }, log },
      carried: () => ({ engine: ENGINE, sources }),
      engines: [MINOR],
    });
  assert.equal((await lastOf(at)).step, "options");
  // the option alone, and a person giving up before it: an ordinary match
  const early = await limited(40);
  for (const out of [await verify(early), await lastOf(early)])
    assert.equal(out.ok, true, out.step);
});

test("a forged result, throw, or cut log does not replay", async () => {
  // the winner changed in the final snapshot a link reads
  const snap = JSON.parse(REPLAY.snap);
  snap.save.game.winner = snap.save.game.winner === "A" ? "B" : "A";
  assert.deepEqual(await verify({ ...REPLAY, snap: JSON.stringify(snap) }), {
    ok: false,
    why: "does-not-replay",
    step: "snap",
  });
  // one of the computer's throws made harder
  const log = copy(REPLAY.log);
  const i = log.findIndex((x) => x?.a?.launch?.speed);
  log[i].a.launch.speed *= 1.1;
  const forged = await verify({ ...REPLAY, log });
  assert.equal(forged.ok, false);
  assert.equal(forged.why, "does-not-replay");
  // a made-up start: a snapshot that is no match's first (here the match's last), with
  // no setup to start from (Codex on web PR #298)
  const { setup: _, ...rest } = REPLAY;
  assert.deepEqual(
    await verify({ ...rest, start: REPLAY.snap, log: REPLAY.log.slice(-1) }),
    { ok: false, why: "does-not-replay", step: "start" },
  );
  // the match not over at its last action
  assert.deepEqual(await verify({ ...REPLAY, log: REPLAY.log.slice(0, -1) }), {
    ok: false,
    why: "does-not-replay",
    step: "not-over",
  });
});

test("a replay of no shape, or on an engine this function does not carry, is refused", async () => {
  for (const bad of ["{not json", "null", JSON.stringify({ log: [] })])
    assert.deepEqual(await verify(bad), {
      ok: false,
      why: "does-not-replay",
      step: "shape",
    });
  assert.deepEqual(await verify(REPLAY, ["0.9"]), {
    ok: false,
    why: "engine",
    step: "engine",
  });
  assert.deepEqual(await verify({ ...REPLAY, engine: "0.1.0" }), {
    ok: false,
    why: "engine",
    step: "engine",
  });
});

test("the reel function's verify event answers the verdict and logs no name", async () => {
  const logs = [];
  const log = console.log;
  console.log = (line) => logs.push(String(line));
  let out;
  try {
    out = await verifyHandler(
      { verify: JSON.stringify(REPLAY) },
      { sources, engine: ENGINE, engines: [MINOR] },
    );
  } finally {
    console.log = log;
  }
  assert.equal(out.ok, true);
  const line = JSON.parse(logs.find((l) => l.includes('"verify"')));
  assert.equal(line.event, "verify");
  assert.equal(line.verify, "ok");
  assert.equal(line.actions, REPLAY.log.length);
  const names = Object.values(JSON.parse(REPLAY.snap).save.game.teams).map(
    (t) => t.name,
  );
  for (const n of names.filter(Boolean))
    assert.ok(!logs.join("\n").includes(n), `no "${n}" in the log`);
});

test("verification can return the same seat facts in one pass", async () => {
  const opts = { sources, engine: ENGINE, engines: [MINOR] };
  const facts = { date: "2026-12-12", where: "pitch" };
  const { runBadges } = await import("../../backend/reels/badges.mjs");
  const expected = await runBadges({
    ...opts,
    job: { facts: { ...facts, replay: REPLAY } },
  });
  assert.equal(expected.ok, true);
  const out = await verifyMatch({ ...opts, replay: REPLAY, facts });
  assert.equal(out.ok, true);
  assert.deepEqual(out.facts.seats, expected.seats);
  assert.deepEqual(out.facts.match, expected.match);
  const bad = await verifyMatch({
    ...opts,
    replay: { ...REPLAY, snap: "{}" },
    facts,
  });
  assert.equal(bad.ok, false);
});

test("a 4.1 Kubb hand throw replays only when the local client also opts in", async () => {
  const { engine, sources } = devCarried()("4.1");
  const e = await Engine.create({ sources });
  try {
    useRoomEngine(e);
    const team = (name) => ({ name, players: [{ name, throw: "easy" }] });
    e.newMatch({
      seed: 7,
      first: "A",
      teams: { A: team("Brave Birch"), B: team("Calm Cedar") },
    });
    const { snap: start, hash: h0 } = e.snapshotWithHash();
    const { back, stop } = e.view().dial.timing;
    const { action } = e.frame({ dt: 1 / 60, hand: { back, stop } });
    assert.ok(action.swing && !action.scripted);
    e.call("finish");
    const log = [{ a: action, h: e.hash().hash }];
    const resign = { type: "resign", side: "A" };
    e.call("apply", resign);
    log.push({ a: resign, h: e.hash().hash });
    const replay = JSON.stringify({
      engine,
      start,
      h0,
      log,
      snap: e.snapshot(),
    });
    const logNothing = () => {};
    const live = await devVerifier({ log: logNothing })(replay);
    assert.deepEqual(live, { ok: false, why: "engine", step: "engine" });
    const staged = await devVerifier({ stage4: true, log: logNothing })(replay);
    assert.equal(staged.ok, true, staged.step);
  } finally {
    e.lua.global.close();
  }
});
