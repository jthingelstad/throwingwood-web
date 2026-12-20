// What a pitch's match paid (src/net/pitch-chips.js): the newest match payment since the
// match began, won as it was, asked again until the api has verified the match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentSince, pitchPayment } from "../../src/net/pitch-chips.js";

const answer = (recent, balance = 500) => ({ balance, recent });
const match = (at, amount, won = true) => ({ at, kind: "match", amount, won });

test("paymentSince: this match's payment, never an older one or another kind", () => {
  const a = answer([
    { at: 300, kind: "badge", amount: 25, badge: "winner", level: "beginner" },
    match(250, 40),
    match(100, 30),
  ]);
  assert.deepEqual(paymentSince(a, 200, true), { amount: 40, balance: 500 });
  // the payment before this match began is another match's
  assert.equal(paymentSince(a, 260, true), null);
  // lost here, but the payment says won: another match's
  assert.equal(paymentSince(a, 200, false), null);
  // no winner: any match payment since
  assert.deepEqual(paymentSince(a, 200, null), { amount: 40, balance: 500 });
  assert.equal(paymentSince(answer([match(250, 0)]), 200, true), null);
  assert.equal(paymentSince({ recent: [match(250, 40)] }, 200, true), null);
  assert.equal(paymentSince(null, 0, true), null);
});

test("pitchPayment: asked again until the api has paid, then the payment", async () => {
  const answers = [
    answer([match(100, 30)]),
    Promise.reject(new Error("503")),
    answer([match(900, 45), match(100, 30)], 545),
  ];
  let asked = 0;
  const waited = [];
  const paid = await pitchPayment({
    mine: async () => answers[asked++],
    since: 500,
    won: true,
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
  assert.equal(
    await pitchPayment({ mine: async () => null, since: 0, sleep }),
    null,
  );
  let asked = 0;
  assert.equal(
    await pitchPayment({
      mine: async () => (asked++, answer([match(5, 40)])),
      since: 0,
      still: () => false,
      sleep,
    }),
    null,
  );
  assert.equal(asked, 0, "not asked once the end card is gone");
  assert.equal(
    await pitchPayment({
      mine: async () => answer([]),
      since: 0,
      waits: [1, 1],
      sleep,
    }),
    null,
  );
});
