// Power Kubb's views as the engine gives them (modes/power/mode.lua there), made by hand:
// what /modes-dev/ steps through (docs/MODES.md) and the tests read. Never loaded by the
// game. The pieces are the Kubb engine's, so an effect names one of its kubbs.
const M = (
  id: string,
  name: string,
  kind: string,
  cost: number,
  aim?: string,
) => ({ id, name, kind, cost, aim });
export const MOVES = [
  M("lowg", "Low G's", "world", 60),
  M("bonus", "Bonus Baton", "baton", 120),
  M("giant", "Giant Baton", "baton", 160),
  M("shield", "Kubb Shield", "kubb", 120, "kubb"),
  M("boulder", "Boulder", "pitch", 150, "point"),
  M("bomb", "Bomb Baton", "baton", 220),
  M("bandit", "Baton Bandit", "baton", 280),
  M("heal", "Heal a Kubb", "kubb", 380, "kubb"),
];
// the engine's own lines (modes/power/numbers.lua)
const WORDS = {
  lowg: "This throw flies at half gravity.",
  bonus: "One more baton this turn.",
  giant: "Your next baton is twice as long.",
  shield: "Stops one baton dead on the kubb you pick.",
  boulder: "Stands in your half for their next turn.",
  bomb: "Goes off where it stops.",
  bandit: "Their next turn has one baton fewer, yours one more.",
  heal: "Stand a kubb on your baseline instead of throwing it in.",
};
export const OWN = ["a1", "a2", "a3", "a4", "a5"];
export const THEIRS = ["b1", "b2", "b3", "b4", "b5"];

export function at(A: number, B: number, more: any = {}) {
  const armed = more.armed ?? null;
  const side = more.side ?? "A";
  const have = side === "A" ? A : B;
  return {
    id: "power",
    rev: 1,
    name: "Power Kubb",
    power: { A, B },
    cap: 600,
    turnEarned: 0,
    totals: {
      A: { earned: 1240, spent: 1080, moves: 7 },
      B: { earned: 890, spent: 610, moves: 4 },
      best: { side: "A", move: "bomb", felled: 4 },
    },
    heals: { A: 0, B: 0 },
    moves: MOVES.map((m) => {
      const why = armed ? "armed" : m.cost > have ? "power" : undefined;
      const e: Record<string, any> = {
        ...m,
        words: (WORDS as Record<string, any>)[m.id],
        ok: !why,
        why,
      };
      if (e.ok && m.id === "shield") e.targets = OWN.map((kubb) => ({ kubb }));
      if (e.ok && m.id === "heal") e.targets = [{ kubb: "gone" }];
      return e;
    }),
    armed,
    effects: [],
    events: [],
    boulder: { r: 0.354, king: 1 },
    ...more,
  };
}
const earn = (side: string, amount: number, why: string, kubb?: string) => ({
  kind: "earn",
  side,
  amount,
  why,
  kubb,
});
const buy = (side: string, move: string) => ({
  kind: "buy",
  side,
  move,
  cost: MOVES.find((m) => m.id === move)!.cost,
});
const shield = (side: string, kubb: string) => ({
  id: 1,
  move: "shield",
  side,
  kubb,
  starts: 1,
  ends: 2,
});

const bought = (label: string, move: string, more: Record<string, any>) => ({
  label,
  view: at(90, 130, { events: [buy("A", move)], ...more }),
});

