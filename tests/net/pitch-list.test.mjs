// Pick a pitch's pure half (src/net/pitch-list.ts): the list call's query, reading its
// answer, a row's title, line and word, the one field, and the words of an empty list.
// The boards' own examples are the expected lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FILTERS,
  FILTERS_SHOWN,
  countWords,
  emptyWords,
  fieldIntent,
  listQuery,
  pitchPath,
  readList,
  rowAction,
  rowCard,
  rowLine,
  rowTitle,
  searchText,
  whenWords,
  sameHouse,
} from "../../src/net/pitch-list.ts";
import { homeScreen } from "../../src/site/landing.ts";
import { sceneName as nameOf } from "../../src/render/scenes.ts";

const sceneName = (id) => nameOf(id) ?? id;
const NOW = new Date("2026-12-11T15:00:00").getTime();
const day = (n) => new Date(NOW - n * 86400000).toISOString();
const row = (over) =>
  readList({ pitches: [{ code: "abcdefgh23", why: "open", ...over }] })
    .pitches[0];
const line = (over, opts = {}) =>
  rowLine(row(over), { sceneName, now: NOW, ...opts })
    .map((p) => (p?.pin ? "PIN" : p))
    .join(" · ");

test("the filters are the board's, in its order, and the page draws the same", () => {
  assert.deepEqual(
    FILTERS.map(([, l]) => l),
    [
      "All",
      "Playing",
      "Yours",
      "Need players",
      "Following",
      "Played on",
      "House",
      "Near me",
      "New",
      "By scene",
    ],
  );
  const page = homeScreen();
  for (const [id, label] of FILTERS)
    assert.match(page, new RegExp(`data-filter="${id}"[^>]*>${label}<`));
  // the first three in the segmented bar, the rest in MORE's card (web 3.1.2)
  const seg = /<div class="pick-seg">(.*?)<\/div>/s.exec(page)[1];
  assert.deepEqual(
    [...seg.matchAll(/data-filter="([a-z]+)"/g)].map((m) => m[1]),
    FILTERS.slice(0, FILTERS_SHOWN).map(([id]) => id),
  );
  const card = /<div class="pick-more-list">(.*?)<\/div>/s.exec(page)[1];
  assert.deepEqual(
    [...card.matchAll(/data-filter="([a-z]+)"/g)].map((m) => m[1]),
    FILTERS.slice(FILTERS_SHOWN).map(([id]) => id),
  );
});

test("the query: only what is set; By scene asks All with the scene; a place only for Near me", () => {
  assert.deepEqual(listQuery(), {});
  assert.deepEqual(listQuery({ filter: "need", level: "club" }), {
    filter: "need",
    level: "club",
  });
  assert.deepEqual(listQuery({ filter: "scene", scene: "mars" }), {
    scene: "mars",
  });
  assert.deepEqual(listQuery({ filter: "all", scene: "nowhere" }), {});
  // a scene picked under By scene never narrows another filter
  assert.deepEqual(listQuery({ filter: "all", scene: "mars" }), {});
  assert.deepEqual(listQuery({ filter: "need", scene: "mars" }), {
    filter: "need",
  });
  assert.deepEqual(
    listQuery({ filter: "near", point: { lat: 44.98765, lon: -93.26543 } }),
    { filter: "near", lat: "44.99", lon: "-93.27" },
  );
  assert.deepEqual(
    listQuery({ filter: "all", point: { lat: 44.9, lon: -93.2 } }),
    {},
  );
  assert.deepEqual(listQuery({ q: "  kelp ", cursor: "c2" }), {
    q: "kelp",
    cursor: "c2",
  });
});

