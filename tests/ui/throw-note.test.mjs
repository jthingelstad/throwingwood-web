// The note under Throw in MENU and Settings (src/game/throw-level.ts throwNote): what the
// levels do, when a pick takes hold, or why there is none to make.
import { test } from "node:test";
import assert from "node:assert/strict";
import { throwNext, throwNote } from "../../src/game/throw-level.ts";

const WHAT = "Easy swings slower. Hard has smaller targets.";

test("during a match on this device a picked throw is the next game's, and the row says so", () => {
  const game = { mode: "match", need: { kind: "throw" } };
  assert.equal(throwNext(game), true);
  assert.equal(throwNote({ throwNext: true }), `${WHAT} From your next game.`);
});

test("anywhere else a pick takes hold at once, and a locked row gives its reason alone", () => {
  assert.equal(throwNext({ mode: "practice", need: { kind: "throw" } }), false);
  assert.equal(throwNext({ mode: "match", need: { kind: "over" } }), false);
  assert.equal(throwNote({ throwNext: false }), WHAT);
  assert.equal(throwNote({}), WHAT);
  assert.equal(
    throwNote({ throwNext: true, throwLocked: "Locked until this game ends." }),
    "Locked until this game ends.",
  );
});
