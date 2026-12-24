// Who may open a mode's page (src/modes/door.js): anybody for a game on this device, a
// signed-in player for a shared pitch. A paused mode or one this page has not is a plain
// card, and nothing of the mode is loaded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOOR_WORDS, doorTo, openDoor } from "../../src/modes/door.js";
import { modeIds } from "../../src/modes/index.js";

const [id] = modeIds();

test("a signed-in player goes in, whatever their account lists", () => {
  assert.equal(doorTo(id, { signedIn: true }), "open");
  assert.equal(doorTo(id, { signedIn: false }), "signed-out");
  assert.equal(doorTo(id, { signedIn: null }), "away");
  for (const signedIn of [true, false, null]) {
    assert.equal(doorTo("nope", { signedIn }), "soon");
    assert.equal(doorTo(id, { signedIn, engine: false }), "soon");
  }
});

function page({ signedIn = true, signIn = null, ...more } = {}) {
  const shown = [];
  const loaded = [];
  const me = { signedIn };
  return {
    me,
    shown,
    loaded,
    env: {
      signedIn: () => me.signedIn,
      signIn: signIn && (() => signIn(me)),
      cards: { notice: (c) => shown.push(c), close: () => shown.push(null) },
      home: () => {},
      reload: () => {},
      load: async (v) => (loaded.push(v), { id: v }),
      ...more,
    },
  };
}

test("a mode this page has not: a plain line that names none, and nothing is loaded", async () => {
  const p = page({ engine: false });
  openDoor(id, p.env);
  await null;
  assert.equal(p.shown[0].text, DOOR_WORDS.soon);
  assert.doesNotMatch(
    JSON.stringify(DOOR_WORDS),
    /baseball|power|your account does/i,
  );
  assert.deepEqual(p.loaded, []);
});

test("a guest: a game on this device opens, a shared pitch asks to sign in", async () => {
  const solo = page({ signedIn: false, offline: () => true });
  assert.deepEqual(await openDoor(id, solo.env), { id });
  assert.deepEqual(solo.shown, []);
  const p = page({
    signedIn: false,
    signIn: async (me) => (me.signedIn = true),
  });
  const opened = openDoor(id, p.env);
  await null;
  assert.equal(p.shown[0].title, "Sign in to play with a friend.");
  assert.equal(p.shown[0].text, null);
  const [label, go] = p.shown[0].actions[0];
  assert.equal(label, DOOR_WORDS.signIn);
  await go();
  assert.deepEqual(await opened, { id });
  assert.deepEqual(p.loaded, [id]);
});

test("a paused mode: nothing new opens, a link to its pitch still does for a signed-in player", async () => {
  const p = page({ disabled: () => true });
  openDoor(id, p.env);
  await null;
  assert.equal(p.shown[0].test, "mode-disabled");
  assert.equal(p.shown[0].title, "This mode is currently unavailable.");
  assert.deepEqual(p.loaded, []);
  const link = page({ disabled: () => true, returning: () => true });
  assert.deepEqual(await openDoor(id, link.env), { id });
});