test("an answer is read row by row: a row with no good code goes, never the list", () => {
  const a = readList({
    pitches: [{ code: "abcdefgh23" }, { code: "BAD!" }, null],
    next: "c2",
    total: 41,
    // the api's shape: one row, a house with its level
    fallback: { code: "hhhhcccc2222", house: true, level: "pro", why: "house" },
  });
  assert.equal(a.pitches.length, 1);
  assert.equal(a.next, "c2");
  assert.equal(a.total, 41);
  assert.equal(a.fallback.length, 1);
  assert.equal(a.fallback[0].house, "pro");
  // a list of rows, and the older shape (house as its level), read the same
  assert.equal(
    readList({ fallback: [{ code: "hhhhcccc2222", house: "club" }] })
      .fallback[0].house,
    "club",
  );
  assert.deepEqual(readList({ fallback: null }).fallback, []);
  assert.deepEqual(readList(null), {
    pitches: [],
    next: null,
    total: null,
    fallback: [],
  });
  assert.equal(row({ why: "something-new" }).why, "open");
});

test("a pitch is its name, else its house's name, else its tag", () => {
  const house = { club: "Clubhouse Green" };
  assert.deepEqual(rowTitle(row({ name: "Kelp Cove" }), house), {
    text: "Kelp Cove",
    tag: false,
  });
  assert.deepEqual(rowTitle(row({ house: "club" }), house), {
    text: "Clubhouse Green",
    tag: false,
  });
  assert.deepEqual(rowTitle(row({ tag: "#Q8RT2MXA" }), house), {
    text: "#Q8RT2MXA",
    tag: true,
  });
  assert.equal(rowTitle(row({}), house).text, "A pitch");
});

test("the line under a name: the boards' examples", () => {
  assert.equal(
    line({
      scene: "beach",
      pin: true,
      why: "friends",
      players: 2,
      friends: [{ name: "Sam" }],
    }),
    "Beach · PIN · Sam playing",
  );
  assert.equal(
    line({ scene: "day", house: "club", why: "house", players: 1 }),
    "Park · House · Club · 1 playing",
  );
  assert.equal(
    line({ scene: "mars", why: "need", free: 1, mode: "open", players: 1 }),
    "Mars · needs 1 more · Open",
  );
  assert.equal(
    line({
      scene: "mars",
      why: "need",
      free: 10,
      mode: "open",
      players: 2,
      state: "playing",
    }),
    "Mars · 2 playing · Open",
    "a match under way needs nobody",
  );
  assert.equal(
    line({
      scene: "day",
      why: "played",
      last: day(0),
      playedAt: Date.parse(day(2)),
    }),
    "Park · you played here · 2 days ago",
  );
  assert.equal(
    line({ scene: "tournament", why: "busy", watchers: 40, players: 4 }),
    "Tournament · 4 playing · 40 watching",
  );
  assert.equal(
    line({
      scene: "mars",
      why: "yours",
      mine: true,
      fadesAt: new Date(NOW + 8.5 * 86400000).toISOString(),
    }),
    "Mars · closes in 9 days",
  );
  assert.equal(
    line({ scene: "court", why: "yours", mine: true }),
    "Court · no games yet",
  );
  assert.equal(
    line({ scene: "beach", why: "open", games: 9, last: day(5) }),
    `Beach · 9 games · last game ${whenWords(day(5), NOW)}`,
  );
  assert.equal(
    line({ scene: "day", why: "open", games: 3, km: 3.6 }, { filter: "near" }),
    "Park · 3 games · 4 km",
  );
});

test("JOIN when a seat is open, WATCH when full with a game on, else the card", () => {
  assert.equal(rowAction(row({ players: 1, free: 1 })), "join");
  assert.equal(rowAction(row({ house: "club", players: 0 })), "join");
  assert.equal(rowAction(row({ house: "pro", players: 12, free: 0 })), "open");
  assert.equal(
    rowAction(row({ players: 4, free: 0, state: "playing" })),
    "watch",
  );
  assert.equal(rowAction(row({ players: 0, free: 2 })), "open");
  assert.equal(rowAction(row({ players: 2, free: 0, state: "lobby" })), "open");
});

