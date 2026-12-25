// A raise by hand made for the other side (a host standing in for a player who left) is
// seen from the raiser's side (engine 1.4.1's held raise camera stands over the lying
// group from the raiser's side; the iPhone app's PR 65): Game.applySideView turns the
// engine's view to that side for the raise, as it does for a stand-in's throw, and a
// browser that only watches the raise keeps its own side. The real engine, on a stand-in
// Game with no canvas.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { devCarried } from "../../tools/reels-dev.mjs";
import { Game } from "../../src/game/game.js";

// A raise of four kubbs by hand for Team A (Team B the computer).
const RAISE = fs.readFileSync("tests/fixtures/snap-raise.json", "utf8");
const sources = bundleLua(JSON.parse(RAISE).engine.match);

async function gameAs(local, mayAct, snap = RAISE, lua = sources) {
  const engine = await Engine.create({ sources: lua });
  engine.call("useTune", { name: "pointer" });
  engine.restore(snap);
  const g = Object.create(Game.prototype);
  Object.assign(g, {
    engine,
    mode: "match",
    seat: { sides: [local], mayAct: () => mayAct },
    _localSide: local,
    sideKey: null,
    W: 844,
    H: 390,
    L: { safe: { top: 0, right: 0, bottom: 0, left: 0 } },
  });
  return g;
}

test("a stand-in's raise for the other side is seen from that side; a watcher keeps its own", async () => {
  // Team B's browser raising Team A's kubbs for it
  const host = await gameAs("B", true);
  const n = host.engine.need();
  assert.equal(n.kind, "raise");
  assert.equal(n.side, "A");
  host.applySideView(n, { refetch: false });
  const v = host.engine.view();
  assert.equal(v.need.frame, "A", "the raiser's frame");
  assert.equal(v.need.camera?.kind, "raise", "the held raise camera");
  // Team B's browser only watching the raise: its own side
  const watcher = await gameAs("B", false);
  watcher.applySideView(watcher.engine.need(), { refetch: false });
  assert.equal(watcher.engine.view().need.frame, "B");
  // and Team A's own browser: its own side, as before
  const own = await gameAs("A", true);
  own.applySideView(own.engine.need(), { refetch: false });
  assert.equal(own.engine.view().need.frame, "A");
});

test("the thrower's view turns around the group and keeps both legal end identities", async () => {
  const g = await gameAs("A", true);
  g.applySideView(g.engine.need(), { refetch: false });
  g.need = g.engine.view().need;
  const before = g.raiseNeed();
  const state = g.engine.hash();
  g.turnRaiseView();
  const after = g.raiseNeed();
  assert.deepEqual(
    after.ends.map((e) => e.which),
    before.ends.map((e) => e.which),
  );
  assert.equal(after.frame, "B");
  assert.equal(after.camera.kind, "end");
  assert.deepEqual(after.camera, g.engine.view().need.camera);
  assert.deepEqual(g.engine.hash(), state);
  g.turnRaiseView();
  assert.deepEqual(g.raiseNeed(), before);
});

test("a stand-in puts a mode's kubb down from that side's end; a watcher keeps its own", async () => {
  const { place } = JSON.parse(
    fs.readFileSync("tests/fixtures/baseball-place-4.1.json", "utf8"),
  );
  const lua = devCarried()("4.1").sources;
  const seen = async (local, mayAct) => {
    const g = await gameAs(local, mayAct, place, lua);
    g.applySideView(g.engine.need(), { refetch: false });
    const { variant } = g.engine.view().need;
    return [variant.frame, variant.place.at.y];
  };
  // Team A places; the camera stands over the baseline at y 0
  assert.deepEqual(await seen("B", true), ["A", 0]);
  assert.deepEqual(await seen("A", true), ["A", 0]);
  assert.deepEqual(await seen("B", false), ["B", 8]);
});
