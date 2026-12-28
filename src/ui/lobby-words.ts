// The lobby's words and the plain rules behind its seats (web 3.1.4, the redesign's
// "A pitch with friends" boards LWait to LGuest and LTablet; docs/MULTIPLAYER.md "The
// lobby"). The screen is src/ui/lobby.tsx; the Lobby class Pitch drives is
// src/ui/lobby.ts. Everything here is plain data and functions, so the node tests and
// the Apple apps' mirror read one list.
import type { Sides } from "../engine/answers.ts";
import type { Doc, Member, Options } from "../net/types.ts";
import { phrase, sentence, wordRows, wordTable } from "../game/translate.ts";
import { bot } from "./bot-words.ts";
import { optionLabel } from "../net/lobby.ts";
import { THROW_WORD, THROW_LOCKED } from "../game/throw-level.ts";

// Us and Them (Jamie, 2026-12-14): your own side is Us; someone with no seat reads the
// teams' names.
export const SIDE_WORD = wordTable({ us: "Us", them: "Them" });

// "Wind", "Wind and Kubb Stacking", "A, B and C"
const andList = (xs: string[]) =>
  xs.length < 2
    ? (xs[0] ?? "")
    : sentence`${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;

export const LOBBY_TEXT = wordTable({
  back: "Back",
  menu: "Pitch menu",
  play: "PLAY",
  ready: "READY",
  notReady: "NOT READY",
  // the note over PLAY (the LWait board)
  openSeats: (n: number) =>
    n === 1
      ? phrase("1 seat open: tap it to fill")
      : sentence`${n} seats open: tap to fill`,
  tapSeat: "Tap a seat to play",
  emptySide: (side: string, botName: string) =>
    sentence`${side}: ${botName} plays`,
  starts: (host: string) => sentence`${host} starts the game`,
  hostStarts: "The host starts the game",
  // a game with a lane for each player
  fills: "Bots take the empty places.",
  readyCount: (n: number) =>
    n === 1 ? phrase("1 friend ready") : sentence`${n} friends ready`,
  quick: "Quick Pitch",
  quickLine: "today only",
  quickNote: "Sign in to make a pitch that lasts.",
  house: "House",
  pin: "PIN",
  modes: wordTable({
    invite: "Invite only",
    open: "Open pitch",
    nearby: "Nearby",
  }),
  // the seat (the GSeat part)
  fill: "Tap to fill",
  sit: "Tap to sit",
  you: "you",
  owner: "owner",
  host: "host",
  guest: "guest",
  bot: "bot",
  away: "away",
  isReady: "ready",
  throwLine: (t: string) =>
    sentence`${THROW_WORD[t] ?? THROW_WORD.standard} throw`,
  // the box's foot
  game: "This game",
  watching: "Watching",
  watchNone: "Nobody",
  // you with no seat and nobody else watching (the line shows only while someone
  // watches, web 3.1.21, and you are someone: your row opens your card)
  watchYou: "You",
  more: (n: number) => sentence`and ${n} more`,
  // the seat cards (LSeatOpen, LSeatPerson, LSeatBot)
  fillTitle: "Fill this seat",
  invite: "INVITE BY LINK",
  tellTag: "Or tell them the tag",
  orBot: "Or add a bot",
  sitHere: "SIT HERE",
  profile: "VIEW PROFILE",
  moveTo: (side: string) => sentence`MOVE TO ${side.toUpperCase()}`,
  remove: "REMOVE FROM PITCH",
  removeBot: "REMOVE BOT",
  level: "Level",
  done: "DONE",
  // Spectators see the team’s literal name, even when it matches a side label.
  withSide: (word: string, seated = true) => {
    if (seated && word === SIDE_WORD.us) return phrase("with us");
    if (seated && word === SIDE_WORD.them) return phrase("with Them");
    return sentence`with ${word}`;
  },
  yourThrow: "Your throw",
  // MENU's Throw row while a match this player plays runs (the pitch keeps the level)
  throwLocked: THROW_LOCKED,
  shuffleName: "NEW NAME",
  sitOut: "SIT OUT",
  noProfile: "No profile yet.",
  // the pitch menu (LMenu)
  madeBy: (name: string) => sentence`made by ${name}`,
  share: "Share",
  shareLine: (tag: string | null) =>
    tag ? sentence`Link and tag ${tag}` : phrase("The link"),
  shareGo: "SHARE",
  options: "Options",
  optionsLine: (line: string) => sentence`For this game: ${line}`,
  edit: "EDIT",
  view: "VIEW",
  changeScene: "Change scene",
  change: "CHANGE",
  pinLine: "Set when the pitch was made",
  pinOn: "ON",
  shuffle: "Shuffle teams",
  shuffled: "Teams shuffled.",
  noShuffle: "Could not shuffle. Try again.",
  shuffleGo: "SHUFFLE",
  lastGame: "Last game",
  replayLine: "Watch the replay",
  replay: "REPLAY",
  card: "This pitch",
  cardLine: "Follow, players, games",
  // FOLLOW in the head (Follow a pitch, 2026-12-19): signed in, on a pitch with a
  // record that is not your own; a tap follows and asks this browser for notifications
  follow: "FOLLOW",
  following: "FOLLOWING",
  followOn: "Following. You'll get a notification when a player comes.",
  followQuiet: "Following. Find it under Following on Pitches.",
  followDenied:
    "Following. Notifications are blocked for this site in your browser's settings.",
  followNoPush: "Following. This browser can't show notifications.",
  unfollowed: "Not following this pitch.",
  followTooMany:
    "You follow 50 pitches, the most there can be. Unfollow one first.",
  followFailed: "Couldn't do that. Try again.",
  followPin: "This pitch has a PIN. Play here first, then follow it.",
  followOff: "The host took you off this pitch, so you can't follow it.",
  get open() {
    return phrase("OPEN", "action");
  },
  games: "Games",
  // the options card (LOptions)
  optionsTitle: "This game",
  optionsSub: "For the next game only",
  sides: "Sides",
  sidesChoice: (n: number) => sentence`${n} v ${n}`,
  setBy: (host: string) => sentence`${host} sets these.`,
  // a setting the newest engine has and the next game's does not: a player here
  // carries only an older engine, so the game plays on it (docs/ENGINES.md "A setting
  // an older pitch lacks"). Kept in the document, shown, never dropped.
  newerValue: "Not on this pitch",
  newerNote: (version: string) =>
    sentence`Needs every player on version ${version}.`,
  // under the seats while such a setting is on: no names, nobody at fault
  newerOff: (names: string[]) =>
    sentence`${andList(names)} ${phrase(names.length > 1 ? "are" : "is")} off for this game: not every player has the newest Throwing Wood.`,
  teamName: (side: string) => sentence`${side} plays as`,
  // who is watching
  watchingTitle: (n: number) => sentence`Watching · ${n}`,
  rows: wordTable({
    opening: "First turns",
    raising: "Raising",
    wind: "Wind",
    togo: "Throw for first",
    stacking: "Kubb Stacking",
  }),
  values: {
    opening: wordTable({ "2-4-6": "2-4-6", six: "6 batons" }),
    raising: wordTable({ hand: "By hand", auto: "Auto" }),
  },
  notes: {
    opening: wordTable({
      "2-4-6": "The first team throws 2 batons, the next 4, then 6 each.",
      six: "Every turn is 6 batons, the first one too.",
    }),
    togo: wordTable({
      on: "A throw at the king picks who goes first.",
      off: "Team A throws first.",
    }),
    // Jamie's words for the setting (2026-12-20)
    stacking: wordTable({
      on: "When thrown kubbs touch in the opposing half, stand them together as a stack where they landed, making them easier to knock down.",
      off: "When thrown kubbs touch in the opposing half, stand them together as a stack where they landed, making them easier to knock down.",
    }),
  },
  // the "This game" line: "2 v 2 · 2-4-6 · wind off"
  line: {
    opening: wordTable({ "2-4-6": "2-4-6", six: "6 batons" }),
    raising: wordTable({ hand: null, auto: "raise auto" }),
    wind: (v: string) => sentence`wind ${optionLabel("wind", v).toLowerCase()}`,
    togo: wordTable({ on: "throw for first" }),
    stacking: wordTable({ on: "kubb stacking" }),
  },
});
const L = LOBBY_TEXT;

// ---------- bots (engine 0.17; docs/SYSTEM.md "Computer seats") ----------

export const LEVEL_WORD = wordTable({
  kid: "Kid",
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
});
export const BOT_LEVELS = wordRows([
  ["beginner", "Beginner"],
  ["club", "Club"],
  ["pro", "Pro"],
]);
export const botLevelName = (level: any) =>
  sentence`${BOT_LEVELS.find(([v]) => v === level)?.[1] ?? phrase("Club")} Bot`;
// How each bot level plays: the line in a bot's card.
export const BOT_PLAYS = {
  beginner: wordTable({ line: "Tosses its kubbs and misses plenty." }),
  club: wordTable({
    line: "Hits its share and drops its kubbs in loose groups.",
  }),
  pro: wordTable({ line: "Rarely misses. Drops tight groups." }),
};
// The Computer row: the level of the bot on a side nobody sits on, while one is empty;
// with no empty side and a seat on the pitch, a Kid match switch only to turn off one a
// document already holds (docs/MULTIPLAYER.md "Kid matches").
export const COMPUTER_ROW = wordTable({
  empty: "An empty side plays as",
  kid: "Kid match",
});
export const KID_SWITCH = wordRows([
  ["off", "Off"],
  ["on", "On"],
]);

const TEAM_LABEL = wordTable({ A: "Team A", B: "Team B" });
const teamWord = (side: string) => TEAM_LABEL[side] ?? side;

// What the host's changes say, once, to a screen reader.
export const SEAT_SAYS = {
  add: (name: string, side: string, level: string) =>
    sentence`${name} joins ${teamWord(side)} at ${LEVEL_WORD[level] ?? level}.`,
  level: (name: any, level: string | number) =>
    sentence`${name} now plays at ${LEVEL_WORD[level] ?? level}.`,
  up: (name: any) => sentence`${name} moves up.`,
  down: (name: any) => sentence`${name} moves down.`,
  across: (name: string, side: string) =>
    sentence`${name} moves to ${teamWord(side)}.`,
  remove: (name: any) => sentence`${name} is off the team.`,
};

// A seat read as one thing: "Bold Birch, computer, Pro, 2 of 3 in Team A".
export function seatSpoken(
  name: string,
  level: string,
  place: number,
  of: number,
  side: string,
) {
  return sentence`${name}, ${bot("computer")}, ${LEVEL_WORD[level] ?? level}, ${place} of ${of} in ${teamWord(side)}`;
}
// A generated seat name's words: "Bold Birch · computer · Pro".
export function seatLine(name: string, level: string) {
  return `${name} · ${bot("computer")} · ${LEVEL_WORD[level] ?? level}`;
}

// ---------- the head ----------

// The line under the pitch's name (the LWait board): "Park · Open pitch · #K2M8QXRT",
// with the lock and "PIN" when it has one; a house pitch's "Park · House · Club", a
// Quick Pitch's "Park · today only". The tag goes on only when the title is the name.
export function headFacts({
  scene,
  mode = null,
  pin = false,
  quick = false,
  house = null,
  tag = null,
}: {
  scene?: any;
  mode?: any;
  pin?: boolean;
  quick?: boolean;
  house?: any;
  tag?: any;
}) {
  if (quick) return { words: [scene, L.quickLine], pin: false, tag: null };
  if (house)
    return {
      words: [scene, L.house, LEVEL_WORD[house] ?? house],
      pin: false,
      tag: null,
    };
  return {
    words: [scene, mode ? L.modes[mode] : null].filter(Boolean),
    pin: !!pin,
    tag: tag ?? null,
  };
}

// "2 v 2 · 2-4-6 · wind off" (the foot of the seats and the menu's Options row). A side with
// more on it than the host's Sides is counted as it sits, the viewer's own first
// (`seated`): "2 v 1".
export function gameLine(
  options: Options,
  { sides = null, seated = [] }: { sides?: any; seated?: any[] } = {},
) {
  const W = L.line;
  const [us, them] = seated.map((n) => Math.max(1, n));
  return [
    sides && Math.max(0, ...seated) > sides
      ? sentence`${us} v ${them}`
      : sides
        ? L.sidesChoice(sides)
        : null,
    W.opening[options.opening] ?? null,
    W.raising[options.raising] ?? null,
    options.wind ? W.wind(options.wind) : null,
    W.togo[options.togo] ?? null,
    W.stacking[options.stacking] ?? null,
  ]
    .filter(Boolean)
    .join(" · ");
}

// A room's display (an Apple TV, an iPad showing the pitch: `me.screen`, PROTOCOL.md
// "me") is on the pitch as a member, and nobody who watches.
export const isScreen = (m: Record<string, any>) => m?.me?.screen === true;

// The people on a pitch who watch: every member here with no seat in `teams`, but a display.
export const watchersOf = (members: Member[], { A, B }: Record<string, any>) =>
  members.filter(
    (m: Record<string, any>) =>
      m.connected !== false &&
      !A.includes(m.id) &&
      !B.includes(m.id) &&
      !isScreen(m),
  );

// "Lea Moss, Tom Reyes and 4 more"
export function watchingLine(names: string[]) {
  if (!names.length) return L.watchNone;
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} ${L.more(names.length - 2)}`;
}

