// A game mode's finished match played again on the modes' engine for its seats' facts
// (backend/reels/verify.ts, backend/api/API.md "Modes"), and Kubb's checks untouched by it.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { servedEngine, stagedEngine } from "../../tools/lua-bundle.mjs";
import { engineEntries, reelEngines } from "../../tools/reels-bundle.mjs";
import { revStep, verifyMatch } from "../../backend/reels/verify.ts";
import { sectionsOf } from "../../backend/reels/cuts.ts";
import { checkSection } from "../../backend/reels/sections.ts";
import { MODE_CHIPS, payRecord } from "../../backend/api/mode-chips.ts";
import { VARIANTS, snapFacts } from "../../backend/pitch-server/variants.ts";
import {
  own,
  engines,
  carried,
  verify,
  copy,
  played,
  home,
} from "./mode-verify-setup.mjs";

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

test("the package carries the preview, staged and served engines outside shipping Kubb's list", () => {
  const names = engineEntries().map((e) => e.name);
  const extra = [own.mm, stagedEngine().mm, servedEngine().mm];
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
  const games = Object.values(rules).flatMap((r) =>
    Object.values(r.games ?? {}),
  );
  for (const own of [...Object.values(rules), ...games]) {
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
