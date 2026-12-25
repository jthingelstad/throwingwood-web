// A race found too close to call after it ended (src/modes/speed/verdict.ts): the end card
// learns it from the game's row, and holds its headline where it could be so.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOO_CLOSE,
  VERDICT,
  mayBeTooClose,
  tooCloseHead,
  watchVerdict,
  whenItStands,
} from "../../src/modes/speed/verdict.ts";
import { paidLine } from "../../src/modes/paid.ts";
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
  // the time up counts the kubbs down of those still in; both out, the last to go wins
  const ended = (how, A, B) => mayBeTooClose({ ...race(A, B), how });
  const early = { out: "early" };
  assert.equal(ended("time", {}, {}), true);
  assert.equal(ended("time", {}, early), false);
  assert.equal(ended("time", {}, { cpu: true }), false);
  assert.equal(ended("out", early, early), true);
  assert.equal(ended("last", {}, early), false);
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

test("a time is a best once its race is known to stand, and never one too close", async () => {
  const kept = async (view, paid) => {
    let n = 0;
    whenItStands(view, paid, { won: true, time: 31000 }, () => n++);
    const atOnce = n;
    await new Promise((r) => setTimeout(r, 5));
    return [atOnce, n, paid?.stay ?? false];
  };
  const mine = { won: true, how: "king", time: 31000 };
  const cpu = race({ time: 31000 }, { time: 31400, cpu: true });
  assert.deepEqual(await kept(cpu, null), [1, 1, false]);
  assert.deepEqual(await kept(both, rowOf(mine)), [0, 1, true]);
  assert.deepEqual(await kept(both, rowOf({ how: TOO_CLOSE })), [0, 0, true]);
  assert.deepEqual(await kept(both, rowOf(null)), [0, 0, true]);
  // somebody only watching has no row, and it is not their time
  assert.deepEqual(await kept(both, null), [0, 0, false]);
});

test("a time is a best only where the race's row has the run the card shows", async () => {
  const kept = async (row, stopped = false) => {
    let n = 0;
    const paid = rowOf(row);
    const run = { won: true, time: 31000 };
    const stop = whenItStands(both, paid, run, () => n++);
    if (stopped) stop();
    await new Promise((r) => setTimeout(r, 5));
    return [n, paid.stay];
  };
  const row = { won: true, how: "king", time: 31000 };
  assert.deepEqual(await kept(row), [1, true]);
  // the run was thrown out, and the race recorded has the other one winning
  assert.deepEqual(await kept({ won: false, how: "king" }), [0, true]);
  assert.deepEqual(await kept({ ...row, won: false }), [0, true]);
  // or the same winner in another time, or no time the check could give
  assert.deepEqual(await kept({ ...row, time: 31950 }), [0, true]);
  assert.deepEqual(await kept({ won: true, how: "king" }), [0, true]);
  // a card replaced by the right one waits no more, and nothing more is asked for it
  assert.deepEqual(await kept(row, true), [0, false]);
});

test("the row is asked for after the card has gone, where the card said so", async () => {
  fakeDom();
  for (const stay of [true, false]) {
    let asked = 0;
    const el = paidLine(
      {
        modeGames: async () => {
          asked++;
          return [{ n: 2, pitch: { code: "k7m2qx4p" }, chips: 5 }];
        },
      },
      { variant: "speed", code: "k7m2qx4p", n: 2 },
      { pause: () => new Promise((r) => setTimeout(r, 1)) },
    );
    el.stay = stay; // never on the page here
    assert.equal((await el.row)?.chips ?? null, stay ? 5 : null);
    assert.equal(asked > 0, stay);
  }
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
