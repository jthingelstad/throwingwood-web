// The line under the status pill when the member whose turn it is has gone
// (Pitch.awayLine in src/net/pitch.ts), in the words contract (contract/words.json).
import { phrase, sentence, wordTable } from "../game/translate.ts";
const ACTS = wordTable({ throw: "THROW", raise: "RAISE", punish: "PLACE" });
export const AWAY_WORDS = wordTable({
  away: (name: string) => sentence`${name} IS AWAY.`,
  waiting: "WAITING FOR THEM TO COME BACK.",
  you: (kind: string) =>
    sentence`YOU ${ACTS[kind] ?? phrase("PLAY")} FOR THEM.`,
  other: (name: string, kind: string) =>
    sentence`${name} ${ACTS[kind] ?? phrase("PLAY")}S FOR THEM.`,
});

// The same line once a side has resigned: the engine ends the match when that side's
// turn comes, so both sides are told meanwhile (Pitch.resignLine).
export const RESIGN_WORDS = wordTable({
  you: "YOU RESIGNED. THE GAME ENDS ON YOUR TURN.",
  other: (name: string) =>
    sentence`${name} RESIGNED. THE GAME ENDS ON THEIR TURN.`,
});
