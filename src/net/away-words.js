// The line under the status pill when the member whose turn it is has gone
// (Pitch.awayLine in src/net/pitch.js), in the words contract (contract/words.json).
import { phrase, sentence, wordTable } from "../game/translate.js";
const ACTS = wordTable({ throw: "THROW", raise: "RAISE", punish: "PLACE" });
export const AWAY_WORDS = wordTable({
  away: (name) => sentence`${name} IS AWAY.`,
  waiting: "WAITING FOR THEM TO COME BACK.",
  you: (kind) => sentence`YOU ${ACTS[kind] ?? phrase("PLAY")} FOR THEM.`,
  other: (name, kind) =>
    sentence`${name} ${ACTS[kind] ?? phrase("PLAY")}S FOR THEM.`,
});
