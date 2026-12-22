// A game mode's finished match played again on the modes' engine for its seats' facts
// (backend/reels/verify.mjs, backend/api/API.md "Modes"), and Kubb's checks untouched by it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import {
  bundleLua,
  carriedEngines,
  modesEngine,
} from "../../tools/lua-bundle.mjs";
import { devCarried } from "../../tools/reels-dev.mjs";
import { engineEntries, reelEngines } from "../../tools/reels-bundle.mjs";
import { stampsHeld, verifyMatch } from "../../backend/reels/verify.mjs";
import { MODE_CHIPS, payRecord } from "../../backend/api/mode-chips.mjs";
import { VARIANTS, snapFacts } from "../../backend/pitch-server/variants.mjs";

const own = modesEngine();
const engines = carriedEngines().map((e) => e.mm);
const carried = devCarried();
const verify = (r) =>
  verifyMatch({ replay: JSON.stringify(r), carried, engines });
const copy = (x) => JSON.parse(JSON.stringify(x));

// A computer match of a mode as the pitch keeps one, which one side gives up after its
// first throws: a whole nine innings takes a quarter of a minute to play again.
async function played(variant) {
  const e = await Engine.create({ sources: bundleLua(own.dir) });
  useRoomEngine(e);
  e.call("new", { mode: "match", cpu: "both", variant, seed: 7 });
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
  // a race the engine has not held to the pitch's stamps gets no verdict
  const race = JSON.stringify({ race: { phase: "over", winner: "A" } });
  assert.deepEqual(
    [
      stampsHeld(race, { ok: true }),
      stampsHeld(race, { ok: true, stamped: true }),
      stampsHeld(r.snap, { ok: true }),
    ],
    [false, true, true],
  );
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

test("the package has the modes' engine, and no list of engines names it", () => {
  const names = engineEntries().map((e) => e.name);
  assert.ok(names.includes(`engines/${own.mm}.json`));
  assert.equal(names.length, engines.length + 1);
  assert.equal(reelEngines().split(",").includes(own.mm), false);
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
