// INPUTS.md. Standard positions, independent of the letters on the plastic.
// A down edge means one action in the current context. Holding a throw through
// a screen change must never select or throw a second time.
export const controls = [
  // button, pitch, menu, Xbox, PlayStation, Switch, plain
  [0, "throw", "select", "A", "×", "B", "●"],
  [1, "back", "back", "B", "○", "A", "▶"],
  [3, "view", null, "Y", "△", "X", "▲"],
  [4, "targetLeft", "previous", "LB", "L1", "L", "L"],
  [5, "targetRight", "next", "RB", "R1", "R", "R"],
  [7, "trigger", "trigger", "RT", "R2", "ZR", "RT"],
  [9, "menu", "menu", "☰", "☰", "+", "☰"],
  [12, "arc", "up", "↑"],
  [13, "side", "down", "↓"],
  [14, "lower", "left", "←"],
  [15, "higher", "right", "→"],
  ["leftStick", "aim", "focus", "LS", "L", "L", "L"],
  ["rightStick", "stand", null, "RS", "R", "R", "R"],
];

// The keyboard's column of INPUTS.md "The actions": each action and the keys that do it,
// by KeyboardEvent.code (the key's place, whatever letter the layout prints on it). The
// third field says whether INPUTS.md lists the key; false marks one the web has that it
// does not (contract/README.md "Platform checks"). contract/platforms.json
// carries this table for the Apple and Kotlin keyboard maps.
export const keyRows = [
  // action, keys, in INPUTS.md
  ["throw", ["Space", "Enter"], true],
  ["aimLeft", ["ArrowLeft"], true],
  ["aimRight", ["ArrowRight"], true],
  ["aimUp", ["ArrowUp"], true],
  ["aimDown", ["ArrowDown"], true],
  ["standLeft", ["KeyA"], true],
  ["standRight", ["KeyD"], true],
  ["standUp", ["KeyW"], true],
  ["standDown", ["KeyS"], true],
  ["arcUp", ["KeyR"], true],
  ["arcDown", ["KeyF"], true],
  ["sideLeft", ["KeyQ"], true],
  ["sideRight", ["KeyE"], true],
  ["planHold", ["ShiftLeft", "ShiftRight", "KeyB"], false],
  ["skip", ["Space"], true],
  ["back", ["Escape"], true],
  ["menu", ["Escape"], true],
  ["view", ["KeyV"], true],
  ["focus", ["Tab"], true],
  ["up", ["ArrowUp"], true],
  ["down", ["ArrowDown"], true],
  ["left", ["ArrowLeft"], true],
  ["right", ["ArrowRight"], true],
  ["select", ["Enter", "Space"], true],
  ["next", ["PageDown"], true],
  ["previous", ["PageUp"], true],
  ["first", ["Home"], false],
  ["last", ["End"], false],
  ["submit", ["Enter"], false],
  ["pause", ["Space"], false],
  // a watcher's free camera (docs/OBSERVER.md, src/game/free-camera.js)
  ["cameraLeft", ["ArrowLeft"], false],
  ["cameraRight", ["ArrowRight"], false],
  ["cameraUp", ["ArrowUp"], false],
  ["cameraDown", ["ArrowDown"], false],
  ["cameraAhead", ["KeyW"], false],
  ["cameraBack", ["KeyS"], false],
  ["cameraWest", ["KeyA"], false],
  ["cameraEast", ["KeyD"], false],
  ["cameraIn", ["Equal", "NumpadAdd"], false],
  ["cameraOut", ["Minus", "NumpadSubtract"], false],
  ["cameraReset", ["Digit0", "Numpad0", "Home"], false],
];

const keyMap = new Map(keyRows.map(([action, keys]) => [action, keys]));

// The keys of an action; an action not in the table is a mistake, not "no keys".
export function keysFor(action) {
  const keys = keyMap.get(action);
  if (!keys) throw new Error(`no key action "${action}"`);
  return keys;
}

// Whether a keyboard event (or a code) is one of the action's keys, by its place.
export function keyIs(action, e) {
  return keysFor(action).includes(typeof e === "string" ? e : e?.code);
}

// The same by KeyboardEvent.key, for a handler that reads what the key means rather
// than where it is. Only for keys whose name is their code, and Space (" "); never for
// letter keys, whose name depends on the layout.
const KEY_NAMES = { Space: " " };
export function keyNamed(action, e) {
  return keysFor(action).some((code) => (KEY_NAMES[code] ?? code) === e?.key);
}

