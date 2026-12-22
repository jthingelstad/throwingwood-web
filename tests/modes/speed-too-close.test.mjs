// A race found too close to call after it ended (src/modes/speed/verdict.js): the end card
// learns it from the game's row, and holds its headline where it could be so.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOO_CLOSE,
  VERDICT,
  mayBeTooClose,
  tooCloseHead,
  watchVerdict,
} from "../../src/modes/speed/verdict.js";
import { bestOf, dropBest, keepBest } from "../../src/modes/speed/words.js";
import { paidLine } from "../../src/modes/paid.js";
import { fakeDom } from "../ui/fake-dom.mjs";

const race = (A, B) => ({ lanes: { A, B } });
const both = race({ time: 31000 }, { time: 31400 });
const many = (...lanes) => ({
  many: {},
  lanes: Object.fromEntries(lanes.map((l, i) => ["ABCDEFGH"[i], l])),
});
const rowOf = (row) => ({ row: Promise.resolve(row) });
const said = async (view, paid, opts) => {
  const states = [];
  const stop = watchVerdict(view, paid, (s) => states.push(s), opts);
  await new Promise((r) => setTimeout(r, 5));
  stop();
  return states;
};

test("only a race of two people or more, every one of them done, could be too close", () => {
  assert.equal(mayBeTooClose(both), true);
  assert.equal(mayBeTooClose(race({ time: 31000 }, {})), false);
  assert.equal(
    mayBeTooClose(race({ time: 31000 }, { time: 31400, cpu: true })),
    false,
  );
  const out = { out: "cracked" };
  assert.equal(mayBeTooClose(many(out, out, { ...out, cpu: true })), true);
  assert.equal(mayBeTooClose(many(out, out, {})), false);
  assert.equal(mayBeTooClose(many(out, { ...out, cpu: true })), false);
});

test("a close race is checked first: then it stands, or nobody won it", async () => {
  const king = rowOf({ won: true, how: "king", chips: 20 });
  const close = rowOf({ won: null, how: TOO_CLOSE, chips: 5 });
  assert.deepEqual(await said(both, king), ["held", "stands"]);
  assert.deepEqual(await said(both, close), ["held", "close"]);
  // one that did not look close, and is: what was said changes
  const alone = race({ time: 31000 }, {});
  assert.deepEqual(await said(alone, king), ["stands"]);
  assert.deepEqual(await said(alone, close), ["stands", "close"]);
  // no answer: what the race itself says, and nothing is held with no one to ask
  assert.deepEqual(await said(both, rowOf(null)), ["held", "stands"]);
  assert.deepEqual(await said(both, null), ["stands"]);
});

test("the headline is held for so long and no longer, and the row still counts after", async () => {
  let answer;
  const states = [];
  const row = new Promise((r) => (answer = r));
  watchVerdict(both, { row }, (s) => states.push(s), { hold: 0.005 });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(states, ["held", "stands"]);
  answer({ how: TOO_CLOSE });
  await row;
  assert.deepEqual(states, ["held", "stands", "close"]);
});

test("its words: nobody wins, who is paid, and a place already final", () => {
  const paid = { chips: 5 };
  assert.deepEqual(tooCloseHead(both, paid, "A"), {
    won: false,
    title: VERDICT.close,
    why: `${VERDICT.why} You are both paid for playing.`,
  });
  assert.equal(tooCloseHead(both, { chips: 0 }, "A").why, VERDICT.why);
  const eight = many({ place: 5 }, { place: 1 }, { place: 2 });
  assert.equal(
    tooCloseHead(eight, paid, "A").why,
    `${VERDICT.why} You came 5th of 3. Everyone is paid for playing.`,
  );
  assert.ok(!tooCloseHead(eight, paid, "C").why.includes("You came"));
});

test("no time from it is a best: the one before it is back", () => {
  const kept = new Map();
  globalThis.localStorage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, v),
    removeItem: (k) => kept.delete(k),
  };
  dropBest("kingrace", keepBest("kingrace", 31000));
  assert.equal(bestOf("kingrace"), null);
  keepBest("kingrace", 32000);
  dropBest("kingrace", keepBest("kingrace", 31000));
  assert.equal(bestOf("kingrace"), 32000);
  delete globalThis.localStorage;
});

test("the line of what a game paid hands on the game's row", async () => {
  fakeDom();
  const mine = { n: 2, pitch: { code: "k7m2qx4p" }, chips: 5, how: TOO_CLOSE };
  const el = paidLine(
    { modeGames: async () => [mine] },
    { variant: "speed", code: "k7m2qx4p", n: 2 },
    { pause: async () => {}, live: () => true },
  );
  assert.equal(await el.row, mine);
});
