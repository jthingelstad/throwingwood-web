// Kubb Stacking (engine 3.3.0, Jamie 2026-12-20): a match option, off by default, on the
// solo card, the Backyard sheet and a pitch's lobby, with Jamie's words as its note. Held
// here: the newest engine offers the row, the card starts Off, the words, the game line,
// and that a match started with it on is a stacking match (its game file says so).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.ts";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { SOLO_DEFAULTS, ROW_ORDER } from "../../src/ui/cards.ts";
import { LOBBY_TEXT, gameLine } from "../../src/ui/lobby-words.ts";
import { engine } from "../net/room-engine.mjs";
import { setOptions, optionsOf, optionRows } from "../../src/net/lobby.ts";

const JAMIE =
  "When thrown kubbs touch in the opposing half, stand them together as a stack where they landed, making them easier to knock down.";

let sources;
before(() => {
  sources = bundleLua();
});

test("the newest engine's card has Kubb Stacking after Throw for first, Off by default", () => {
  assert.ok(engine);
  const rows = optionRows("day").rows;
  const keys = rows.map(([k]) => k);
  assert.ok(keys.includes("stacking"));
  assert.equal(keys.indexOf("stacking"), keys.indexOf("togo") + 1);
  assert.equal(SOLO_DEFAULTS.stacking, "off");
  assert.ok(ROW_ORDER.includes("stacking"));
});

test("the words: Jamie's sentence, and the game line names it only when on", () => {
  assert.equal(LOBBY_TEXT.rows.stacking, "Kubb Stacking");
  assert.equal(LOBBY_TEXT.notes.stacking.on, JAMIE);
  assert.equal(LOBBY_TEXT.notes.stacking.off, JAMIE);
  assert.match(gameLine({ opening: "2-4-6", stacking: "on" }), /kubb stacking/);
  assert.doesNotMatch(
    gameLine({ opening: "2-4-6", stacking: "off" }),
    /stacking/,
  );
});

test("a pitch keeps it at the document's top level, where a 3.2 engine's write keeps it", () => {
  const doc = { v: 1, teams: { A: ["a"], B: ["b"] } };
  const on = setOptions(doc, { stacking: "on" });
  assert.equal(on.stacking, "on");
  assert.equal(on.settings, undefined);
  assert.equal(optionsOf(on).stacking, "on");
  assert.equal(optionsOf(doc).stacking, "off");
});

test("a match started with it on is a stacking match; off, the match it always was", async () => {
  const teams = {
    A: { name: "Mighty Maple", players: [{ name: "Mighty Maple" }] },
    B: { name: "Lucky Larch", players: [{ name: "Lucky Larch" }] },
  };
  const start = { year: 2026, month: 12, day: 20, hour: 10, min: 0 };
  const on = await Engine.create({ sources });
  on.newMatch({ seed: 5, start, teams, cpu: "B", stacking: true });
  assert.match(on.snapshot(), /"stacking":true/);
  const off = await Engine.create({ sources });
  off.newMatch({ seed: 5, start, teams, cpu: "B" });
  assert.doesNotMatch(off.snapshot(), /stacking/);
});
