// A signed-in player on a pitch is their card's name (Jamie, 2026-12-10: "All account
// holders use their username"): the lobby, the player sheet, the welcome and the crowd
// show a member with a card by its name (Pitch.cardNameOf), never a classic stand-in
// their me.name carries; the lineup START takes is named by the cards
// (pitch-names.ts withCardNames); and this page's own card name follows Settings (a
// profile made, saved or signed out of: Pitch.profileChanged, Codex on #395) and a card
// that came after the join's wait (Pitch.cardCame).
import { test } from "node:test";
import assert from "node:assert/strict";
import { engine } from "./room-engine.mjs";
import { Pitch } from "../../src/net/pitch.ts";
import { Names } from "../../src/game/names.ts";
import { checkedLineup, withCardNames } from "../../src/net/pitch-names.ts";
import { setProfile } from "../../src/game/profile.ts";

const names = new Names(engine);
const token = (name) =>
  `tw1.${Buffer.from(JSON.stringify({ v: 1, name, king: "day-baton" })).toString("base64url")}.mac`;
const card = (name) => ({ name, king: "day-baton", signedIn: true });

function pitchWith(members, { renew = null } = {}) {
  const p = Object.create(Pitch.prototype);
  p.names = names;
  p.game = { engine };
  p.mode = "lobby";
  p.renderLobby = () => {};
  p.room = {
    status: "open",
    members,
    doc: null,
    you: members[0]?.id ?? null,
    rejoined: 0,
    rejoin() {
      this.rejoined++;
    },
    setMe() {},
  };
  const seen = { lobby: [], welcome: [] };
  p.lobby = { setProfile: (n) => seen.lobby.push(n) };
  p.welcome = { setProfile: (n) => seen.welcome.push(n) };
  p.cardKeep = {
    get: () => null,
    ensure: async () => null,
    renew: async () => renew,
  };
  return { p, seen };
}

test("a member with a card is shown by its name, typed or made; a guest by their checked me.name", () => {
  const classic = names.classic("player", "Grandma Jo");
  const { p } = pitchWith([
    { id: "m1", me: { name: classic }, card: card("Grandma Jo") },
    { id: "m2", me: { name: "Lucky Larch" } },
    { id: "m3", me: { name: "Lucky Larch" }, card: card("Mighty Maple") },
    // a card name the engine would not take: the member's checked name
    { id: "m4", me: { name: "Calm Cedar" }, card: card("x") },
  ]);
  assert.equal(p.nameOf("m1"), "Grandma Jo", "not the classic stand-in");
  assert.equal(p.nameOf("m2"), "Lucky Larch");
  assert.equal(p.nameOf("m3"), "Mighty Maple");
  assert.equal(p.nameOf("m4"), "Calm Cedar");
  assert.deepEqual(
    [...p.cardNames()],
    [
      ["m1", "Grandma Jo"],
      ["m3", "Mighty Maple"],
    ],
  );
});

test("the lineup START takes names each signed-in player by their card", () => {
  const cards = new Map([["m1", "Grandma Jo"]]);
  const lu = {
    players: {
      A: [{ id: "m1", name: names.classic("player", "Grandma Jo") }],
      B: [
        { id: "m2", name: "Lucky Larch" },
        { id: "cpu:1", name: "Calm Cedar", cpu: true },
      ],
    },
  };
  const named = withCardNames(lu, cards);
  assert.equal(named.players.A[0].name, "Grandma Jo");
  assert.equal(named.players.B[0].name, "Lucky Larch");
  const checked = checkedLineup(named, {
    members: [],
    passing: new Set(),
    passes: (n) => names.passes("player", n),
    fallback: (k) => `Player ${k}`,
    cards,
  });
  assert.equal(
    checked.players.A[0].name,
    "Grandma Jo",
    "a card's typed name stays",
  );
  assert.equal(withCardNames(lu, new Map()), lu);
});

test("a profile saved in Settings mid-pitch: the new card's name in the lobby and the welcome, and the pitch joined again", async () => {
  const { p, seen } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }], {
    renew: token("Grandma Jo"),
  });
  p.cardName = null;
  await p.profileChanged();
  assert.equal(p.cardName, "Grandma Jo");
  assert.equal(p.ownName("Lucky Larch"), "Grandma Jo");
  assert.deepEqual(seen.lobby, ["Grandma Jo"]);
  assert.deepEqual(seen.welcome, ["Grandma Jo"]);
  assert.equal(p.room.rejoined, 1);
});

