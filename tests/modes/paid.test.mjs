// What a mode's end screen says a game paid (src/modes/paid.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PAID_ASKS, paidFor } from "../../src/modes/paid.js";

const game = { variant: "two", code: "k7m2qx4p", n: 2 };
const row = (chips, over = {}) => ({
  n: 2,
  pitch: { code: "k7m2qx4p" },
  chips,
  ...over,
});
function api(...answers) {
  const asked = [];
  return {
    asked,
    modeGames: async (...a) => {
      asked.push(a);
      const r = answers[Math.min(asked.length, answers.length) - 1];
      if (r instanceof Error) throw r;
      return r;
    },
  };
}
const pause = async () => {};

test("asks until this game has been checked, past a failure and other games", async () => {
  const other = [row(9, { n: 1 }), row(8, { pitch: { code: "other" } })];
  const away = new Error("away");
  const a = api(away, away, other, other, [...other, row(null)], [row(40)]);
  assert.equal(await paidFor(a, game, { pause }), 40);
  // the newest page, then every page while the game is not on it
  assert.deepEqual(
    a.asked.map(([, opts]) => opts?.pages ?? "all"),
    [1, "all", 1, "all", 1, 1],
  );
});

test("a game that paid nothing is an answer; one never checked is none", async () => {
  assert.equal(await paidFor(api([row(0)]), game, { pause }), 0);
  const never = api([row(null)]);
  assert.equal(await paidFor(never, game, { pause }), null);
  assert.equal(never.asked.length, PAID_ASKS.length);
});

test("nothing more is asked once the end screen has gone", async () => {
  const a = api([row(null)]);
  assert.equal(
    await paidFor(a, game, { pause, live: () => a.asked.length < 1 }),
    null,
  );
  assert.equal(a.asked.length, 1);
});
