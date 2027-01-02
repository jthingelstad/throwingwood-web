// A match against the computer, kept on the device after every action (QA, 2026-11-22;
// the iPhone app keeps its own the same way, its docs/MATCH.md "Saving"): reloading the
// page, or opening PLAY NOW or the solo link again, offers it back with RESUME and NEW
// MATCH. The save is the match's start, every action and the hash after it and the
// snapshot after the last, which comes back through the engine's strict door
// (`Game.resumeMatch`, `restoreChecked`). Storage that is blocked or full never stops
// play: the save is skipped and the match goes on (prefs.ts guards every read and write).
//
// Every save and every record waiting to be sent carries the match's identity (`id`, its
// seed and start, matchId), and every step that clears or marks one checks it, so one
// match never clears or marks another's (Codex on #117: a REMATCH made while the last
// match's record was still on its way had its save cleared, or marked over).
//
// One kept match a device, the newest wins: a match claims the slot when it starts or is
// resumed (claim), and after that writes only while the slot is still its own, its own
// tab's or empty (a save names the tab that wrote it, `tab`, a random id a page load).
// A match in another tab that finds the slot taken stops being kept and is told once
// (main.js startSolo). A match being played holds a lock on its id (match-lock.ts), so
// another tab never offers it for RESUME, nor sends its record, while it is live there.
//
// A finished match's record is kept apart (`soloPending`, by id: the message as sent)
// until the api has kept it, so a REMATCH, a reload or a closed tab never loses it nor
// sends it twice from here: it is tried when the match ends and once more on a later
// load (`tries` is counted before each send, so a send cut off by leaving the page
// counts), then dropped with a warning.
import { sentence, wordTable } from "./translate.ts";
import { bot } from "../ui/bot-words.ts";
import { prefs } from "./prefs.ts";
import { compareMinor, majorMinor } from "../engine/registry.ts";

export const SAVE_KEY = "soloMatch";
// A match from a newer engine than the page carries, set aside when another match takes
// the slot (a page of the version before, after a newer one).
export const NEWER_KEY = "soloMatchNewer";
export const PENDING_KEY = "soloPending";
export const SAVE_VERSION = 1;
export const RECORD_TRIES = 2;
export const UNSURE_KEPT = 8; // records waiting to learn whose they are (holdPending)

// A match's identity from its first snapshot: the seed and the start, which no two
// matches share.
export function matchId(startText: string | undefined) {
  try {
    const o = JSON.parse(startText!)?.opts;
    const s = o?.start;
    if (!o || o.seed == null || !s) return null;
    return `${o.seed}@${s.year}-${s.month}-${s.day}T${s.hour}:${s.min}`;
  } catch {
    return null;
  }
}

// The save for a match (game.trail in a solo match), or null. It is written as each
// action is tracked, before its throw plays, so the page's need may still be the one
// before: whether the match is over is the engine's (`over`), and a match that is over
// is kept until its end is shown (main.js startSolo).
export function saveOf(game: Record<string, any>, engine: string | null) {
  const t = game.trail;
  if (game.mode !== "match" || t?.kind !== "match" || !t.now) return null;
  const id = matchId(t.start);
  if (!id) return null;
  let over = false;
  try {
    over = game.engine.need()?.kind === "over";
  } catch {
    over = game.need?.kind === "over";
  }
  return {
    v: SAVE_VERSION,
    id,
    over,
    engine,
    start: t.start,
    actions: t.actions,
    hashes: t.hashes,
    snap: t.now,
    turn: game.need?.turn ?? null,
    scene: game.viewData?.scene ?? null,
  };
}

// Write `save` (as tab `tab`'s) unless the slot holds another tab's other match and this
// is not a claim. A tab's own earlier match it may always replace. Returns whether it
// was written. `engines`: the ones the page carries; a whole match in the slot from a newer
// one than all of them is set aside before the claim, never written over ("unkept" if it
// cannot be: nothing was written).
export function keepSave(
  save: Record<string, any>,
  {
    claim = false,
    tab = null,
    engines = [],
  }: { claim?: boolean; tab?: any; engines?: any[] } = {},
  store: any = prefs,
) {
  if (!save) return false;
  const cur = store.get(SAVE_KEY, null);
  const mine =
    !cur?.id || cur.id === save.id || (tab != null && cur.tab === tab);
  if (!claim && !mine) return false;
  if (cur && cur.id !== save.id && isNewer(cur, minors(engines))) {
    store.set(NEWER_KEY, cur);
    // no room for it there (prefs.ts drops a failed write unsaid): it stays in the slot,
    // and this match goes on unkept, as with any full storage
    if (store.get(NEWER_KEY, null)?.id !== cur.id) return "unkept";
  }
  store.set(SAVE_KEY, tab != null ? { ...save, tab } : save);
  return true;
}

