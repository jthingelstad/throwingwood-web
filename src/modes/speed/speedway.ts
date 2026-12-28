// The Speedway: Speed Kubb's own place, a scene maker in the manner of src/render/neon.ts,
// used only by this mode and in no list of scenes. A race hall, as in Home's picture of it
// (its walls: hall.ts), with a row of pitches side by side like lanes, yours in the middle
// and your rivals' beside it. Each has its colour down its sides and out to the far wall, a
// dark bay behind its far baseline that its wood stands clear against, and its timing board
// and three start lights before that wall.
//
// The rivals' pitches are drawn from the race (race.ts, rivals.ts). Room is kept for more
// lanes than two (LANES): a lane with nobody in it stands set up and still.
import type { Ctx, Edges, Ground, Scene } from "../../render/types.ts";
import type { Camera, Item } from "../../engine/answers.ts";
import { sentence } from "../../game/translate.ts";
import { projectPoly } from "../../render/camera.ts";
import {
  groundLines,
  groundRect,
  middleDepth,
  polyPath,
  skyGradient,
} from "../../render/scenery.ts";
import { drawNeighbours } from "../../render/tournament.ts";
import { DAYLIGHT, DAY_PAINT } from "../../render/world.ts";
import { setOf } from "../../render/palette.ts";
import { clock } from "./words.ts";
import { isIn, shortName } from "./many-view.ts";
import { makeField, woodOf } from "./field.ts";
import { HALL, chequerLine, drawWall, makeStill, setOut } from "./hall.ts";

export const PAINT = {
  ground: {
    pitch: "#78c25a", // the lanes' turf
    stripe: "#6db650", // and its mown stripes, as the lanes beside it have
    rough: HALL.floor, // the hall's floor, boards
    speck: "#a5733f",
    sky: HALL.wall,
    haze: HALL.wall,
    line: "#ffffff",
    noSpeck: true,
  },
  turf: "#78c25a",
  turfStripe: "#6db650",
  floorLine: "#ffffff",
  ceiling: { top: "#2f5a70", low: HALL.wall },
  board: "#192e40",
  digits: "#ffd23f",
  // a lane's colour, the order lanes are handed out: yours, theirs, then the rest
  lanes: ["#ffd23f", "#3b82f6", "#f25c54", "#2bb673", "#b07cf0"],
  bulb: { off: "#3a3631", red: "#ff5a4e", green: "#38d987" },
};

export const tune = {
  spacing: 6.2, // m between lane middles: a pitch is 5 m wide, a metre of floor between
  wallY: 13, // m, the far wall (the far baseline is at 8): near enough that a phone
  // held upright, whose camera sees only the wall's foot, sees the clock and lights
  backY: -9, // m, the wall behind the throwers
  sideX: 24, // m, the side walls
  wallH: 7.5,
  sideBay: 4.4, // m, an arch of the side walls: five to a wall
  lightsFor: 3000, // ms after GO the lights stay green
  runOut: { bay: 10.4, square: 0.25 }, // m, where the bay ends, and the line's squares
  // a lane's timing board (m): where it stands past the far baseline, its half width,
  // its foot and top, its lights' housing above it
  board: {
    y: 12.2,
    half: 1.15,
    foot: 0.3,
    top: 0.86,
    lights: 0.5,
    housing: 0.3,
    edge: 0.045,
  },
};

// The lanes in the hall, by where they stand: 0 is yours, 1 is the one to your right,
// -1 to your left. A race of two uses 0 and 1; the rest stand empty.
export const LANES = [-2, -1, 0, 1, 2];

// A lane's colour: yours, theirs, then the rest.
const laneColour = (n: number) =>
  PAINT.lanes[n === 0 ? 0 : n === 1 ? 1 : n === -1 ? 2 : n === 2 ? 3 : 4];

// The rival on the pitch `n` from yours, its lane's letter (n: -1 to your left, 1 to your
// right), or null: nobody's pitch, or a King Race of two, whose hall has its own colours.
const rivalAt = (race: Record<string, any>, n: number) =>
  race?.view?.many
    ? Math.abs(n) === 1
      ? (race.beside()[n === 1 ? 1 : 0] ?? null)
      : null
    : race?.crowd
      ? race.neighbour(n)
      : null;

// A pitch's colour: its rival's own where one plays on it, else the place's.
function pitchColour(race: Record<string, any>, n: number) {
  // (the lane a watcher sees has its own colour too)
  const L = n === 0 && race?.watch ? race.side : rivalAt(race, n);
  return L ? race.colour(L) : laneColour(n);
}

