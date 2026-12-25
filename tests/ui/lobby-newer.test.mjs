// A setting the newest engine has and the next game's engine lacks (docs/ENGINES.md "A
// setting an older pitch lacks"): on a pitch that plays an older engine because a
// player carries only it, the lobby shows each such row as not on this pitch, with the
// reason, and says so under the seats while the document holds it on. Never dropped
// without a word. The older engine here is the newest wrapped to answer one row fewer
// (Throw for first, standing in for Kubb Stacking, engine 3.3), so the test needs no
// second vendored engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { engine } from "../net/room-engine.mjs";
import { addRoomEngine, roomEngineMinor } from "../../src/net/room-engine.ts";
import { newerRows } from "../../src/ui/lobby.ts";
import { LOBBY_TEXT } from "../../src/ui/lobby-words.ts";

const newest = roomEngineMinor();
const [major, minor] = newest.split(".").map(Number);
const OLD = `${major}.${minor - 1}`;
// the older engine: the same Lua, a version one minor below, and no Throw for first row
const older = {
  version: `${OLD}.9`,
  call(name, args) {
    const out = engine.call(name, args);
    if (name === "pitch.optionRows" && out?.value?.rows)
      out.value.rows = out.value.rows.filter(([k]) => k !== "togo");
    return out;
  },
};
assert.equal(addRoomEngine(older), OLD);

const rowsOf = (mm) =>
  engine
    .call("pitch.optionRows", { scene: "day" })
    .value.rows.filter(([k]) => mm === newest || k !== "togo");
const doc = (settings) => ({ v: 1, teams: { A: ["a"], B: ["b"] }, settings });

test("a pitch on the newest engine has no setting it lacks", () => {
  assert.deepEqual(
    newerRows(doc({ togo: "on" }), "day", newest, rowsOf(newest)),
    [],
  );
  assert.deepEqual(
    newerRows(doc({ togo: "on" }), "day", undefined, rowsOf(newest)),
    [],
  );
});

test("an older pitch shows the newest's extra row, on while the document holds it on", () => {
  const on = newerRows(doc({ togo: "on" }), "day", OLD, rowsOf(OLD));
  assert.deepEqual(
    on.map(({ k, on }) => [k, on]),
    [["togo", true]],
  );
  const off = newerRows(doc({ togo: "off" }), "day", OLD, rowsOf(OLD));
  assert.deepEqual(
    off.map(({ k, on }) => [k, on]),
    [["togo", false]],
  );
  const none = newerRows(doc(undefined), "day", OLD, rowsOf(OLD));
  assert.equal(none[0].on, false);
});

test("the words: the row, its reason, and the line under the seats", () => {
  assert.equal(LOBBY_TEXT.newerValue, "Not on this pitch");
  assert.equal(
    LOBBY_TEXT.newerNote("3.3"),
    "Needs every player on version 3.3.",
  );
  assert.equal(
    LOBBY_TEXT.newerOff(["Kubb Stacking"]),
    "Kubb Stacking is off for this game: not every player has the newest Throwing Wood.",
  );
  assert.equal(
    LOBBY_TEXT.newerOff(["Kubb Stacking", "Wind"]),
    "Kubb Stacking and Wind are off for this game: not every player has the newest Throwing Wood.",
  );
});
