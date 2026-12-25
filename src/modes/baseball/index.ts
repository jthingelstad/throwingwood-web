// Baseball Kubb (docs/MODES.md "The module"): six to nine innings on an ordinary pitch, in a
// ballpark of its own, by Andy Terveer's rules. The rules are the engine's (modes/baseball there); this folder is
// what they look like.
import { sentence, wordTable } from "../../game/translate.ts";
import art from "./art.svg";
import scenery from "./home-background.svg";
import css from "./style.css";
import { makeBallpark } from "./ballpark.ts";
import { end } from "./end.ts";
import { how } from "./how.ts";
import { hud } from "./hud.ts";
import { moments } from "./moments.ts";
import { brief } from "./words.ts";

// The one park in play: the crowd hears the moments.
const park: Record<string, any> = { look: null, view: null };
const ballpark = (opts: Record<string, any> | undefined) =>
  (park.look = makeBallpark({ ...opts, first: () => park.view?.first }));

export default wordTable(
  {
    id: "baseball",
    name: "Baseball Kubb",
    line: "Innings and runs",
    about: "Six to nine innings. Every base kubb is a run.",
    home: wordTable(
      {
        scenery: { src: scenery, base: "#d8753e" },
        place: "Ballpark",
        go: "PLAY BALL",
        hello: "Play ball!",
      },
      ["place", "go", "hello"],
    ),
    brief,
    art,
    css,
    strip: false,
    scenes: { ballpark },
    // the lag: its winner chooses, so nobody "goes first" by it
    togo: wordTable(
      {
        line: "One baton each. Closest to the king bats first or last, their choice.",
        again:
          "Throw again. Closest to the king bats first or last, their choice.",
        won: (name: any) => sentence`${name} wins the lag`,
      },
      ["line", "again"],
    ),
    // a game kept from before a kubb left standing was placed by hand cannot go on
    // (src/modes/solo.ts)
    changed: wordTable(
      {
        rev: 4,
        title: "New rules, new game",
        text: "A field kubb left standing is now placed on the baseline by hand, by the side that defended. The game you had going began under the old rules, so it cannot go on. A new one is a tap away.",
      },
      ["title", "text"],
    ),
    hud: (ctx: any) => hud(ctx, park),
    moments: (ctx: any) => moments(ctx, park),
    end,
    how,
    fixtures: () => import("./fixtures.ts"),
  },
  ["line", "about"],
);