export default {
  steps: [
    { label: "Start", view: at(0, 0) },
    {
      label: "One baton",
      view: at(80, 20, {
        turnEarned: 60,
        events: [
          earn("A", 10, "baton"),
          earn("A", 50, "base", THEIRS[1]),
          earn("B", 20, "lost", THEIRS[1]),
        ],
      }),
    },
    {
      label: "A double",
      view: at(210, 60, {
        turnEarned: 130,
        events: [
          earn("A", 10, "baton"),
          earn("A", 50, "base", THEIRS[2]),
          earn("A", 50, "base", THEIRS[3]),
          earn("A", 20, "extra", THEIRS[3]),
          earn("B", 20, "lost", THEIRS[2]),
          earn("B", 20, "lost", THEIRS[3]),
        ],
      }),
    },
    { label: "Some power", view: at(260, 130) },
    { label: "Full", view: at(600, 410) },
    bought("Low G's", "lowg", { armed: "lowg" }),
    bought("Bonus Baton", "bonus", { armed: null }),
    bought("Giant Baton", "giant", { armed: "giant" }),
    bought("Bomb Baton", "bomb", { armed: "bomb" }),
    {
      label: "Blast",
      view: at(250, 110, {
        events: [
          earn("A", 10, "baton"),
          earn("A", 50, "base", THEIRS[1]),
          earn("A", 50, "base", THEIRS[2]),
          earn("A", 20, "extra", THEIRS[2]),
          { kind: "blast", side: "A", x: -0.5, y: 7.8, r: 0.5 },
        ],
      }),
    },
    bought("Kubb Shield", "shield", {
      events: [
        buy("A", "shield"),
        { kind: "effect", move: "shield", side: "A", kubb: OWN[1] },
      ],
      effects: [shield("A", OWN[1])],
    }),
    {
      label: "Their shield",
      view: at(90, 10, { effects: [shield("B", THEIRS[2])] }),
    },
    {
      label: "Shield hit",
      view: at(100, 10, {
        events: [
          earn("A", 10, "baton"),
          {
            kind: "effect",
            move: "shield",
            side: "B",
            kubb: THEIRS[2],
            t: 0.9,
          },
        ],
      }),
    },
    bought("Boulder", "boulder", {
      events: [
        buy("A", "boulder"),
        { kind: "effect", move: "boulder", side: "A", x: -0.8, y: 2.4 },
      ],
      effects: [
        {
          id: 2,
          move: "boulder",
          side: "A",
          x: -0.8,
          y: 2.4,
          r: 0.354,
          starts: 2,
          ends: 2,
        },
      ],
    }),
    bought("Baton Bandit", "bandit", {
      effects: [{ id: 3, move: "bandit", side: "A" }],
    }),
    bought("Heal a Kubb", "heal", {
      events: [
        buy("A", "heal"),
        { kind: "effect", move: "heal", side: "A", kubb: OWN[3] },
      ],
    }),
    {
      label: "They buy",
      view: at(260, 20, { events: [buy("B", "bomb")] }),
    },
    {
      label: "They steal",
      view: at(260, 20, { events: [buy("B", "bandit")] }),
    },
    {
      label: "Their boulder",
      view: at(260, 20, {
        effects: [
          {
            id: 4,
            move: "boulder",
            side: "B",
            x: 0.4,
            y: 6.9,
            r: 0.354,
            starts: 1,
            ends: 1,
          },
        ],
      }),
    },
    {
      label: "Over",
      need: { kind: "over", winner: { winner: "A", how: "king" } },
      view: at(160, 280),
    },
  ],
  act(action: Record<string, any>, view: Record<string, any>) {
    const move = view.moves.find(
      (m: Record<string, any>) => m.id === action.move,
    );
    if (action.act !== "buy" || !move) return { ok: false, why: "none" };
    if (!move.ok) return { ok: false, why: move.why };
    const { kubb, x, y } = action;
    const spot = move.aim === "kubb" ? { kubb } : { x, y };
    // two of the engine's refusals, to see them said
    if (move.aim === "point" && y > 4) return { ok: false, why: "own" };
    if (move.aim === "point" && Math.hypot(x, y - 4) < 1.354)
      return { ok: false, why: "king" };
    const armed = ["lowg", "giant", "bomb"].includes(move.id) ? move.id : null;
    const events: any[] = [buy("A", move.id)];
    if (move.aim)
      events.push({ kind: "effect", move: move.id, side: "A", ...spot });
    const effects = [...view.effects];
    if (move.aim && move.id !== "heal")
      effects.push({ id: 9, move: move.id, side: "A", ...spot, starts: 2 });
    return at(view.power.A - move.cost, view.power.B, {
      armed,
      events,
      effects,
    });
  },
};
