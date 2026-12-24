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
  assert.equal(doorTo(id, { signedIn: true, profile: false }), "no-card");
  assert.equal(doorTo(id, { signedIn: false, profile: false }), "signed-out");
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

test("a friend's link says who asks and to which game, and that it takes an account", async () => {
  const ask = async (invite) => {
    const p = page({ signedIn: false, signIn: async () => false, invite });
    openDoor(id, p.env);
    await new Promise((r) => setTimeout(r));
    return p.shown[0].text;
  };
  const free = "You need a free account to play together.";
  assert.equal(
    await ask(async () => ({ name: "Hazel Pine", mode: "Power Kubb" })),
    `Hazel Pine invites you to Power Kubb. ${free}`,
  );
  // not known, or the api away: the card still comes up
  assert.equal(await ask(async () => null), free);
  assert.equal(await ask(async () => ({ name: null, mode: "x" })), free);
  assert.equal(await ask(() => Promise.reject(new Error("away"))), free);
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

test("a new player at a friend's link: signs in, makes a profile and goes in", async () => {
  const me = { profile: false, makes: [false, true] };
  const p = page({
    signedIn: false,
    signIn: async (who) => (who.signedIn = true),
    returning: () => true,
    profile: () => me.profile,
    makeProfile: async () => (me.profile = me.makes.shift()),
  });
  const opened = openDoor(id, p.env);
  await null;
  await p.shown[0].actions[0][1]();
  // the editor came up by itself, and was closed: the card says what is missing
  await new Promise((r) => setTimeout(r));
  const card = p.shown.at(-1);
  assert.equal(card.test, "mode-no-card");
  assert.equal(card.text, DOOR_WORDS.noCardText);
  assert.deepEqual(p.loaded, []);
  assert.equal(card.actions[0][0], DOOR_WORDS.makeCard);
  await card.actions[0][1]();
  assert.deepEqual(await opened, { id });
});

test("a game on this device needs no profile", async () => {
  const p = page({ offline: () => true, profile: () => false });
  assert.deepEqual(await openDoor(id, p.env), { id });
});
