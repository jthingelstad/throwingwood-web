// A mode's game with another person (src/modes/pitch.ts, lobby.ts) and the client's side
// of a mode's pitch (src/net/pitch-client.ts; PROTOCOL.md section 4e).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../net/room-engine.mjs";
import { fakeDom } from "../ui/fake-dom.mjs";
import { ModePitch, freeSide, pitchHref } from "../../src/modes/pitch.ts";
import { PitchClient } from "../../src/net/pitch-client.ts";
import { startRefused } from "../../src/net/pitch-lines.ts";
import { language } from "../../src/game/language.ts";
import { setProfile } from "../../src/game/profile.ts";
import { MOVE_AFTER } from "../../src/modes/other.ts";

test("a code opens in its own mode, and Kubb's with none", () => {
  const here = { search: "?make=1&variant=one&nohowto=1" };
  assert.equal(
    pitchHref("k7m2qx4p", "two", { here, moved: true }),
    "/p/k7m2qx4p?variant=two&nohowto=1&moved=1",
  );
  assert.equal(pitchHref("k7m2qx4p", null, { here }), "/p/k7m2qx4p?nohowto=1");
  assert.equal(
    pitchHref("k7m2qx4p", null, { here: { search: "" } }),
    "/p/k7m2qx4p",
  );
  const watcher = { search: "?observe=1&variant=power&moved=2" };
  assert.equal(
    pitchHref("k7m2qx4p", "speed", { here: watcher, moved: true }),
    "/p/k7m2qx4p?observe=1&variant=speed&moved=1",
  );
  assert.equal(
    pitchHref("k7m2qx4p", "speed", { here: watcher }),
    "/p/k7m2qx4p?observe=1&variant=speed",
  );
  // everyone moved to a Kubb pitch: it is made already
  assert.equal(
    pitchHref("k7m2qx4p", null, { here: { search: "" }, moved: true }),
    "/p/k7m2qx4p?moved=1",
  );
});

const doc = (A, B, more) => ({ variant: "one", teams: { A, B }, ...more });
test("whoever comes takes the free side; a third watches", () => {
  assert.equal(freeSide(doc([], []), "ann"), "A");
  assert.equal(freeSide(doc(["ann"], []), "bo"), "B");
  assert.equal(freeSide(doc(["ann"], []), "ann"), null);
  assert.equal(freeSide(doc(["ann"], ["bo"]), "cy"), null);
});

test("a match takes the blind throw to go, and the mode's own options", () => {
  const p = Object.create(ModePitch.prototype);
  p.mod = { id: "one", match: { raising: "auto" } };
  const opts = { seed: 1 };
  p.matchSetup(opts);
  assert.deepEqual(opts, { seed: 1, togoBlind: true, raising: "auto" });
});

test("a guest makes a Quick Pitch of the mode, an account one that lasts", async (t) => {
  t.after(() => setProfile(null));
  const make = async (answer) => {
    const asked = [];
    const stopped = [];
    const p = Object.create(ModePitch.prototype);
    Object.assign(p, {
      variant: "one",
      mod: { name: "One Kubb" },
      cards: { notice: () => () => {} },
      api: () => ({ makePitch: async (b) => (asked.push(b), answer()) }),
      takeCode: (code) => (p.code = code),
      stop: (card) => stopped.push(card),
    });
    return { p, asked, stopped, ok: await p.makeRecord() };
  };
  const made = () => ({ code: "k7m2qx4p", quick: true });
  setProfile(null);
  const guest = await make(made);
  assert.equal(guest.ok, true);
  assert.deepEqual(guest.asked, [{ quick: true, variant: "one" }]);
  // whoever made it is not welcomed to it
  assert.deepEqual([guest.p.code, guest.p.welcomes], ["k7m2qx4p", false]);
  // signed in, with no profile yet
  setProfile({ id: "u_1" });
  assert.deepEqual((await make(made)).asked, [
    { mode: "invite", variant: "one" },
  ]);
  // the mode was paused meanwhile: trying again would not help
  const paused = await make(() => {
    throw Object.assign(new Error("no"), { code: "variant" });
  });
  assert.equal(paused.ok, false);
  assert.equal(paused.stopped[0].text, "This mode is currently unavailable.");
  assert.equal(paused.stopped[0].again, false);
});

