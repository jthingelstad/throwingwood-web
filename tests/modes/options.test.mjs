// What a player picks before a mode's game (src/modes/options.js) and a pitch's card of
// them (src/modes/lobby.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "../ui/fake-dom.mjs";
import "../net/room-engine.mjs";
import {
  allOptions,
  optionWords,
  optionsIn,
  pickedOptions,
  withOptions,
} from "../../src/modes/options.js";

fakeDom();
const { ModeLobby } = await import("../../src/modes/lobby.js");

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

test("on a pitch the host picks while they wait, and anybody else is told", () => {
  const picked = [];
  const lobby = new ModeLobby(
    { show() {} },
    { name: "One" },
    {
      options: () => [innings],
      pick: (...a) => picked.push(a),
    },
  );
  const say = (you, more) => {
    lobby.update({
      you,
      host: "ann",
      status: "open",
      nameOf: (id) => id,
      doc: { variant: "one", teams: { A: ["ann"], B: [] }, ...more },
    });
    return byTest(lobby.el, "mode-options");
  };
  const buttons = say("ann").all("[data-value]");
  assert.deepEqual(
    buttons.map((b) => b.getAttribute("aria-pressed")),
    ["true", "false", "false"],
  );
  buttons[2].dispatch("click", {});
  assert.deepEqual(picked, [["innings", 9]]);
  const nine = { variantOptions: { innings: 9 } };
  const on = say("ann", nine)
    .all("[data-value]")
    .filter((b) => b.getAttribute("aria-pressed") === "true");
  assert.deepEqual(
    on.map((b) => b.textContent),
    ["9"],
  );
  assert.equal(say("bo", nine).textContent, "9 innings");
  assert.equal(say("bo").textContent, "6 innings");
  // both are here: the game is about to start
  const full = { ...nine, teams: { A: ["ann"], B: ["bo"] } };
  assert.equal(say("ann", full).textContent, "9 innings");
});

test("a pitch whose mode is paused says that alone: no game about to start, no START", () => {
  const lobby = new ModeLobby({ show() {} }, { name: "One" }, {});
  const draw = () =>
    lobby.update({
      you: "ann",
      host: "ann",
      status: "open",
      stuck: true,
      nameOf: (id) => id,
      doc: { variant: "one", teams: { A: ["ann"], B: ["bo"] } },
    });
  draw();
  assert.equal(lobby.title.textContent, "Here we go");
  lobby.shut("This mode is currently unavailable.");
  // and still after the lobby is drawn again
  draw();
  assert.equal(lobby.title.textContent, "This mode is currently unavailable.");
  assert.equal(lobby.line.textContent, "");
  assert.equal(lobby.startBtn.hidden, true);
  assert.equal(lobby.note.hidden, true);
});
