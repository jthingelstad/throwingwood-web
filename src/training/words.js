// What a finished drill says, from the engine's need().training. The engine marks and
// gives the reason; nothing is graded here. Pure, for tests.
//
// English only: nothing links to training yet. Its words go through phrase() and
// sentence() with the other three languages when it opens to players (docs/TRAINING.md).

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function title(t) {
  if (t.king) return "The king fell";
  if (t.call) return t.call.right ? "Good call" : "Not that spot";
  return `${t.score} of ${t.of}`;
}

// The call and the throw, each marked by itself.
export function lines(t) {
  const down = `${plural(t.score, "kubb")} of ${t.of} down`;
  if (!t.call) {
    if (t.king) return ["That ends the drill, as it ends a game."];
    return [t.met ? "You made the goal." : `The goal is ${t.goal}.`];
  }
  const name = (id) => t.choices.find((c) => c.id === id).name;
  return [
    t.call.right
      ? `Your call: ${name(t.call.choice)}. Right.`
      : `Your call: ${name(t.call.choice)}. ${name(t.call.best)} is better.`,
    `Your throw: ${t.king ? "the king fell, so it counts for nothing" : down}.`,
  ];
}

export function markLine(m, t) {
  const unit = m.unit === "batons" ? "baton" : "kubb";
  if (m.kind === "par")
    return m.unit === "batons"
      ? `Par is ${plural(m.value, unit)} to clear ${t.of}. Scored games average ${m.measured}.`
      : `Par is ${m.value}. Scored games average ${m.measured} in six batons.`;
  if (m.kind === "posted") return `${m.who} posted ${m.measured} in six.`;
  return `${m.who} goes for all ${m.value}.`;
}

// WATCH BOTH: the best answer, then the player's own; after a best call, the answer
// that costs most, so there are always two to compare.
export function bothOf(t) {
  if (!t.call) return [];
  const { choice, best } = t.call;
  if (choice !== best) return [best, choice];
  const worst = t.choices.reduce((a, b) => (b.batons > a.batons ? b : a));
  return [best, worst.id];
}

export const STEP_LINE = {
  closer: "The set-up comes nearer",
  real: "As in a game",
  tighter: "The set-up asks more",
};