test("a visitor with no card opens the pitch, and takes a side only once they say so", async () => {
  const wrote = [];
  const p = Object.create(ModePitch.prototype);
  const room = {
    you: "bo",
    status: "open",
    doc: doc(["ann"], []),
    members: [],
    isHost: () => false,
  };
  Object.assign(p, {
    mod: {
      id: "one",
      name: "One Kubb",
      art: "one.svg",
      home: { place: "Hall" },
    },
    variant: "one",
    code: "k7m2qx4p",
    finding: { pitchRecord: async () => ({ variant: "one", quick: true }) },
    room,
    mode: "lobby",
    ready: true,
    welcoming: true,
    lobby: { title: {}, line: {}, startBtn: {}, shareBtn: {} },
    write: async (f) => {
      const next = f(room.doc);
      if (next) room.doc = next;
      wrote.push(next);
    },
    renderLobby() {},
  });
  assert.equal(await p.mayOpen(), true);
  // the welcome names the mode, its place and its picture; a mode's pitch has no follow
  assert.deepEqual(p.welcomePitch(), {
    name: "One Kubb",
    sceneName: "Hall",
    picture: "one.svg",
    follow: false,
  });
  await p.fill();
  assert.deepEqual(wrote, []);
  p.welcoming = false;
  await p.fill();
  assert.deepEqual(room.doc.teams, { A: ["ann"], B: ["bo"] });
});

test("a move is followed in the order that keeps the players playing, and once", () => {
  const follow = ({ you = "ann", ...more } = {}) => {
    const went = [];
    const { body: ui } = fakeDom();
    const p = Object.create(ModePitch.prototype);
    Object.assign(p, {
      ui,
      mode: "lobby",
      room: { you, doc: doc(["ann"], ["bo"]) },
      others: { go: (...a) => went.push(a) },
      home: () => {},
      ...more,
    });
    p.onMove({ to: "k7m2qx4p", variant: "two" });
    p.onMove({ to: "k7m2qx4q", variant: null });
    assert.equal(went.length, 1, "a second move sends nobody twice");
    const [[to, variant, opts]] = went;
    assert.deepEqual([to, variant], ["k7m2qx4p", "two"]);
    return { ...opts, says: ui.querySelector("h2")?.textContent };
  };
  const says = "Taking everyone there…";
  const placed = { game: null, moved: true, after: MOVE_AFTER.placed, says };
  assert.deepEqual(follow(), placed);
  assert.deepEqual(follow({ you: "bo" }), placed);
  // (an account that follows this pitch, PitchCards.loadFollowing, goes as anybody)
  assert.deepEqual(follow({ following: true }), placed);
  assert.deepEqual(follow({ you: "cy" }), {
    ...placed,
    after: MOVE_AFTER.unplaced,
  });
  // on the welcome still: asked there, not here
  assert.deepEqual(follow({ you: "cy", welcoming: true }), {
    game: null,
    moved: false,
    after: MOVE_AFTER.unplaced,
    says,
  });
  assert.deepEqual(follow({ you: "cy", observe: true }), {
    game: null,
    moved: true,
    says: undefined,
  });
  assert.ok(MOVE_AFTER.placed < MOVE_AFTER.unplaced);
});

