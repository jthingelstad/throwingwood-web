// What holds a race's clock (Game.raceHold, racePause): the menu or a sheet over it, and
// the page being away; and that a shared pitch's race is never held.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.ts";

const race = (more = {}) =>
  Object.assign(Object.create(Game.prototype), {
    mode: "match",
    need: { kind: "throw" },
    modal: 0,
    modeHost: { pace: "race" },
    raceGo: performance.now() - 5000,
    racePausedAt: null,
    cancelSwipe() {},
    ...more,
  });
const held = (g) => (g.raceHold(), g.racePausedAt != null);

test("a sheet over the race holds it, until the last one closes", () => {
  const g = race();
  assert.equal(held(g), false);
  g.modal = 1;
  assert.equal(held(g), true);
  g.modal = 2; // How it plays, from the menu
  assert.equal(held(g), true);
  g.modal = 1;
  assert.equal(held(g), true);
  g.modal = 0;
  assert.equal(held(g), false);
});

test("held for the page and by the menu, it goes on once both have let go", () => {
  const g = race({ modal: 1 });
  held(g);
  assert.equal(g.racePause(), true);
  g.modal = 0;
  assert.equal(held(g), true, "the menu closed: Go on is still asked");
  g.raceBack();
  assert.equal(held(g), false);
  // Go on first, the menu open since
  g.racePause();
  g.modal = 1;
  assert.equal(held(g), true);
  g.raceBack();
  assert.equal(held(g), true);
  g.modal = 0;
  assert.equal(held(g), false);
});

test("a shared pitch's race runs on under a sheet", () => {
  const g = race({ modal: 1, raceSince: () => 9000, raceCountdown: 3000 });
  assert.equal(held(g), false);
  assert.equal(g.raceNow(), 6000);
});

test("a shared race is not held before the server has answered its start", () => {
  const g = race({ modal: 1, raceSince: () => null });
  assert.equal(held(g), false, "a sheet");
  assert.equal(g.racePause(), false, "another app");
  assert.equal(g.racePausedAt, null);
  assert.equal(g.raceRush(), false);
});

test("a solo resume never rewinds the race behind a later bot throw", () => {
  const lanes = { A: { clock: 1900 }, B: { clock: 8100 }, C: { clock: 7800 } };
  const g = race({
    engine: {
      need: () => ({ variant: { lane: "A", lanes, countdown: 3000 } }),
    },
  });
  g.raceStart(true);
  assert.ok(g.raceNow() >= 8100);
  for (const l of Object.values(lanes)) l.clock = -1;
  g.raceStart(true);
  assert.ok(
    g.raceNow() < 0,
    "reloading the ready screen restores the countdown",
  );
  g.raceSince = () => 12222;
  g.raceStart(true);
  assert.equal(g.raceNow(), 9222);
});
