// A race between people that a slow connection alone decided has no winner (decided
// 2026-12-22). The server finds that out some seconds after the race: the engine here still
// names one, and only the game's row says otherwise (backend/api/API.md "Modes": `won: null`,
// `how: "too-close"`). So where it could be, the end card holds its headline until the row
// comes, and whatever it says changes if the row says so.
import { ordinal } from "./many-view.js";

export const TOO_CLOSE = "too-close";
// s: the headline is held this long at most (the row comes after 4 to 20 s: ../paid.js)
export const HOLD = 22;

export const VERDICT = {
  held: "Checking the finish",
  heldWhy: "It was close.",
  close: "Too close to call",
  why: "Closer than the connection can tell apart, so nobody wins.",
  paid: { 2: "You are both paid for playing." },
  paidAll: "Everyone is paid for playing.",
};

// Whether a race that is over could be found too close: two people or more in it, and in
// King Race both kings down; in the second game, nobody left in.
export function mayBeTooClose(view) {
  const lanes = Object.values(view?.lanes ?? {});
  if (lanes.filter((l) => !l.cpu).length < 2) return false;
  return view.many
    ? lanes.every((l) => l.out)
    : lanes.every((l) => l.time != null);
}

// What the card says of one too close to call: `place` for a player of the second game who
// was out before the last two. The line of pay is left out where the row pays nothing.
export function tooCloseHead(view, row, side) {
  const n = Object.keys(view?.lanes ?? {}).length;
  const place = view?.many ? view.lanes?.[side]?.place : null;
  return {
    won: false,
    title: VERDICT.close,
    why: [
      VERDICT.why,
      ...(place > 2 ? [`You came ${ordinal(place)} of ${n}.`] : []),
      ...(row?.chips > 0 ? [VERDICT.paid[n] ?? VERDICT.paidAll] : []),
    ].join(" "),
  };
}

// The end card's state as it is known: say("held") now where it could be too close, then
// say("stands"), or say("close", row). `paid`: the card's line of what the game paid, whose
// `row` is a promise of the game's row (none for a race this device keeps itself).
export function watchVerdict(view, paid, say, { hold = HOLD } = {}) {
  let done = false;
  let state = null;
  const go = (next, row) => {
    if (done || state === next) return;
    state = next;
    say(next, row);
  };
  const held = !!paid?.row && mayBeTooClose(view);
  go(held ? "held" : "stands");
  const timer = held ? setTimeout(() => go("stands"), hold * 1000) : null;
  paid?.row?.then((row) => {
    clearTimeout(timer);
    go(row?.how === TOO_CLOSE ? "close" : "stands", row);
  });
  return () => {
    done = true;
    clearTimeout(timer);
  };
}