test("a host who had no place goes first and sits last", async (t) => {
  const was = globalThis.location;
  t.after(() => (globalThis.location = was));
  const at = (href) => (globalThis.location = new URL(href, "https://x.test"));
  at("/p/k7m2qx4q");
  const href = (more) => pitchHref("k7m2qx4p", "one", { moved: true, ...more });
  assert.equal(href({ late: false }), "/p/k7m2qx4p?moved=1&variant=one");
  assert.equal(href({ late: true }), "/p/k7m2qx4p?moved=1&late=1&variant=one");
  // Kubb seats nobody by itself, and a page's own mark goes no further
  assert.equal(
    pitchHref("k7m2qx4p", null, { moved: true, late: true }),
    "/p/k7m2qx4p?moved=1",
  );
  at(href({ late: true }));
  assert.equal(href(), "/p/k7m2qx4p?variant=one&moved=1");

  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const arrive = () => {
    const p = Object.create(ModePitch.prototype);
    const room = {
      you: "ann",
      status: "open",
      doc: doc([], []),
      isHost: () => false,
    };
    Object.assign(p, {
      mod: { id: "one" },
      variant: "one",
      ready: true,
      mode: "lobby",
      room,
      write: async (f) => (room.doc = f(room.doc) ?? room.doc),
      renderLobby() {},
    });
    return p;
  };
  const p = arrive();
  await p.fill();
  assert.deepEqual(p.room.doc.teams, { A: [], B: [] });
  // the players came: nothing is left, and nothing is taken
  p.room.doc = doc(["bo"], ["cy"]);
  t.mock.timers.tick(MOVE_AFTER.unplaced);
  await p.fill();
  assert.deepEqual(p.room.doc.teams, { A: ["bo"], B: ["cy"] });
  // nobody came: the place is theirs, with nothing else happening on the pitch
  const q = arrive();
  await q.fill();
  t.mock.timers.tick(MOVE_AFTER.unplaced - 1);
  assert.deepEqual(q.room.doc.teams, { A: [], B: [] });
  t.mock.timers.tick(1);
  assert.deepEqual(q.room.doc.teams, { A: ["ann"], B: [] });
});

test("the end card: a guest is asked to sign in, nobody is asked for a row they cannot have", (t) => {
  t.after(() => setProfile(null));
  fakeDom();
  const asked = [];
  const p = Object.create(ModePitch.prototype);
  Object.assign(p, {
    variant: "one",
    code: "k7m2qx4p",
    accounts: true,
    signIn: async () => false,
    api: () => ({ modeGames: async (...a) => (asked.push(a), []) }),
  });
  assert.equal(p.paidHere(), null);
  p.local = { n: 1 };
  setProfile(null);
  const line = p.paidHere();
  assert.match(line.textContent, /Sign in and games like this earn badges\./);
  assert.equal(line.row, undefined);
  p.signIn = null;
  assert.equal(p.paidHere(), null);
  setProfile({ id: "u_1" });
  assert.equal(typeof p.paidHere().row.then, "function");
});

test("a pitch server that knows no modes: said so and left, before anything is written", async () => {
  const p = Object.create(ModePitch.prototype);
  const did = [];
  Object.assign(p, {
    variant: "one",
    room: { doc: { teams: { A: [], B: [] } }, close: () => did.push("close") },
    stop: (o) => did.push(o.test),
    write: () => did.push("write"),
  });
  await p.onReady();
  assert.deepEqual(did, ["mode-soon", "close"]);
  assert.notEqual(p.ready, true);
});

class QuietSocket {
  constructor() {
    this.readyState = 0;
  }
  send() {}
  close() {}
}
const client = (more) =>
  new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: "k7m2qx4p",
    member: "one-member-id",
    rev: 3,
    card: () => "tw1.card",
    WebSocket: QuietSocket,
    ...more,
  });

test("a join names the mode and carries the card, a watcher's too; Kubb's says neither", () => {
  const w = client({ variant: "one", role: "observer" });
  assert.equal(w.joinMessage().variant, "one");
  assert.equal(w.joinMessage().card, "tw1.card");
  w.close();
  const k = client({ role: "observer" });
  assert.equal("variant" in k.joinMessage(), false);
  assert.equal("card" in k.joinMessage(), false);
  k.close();
});