// Clear the slot if it holds match `id` (any match with no id: the save is being dropped).
// A match set aside goes only by its own id.
export function clearSave(id: any = null, store: any = prefs) {
  if (id != null) {
    if (store.get(NEWER_KEY, null)?.id === id) store.set(NEWER_KEY, null);
    const cur = store.get(SAVE_KEY, null);
    if (cur && cur.id !== id) return false;
  }
  store.set(SAVE_KEY, null);
  return true;
}

const minors = (engines: any) =>
  [].concat(engines).filter((e) => majorMinor(e) === e);

const isWhole = (s: Record<string, any>) =>
  s.v === SAVE_VERSION &&
  typeof s.start === "string" &&
  typeof s.snap === "string" &&
  Array.isArray(s.actions) &&
  Array.isArray(s.hashes) &&
  s.actions.length === s.hashes.length &&
  s.id === matchId(s.start);

// How a whole save's engine stands to every one the page carries: older or newer than all.
const beyond = (s: Record<string, any>, carried: string[], sign: number) => {
  const mm = majorMinor(s.engine);
  return (
    isWhole(s) &&
    !!mm &&
    mm === s.engine &&
    carried.length > 0 &&
    carried.every((e: string) => Math.sign(compareMinor(mm, e)) === sign)
  );
};
const isNewer = (s: Record<string, any>, carried: string[]) =>
  beyond(s, carried, 1);

// Whether the slot holds a newer version's match: another match may start, and its claim
// sets that one aside (keepSave).
export function newerKept(engines: any, store: any = prefs) {
  const s = store.get(SAVE_KEY, null);
  return !!s && isNewer(s, minors(engines));
}

// The kept match, { save, old, newer }. `save` if it can be offered: this version's, on an
// engine this page carries (`engines`, a major.minor or a list of them: a match kept on
// 1.4 goes on on 1.4, docs/ENGINES.md), whole (as many hashes as actions, a snapshot,
// an id). Anything else is dropped, and `old` says whether it was a whole match made on
// an engine older than every one this page carries (which it carries:
// docs/ENGINES.md): that one is refused cleanly, never silently (OLD_SAVE_WORDS, told
// once by main.js startSolo); a broken save goes without a word, as before.
// `newer`: a whole match made on an engine newer than every one this page carries (a page
// of the version before, after the newer one was open here). It is left where it is
// (NEWER_SAVE_WORDS); starting another match sets it aside (keepSave), and it is offered
// again once the slot is empty on a page that carries its engine.
export function keptSave(engines: any, store: any = prefs) {
  const carried: any[] = minors(engines);
  let s = store.get(SAVE_KEY, null);
  if (!s) {
    s = store.get(NEWER_KEY, null);
    if (!s || !carried.includes(s.engine))
      return { save: null, old: false, newer: false };
    store.set(SAVE_KEY, s);
    // only once it is there: with no room for both it is offered from where it is
    if (store.get(SAVE_KEY, null)?.id === s.id) store.set(NEWER_KEY, null);
  }
  if (isWhole(s) && carried.includes(s.engine))
    return { save: s, old: false, newer: false };
  if (isNewer(s, carried)) return { save: null, old: false, newer: true };
  clearSave(null, store);
  return { save: null, old: beyond(s, carried, -1), newer: false };
}

// The match a resume card offered, read again for the slot's guard (takeSlot): the slot's,
// or the one set aside while there was no room to bring it back (keptSave).
export function offeredSave(store: any = prefs) {
  return store.get(SAVE_KEY, null) ?? store.get(NEWER_KEY, null);
}

// The engines a kept match can go on on here: the page's `own`, and of those on trial only
// the one it was made on, so another trial never makes a newer version's match look old.
export function engineKeeps(trials: string[], own: string[], store = prefs) {
  const made = offeredSave(store)?.engine;
  return [...trials.filter((mm) => mm === made), ...own];
}

