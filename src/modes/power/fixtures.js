// Power Kubb's views as the engine will give them (docs/MODES.md "The development page"):
// what /modes-dev/ steps through. Never loaded by the game.
const MOVES = [
  ["bonus", "Bonus Baton", 120, null],
  ["giant", "Giant Baton", 160, null],
  ["lowg", "Low G's", 60, null],
  ["boulder", "Boulder", 150, null],
  ["bomb", "Bomb Baton", 220, null],
  ["shield", "Kubb Shield", 120, "kubb"],
  ["bandit", "Baton Bandit", 280, null],
  ["heal", "Heal a Kubb", 380, "kubb"],
];
const at = (A, B, more = {}) => ({
  id: "power",
  rev: 1,
  name: "Power Kubb",
  power: { A, B },
  cap: 600,
  turnEarned: 0,
  moves: MOVES.map(([id, name, cost, aim]) => ({
    id,
    name,
    kind: "baton",
    cost,
    aim,
    ok: A >= cost,
    ...(A >= cost ? {} : { why: "power" }),
  })),
  armed: null,
  effects: [],
  events: [],
  ...more,
});

export default {
  steps: [
    { label: "Start", view: at(0, 0) },
    {
      label: "Earned",
      view: at(80, 0, {
        turnEarned: 80,
        events: [
          { kind: "earn", side: "A", amount: 10, why: "baton" },
          { kind: "earn", side: "A", amount: 50, why: "baseline", kubb: 6 },
          { kind: "earn", side: "A", amount: 20, why: "extra", kubb: 7 },
        ],
      }),
    },
    { label: "Some power", view: at(240, 130) },
    {
      label: "Blast",
      view: at(20, 130, {
        events: [{ kind: "blast", x: 0.4, y: 7.8, r: 0.8 }],
      }),
    },
    { label: "Full", view: at(600, 410) },
    {
      label: "Over",
      need: { kind: "over", winner: { winner: "A", how: "king" } },
      view: at(330, 90),
    },
  ],
  act(action, view) {
    const move = view.moves.find((m) => m.id === action.move);
    if (action.act !== "buy" || !move)
      return { ok: false, why: "no such move" };
    if (!move.ok) return { ok: false, why: move.why };
    return at(view.power.A - move.cost, view.power.B, {
      armed: move.id,
      events: [{ kind: "buy", side: "A", move: move.id, cost: move.cost }],
    });
  },
};
