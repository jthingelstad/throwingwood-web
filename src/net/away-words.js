// The line under the status pill when the member whose turn it is has gone
// (Pitch.awayLine in src/net/pitch.js), in the words contract (contract/words.json).
const ACTS = { throw: "THROW", raise: "RAISE", punish: "PLACE" };
export const AWAY_WORDS = {
  away: (name) => `${name} IS AWAY.`,
  waiting: "WAITING FOR THEM TO COME BACK.",
  you: (kind) => `YOU ${ACTS[kind] ?? "PLAY"} FOR THEM.`,
  other: (name, kind) => `${name} ${ACTS[kind] ?? "PLAY"}S FOR THEM.`,
};
