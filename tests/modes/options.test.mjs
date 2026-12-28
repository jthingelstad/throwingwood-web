// What a player picks before a mode's game (src/modes/options.ts) and what a
// pitch's document keeps of it (the lobby's: tests/modes/lobby.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "../ui/fake-dom.mjs";
import "../net/room-engine.mjs";
import {
  allOptions,
  optionWords,
  optionsIn,
  pickedOptions,
  withOptions,
} from "../../src/modes/options.ts";

fakeDom();

const innings = {
  id: "innings",
  name: "Innings",
  default: 6,
  choices: [6, 7, 9].map((n) => ({
    value: n,
    label: `${n}`,
    text: `${n} innings`,
  })),
};
const lights = {
  id: "lights",
  name: "Lights",
  default: "day",
  choices: [
    { value: "day", label: "Day", text: "a day game" },
    { value: "night", label: "Night", text: "a night game" },
  ],
};
const options = [innings, lights];

test("the options are the engine's, and an engine from before them has none", () => {
  const engine = (modes) => ({ call: () => ({ modes }) });
  assert.deepEqual(optionsIn(engine([{ id: "one", options }]), "one"), options);
  assert.deepEqual(optionsIn(engine([{ id: "one" }]), "one"), []);
  assert.deepEqual(optionsIn(engine(undefined), "one"), []);
});

test("a default is left out, and what is not offered is the default", () => {
  assert.deepEqual(pickedOptions(options, { innings: 9 }), { innings: 9 });
  assert.deepEqual(pickedOptions(options, { innings: 6, lights: "day" }), {});
  assert.deepEqual(pickedOptions(options, { innings: 10, old: 1 }), {});
  assert.deepEqual(pickedOptions(options, null), {});
  assert.deepEqual(allOptions(options, { innings: 9 }), {
    innings: 9,
    lights: "day",
  });
});

test("only what was picked is said", () => {
  assert.equal(
    withOptions("Final, 9 to 7", options, { innings: 9, lights: "night" }),
    "Final, 9 to 7 · 9 innings · a night game",
  );
  assert.equal(withOptions("Final", options, undefined), "Final");
  assert.deepEqual(optionWords([innings], {}, { all: true }), ["6 innings"]);
});
