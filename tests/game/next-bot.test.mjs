// What the end card offers after one-sided games (src/game/next-bot.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOffer, RUN } from "../../src/game/next-bot.ts";

const store = () => {
  const kept = new Map();
  return {
    get: (k, fallback = null) => kept.get(k) ?? fallback,
    set: (k, v) => void kept.set(k, v),
  };
};
const one = (bot) => ({ sides: 1, A: [], B: [bot] });
let made = 0;
const play = (prefs, bot, won, throwLevel = "standard", id = `m${++made}`) =>
  nextOffer(prefs, { id, lineup: one(bot), won, throwLevel });
const run = (prefs, n, ...game) =>
  Array.from({ length: n }, () => play(prefs, ...game));

test("three wins in a row offer the next bot, once", () => {
  const p = store();
  assert.deepEqual(run(p, RUN, "beginner", true), [
    null,
    null,
    { bot: "club" },
  ]);
  assert.equal(play(p, "beginner", true), null, "the run starts again");
});

test("three losses offer a gentler bot, then the slow throw at the bottom", () => {
  assert.deepEqual(run(store(), RUN, "pro", false).at(-1), { bot: "club" });
  assert.deepEqual(run(store(), RUN, "beginner", false).at(-1), {
    throw: "easy",
  });
});

test("nothing past either end", () => {
  assert.equal(run(store(), RUN, "pro", true).at(-1), null);
  assert.equal(run(store(), RUN, "beginner", false, "easy").at(-1), null);
});

test("another result, bot or throw starts the run again", () => {
  for (const other of [
    ["club", false],
    ["beginner", true],
    ["club", true, "hard"],
  ]) {
    const p = store();
    run(p, RUN - 1, "club", true);
    play(p, ...other);
    assert.equal(play(p, "club", true), null, other.join(" "));
  }
});

test("an ended match opened again is not counted twice", () => {
  const p = store();
  for (let i = 0; i < RUN + 1; i++)
    assert.equal(play(p, "club", true, "standard", "same"), null);
});

test("only one against one counts, and a team game leaves the run alone", () => {
  const p = store();
  run(p, RUN - 1, "club", true);
  const team = { sides: 2, A: ["club"], B: ["club", "club"] };
  assert.equal(
    nextOffer(p, {
      id: "team",
      lineup: team,
      won: true,
      throwLevel: "standard",
    }),
    null,
  );
  assert.deepEqual(play(p, "club", true), { bot: "pro" });
});