test("signed out mid-pitch: the guest's row again, and the pitch joined again without a card", async () => {
  const { p, seen } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }], {
    renew: null,
  });
  p.cardName = "Grandma Jo";
  setProfile(null);
  await p.profileChanged();
  assert.equal(p.cardName, null);
  assert.deepEqual(seen.lobby, [null]);
  assert.equal(p.room.rejoined, 1);
});

test("the page's first profile answer naming the card already joined with changes nothing", async () => {
  const { p } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }], {
    renew: token("Grandma Jo"),
  });
  p.cardName = "Grandma Jo";
  p.cardKeep.get = () => token("Grandma Jo");
  setProfile({ card: { name: "Grandma Jo" } });
  await p.profileChanged();
  assert.equal(p.room.rejoined, 0);
  setProfile(null);
});

test("a profile heard while its card is still on its way asks for nothing twice", async () => {
  const { p, seen } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }]);
  const asked = [];
  p.cardName = null;
  p.cardKeep.ensure = async () => token("Grandma Jo");
  p.cardKeep.renew = async () => asked.push("card");
  p.loadRecord = async () => asked.push("record");
  p.loadEmoteMine = async () => asked.push("emotes");
  setProfile({ card: { name: "Grandma Jo" } });
  await p.profileChanged();
  assert.deepEqual(asked, []);
  assert.deepEqual(seen.lobby, ["Grandma Jo"]);
  assert.equal(p.room.rejoined, 1);
  // somebody else signed in: everything of theirs
  setProfile({ card: { name: "Mighty Maple" } });
  p.cardKeep.renew = async () => (asked.push("card"), token("Mighty Maple"));
  await p.profileChanged();
  assert.deepEqual(asked, ["card", "record", "emotes"]);
  assert.equal(p.cardName, "Mighty Maple");
  setProfile(null);
});

test("the pitches a player follows are asked for only where the head offers FOLLOW", async () => {
  const { p } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }]);
  let asked = 0;
  p.code = "3ysk9rxqeug2";
  p.signedIn = true;
  p.finding = { watching: async () => (asked++, [{ code: p.code }]) };
  for (const record of [
    null,
    { mine: true, faded: null },
    { quick: true, faded: null },
    { faded: 5 },
  ]) {
    p.record = record;
    await p.loadFollowing();
    assert.equal(p.following, null);
  }
  assert.equal(asked, 0);
  p.record = { mine: false, faded: null };
  await p.loadFollowing();
  assert.equal(p.following, true);
  assert.equal(asked, 1);
});

test("a record read on the way in is the lobby's first, and is asked for again after", async () => {
  const { p } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }]);
  let asked = 0;
  const rec = { mine: true, backyard: true, scene: "day", faded: null };
  p.code = "3ysk9rxqeug2";
  p.broughtHere = () => false;
  p.finding = { pitchRecord: async () => (asked++, { ...rec, n: asked }) };
  await p.movedHere();
  await p.loadRecord();
  assert.equal(asked, 1);
  assert.equal(p.record.n, 1);
  await p.loadRecord();
  assert.equal(p.record.n, 2);
});

test("a card that came after the join's wait: its name, and the pitch joined again with it", () => {
  const { p, seen } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }]);
  p.cardName = null;
  p.cardCame(token("Grandma Jo"));
  assert.equal(p.cardName, "Grandma Jo");
  assert.deepEqual(seen.lobby, ["Grandma Jo"]);
  assert.equal(p.room.rejoined, 1);
  // the same name again, or no card: nothing
  p.cardCame(token("Grandma Jo"));
  p.cardCame(null);
  assert.equal(p.room.rejoined, 1);
});

// A watcher keeps a card too (3.0): shown by it in the Watching list and the Crowd, and
// a profile saved while watching joins again with the new one.
test("a watcher follows a profile saved mid-pitch like a player, and shows by their card", async () => {
  const { p } = pitchWith(
    [
      { id: "o1", me: { name: "Lucky Larch" } },
      { id: "o2", me: { name: "Calm Cedar" }, card: card("Grandma Jo") },
    ],
    { renew: token("Grandma Jo") },
  );
  p.observe = true;
  p.cardName = null;
  await p.profileChanged();
  assert.equal(p.cardName, "Grandma Jo");
  assert.equal(p.room.rejoined, 1);
  assert.equal(p.nameOf("o2"), "Grandma Jo");
});

test("the welcome offers to follow a pitch, never a Quick Pitch", () => {
  const { p } = pitchWith([{ id: "m1", me: { name: "Lucky Larch" } }]);
  p.pitchTitle = () => "Our pitch";
  p.record = { quick: true };
  assert.equal(p.welcomePitch(null).follow, false);
  p.record = {};
  assert.equal(p.welcomePitch(null).follow, true);
  p.record = null;
  assert.equal(p.welcomePitch(null).follow, true);
});
