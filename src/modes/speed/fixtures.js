// King Race's views as the engine will give them (MODES.md "Speed Kubb"): what
// /modes-dev/?mode=speed steps through. Never loaded by the game. `at` is the race
// clock when the view was taken (ms since GO), for the page with no race clock.
const lane = (left, splits = [], more = {}) => ({
  down: [],
  left,
  kingOpen: left === 0,
  batons: 0,
  splits,
  ...more,
});
// A lane's pieces as the engine's view gives them (view().lanes[K].items): the five on
// the far baseline, the first `down` of them lying (a quarter turn about x), the king.
const R = Math.SQRT1_2;
const items = (down, king = false) => [
  ...[-2, -1, 0, 1, 2].map((x, i) => ({
    id: `b${i + 1}`,
    kind: "kubb",
    team: "B",
    x,
    y: i < down ? 8.07 : 8,
    z: i < down ? 0.035 : 0.075,
    ...(i < down
      ? { qw: R, qx: -R, qy: 0, qz: 0 }
      : { qw: 1, qx: 0, qy: 0, qz: 0 }),
  })),
  {
    id: "king",
    kind: "king",
    x: 0,
    y: king ? 4.15 : 4,
    z: king ? 0.045 : 0.15,
    ...(king
      ? { qw: R, qx: -R, qy: 0, qz: 0 }
      : { qw: 1, qx: 0, qy: 0, qz: 0 }),
  },
];

const base = {
  id: "speed",
  rev: 1,
  name: "Speed Kubb",
  game: "kingrace",
  phase: "race",
  limit: 300000,
  countdown: 3000,
  lanes: { A: lane(5), B: lane(5) },
  events: [],
};
const midA = lane(3, [6200, 11800], { batons: 6 });
const midB = lane(2, [4100, 9300, 13900], {
  batons: 7,
  name: "Computer",
  items: items(3),
});
const openA = lane(0, [6200, 11800, 17400, 22100, 26800], {
  batons: 17,
  kingOpen: true,
});
const lateB = lane(1, [4100, 9300, 13900, 21000], {
  batons: 15,
  name: "Computer",
  items: items(4),
});
const doneA = lane(0, [6200, 11800, 17400, 22100, 26800, 31450], {
  batons: 19,
  kingOpen: true,
  time: 31450,
});
const doneB = lane(0, [4100, 9300, 13900, 21000, 27300, 31900], {
  name: "Computer",
  items: items(5, true),
  batons: 21,
  kingOpen: true,
  time: 31900,
});

export default {
  steps: [
    {
      label: "Ready",
      need: { kind: "wait" },
      view: { ...base, phase: "ready", at: -6000 },
    },
    {
      label: "Countdown",
      need: { kind: "wait" },
      view: { ...base, phase: "countdown", at: -3200 },
    },
    { label: "Racing", view: { ...base, at: 400 } },
    {
      label: "Mid race",
      view: { ...base, at: 14200, lanes: { A: midA, B: midB } },
    },
    {
      label: "A kubb down",
      view: {
        ...base,
        at: 17400,
        lanes: { A: lane(2, [...midA.splits, 17400], { batons: 9 }), B: midB },
        events: [{ kind: "base", lane: "A", t: 17400, ids: [7], left: 2 }],
      },
    },
    {
      label: "My king opens",
      view: {
        ...base,
        at: 26800,
        lanes: { A: openA, B: lateB },
        events: [
          { kind: "base", lane: "A", t: 26800, ids: [10], left: 0 },
          { kind: "open", lane: "A", t: 26800 },
        ],
      },
    },
    {
      label: "Their king opens",
      view: {
        ...base,
        at: 27300,
        lanes: {
          A: openA,
          B: { ...doneB, time: undefined, splits: doneB.splits.slice(0, 5) },
        },
        events: [
          { kind: "base", lane: "B", t: 27300, ids: [9], left: 0 },
          { kind: "open", lane: "B", t: 27300 },
        ],
      },
    },
    {
      label: "Photo finish",
      need: { kind: "wait" },
      view: {
        ...base,
        phase: "photo",
        at: 31450,
        lanes: {
          A: doneA,
          B: { ...doneB, time: undefined, splits: doneB.splits.slice(0, 5) },
        },
        events: [{ kind: "finish", lane: "A", t: 31450 }],
      },
    },
    {
      label: "I win",
      need: { kind: "over", winner: "A", how: "king" },
      view: {
        ...base,
        phase: "over",
        at: 31900,
        lanes: { A: doneA, B: doneB },
        events: [{ kind: "finish", lane: "B", t: 31900 }, { kind: "final" }],
      },
    },
    {
      label: "They win",
      need: { kind: "over", winner: "B", how: "king" },
      view: {
        ...base,
        phase: "over",
        at: 31900,
        lanes: {
          A: { ...lateB, batons: 24 },
          B: doneB,
        },
        events: [{ kind: "finish", lane: "B", t: 31900 }, { kind: "final" }],
      },
    },
    {
      label: "Early king",
      need: { kind: "over", winner: "B", how: "last" },
      view: {
        ...base,
        phase: "over",
        at: 9900,
        lanes: { A: lane(4, [5200], { batons: 5, out: "early" }), B: midB },
        events: [{ kind: "earlyKing", lane: "A", t: 9900 }, { kind: "final" }],
      },
    },
    {
      label: "Time",
      need: { kind: "over", winner: "B", how: "time" },
      view: {
        ...base,
        phase: "over",
        at: 300000,
        lanes: {
          A: lane(2, [41000, 98000, 160000], { batons: 88 }),
          B: lane(1, [30000, 77000, 140000, 222000], { batons: 91 }),
        },
        events: [{ kind: "final" }],
      },
    },
    {
      // the longest name a player may type (24 letters), on a small phone's end page
      label: "They win, a long name",
      need: { kind: "over", winner: "B", how: "king" },
      view: {
        ...base,
        phase: "over",
        at: 31900,
        lanes: {
          A: { ...lateB, name: undefined, batons: 24 },
          B: { ...doneB, name: "Bartholomew Ravenscrofts" },
        },
        events: [{ kind: "finish", lane: "B", t: 31900 }, { kind: "final" }],
      },
    },
  ],
  act: () => ({ ok: false, why: "a race has no mode actions yet" }),
};
