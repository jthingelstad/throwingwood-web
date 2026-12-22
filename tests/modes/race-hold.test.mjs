// What holds a race's clock (Game.raceHold, racePause): the menu or a sheet over it, and
// the page being away; and that a shared pitch's race is never held.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";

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
