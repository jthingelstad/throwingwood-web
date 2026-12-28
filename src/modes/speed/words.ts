// Speed Kubb's words and numbers on the page: how a race time is written, who is ahead,
// and the best time this browser has seen. The race itself is the engine's
// (modes/speed/); nothing here decides it.

// A race time, ms, as a stopwatch reads it: 42.3, 1:07.9. Cut, never rounded up (a
// clock that shows 42.3 has not reached 42.4). `digits` after the point: 1 for the
// running clock, 2 for a finished time (FINISH), 3 to part two that read the same.
import { decimal, phrase, sentence, wordTable } from "../../game/translate.ts";
export function clock(
  ms: number | null,
  {
    tenths = true,
    digits = tenths ? 1 : 0,
  }: { tenths?: boolean; digits?: number } = {},
) {
  if (ms == null || !Number.isFinite(ms)) return "–";
  const neg = ms < 0;
  const whole = Math.floor(Math.abs(ms));
  const s0 = Math.floor(whole / 1000);
  const m = Math.floor(s0 / 60);
  const s = s0 % 60;
  const frac = String(whole % 1000)
    .padStart(3, "0")
    .slice(0, digits);
  const sec = m ? String(s).padStart(2, "0") : String(s);
  return `${neg ? "-" : ""}${m ? `${m}:` : ""}${sec}${digits ? decimal(`.${frac}`) : ""}`;
}

// A finished time's digits: hundredths (decided 2026-12-21).
export const FINISH = 2;

// A finished time, ms: 21.60.
export const finish = (ms: number) => clock(ms, { digits: FINISH });

// Two finished times written side by side: hundredths, or thousandths for both when
// they would read the same in hundredths. Only the shown numbers; the engine's own
// times decide who won.
export function finishes(a: number | null, b: number | null) {
  const same =
    a != null &&
    b != null &&
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    finish(a) === finish(b);
  const digits = same ? FINISH + 1 : FINISH;
  return [clock(a, { digits }), clock(b, { digits })];
}

// A gap, ms, as a short number: 1.4, 12.0.
export const gapOf = (ms: number) => decimal((Math.abs(ms) / 1000).toFixed(1));

// How far a lane is through its race: one for each baseline kubb down, one more for the
// king. The splits are the times of those, in order.
export const progressOf = (lane: Record<string, any>, kubbs = KUBBS) =>
  Math.max(lane?.splits?.length ?? 0, kubbs - (lane?.left ?? kubbs));

// The baseline's kubbs: the race's rule, so the race view's number when it gives one.
export const KUBBS = 5;
export const kubbsOf = (view: Record<string, any>) => view?.kubbs ?? KUBBS;

// Who is ahead, from lane `me`'s side: { lead: 1 | 0 | -1, words, kubbs?, ms? }.
// More down is ahead; level on kubbs, the one who got there sooner is.
export function standing(me: Record<string, any>, them: Record<string, any>) {
  if (!me || !them) return null;
  const a = progressOf(me);
  const b = progressOf(them);
  if (a !== b) {
    const n = Math.abs(a - b);
    const what = n === 1 ? phrase("1 kubb") : sentence`${n} kubbs`;
    return a > b
      ? { lead: 1, kubbs: n, words: sentence`${what} ahead` }
      : { lead: -1, kubbs: n, words: sentence`${what} behind` };
  }
  const i = a - 1;
  const ms =
    i >= 0 && me.splits?.[i] != null && them.splits?.[i] != null
      ? me.splits[i] - them.splits[i]
      : 0;
  if (Math.abs(ms) < 100)
    return { lead: 0, ms: 0, words: phrase("level", "race") };
  return ms < 0
    ? { lead: 1, ms: -ms, words: sentence`${gapOf(ms)} s ahead` }
    : { lead: -1, ms, words: sentence`${gapOf(ms)} s behind` };
}

// The other lane: in a race of two, the one that is not `side`.
export const otherOf = (side: string) => (side === "B" ? "A" : "B");

// The lanes of a King Race best first, as they stand: the engine's order once it is over,
// else finished by time, then by kubbs down and when each got there, then the lanes out, the
// later out first (race.lua _order). `lanes`: the lanes as they may be told now.
export function raceOrder(
  view: Record<string, any>,
  lanes: Record<string, any> = view?.lanes ?? {},
): string[] {
  const all = Object.keys(lanes).sort();
  const said = view?.order;
  if (Array.isArray(said) && said.length === all.length) return said;
  const key = (L: string) => {
    const l = lanes[L];
    if (l.time != null) return [0, l.time, 0];
    if (l.out) return [2, -(l.outAt ?? 0), 0];
    const n = progressOf(l);
    return [1, -n, n ? (l.splits?.[n - 1] ?? 0) : 0];
  };
  return all.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (a < b ? -1 : 1);
  });
}

// The lane an end card sets beside `side`: the other one of two; of more, the winner, or for
// the winner whoever came second.
export function rivalOf(view: Record<string, any>, side: string) {
  if (Object.keys(view?.lanes ?? {}).length < 3) return otherOf(side);
  const order = raceOrder(view);
  return order[0] === side ? order[1] : order[0];
}

// This browser's best King Race, ms, kept where nothing else reads it. A best is a
// finished race's time; a race lost to an early king or the clock is no time.
const KEY = (game: string) => `tw.speed.best.${game || "kingrace"}`;
export function bestOf(game: string) {
  try {
    const v = Number(localStorage.getItem(KEY(game)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
// Keep `ms` if it beats the best: the best before it (null for the first).
export function keepBest(game: string, ms: number | undefined) {
  const before = bestOf(game);
  if (!Number.isFinite(ms) || ms <= 0) return before;
  if (before == null || ms < before) {
    try {
      localStorage.setItem(KEY(game), String(Math.round(ms)));
    } catch {
      // private browsing: no best kept
    }
  }
  return before;
}

export const WORDS = wordTable({
  name: "Speed Kubb",
  game: "King Race",
  line: "Race to the king",
  manyLine: "Last one standing",
  ready: "On your marks",
  go: "GO",
  open: "King's open",
  openThem: (who: any) => sentence`${who}'s king is open`,
  finish: "Finish",
  photo: "Photo finish",
  dead: "Dead heat",
  deadWhy: "Level to the last thousandth",
  early: "Early king",
  earlyThem: (who: any) => sentence`${who} toppled the king early`,
  time: "Time",
  rematch: "PLAY AGAIN",
  paused: "Paused",
  // the second game's end shown as you go out: the others run on to the end behind it
  finishing: "The others finish the race.",
  finishingGo: "Finishing the race…",
  goOn: "Go on",
  home: "Home",
  games: "Games",
});
