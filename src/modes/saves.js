// A game mode's games against the computer, on this device (docs/MODES.md "Games"): the
// one being played, kept after every action under the mode's own key, and the last few
// finished. Never Kubb's kept match (src/game/solo-save.js), which this neither reads nor
// writes, and never sent anywhere.
import { saveOf } from "../game/solo-save.js";
import { prefs } from "../game/prefs.js";

export const FINISHED = 12;
const openKey = (id) => `mode:${id}:game`;
const doneKey = (id) => `mode:${id}:done`;

// Keep the game being played in mode `id`, with its few words (the module's `brief`) and
// the computer's level. A finished one leaves the slot for the list of finished games.
// Another game in the slot is another tab's, begun or gone on with since: it is written
// over only by a `claim` (this tab begins its game, or goes on with it).
export function keepModeGame(
  id,
  game,
  engine,
  {
    rev = null,
    brief = null,
    level = null,
    claim = false,
    now = Date.now(),
  } = {},
  store = prefs,
) {
  const s = saveOf(game, engine);
  if (!s) return false;
  const save = { ...s, variant: id, rev, brief, level, at: now };
  const cur = store.get(openKey(id), null);
  if (!save.over) {
    if (!claim && cur?.id && cur.id !== save.id) return false;
    store.set(openKey(id), save);
    return true;
  }
  if (cur?.id === save.id) store.set(openKey(id), null);
  const done = finishedModeGames(id, store).filter((g) => g.id !== save.id);
  store.set(
    doneKey(id),
    [{ id: save.id, at: now, brief, level }, ...done].slice(0, FINISHED),
  );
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
