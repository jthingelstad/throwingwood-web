// Baseball Kubb (docs/MODES.md "The module"): six to nine innings on an ordinary pitch, in a
// ballpark of its own, by Andy Terveer's rules. The rules are the engine's (modes/baseball there); this folder is
// what they look like.
import art from "./art.svg";
import scenery from "./home-background.svg";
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
  line: "Innings and runs",
  about: "Six to nine innings. Every base kubb is a run.",
  home: {
    scenery: { src: scenery, base: "#d8753e" },
    place: "Ballpark",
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
  // a game kept from before Andy Terveer's rules came in cannot go on (src/modes/solo.js)
  changed: {
    rev: 2,
    title: "New rules, new game",
    text: "Baseball Kubb now plays six innings or more, and an early king gives the other side a run. The game you had going began under the old rules, so it cannot go on. A new one is a tap away.",
  },
  hud: (ctx) => hud(ctx, park),
  moments: (ctx) => moments(ctx, park),
  end,
  how,
  fixtures: () => import("./fixtures.js"),
};
