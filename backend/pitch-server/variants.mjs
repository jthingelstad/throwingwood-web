// Game modes on the service (Throwing Wood 4.0 preview, MODES.md on the workstream's main;
// backend/api/API.md "Modes"). In code, on the wire and in storage a mode is a `variant`;
// Kubb is the absence of the key, so every Kubb record stays byte for byte what it was.
//
// The service never asks which mode a game is: it carries the id, keeps mode pitches and
// games apart from Kubb's, and lets in only accounts flagged for the mode. Removing a
// mode is its one line here.

// Each mode's own scenes, the first its default (a scene belongs to one mode ever, and
// Kubb's list is the api's `scenes`), and its games where it has several, the first the
// one played when none is named. The engine's definitions are the source; these ids
// follow them.
export const MODES = Object.freeze({
  baseball: { scenes: ["ballpark"] },
  power: { scenes: ["forge"] },
  speed: { scenes: ["speedway"], games: ["kingrace"] },
});

export const VARIANTS = Object.freeze(Object.keys(MODES));
const scenesOf = (variant) =>
  Object.hasOwn(MODES, variant) ? MODES[variant].scenes : [];
const MODE_SCENES = new Set(VARIANTS.flatMap(scenesOf));

// Whether a scene is some mode's, so never Kubb's.
export const isModeScene = (scene) => MODE_SCENES.has(scene);

// A mode's scene: the one named when it is the mode's own, its first for none, or null
// for one that is not its own.
export const modeScene = (variant, scene = null) =>
  scene === null
    ? (scenesOf(variant)[0] ?? null)
    : scenesOf(variant).includes(scene)
      ? scene
      : null;

// Whether a mode has a game of this id.
export const isModeGame = (variant, game) =>
  Object.hasOwn(MODES, variant) && (MODES[variant].games ?? []).includes(game);

// the shape of a mode id anywhere it is read (a card's `m`, a pitch record): a card made
// for a mode this server does not list yet still reads, so the two deploys need no order
export const VARIANT_ID = /^[a-z]{1,16}$/;
export const isVariant = (v) => typeof v === "string" && VARIANTS.includes(v);

// A list of modes, checked: the known ids in it, each once, in VARIANTS' order, or null
// when none. `shape` keeps any id of the right shape instead (what a card carries).
export function variantsOf(list, { shape = false } = {}) {
  if (!Array.isArray(list) || list.length > 16) return null;
  const ok = shape
    ? (v) => typeof v === "string" && VARIANT_ID.test(v)
    : isVariant;
  const out = [];
  for (const v of list) if (ok(v) && !out.includes(v)) out.push(v);
  if (!shape) out.sort((a, b) => VARIANTS.indexOf(a) - VARIANTS.indexOf(b));
  return out.length ? out : null;
}
