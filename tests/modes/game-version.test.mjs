// A game with a rules number of its own on a pitch (kubb-engine 4.0.15): this page says which it
// plays, START asks it of every player, and the match's setup names it, as matchOptions gave it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.js";
import { bundleLua, modesEngine } from "../../tools/lua-bundle.mjs";
import {
  announce,
  joinTeam,
  lineup,
  matchOptions,
  mayPlay,
  setOptions,
  setPitch,
  startCheck,
  startMatch,
  useRoomEngine,
} from "../../src/net/lobby.js";
import { LIMITS } from "../../backend/pitch-server/core.mjs";

const engine = await Engine.create({
  sources: bundleLua(modesEngine().dir),
});
useRoomEngine(engine);
const RULES = /^variant:speed:\d+:many:rules:\d+$/;

test("Kubb 99: the rules number is said, asked for, and handed on as it came", () => {
  const me = (name) => ({ name, level: "pro", ...announce(["4.0"], "4.0") });
  const members = ["m1", "m2"].map((id, i) => ({
    id,
    connected: true,
    me: me(["Mighty Maple", "Epic Hickory"][i]),
  }));
  assert.equal(members[0].me.features.filter((f) => RULES.test(f)).length, 1);
  // (a member's fields have a limit on the pitch server)
  assert.ok(JSON.stringify(members[0].me).length < LIMITS.meBytes - 100);

  let doc = setPitch(null, { variant: "speed" });
  doc = setOptions(doc, { game: "many" }) ?? doc;
  doc = joinTeam(joinTeam(doc, "m1", "A"), "m2", "B");
  const lu = lineup(doc, members);
  const opts = matchOptions(doc, lu, { seed: 5, start: null });
  const rules = engine
    .call("modes")
    .modes.find((m) => m.id === "speed")
    .games.find((g) => g.id === "many").rules;
  assert.equal(opts.variantRules, rules);

  engine.newMatch(opts);
  const { snap, hash } = engine.snapshotWithHash();
  const full = startMatch(doc, {
    snap,
    hash,
    players: lu.players,
    cpu: lu.cpu,
    host: "m1",
    setup: opts,
    members,
  });
  assert.equal(full.match.setup.variantRules, rules);
  assert.equal(mayPlay(members[1].me.engine, full.match).ok, true);

  // a player whose page is from before says no number, and is asked to update
  const older = structuredClone(members);
  older[1].me.features = older[1].me.features.filter((f) => !RULES.test(f));
  const check = (list) => startCheck(lu.players, list, "m1", undefined, doc);
  assert.equal(check(members).ok, true);
  assert.deepEqual(check(older).differ, ["m2"]);
});
