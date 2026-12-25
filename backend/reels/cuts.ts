// Where a finished game is cut into sections, and their answers put together again
// (backend/api/API.md "Checked in sections", docs/CHECKS.md). The api function cuts and
// joins (backend/api/sections.ts); the check function plays each section
// (sections.ts, which says why together they prove the game). No engine here.
//
//   sectionsOf({ replay, positions, facts, home, most })   a game with positions -> its
//                                sections, each a `section` job; null: check it whole
//   joinSections(outs)           their answers in order -> what verifyMatch answers

const no = (why: string, step: string) => ({ ok: false, why, step });

// The most sections a game is cut into. More of them than are asked for at once
// (backend/api/sections.ts AT_ONCE), so a dear one holds up less.
export const MAX_SECTIONS = 32;

// The game's positions as they came ([[i, snapshot], ...], `i` the actions before it), or
// null when they are not positions of this log: whole numbers inside it, each after the last.
export function positionsOf(list: any, actions: number) {
  if (!Array.isArray(list) || !list.length) return null;
  let last = 0;
  for (const p of list) {
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      !Number.isSafeInteger(p[0]) ||
      p[0] <= last ||
      p[0] >= actions ||
      typeof p[1] !== "string" ||
      !p[1]
    )
      return null;
    last = p[0];
  }
  return list;
}

// What an action is likely to cost: a throw is physics, anything else next to nothing.
const costOf = (x: Record<string, any>) => (x?.a?.type === "throw" ? 1 : 0.05);
export const sectionCost = (section: Record<string, any>) =>
  section.log.reduce(
    (sum: number, x: Record<string, any>) => sum + costOf(x),
    0,
  );

// Which of the positions to cut at for at most `most` sections: the cuts whose dearest
// section is the cheapest there is, by the actions' expected cost.
export function chooseCuts(
  positions: any[][],
  log: Record<string, any>[],
  most = MAX_SECTIONS,
) {
  const upTo = [0];
  for (const x of log) upTo.push(upTo[upTo.length - 1] + costOf(x));
  const at = [...positions.map((p: any[]) => p[0]), log.length];
  // the cuts that keep every section within `limit`, or null when one cannot be
  const within = (limit: number) => {
    const cuts: any[] = [];
    let from = 0;
    for (let k = 0; k < at.length; k += 1) {
      if (upTo[at[k]] - upTo[from] > limit) return null;
      // as far as the limit lets it go
      while (k + 1 < at.length && upTo[at[k + 1]] - upTo[from] <= limit) k += 1;
      if (k < at.length - 1) cuts.push(k);
      from = at[k];
    }
    return cuts.length < most ? cuts : null;
  };
  let low = 0;
  let high = upTo[log.length];
  let best = within(high) ?? [];
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    const cuts = within(mid);
    if (cuts) {
      best = cuts;
      high = mid;
    } else low = mid;
  }
  return best.map((k) => positions[k]);
}

export function sectionsOf({
  replay,
  positions,
  facts = null,
  home = false,
  most,
}: {
  replay?: any;
  positions?: any;
  facts?: any;
  home?: boolean;
  most?: any;
}) {
  let r: any = null;
  try {
    r = typeof replay === "string" ? JSON.parse(replay) : replay;
  } catch {
    return null;
  }
  if (!r || typeof r !== "object" || !Array.isArray(r.log)) return null;
  if (home ? typeof r.start !== "string" : typeof r.snap !== "string")
    return null;
  const at = positionsOf(positions, r.log.length);
  if (!at) return null;
  const variant = variantOf(r, home);
  // a match from Home that is no mode's is only ever asked for its facts
  if (home && !variant && !facts) return null;
  // a pitch's race is held to the pitch server's stamps, every action's at once, and only
  // the engine's whole check does that
  if (variant && !home && isRace(r.snap)) return null;
  const cuts = chooseCuts(at, r.log, most);
  if (!cuts.length) return null;
  const { log, positions: _, ...head } = r;
  return [...cuts, [log.length, null]].map(([end, to], k) => {
    const [begin, from] = k ? cuts[k - 1] : [0, null];
    const last = to === null;
    return {
      engine: r.engine,
      ...(variant ? { variant } : {}),
      home,
      ...(k ? { from } : { head: { ...head, snap: undefined } }),
      ...(last ? { last: { snap: r.snap, players: r.players } } : { to }),
      log: log.slice(begin, end),
      ...(facts ? { facts } : {}),
    };
  });
}

function isRace(snap: string) {
  try {
    return Boolean(JSON.parse(snap).race);
  } catch {
    return false;
  }
}

// The game mode a replay's options name ({ id, rev }), or null for Kubb's.
export function variantOf(r: Record<string, any>, home: boolean) {
  try {
    const o = r.setup ?? JSON.parse(r.start)?.opts;
    if (!o?.variant) return null;
    const kept = home ? o : JSON.parse(r.snap)?.opts;
    const game = kept?.game ?? kept?.variantOptions?.game;
    const rules = kept?.variantOptions?.rules;
    return {
      id: o.variant,
      rev: kept?.variantRev ?? null,
      // a mode of several games says which, and the rules that game was at
      ...(game !== undefined ? { game } : {}),
      ...(rules !== undefined ? { rules } : {}),
    };
  } catch {
    return null;
  }
}

// The sections' answers, in order, as the whole check would have answered: the first that
// does not hold is why, and what each saw of the game is put together.
export function joinSections(outs: Record<string, any>[]) {
  // (Array.from: an answer that never came is a hole, and every() would pass over it)
  const all = Array.from<any>(outs);
  if (!all.length || !all.every((o) => o?.ok === true)) {
    const bad = all.find((o) => typeof o?.why === "string");
    return no(bad?.why ?? "does-not-replay", bad?.step ?? "sections");
  }
  const { engine, mode, facts } = outs[outs.length - 1];
  if (outs.some((o: Record<string, any>) => o.engine !== engine))
    return no("engine", "engine");
  if (mode) return { ok: true, engine, mode };
  if (!facts) return { ok: true, engine };
  // what the engine said of every position, over the whole game: the furthest behind, and
  // each turn's tight drills once. The facts, and what is a comeback, are the engine's
  const behind: Record<string, any> = {};
  const turns = new Map<any, any>();
  for (const { watched } of outs) {
    for (const [side, n] of Object.entries(watched.behind))
      behind[side] = Math.max(behind[side] ?? 0, n);
    for (const [turn, tight] of watched.tight)
      if (!turns.has(turn)) turns.set(turn, tight);
  }
  const seats = facts.seats.map((seat: Record<string, any>, i: number) => {
    const far = Math.max(seat.behind, behind[seat.side] ?? 0);
    let tight = 0;
    for (const list of turns.values()) tight += list[i];
    return {
      ...seat,
      behind: far,
      comeback: seat.result === "won" && far >= outs[0].watched.comebackFrom,
      tightDrills: tight,
    };
  });
  return { ok: true, engine, facts: { ...facts, seats } };
}
