// What the end card offers after one-sided games in the Backyard: a tougher bot after
// three wins in a row, a gentler one after three losses, or the slow throw when there is
// no gentler bot. An offer only: nothing changes until the player presses it, and the
// game never plays a bot softer or harder than its name.
//
//   nextOffer(prefs, { id, lineup, won, throwLevel })   counts the finished game and returns
//                                                       { bot } | { throw: "easy" } | null
//
// One player against one bot counts. The run starts again with another bot, another
// throw, the other result and once an offer has been made, so it is never a nag. A match
// counts once: an ended one opened again after a reload (`id`) changes nothing.
import type { Backyard } from "./backyard.ts";

export const RUN = 3;
const KEY = "botRun";
const LADDER = ["beginner", "club", "pro"];
type Offer = { bot: string } | { throw: string };
type Prefs = {
  get(key: string, fallback?: any): any;
  set(key: string, value: any): void;
};

export function nextOffer(
  prefs: Prefs,
  {
    id,
    lineup,
    won,
    throwLevel,
  }: {
    id: string | null;
    lineup: Backyard;
    won: boolean;
    throwLevel: string;
  },
): Offer | null {
  if (lineup.A.length !== 0 || lineup.B.length !== 1) return null;
  const at = LADDER.indexOf(lineup.B[0]);
  if (at < 0) return null;
  const last = prefs.get(KEY, null);
  if (id && last?.id === id) return null;
  const same =
    last?.bot === lineup.B[0] && last.throw === throwLevel && last.won === won;
  const n = (same && Number.isInteger(last.n) ? last.n : 0) + 1;
  const keep = (count: number) =>
    prefs.set(KEY, { id, bot: lineup.B[0], throw: throwLevel, won, n: count });
  if (n < RUN) {
    keep(n);
    return null;
  }
  keep(0);
  const bot = LADDER[at + (won ? 1 : -1)];
  if (bot) return { bot };
  return !won && throwLevel !== "easy" ? { throw: "easy" } : null;
}
