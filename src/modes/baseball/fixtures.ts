// Baseball Kubb's views as the engine gives them (docs/MODES.md "The development page"):
// what /modes-dev/ steps through and tests/modes reads. Never loaded by the game. In them
// A is home. The view after a half is already the next half's. Six innings, Andy
// Terveer's rules, but for the two of nine at the end.
const INNINGS = 6;
const line = (innings: number[], K = 0, LS = 0, length = INNINGS) => ({
  innings: Array.from({ length }, (_, i) => innings[i] ?? null),
  R: innings.reduce((n: number, r: number) => n + (r ?? 0), 0),
  K,
  LS,
});
const box = (
  batons: number,
  hits: number,
  runs: number,
  kings: number,
  strikeouts: number,
  left: number,
) => ({
  batons,
  hits,
  runs,
  kings,
  strikeouts,
  left,
});
const base = {
  id: "baseball",
  rev: 2,
  name: "Baseball Kubb",
  innings: INNINGS,
  phase: "play",
  away: "B",
  inning: 1,
  half: "top",
  strikes: 0,
  batonsLeft: 6,
  unlimited: false,
  line: { A: line([]), B: line([0]) },
  box: { A: box(0, 0, 0, 0, 0, 0), B: box(0, 0, 0, 0, 0, 0) },
  events: [],
};
const mid = {
  ...base,
  inning: 4,
  half: "bottom",
  line: { A: line([0, 2, 0, 1], 1, 1), B: line([1, 0, 0, 2], 0, 2) },
  box: { A: box(17, 9, 3, 1, 1, 1), B: box(20, 11, 3, 0, 2, 2) },
};
const late = {
  ...base,
  inning: 6,
  half: "bottom",
  unlimited: true,
  line: {
    A: line([1, 2, 0, 4, 2, 0], 1, 1),
    B: line([0, 4, 1, 1, 1, 3], 1, 0),
  },
  box: { A: box(31, 19, 9, 1, 2, 1), B: box(35, 22, 10, 1, 3, 0) },
};
// a game of nine, with a big inning a side: the most a line score has to hold
const nine = {
  ...base,
  innings: 9,
  inning: 9,
  half: "bottom",
  unlimited: true,
  line: {
    A: line([1, 2, 0, 4, 10, 0, 1, 0, 1], 2, 11, 9),
    B: line([0, 4, 1, 1, 1, 3, 12, 0, 0], 1, 8, 9),
  },
  box: { A: box(47, 32, 19, 2, 3, 11), B: box(52, 34, 22, 1, 5, 8) },
};
const tied = {
  ...late,
  phase: "throwoff",
  unlimited: false,
  batonsLeft: 1,
  line: { ...late.line, A: line([1, 2, 0, 4, 2, 1], 1, 1) },
  box: { ...late.box, A: box(34, 21, 10, 1, 2, 1) },
  throwoff: { round: 1 },
};
const toss = (side: string, n: number, of: number) => ({
  kind: "throw",
  side,
  setup: { kind: "toss", projectile: "kubb", n, of },
});
const over = (winner: string, how: string) => ({ kind: "over", winner, how });

