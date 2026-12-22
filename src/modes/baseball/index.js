// Baseball Kubb (docs/MODES.md "The module"): nine innings on an ordinary pitch, in a
// ballpark of its own. The rules are the engine's (modes/baseball there); this folder is
// what they look like.
import art from "./art.svg";
import css from "./style.css";
import { makeBallpark } from "./ballpark.js";
import { end } from "./end.js";
import { how } from "./how.js";
import { hud } from "./hud.js";
import { moments } from "./moments.js";
import { brief } from "./words.js";

// The one park in play: the crowd hears the moments.
const park = { look: null, view: null };
const ballpark = (opts) => (park.look = makeBallpark(opts));

export default {
  id: "baseball",
  name: "Baseball Kubb",
  line: "Nine innings, runs win",
  about: "Nine innings. Every base kubb is a run.",
  home: {
    place: "Ballpark",
    line: "9 innings",
    go: "PLAY BALL",
    hello: "Play ball!",
  },
  brief,
  art,
  css,
  strip: false,
  scenes: { ballpark },
  // the lag: its winner chooses, so nobody "goes first" by it
  togo: {
    line: "One baton each. Closest to the king bats first or last, their choice.",
    again: "Throw again. Closest to the king bats first or last, their choice.",
    won: (name) => `${name} wins the lag`,
  },
  hud: (ctx) => hud(ctx, park),
  moments: (ctx) => moments(ctx, park),
  end,
  how,
  fixtures: () => import("./fixtures.js"),
};