// Moving between buttons (focusLayer, game-input.js): a key's code and its menu action.
export const menuKeys = Object.fromEntries(
  ["up", "down", "left", "right", "previous", "next", "back", "select"].flatMap(
    (action) => keysFor(action).map((code) => [code, action]),
  ),
);

export function familyOf(id) {
  if (
    /playstation|dualshock|dualsense|sony|054c|wireless controller.*ps[345]/i.test(
      id,
    )
  )
    return "ps";
  if (/nintendo|switch|joy-con|057e/i.test(id)) return "switch";
  if (/xbox|xinput|microsoft|045e/i.test(id)) return "xbox";
  return "plain";
}

export function glyph(family, action) {
  if (family === "keys")
    return {
      throw: "Space",
      select: "Enter",
      back: "Esc",
      menu: "Esc",
      view: "V",
      aim: "↔",
      stand: "WASD",
      next: "PgDn",
      previous: "PgUp",
    }[action];
  const row = controls.find(
    ([, play, menu]) => play === action || menu === action,
  );
  return row?.[{ xbox: 3, ps: 4, switch: 5, plain: 6 }[family]] ?? row?.[3];
}

// Gamepad.timestamp is the latest state update, in milliseconds. Some
// devices give zero, a stale sample or a clock with a different origin.
export function sampleTime(stamp, previous, received) {
  return stamp > 0 &&
    Number.isFinite(stamp) &&
    (previous == null || stamp > previous) &&
    stamp <= received &&
    received - stamp < 1000
    ? stamp
    : received;
}

function stick(axes, index) {
  const x = axes[index] || 0,
    y = axes[index + 1] || 0;
  const r = Math.hypot(x, y);
  if (r <= 0.18) return null;
  const scale = Math.min(1, (r - 0.18) / 0.82) / r;
  return { dx: x * scale, dy: -y * scale };
}

function direction({ dx, dy }) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.45) return null;
  return Math.abs(dx) > Math.abs(dy)
    ? dx < 0
      ? "left"
      : "right"
    : dy > 0
      ? "up"
      : "down";
}

const repeats = new Set(["up", "down", "left", "right", "lower", "higher"]);

// Read once per visible frame. Keep scalars, never a live Gamepad object.
// A held direction repeats after a pause. Buttons must come up between taps.
export function controllerReader(
  source = navigator,
  clock = () => performance.now(),
) {
  const states = new Map();
  return function read(menu, muted = false) {
    let pads;
    try {
      pads = source.getGamepads?.();
    } catch {
      return null;
    }
    if (!pads) return null;
    for (const i of states.keys()) if (!pads[i]?.connected) states.delete(i);
    const now = clock();
    let result = null;
    for (const pad of pads) {
      if (!pad?.connected || pad.mapping !== "standard") continue;
      if (typeof menu === "function") menu = menu();
      const prev = states.get(pad.index);
      const held = new Map();
      const sample = {
        family: familyOf(pad.id),
        time: sampleTime(pad.timestamp, prev?.stamp, now),
        actions: [],
      };
      for (const [button, play, focus] of controls) {
        let action = menu ? focus : play;
        if (typeof button === "string") {
          const axes = stick(pad.axes, button === "leftStick" ? 0 : 2);
          if (!axes) continue;
          if (menu === "punish" && play === "aim") {
            sample.aim = axes;
            continue;
          }
          if (!menu) {
            sample[play] = axes;
            continue;
          }
          if (action !== "focus") continue;
          action = direction(axes);
          if (!action) continue;
        } else if (!pad.buttons[button]?.pressed) continue;
        const key = typeof button === "string" ? action : button;
        const repeat = prev?.held.get(key);
        const fire = repeat == null || (repeat <= now && repeats.has(action));
        held.set(
          key,
          muted ? Infinity : fire ? now + (repeat == null ? 340 : 110) : repeat,
        );
        if (action && fire && !sample.actions.includes(action))
          sample.actions.push(action);
      }
      states.set(pad.index, { held, stamp: pad.timestamp });
      if (
        !muted &&
        (sample.actions.length || sample.aim || sample.stand) &&
        (!result || !result.actions.length)
      )
        result = sample;
    }
    return result;
  };
}