test("a card asked for is fetched and the pitch joined again; an account without the mode is told", async () => {
  let asked = 0;
  const c = client({ variant: "one", renew: async () => void asked++ });
  let again = 0;
  c.rejoin = () => again++;
  let failed = null;
  c.on("failed", (e) => (failed = e));
  c.ready.catch(() => {});
  c.onError({ t: "error", code: "variant", why: "expired", variant: "one" });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([asked, again, failed], [1, 1, null]);
  c.onError({ t: "error", code: "variant", why: "account", variant: "one" });
  assert.equal(asked, 1);
  assert.deepEqual(
    [failed.code, failed.why, failed.variant],
    ["variant", "account", "one"],
  );
  assert.equal(c.status, "closed");
});

// A game begun under rules the mode has changed since (a deploy, then a reload).
function changedPitch({ host, was = 1, now = 2, why = "rebuild" } = {}) {
  const p = Object.create(ModePitch.prototype);
  const said = [];
  Object.assign(p, {
    variant: "one",
    mode: "match",
    mod: {
      name: "One Kubb",
      changed: { title: "New rules, new game", text: "Solo words." },
    },
    meta: { setup: { variant: "one", variantRev: was } },
    game: { engine: { call: () => ({ modes: [{ id: "one", rev: now }] }) } },
    room: { host: "ada", isHost: () => host },
    outOfStep: { why },
    cards: { notice: (n) => (said.push(n), () => said.push("closed")) },
    nameOf: (id) => ({ ada: "Ada Birch" })[id],
    rematch: () => said.push("rematch"),
    home() {},
  });
  return { p, said };
}

test("a game the mode's new rules cannot play: the host starts a new one here, the other may too", () => {
  const host = changedPitch({ host: true });
  assert.equal(host.p.changedRules(), true);
  host.p.showOutOfStep();
  const [card] = host.said;
  assert.equal(card.test, "mode-changed");
  assert.equal(card.title, "New rules, new game");
  assert.match(card.text, /One Kubb's rules changed/);
  assert.match(card.text, /you both stay on this pitch/);
  assert.deepEqual(
    card.actions.map((a) => a[0]),
    ["NEW GAME", "HOME"],
  );
  card.actions[0][1]();
  assert.deepEqual(host.said.slice(1), ["closed", "rematch"]);

  const guest = changedPitch({ host: false });
  // the link was still on the screen: it goes, as when a game begins
  let shut = 0;
  guest.p.shareSheet = { close: () => shut++ };
  guest.p.showOutOfStep();
  assert.equal(shut, 1);
  assert.equal(guest.p.shareSheet, null);
  const [g] = guest.said;
  assert.match(g.text, /Ada Birch can start a new one here/);
  assert.deepEqual(
    g.actions.map((a) => a[0]),
    ["WAIT", "NEW GAME", "HOME"],
  );
});

test("the same rules out of step is Kubb's card, not the mode's", () => {
  const { p } = changedPitch({ host: true, was: 2, now: 2 });
  assert.equal(p.changedRules(), false);
  const { p: none } = changedPitch({ host: true, was: null });
  assert.equal(none.changedRules(), false);
});

test("a race begins once both racers are here; a mode that takes turns does not wait", async () => {
  const began = [];
  const make = (pace) => {
    const p = Object.create(ModePitch.prototype);
    const room = {
      you: "ann",
      status: "open",
      doc: doc(["ann"], ["bo"]),
      members: [
        { id: "ann", connected: true },
        { id: "bo", connected: false },
      ],
      isHost: () => true,
    };
    const lobby = { title: {}, line: {}, startBtn: {}, shareBtn: {} };
    Object.assign(p, {
      mod: { id: "one", pace },
      variant: "one",
      ready: true,
      mode: "lobby",
      room,
      lobby,
      nameOf: () => "Bo Ash",
      start: async () => began.push(pace ?? "turns"),
    });
    return p;
  };
  const race = make("race");
  await race.fill();
  race.showMissing();
  assert.deepEqual(began, []);
  assert.equal(race.lobby.title.textContent, "Waiting for Bo Ash");
  assert.equal(race.lobby.shareBtn.hidden, false);
  race.room.members[1].connected = true;
  await race.fill();
  assert.deepEqual(began, ["race"]);
  await make().fill();
  assert.deepEqual(began, ["race", "turns"]);
});

test("a page left open since the last action asks a day later when it may end the game", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const p = Object.create(ModePitch.prototype);
  let asked = 0;
  Object.assign(p, {
    mod: { id: "one" },
    mode: "match",
    local: { n: 1, seq: 4 },
    room: { claimAt: () => null, resync: () => asked++ },
    longSide: () => "B",
  });
  const DAY = 24 * 3600 * 1000;
  p.watchLong();
  t.mock.timers.tick(DAY - 1);
  // another action: a day from that one
  p.local.seq = 5;
  p.watchLong();
  t.mock.timers.tick(DAY - 1);
  p.watchLong();
  assert.equal(asked, 0);
  t.mock.timers.tick(1);
  assert.equal(asked, 1);
  // not while the turn is this player's own
  p.longSide = () => null;
  p.local.seq = 6;
  p.watchLong();
  t.mock.timers.tick(2 * DAY);
  assert.equal(asked, 1);
});

