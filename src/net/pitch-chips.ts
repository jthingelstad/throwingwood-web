// What a match on a shared pitch paid, for its end card's chips row (backend/api/API.md
// "Chips"; playtest 2026-12-19: "After a multiplayer game on an online pitch the game
// doesn't display the chips and badges earned"). A device match's payment comes back
// with the call that sends it (`POST game`'s `reward`); a pitch's match is paid by the
// api when it verifies the result the pitch server pushed ("Verified results"), seconds
// to half a minute after the end. With a pitch creation time from the server,
// ask for the exact signed-in match. Older servers still use the recent payments
// list. A known unpaid result stops the lookup, a pending one can be tried again.
//
//   const paid = await pitchPayment({ mine, pitch, n })
//     mine   () -> account/chips's answer (chipsApi(...).mine), null signed out
//     pitch  the pitch's code; n: the match's number on it
//     still  () -> bool: whether the end card is still this match's (asked between tries)
//   -> { amount, balance, answer } or null (signed out, nothing paid, the sixth match of
//      the day, a refused call, or not paid within the tries)
//
// The waits between asks are `pitchChipsTune.waits`: long enough for a long match's
// verification (the reel function plays the whole match again: 32 s for a 229-action
// match on 2026-12-19), few enough to stay far inside the api's day caps.
import type { Payment } from "./api-answers.ts";
export const pitchChipsTune = {
  waits: [2000, 3000, 5000, 8000, 10000, 12000, 15000, 20000],
};

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Match n of pitch `pitch`'s payment in `answer` (account/chips); null when it has none.
export function paymentFor(
  answer: Record<string, any> | null,
  pitch: string,
  n: number,
) {
  if (!answer) return null;
  const recent = Array.isArray(answer.recent) ? answer.recent : [];
  const hit = recent.find(
    (p: Payment) =>
      p?.kind === "match" &&
      p.pitch === pitch &&
      p.n === n &&
      Number.isSafeInteger(p.amount) &&
      p.amount > 0,
  );
  if (!hit || !Number.isSafeInteger(answer.balance) || answer.balance < 0)
    return null;
  return { amount: hit.amount, balance: answer.balance };
}

export async function pitchPayment({
  mine,
  status = null,
  pitch,
  n,
  still = () => true,
  waits = pitchChipsTune.waits,
  sleep = sleepMs,
}: {
  mine?: any;
  status?: any;
  pitch?: any;
  n?: any;
  still?: (...args: any[]) => any;
  waits?: any;
  sleep?: (...args: any[]) => any;
}) {
  for (const wait of waits) {
    await sleep(wait);
    if (!still()) return null;
    let answer;
    try {
      if (status) {
        const receipt = await status();
        if (!still() || !receipt || receipt.status === "unpaid") return null;
        if (receipt.status !== "paid") continue;
        if (
          !Number.isSafeInteger(receipt.amount) ||
          receipt.amount <= 0 ||
          !Number.isSafeInteger(receipt.balance) ||
          receipt.balance < 0
        )
          return null;
        return {
          amount: receipt.amount,
          balance: receipt.balance,
          answer: receipt,
        };
      }
      answer = await mine();
    } catch {
      continue;
    }
    // signed out: nothing is paid
    if (!answer || !still()) return null;
    const paid = paymentFor(answer, pitch, n);
    if (paid) return { ...paid, answer };
  }
  return null;
}
