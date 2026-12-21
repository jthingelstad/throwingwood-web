// While a mode's moment plays nothing goes on under it: no raise, no punishment kubb, no
// automatic raise, and another player's actions wait for it (docs/MODES.md "Each view").
import { test } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.js";
import { newAutoRaise } from "../../src/game/auto-raise.js";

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
