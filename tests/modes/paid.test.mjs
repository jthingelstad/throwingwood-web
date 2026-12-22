// What a mode's end screen says a game paid (src/modes/paid.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OLD,
  PAID_ASKS,
  PAID_WORDS,
  paidFor,
  sentLine,
} from "../../src/modes/paid.js";
import { fakeDom } from "../ui/fake-dom.mjs";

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

test("a game the rules changed under is an answer of its own, before its chips", async () => {
  assert.equal(
    await paidFor(api([row(0, { old: true, checked: null })]), game, { pause }),
    OLD,
  );
  // without `old`, nought is nought
  assert.equal(await paidFor(api([row(0)]), game, { pause }), 0);
});

// sentLine's words, drawn in the small stand-in DOM (tests/ui/fake-dom.mjs)
async function sentSays(rows) {
  fakeDom();
  const el = sentLine(
    api(rows),
    "two",
    Promise.resolve({ ok: true, id: "g1" }),
    { pause },
  );
  el.isConnected = true; // on the end screen
  for (let i = 0; i < 20 && el.textContent === PAID_WORDS.checking; i++)
    await new Promise((r) => setTimeout(r, 0));
  return el.textContent;
}

test("the end screen says the rules changed, or that nothing was paid", async () => {
  const old = await sentSays([{ id: "g1", chips: 0, old: true }]);
  assert.equal(
    old,
    "The rules changed after this game began, so it pays no chips.",
  );
  assert.equal(
    await sentSays([{ id: "g1", chips: 0 }]),
    "No chips for this one.",
  );
});
