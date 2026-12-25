// What a pitch says when a player there has an older Throwing Wood than the rest, so the
// players share no version of the game (docs/VERSIONS.md "What a pitch says"). Kind and
// plain: nobody is at fault for an app they have not updated yet, so everyone hears that
// a player needs to update, and only the host, who can wait or start without them, hears
// who. No version numbers. The iPhone app says the same (its VersionWords.swift).
// While the iPhone version that plays online with the web is in TestFlight and not yet
// on the App Store, both lines add one sentence saying so (ONLINE_NOTE,
// src/site/versions.ts), so nobody is sent to a store that cannot help yet.
import { phrase, sentence, wordTable } from "../game/translate.ts";
import { ONLINE_NOTE } from "../site/versions.ts";

// "Hanna", "Hanna and Ola", "Hanna, Ola and Per" (as src/net/pitch.ts says names).
const namesLine = (names: any) =>
  names.length < 2
    ? (names[0] ?? "")
    : sentence`${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

function olderMatchOn(where: string, watch = true) {
  return sentence`This match is on an older version of Throwing Wood, which this ${where} no longer plays. ${
    watch ? phrase("You can watch it, and play") : phrase("You can play")
  } the next one once everyone has updated.`;
}

const withNote = (line: any, note: any) => (note ? `${line} ${note}` : line);

export const UPDATE_WORDS = Object.freeze(
  wordTable({
    // what everyone but the host reads in the lobby
    someone: (n: any, note = ONLINE_NOTE) =>
      withNote(
        n > 1
          ? phrase(
              "Some players here need to update Throwing Wood before this pitch can start.",
            )
          : phrase(
              "A player here needs to update Throwing Wood before this pitch can start.",
            ),
        note,
      ),
    // what the host reads: who, by the names the lobby shows
    host: (names: any, note = ONLINE_NOTE) =>
      withNote(
        sentence`${namesLine(names)} ${names.length > 1 ? "need" : "needs"} to update Throwing Wood before this pitch can start.`,
        note,
      ),
    // the card over a match on a version this page no longer plays
    olderMatch: olderMatchOn("page"),
    // the same card in every client's words (contract/words.json "update.olderMatch"):
    // `where` is "page" or "app"; `watch` is false where the client cannot show the match
    // (the Android and desktop app, which shows nothing of a match on an engine it lacks)
    olderMatchOn,
    // a tab left open across a deploy that changed the versions it plays
    // (src/ui/update.ts): this page is the one behind
    reload: "A new version is out: reload to keep playing with friends",
  }),
);