test("the one field: a #tag goes to its page, a code or a link joins, a name searches", () => {
  assert.deepEqual(fieldIntent("#k7qm3rxt"), { kind: "tag", tag: "#K7QM3RXT" });
  assert.deepEqual(fieldIntent("#nope"), { kind: "bad-tag" });
  assert.deepEqual(fieldIntent("https://play.throwingwood.com/t/K7QM3RXT"), {
    kind: "tag",
    tag: "#K7QM3RXT",
  });
  assert.deepEqual(
    fieldIntent("https://play.throwingwood.com/p/abcdefgh2345?x=1"),
    { kind: "code", code: "abcdefgh2345" },
  );
  assert.deepEqual(fieldIntent("ABCD-EFGH-2345"), {
    kind: "code",
    code: "abcdefgh2345",
  });
  // a word that could be a code is a name while the search finds pitches by it
  assert.deepEqual(fieldIntent("sandpeak", { rows: [{}] }), {
    kind: "name",
    q: "sandpeak",
  });
  assert.deepEqual(fieldIntent("sandpeak", { rows: [] }), {
    kind: "code",
    code: "sandpeak",
  });
  assert.deepEqual(fieldIntent("Kelp Cove"), { kind: "name", q: "Kelp Cove" });
  assert.equal(searchText("#K7QM"), "");
  assert.equal(searchText(" kelp "), "kelp");
});

test("an empty list says why in one line; signed out, three filters ask to sign in", () => {
  assert.deepEqual(emptyWords("need"), {
    title: "No open spots right now.",
    text: "Try a house pitch. There's always a spot.",
  });
  assert.deepEqual(emptyWords("playing"), {
    title: "Nobody is playing right now.",
    text: "Try a house pitch. There are always bots to play.",
  });
  assert.equal(emptyWords("yours").make, true);
  assert.equal(emptyWords("all", { q: "zzq" }).title, 'No pitch called "zzq".');
  // a friend's code typed in whole offers its pitch; a name that could be one does not
  assert.deepEqual(emptyWords("all", { q: "K7Q2 XBM4 9HFT" }), {
    title: "Pitch K7Q2XBM49HFT",
    code: "k7q2xbm49hft",
  });
  for (const q of ["sunny bay", "backyard 2", "never ending me"])
    assert.equal(emptyWords("all", { q }).title, `No pitch called "${q}".`);
  for (const f of ["yours", "following", "played"]) {
    const e = emptyWords(f, { signedIn: false });
    assert.equal(e.signIn, true, f);
    assert.match(e.title, /^Sign in/);
  }
  assert.equal(
    emptyWords("yours", { signedIn: false }).title,
    "Sign in to keep pitches.",
  );
  assert.equal(countWords("following", 3), "3 pitches you follow.");
  assert.equal(countWords("all", 4, { q: "kelp" }), "4 pitches.");
  assert.equal(countWords("all", 40), null);
});

test("the Backyard row's line counts each team: ADD A BOT may leave them one apart", async () => {
  const { backyardLine } = await import("../../src/ui/pick-pitch.ts");
  const name = (id) => nameOf(id);
  assert.match(backyardLine({ computer: "club" }, name), / · you vs Club Bot$/);
  assert.match(
    backyardLine({ bots: { A: ["pro"], B: ["club"] } }, name),
    / · 2 v 1 with bots$/,
  );
  assert.match(
    backyardLine({ bots: { A: ["pro"], B: ["club", "club"] } }, name),
    / · 2 v 2 with bots$/,
  );
});

