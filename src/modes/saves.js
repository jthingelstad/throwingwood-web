// A game mode's games against the computer, on this device (docs/MODES.md "Games"): the
// one being played, kept after every action under the mode's own key, and the last few
// finished. Never Kubb's kept match (src/game/solo-save.js), which this neither reads nor
// writes. A finished game goes to the account from its page (solo.js), not from here.
import { saveOf } from "../game/solo-save.js";
import { prefs } from "../game/prefs.js";
import { keepPosition } from "../net/positions.js";

// Reloading the tab on its finish card must not start the next race or
// submit this one twice. Keep only the final snapshot on this history
// entry. A new visit to the same address has no result.
export function raceResult(id, history = globalThis.history) {
  const saved = history?.state?.raceResult;
  return saved?.variant === id && typeof saved.snap === "string" ? saved : null;
}
export function showRaceResult(result, history = globalThis.history) {
  try {
    history?.replaceState({ ...history.state, raceResult: result }, "");
  } catch {
    // Private browsing or a full history quota. The finished games list
    // and the pending recording remain independent of this view.
  }
}

export const FINISHED = 12;
const openKey = (id) => `mode:${id}:game`;
const doneKey = (id) => `mode:${id}:done`;

// Keep the game being played in mode `id`, with its few words (the module's `brief`), the
// computer's level, how many computers (the module's `rivals`, where it is not one) and the options picked for it (options.js). A finished one keeps the slot until its end has been shown
// (finishModeGame), so a page closed during the last throw still ends and sends it.
// Another game in the slot is another tab's, begun or gone on with since: it is written
// over only by a `claim` (this tab begins its game, or goes on with it).
export function keepModeGame(
  id,
  game,
  engine,
  {
    owner = undefined,
    // who is signed in was not known yet when it was kept: `owner` says nothing (solo.js)
    unsure = false,
    rev = null,
    brief = null,
    rivals = null,
    level = null,
    options = null,
    claim = false,
    now = Date.now(),
  } = {},
  store = prefs,
) {
  keepPosition(game.trail, game.engine); // for the api's check of it (src/net/positions.js)
  const s = saveOf(game, engine);
  if (!s) return false;
  const save = {
    ...s,
    variant: id,
    ...(owner === undefined ? {} : { owner }),
    ...(unsure ? { unsure } : {}),
    rev,
    brief,
    rivals,
    level,
    options,
    at: now,
  };
  const cur = store.get(openKey(id), null);
  if (!claim && cur?.id && cur.id !== save.id) {
    if (save.over) addFinished(id, save, store);
    return save.over;
  }
  store.set(openKey(id), save);
  return true;
}

// The api has finished game `gameId` as `apiId`: Games lists it once (online-games.js).
export function sentModeGame(id, gameId, apiId, store = prefs) {
  const list = finishedModeGames(id, store);
  const g = list.find((x) => x.id === gameId);
  if (!g || !apiId) return false;
  g.sent = apiId;
  store.set(doneKey(id), list);
  return true;
}

// The mode a record on its way to the api was played in (src/net/record.js's message), or
// null for a match of Kubb.
export function modeOfRecord(message) {
  try {
    return JSON.parse(message.g.start).opts.variant ?? null;
  } catch {
    return null;
  }
}

// Whether a record can still be played again by the api: its start and every action.
export const wholeRecord = (message) =>
  !["history", "late-actions"].some((x) => message?.g?.dropped?.includes(x));

function addFinished(
  id,
  { id: gameId, at, brief, rivals, level, options },
  store,
) {
  const done = finishedModeGames(id, store).filter((g) => g.id !== gameId);
  store.set(
    doneKey(id),
    [{ id: gameId, at, brief, rivals, level, options }, ...done].slice(
      0,
      FINISHED,
    ),
  );
}

// Game `gameId` of mode `id` has ended here: out of the slot, into the finished games.
export function finishModeGame(id, gameId, store = prefs) {
  const s = store.get(openKey(id), null);
  if (!s?.over || s.id !== gameId) return false;
  store.set(openKey(id), null);
  addFinished(id, s, store);
  return true;
}

// The kept game, or null. `refused` says it cannot go on: another engine, or other rules
// (`rev`) than this page's. It stays until a new game takes its place.
export function keptModeGame(
  id,
  { engine = null, rev = null } = {},
  store = prefs,
) {
  const s = store.get(openKey(id), null);
  if (
    s?.variant !== id ||
    typeof s.start !== "string" ||
    typeof s.snap !== "string" ||
    !Array.isArray(s.actions) ||
    s.actions.length !== s.hashes?.length
  )
    return null;
  const refused =
    (engine != null && s.engine !== engine) || (rev != null && s.rev !== rev);
  return refused ? { ...s, refused } : s;
}

export function finishedModeGames(id, store = prefs) {
  const list = store.get(doneKey(id), null);
  return Array.isArray(list) ? list.filter((g) => g?.id && g.at) : [];
}

export const dropModeGame = (id, store = prefs) => store.set(openKey(id), null);

// ---------- what the player picked ----------

export const pickedMode = (store = prefs) => store.get("mode", null);
export const pickMode = (id, store = prefs) => store.set("mode", id);

// The computer's level in a mode: the one picked last, else the mode's own.
export function modeLevel(mod, store = prefs) {
  const kept = store.get("modeLevels", null)?.[mod?.id];
  return kept ?? mod?.home?.level ?? "beginner";
}
export function setModeLevel(id, level, store = prefs) {
  store.set("modeLevels", { ...store.get("modeLevels", null), [id]: level });
}

// What was picked last of a mode's options (options.js): { [option]: value }.
export const modeOptions = (id, store = prefs) =>
  store.get("modeOptions", null)?.[id] ?? {};
export function setModeOption(id, option, value, store = prefs) {
  const all = store.get("modeOptions", null);
  store.set("modeOptions", {
    ...all,
    [id]: { ...all?.[id], [option]: value },
  });
}
