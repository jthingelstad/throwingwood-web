// A race between people that a slow connection alone decided has no winner (decided
// 2026-12-22). The server finds that out some seconds after the race: the engine here still
// names one, and only the game's row says otherwise (backend/api/API.md "Modes": `won: null`,
// `how: "too-close"`). So where it could be, the end card holds its headline until the row
// comes, and whatever it says changes if the row says so.
import { sentence, wordTable } from "../../game/translate.ts";
import { finishPlace } from "./many-view.ts";

export const TOO_CLOSE = "too-close";
// s: the headline is held this long at most (the row comes after 4 to 20 s: ../paid.ts)
export const HOLD = 22;

export const VERDICT = wordTable({
  held: "Checking the finish",
  heldWhy: "It was close.",
  close: "Too close to call",
  why: "Closer than the connection can tell apart, so nobody wins.",
  paid: wordTable({ 2: "You are both paid for playing." }),
  paidAll: "Everyone is paid for playing.",
});

// Whether a race was between people: only one of those is ever found too close.
export const amongPeople = (view: Record<string, any>) =>
  Object.values(view?.lanes ?? {}).filter((l) => !l.cpu).length > 1;

// Whether a race that is over could be found too close (the engine's tooCloseLate): two
// people or more in it, and in King Race two people's kings down, everybody out, or the time up
// with two people still in; in the second game, nobody left in.
export function mayBeTooClose(view: Record<string, any>) {
  const lanes = Object.values(view?.lanes ?? {});
  if (!amongPeople(view)) return false;
  if (view.many || view.how === "out") return lanes.every((l) => l.out);
  const two = (is: (lane: Record<string, any>) => boolean) =>
    lanes.filter((l) => !l.cpu && is(l)).length > 1;
  if (view.how === "time") return two((l) => !l.out);
  return two((l) => l.time != null);
}

// What the card says of one too close to call: `place` for a player of the second game who
// was out before the last two. The line of pay is left out where the row pays nothing.
export function tooCloseHead(
  view: Record<string, any>,
  row: { chips: number },
  side: string,
) {
  const n = Object.keys(view?.lanes ?? {}).length;
  const place = view?.many ? view.lanes?.[side]?.place : null;
  return {
    won: false,
    title: VERDICT.close,
    why: [
      VERDICT.why,
      ...(place > 2 ? [sentence`You came ${finishPlace(place)} of ${n}.`] : []),
      ...(row?.chips > 0 ? [VERDICT.paid[n] ?? VERDICT.paidAll] : []),
    ].join(" "),
  };
}

// Your time as this browser's best, once the race is known to stand: `keep()` at once for a
// race against the computer; between people when its row has this very run (`mine`: whether
// you won and your finish, as the card says them), and it is asked for after the card has
// gone. No row, one too close to call, or one of another run: not kept. Returns what stops
// the waiting, for a card whose run is not the match's after all.
export function whenItStands(
  view: Record<string, any>,
  paid: Record<string, any> | null,
  mine: { time: number; won: boolean },
  keep: (...args: any[]) => any,
) {
  if (!amongPeople(view)) {
    keep();
    return () => {};
  }
  if (!paid?.row) return () => {}; // (somebody only watching: not their time)
  let stopped = false;
  paid.stay = true;
  paid.row.then((row: Record<string, any> | null) => {
    if (stopped || !row || row.how === TOO_CLOSE) return;
    if ((row.won === true) === mine.won && row.time === mine.time) keep();
  });
  return () => {
    stopped = true;
    paid.stay = false;
  };
}

// The end card's state as it is known: say("held") now where it could be too close, then
// say("stands"), or say("close", row). `paid`: the card's line of what the game paid, whose
// `row` is a promise of the game's row (none for a race this device keeps itself).
export function watchVerdict(
  view: Record<string, any>,
  paid: Record<string, any> | null,
  say: (...args: any[]) => any,
  { hold = HOLD }: { hold?: number } = {},
) {
  let done = false;
  let state: any = null;
  const go = (next: string, row?: Record<string, any> | null) => {
    if (done || state === next) return;
    state = next;
    say(next, row);
  };
  const held = !!paid?.row && mayBeTooClose(view);
  go(held ? "held" : "stands");
  const timer = held ? setTimeout(() => go("stands"), hold * 1000) : null;
  paid?.row?.then((row: Record<string, any> | null) => {
    clearTimeout(timer!);
    go(row?.how === TOO_CLOSE ? "close" : "stands", row);
  });
  return () => {
    done = true;
    clearTimeout(timer!);
  };
}
