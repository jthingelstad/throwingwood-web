// A finished match on one device, named by what was played (API.md "A device match"): the
// same game has the same id however its recording was written down. Pure.
//
// The match's seed decides everything the computer does, its pitch and its wind, so no two
// games share one but by chance; the check (backend/reels/verify.ts) plays the match from
// it. The computer's first throw is the engine's own and tells such a chance pair apart. A
// race's is left out: it is its seed's alone. Everything else in a recording (names, the
// date, the engine's patch, times, fields no engine reads) may differ between two copies
// of one game.
import { createHash } from "node:crypto";
import { isObject } from "./checks.ts";
import type { GameAction } from "./types.ts";

const hash = (value: any[]) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

// The engine mixes a seed into 31 bits (session.lua `mix`).
const SEEDS = 2 ** 31;
const seedOf = (seed: number) =>
  Number.isSafeInteger(seed) ? ((seed % SEEDS) + SEEDS) % SEEDS : null;

// One order of keys, and numbers to the hundredth. A field that is null is one left out:
// the engine reads the two the same.
function plain(value: any): any {
  if (typeof value === "number") return Math.round(value * 100) / 100 + 0;
  if (Array.isArray(value)) return value.map(plain);
  if (!isObject(value)) return value ?? null;
  return Object.keys(value)
    .filter((k) => value[k] != null)
    .sort()
    .map((k) => [k, plain(value[k])]);
}

// The computer's first throw. Its throws alone are `scripted`: the check refuses the mark
// on a person's, and a computer's throw that is not the engine's to the last digit.
function computersFirst(actions: GameAction[]) {
  const a = actions.find(
    (x: Record<string, any>) => x?.type === "throw" && x.scripted === true,
  );
  if (!a || a.lane != null) return null;
  // (all five always named, null where the throw has none: the ids already kept)
  return ["how", "launch", "stance", "swing", "target"].map((k) => [
    k,
    plain(a[k]),
  ]);
}

// The id before 2026-12-23, from the recording as it was sent: what the games kept until
// then are named by, and still found under.
export const sentId = (g: Record<string, any>) =>
  hash([String(g.engine), g.start, g.actions]);

export function gameId(g: Record<string, any>) {
  let opts: any = null;
  try {
    opts = JSON.parse(g.start)?.opts;
  } catch {}
  // a start that names no seed is no match's: the check refuses it
  if (!isObject(opts) || typeof opts.seed !== "number") return sentId(g);
  return hash([
    "game",
    opts.variant ?? null,
    opts.game ?? null,
    seedOf(opts.seed),
    computersFirst(g.actions),
  ]);
}

// Both, the one a new row takes first.
export const gameIds = (g: Record<string, any>) => [
  ...new Set([gameId(g), sentId(g)]),
];

// A game that has been paid for, whoever sent it; it names nobody.
export const paidMark = (id: string) => ({
  pk: `first#game#${id}`,
  sk: "paid",
});
