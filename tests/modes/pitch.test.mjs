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

// a pitch asks the engine what its mode is; this one knows no such mode: two sides
const game = { engine: { call: () => ({ value: null }) } };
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

// The page's address, for as long as the test runs.
function at(t, search) {
  const had = globalThis.location;
  globalThis.location = { search, hash: "", pathname: "/p/abc" };
  t.after(() => (globalThis.location = had));
}

test("PLAY A FRIEND goes to the player's own pitch, and a guest signs in first", async (t) => {
  at(t, "?make=1&friend=1&variant=one");
  const answer = (status, body) => ({
    ok: status < 400,
    status,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  const go = async (account, backyard) => {
    const notices = [];
    const asked = [];
    const p = Object.create(ModePitch.prototype);
    Object.assign(p, {
      variant: "one",
      mode: "lobby",
      mod: { id: "one", name: "One Kubb" },
      accounts: true,
      signIn: async () => false,
      accountUrl: "http://127.0.0.1/api",
      cards: { notice: (n) => (notices.push(n.test), () => {}) },
      fetch: async (url) => {
        const call = String(url).split("/api/")[1];
        asked.push(call);
        return call === "account" ? answer(200, { account }) : backyard();
      },
      showRecordCard: async ({ resolve }) => (
        notices.push("card"),
        resolve(false)
      ),
    });
    const ok = await p.makeRecord();
    return { p, ok, notices, asked };
  };
  const guest = await go(null, () => assert.fail("a guest has no Backyard"));
  assert.deepEqual([guest.ok, guest.notices], [false, ["friend-sign-in"]]);

  const mine = await go({ id: "u_1", card: {} }, () =>
    answer(200, { backyard: { code: "k7m2qx4p" } }),
  );
  assert.deepEqual([mine.ok, mine.notices], [true, []]);
  assert.deepEqual([mine.p.code, mine.p.wants], ["k7m2qx4p", true]);

  // signed in with no card there is no Backyard yet: the card makes a pitch
  const cardless = await go({ id: "u_1" }, () =>
    answer(409, { error: "no-card" }),
  );
  assert.deepEqual([cardless.ok, cardless.notices], [false, ["card"]]);

  const down = await go({ id: "u_1", card: {} }, () =>
    answer(503, { error: "unavailable" }),
  );
  assert.deepEqual([down.ok, down.notices], [false, ["friend-failed"]]);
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
    game,
    variant: "one",
    code: "k7m2qx4p",
    finding: { pitchRecord: async () => ({ variant: "one" }) },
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
  const says = "Changing the game…";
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

test("who sat out the last game sits out the next, until they take a place", async (t) => {
  const was = globalThis.location;
  t.after(() => (globalThis.location = was));
  const at = (href) => (globalThis.location = new URL(href, "https://x.test"));
  at("/p/k7m2qx4p");
  const href = (more) => pitchHref("k7m2qx4p", "one", { moved: true, ...more });
  assert.equal(href({ out: false }), "/p/k7m2qx4p?moved=1&variant=one");
  assert.equal(href({ out: true }), "/p/k7m2qx4p?moved=1&out=1&variant=one");
  // Kubb seats nobody by itself, and a page's own mark goes no further
  assert.equal(
    pitchHref("k7m2qx4p", null, { moved: true, out: true }),
    "/p/k7m2qx4p?moved=1",
  );
  const arrive = async (more) => {
    at(href(more));
    const p = Object.create(ModePitch.prototype);
    const room = {
      you: "ann",
      status: "open",
      doc: doc([], []),
      isHost: () => false,
    };
    Object.assign(p, {
      mod: { id: "one" },
      game,
      variant: "one",
      ready: true,
      mode: "lobby",
      room,
      write: async (f) => (room.doc = f(room.doc) ?? room.doc),
      renderLobby() {},
    });
    await p.fill();
    return room.doc.teams;
  };
  assert.deepEqual(await arrive({ out: true }), { A: [], B: [] });
  assert.equal(href(), "/p/k7m2qx4p?variant=one&moved=1");
  assert.deepEqual(await arrive(), { A: ["ann"], B: [] });
});

test("the host's pick before the first game gives everyone a place; later, who sat out stays out", () => {
  const went = (n, more = {}) => {
    const p = Object.create(ModePitch.prototype);
    let out;
    Object.assign(p, {
      mode: "lobby",
      variant: "one",
      room: { you: "ann" },
      pitches: true,
      code: "k7m2qx4p",
      ui: document.createElement("div"),
      shut() {},
      others: { any: () => true, go: (_c, _v, o) => (out = o.out) },
      ...more,
    });
    assert.equal(p.followGame({ ...doc([], ["bo"]), variant: "two", n }), true);
    return out;
  };
  fakeDom();
  assert.equal(went(0), false, "only just come");
  assert.equal(went(0, { sat: true }), true, "gave their place up");
  assert.equal(went(3), true, "watched the last game");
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

test("nothing begins by itself: with both here the host's PLAY does, in any mode", async () => {
  for (const pace of ["race", undefined]) {
    const p = Object.create(ModePitch.prototype);
    Object.assign(p, {
      mod: { id: "one", pace },
      variant: "one",
      game,
      ready: true,
      mode: "lobby",
      room: {
        you: "ann",
        status: "open",
        doc: doc(["ann"], ["bo"]),
        members: ["ann", "bo"].map((id) => ({ id, connected: true })),
        isHost: () => true,
      },
      lobby: {},
      start: () => assert.fail("the lobby began a game"),
    });
    await p.fill();
    await p.fill();
    assert.deepEqual(p.missing(), []);
  }
});

test("somebody who gave up their place is not put back on it", async () => {
  const p = Object.create(ModePitch.prototype);
  const room = {
    you: "bo",
    status: "open",
    doc: doc(["ann"], []),
    members: [],
    isHost: () => false,
  };
  Object.assign(p, {
    mod: { id: "one" },
    variant: "one",
    game,
    ready: true,
    mode: "lobby",
    room,
    write: async (f) => (room.doc = f(room.doc) ?? room.doc),
    renderLobby() {},
  });
  await p.fill();
  assert.deepEqual(room.doc.teams, { A: ["ann"], B: ["bo"] });
  await p.fill();
  room.doc = doc(["ann"], []); // SIT OUT
  await p.fill();
  assert.deepEqual(room.doc.teams, { A: ["ann"], B: [] });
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

test("a mode paused as its next game would start: the lobby says so until a game begins", () => {
  const p = Object.create(ModePitch.prototype);
  const shut = [];
  Object.assign(p, { lobby: { shut: (text) => shut.push(text) } });
  assert.equal(p.startStopped("away"), false);
  assert.deepEqual(shut, []);
  assert.equal(p.startStopped("variant"), true);
  assert.deepEqual(shut, ["This mode is currently unavailable."]);
  assert.equal(p.stopped, true);
});

test("a bot's turn in a team is never somebody away", () => {
  const p = Object.create(ModePitch.prototype);
  const line = (thrower, cpu) => {
    const need = { kind: "throw", side: "B", cpu, setup: { thrower } };
    const players = {
      A: [{ id: "ann", key: "ann" }],
      B: [
        { id: "bo", key: "bo" },
        { id: "cpu:1", key: "cpu:1", cpu: true },
      ],
    };
    Object.assign(p, {
      mode: "match",
      ctx: () => ({ players, cpu: null, connected: ["ann"], host: "bo" }),
      ctxHere: ["ann"],
      longDue: () => false,
      nameOf: () => "Bo Ash",
    });
    Object.defineProperty(p, "you", { value: "ann", configurable: true });
    return p.awayLine(need);
  };
  assert.equal(line({ id: "x", key: "cpu:1", cpu: true }, true), "");
  assert.equal(
    line({ id: "x", key: "bo" }),
    "It's Bo Ash's turn, but they're away. They have a week to throw.",
  );
});
