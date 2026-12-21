import test from "node:test";
import assert from "node:assert/strict";
import {
  controllerReader,
  glyph,
  familyOf,
  sampleTime,
  menuKeys,
} from "../../src/game/inputs.js";
import { latencyCheck, latencyResult } from "../../src/game/latency.js";
import { beginDescent, powerTap, timedRelease } from "../../src/game/timed.js";
import { stepTarget } from "../../src/game/target-step.js";

function device() {
  let now = 1000,
    polls = 0;
  const pad = {
    connected: true,
    index: 1,
    mapping: "standard",
    id: "Xbox",
    timestamp: 987,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
    axes: [0, 0, 0, 0],
  };
  const read = controllerReader(
    {
      getGamepads() {
        polls++;
        return [null, pad];
      },
    },
    () => now,
  );
  return { pad, read, at: (t) => (now = t), polls: () => polls };
}

test("standard positions, edges, neutral sticks and menu repeat", () => {
  for (const [button, pitch, menu] of [
    [0, "throw", "select"],
    [1, "back", "back"],
    [3, "view", null],
    [4, "targetLeft", "previous"],
    [5, "targetRight", "next"],
    [7, "trigger", "trigger"],
    [9, "menu", "menu"],
    [12, "arc", "up"],
    [13, "side", "down"],
    [14, "lower", "left"],
    [15, "higher", "right"],
  ]) {
    const { pad, read, at, polls } = device();
    pad.buttons[button].pressed = true;
    assert.deepEqual(read(false).actions, [pitch]);
    assert.equal(read(true), null);
    pad.buttons[button].pressed = false;
    read(true);
    pad.buttons[button].pressed = true;
    assert.equal(read(true)?.actions[0] ?? null, menu);
    at(1450);
    assert.equal(
      read(true)?.actions[0] ?? null,
      button >= 12 && button <= 15 ? menu : null,
    );
    assert.equal(polls(), 5);
  }
  const { pad, read } = device();
  pad.axes = [0.05, -0.1, 0.03, 0.1];
  assert.equal(read(false), null);
  pad.axes = [-1, 0, 0, -1];
  assert.equal(read(false).aim.dx, -1);
  assert.equal(read(false).stand.dy, 1);
  assert.deepEqual(read(true).actions, ["left"]);
  pad.mapping = "";
  assert.equal(read(false), null);
  pad.mapping = "standard";
  pad.buttons[0].pressed = true;
  pad.axes = [];
  assert.equal(read(false, true), null);
  assert.equal(read(false), null);
  pad.connected = false;
  assert.equal(read(false), null);
  assert.equal(
    controllerReader({
      getGamepads() {
        throw Error("blocked");
      },
    })(),
    null,
  );
});

test("positions keep their own legends", () => {
  for (const [name, a, b, y] of [
    ["Xbox One", "A", "B", "Y"],
    ["DualSense", "×", "○", "△"],
    ["054c:0ce6", "×", "○", "△"],
    ["Switch Pro", "B", "A", "X"],
    ["Other", "●", "▶", "▲"],
  ]) {
    const family = familyOf(name);
    assert.deepEqual(
      ["select", "back", "view"].map((k) => glyph(family, k)),
      [a, b, y],
    );
  }
  assert.equal(menuKeys.PageUp, "previous");
  assert.equal(menuKeys.PageDown, "next");
});

test("a late poll cannot move an on-time Hard release off the mark", () => {
  const { pad, read, at } = device();
  const stroke = beginDescent(0, "hard");
  powerTap(stroke, 1);
  pad.buttons[0].pressed = true;
  pad.timestamp = 1375;
  at(1397);
  assert.equal(timedRelease(stroke, read(false).time / 1000).stop, 60);
  for (const t of [undefined, NaN, 0, -1, 1760000000000, 1200, 100])
    assert.equal(sampleTime(t, 10, 1100.1), 1100.1);
  assert.equal(sampleTime(999, 999, 1025), 1025);
});

test("the eight sweeps count each mark once, including late taps", () => {
  const check = latencyCheck(300);
  assert.equal(check.at(1299).arm, null);
  assert.equal(check.at(1300).arm, -60);
  assert.equal(check.at(1900).arm, 180);
  assert.equal(check.click(1199), false);
  for (let i = 0; i < 8; i++) {
    const mark = 1600 + i * 1500;
    assert.equal(check.at(mark).arm, 60);
    assert.equal(
      check.click(mark + [300, -100, 30, 20, 40, 32, 36, 400][i]),
      true,
    );
    assert.equal(check.click(mark), false);
  }
  assert.equal(check.at(12500).done, false);
  assert.equal(check.at(12501).done, true);
  assert.deepEqual(check.result(), { correction: 34, wide: false });
  assert.equal(latencyResult([1, 2, 3, 4, 5]), null);
  assert.equal(latencyResult([-9, -4, -4, -3, 1, 2]).correction, 0);
  assert.deepEqual(latencyResult([80, 160, 275, 290, 350, 400]), {
    correction: 250,
    wide: true,
  });
});

test("shoulders order standing targets in screen space and wrap, inkasts step across", () => {
  const items = [
    { x: -1, y: 8, kind: "kubb" },
    { x: 1, y: 8, kind: "kubb" },
    { x: 0.2, y: 8, kind: "kubb", toppled: true },
    { x: 0, y: 4, kind: "king" },
    { x: 0.1, y: 0, kind: "kubb" },
  ];
  const state = {
    items,
    aim: { marker: { x: 0, y: 7 } },
    screenOf: (p) => ({ x: -p.x }),
  };
  assert.deepEqual(stepTarget(state, 1), [-1, 8, true]);
  state.aim.marker = items[0];
  assert.deepEqual(stepTarget(state, 1), [1, 8, true]);
  assert.deepEqual(stepTarget({ ...state, kingShot: true }, 1), [0, 4, true]);
  state.aim.projectile = "kubb";
  assert.deepEqual(stepTarget(state, -1), [-0.5, 8, false]);
});

test("a trigger held across focus loss stays quiet and a penalty uses the aim stick", () => {
  const { pad, read, at } = device();
  pad.buttons[7].pressed = true;
  assert.deepEqual(read(false).actions, ["trigger"]);
  assert.equal(read(true, true), null);
  at(2100);
  assert.equal(read(true), null);
  assert.equal(read(false), null);
  pad.buttons[7].pressed = false;
  read(false);
  pad.buttons[7].pressed = true;
  assert.deepEqual(read(false).actions, ["trigger"]);
  pad.buttons[7].pressed = false;
  pad.axes = [1, 0, -1, 0];
  const penalty = read("punish");
  assert.equal(penalty.aim.dx, 1);
  assert.equal(penalty.stand, undefined);
  assert.deepEqual(penalty.actions, []);
  assert.deepEqual(read(true).actions, ["right"]);
  at(2440);
  assert.deepEqual(read(true).actions, ["right"]);
  assert.equal(menuKeys.PageUp, "previous");
  assert.equal(menuKeys.PageDown, "next");
});
