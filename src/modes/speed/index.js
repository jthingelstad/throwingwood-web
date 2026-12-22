// Speed Kubb on the page (MODES.md "Speed Kubb"): the list in src/modes/index.js loads
// this file only when the mode is opened. Its first game is King Race: each player on a
// pitch of their own, endless batons, five baseline kubbs then the king, first king down
// wins. The race is the engine's (modes/speed/); this folder is the picture of it.
// Removing the mode is deleting the folder and its line there.
import art from "./art.svg";
import css from "./style.css";
import { makeHud } from "./hud.js";
import { makeMoments } from "./moments.js";
import { end, how } from "./pages.js";
import { Race } from "./race.js";
import { makeSpeedway } from "./speedway.js";
import { WORDS, finish, kubbsOf, progressOf } from "./words.js";

export const id = "speed";
export const name = WORDS.name;

// One match's place, HUD and moments share its race: the HUD takes each view, the
// Speedway draws the other lane from it. A place made with no HUD (a picture) is still.
let race = null;
const raceNow = () => (race ??= new Race());

export function place({ reduced = false } = {}) {
  race = new Race();
  return makeSpeedway({ reduced, race });
}

export function hud(ctx) {
  const r = raceNow();
  r.source = ctx.clock ?? null;
  const part = makeHud(ctx, r);
  return {
    update: part.update,
    destroy() {
      part.destroy();
      if (race === r) race = null;
    },
  };
}

export const moments = (ctx) => makeMoments(ctx, raceNow());

// A race in a few words for the list of games, from the player's own lane.
export function brief(view) {
  const me = view?.lanes?.[view?.lane ?? "A"];
  if (!me) return "";
  if (me.time != null) return `King down in ${finish(me.time)}`;
  if (me.out) return "Out";
  const kubbs = kubbsOf(view);
  return `${Math.min(kubbs, progressOf(me, kubbs))} of ${kubbs} down`;
}

export default {
  id,
  name,
  art,
  line: WORDS.line,
  about:
    "Race the other player down your own pitch: five kubbs, then the king.",
  home: { place: "Speedway", line: "King Race", go: "RACE" },
  brief,
  // the race is run at the Speedway, the engine's scene for it (modes/speed/)
  match: { scene: "speedway" },
  css,
  strip: false,
  turns: false, // a race: it is nobody's turn
  // a race: nothing stands between one baton and the next (game.js, when it has the seam)
  pace: "race",
  scenes: { speedway: place },
  hud,
  moments,
  end,
  how,
  fixtures: () => import("./fixtures.js"),
};
