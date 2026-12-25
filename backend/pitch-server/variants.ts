// Game modes on the service (Throwing Wood 4.0 preview, MODES.md on the workstream's main;
// backend/api/API.md "Modes"). In code, on the wire and in storage a mode is a `variant`;
// Kubb is the absence of the key, so every Kubb record stays byte for byte what it was.
//
// The service never asks which mode a game is: it carries the id and keeps mode pitches and
// games apart from Kubb's. A mode listed here is everybody's, signed in or not, unless it is
// paused (mode-policy.ts). Removing a mode is its one line here.

// Each mode's own scenes, the first its default (a scene belongs to one mode ever, and
// Kubb's list is the api's `scenes`), and its games where it has several, the first the
// one played when none is named. `race`: everyone in it throws at once, so a match starts
// only with all of them connected (PROTOCOL.md section 4e). The engine's definitions are the source; these ids
// follow them.
export const MODES = Object.freeze({
  baseball: { scenes: ["ballpark"] },
  power: { scenes: ["forge"] },
  speed: { scenes: ["speedway"], games: ["kingrace"], race: true },
});

export const VARIANTS = Object.freeze(Object.keys(MODES));
const scenesOf = (variant) =>
  Object.hasOwn(MODES, variant) ? MODES[variant].scenes : [];
const MODE_SCENES = new Set(VARIANTS.flatMap(scenesOf));

// Whether a scene is some mode's, so never Kubb's.
export const isModeScene = (scene) => MODE_SCENES.has(scene);

// A mode's scene: the one named when it is the mode's own, its first for none, or null
// for one that is not its own.
export const modeScene = (variant, scene: string | null = null) =>
  scene === null
    ? (scenesOf(variant)[0] ?? null)
    : scenesOf(variant).includes(scene)
      ? scene
      : null;

// Whether a mode's matches are races, all of whose players play at once.
export const isRace = (variant) =>
  Object.hasOwn(MODES, variant ?? "") && MODES[variant].race === true;

// Whether a mode has a game of this id.
export const isModeGame = (variant, game) =>
  Object.hasOwn(MODES, variant) && (MODES[variant].games ?? []).includes(game);

// the shape of a mode id anywhere it is read (a card's `m`, a pitch record): a card made
// for a mode this server does not list yet still reads, so the two deploys need no order
export const VARIANT_ID = /^[a-z]{1,16}$/;
export const isVariant = (v) => typeof v === "string" && VARIANTS.includes(v);

// What a match's snapshot says, read alike by the pitch server and the api, whichever
// mode wrote it: how it ended (`winner`, `how`) and `turn`, the side the game waits on
// (the engine's docs/MODES.md, "Whose turn it is, from a snapshot"). Null when it waits on
// nobody in particular: over, both sides still to throw to go or to show their batons, or a race, where everyone
// throws at once. Nulls when unreadable.
const sideOf = (x) => (x === "A" || x === "B" ? x : null);
export function snapFacts(snap) {
  let s: any = null;
  try {
    s = JSON.parse(snap);
  } catch {}
  const g = s?.save?.game ?? s?.race;
  return {
    winner: sideOf(g?.winner),
    how: typeof g?.how === "string" ? g.how.slice(0, 40) : null,
    turn: s?.race || g?.phase === "over" ? null : turnIn(s, g),
  };
}
function turnIn(s, g) {
  if (s?.togo) {
    const left = ["A", "B"].filter((x) => !s.togo[x] && !cpuSide(s, x));
    const owe = left.filter((x) => !s.togo.commits?.[x]);
    // every baton in, sealed: one still to be shown waits for the device that holds it
    const on = owe.length ? owe : left;
    return on.length === 1 ? on[0] : null;
  }
  if (g?.phase === "raise" || g?.phase === "punish") return sideOf(g.defender);
  return sideOf(g?.variant?.wait) ?? sideOf(g?.attacker);
}
// a side the computer throws to go for owes no baton
function cpuSide(s, side) {
  if (Array.isArray(s.opts?.cpu) && s.opts.cpu.includes(side)) return true;
  const players = s.opts?.teams?.[side]?.players;
  return (
    Array.isArray(players) &&
    players.length > 0 &&
    players.every((p) => p?.cpu === true)
  );
}

// A list of modes, checked: the known ids in it, each once, in VARIANTS' order, or null
// when none. `shape` keeps any id of the right shape instead (what a card carries).
export function variantsOf(list, { shape = false }: { shape?: boolean } = {}) {
  if (!Array.isArray(list) || list.length > 16) return null;
  const ok = shape
    ? (v) => typeof v === "string" && VARIANT_ID.test(v)
    : isVariant;
  const out: any[] = [];
  for (const v of list) if (ok(v) && !out.includes(v)) out.push(v);
  if (!shape) out.sort((a, b) => VARIANTS.indexOf(a) - VARIANTS.indexOf(b));
  return out.length ? out : null;
}
