// Pick a pitch (Throwing Wood 3.0 polish; Jamie, 2026-12-11: "You just pick a pitch"):
// the pure half of the game's first screen. The list is the api's ranked one,
// GET /api/pitches/list (backend/api/API.md "The ranked list"); the screen is
// src/ui/pick-pitch.js. The server ranks; this never reorders a row. The Backyard, the
// device's own pitch, is the client's row, first under All only.
//
//   listQuery({ filter, q, scene, level, point, cursor, modes })   the call's query
//   readList(answer)          { pitches, next, total, fallback }, rows checked
//   rowTitle(row, house)      { text, tag }: the name, else the house's name, else the tag
//   rowLine(row, opts)        the line under the name, as parts ({ pin } is the lock)
//   rowAction(row)            "join", "watch" or "open" (a chevron: the pitch's card)
//   fieldIntent(text)         what the one field was given: a #tag, a code or a name
//   emptyWords(filter, opts)  the one line (and the line under it) of a list with no rows
//   countWords(filter, n)     "3 pitches you follow." under a whole filtered list
//
// The words are PICK_WORDS, in one place: the iPhone and TV say the same
// (docs/MULTIPLAYER.md "What the iPhone app mirrors").
import { hasMode, playedName } from "../modes/index.ts";
import type { ListedPitch } from "./api-answers.ts";
import {
  localeFor,
  phrase,
  sentence,
  wordRows,
  wordTable,
} from "../game/translate.ts";
import { readTag } from "./tags.ts";
import { PITCH_CODE } from "./pitch-client.ts";

