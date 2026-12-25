// What a pitch's match paid (src/net/pitch-chips.ts): the match payment that names this
// match, asked again until the api has verified the match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentFor, pitchPayment } from "../../src/net/pitch-chips.ts";

const answer = (recent, balance = 500) => ({ balance, recent });
const match = (at, amount, pitch = "abcdefghjkmn", n = 2) => ({
  at,
  kind: "match",
  amount,
  won: true,
  pitch,
  n,
});

test("paymentFor: this match's payment, never another match's or another kind", () => {
  const a = answer([
    { at: 300, kind: "badge", amount: 25, badge: "winner", level: "beginner" },
    // the match before, verified late: paid after this one began, won as this one
    match(250, 40, "abcdefghjkmn", 1),
    // a match on this device (no pitch)
    { at: 240, kind: "match", amount: 20, won: true },
    match(200, 35, "abcdefghjkmn", 2),
  ]);
  assert.deepEqual(paymentFor(a, "abcdefghjkmn", 2), {
    amount: 35,
    balance: 500,
  });
  assert.equal(paymentFor(a, "abcdefghjkmn", 3), null);
  assert.equal(paymentFor(a, "otherpitchxx", 2), null);
  assert.equal(paymentFor(answer([match(250, 0)]), "abcdefghjkmn", 2), null);
  assert.equal(
    paymentFor({ recent: [match(250, 40)] }, "abcdefghjkmn", 2),
    null,
  );
  assert.equal(paymentFor(null, "abcdefghjkmn", 2), null);
});

test("pitchPayment: asked again until the api has paid, then the payment", async () => {
  const answers = [
    answer([match(100, 30, "abcdefghjkmn", 1)]),
    Promise.reject(new Error("503")),
    answer([match(900, 45), match(100, 30, "abcdefghjkmn", 1)], 545),
  ];
  let asked = 0;
  const waited = [];
  const paid = await pitchPayment({
    mine: async () => answers[asked++],
    pitch: "abcdefghjkmn",
    n: 2,
    waits: [1, 2, 3, 4],
    sleep: async (ms) => waited.push(ms),
  });
  assert.equal(paid.amount, 45);
  assert.equal(paid.balance, 545);
  assert.equal(asked, 3);
  assert.deepEqual(waited, [1, 2, 3]);
});

test("pitchPayment: null signed out, when the card moved on, or never paid", async () => {
  const sleep = async () => {};
  const at = { pitch: "abcdefghjkmn", n: 2 };
  assert.equal(
    await pitchPayment({ mine: async () => null, ...at, sleep }),
    null,
  );
  let asked = 0;
  assert.equal(
    await pitchPayment({
      mine: async () => (asked++, answer([match(5, 40)])),
      ...at,
      still: () => false,
      sleep,
    }),
    null,
  );
  assert.equal(asked, 0, "not asked once the end card is gone");
  assert.equal(
    await pitchPayment({
      mine: async () => answer([]),
      ...at,
      waits: [1, 1],
      sleep,
    }),
    null,
  );
});

test("the exact receipt stops polling on zero and never scans the ledger", async () => {
  for (const status of ["paid", "unpaid"]) {
    let calls = 0,
      full = 0;
    const result = await pitchPayment({
      mine: () => {
        full++;
      },
      status: async () =>
        ++calls === 1
          ? { status: "pending" }
          : { status, amount: 4, balance: 16 },
      waits: [0, 0, 0],
      sleep: async () => {},
    });
    assert.equal(result?.amount ?? null, status === "paid" ? 4 : null);
    assert.equal(calls, 2);
    assert.equal(full, 0);
  }
});

test("a late answer belongs to the previous account or match", async () => {
  for (const direct of [true, false]) {
    let active = true;
    const answerLate = async () => {
      active = false;
      return { status: "paid", amount: 5, balance: 80, recent: [match(22, 5)] };
    };
    assert.equal(
      await pitchPayment({
        mine: answerLate,
        status: direct ? answerLate : null,
        pitch: "abcdefghjkmn",
        n: 2,
        still: () => active,
        waits: [0],
        sleep: async () => {},
      }),
      null,
    );
  }
});
