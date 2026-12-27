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
type Lanes = { most: number; seats: number; two?: boolean };
type Mode = {
  scenes: readonly string[];
  games?: readonly string[];
  race?: boolean;
  lanes?: Readonly<Record<string, Lanes>>;
};
export const MODES: Readonly<Record<string, Mode>> = Object.freeze({
  baseball: { scenes: ["ballpark"] },
  power: { scenes: ["forge"] },
  speed: {
    scenes: ["speedway"],
    games: ["kingrace", "many"],
    race: true,
    // a game of more than two: each player in a lane of their own, A to L, and up to
    // `seats` on each side of the lobby document before it starts (section 4e). `two`: it
    // was a game of two before engine 4.3, so an app that says nothing of lanes still plays it
    lanes: {
      kingrace: { most: 12, seats: 6, two: true },
      many: { most: 12, seats: 6 },
    },
  },
});

export const VARIANTS = Object.freeze(Object.keys(MODES));
const scenesOf = (variant: string | null) =>
  Object.hasOwn(MODES, variant!) ? MODES[variant!].scenes : [];
const MODE_SCENES = new Set(VARIANTS.flatMap(scenesOf));

// Whether a scene is some mode's, so never Kubb's.
export const isModeScene = (scene: unknown) => MODE_SCENES.has(scene as string);

// A mode's scene: the one named when it is the mode's own, its first for none, or null
// for one that is not its own.
export const modeScene = (
  variant: string | null,
  scene: string | null = null,
) =>
  scene === null
    ? (scenesOf(variant)[0] ?? null)
    : scenesOf(variant).includes(scene)
      ? scene
      : null;

// Whether a mode's matches are races, all of whose players play at once.
export const isRace = (variant: string | null) =>
  Object.hasOwn(MODES, variant ?? "") && MODES[variant!].race === true;

// Whether a mode has a game of this id.
export const isModeGame = (variant: string | null, game: unknown) =>
  Object.hasOwn(MODES, variant!) &&
  (MODES[variant!].games ?? []).includes(game);

// The game a pitch of the mode plays: the one named, or its first; null for a mode of one.
export const modeGame = (
  variant: string | null,
  game: string | null = null,
): string | null =>
  isModeGame(variant, game)
    ? game
    : ((Object.hasOwn(MODES, variant ?? "")
        ? MODES[variant!].games?.[0]
        : null) ?? null);

// A game played in lanes, a lane a player: { most, seats }, or null for one of two sides.
export const laneGame = (variant: string | null, game: string | null) =>
  Object.hasOwn(MODES, variant ?? "")
    ? (MODES[variant!].lanes?.[game ?? ""] ?? null)
    : null;

// The seats a match's lists are kept by ({ A: [...], B: [...] }): the two sides and, for a
// game in lanes, each further lane its list names, in order.
export const LANE = /^[A-L]$/;
export const sidesIn = (lists: any) => [
  "A",
  "B",
  ...Object.keys(lists ?? {})
    .filter((k) => LANE.test(k) && k > "B")
    .sort(),
];

// What a client's `me.features` must name to play a game in lanes on a pitch (the engine's
// docs/PITCH.md): its mode at any revision, the game, and `pitch` (engine 4.1), with how
// many lanes since 4.3. How many this client can race in is its engine's to check at START.
export const playsLanes = (
  features: unknown,
  variant: string | null,
  game: string | null,
) =>
  laneGame(variant, game)?.two === true ||
  (Array.isArray(features) &&
    features.some((f) => {
      const p = typeof f === "string" ? f.split(":") : [];
      return (
        (p.length === 5 || (p.length === 6 && /^\d{1,2}$/.test(p[5]))) &&
        p[0] === "variant" &&
        p[1] === variant &&
        p[3] === game &&
        p[4] === "pitch"
      );
    }));

// the shape of a mode id anywhere it is read (a card's `m`, a pitch record): a card made
// for a mode this server does not list yet still reads, so the two deploys need no order
export const VARIANT_ID = /^[a-z]{1,16}$/;
export const isVariant = (v: unknown) =>
  typeof v === "string" && VARIANTS.includes(v);

// What a match's snapshot says, read alike by the pitch server and the api, whichever
// mode wrote it: how it ended (`winner`, a side or a race's lane, and `how`) and `turn`, the side the game waits on
// (the engine's docs/MODES.md, "Whose turn it is, from a snapshot"). Null when it waits on
// nobody in particular: over, both sides still to throw to go or to show their batons, or a race, where everyone
// throws at once. Nulls when unreadable.
const sideOf = (x: unknown) => (x === "A" || x === "B" ? x : null);
const winnerOf = (s: any, g: any) =>
  s?.race && LANE.test(g?.winner ?? "") ? g.winner : sideOf(g?.winner);
export function snapFacts(snap: string | null | undefined) {
  let s: any = null;
  try {
    s = JSON.parse(snap!);
  } catch {}
  const g = s?.save?.game ?? s?.race;
  return {
    winner: winnerOf(s, g),
    how: typeof g?.how === "string" ? g.how.slice(0, 40) : null,
    turn: s?.race || g?.phase === "over" ? null : turnIn(s, g),
  };
}
function turnIn(s: any, g: any) {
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
function cpuSide(s: any, side: string) {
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
export function variantsOf(
  list: unknown,
  { shape = false }: { shape?: boolean } = {},
) {
  if (!Array.isArray(list) || list.length > 16) return null;
  const ok = shape
    ? (v: unknown) => typeof v === "string" && VARIANT_ID.test(v)
    : isVariant;
  const out: any[] = [];
  for (const v of list) if (ok(v) && !out.includes(v)) out.push(v);
  if (!shape) out.sort((a, b) => VARIANTS.indexOf(a) - VARIANTS.indexOf(b));
  return out.length ? out : null;
}
