// Who may open a mode's page (src/modes/door.ts): everybody, signed in or not. A paused
// mode or one this page has not is a plain card, and nothing of the mode is loaded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOOR_WORDS, doorTo, openDoor } from "../../src/modes/door.ts";
import { modeIds } from "../../src/modes/index.ts";

const [id] = modeIds();

function page(more = {}) {
  const shown = [];
  const loaded = [];
  return {
    shown,
    loaded,
    env: {
      cards: { notice: (c) => shown.push(c) },
      home: () => {},
      load: async (v) => (loaded.push(v), { id: v }),
      ...more,
    },
  };
}

test("every mode this page plays opens, and nobody is asked who they are", async () => {
  for (const mode of modeIds()) {
    assert.equal(doorTo(mode), "open");
    const p = page();
    assert.deepEqual(await openDoor(mode, p.env), { id: mode });
    assert.deepEqual(p.shown, []);
  }
});

test("a mode this page has not: a plain line that names none, and nothing is loaded", async () => {
  assert.equal(doorTo("nope"), "soon");
  assert.equal(doorTo("nope", { disabled: true, returning: true }), "soon");
  const p = page({ engine: false });
  openDoor(id, p.env);
  await null;
  assert.equal(p.shown[0].text, DOOR_WORDS.soon);
  assert.doesNotMatch(
    JSON.stringify(DOOR_WORDS),
    /baseball|power|account|sign in/i,
  );
  assert.deepEqual(p.loaded, []);
});

test("a paused mode: nothing new opens, what was begun before still does", async () => {
  const p = page({ disabled: () => true });
  openDoor(id, p.env);
  await null;
  assert.equal(p.shown[0].test, "mode-disabled");
  assert.equal(p.shown[0].title, "This mode is currently unavailable.");
  assert.deepEqual(p.loaded, []);
  // a game kept on this device, or a pitch's link
  const link = page({ disabled: () => true, returning: () => true });
  assert.deepEqual(await openDoor(id, link.env), { id });
  assert.deepEqual(link.shown, []);
});