// The kept match if it can be offered (keptSave's `save`), or null.
export function readSave(engines: any, store: any = prefs) {
  return keptSave(engines, store).save;
}

// ---------- records waiting to be sent ----------

const pendingMap = (store: Record<string, any>) => {
  const m = store.get(PENDING_KEY, null);
  return m && typeof m === "object" ? m : {};
};

export function pendingRecords(store: any = prefs) {
  return Object.entries(pendingMap(store)).map(([id, p]) => ({ id, ...p }));
}

// A record about to be sent: kept with its try counted first.
export function addPending(
  id: string,
  message: Record<string, any>,
  store: any = prefs,
) {
  const m = pendingMap(store);
  m[id] = { message, tries: (m[id]?.tries ?? 0) + 1 };
  store.set(PENDING_KEY, m);
  return m[id].tries;
}

// A match that ended with nobody known to be signed in or out (offline, or a failed account
// read): kept until an answer says whose it is, however many loads that takes, and never sent
// before. No try is counted. `guest`: its line should it be a guest's (guest-games.ts), but
// for the message. The newest UNSURE_KEPT stay, without their positions, which only make the
// api's check quicker (src/net/positions.ts).
export function holdPending(
  id: string,
  message: Record<string, any>,
  guest: any = null,
  store: any = prefs,
) {
  const m = pendingMap(store);
  const { positions: _, ...g } = message.g ?? {};
  delete m[id];
  m[id] = { message: { ...message, g }, tries: 0, unsure: true, guest };
  const ids = Object.keys(m).filter((k) => m[k]?.unsure);
  for (const old of ids.slice(0, -UNSURE_KEPT)) delete m[old];
  store.set(PENDING_KEY, m);
}

// Whose a held match is, now known: an account's (`owner`), or a guest's (null). The try
// about to be made is counted.
export function bindPending(
  id: string,
  owner: string | null,
  store: any = prefs,
) {
  const m = pendingMap(store);
  const p = m[id];
  if (!p?.message || p.message.forAccount || !(owner || p.unsure)) return;
  const message = owner ? { ...p.message, forAccount: owner } : p.message;
  m[id] = { message, tries: p.unsure ? 1 : p.tries };
  store.set(PENDING_KEY, m);
}

export function dropPending(id: string, store: any = prefs) {
  const m = pendingMap(store);
  if (!(id in m)) return;
  delete m[id];
  store.set(PENDING_KEY, m);
}

// The resume card's words (cards.ts resume).
export const RESUME_WORDS = wordTable({
  get kicker() {
    return bot("PLAY THE COMPUTER");
  },
  title: "Your match is waiting",
  text: (s: { turn: number }, sceneName: string) => {
    const where = [sceneName, s.turn ? sentence`turn ${s.turn}` : null]
      .filter(Boolean)
      .join(", ");
    return sentence`${bot("A match against the computer is kept on this device")}${where ? ` (${where})` : ""}. Carry on where you left off, or start a new one.`;
  },
  resume: "RESUME",
  fresh: "NEW MATCH",
});

// A kept match made on an older engine than the page carries (keptSave's `old`), told
// once on the way to the normal start: the old replay's sentence (OLD_REPLAY in
// src/replay/player.ts), said of a match to continue.
export const OLD_SAVE_WORDS = wordTable({
  kicker: "PLAY THE COMPUTER",
  title: "Can't continue this match",
  text: "This match was made on an older version of the game and can no longer be continued.",
  ok: "OK",
});

// A kept match made on a newer engine than the page carries (keptSave's `newer`), told on
// the way to the normal start until another match is started.
export const NEWER_SAVE_WORDS = wordTable({
  kicker: "PLAY THE COMPUTER",
  title: "Your match is still kept",
  text: "It was made on a newer version of the game, so it can't go on in this one. It stays on this device until the newer version is open here again. You can play another match now.",
  ok: "OK",
});

// A match in another tab, told once when it finds the slot taken by a newer one.
export const YIELD_WORDS = wordTable({
  kicker: "PLAY THE COMPUTER",
  title: "Open in two tabs",
  text: "Only the newer match is saved. You can finish this one, but don't reload.",
  back: "BACK TO THE MATCH",
});
