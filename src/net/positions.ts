// The positions a match played on one device sends with its record (src/net/record.ts,
// backend/api/API.md "Checked in sections"): the engine's own snapshots every few throws,
// so the api can check the sections between them at the same time. They are only where to
// cut: the check proves each one, and a match without them is checked whole.
//
//   keepPosition(trail, engine)          after an action: the trail's snapshot kept, when
//                                        one is due
//   positionsOfTrail(trail)              [[i, snapshot], ...], `i` the actions before it
//   packPositions(start, list)           as sent: [[i, delta], ...], each against the one
//                                        before it, the first against the match's start
//   unpackPositions(start, packed)       the list again, or null when it is not one
//
// Two snapshots of a match are mostly the same text (its options, its names, its score
// sheet so far), so a delta is that text's own pieces: strings as they are, and pairs of
// numbers, where in the one before and how many characters.

// As many as a match keeps. A longer match keeps them further apart.
import type { Action } from "../engine/answers.ts";
import type { Engine } from "../engine/index.ts";
export const POSITIONS_MAX = 32;
const FIRST_EVERY = 3; // throws between two, to begin with

// How much text the api expands them to, whatever they say: a match's snapshot is at
// most some 100 KB.
const TEXT_MAX = 512 * 1024;
const ALL_MAX = 8 * 1024 * 1024;

const throwsAfter = (actions: Action[], i: number) => {
  let n = 0;
  for (let k = i; k < actions.length; k += 1)
    if (actions[k]?.type === "throw") n += 1;
  return n;
};

export function keepPosition(
  trail: Record<string, any> | null,
  engine: Engine | undefined,
) {
  if (trail?.kind !== "match" || typeof trail.now !== "string") return false;
  const i = trail.actions.length;
  const kept = (trail.positions ??= { every: FIRST_EVERY, list: [] });
  if (throwsAfter(trail.actions, kept.list.at(-1)?.[0] ?? 0) < kept.every)
    return false;
  // a frame that made several actions (a race's) is one snapshot after the last of them:
  // it is a position only once the trail has them all
  if (engine && engine.hash().hash !== trail.hashes.at(-1)) return false;
  kept.list.push([i, trail.now]);
  if (kept.list.length > POSITIONS_MAX) {
    kept.list = everyOther(kept.list);
    kept.every *= 2;
  }
  return true;
}

export const everyOther = (list: (number | string)[][]) =>
  list.filter((_: (number | string)[], k: number) => k % 2 === 1);

// (none after the last action: the match's end is its own)
export const positionsOfTrail = (trail: Record<string, any>) =>
  (trail?.positions?.list ?? []).filter(
    ([i]: [number, string]) => i < trail.actions.length,
  );

export function packPositions(start: string, list: [number, string][]) {
  let before: string | null = start;
  return list.map(([i, text]) => {
    const d = delta(before!, text);
    before = text;
    return [i, d];
  });
}

export function unpackPositions(start: string | null, packed: any) {
  if (typeof start !== "string" || !Array.isArray(packed)) return null;
  if (!packed.length || packed.length > 2 * POSITIONS_MAX) return null;
  const list: any[] = [];
  let before: string | null = start;
  let all = 0;
  for (const p of packed) {
    if (!Array.isArray(p) || p.length !== 2 || !Array.isArray(p[1]))
      return null;
    before = undelta(before, p[1]);
    if (before === null) return null;
    all += before.length;
    if (all > ALL_MAX) return null;
    list.push([p[0], before]);
  }
  return list;
}

const RUN = 16; // the shortest piece looked for
const STEP = 4; // of the text before, a piece from every fourth character is known

function delta(before: string, text: string) {
  const known = new Map<any, any>();
  for (let i = 0; i + RUN <= before.length; i += STEP) {
    const piece = before.slice(i, i + RUN);
    if (!known.has(piece)) known.set(piece, i);
  }
  const out: any[] = [];
  let own = ""; // characters that are in no piece so far
  let i = 0;
  let next = 0; // where the last piece ended: most often where the next begins
  while (i < text.length) {
    const piece = text.slice(i, i + RUN);
    let at = -1;
    if (piece.length === RUN)
      at = before.startsWith(piece, next) ? next : (known.get(piece) ?? -1);
    if (at < 0) {
      own += text[i];
      i += 1;
      continue;
    }
    let back = 0; // the piece may have begun earlier
    while (
      back < own.length &&
      at - back > 0 &&
      before[at - back - 1] === own[own.length - 1 - back]
    )
      back += 1;
    if (own.length > back) out.push(own.slice(0, own.length - back));
    own = "";
    let n = RUN;
    while (i + n < text.length && before[at + n] === text[i + n]) n += 1;
    out.push(at - back, n + back);
    i += n;
    next = at + n;
  }
  if (own) out.push(own);
  return out;
}

function undelta(before: string, d: (number | string | null)[]) {
  let text = "";
  for (let i = 0; i < d.length; i += 1) {
    if (typeof d[i] === "string") text += d[i];
    else {
      const at = d[i];
      const n = d[(i += 1)];
      if (
        !Number.isSafeInteger(at) ||
        !Number.isSafeInteger(n) ||
        at < 0 ||
        n < 1 ||
        at + n > before.length
      )
        return null;
      text += before.slice(at, at + n);
    }
    if (text.length > TEXT_MAX) return null;
  }
  return text;
}
