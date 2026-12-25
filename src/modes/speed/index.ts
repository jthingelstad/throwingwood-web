// Speed Kubb on the page (MODES.md "Speed Kubb"): the list in src/modes/index.ts loads
// this file only when the mode is opened. Its first game is King Race: each player on a
// pitch of their own, endless batons, five baseline kubbs then the king, first king down
// wins. The race is the engine's (modes/speed/); this folder is the picture of it.
// Removing the mode is deleting the folder and its line there.
import type { ModeContext } from "../types.ts";
import { phrase, sentence, wordTable } from "../../game/translate.ts";
import art from "./art.svg";
import scenery from "./home-background.svg";
import css from "./style.css";
import { makeHud } from "./hud.ts";
import { makeManyHud } from "./many-hud.ts";
import { manyPlayers } from "./many-players.ts";
import { manyEnd } from "./many-end.ts";
import { makeMoments } from "./moments.ts";
import { end, how } from "./pages.ts";
import { Race } from "./race.ts";
import { makeSpeedway } from "./speedway.ts";
import { WORDS, finish, kubbsOf, progressOf } from "./words.ts";

export const id = "speed";
export const name = WORDS.name;

// One match's place, HUD and moments share its race: the HUD takes each view, the
// Speedway draws the other lane from it. A place made with no HUD (a picture) is still.
let race: any = null;
const raceNow = () => (race ??= new Race());

export function place({ reduced = false }: { reduced?: boolean } = {}) {
  race = new Race();
  race.rivals.reduced = reduced;
  return makeSpeedway({ reduced, race });
}

export function hud(ctx: ModeContext) {
  const r = raceNow();
  r.source = ctx.clock ?? null;
  r.rivals.ask = ctx.laneAt ?? null;
  // King Race's HUD, or the second game's: the first view says which (its `many`)
  let part: any = null;
  return {
    update(view: Record<string, any>) {
      part ??= view?.many ? makeManyHud(ctx, r) : makeHud(ctx, r);
      part.update(view);
    },
    // one frame of it now (it runs its own)
    tick: () => part?.tick?.(),
    destroy() {
      part?.destroy();
      if (race === r) race = null;
    },
  };
}

export const moments = (ctx: any) => makeMoments(ctx, raceNow());

// A race in a few words for the list of games, from the player's own lane.
export function brief(view: Record<string, any>) {
  const me = view?.lanes?.[view?.lane ?? "A"];
  if (!me) return "";
  // the second game: cracks, and how many are in
  if (view.many) {
    const all = Object.values(view.lanes);
    const inn = all.filter((l) => !l.out).length;
    if (me.out) return sentence`Out, ${inn} of ${all.length} in`;
    return sentence`${me.cracks ?? 0} of ${view.many.cracksOut ?? 3} cracks, ${inn} of ${all.length} in`;
  }
  if (me.time != null) return sentence`King down in ${finish(me.time)}`;
  if (me.out) return phrase("Out");
  const kubbs = kubbsOf(view);
  return sentence`${Math.min(kubbs, progressOf(me, kubbs))} of ${kubbs} down`;
}

export default wordTable(
  {
    id,
    name,
    art,
    line: WORDS.line,
    about:
      "Race the other player down your own pitch: five kubbs, then the king.",
    home: wordTable(
      {
        scenery: { src: scenery, base: "#f1c785" },
        place: "Speedway",
        // (PLAY asks which)
        line: "King Race or Kubb 99",
      },
      ["place", "line"],
    ),
    brief,
    // the second game has a hall of computers, not one
    rivals: (view: Record<string, any>) =>
      view?.many ? Object.keys(view.lanes).length - 1 : null,
    gameOptions: (
      game: string,
      { engine, name, level }: { engine?: any; name?: any; level?: any },
    ) =>
      game === "many" ? { players: manyPlayers(engine, { name, level }) } : {},
    // the race is run at the Speedway, the engine's scene for it (modes/speed/)
    match: { scene: "speedway" },
    css,
    strip: false,
    turns: false, // a race: it is nobody's turn
    // a race: nothing stands between one baton and the next (game.ts, when it has the seam)
    pace: "race",
    scenes: { speedway: place },
    hud,
    moments,
    end: (ctx: any) => {
      // King Race's end page, or the second game's
      let part: any = null;
      return {
        show(need: any, view: Record<string, any>) {
          part ??= view?.many ? manyEnd(ctx) : end(ctx);
          part.show(need, view);
        },
        destroy(why: any) {
          part?.destroy(why);
        },
      };
    },
    how,
    // the second game at Home: out is done, and the end shows at once with the place, which
    // is final; the computers' lanes run to the end behind it (mode-host.ts doneEarly).
    // The second game only: King Race's photo finish says computersOnly too, and its end
    // waits for the result.
    doneEarly: (view: Record<string, any>) =>
      !!view?.many &&
      (view.computersOnly === true || !!view.lanes?.[view.lane]?.out),
    // the games a Home start offers, King Race first (solo.ts); their names are the engine's
    games: ["kingrace", "many"],
    // and those a shared pitch plays (src/modes/pitch.ts, other.ts), its first the default
    pitchGames: [
      { id: "kingrace", name: WORDS.game },
      { id: "many", name: "Kubb 99" },
    ],
    // each game in a line, under its name on that card
    gameLines: wordTable({
      kingrace: "First to clear five and the king",
      many: WORDS.manyLine,
    }),
    fixtures: () => import("./fixtures.ts"),
  },
  ["line", "about"],
);
