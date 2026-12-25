// Baseball Kubb's own colours: the ballpark's and the scoreboard's. The wood, the ink
// and the paper are the game's (src/render/palette.js).
import { INK, PAPER } from "../../render/palette.js";

export { INK, PAPER };
export const MARIGOLD = "#f2b705";
export const VIOLET = "#8e44ad";
export const RED = "#e2483d";

// a field kubb on the baseline, which must fall first (ballpark.js markFirst)
export const FIRST_WOOD = {
  top: "#ff8a78",
  light: RED,
  shade: "#a92d26",
  end: "#ff8a78",
  endShade: "#c93a30",
  grain: "#c93a30",
  grainShade: "#8c241e",
  ring: "#c93a30",
  bevel: "#ffb3a6",
};

export const PARK = {
  sky: { top: "#86c3e6", low: "#d8eef6" },
  cloud: { face: "#ffffff", shade: "#dcebf1" },
  // the outfield's grass, its mown stripe, and the pitch's own (the ordinary pitch,
  // a shade lighter so it stands out on the infield)
  ground: {
    haze: "#6fae52",
    line: "#ffffff",
    pitch: "#66ad45",
    stripe: "#70b84e",
    rough: "#5a9d3a",
    sky: "#d8eef6",
    speck: "#3c7a28",
    noSpeck: true,
  },
  mown: "#529434",
  dirt: "#c79a58",
  dirtEdge: "#8d6535",
  track: "#bd8d4b",
  chalk: "#fbf6ea",
  bag: "#fbf6ea",
  bagSide: "#cfc6b0",
  wall: "#2f6b2a",
  wallShade: "#275a23",
  dugout: "#1d2b1a",
  cap: MARIGOLD,
  bench: "#c79a58",
  benchLine: "#8d6535",
  back: "#7a5530",
  roof: "#8f2f28",
  roofShade: "#6f231e",
  post: "#4c4438",
  board: "#17351a",
  oak: { ink: INK, leaf: "#4a8642", lit: "#5c9a52", trunk: "#6b4a33" },
  shirts: [
    PAPER,
    PAPER,
    MARIGOLD,
    RED,
    VIOLET,
    "#ecd09a",
    "#2f6fb0",
    "#fbf6ea",
  ],
  skin: ["#f0c9a0", "#d9a273", "#a9713f", "#6f4526"],
};
