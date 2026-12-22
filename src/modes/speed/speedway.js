// The Speedway: Speed Kubb's own place, a scene maker in the manner of src/render/neon.js,
// used only by this mode and in no list of scenes. A bright hall with a row of pitches
// side by side like lanes, yours in the middle and your opponent's beside it, each with
// its lane colour across its near end and its three start lights on the far wall, and
// the race clock high on that wall over your pitch. Clean and light, so the eye goes to
// the wood.
//
// The opponent's pitch is drawn from the race (race.js): its five kubbs and king stand
// until their real throws knock them down, then fall where you can see them from your
// own baseline. Room is kept for more lanes than two (LANES): a lane with nobody in it
// stands set up and still.
import { projectPoly } from "../../render/camera.js";
import {
  groundLines,
  groundRect,
  middleDepth,
  polyPath,
  skyGradient,
} from "../../render/scenery.js";
import { drawNeighbours } from "../../render/tournament.js";
import { DAYLIGHT, DAY_PAINT } from "../../render/world.js";
import { INK, setOf } from "../../render/palette.js";
import { clock } from "./words.js";
import { colourOf, isIn, shortName } from "./many-view.js";
import { makeField } from "./field.js";

export const PAINT = {
  ground: {
    pitch: "#78c25a", // the lanes' turf
    rough: "#dde3e8", // the hall's floor, pale resin
    speck: "#c9d1d8",
    sky: "#f4f6f8",
    haze: "#eef1f4",
    line: "#ffffff",
    noSpeck: true,
  },
  turf: "#78c25a",
  turfStripe: "#6db650",
  floorLine: "#ffffff",
  wall: "#ffffff",
  wallBand: "#c9d4de",
  ceiling: { top: "#cfd8e0", low: "#f4f6f8" },
  board: "#232a35", // a slate, not black: the hall stays light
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
  lightsFor: 3000, // ms after GO the lights stay green
  // a lane's timing board (m): where it stands past the far baseline, its half width,
  // its foot and top, its lights' housing above it
  board: {
    y: 12.2,
    half: 1.15,
    foot: 0.3,
    top: 0.86,
    lights: 0.5,
    housing: 0.3,
  },
  fall: 0.35, // s a kubb takes to fall on a neighbour's pitch
  kubb: { len: 0.15, wide: 0.07 }, // tournament.js SIZES, as drawNeighbours draws them
  king: { len: 0.3, wide: 0.09 },
};

// The lanes in the hall, by where they stand: 0 is yours, 1 is the one to your right,
// -1 to your left. A race of two uses 0 and 1; the rest stand empty.
export const LANES = [-2, -1, 0, 1, 2];

const SLOTS = [-2, -1, 0, 1, 2];

// A lane's colour: yours, theirs, then the rest.
const laneColour = (n) =>
  PAINT.lanes[n === 0 ? 0 : n === 1 ? 1 : n === -1 ? 2 : n === 2 ? 3 : 4]; // the five baseline kubbs, x on the far baseline

// A neighbouring lane's pieces as they stand now: its kubbs on the far baseline, its
// king in the middle, each falling (posed, falling away from the thrower) from when the
// race says it went down.
function lanePieces(race, X, now) {
  const lane = race?.view?.lanes?.[X];
  const pieces = [];
  const ids = lane?.down ?? [];
  const n = Math.max(ids.length, 5 - (lane?.left ?? 5));
  const posed = (kind, x, y, at) => {
    const S = tune[kind];
    const k =
      at == null ? 0 : Math.min(1, Math.max(0, (now - at) / 1000 / tune.fall));
    const th = (Math.PI / 2) * k * k; // falls faster as it goes
    const s = Math.sin(th);
    const c = Math.cos(th);
    return {
      kind,
      x,
      y: y + (S.len / 2) * s,
      z: (S.len / 2) * c + (S.wide / 2) * s,
      axis: [0, s, c],
      team: "B",
    };
  };
  // which slot a kubb stood in is the engine's; the page only knows how many are down,
  // so they fall from the middle out, where the eye looks first
  const order = [2, 1, 3, 0, 4];
  for (let i = 0; i < 5; i++) {
    const slot = order.indexOf(i);
    const id = slot < n ? ids[slot] : null;
    const at = slot < n ? (id != null ? race.fellAt(X, id) : -1e9) : null;
    pieces.push(posed("kubb", SLOTS[i], 8, at));
  }
  const kingAt =
    lane?.time != null || lane?.out
      ? (race.fellAt(X, "king") ?? markKing(race, X, now))
      : null;
  pieces.push(posed("king", 0, 4, kingAt));
  return pieces;
}

