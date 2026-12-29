// While a mode's moment plays nothing goes on under it: no raise, no punishment kubb, no
// automatic raise, and another player's actions wait for it (docs/MODES.md "Each view").
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.ts";
import { newAutoRaise } from "../../src/game/auto-raise.ts";

const held = (phase) => {
  const g = Object.create(Game.prototype);
  return Object.assign(g, {
    phase,
    need: { kind: phase },
    modal: 0,
    queue: [],
    punishAt: { x: 0, y: 0 },
    autoRaise: { ...newAutoRaise(), game: true, on: true },
    modeHost: { holding: true },
    engine: {
      job: null,
      apply() {
        throw new Error("applied during a moment");
      },
    },
    raiseNeed: () => ({ ends: [{ which: "near" }] }),
  });
};

test("a raise and a punishment kubb wait for the moment", () => {
  assert.deepEqual(held("raise").raise(0), { ok: false, why: "wait" });
  assert.deepEqual(held("punish").punish(), { ok: false, why: "wait" });
  held("raise").autoRaiseTick(60);
});

test("another player's action waits, and goes on when the moment is over", () => {
  const g = held("aim");
  g.applyRemote({ type: "variant", act: "x" });
  assert.equal(g.queue.length, 1);
  const applied = [];
  g.modeHost.holding = false;
  g.engine.apply = (a) => (applied.push(a.act), { ok: false });
  g.modeReleased();
  assert.deepEqual(applied, ["x"]);
});

// A race (a mode's `pace: "race"`): your own throw flies at real speed and its wood
// settles fast from a beat after the baton's first touch; anyone else's plays as in Kubb.
test("a race's playback: real flight, fast settle, only for your own throw", async () => {
  const { racePlayRate, tune } = await import("../../src/game/game.ts");
  const p = (t) => ({ t, rec: { timeline: { firstContact: { t: 0.9 } } } });
  assert.equal(racePlayRate(p(0.5)), 1);
  assert.equal(racePlayRate(p(0.9 + tune.raceBeat - 0.01)), 1);
  assert.equal(racePlayRate(p(0.9 + tune.raceBeat)), tune.raceSettle);
  assert.equal(racePlayRate({ t: 2, pending: true, rec: {} }), 1);
  assert.equal(racePlayRate({ t: 2, rec: { timeline: {} } }), 1);
  const g = Object.create(Game.prototype);
  g.modeHost = { pace: "race" };
  assert.equal(g.racePace({ local: true }), true);
  assert.equal(g.racePace({ local: false }), false);
  g.modeHost = { pace: null };
  assert.equal(g.racePace({ local: true }), false);
});

// Baseball's card between halves and the turn's cue both stand at the foot of the pitch
test("the turn's cue waits for the moment, then shows once", () => {
  const shown = [];
  const g = Object.assign(held("aim"), {
    need: { kind: "throw", turn: 2, throws: 6, card: { kind: "handoff" } },
    shownCards: new Set(),
    cards: { engineCard: (card) => shown.push(card.kind) },
  });
  g.showCard();
  assert.deepEqual(shown, []);
  assert.equal(g.cardWait, true);
  g.modeHost.holding = false;
  g.showCard();
  g.showCard();
  assert.deepEqual(shown, ["handoff"]);
  assert.equal(g.cardWait, false);
});