// ---------- the seats ----------

// The Sides choices (the LOptions board), the Backyard's own.
export const SIDES = [1, 2, 3, 6];
export const TEAM_MAX = 6;

// How many seats a side shows: the host's Sides, kept as the document's own top-level
// `sides` (src/net/lobby.ts setSides), else one. A side never shows fewer seats than it
// has players.
export function sidesOf(doc: Doc) {
  const n = doc?.sides;
  return SIDES.includes(n) ? n : 1;
}

// The seats as the screen lays them out: each side's players in throwing order, then
// its open seats. ids: { A: [...], B: [...] } who sits; sides: the host's Sides;
// unseated: this viewer has no seat (a player who just arrived), who is given a seat to
// tap on any side with room, so they can always sit.
//
// open: the seats that keep PLAY off: those on a side someone already sits on, up to
// Sides (LWait: "1 seat open: tap it to fill"). A side with nobody is played by a bot,
// as before, so its open seats wait for nobody.
export function seatPlan(
  ids: any,
  sides: number,
  {
    unseated = false,
    most = TEAM_MAX,
  }: { unseated?: boolean; most?: number } = {},
) {
  const plan: Record<string, any> = { A: [], B: [], open: 0, empty: [] };
  for (const side of ["A", "B"]) {
    const list = ids[side] ?? [];
    for (const id of list) plan[side].push({ id });
    let free = Math.max(0, Math.min(most, sides) - list.length);
    if (list.length && free) plan.open += free;
    if (!list.length) plan.empty.push(side);
    if (unseated && !free && list.length < most) free = 1;
    for (let i = 0; i < free; i++) plan[side].push({ open: true });
  }
  return plan;
}

