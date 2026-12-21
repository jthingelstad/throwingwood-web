// Who may open a mode's page (src/modes/door.js): an account that has the mode; anybody
// else reads a plain card, and nothing of the mode is loaded for them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOOR_WORDS, doorTo, openDoor } from "../../src/modes/door.js";
import { modeIds } from "../../src/modes/index.js";

const [id] = modeIds();
const has = { modes: [id] };

test("only an account that has the mode goes in", () => {
  assert.equal(doorTo(id, { account: has, signedIn: true }), "open");
  assert.equal(doorTo(id, { account: {}, signedIn: true }), "closed");
  assert.equal(
    doorTo("nope", { account: { modes: ["nope"] }, signedIn: true }),
    "closed",
  );
  assert.equal(doorTo(id, { account: {}, signedIn: false }), "signed-out");
  assert.equal(doorTo(id, { account: {}, signedIn: null }), "away");
  assert.equal(
    doorTo(id, { account: has, signedIn: true, engine: false }),
    "soon",
  );
  assert.equal(
    doorTo(id, { account: {}, signedIn: true, engine: false }),
    "closed",
  );
});

function page({ account = {}, signedIn = true, signIn = null } = {}) {
  const shown = [];
  const loaded = [];
  const me = { account, signedIn };
  return {
    me,
    shown,
    loaded,
    env: {
      account: () => me.account,
      signedIn: () => me.signedIn,
      signIn: signIn && (() => signIn(me)),
      cards: { notice: (c) => shown.push(c), close: () => shown.push(null) },
      home: () => {},
      reload: () => {},
      load: async (v) => (loaded.push(v), { id: v }),
    },
  };
}

test("closed: a plain line that names no mode, and nothing is loaded", async () => {
  const p = page();
  openDoor(id, p.env);
  await null;
  assert.equal(p.shown[0].text, DOOR_WORDS.closed);
  assert.doesNotMatch(JSON.stringify(DOOR_WORDS), /baseball|power/i);
  assert.deepEqual(p.loaded, []);
});

test("signed out: signing in with the mode opens it", async () => {
  const p = page({
    signedIn: false,
    signIn: async (me) => {
      me.account = has;
      return (me.signedIn = true);
    },
  });
  const opened = openDoor(id, p.env);
  await null;
  const [label, go] = p.shown[0].actions[0];
  assert.equal(label, DOOR_WORDS.signIn);
  await go();
  assert.deepEqual(await opened, { id });
  assert.deepEqual(p.loaded, [id]);
});
