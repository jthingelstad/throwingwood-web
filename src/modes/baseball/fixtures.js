// Baseball Kubb's views as the engine will give them (docs/MODES.md "The development
// page"): what /modes-dev/ steps through. Never loaded by the game.
const none = [null, null, null, null, null, null, null, null, null];
const line = (innings, R = 0, K = 0, LS = 0) => ({
  innings: [...innings, ...none].slice(0, 9),
  R,
  K,
  LS,
});
const box = (batons, hits, runs, kings, strikeouts, left) => ({
  batons,
  hits,
  runs,
  kings,
  strikeouts,
  left,
});
const base = {
  id: "baseball",
  rev: 1,
  name: "Baseball Kubb",
  phase: "play",
  away: "B",
  inning: 1,
  half: "top",
  strikes: 0,
  batonsLeft: 6,
  unlimited: false,
  line: { A: line([]), B: line([]) },
  box: { A: box(0, 0, 0, 0, 0, 0), B: box(0, 0, 0, 0, 0, 0) },
  events: [],
};
const mid = {
  ...base,
  inning: 4,
  half: "bottom",
  line: { A: line([0, 2, 0, 1], 3, 1, 1), B: line([1, 0, 0, 2], 3, 2, 2) },
  box: { A: box(17, 4, 3, 1, 1, 2), B: box(20, 5, 3, 2, 0, 3) },
};

export default {
  steps: [
    { label: "Lag", view: { ...base, phase: "lag" } },
    {
      label: "Choose",
      need: { kind: "variant" },
      view: { ...base, phase: "choose", chooser: "A" },
    },
    { label: "First pitch", view: base },
    { label: "At bat", view: mid },
    {
      label: "A run",
      view: {
        ...mid,
        batonsLeft: 5,
        line: { ...mid.line, A: line([0, 2, 0, 2], 4, 1, 1) },
        events: [{ kind: "run", side: "A", count: 1, kubbs: [6] }],
      },
    },
    {
      label: "Strike",
      view: {
        ...mid,
        strikes: 2,
        batonsLeft: 4,
        events: [{ kind: "strike", n: 2, why: "miss" }],
      },
    },
    {
      label: "The king",
      view: {
        ...mid,
        unlimited: true,
        events: [{ kind: "king", side: "A" }],
      },
    },
    {
      label: "Half over",
      view: {
        ...mid,
        inning: 5,
        half: "top",
        events: [{ kind: "half", side: "A", runs: 1, why: "strikes" }],
      },
    },
    {
      label: "Throw-off",
      view: {
        ...mid,
        phase: "throwoff",
        inning: 9,
        throwoff: { round: 1, A: "hit", B: null },
        events: [{ kind: "throwoff", round: 1 }],
      },
    },
    {
      label: "Final",
      need: { kind: "over", winner: { winner: "A", how: "runs" } },
      view: {
        ...mid,
        phase: "over",
        inning: 9,
        line: {
          A: line([0, 2, 0, 2, 0, 0, 1, 0, 0], 5, 2, 3),
          B: line([1, 0, 0, 2, 0, 0, 0, 1, 0], 4, 3, 4),
        },
        box: { A: box(48, 11, 5, 2, 3, 6), B: box(51, 10, 4, 3, 2, 7) },
        events: [{ kind: "final" }],
      },
    },
  ],
  // an action the module sends, answered as the engine might: the next view, or
  // { ok: false, why }
  act: (action, view) =>
    action.act === "choose"
      ? {
          ...view,
          phase: "play",
          chooser: undefined,
          away: action.bat === "first" ? "A" : "B",
          events: [],
        }
      : { ok: false, why: "no such action" },
};