// A pitch's code in what was typed or pasted (src/ui/welcome.ts readCode's rule, here so
// this module stays free of the page).
export function readCode(text: string) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  const link = /\/p\/([^/?#\s]+)/i.exec(t);
  const raw = (link ? link[1] : t).replace(/[\s-]+/g, "").toLowerCase();
  return PITCH_CODE.test(raw) ? raw : null;
}

// The list names one copy of each house, the one a newcomer should open: any copy is the
// house's twelve letters, and two more past the first (backend/pitch-server/src/house.ts).
export const sameHouse = (listed: unknown, code: string) =>
  listed === code ||
  (typeof listed === "string" &&
    (code.length === 12 || code.length === 14) &&
    listed.slice(0, 12) === code.slice(0, 12));

// A code as the api makes them, twelve letters and digits: what the list offers to open as
// it is typed. "Sunny Bay" could be a code by readCode's rule and is far likelier a name.
export function madeCode(text: string) {
  const code = readCode(text);
  return code?.length === 12 && /\d/.test(code) ? code : null;
}

// The filters, in the board's order: the first FILTERS_SHOWN in the segmented bar, the
// rest in MORE's card (web 3.1.3). "scene" is the client's: By scene asks the list with
// filter=all and the scene picked.
export const FILTERS_SHOWN = 3;
export const FILTERS = Object.freeze(
  wordRows([
    ["all", "All"],
    ["playing", "Playing"],
    ["yours", "Yours"],
    ["need", "Need players"],
    ["following", "Following"],
    ["played", "Played on"],
    ["house", "House"],
    ["near", "Near me"],
    ["new", "New"],
    ["scene", "By scene"],
  ]),
);
// Signed out these ask to sign in instead of asking the api (its 401 signed-out).
export const SIGNED_IN_FILTERS = Object.freeze([
  "yours",
  "following",
  "played",
]);
// The nine scenes in the By scene tiles' order (the Filters board).
export const SCENE_ORDER = Object.freeze([
  "day",
  "beach",
  "night",
  "tournament",
  "court",
  "snow",
  "neon",
  "mars",
  "bw",
]);
// A page of the list (the api sends 20; SHOW 20 MORE asks the next).
export const PAGE = 20;
// How often the first page is asked again while it is on screen and not paged.
export const LIST_EVERY_MS = 30000;
// A pitch you made shows "fades in N days" once it is this close to fading.
export const FADE_WARN_DAYS = 14;

const LEVEL = wordTable({ beginner: "Beginner", club: "Club", pro: "Pro" });
const MODE = wordTable({ open: "Open", nearby: "Nearby", invite: "Invite" });
const WHY = new Set([
  "friends",
  "yours",
  "following",
  "need",
  "here",
  "house",
  "busy",
  "played",
  "new",
  "open",
]);

export const PICK_WORDS = Object.freeze(
  wordTable({
    title: "Pitches",
    newPitch: "New pitch",
    signIn: "Sign in",
    field: "Name, code or #tag",
    backyard: "Backyard",
    play: "Play",
    join: "Join",
    watch: "Watch",
    more: "Show 20 more",
    yourGames: "Your games",
    pin: "PIN",
    house: "House",
    loading: "Finding pitches…",
    failed: "Can't reach the pitches right now.",
    failedMore: "Your Backyard still works.",
    offline: "No signal.",
    offlineMore: "The other pitches come back when you are online.",
    tryAgain: "Try again",
    aPitch: "A pitch",
    quick: "Quick Pitch",
    // the Backyard's line: "Beach · you vs Club Bot"
    youVs: (bot: string) => sentence`you vs ${bot}`,
    // Team A (you counted) against Team B: "2 v 2 with bots", "2 v 1 with bots"
    sidesWithBots: (a: number, b: any = a) => sentence`${a} v ${b} with bots`,
    playing: (names: string) => sentence`${names} playing`,
    playingCount: (n: number) => sentence`${n} playing`,
    needs: (n: number) => sentence`needs ${n} more`,
    watching: (n: number) => sentence`${n} watching`,
    // a Backyard whose player is in the game now
    here: "here now",
    invite: "Invite",
    playedHere: "you played here",
    lastGame: (when: string) => sentence`last game ${when}`,
    noGames: "no games yet",
    games: (n: number) => (n === 1 ? phrase("1 game") : sentence`${n} games`),
    fadesIn: (n: number) =>
      n <= 1 ? phrase("closes tomorrow") : sentence`closes in ${n} days`,
    km: (n: number) => `${n} km`,
    // a wide screen's card (rowCard): the badge over its picture, the seats left
    live: "Live",
    waiting: "Waiting",
    seatsFree: (n: number) =>
      n === 1 ? phrase("1 spot open") : sentence`${n} spots open`,
    noMatch: (q: string) => sentence`No pitch called "${q}".`,
    noMatchMore: "A pitch with a PIN opens from its link. Ask its maker.",
    // a whole code with no pitch of that name: the pitch it opens (JOIN_WORDS.found)
    found: (code: string) => sentence`Pitch ${code.toUpperCase()}`,
    // JOIN_WORDS.wrong: the code typed names no pitch
    noCode:
      "No pitch with that code. Check the letters, or paste the whole link.",
    badTag: "That isn't a tag. A tag is # and 8 letters and numbers.",
    nearAsk: "Share your location to see pitches near you.",
    nearAskMore:
      "Allow it for this site, or add a city to your profile, then try again.",
    pitchCount: (n: number) =>
      n === 1 ? phrase("1 pitch.") : sentence`${n} pitches.`,
  }),
);

// ---------- the call ----------

// The query for GET pitches/list: only what is set. `point` is the device's, rounded
// to 0.01 (about a kilometre) before it leaves the page.
export function listQuery({
  filter = "all",
  q = "",
  scene = null,
  level = null,
  point = null,
  cursor = null,
  modes = false, // this page plays every mode: pitches where one is played are listed too
}: {
  filter?: string;
  q?: string;
  scene?: any;
  level?: any;
  point?: any;
  cursor?: any;
  modes?: boolean;
} = {}) {
  const query: Record<string, any> = {};
  if (modes) query.variant = "any";
  const f = filter === "scene" ? "all" : filter;
  if (f && f !== "all") query.filter = f;
  const text = String(q ?? "").trim();
  if (text) query.q = text.slice(0, 40);
  // the scene only under By scene: a tile picked there never narrows another filter
  if (filter === "scene" && scene && SCENE_ORDER.includes(scene))
    query.scene = scene;
  if (level && Object.hasOwn(LEVEL, level)) query.level = level;
  if (
    point &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    f === "near"
  ) {
    query.lat = (Math.round(point.lat * 100) / 100).toFixed(2);
    query.lon = (Math.round(point.lon * 100) / 100).toFixed(2);
  }
  if (cursor) query.cursor = String(cursor);
  return query;
}

const str = (v: string | undefined) => (typeof v === "string" && v ? v : null);
const num = (v: number | undefined) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

// One row as the screen reads it, or null for a row it cannot use (no good code).
export function readRow(r: Record<string, any> | null) {
  if (!r || typeof r !== "object" || !PITCH_CODE.test(r.code ?? ""))
    return null;
  // a mode this page does not have: nothing it could join
  if (r.variant && !hasMode(r.variant)) return null;
  const friends = Array.isArray(r.friends)
    ? r.friends
        .filter(
          (f: { name: string }) => f && typeof f.name === "string" && f.name,
        )
        .slice(0, 3)
        .map((f: Record<string, any>) => ({ name: f.name, tag: str(f.tag) }))
    : [];
  return {
    code: r.code,
    tag: str(r.tag),
    name: str(r.name),
    scene: str(r.scene) ?? "day",
    // the mode played there now, and which of its games; null where Kubb is
    variant: str(r.variant),
    game: str(r.variant && r.game),
    mode: str(r.mode),
    // a house: the api says house true and its level (API.md "The list of pitches");
    // kept here as the house's level
    house:
      r.house === true
        ? Object.hasOwn(LEVEL, r.level)
          ? r.level
          : "club"
        : Object.hasOwn(LEVEL, r.house)
          ? r.house
          : null,
    level: str(r.level),
    pin: r.pin === true,
    quick: r.quick === true,
    // a player's own pitch, and whether that player is in the game now
    backyard: r.backyard === true,
    here: r.backyard === true && r.here === true,
    players: num(r.players) ?? 0,
    watchers: num(r.watchers) ?? 0,
    seats: num(r.seats),
    free: num(r.free),
    state: str(r.state),
    score: r.score ?? null,
    friends,
    games: num(r.games) ?? 0,
    last: r.last ?? null,
    playedAt: num(r.playedAt),
    made: r.made ?? null,
    faded: r.faded === true,
    fadesAt: r.fadesAt ?? null,
    km: num(r.km),
    mine: r.mine === true,
    followed: r.followed === true,
    played: r.played === true,
    why: WHY.has(r.why) ? r.why : "open",
  };
}

// a list of rows, or one row (the api's `fallback` is the house at the level, or null)
const rows = (list: any[]) =>
  (Array.isArray(list) ? list : list ? [list] : [])
    .map(readRow)
    .filter(Boolean);

// The answer, checked: rows the screen cannot use are dropped, never the answer.
export function readList(answer: Record<string, any> | null) {
  const a = answer && typeof answer === "object" ? answer : {};
  return {
    pitches: rows(a.pitches),
    next: str(a.next),
    total: num(a.total),
    fallback: rows(a.fallback),
  };
}

// ---------- a row ----------

// The way in: the link names the mode played there, so its page opens at once.
export function pitchPath(
  row: Record<string, any>,
  { observe = false }: { observe?: boolean } = {},
) {
  const q = [
    row.variant && `variant=${row.variant}`,
    row.variant && row.game && `game=${row.game}`,
    observe && "observe=1",
  ].filter(Boolean);
  return `/p/${row.code}${q.length ? `?${q.join("&")}` : ""}`;
}

// What a row goes by (Jamie, 2026-12-10: a pitch is its name, else its tag; never a spun
// name): the typed name, a house pitch's name from the engine (pitch.houseNames), else
// the tag, shown as a tag chip. `tag` true says the text is the tag.
export function rowTitle(row: Record<string, any>, house: any = {}) {
  if (row?.quick) return { text: PICK_WORDS.quick, tag: false };
  if (row?.name) return { text: row.name, tag: false };
  if (row?.house && house[row.house as any])
    return { text: house[row.house as any], tag: false };
  if (row?.tag) return { text: row.tag, tag: true };
  return { text: PICK_WORDS.aPitch, tag: false };
}

const DAY = 86400000;
const dayStart = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const daysBefore = (at: number | string, now: number) => {
  const t = new Date(at).getTime();
  if (Number.isNaN(t)) return null;
  return Math.round((dayStart(now) - dayStart(t)) / DAY);
};

// When a pitch's last game was, as the board says it: "today", "yesterday", "Sunday"
// within the week, the month ("November") within the year, else the year.
export function whenWords(at: number | string, now = Date.now()) {
  const days = daysBefore(at, now);
  if (days == null) return null;
  if (days <= 0) return phrase("today");
  if (days === 1) return phrase("yesterday");
  const d = new Date(at);
  if (days < 7)
    return d.toLocaleDateString(localeFor("en-US"), { weekday: "long" });
  if (days < 330)
    return d.toLocaleDateString(localeFor("en-US"), { month: "long" });
  return String(d.getFullYear());
}

// How long ago, for "you played here · 2 days ago".
export function agoWords(at: number, now = Date.now()) {
  const days = daysBefore(at, now);
  if (days == null) return null;
  if (days <= 0) return phrase("today");
  if (days === 1) return phrase("yesterday");
  if (days < 7) return sentence`${days} days ago`;
  return whenWords(at, now);
}

const fadeDays = (row: Record<string, any>, now: number) => {
  if (!row.mine || !row.fadesAt) return null;
  const t = new Date(row.fadesAt).getTime();
  if (Number.isNaN(t)) return null;
  const days = Math.ceil((t - now) / DAY);
  return days >= 0 && days <= FADE_WARN_DAYS ? Math.max(1, days) : null;
};

const friendNames = (row: Record<string, any>) =>
  row.friends.map((f: Record<string, any>) => f.name).join(", ");

// The line under a row's name (the Pitches and Filters boards): what is played there first,
// the mode's game or Kubb's scene,
// then a lock and PIN on a pitch with one, then House and its level on a house pitch,
// then why the row is here (the api's `why`), from what the row carries. Parts are
// strings, and { pin: true } where the lock and "PIN" go. `filter` near adds the
// distance. sceneName(id) names the scene.
export function rowLine(
  row: Record<string, any>,
  {
    sceneName,
    now = Date.now(),
    filter,
  }: { sceneName?: any; now?: number; filter?: any } = {},
) {
  // a Backyard goes by its player's name: the line says what it is
  const parts: any[] = [
    row.backyard ? PICK_WORDS.backyard : null,
    playedName(row) ??
      (row.backyard ? null : (sceneName?.(row.scene) ?? row.scene)),
  ].filter(Boolean);
  if (row.pin) parts.push({ pin: true });
  if (row.house) parts.push(PICK_WORDS.house, LEVEL[row.house as any]);
  const W = PICK_WORDS;
  const playing = row.players > 0;
  const last = row.last ? whenWords(row.last, now) : null;
  const lived = () =>
    playing
      ? [W.playingCount(row.players)]
      : last
        ? [W.lastGame(last)]
        : [W.noGames];
  let why: any[] = [];
  // nobody on a Backyard, and its player about: that is the reason to go
  switch (row.here && !playing ? "here" : row.why) {
    case "here":
      why = playing ? [W.playingCount(row.players)] : [W.here];
      break;
    case "friends":
      why = row.friends.length
        ? [W.playing(friendNames(row))]
        : playing
          ? [W.playingCount(row.players)]
          : [];
      break;
    case "need":
      // seats free beside a match under way: who plays, not how many it "needs"
      why = [
        playing && (row.state === "playing" || row.state === "match")
          ? W.playingCount(row.players)
          : W.needs(Math.max(1, row.free ?? 1)),
      ];
      if (!row.house && MODE[row.mode]) why.push(MODE[row.mode]);
      break;
    case "busy":
      // who plays, then who watches: "1 watching" alone read as nobody playing
      why = [
        playing ? W.playingCount(row.players) : null,
        row.watchers > 0 ? W.watching(row.watchers) : null,
      ].filter(Boolean);
      break;
    case "played":
      why = [
        W.playedHere,
        row.playedAt ? agoWords(row.playedAt, now) : null,
      ].filter(Boolean);
      break;
    case "yours":
    case "following": {
      const fade = fadeDays(row, now);
      why = fade ? [W.fadesIn(fade)] : lived();
      break;
    }
    case "house":
      why = playing ? [W.playingCount(row.players)] : [];
      break;
    case "new":
      why = playing
        ? [W.playingCount(row.players)]
        : row.games
          ? [W.games(row.games)]
          : [W.noGames];
      break;
    default:
      why = playing
        ? [W.playingCount(row.players)]
        : row.games
          ? [W.games(row.games), ...(last ? [W.lastGame(last)] : [])]
          : [W.noGames];
  }
  parts.push(...why);
  if (filter === "near" && row.km != null)
    parts.push(W.km(Math.max(1, Math.round(row.km))));
  return parts;
}

// A wide screen's card (web 3.2.31; Jamie, 2026-12-20: "a grid of cards with more
// display per pitch"): what the card shows beyond the row's line, from the same row.
// `badge` goes over the picture while someone is on: { live: true, words: "Live",
// score: "3–1" } during a game (the score only when the pitch server has one), else
// { live: false, words: "Waiting" }; null when nobody is. `facts` are who is on (friends
// by name), watchers, seats free, games and the last game, less what the line already
// says. Faces are not here: the list's rows carry no kings (API.md "The list of
// pitches").
export function rowCard(
  row: Record<string, any>,
  {
    sceneName,
    now = Date.now(),
    filter,
  }: { sceneName?: any; now?: number; filter?: any } = {},
) {
  const W = PICK_WORDS;
  const playing = row.players > 0;
  let badge: any = null;
  if (playing) {
    const s = row.score;
    const whole = (n: number) => Number.isInteger(n) && n >= 0 && n <= 999;
    const score =
      s && typeof s === "object" && whole(s.A) && whole(s.B)
        ? `${s.A}\u2013${s.B}`
        : null;
    badge =
      row.state === "playing" || row.state === "match"
        ? { live: true, words: W.live, score }
        : { live: false, words: W.waiting, score: null };
  }
  const last = row.last ? whenWords(row.last, now) : null;
  const facts = [
    row.friends.length
      ? W.playing(friendNames(row))
      : playing
        ? W.playingCount(row.players)
        : null,
    row.watchers > 0 ? W.watching(row.watchers) : null,
    playing && row.free! > 0 ? W.seatsFree(row.free) : null,
    row.games > 0 ? W.games(row.games) : playing ? null : W.noGames,
    !playing && last ? W.lastGame(last) : null,
  ].filter(Boolean);
  const said = new Set(
    rowLine(row, { sceneName, now, filter }).filter(
      (p) => typeof p === "string",
    ),
  );
  return { badge, facts: facts.filter((f) => !said.has(f)) };
}

// The row's word (the Pitches board's one rule): JOIN when a seat is open, WATCH when
// the seats are full and a game is on, a chevron otherwise (the row opens the pitch's
// card). A house pitch always has a seat unless the api says none is free; any other
// pitch has one open only while someone is on it, or its player is about (a Backyard).
export function rowAction(row: Record<string, any>) {
  const live = row.house || row.players > 0 || row.here;
  if (live && (row.free == null ? !!(row.house || row.here) : row.free > 0))
    return "join";
  if (row.free === 0 && (row.state === "playing" || row.state === "match"))
    return "watch";
  return "open";
}

// ---------- the one field ----------

// What the field was given: { kind: "tag", tag } for "#K7QM3RXT"; { kind: "code", code }
// for a pitch's code or a pasted link; else { kind: "name", q } (a search inside the
// filter that is on), or { kind: "bad-tag" } for "#" and something that is no tag. A
// word that could be a code or a name is a code only when `rows` (the search's rows for
// it) is empty, so a name of eight letters still finds its pitch.
export function fieldIntent(
  text: string,
  { rows = null }: { rows?: any } = {},
) {
  const t = String(text ?? "").trim();
  if (!t) return { kind: "name", q: "" };
  if (t.startsWith("#")) {
    const tag = readTag(t);
    return tag ? { kind: "tag", tag } : { kind: "bad-tag" };
  }
  if (/\/p\//i.test(t)) {
    const code = readCode(t);
    if (code) return { kind: "code", code };
  }
  if (/\/t\//i.test(t)) {
    const m = /\/t\/([^/?#\s]+)/i.exec(t);
    const tag = m ? readTag(m[1]) : null;
    if (tag) return { kind: "tag", tag };
  }
  const code = readCode(t);
  if (code && (rows == null || rows.length === 0))
    return { kind: "code", code };
  return { kind: "name", q: t };
}

// The live search's text: a "#" or a link is not searched as a name.
export const searchText = (text: string) => {
  const t = String(text ?? "").trim();
  return t.startsWith("#") || /\/[pt]\//i.test(t) ? "" : t;
};

// ---------- empty lists and counts ----------

// A list with no rows says why in one line, and at most one way on (the States and
// Filters boards). { title, text, signIn?, make?, code? }. q: the search, which may be a
// friend's code typed in whole: then the pitch it opens; signedIn: false asks
// to sign in on Yours, Following and Played on; sceneName names a By scene pick.
export function emptyWords(
  filter: string,
  {
    q = "",
    signedIn = true,
    scene = null,
    sceneName,
  }: { q?: string; signedIn?: boolean; scene?: any; sceneName?: any } = {},
) {
  const W = PICK_WORDS;
  const code = q ? madeCode(q) : null;
  if (code) return { title: W.found(code), code };
  if (q) return { title: W.noMatch(q), text: W.noMatchMore };
  if (!signedIn && SIGNED_IN_FILTERS.includes(filter))
    return {
      title: {
        yours: phrase("Sign in to keep pitches."),
        following: phrase("Sign in to follow pitches."),
        played: phrase("Sign in to see where you played."),
      }[filter],
      text: null,
      signIn: true,
    };
  switch (filter) {
    case "playing":
      return {
        title: phrase("Nobody is playing right now."),
        text: phrase("Try a house pitch. There are always bots to play."),
      };
    case "need":
      return {
        title: phrase("No open spots right now."),
        text: phrase("Try a house pitch. There's always a spot."),
      };
    case "yours":
      return {
        title: phrase("No pitches yet."),
        text: phrase("Pitches you make show here."),
        make: true,
      };
    case "following":
      return {
        title: phrase("No pitches you follow yet."),
        text: phrase("Follow a pitch from its card and it shows here."),
      };
    case "played":
      return {
        title: phrase("No pitches played on yet."),
        text: phrase("Play a game signed in and its pitch shows here."),
      };
    case "near":
      return {
        title: phrase("No pitches near you yet."),
        text: phrase("Make one with New pitch and pick Nearby."),
      };
    case "new":
      return { title: phrase("No new pitches right now."), text: null };
    case "house":
      return { title: phrase("No house pitches right now."), text: null };
    case "scene":
      return {
        title: scene
          ? sentence`No ${sceneName?.(scene) ?? scene} pitches right now.`
          : phrase("Pick a scene."),
        text: null,
      };
    default:
      return { title: phrase("No pitches right now."), text: null };
  }
}

// The line under a whole list that a filter or a search narrowed ("3 pitches you
// follow.", "4 pitches."); none under All.
export function countWords(
  filter: string,
  n: number,
  { q = "" }: { q?: string } = {},
) {
  if (typeof n !== "number" || n < 1) return null;
  if (q) return PICK_WORDS.pitchCount(n);
  const one = n === 1;
  switch (filter) {
    case "following":
      return one
        ? phrase("1 pitch you follow.")
        : sentence`${n} pitches you follow.`;
    case "yours":
      return one
        ? phrase("1 pitch you made.")
        : sentence`${n} pitches you made.`;
    case "played":
      return one
        ? phrase("1 pitch you played on.")
        : sentence`${n} pitches you played on.`;
    case "all":
      return null;
    default:
      return PICK_WORDS.pitchCount(n);
  }
}

// Keep the original rank when pages overlap during a rolling server update.
export function appendRows(previous: ListedPitch[], incoming: any[]) {
  const seen = new Set(previous.map((row: ListedPitch) => row.code));
  return [
    ...previous,
    ...incoming.filter(
      ({ code }: { code?: any }) => !seen.has(code) && seen.add(code),
    ),
  ];
}