// Sides the host may pick: none smaller than a side already is.
// `seats`: the most a side takes in the game being played.
export function sidesChoices(ids: Record<string, any>, seats = TEAM_MAX) {
  const most = Math.max(ids.A?.length ?? 0, ids.B?.length ?? 0);
  return SIDES.filter((n) => n <= seats).map((n) => [
    n,
    L.sidesChoice(n),
    n < most,
  ]);
}

// Shuffle teams (the LMenu board): the same people and bots, each side keeping its
// size, dealt at random. rand() is Math.random's shape. Returns { A, B }.
export function shuffled(
  ids: Sides<string[]>,
  rand: (...args: any[]) => any = Math.random,
) {
  const all = [...(ids.A ?? []), ...(ids.B ?? [])];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const n = ids.A?.length ?? 0;
  return { A: all.slice(0, n), B: all.slice(n) };
}

// A side's word for this viewer: Us and Them while you sit; the teams' names while you
// do not.
export function sideWords(
  mySide: string | null,
  teamName: (...args: any[]) => any,
) {
  if (mySide === "A") return { A: SIDE_WORD.us, B: SIDE_WORD.them };
  if (mySide === "B") return { A: SIDE_WORD.them, B: SIDE_WORD.us };
  return { A: teamName("A"), B: teamName("B") };
}
