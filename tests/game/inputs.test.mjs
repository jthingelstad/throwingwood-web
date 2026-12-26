import test from "node:test";
import assert from "node:assert/strict";
import {
  controllerReader,
  glyph,
  familyOf,
  sampleTime,
  menuKeys,
  keyRows,
  keysFor,
  keyIs,
  keyNamed,
} from "../../src/game/inputs.ts";
import { latencyCheck, latencyResult } from "../../src/game/latency.ts";
import { beginDescent, powerTap, timedRelease } from "../../src/game/timed.ts";
import { stepTarget } from "../../src/game/target-step.ts";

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
    [2, "moves", null],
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

test("X closes a mode's tray, and the sticks and A move about in it", () => {
  const { pad, read } = device();
  pad.buttons[2].pressed = true;
  assert.deepEqual(read("moves").actions, ["moves"]);
  assert.equal(read("moves"), null, "held, it does not close and open again");
  pad.buttons[2].pressed = false;
  read("moves");
  pad.axes = [0, 1, 0, 0];
  assert.deepEqual(read("moves").actions, ["down"]);
  pad.axes = [];
  pad.buttons[0].pressed = true;
  assert.deepEqual(read("moves").actions, ["select"]);
});

test("positions keep their own legends", () => {
  for (const [name, a, b, y, x] of [
    ["Xbox One", "A", "B", "Y", "X"],
    ["DualSense", "×", "○", "△", "□"],
    ["054c:0ce6", "×", "○", "△", "□"],
    ["Switch Pro", "B", "A", "X", "Y"],
    ["Other", "●", "▶", "▲", "■"],
  ]) {
    const family = familyOf(name);
    assert.deepEqual(
      ["select", "back", "view", "moves"].map((k) => glyph(family, k)),
      [a, b, y, x],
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

// INPUTS.md "The actions" (the workstream's private repo, decided 2026-12-19), its
// "Mouse and keyboard" column, and its "Web keys" (decided 2026-12-21), as written
// there, by KeyboardEvent.code. Each action must have exactly these keys in keyRows: a
// change to either is a change to both.
const INPUTS_KEYS = {
  throw: ["Space", "Enter"], // Space or Enter (and a left click on the pitch)
  aim: ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"], // arrows
  stand: ["KeyW", "KeyA", "KeyS", "KeyD"], // W A S D
  arc: ["KeyR", "KeyF"], // R and F (arc)
  side: ["KeyQ", "KeyE"], // Q and E (side)
  skip: ["Space"],
  back: ["Escape"],
  menu: ["Escape"],
  view: ["KeyV"],
  focus: ["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"], // Tab, arrows
  select: ["Enter", "Space"],
  next: ["PageDown"],
  previous: ["PageUp"],
};
// "Web keys": the web's, and Send the desktop's too
const WEB_KEYS = {
  planHold: ["ShiftLeft", "ShiftRight", "KeyB"], // Shift or B, held
  first: ["Home"],
  last: ["End"],
  submit: ["Enter"], // web and desktop
  pause: ["Space"],
  camera: [
    ...["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"], // arrows turn and tilt
    ...["KeyW", "KeyS", "KeyA", "KeyD"], // W A S D move
    ...["Equal", "NumpadAdd", "Minus", "NumpadSubtract"], // + and -
    ...["Digit0", "Numpad0", "Home"], // 0 or Home
  ],
  // "Power Kubb's keys"
  moves: ["KeyP"],
  pickMove: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Digit${n}`), // 1 to 8
};
const NOT_ONLY_WEB = new Set(["submit"]);
// INPUTS.md's actions as keyRows splits them (one row a direction).
const ROWS_OF = {
  aim: ["aimLeft", "aimRight", "aimUp", "aimDown"],
  stand: ["standLeft", "standRight", "standUp", "standDown"],
  arc: ["arcUp", "arcDown"],
  side: ["sideLeft", "sideRight"],
  focus: ["focus", "up", "down", "left", "right"],
  camera: [
    "cameraLeft",
    "cameraRight",
    "cameraUp",
    "cameraDown",
    "cameraAhead",
    "cameraBack",
    "cameraWest",
    "cameraEast",
    "cameraIn",
    "cameraOut",
    "cameraReset",
  ],
};

test("every action has the keys INPUTS.md gives it, and only those", () => {
  const only = (a) => keyRows.find(([r]) => r === a)[2];
  for (const [action, keys] of Object.entries({
    ...INPUTS_KEYS,
    ...WEB_KEYS,
  })) {
    const rows = ROWS_OF[action] ?? [action];
    const got = rows.flatMap((a) => keysFor(a));
    assert.deepEqual([...got].sort(), [...keys].sort(), action);
    // the table's actions are every client's; a web key is the web's alone, but Send
    const want =
      action in WEB_KEYS && !NOT_ONLY_WEB.has(action) ? ["web"] : null;
    for (const a of rows) assert.deepEqual(only(a), want, a);
  }
  // every row is one INPUTS.md lists
  const listed = new Set(
    Object.keys({ ...INPUTS_KEYS, ...WEB_KEYS }).flatMap(
      (a) => ROWS_OF[a] ?? [a],
    ),
  );
  for (const [action] of keyRows) assert.ok(listed.has(action), action);
});

test("the key table: one row an action, codes only, the helpers read it", () => {
  const actions = keyRows.map(([a]) => a);
  assert.equal(new Set(actions).size, actions.length, "an action once");
  for (const [, keys] of keyRows)
    for (const code of keys) assert.match(code, /^[A-Z][A-Za-z0-9]+$/, code);
  assert.throws(() => keysFor("dance"), /no key action/);
  assert.equal(keyIs("throw", { code: "Enter" }), true);
  assert.equal(keyIs("throw", "Space"), true);
  assert.equal(keyIs("view", { code: "KeyB" }), false);
  // by name: Space is " ", and a code's name is itself
  assert.equal(keyNamed("select", { key: " " }), true);
  assert.equal(keyNamed("back", { key: "Escape" }), true);
  assert.equal(keyNamed("submit", { key: " " }), false);
  // the menu's keys are the table's, as they were written before it
  assert.deepEqual(menuKeys, {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    PageUp: "previous",
    PageDown: "next",
    Escape: "back",
    Enter: "select",
    Space: "select",
  });
  // the glyphs a keyboard player sees name the table's keys
  assert.equal(glyph("keys", "view"), "V");
  assert.equal(glyph("keys", "next"), "PgDn");
});

test("no source file names a key the table should hold", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = `${d}/${f}`;
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs|js)$/.test(f)) files.push(p);
    }
  };
  walk("src");
  // a key's name or code: a capital first ("Escape", "KeyV") or a space; the modifiers
  // and a PIN's Backspace are a text field's, not actions
  const named =
    /\b(?:e|ev|event|u)\.(?:key|code) [!=]== "(?!Shift"|Meta"|Backspace")(?:[A-Z]| ")/;
  const found = files.flatMap((p) =>
    readFileSync(p, "utf8")
      .split("\n")
      .map((line, i) => [p, i + 1, line])
      .filter(([, , line]) => named.test(line)),
  );
  // Space on a link: the browser opens a link on Enter but not on Space, so the menu
  // lets Space through to it (src/game/game-input.ts)
  const allowed = (p, line) =>
    p === "src/game/game-input.ts" &&
    line.includes('e.code === "Space" && e.target.matches("a")');
  assert.deepEqual(
    found
      .filter(([p, , line]) => !allowed(p, line))
      .map(([p, n]) => `${p}:${n}`),
    [],
  );
});