test("an old race in a current mode reports a rules change after reconnect", () => {
  const { p } = changedPitch({ was: 2, now: 2 });
  p.meta.setup.game = "many";
  p.meta.setup.variantOptions = { rules: 2 };
  p.game.engine.call = () => ({
    modes: [{ id: "one", rev: 2, games: [{ id: "many", rules: 3 }] }],
  });
  assert.equal(p.changedRules(), true);
  p.meta.setup.variantOptions.rules = 3;
  assert.equal(p.changedRules(), false);
});

test("the pitch server's refusals are said in the player's language", () => {
  const server = { code: "variant", message: "The server's English." };
  const said = [];
  const p = Object.create(ModePitch.prototype);
  p.stop = (card) => said.push(card.title);
  const seen = {};
  try {
    for (const code of ["en", "sv", "de", "es"]) {
      language.deviceChanged([code]);
      said.length = 0;
      p.joinFailed({ ...server, why: "account", variant: "one" });
      seen[code] = [
        said[0],
        startRefused(server),
        startRefused({ ...server, code: "options" }),
      ];
      // a refusal this page has no words for keeps the server's
      assert.equal(startRefused({ ...server, code: "new" }), server.message);
    }
  } finally {
    language.deviceChanged(["en"]);
  }
  // a 4.x player has every mode, so a refusal for the account is a pause
  assert.equal(seen.en[0], "This mode is currently unavailable.");
  // the option's, in English, is the server's own
  const core = readFileSync("backend/pitch-server/core.ts", "utf8");
  assert.ok(core.includes(`"${seen.en[2]}"`), seen.en[2]);
  for (const [refused, start] of Object.values(seen))
    assert.equal(refused, start);
  assert.equal(new Set(Object.values(seen).flat()).size, 8);
});

test("a mode paused as its next game would start: the host and the friend are both told", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const make = (host, paused) => {
    const p = Object.create(ModePitch.prototype);
    const shut = [];
    Object.assign(p, {
      mod: { id: "one" },
      variant: "one",
      ready: true,
      mode: "lobby",
      paused: async () => paused,
      room: {
        you: host ? "ann" : "bo",
        status: "open",
        doc: doc(["ann"], ["bo"]),
        members: [],
        isHost: () => host,
      },
      lobby: {
        title: {},
        line: {},
        startBtn: { hidden: true },
        shareBtn: {},
        shut: (text) => shut.push(text),
      },
      start: async () => p.startStopped("variant"),
    });
    return { p, shut };
  };
  const words = ["This mode is currently unavailable."];
  const host = make(true, true);
  await host.p.fill();
  assert.deepEqual(host.shut, words);
  assert.equal(host.p.lobby.startBtn.hidden, true);
  // the friend's page starts nothing, so it asks once the start is late
  for (const paused of [true, false]) {
    const friend = make(false, paused);
    await friend.p.fill();
    await friend.p.fill();
    assert.deepEqual(friend.shut, []);
    t.mock.timers.tick(5000);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(friend.shut, paused ? words : []);
  }
});