const steps = [
  { label: "Lag", view: { ...base, phase: "lag" } },
  {
    label: "Choose",
    need: { kind: "variant", side: "A" },
    view: { ...base, phase: "choose", chooser: "A" },
  },
  {
    label: "They choose",
    need: { kind: "variant", side: "B" },
    view: { ...base, phase: "choose", chooser: "B" },
  },
  {
    label: "First pitch",
    view: { ...base, away: "A", line: { A: line([0]), B: line([]) } },
  },
  { label: "At bat", view: mid },
  { label: "Inkast", need: toss("A", 2, 3), view: mid },
  {
    label: "A run",
    view: {
      ...mid,
      batonsLeft: 5,
      line: { ...mid.line, A: line([0, 2, 0, 2], 1, 1) },
      events: [{ kind: "run", side: "A", count: 1, kubbs: ["b1"] }],
    },
  },
  {
    label: "Three runs",
    view: {
      ...mid,
      batonsLeft: 3,
      line: { ...mid.line, A: line([0, 2, 0, 4], 1, 1) },
      events: [{ kind: "run", side: "A", count: 3, kubbs: ["b1", "b2", "b3"] }],
    },
  },
  {
    label: "Strike two",
    view: {
      ...mid,
      strikes: 2,
      batonsLeft: 2,
      events: [{ kind: "strike", n: 2, why: "miss" }],
    },
  },
  {
    label: "Early king",
    view: {
      ...mid,
      // the view after the throw: the half is over and home's has begun, its cell
      // starting at the run the early king gave it (engine-baseball's views)
      inning: 5,
      half: "bottom",
      line: {
        A: line([0, 2, 0, 1, 1], 2, 1),
        B: line([1, 0, 0, 2, 0], 0, 2),
      },
      box: { A: box(17, 9, 4, 2, 1, 1), B: box(23, 12, 3, 0, 2, 2) },
      events: [
        { kind: "early", side: "B", to: "A" },
        { kind: "half", side: "B", runs: 0, why: "early" },
      ],
    },
  },
  {
    label: "The king",
    view: {
      ...mid,
      batonsLeft: 1,
      line: { ...mid.line, A: line([0, 2, 0, 7], 2, 1) },
      events: [{ kind: "king", side: "A" }],
    },
  },
  {
    label: "King on the rebound",
    view: {
      ...mid,
      batonsLeft: 2,
      line: { ...mid.line, A: line([0, 2, 0, 6], 2, 1) },
      events: [{ kind: "king", side: "A", rebound: true }],
    },
  },
  {
    label: "No run",
    view: {
      ...mid,
      batonsLeft: 3,
      events: [
        { kind: "field", side: "A", count: 1, kubbs: ["b2"] },
        { kind: "returned", kubbs: ["b4"], why: "order" },
      ],
    },
  },
  {
    label: "Middle, survivors",
    need: { kind: "variant", side: "A" },
    view: {
      ...mid,
      phase: "place",
      place: {
        side: "A",
        kubb: "a2",
        left: 2,
        at: { x: -1, y: 0 },
        free: [{ x0: -2.1, y0: 0, x1: 2.1, y1: 0 }],
      },
      events: [
        { kind: "strike", n: 3, why: "miss" },
        { kind: "half", side: "B", runs: 2, why: "strikes" },
      ],
    },
  },
  {
    label: "End, no runs",
    view: {
      ...mid,
      inning: 5,
      half: "top",
      line: { A: line([0, 2, 0, 0], 1, 1), B: line([1, 0, 0, 2, 0], 0, 2) },
      events: [{ kind: "half", side: "A", runs: 0, why: "batons" }],
    },
  },
  {
    label: "Into the last",
    need: toss("A", 1, 5),
    view: {
      ...late,
      events: [{ kind: "half", side: "B", runs: 3, why: "strikes" }],
    },
  },
  {
    label: "Six more",
    view: { ...late, strikes: 2, events: [{ kind: "refill" }] },
  },
  {
    label: "Tied after six",
    view: {
      ...tied,
      events: [
        { kind: "half", side: "A", runs: 1, why: "strikes" },
        { kind: "throwoff", round: 1 },
      ],
    },
  },
  {
    label: "Throw-off hit",
    view: {
      ...tied,
      throwoff: { round: 1, B: "hit" },
      events: [{ kind: "throwoff", round: 1, side: "B", result: "hit" }],
    },
  },
  {
    label: "Walk-off",
    need: over("A", "walkoff"),
    view: {
      ...late,
      phase: "over",
      how: "walkoff",
      line: { ...late.line, A: line([1, 2, 0, 4, 2, 2], 1, 1) },
      box: { ...late.box, A: box(35, 22, 11, 1, 2, 1) },
      events: [
        { kind: "run", side: "A", count: 2, kubbs: ["b1", "b2"] },
        { kind: "half", side: "A", runs: 2, why: "walkoff" },
        { kind: "final", winner: "A", how: "walkoff" },
      ],
    },
  },
  {
    label: "Final",
    need: over("A", "innings"),
    view: {
      ...late,
      half: "top",
      phase: "over",
      how: "innings",
      line: {
        A: line([1, 2, 0, 4, 2], 1, 1),
        B: line([0, 4, 1, 1, 1, 0], 1, 0),
      },
      box: { A: box(28, 17, 9, 1, 2, 1), B: box(35, 21, 7, 1, 3, 0) },
      events: [{ kind: "final", winner: "A", how: "innings" }],
    },
  },
  {
    label: "Final, on kings",
    need: over("A", "kings"),
    view: {
      ...late,
      phase: "over",
      how: "kings",
      line: {
        A: line([1, 2, 0, 4, 2, 1], 2, 1),
        B: line([0, 4, 1, 1, 1, 3], 1, 0),
      },
      box: { A: box(34, 21, 10, 2, 2, 1), B: box(35, 22, 10, 1, 3, 0) },
      events: [
        { kind: "half", side: "A", runs: 1, why: "strikes" },
        { kind: "final", winner: "A", how: "kings" },
      ],
    },
  },
  {
    label: "Final, throw-off",
    need: over("B", "throwoff"),
    view: {
      ...tied,
      phase: "over",
      how: "throwoff",
      throwoff: { round: 2, A: "miss", B: "hit" },
      events: [
        { kind: "throwoff", round: 2, side: "A", result: "miss" },
        { kind: "final", winner: "B", how: "throwoff" },
      ],
    },
  },
  { label: "Nine innings, last half", view: nine },
  {
    label: "Nine innings, final",
    need: over("B", "innings"),
    view: {
      ...nine,
      phase: "over",
      how: "innings",
      events: [{ kind: "final", winner: "B", how: "innings" }],
    },
  },
];

export default {
  steps,
  // an action the module sends, answered as the engine might: the next view, or
  // { ok: false, why }
  act: (action: Record<string, any>, view: any) =>
    action.act === "choose"
      ? {
          ...view,
          phase: "play",
          chooser: undefined,
          away: action.bat === "first" ? "A" : "B",
          line:
            action.bat === "first"
              ? { A: line([0]), B: line([]) }
              : { A: line([]), B: line([0]) },
          events: [],
        }
      : { ok: false, why: "no such action" },
};
