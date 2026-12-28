// King Race's views as the engine will give them (MODES.md "Speed Kubb"): what
// /modes-dev/?mode=speed steps through. Never loaded by the game. `at` is the race
// clock when the view was taken (ms since GO), for the page with no race clock.
const lane = (left: number, splits: any[] = [], more: any = {}) => ({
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
const items = (down: number, king = false) => [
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

// The second game's views (its field rules): eight lanes, yours the first. `field` and
// `waiting` name who sent each kubb.
const FIELD = [
  { id: "a6", x: 0.412, y: 5.086 },
  { id: "a7", x: -0.572, y: 5.791 },
  { id: "a8", x: -0.003, y: 5.17 },
  { id: "a9", x: 0.558, y: 5.069 },
  { id: "a10", x: 0.179, y: 5.264 },
];
const sent = (...from: any[]) =>
  from.map((L, i) => ({ ...FIELD[i], from: L, at: 1000 * i }));
const lane8 = (L: string, more: any = {}) => ({
  left: 5,
  down: [],
  field: [],
  waiting: [],
  incoming: 0,
  inFlight: 0,
  cracks: 0,
  clears: 0,
  sent: 0,
  ko: 0,
  batons: 9,
  known: 0,
  splits: [],
  place: 4,
  ...(L === "A"
    ? {}
    : {
        cpu: true,
        name: `Club Bot${L === "B" ? "" : ` ${"ABCDEFGH".indexOf(L)}`}`,
      }),
  ...more,
});
const eight = (
  at: number,
  mine: Record<string, any>,
  rivals: any = {},
  more: any = {},
) => ({
  ...base,
  game: "many",
  limit: 600000,
  at,
  lane: "A",
  many: {
    name: "Game Two",
    pressure: at < 90000 ? 1 : 2,
    pressureNext: at < 90000 ? 90000 : 150000,
    graceUntil: 0, // (the development page's clock is its own)
    cracksOut: 3,
    fieldMax: 5,
    landGap: at < 45000 ? 5000 : 2500,
    delay: 1500,
    attacks: [],
  },
  lanes: Object.fromEntries(
    [..."ABCDEFGH"].map((L) => [
      L,
      lane8(L, L === "A" ? mine : (rivals[L] ?? {})),
    ]),
  ),
  ...more,
});
const theirs = {
  B: { cracks: 2, place: 7, field: sent("A", "C", "C") },
  C: { cracks: 1, place: 5, left: 2 },
  D: { out: "cracked", outAt: 41000, place: 8, cracks: 3 },
  H: { place: 1, left: 1 },
};

// King Race with more than two in it: yours the first lane, one racer finished, one out,
// everybody else on the way.
const NAMES = [
  "Ada Birch",
  "Rob Maple",
  "Quiet Birch",
  "Snappy Sycamore",
  "Giddy Juniper",
  "Bartholomew Ravenscrofts",
  "Mossy Oak",
  "Tall Aspen",
  "Swift Cedar",
  "Old Pine",
  "Merry Willow",
];
const crowd = (n: number, over = false) => {
  const times = [4100, 9300, 13900, 21000, 27300, 31900];
  const lanes = Object.fromEntries(
    [..."ABCDEFGHIJKL"].slice(0, n).map((L, i) => {
      if (!i) return [L, lane(2, [6200, 11800, 17400], { batons: 14 })];
      const down = i === 2 ? 6 : [4, 0, 2, 3, 1][i % 5];
      return [
        L,
        lane(
          Math.max(0, 5 - down),
          times.slice(0, down).map((t) => t + i * 130),
          {
            name: NAMES[i - 1],
            batons: 9 + i,
            items: items(Math.min(5, down), down > 5),
            ...(down > 5 ? { time: times[5] + i * 130 } : {}),
            ...(i === 3 ? { out: "early", outAt: 15200 } : {}),
          },
        ),
      ];
    }),
  );
  return { ...base, at: 33000, ...(over ? { phase: "over" } : {}), lanes };
};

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
    { label: "Three racing", view: crowd(3) },
    { label: "Twelve racing", view: crowd(12) },
    {
      label: "Twelve, the end",
      need: { kind: "over", winner: "C", how: "king" },
      view: { ...crowd(12, true), winner: "C", how: "king" },
    },
    {
      label: "Second game: twelve",
      view: ((v: any) => ({
        ...v,
        lanes: {
          ...v.lanes,
          ...Object.fromEntries(
            [..."IJKL"].map((L, i) => [
              L,
              lane8(L, { cpu: false, name: NAMES[i], place: 9 + i }),
            ]),
          ),
        },
      }))(eight(31000, { left: 3, place: 2, field: sent("H") }, theirs)),
    },
    {
      label: "Second game: calm",
      view: eight(31000, { left: 3, place: 2, field: sent("H") }, theirs),
    },
    {
      label: "Second game: full, a crack coming",
      view: eight(
        94000,
        {
          left: 3,
          place: 6,
          cracks: 1,
          field: sent("H", "C", "C", "E", "B"),
          waiting: [{ from: "H", n: 2, at: 92000 }],
          incoming: 2,
          next: [
            { from: "H", at: 95200, cracks: true },
            { from: "H", at: 97700 },
          ],
        },
        theirs,
      ),
    },
    {
      // some due, one after another, and more still in the air
      label: "Second game: a race of kubbs",
      view: eight(
        124000,
        {
          left: 2,
          place: 3,
          field: sent("H", "C"),
          waiting: [
            { from: "E", n: 6, at: 122000 },
            { from: "H", n: 6, at: 9e9 },
          ],
          incoming: 12,
          inFlight: 6,
          next: [0, 1, 2, 3, 4, 5].map((i) => ({
            from: "E",
            at: 125000 + 2500 * i,
            ...(i === 3 ? { cracks: true } : {}),
          })),
        },
        theirs,
        {},
      ),
    },
    {
      label: "Second game: cracked, one left",
      view: eight(96000, { left: 3, place: 7, cracks: 2 }, theirs, {
        events: [{ kind: "crack", lane: "A", by: "H", at: 96000, cracks: 2 }],
      }),
    },
    {
      label: "Second game: the end",
      need: { kind: "over", winner: "H", how: "last" },
      view: eight(
        204000,
        { out: "cracked", outAt: 98000, place: 7, cracks: 3 },
        {
          ...theirs,
          H: { place: 1, cracks: 1, sent: 41, ko: 3, clears: 2 },
        },
        { phase: "over", winner: "H", decided: 204000 },
      ),
    },
    {
      // three people, and the last two out on the same moment: the finish is checked
      label: "Second game: the last two together",
      need: { kind: "over", winner: "A", how: "last" },
      view: eight(
        204000,
        { out: "cracked", outAt: 203600, place: 1, cracks: 3, sent: 38 },
        Object.fromEntries(
          ["H", "B", "C", "D", "E", "F", "G"].map((L, i) => [
            L,
            {
              ...(theirs as Record<string, any>)[L],
              cpu: i > 1,
              out: "cracked",
              outAt: 203100 - i * 9000,
              place: i + 2,
              cracks: 3,
            },
          ]),
        ),
        { phase: "over", winner: "A", decided: 203600 },
      ),
    },
  ],
  act: () => ({ ok: false, why: "a race has no mode actions yet" }),
};
