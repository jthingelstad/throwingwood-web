// RESIGN in the menu (src/ui/menu.ts): offered to whoever still has something to give up,
// also in a menu opened just as the match came in or ended behind it.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "./fake-dom.mjs";

let Menu, menu;
beforeEach(async () => {
  fakeDom();
  globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame ??= () => 0;
  mock.timers.enable({ apis: ["setInterval"] });
  ({ Menu } = await import("../../src/ui/menu.ts"));
});
afterEach(() => {
  menu?.close();
  mock.timers.reset();
});

const opened = (game) => {
  const root = document.createElement("div");
  const none = () => {};
  menu = new Menu(root, { game, howto: none, home: none, resign: none });
  menu.open();
  return () => !!byTest(root, "menu-resign");
};
const race = (mine) => ({
  kind: "throw",
  variant: { lane: "A", lanes: { A: mine, B: {} } },
});

test("a menu already open gains RESIGN as the match starts, and loses it at the end", () => {
  const game = { modal: 0, mode: "lobby", localSide: "A", need: null };
  const offered = opened(game);
  assert.equal(offered(), false);
  game.mode = "match";
  game.need = { kind: "throw" };
  mock.timers.tick(300);
  assert.equal(offered(), true);
  game.need = { kind: "over" };
  mock.timers.tick(300);
  assert.equal(offered(), false);
});

test("in a race nobody who is out or home is offered RESIGN", () => {
  const game = { modal: 0, mode: "match", localSide: "A", need: race({}) };
  const offered = opened(game);
  assert.equal(offered(), true);
  game.need = race({ out: "early" });
  mock.timers.tick(300);
  assert.equal(offered(), false);
  game.need = race({ time: 61.2 });
  mock.timers.tick(300);
  assert.equal(offered(), false);
});