// A pitch set out: the pieces of one nobody plays on, or whose race gave none.
const STILL: any[] = [
  ...[-2, -1, 0, 1, 2].flatMap((x, i) => [
    { id: `b${i + 1}`, kind: "kubb", team: "B", x, y: 8, z: 0.075 },
    { id: `a${i + 1}`, kind: "kubb", team: "A", x, y: 0, z: 0.075 },
  ]),
  { id: "king", kind: "king", x: 0, y: 4, z: 0.15 },
];
// the same from the far end: the other side's five are the near ones
const STILL_FAR = STILL.map((q) =>
  q.team ? { ...q, team: q.team === "A" ? "B" : "A" } : q,
);
const STAKES = [0, 4, 8].flatMap((y) =>
  [-2.5, 2.5].map((x) => ({ id: `s${x}${y}`, kind: "stake", x, y, z: 0.075 })),
);

// A lane's ground: turf, its lines, and its colour across the near end.
function laneGround(colour: string) {
  return (
    ctx: Ctx,
    cam: Camera,
    kx: number,
    B: Edges,
    p: Record<string, any>,
  ) => {
    groundRect(ctx, cam, p.x - 2.5, p.y, p.x + 2.5, p.y + 8, PAINT.turf);
    for (let i = 0; i < 5; i += 2)
      groundRect(
        ctx,
        cam,
        p.x - 2.5 + i,
        p.y,
        p.x - 1.5 + i,
        p.y + 8,
        PAINT.turfStripe,
      );
    groundLines(
      ctx,
      cam,
      [
        [p.x - 2.5, p.y, p.x - 2.5, p.y + 8],
        [p.x + 2.5, p.y, p.x + 2.5, p.y + 8],
        [p.x - 2.5, p.y, p.x + 2.5, p.y],
        [p.x - 2.5, p.y + 8, p.x + 2.5, p.y + 8],
      ],
      PAINT.floorLine,
      1.2 / kx,
    );
    groundRect(ctx, cam, p.x - 2.5, p.y - 1.3, p.x + 2.5, p.y - 0.7, colour);
  };
}

// A wall: a vertical quad from (x0, y0) to (x1, y1), floor to `top`.
function wall(
  ctx: Ctx,
  cam: Camera,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  top: number,
  fill: string | CanvasGradient | CanvasPattern,
  z0 = 0,
) {
  const p = projectPoly(
    cam,
    [x0, x1, x1, x0],
    [y0, y1, y1, y0],
    [z0, z0, top, top],
    4,
  );
  if (p.length < 6) return null;
  ctx.fillStyle = fill;
  ctx.beginPath();
  polyPath(ctx, p);
  ctx.fill();
  return p;
}

// The box round a flat quad's points on the screen.
const boxOf = (p: any) => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]);
    x1 = Math.max(x1, p[i]);
    y0 = Math.min(y0, p[i + 1]);
    y1 = Math.max(y1, p[i + 1]);
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
};

let WALLS: any = null; // the walls set out, once

