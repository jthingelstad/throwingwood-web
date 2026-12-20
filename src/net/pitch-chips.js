// What a match on a shared pitch paid, for its end card's chips row (backend/api/API.md
// "Chips"; playtest 2026-12-19: "After a multiplayer game on an online pitch the game
// doesn't display the chips and badges earned"). A device match's payment comes back
// with the call that sends it (`POST game`'s `reward`); a pitch's match is paid by the
// api when it verifies the result the pitch server pushed ("Verified results"), seconds
// to half a minute after the end, and nothing tells the page. So the page asks
// `GET account/chips` a few times after the end, and the newest match payment made
// since this match began, won or lost as it was, is this match's.
//
//   const paid = await pitchPayment({ mine, since, won })
//     mine   () -> account/chips's answer (chipsApi(...).mine), null signed out
//     since  ms: when this page saw the match begin; a payment before it is another's
//     won    true, false or null (no winner): a payment that says otherwise is another's
//     still  () -> bool: whether the end card is still this match's (asked between tries)
//   -> { amount, balance, answer } or null (signed out, nothing paid, the sixth match of
//      the day, a refused call, or not paid within the tries)
//
// The waits between asks are `pitchChipsTune.waits`: long enough for a long match's
// verification (the reel function plays the whole match again: 32 s for a 229-action
// match on 2026-12-19), few enough to stay far inside the api's day caps.
export const pitchChipsTune = {
  waits: [2000, 3000, 5000, 8000, 10000, 12000, 15000, 20000],
};

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

// The match payment in `answer` (account/chips) made at or after `since`, won as `won`;
// null when there is none.
export function paymentSince(answer, since, won = null) {
  const recent = Array.isArray(answer?.recent) ? answer.recent : [];
  const hit = recent.find(
    (p) =>
      p?.kind === "match" &&
      Number.isFinite(p.at) &&
      p.at >= since &&
      Number.isSafeInteger(p.amount) &&
      p.amount > 0 &&
      (won === null || !!p.won === won),
  );
  if (!hit || !Number.isSafeInteger(answer.balance) || answer.balance < 0)
    return null;
  return { amount: hit.amount, balance: answer.balance };
}

export async function pitchPayment({
  mine,
  since,
  won = null,
  still = () => true,
  waits = pitchChipsTune.waits,
  sleep = sleepMs,
}) {
  for (const wait of waits) {
    await sleep(wait);
    if (!still()) return null;
    let answer;
    try {
      answer = await mine();
    } catch {
      continue;
    }
    // signed out: nothing is paid
    if (!answer) return null;
    const paid = paymentSince(answer, since, won);
    if (paid) return { ...paid, answer };
  }
  return null;
}
