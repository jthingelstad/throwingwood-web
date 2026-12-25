// What more than one of the pitch's parts uses: the teams of a match ("A, B  v  C"), a
// list of names, a pitch error in plain words, whether pitch names are on, and the
// options a background practice can show, and the seat of one who may not play.
import type { Options } from "./types.ts";
import { phrase, sentence, wordTable } from "../game/translate.ts";
import { bot } from "../ui/bot-words.ts";
import { socialOn } from "./social.ts";
import { sceneId } from "../render/scenes.ts";
import { engineConstants } from "./lobby.ts";

// "Mighty Maple, Lucky Larch  v  Brave Birch" for the winner card of a match this
// browser arrived at after its end, each name as `shown(side, k, name)` gives it: the
// engine's verdict on the document's header (Pitch.headerName), or a kept replay's
// names, which replayProblem's names.check has passed whole.
export function teamsLine(players: any, shown: any) {
  if (!players) return null;
  const side = (s: string) =>
    (players[s] || [])
      .map((p: Record<string, any>, k: number) => shown(s, k, p?.name))
      .join(", ");
  const a = side("A") || bot("The computer");
  const b = side("B") || bot("The computer");
  return sentence`${a}  v  ${b}`;
}

// "Hanna", "Hanna and Ola", "Hanna, Ola and Per".
export function namesLine(names: any) {
  if (names.length < 2) return names[0] ?? "";
  return sentence`${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

// The pitch server's English for a start or a join it refuses (PROTOCOL.md section 4e), in
// this page's language, by the refusal's code. A code this page has no words for keeps the
// server's.
const START_REFUSED = wordTable({
  options:
    "Reload to get the newest version, then start: this game has an option yours does not know.",
  // a mode paused while its pitch waits
  variant: "This mode is currently unavailable.",
});
export const startRefused = (err: { code: string; message: string }) =>
  START_REFUSED[err?.code] ?? err?.message;

export function plainError(err: any) {
  const c = err?.code;
  if (c === "rate") return phrase("Give the pitch a moment, then try again.");
  if (c === "too-big") return phrase("That was too big for the pitch.");
  if (c === "closed") return phrase("The connection to the pitch is closed.");
  // a lobby write while a match is played is the host's alone (PROTOCOL.md `set`)
  // the game's options are the host's on every pitch (3.0, PROTOCOL.md 4d)
  if (c === "not-host") return phrase("Only the host can change that.");
  // a 3.0 pitch keeps the scene and name it was made with (PROTOCOL.md 4d)
  if (c === "fixed")
    return phrase("This pitch keeps the name and scene it was made with.");
  return phrase("The pitch did not take that. Try again.");
}

// A pitch's own name (2.1): with accounts and the `names` switch both on, since the pitch
// server checks names with the words it was deployed with (docs/VERSIONS.md "social").
export const namesOn = () => socialOn("accounts") && socialOn("names");

// A fresh background practice can use only a scene its engine offers. A
// previously stored preference is separate from the shared lobby document:
// preserve that document so the host can see and replace a retired choice.
export function previewOptions(options: Options, mm?: string) {
  const id = sceneId(options.scene);
  const choices = engineConstants(mm).MATCH_OPTIONS.find(
    ([key]: any[]) => key === "scene",
  )?.[2];
  return {
    surface: options.surface,
    scene: choices?.some(([value]: any[]) => value === id) ? id : "day",
  };
}

// The seat of a browser that may not play (watching, or an engine the match's is not).
export const NO_CONTROL = Object.freeze({ sides: [], cpu: false });
export const NO_PLAYERS = Object.freeze({ A: [], B: [] });