// The second game: the rival on the pitch beside yours, its lane's letter (n: -1 to your
// left, 1 to your right), or null: nobody's pitch, or another game.
const rivalAt = (race, n) =>
  race?.view?.many && Math.abs(n) === 1
    ? (race.beside()[n === 1 ? 1 : 0] ?? null)
    : null;

// A pitch's colour: its rival's own where one plays on it, else the place's.
function pitchColour(race, n) {
  const L = rivalAt(race, n);
  return L ? colourOf(race.view, L, race.side) : laneColour(n);
}

// The last batons a rival's pitch keeps on the screen: a lane throws without end, and every
// one it threw still lies there.
const BATONS = 4;
function lastBatons(pieces) {
  let extra = 0;
  for (const q of pieces) if (q.kind === "baton") extra++;
  extra -= BATONS;
  return pieces.filter(
    (q) => q.kind !== "stake" && !(q.kind === "baton" && extra-- > 0),
  );
}

function markKing(race, X, now) {
  race.fell.set(`${X}:king`, now);
  return now;
}

const STILL = [
  ...SLOTS.map((x) => ({ kind: "kubb", x, y: 8, team: "B" })),
  { kind: "king", x: 0, y: 4 },
];

// A lane's ground: turf, its lines, and its colour across the near end.
function laneGround(colour) {
  return (ctx, cam, kx, B, p) => {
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
function wall(ctx, cam, x0, y0, x1, y1, top, fill, z0 = 0) {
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
const boxOf = (p) => {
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

// The hall: its walls with a band at eye height, the lane lines and each lane's run-out
// on the floor, and each lane's timing board.
function drawHall(ctx, cam, kx, B, race, turned) {
  const W = tune.wallY;
  const S = tune.sideX;
  const H = tune.wallH;
  const f = (y) => (turned ? 8 - y : y);
  const fx = (x) => (turned ? -x : x);
  const facing = (nx, ny, x, y) => (cam.px - x) * nx + (cam.py - y) * ny > 0;
  // the walls that face the camera, the far one last (it carries the clock)
  const walls = [
    [fx(-S), f(tune.backY), fx(S), f(tune.backY)],
    [fx(-S), f(tune.backY), fx(-S), f(W)],
    [fx(S), f(tune.backY), fx(S), f(W)],
  ];
  for (const [x0, y0, x1, y1] of walls) {
    const nx = y1 - y0,
      ny = x0 - x1;
    const mx = (x0 + x1) / 2,
      my = (y0 + y1) / 2;
    if (!facing(nx, ny, mx, my) && !facing(-nx, -ny, mx, my)) continue;
    wall(ctx, cam, x0, y0, x1, y1, H, PAINT.wall);
    wall(ctx, cam, x0, y0, x1, y1, 1.1, PAINT.wallBand);
  }
  wall(ctx, cam, fx(-S), f(W), fx(S), f(W), H, PAINT.wall);
  wall(ctx, cam, fx(-S), f(W), fx(S), f(W), 1.1, PAINT.wallBand);
  // lane lines down the floor between the pitches
  const segs = [];
  for (let i = -3; i <= 3; i++) {
    const x = fx((i + 0.5) * tune.spacing);
    segs.push([x, f(-6), x, f(W - 0.5)]);
  }
  groundLines(ctx, cam, segs, PAINT.floorLine, 2 / kx);
  // each lane runs out to the wall in its colour, pale
  LANES.forEach((n) => {
    const x = fx(n * tune.spacing);
    const y0 = f(8.9),
      y1 = f(W - 0.2);
    ctx.globalAlpha = n === 0 ? 0.5 : 0.32;
    groundRect(
      ctx,
      cam,
      x - 2.2,
      Math.min(y0, y1),
      x + 2.2,
      Math.max(y0, y1),
      pitchColour(race, n),
    );
    ctx.globalAlpha = 1;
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
  const G = tune.board;
  const by = f(G.y);
  // on a phone the second game's own board goes once its lights have: the tiles over it say
  // who is in, and there is no room to say it twice
  const phone =
    Math.min(globalThis.innerWidth ?? 1e9, globalThis.innerHeight ?? 1e9) < 500;
  for (const n of LANES) {
    if (n === 0 && phone && race?.view?.many && t > tune.lightsFor) continue;
    const x = fx(n * tune.spacing);
    const lane = n === 0 ? race?.mine : n === 1 ? race?.theirs : null;
    // the board and the housing of its lights
    const p = wall(
      ctx,
      cam,
      x - G.half,
      by,
      x + G.half,
      by,
      G.top,
      PAINT.board,
      G.foot,
    );
    wall(
      ctx,
      cam,
      x - G.lights,
      by,
      x + G.lights,
      by,
      G.top + G.housing,
      PAINT.board,
      G.top,
    );
    if (p) {
      const b = boxOf(p);
      const many = race?.view?.many;
      // the second game: your board says how many are still in (the HUD has the time), a
      // rival's who it is, and OUT once it is
      const L = rivalAt(race, n);
      if (b.h * kx > 5 && L) {
        const them = race.view.lanes[L];
        const inn = isIn(them);
        ctx.fillStyle = inn ? "#ffffff" : PAINT.bulb.red;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 ${b.h * 0.6}px "Londrina Solid", sans-serif`;
        ctx.fillText(
          `${shortName(them, L)}${inn ? "" : " out"}`,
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
          `${inn} of ${lanes.length} in`,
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
        x - G.half,
        by,
        x + G.half,
        by,
        G.foot + 0.06,
        pitchColour(race, n),
        G.foot,
      );
    }
    const zc = G.top + G.housing / 2;
    const r = G.housing * 0.36;
    // the second game's lights, dark once the start is past, count a rival's cracks
    const L = lit ? null : rivalAt(race, n);
    const cracks = L ? (race.view.lanes[L].cracks ?? 0) : 0;
    for (let i = 0; i < 3; i++) {
      const bx = x + (turned ? 1 : -1) * (i - 1) * G.housing * 0.95;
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

function drawCeiling(ctx, cam, kx, B) {
  skyGradient(ctx, cam, B, PAINT.ceiling.top, PAINT.ceiling.low);
}

// race: this match's Race (race.js), or null for a still picture.
export function makeSpeedway({ reduced = false, race = null } = {}) {
  const set = setOf("usa");
  const field = race ? makeField(race, { reduced }) : null;
  // a rival's sent kubbs in their senders' colours, as yours are
  const sentPaint = (L, pieces) => {
    const from = new Map(
      (race.view.lanes[L].field ?? []).map((k) => [k.id, k.from]),
    );
    return pieces.map((q) =>
      q.kind === "kubb" && from.has(q.id)
        ? { ...q, paint: colourOf(race.view, from.get(q.id), race.side) }
        : q,
    );
  };
  return {
    id: "speedway",
    skin: null,
    reduced,
    groundOf: () => PAINT.ground,
    setOf,
    light: DAYLIGHT,
    paint: DAY_PAINT,
    clearing: null,
    sky: drawCeiling,
    beyond: (ctx, cam, kx, B, G, scene) =>
      drawHall(ctx, cam, kx, B, race, scene?.pitchFrame === "B"),
    scenery: (ctx, cam, kx, B, G, scene) => {
      const turned = scene?.pitchFrame === "B";
      const now = performance.now();
      const pitches = [];
      for (const n of LANES) {
        if (n === 0) continue;
        const many = !!race?.view?.many;
        // the second game's two rivals beside yours; King Race's one, to your right
        const L = many
          ? rivalAt(race, n)
          : n === 1 && race?.view
            ? race.other
            : null;
        const got = L ? race.piecesAt(L, now) : null;
        // the other lane's real pieces where the game hands them over, else drawn
        // from how many are down
        let pieces = L
          ? got
            ? many
              ? sentPaint(L, lastBatons(got))
              : got.filter((q) => q.kind !== "stake")
            : lanePieces(race, L, now)
          : many
            ? [] // (a pitch nobody plays on)
            : STILL;
        let x = n * tune.spacing;
        let y = 0;
        if (turned) {
          x = -x;
          pieces = pieces.map((q) => ({
            ...q,
            x: -q.x,
            y: 8 - q.y,
            ...(q.axis ? { axis: [-q.axis[0], -q.axis[1], q.axis[2]] } : {}),
          }));
        }
        pitches.push({
          id: n,
          x: x,
          y,
          pieces,
          colour: pitchColour(race, n),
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
        PAINT.lanes[0],
      );
      field?.ground(ctx, cam, kx, B, turned);
    },
    pieces: field ? (items) => field.pieces(items) : undefined,
    afterPieces: field
      ? (ctx, cam, kx, B, scene, shown) =>
          field.tags(
            ctx,
            cam,
            kx,
            shown.map((s) => s.item),
          )
      : undefined,
  };
}

// Whether the middle of the hall is ahead of the camera (tests).
export const ahead = (cam) => middleDepth(cam) > 0;