// The hall: its walls (hall.ts), the lane lines and each lane's run-out
// on the floor, and each lane's timing board.
function drawHall(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  B: Edges,
  race: Record<string, any>,
  turned: boolean,
  walls: (...args: any[]) => any,
) {
  const W = tune.wallY;
  const S = tune.sideX;
  const H = tune.wallH;
  const f = (y: number) => (turned ? 8 - y : y);
  const fx = (x: number) => (turned ? -x : x);
  // the walls that face the camera, the far one last (the boards stand before it)
  const { far, side } = (WALLS ??= {
    far: setOut(2 * S, tune.spacing, H),
    side: setOut(W - tune.backY, tune.sideBay, H),
  });
  walls(ctx, cam, (c: Ctx) => {
    for (const [x0, y0, x1, y1, layers] of [
      [fx(-S), f(tune.backY), fx(S), f(tune.backY), far],
      [fx(-S), f(tune.backY), fx(-S), f(W), side],
      [fx(S), f(tune.backY), fx(S), f(W), side],
      [fx(-S), f(W), fx(S), f(W), far],
    ])
      drawWall(c, cam, B, layers, x0, y0, x1, y1);
  });
  // lane lines down the floor between the pitches
  const segs: any[] = [];
  for (let i = -3; i <= 3; i++) {
    const x = fx((i + 0.5) * tune.spacing);
    segs.push([x, f(-6), x, f(W - 0.5)]);
  }
  groundLines(ctx, cam, segs, PAINT.floorLine, 2 / kx);
  // past its far baseline each lane has a dark bay, which its wood stands clear against, a
  // chequered line, and its colour out to the wall
  const G = tune.runOut;
  LANES.forEach((n) => {
    const x = fx(n * tune.spacing);
    const colour = pitchColour(race, n);
    const strip = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      fill: string,
    ) =>
      groundRect(
        ctx,
        cam,
        x + x0,
        Math.min(f(y0), f(y1)),
        x + x1,
        Math.max(f(y0), f(y1)),
        fill,
      );
    strip(-2.5, 8, 2.5, G.bay, HALL.bay);
    strip(-2.5, G.bay + 2 * G.square, 2.5, W, colour);
    chequerLine(
      ctx,
      cam,
      x - 2.5,
      x + 2.5,
      Math.min(f(G.bay), f(G.bay + 2 * G.square)),
      G.square,
    );
    // and its colour down both its sides
    for (const at of [-2.98, 2.76]) strip(at, -6, at + 0.22, W, colour);
  });

  // each lane's timing board, standing on the floor past its far baseline: that lane's
  // time in the middle, its three start lights on top, lit as the countdown goes and
  // green at GO. Low, so it stands below the race's words in every view.
  const t = race?.now?.() ?? null;
  const phase = race?.view?.phase;
  const C = race?.view?.countdown ?? 3000;
  // (dark again a few seconds after GO: lit through a race they would only distract)
  const lit =
    phase == null || phase === "ready" || t > tune.lightsFor
      ? 0
      : t >= 0
        ? 4
        : Math.min(3, Math.floor(((t + C) / C) * 3) + 1);
  const T = tune.board;
  const by = f(T.y);
  // on a phone the second game's own board goes once its lights have: the tiles over it say
  // who is in, and there is no room to say it twice
  const phone =
    Math.min(globalThis.innerWidth ?? 1e9, globalThis.innerHeight ?? 1e9) < 500;
  for (const n of LANES) {
    if (n === 0 && phone && race?.view?.many && t > tune.lightsFor) continue;
    const x = fx(n * tune.spacing);
    const lane = n === 0 ? race?.mine : n === 1 ? race?.theirs : null;
    // the board and the housing of its lights, in a pale frame
    const e = T.edge;
    wall(
      ctx,
      cam,
      x - T.half - e,
      by,
      x + T.half + e,
      by,
      T.top + e,
      HALL.cream,
      T.foot - e,
    );
    wall(
      ctx,
      cam,
      x - T.lights - e,
      by,
      x + T.lights + e,
      by,
      T.top + T.housing + e,
      HALL.cream,
      T.top,
    );
    const p = wall(
      ctx,
      cam,
      x - T.half,
      by,
      x + T.half,
      by,
      T.top,
      PAINT.board,
      T.foot,
    );
    wall(
      ctx,
      cam,
      x - T.lights,
      by,
      x + T.lights,
      by,
      T.top + T.housing,
      PAINT.board,
      T.top,
    );
    if (p) {
      const b = boxOf(p);
      const many = race?.view?.many;
      // the second game: your board says how many are still in (the HUD has the time), a
      // rival's who it is, and OUT once it is
      const L = n === 0 && race?.watch ? race.side : rivalAt(race, n);
      if (b.h * kx > 5 && L) {
        const them = race.view.lanes[L];
        // (a King Race's own finish is no way out: its board keeps the name)
        const inn = isIn(them) || !them.out;
        ctx.fillStyle = inn ? "#ffffff" : PAINT.bulb.red;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 ${b.h * 0.6}px "Londrina Solid", sans-serif`;
        ctx.fillText(
          inn ? shortName(them, L) : sentence`${shortName(them, L)} out`,
          b.x0 + b.w / 2,
          b.y0 + b.h * 0.55,
          b.w * 0.86,
        );
      } else if (b.h * kx > 5 && many && n === 0 && t != null) {
        const lanes = Object.values(race.view.lanes ?? {});
        const inn = lanes.filter((l) => !l.out).length;
        ctx.fillStyle = PAINT.digits;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 ${b.h * 0.6}px "Londrina Solid", sans-serif`;
        ctx.fillText(
          sentence`${inn} of ${lanes.length} in`,
          b.x0 + b.w / 2,
          b.y0 + b.h * 0.55,
          b.w * 0.86,
        );
      } else if (b.h * kx > 5 && lane && t != null && !many) {
        const ms = lane.time ?? Math.max(0, race.race());
        ctx.fillStyle =
          lane.time != null ? PAINT.lanes[n === 0 ? 0 : 1] : PAINT.digits;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 ${b.h * 0.72}px "Londrina Solid", sans-serif`;
        ctx.fillText(clock(ms), b.x0 + b.w / 2, b.y0 + b.h * 0.55, b.w * 0.86);
      }
      // the lane's colour along the board's foot
      wall(
        ctx,
        cam,
        x - T.half,
        by,
        x + T.half,
        by,
        T.foot + 0.06,
        pitchColour(race, n),
        T.foot,
      );
    }
    const zc = T.top + T.housing / 2;
    const r = T.housing * 0.36;
    // the second game's lights, dark once the start is past, count a rival's cracks
    const L = lit ? null : rivalAt(race, n);
    const cracks = L ? (race.view.lanes[L].cracks ?? 0) : 0;
    for (let i = 0; i < 3; i++) {
      const bx = x + (turned ? 1 : -1) * (i - 1) * T.housing * 0.95;
      const q = projectPoly(
        cam,
        [bx - r, bx + r, bx + r, bx - r],
        [by, by, by, by],
        [zc - r, zc - r, zc + r, zc + r],
        4,
      );
      if (q.length < 6) continue;
      const bb = boxOf(q);
      const rr = Math.min(bb.w, bb.h) / 2;
      if (rr * kx < 1) continue;
      const on = lit === 4 || i < lit || i < cracks;
      ctx.fillStyle = !on
        ? PAINT.bulb.off
        : lit === 4
          ? PAINT.bulb.green
          : PAINT.bulb.red;
      ctx.beginPath();
      ctx.arc(bb.x0 + bb.w / 2, bb.y0 + bb.h / 2, rr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCeiling(ctx: Ctx, cam: Camera, kx: number, B: Edges) {
  skyGradient(ctx, cam, B, PAINT.ceiling.top, PAINT.ceiling.low);
}

// race: this match's Race (race.ts), or null for a still picture.
export function makeSpeedway({
  reduced = false,
  race = null,
}: { reduced?: boolean; race?: any } = {}) {
  const field = race ? makeField(race, { reduced }) : null;
  const walls = makeStill();
  // a rival's sent kubbs in their senders' colours, as yours are
  const sentPaint = (pieces: any[]) =>
    pieces.map((q: Record<string, any>) =>
      q.owner ? { ...q, wood: woodOf(race.colour(q.owner)) } : q,
    );
  return {
    id: "speedway",
    skin: null,
    reduced,
    groundOf: () => PAINT.ground,
    setOf,
    light: DAYLIGHT,
    paint: DAY_PAINT,
    clearing: null,
    ownRough: true,
    throwEdge: true, // a light place: the throw's marks each on a dark edge (throw-hud.ts)
    sky: drawCeiling,
    beyond: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) => drawHall(ctx, cam, kx, B, race, scene?.pitchFrame === "B", walls),
    scenery: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) => {
      const turned = scene?.pitchFrame === "B";
      const set = setOf(scene?.set || "usa");
      const still = turned ? STILL_FAR : STILL;
      const pitches: any[] = [];
      const many = !!race?.view?.many;
      for (const n of LANES) {
        if (n === 0) continue;
        // the second game's two rivals beside yours; King Race's one, to your right
        // (of more than two, whoever stands there)
        const L = many ? rivalAt(race, n) : (race?.neighbour?.(n) ?? null);
        const beside = Math.abs(n) === 1;
        // (a pitch nobody plays on has none in the second game)
        let pieces = L
          ? sentPaint(race.piecesAt(L) ?? still)
          : many
            ? []
            : still;
        if (beside)
          pieces = pieces
            .filter((q: Record<string, any>) => q.kind !== "stake")
            .concat(STAKES);
        pitches.push({
          id: n,
          x: (turned ? -n : n) * tune.spacing,
          y: 0,
          pieces,
          colour: pitchColour(race, n),
          // the pitches beside yours stand close: their pieces are as solid as your own
          solid: beside && {
            set,
            paint: DAY_PAINT,
            lt: DAYLIGHT,
          },
        });
      }
      // each lane in its colour: drawNeighbours draws them farthest first
      for (const p of pitches)
        drawNeighbours(ctx, cam, kx, B, [p], set, turned, {
          ground: laneGround(p.colour),
        });
      // your own lane's colour, under your feet
      groundRect(
        ctx,
        cam,
        -2.5,
        turned ? 8.7 : -1.3,
        2.5,
        turned ? 9.3 : -0.7,
        pitchColour(race, 0),
      );
      field?.ground(ctx, cam, kx, B, turned);
    },
    pieces: field ? (items: Item[]) => field.pieces(items) : undefined,
    afterPieces: field
      ? (
          ctx: Ctx,
          cam: Camera,
          kx: number,
          B: Edges,
          scene: Scene,
          shown: any[],
        ) =>
          field.tags(
            ctx,
            cam,
            kx,
            shown.map((s: Record<string, any>) => s.item),
          )
      : undefined,
  };
}

// Whether the middle of the hall is ahead of the camera (tests).
export const ahead = (cam: Camera) => middleDepth(cam) > 0;