test("a wide screen's card: the badge while someone is on, and the facts the line leaves out", () => {
  const card = (over, opts = {}) =>
    rowCard(row(over), { sceneName, now: NOW, ...opts });
  // a game under way with a score: LIVE 3–1, friends by name, watchers, seats, games
  const live = card({
    why: "busy",
    scene: "beach",
    players: 4,
    watchers: 2,
    free: 2,
    state: "playing",
    score: { A: 3, B: 1 },
    friends: [{ name: "Birch Bandit" }, { name: "Maple Moth" }],
    games: 41,
    last: day(0),
  });
  assert.deepEqual(live.badge, {
    live: true,
    words: "Live",
    score: "3\u20131",
  });
  // the line says who plays and "2 watching" (why busy), so the facts do not say it again
  assert.equal(
    line({ why: "busy", players: 4, watchers: 2 }),
    "Park · 4 playing · 2 watching",
  );
  assert.deepEqual(live.facts, [
    "Birch Bandit, Maple Moth playing",
    "2 spots open",
    "41 games",
  ]);
  // someone waiting: no score, WAITING
  assert.deepEqual(
    card({ players: 1, free: 3, state: "waiting", score: { A: 1, B: 0 } })
      .badge,
    { live: false, words: "Waiting", score: null },
  );
  // a score the pitch server would never send is left off
  assert.equal(
    card({ players: 2, state: "playing", score: { A: -1, B: "x" } }).badge
      .score,
    null,
  );
  // nobody on: no badge, the games and the last game the line has not said
  const quiet = card({
    why: "played",
    games: 3,
    last: day(40),
    playedAt: NOW - 40 * 86400000,
  });
  assert.equal(quiet.badge, null);
  assert.deepEqual(quiet.facts, ["3 games", "last game November"]);
  // the open row's line already has the games and the last game: nothing more
  assert.deepEqual(card({ games: 12, last: day(2) }).facts, []);
  assert.deepEqual(card({}).facts, []);
});

test("a typed code is a house's whichever of its copies the list names", () => {
  assert.ok(sameHouse("kubbhaus2beg", "kubbhaus2beg"));
  assert.ok(sameHouse("kubbhaus2beg24", "kubbhaus2beg"));
  assert.ok(sameHouse("kubbhaus2beg", "kubbhaus2beg25"));
  assert.ok(!sameHouse("kubbhaus2cub", "kubbhaus2beg"));
  assert.ok(!sameHouse("kubbhaus2beg", "kubbhaus2beg2"));
  assert.ok(!sameHouse(null, "kubbhaus2beg"));
});

test("a Backyard says so, and is somewhere to go while its player is about", () => {
  const yard = (over) =>
    row({
      code: "k7m2qx4p",
      name: "Kai",
      scene: "day",
      backyard: true,
      here: true,
      why: "here",
      ...over,
    });
  assert.deepEqual(rowLine(yard()), ["Backyard", "here now"]);
  assert.equal(rowAction(yard()), "join");
  // on the list for another reason, the same
  assert.deepEqual(rowLine(yard({ why: "played" })), ["Backyard", "here now"]);
  const busy = yard({ players: 2, free: 0, state: "playing" });
  assert.deepEqual(rowLine(busy), ["Backyard", "2 playing"]);
  assert.equal(rowAction(busy), "watch");
  assert.equal(rowAction(yard({ here: false })), "open");
  // `here` says nothing of any other pitch
  assert.equal(rowAction(yard({ backyard: false })), "open");
});

test("a pitch where a mode is played: asked for, named by the game, opened in it", () => {
  assert.equal(listQuery({ modes: true }).variant, "any");
  assert.equal(listQuery({}).variant, undefined);
  const race = { variant: "speed", game: "kingrace", scene: "speedway" };
  assert.match(line(race), /^King Race · /);
  assert.match(line({ variant: "power", scene: "forge" }), /^Power Kubb · /);
  assert.equal(
    pitchPath(row(race), { observe: true }),
    "/p/abcdefgh23?variant=speed&game=kingrace&observe=1",
  );
  assert.equal(pitchPath(row({ scene: "beach" })), "/p/abcdefgh23");
  // a mode this page does not have is not a row
  assert.equal(row({ variant: "croquet" }), undefined);
});
