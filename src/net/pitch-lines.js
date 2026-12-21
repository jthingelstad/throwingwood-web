// The pitch's short lines that more than one of its parts writes: the teams of a match
// ("A, B  v  C"), a list of names, and a pitch error in plain words.
import { bot } from "../ui/bot-words.js";

// "Mighty Maple, Lucky Larch  v  Brave Birch" for the winner card of a match this
// browser arrived at after its end, each name as `shown(side, k, name)` gives it: the
// engine's verdict on the document's header (Pitch.headerName), or a kept replay's
// names, which replayProblem's names.check has passed whole.
export function teamsLine(players, shown) {
  if (!players) return null;
  const side = (s) =>
    (players[s] || []).map((p, k) => shown(s, k, p?.name)).join(", ");
  const a = side("A") || bot("The computer");
  const b = side("B") || bot("The computer");
  return `${a}  v  ${b}`;
}

// "Hanna", "Hanna and Ola", "Hanna, Ola and Per".
export function namesLine(names) {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function plainError(err) {
  const c = err?.code;
  if (c === "rate") return "Give the pitch a moment, then try again.";
  if (c === "too-big") return "That was too big for the pitch.";
  if (c === "closed") return "The connection to the pitch is closed.";
  // a lobby write while a match is played is the host's alone (PROTOCOL.md `set`)
  // the game's options are the host's on every pitch (3.0, PROTOCOL.md 4d)
  if (c === "not-host") return "Only the host can change that.";
  // a 3.0 pitch keeps the scene and name it was made with (PROTOCOL.md 4d)
  if (c === "fixed")
    return "This pitch keeps the name and scene it was made with.";
  return "The pitch did not take that. Try again.";
}
