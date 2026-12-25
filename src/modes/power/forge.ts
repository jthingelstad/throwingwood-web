// The Forge: Power Kubb's own place (MODES.md "The first scene of each mode"), a scene
// maker in the manner of src/render/neon.ts, used only by this mode and in no list of
// scenes. A round battle floor of packed ash in a crater: broken basalt round its rim, a
// moat of lava behind that lights the crater's wall from below, a storm sky, banners in
// each side's colour. Behind each baseline stands that side's furnace, and the furnace is
// the meter: it fills and burns as the side's power rises, flares on a payday, and roars
// up its stacks when power is spent (fx.heat, fed by the HUD).
//
// Geometry is made once; a frame projects it and fills a few long paths. Nothing here is
// in the engine: the rim stands outside where a baton lands.
import type { Camera } from "../../engine/answers.ts";
import type { PowerFx } from "./fx.ts";
import type { Ctx, Edges, Ground, Scene } from "../../render/types.ts";
import { projectPoly, projectSegment } from "../../render/camera.ts";
import {
  hash,
  horizon,
  inked,
  inkFor,
  middleDepth,
  polyPath,
  skyGradient,
  skyPoint,
  standAt,
} from "../../render/scenery.ts";
import { DAYLIGHT, DAY_PAINT } from "../../render/world.ts";
import { TEAM } from "../../render/palette.ts";

const TAU = Math.PI * 2;
const LINE = "#140f12"; // the ink of this place

export const PAINT = {
  ground: {
    pitch: "#6a6068",
    rough: "#554c55",
    speck: "#40383f",
    sky: "#3a2230",
    haze: "#6d3030",
    line: "#fff1d6",
    noSpeck: true,
  },
  sky: { top: "#17152a", low: "#8c3426" },
  cloud: ["#231d36", "#43243a"],
  lava: ["#d9380f", "#ff7a1a", "#ffd23f"],
  basalt: ["#3a333d", "#29232c", "#5b505c"], // lit face, dark face, top
  glow: ["#7a2f20", "#c44a1a"], // the foot of a wall over lava, the hottest last
  crater: ["#33283a", "#271f2f"],
  iron: ["#4a4753", "#35323d", "#6d6a78"],
  ember: "#ffb347",
  // a side's fire: its edge, its body, its heart
  fire: {
    A: ["#f2830b", "#ffc62e", "#fff3c4"],
    B: ["#8e44ad", "#c77df0", "#f6e2ff"],
  },
};

export const tune = {
  floor: 9.2, // m from the pitch's middle to the floor's edge
  rim: 9.9, // the broken blocks' far side
  wall: 14.5, // the crater's wall
  points: 44,
  embers: 34,
  furnace: 11.9, // m from the pitch's middle to a furnace
};

// ---------- what stands still ----------
type Spot = [number, number];
const at = (th: number, r: number): Spot => [
  Math.cos(th) * r,
  4 + Math.sin(th) * r,
];

const FLOOR = Array.from({ length: tune.points }, (_, n) =>
  at((n / tune.points) * TAU, tune.floor * (0.97 + 0.06 * hash(n * 7))),
);

// The rim's blocks: some fallen, so the lava shows between them.
const RIM = Array.from({ length: tune.points }, (_, n) => {
  const w = TAU / tune.points;
  const a = n * w + w * 0.08 * hash(n * 3),
    b = a + w * (0.7 + 0.28 * hash(n * 5));
  // low before the furnaces, higher at the sides
  const side = Math.abs(Math.cos(a));
  return {
    in: [at(a, tune.floor), at(b, tune.floor)],
    out: [at(a, tune.rim), at(b, tune.rim)],
    top:
      hash(n * 11) < 0.12 ? 0.08 : 0.18 + side * (0.25 + 0.75 * hash(n * 13)),
    dark: hash(n * 17) > 0.5,
  };
});

// The crater's wall: a ring of tall broken columns.
const WALL = Array.from({ length: tune.points }, (_, n) => {
  const th = (n / tune.points) * TAU;
  return {
    p: at(th, tune.wall * (0.97 + 0.08 * hash(n * 19))),
    top:
      2.6 +
      0.9 * Math.sin(th * 3 + 1) +
      0.5 * Math.sin(th * 7) +
      0.9 * hash(n * 23),
  };
});

const CRACKS = Array.from({ length: 18 }, (_, i) => {
  const th = (i / 18) * TAU + hash(i) * 0.3;
  return Array.from({ length: 4 }, (_, k) =>
    at(th + (hash(i * 11 + k) - 0.5) * 0.24, 4.9 + k * 1.4),
  );
});
const SPECKS = Array.from({ length: 130 }, (_, i) => {
  const [x, y] = at(hash(i * 3 + 1) * TAU, 9 * Math.sqrt(hash(i * 5 + 2)));
  return { x, y, r: 0.025 + 0.06 * hash(i * 7 + 3) ** 2 };
}).filter((p) => Math.abs(p.x) > 2.7 || p.y < -0.4 || p.y > 8.4);

const EMBERS = Array.from({ length: tune.embers }, (_, i) => ({
  az: (i / tune.embers) * 360,
  sway: hash(i * 3) * TAU,
  speed: 0.035 + 0.05 * hash(i * 5),
  from: hash(i * 7),
  r: 0.7 + 1.2 * hash(i * 9),
}));

// Which side's end is at y: the near half is the thrower's, Team A's unless the frame is B's.
export const sideAt = (y: number, frame: string | undefined) =>
  y < 4 === (frame === "B") ? "B" : "A";

// ---------- drawing ----------
const ahead = (cam: Camera, [x, y]: any[], z: number, near: number) =>
  (x - cam.px) * cam.fx + (y - cam.py) * cam.fy + (z - cam.pz) * cam.fz > near;

function fillPolys(ctx: Ctx, polys: number[][], color: string, seam = 0) {
  if (!polys.length) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const p of polys) polyPath(ctx, p);
  ctx.fill();
  if (!seam) return;
  ctx.strokeStyle = color; // closes the hairline between neighbours
  ctx.lineWidth = seam;
  ctx.stroke();
}

const quad = (
  cam: Camera,
  a: number[],
  b: number[],
  z0: number,
  z1: number,
  z2: any = z1,
) =>
  projectPoly(
    cam,
    [a[0], b[0], b[0], a[0]],
    [a[1], b[1], b[1], a[1]],
    [z0, z0, z2, z1],
    4,
  );

function drawSky(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  B: Edges,
  G: Ground,
  scene: Scene,
  reduced: boolean,
) {
  if (!skyGradient(ctx, cam, B, PAINT.sky.top, PAINT.sky.low)) return;
  const t = reduced ? 0 : scene?.time || 0;
  for (const [i, [az, el, r]] of [
    [-24, 21, 2.2],
    [2, 25, 2.8],
    [25, 19, 2],
    [-11, 15, 1.5],
    [14, 13.5, 1.7],
    [168, 20, 2.4],
    [192, 17, 2],
  ].entries()) {
    const p = skyPoint(cam, az + Math.sin(t * 0.03 + i) * 2, el);
    if (!p) continue;
    const s = (r * cam.f) / 26;
    ctx.fillStyle = PAINT.cloud[i > 2 && i !== 5 ? 1 : 0];
    ctx.beginPath();
    for (const [dx, dy, w] of [
      [0, 0, 1.9],
      [-1.1, 0.1, 1.1],
      [0.9, -0.22, 1.2],
    ]) {
      ctx.moveTo(p[0] + (dx + w) * s, p[1] + dy * s);
      ctx.ellipse(p[0] + dx * s, p[1] + dy * s, w * s, w * s * 0.24, 0, 0, TAU);
    }
    ctx.fill();
  }
}

// The land from the crater's wall inwards: the wall, the lava at its foot, then the floor.
function drawCrater(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  B: Edges,
  scene: Scene,
  reduced: boolean,
) {
  const near = middleDepth(cam);
  const N = tune.points;
  const hz = horizon(cam);
  // the land beyond, then the lava, which the wall and the floor then cover
  ctx.fillStyle = PAINT.crater[1];
  ctx.fillRect(
    B.left - 2,
    (hz ? hz.y : B.top) - 2,
    B.right - B.left + 4,
    B.bottom - B.top + 4,
  );
  const lake = projectPoly(
    cam,
    WALL.map((w) => w.p[0]),
    WALL.map((w) => w.p[1]),
    null,
    N,
  );
  if (lake.length >= 6) fillPolys(ctx, [lake], PAINT.lava[1]);
  const lit: any[] = [],
    dark: any[] = [],
    mid: any[] = [],
    hot: any[] = [],
    crest: any[] = [];
  for (let n = 0; n < N; n++) {
    const a = WALL[n],
      b = WALL[(n + 1) % N];
    if (!ahead(cam, a.p, 0, near) || !ahead(cam, b.p, 0, near)) continue;
    // a column's top is flat, and the next one's is not the same height
    const face = quad(cam, a.p, b.p, 0, a.top);
    if (face.length < 6) continue;
    (n % 2 ? dark : lit).push(face);
    mid.push(quad(cam, a.p, b.p, 0, a.top * 0.34, a.top * 0.26));
    hot.push(quad(cam, a.p, b.p, 0, 0.3, 0.42));
    crest.push(projectSegment(cam, ...a.p, a.top, ...b.p, a.top));
    crest.push(projectSegment(cam, ...b.p, a.top, ...b.p, b.top));
  }
  fillPolys(ctx, lit, PAINT.crater[0], 0.7 / kx);
  fillPolys(ctx, dark, PAINT.crater[1], 0.7 / kx);
  fillPolys(ctx, mid, PAINT.glow[0], 0.7 / kx);
  fillPolys(ctx, hot, PAINT.glow[1], 0.7 / kx);
  strokeSegs(ctx, crest, LINE, 1.6 / kx);

  // the lava's skin: dark plates that drift, and its bright seams
  const t = reduced ? 0 : scene?.time || 0;
  const plates: any[] = [],
    seams: any[] = [];
  for (let i = 0; i < 40; i++) {
    const th = (i / 40) * TAU + 0.05 * Math.sin(t * 0.12 + i);
    const r = tune.rim + 0.7 + 2.9 * hash(i * 31);
    const w = 0.5 + 0.8 * hash(i * 37);
    const [x, y] = at(th, r);
    if (!ahead(cam, [x, y], 0, near)) continue;
    (i % 3 ? plates : seams).push(
      projectPoly(
        cam,
        [x - w, x - w * 0.2, x + w, x + w * 0.3],
        [y, y - w * 0.4, y - w * 0.05, y + w * 0.35],
        null,
        4,
      ),
    );
  }
  fillPolys(
    ctx,
    plates.filter((p) => p.length >= 6),
    PAINT.lava[0],
  );
  fillPolys(
    ctx,
    seams.filter((p) => p.length >= 6),
    PAINT.lava[2],
  );

  // the battle floor
  const p = projectPoly(
    cam,
    FLOOR.map((q) => q[0]),
    FLOOR.map((q) => q[1]),
    null,
    N,
  );
  if (p.length >= 6) fillPolys(ctx, [p], PAINT.ground.rough);
  const segs: any[] = [];
  for (const line of CRACKS)
    for (let i = 1; i < line.length; i++)
      segs.push(projectSegment(cam, ...line[i - 1], 0, ...line[i], 0));
  strokeSegs(ctx, segs, PAINT.ground.speck, 1.6 / kx);
  fillPolys(
    ctx,
    SPECKS.map((s) =>
      projectPoly(
        cam,
        [s.x - s.r, s.x, s.x + s.r, s.x],
        [s.y, s.y - s.r, s.y, s.y + s.r],
        null,
        4,
      ),
    ).filter((q) => q.length >= 6),
    PAINT.ground.speck,
  );
}

function strokeSegs(
  ctx: Ctx,
  segs: (number[] | null)[],
  color: string,
  w: number,
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const s of segs) {
    if (!s) continue;
    ctx.moveTo(s[0], s[1]);
    ctx.lineTo(s[2], s[3]);
  }
  ctx.stroke();
}

// The broken basalt round the floor, over the lava and the furnaces' feet.
function drawRim(ctx: Ctx, cam: Camera, kx: number) {
  const near = middleDepth(cam);
  const faces: any[][] = [[], []],
    tops: any[] = [],
    glow: any[] = [],
    edges: any[] = [];
  for (const b of RIM) {
    if (!ahead(cam, b.in[0], 0, near) || !ahead(cam, b.in[1], 0, near))
      continue;
    const top = projectPoly(
      cam,
      [b.in[0][0], b.in[1][0], b.out[1][0], b.out[0][0]],
      [b.in[0][1], b.in[1][1], b.out[1][1], b.out[0][1]],
      [b.top, b.top, b.top * 0.8, b.top * 0.8],
      4,
    );
    if (top.length >= 6 && cam.pz > b.top) tops.push(top);
    const face = quad(cam, b.in[0], b.in[1], 0, b.top);
    if (face.length < 6) continue;
    faces[b.dark ? 1 : 0].push(face);
    // the lava's light on the edge between two blocks
    glow.push(projectSegment(cam, ...b.in[1], 0.02, ...b.in[1], b.top));
    edges.push(projectSegment(cam, ...b.in[0], b.top, ...b.in[1], b.top));
  }
  fillPolys(ctx, tops, PAINT.basalt[2]);
  fillPolys(ctx, faces[0], PAINT.basalt[0]);
  fillPolys(ctx, faces[1], PAINT.basalt[1]);
  strokeSegs(ctx, edges, LINE, 1.5 / kx);
  strokeSegs(ctx, glow, PAINT.lava[1], 2.2 / kx);
}

// A furnace, `p` its foot's place on the screen (standAt): an iron body with a tall window
// that fills with fire, two stacks that breathe it, a crown over the window.
export function furnace(
  ctx: Ctx,
  p: { d: number; s: number; x: number; y: number },
  kx: number,
  side: string,
  heat: { flare: number; level: number; roar: number },
  t: number,
) {
  const s = p.s;
  const { level = 0, flare = 0, roar = 0 } = heat ?? {};
  const [edge, body, heart] = (PAINT.fire as Record<string, any>)[side];
  const ink = inkFor(s * 2.6, kx);
  const X = (m: number) => p.x + m * s,
    Y = (m: number) => p.y - m * s;
  const path = (pts: number[][]) => () => {
    pts.forEach(([x, y], i: number) =>
      ctx[i ? "lineTo" : "moveTo"](X(x), Y(y)),
    );
    ctx.closePath();
  };
  const flame = (
    x: number,
    y: number,
    w: number,
    h: number,
    seed: number,
    color: string,
  ) => {
    if (h <= 0.02) return;
    const lick = Math.sin(t * 7 + seed) * 0.13 * w;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(X(x - w / 2), Y(y));
    ctx.quadraticCurveTo(
      X(x - w * 0.62),
      Y(y + h * 0.5),
      X(x + lick),
      Y(y + h),
    );
    ctx.quadraticCurveTo(X(x + w * 0.62), Y(y + h * 0.45), X(x + w / 2), Y(y));
    ctx.closePath();
    ctx.fill();
  };
  // the stacks and what comes out of them
  const up = 0.25 + 1.15 * level + 1.3 * flare + 2.3 * roar;
  for (const x of [-1.35, 1.35]) {
    if (level > 0.01 || flare > 0.01 || roar > 0.01) {
      flame(x, 3.35, 0.72, up, x * 3, edge);
      flame(x, 3.35, 0.48, up * 0.7, x * 5 + 1, body);
      flame(x, 3.35, 0.24, up * 0.4, x * 7 + 2, heart);
    }
    inked(
      ctx,
      path([
        [x - 0.4, 1.6],
        [x + 0.4, 1.6],
        [x + 0.3, 3.3],
        [x - 0.3, 3.3],
      ]),
      PAINT.iron[1],
      LINE,
      ink,
    );
    inked(
      ctx,
      path([
        [x - 0.42, 3.2],
        [x + 0.42, 3.2],
        [x + 0.42, 3.44],
        [x - 0.42, 3.44],
      ]),
      PAINT.iron[2],
      LINE,
      ink,
    );
  }
  // the body
  inked(
    ctx,
    path([
      [-2.3, 0],
      [2.3, 0],
      [2, 1.75],
      [1.05, 2.75],
      [-1.05, 2.75],
      [-2, 1.75],
    ]),
    PAINT.iron[0],
    LINE,
    ink,
  );
  ctx.fillStyle = PAINT.iron[1];
  ctx.beginPath();
  path([
    [1.1, 0],
    [2.3, 0],
    [2, 1.75],
    [1.05, 2.75],
    [0.9, 2.75],
  ])();
  ctx.fill();
  // the window: empty is black, full is white hot
  const [x0, x1, y0, y1] = [-0.82, 0.82, 0.42, 2.42];
  const arch = () => {
    ctx.moveTo(X(x0), Y(y0));
    ctx.lineTo(X(x0), Y(y1 - 0.5));
    ctx.quadraticCurveTo(X(x0), Y(y1), X(0), Y(y1));
    ctx.quadraticCurveTo(X(x1), Y(y1), X(x1), Y(y1 - 0.5));
    ctx.lineTo(X(x1), Y(y0));
    ctx.closePath();
  };
  inked(ctx, arch, "#1a1216", null, 0);
  ctx.save();
  ctx.beginPath();
  arch();
  ctx.clip();
  const h = (y1 - y0) * level;
  for (const [k, c, w] of [
    [1, edge, 0.62],
    [0.86, body, 0.5],
    [0.5, heart, 0.34],
  ]) {
    if (level <= 0.005) break;
    ctx.fillStyle = c;
    ctx.fillRect(X(x0), Y(y0 + h * k), (x1 - x0) * s, h * k * s + 1);
    for (const x of [-0.55, 0, 0.55])
      flame(x, y0 + h * k - 0.02, w, 0.12 + 0.3 * level * k, x * 9 + k * 4, c);
  }
  if (flare > 0.02) {
    ctx.globalAlpha = Math.min(1, flare);
    ctx.fillStyle = heart;
    ctx.fillRect(X(x0), Y(y1), (x1 - x0) * s, (y1 - y0) * s);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  inked(ctx, arch, null, LINE, ink * 1.3);
  // bars across it, one for each fifth of the meter
  ctx.strokeStyle = LINE;
  ctx.lineWidth = ink;
  ctx.beginPath();
  for (let i = 1; i < 5; i++) {
    const y = y0 + ((y1 - y0) * i) / 5;
    ctx.moveTo(X(x0), Y(y));
    ctx.lineTo(X(x1), Y(y));
  }
  ctx.stroke();
  // the side's crown over it
  inked(
    ctx,
    path([
      [-0.5, 2.62],
      [0.5, 2.62],
      [0.62, 3.3],
      [0.27, 3.0],
      [0, 3.42],
      [-0.27, 3.0],
      [-0.62, 3.3],
    ]),
    (TEAM as Record<string, any>)[side].fill,
    LINE,
    ink,
  );
}

// A torn banner on an iron pole, in a side's colour.
function banner(
  ctx: Ctx,
  p: { d: number; s: number; x: number; y: number },
  kx: number,
  side: string,
  t: number,
  seed: number,
) {
  const s = p.s,
    ink = inkFor(s * 2.4, kx);
  const wave = Math.sin(t * 1.7 + seed * 2) * 0.07;
  inked(
    ctx,
    () => ctx.rect(p.x - 0.05 * s, p.y - 3.1 * s, 0.1 * s, 3.1 * s),
    PAINT.iron[2],
    LINE,
    ink * 0.7,
  );
  const pts = [
    [-0.5, 2.95],
    [0.5, 2.95],
    [0.5 + wave, 1.35],
    [0.28 + wave, 1.75],
    [0.1 + wave, 1.2],
    [-0.14 + wave, 1.62],
    [-0.34 + wave, 1.28],
    [-0.5 + wave, 1.6],
  ];
  inked(
    ctx,
    () => {
      pts.forEach(([x, y], i) =>
        ctx[i ? "lineTo" : "moveTo"](p.x + x * s, p.y - y * s),
      );
      ctx.closePath();
    },
    (TEAM as Record<string, any>)[side].fill,
    LINE,
    ink,
  );
  ctx.fillStyle = (TEAM as Record<string, any>)[side].deep;
  ctx.fillRect(p.x - 0.5 * s, p.y - 2.95 * s, s, 0.2 * s);
}

const BANNERS = [-4.1, 4.1].flatMap((x, i) => [
  { x, y: 4 + 9.6, seed: i + 1 },
  { x, y: 4 - 9.6, seed: i + 3 },
]);

function drawEnds(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  B: Edges,
  scene: Scene,
  fx: PowerFx,
  reduced: boolean,
) {
  const near = middleDepth(cam);
  const t = reduced ? 0 : scene?.time || 0;
  for (const y of [4 + tune.furnace, 4 - tune.furnace]) {
    const p = standAt(cam, 0, y, B, near, 4);
    if (!p) continue;
    const side = sideAt(y, scene?.pitchFrame);
    furnace(ctx, p, kx, side, fx?.heat?.[side], t);
  }
  drawRim(ctx, cam, kx);
  for (const b of BANNERS) {
    const p = standAt(cam, b.x, b.y, B, near, 4);
    if (p) banner(ctx, p, kx, sideAt(b.y, scene?.pitchFrame), t, b.seed);
  }
  // the fire's light on the floor before a furnace
  for (const y of [4 + tune.floor, 4 - tune.floor]) {
    const side = sideAt(y, scene?.pitchFrame);
    const h = fx?.heat?.[side];
    const a = Math.min(0.5, 0.26 * (h?.level ?? 0) + 0.4 * (h?.flare ?? 0));
    if (a < 0.02 || !ahead(cam, [0, y], 0, near)) continue;
    const to = y > 4 ? -1 : 1;
    const q = projectPoly(
      cam,
      [-1.1, 1.1, 2.6, 1.4, -1.4, -2.6],
      [y, y, y + to * 0.55, y + to * 0.95, y + to * 0.95, y + to * 0.55],
      null,
      6,
    );
    ctx.globalAlpha = a;
    if (q.length >= 6) fillPolys(ctx, [q], PAINT.fire[side][1]);
    ctx.globalAlpha = 1;
  }
}

function drawEmbers(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  scene: Scene,
  reduced: boolean,
) {
  const t = reduced ? 0 : scene?.time || 0;
  ctx.fillStyle = PAINT.ember;
  ctx.beginPath();
  for (const e of EMBERS) {
    const u = (e.from + t * e.speed) % 1;
    const p = skyPoint(cam, e.az + Math.sin(t * 0.5 + e.sway) * 3, -2 + u * 26);
    if (!p) continue;
    const r = (e.r * Math.sin(Math.PI * u)) / kx;
    ctx.moveTo(p[0] + r, p[1]);
    ctx.arc(p[0], p[1], Math.max(0, r), 0, TAU);
  }
  ctx.fill();
}

// ---------- the forged set ----------
// A look only: the same sizes and weights as every set. Iron with the fire still in its
// grain, a pale hot edge so a piece reads on the dark floor, the side's own band.
const IRON = {
  name: "Iron",
  wood: {
    top: "#c3c6d2",
    light: "#9296a6",
    shade: "#565968",
    end: "#a7abb9",
    endShade: "#565968",
    grain: "#ff7a1a",
    grainShade: "#d9480f",
    ring: "#ff7a1a",
    bevel: "#e9ebf2",
  },
  kingWood: {
    top: "#ffe08a",
    light: "#e2a52b",
    shade: "#8d5a12",
    end: "#ffd05a",
    endShade: "#8d5a12",
    grain: "#fff0b8",
    grainShade: "#c47f1c",
    ring: "#8d5a12",
    bevel: "#fff3c8",
  },
  kingMark: "#3a1d10",
  // the seam where the fire shows
  bands: [{ from: 0.4, to: 0.5, paint: "#ff7a1a" }],
  detailPaint: "#ffd23f",
};
const EDGE = { ink: "#ffe6bd", bevel: "#fff6e2" };
const POST = { ink: LINE, bevel: "#8d8998" };
const SIDE = {
  A: { ...EDGE, band: TEAM.A.fill, bandDeep: TEAM.A.deep },
  B: { ...EDGE, band: "#b45fd6", bandDeep: "#7c3a9b" },
};
const FORGE_PAINT = {
  wood: DAY_PAINT.wood,
  stake: {
    top: "#8d8998",
    light: "#6d6a78",
    shade: "#45424e",
    end: "#8d8998",
    endShade: "#45424e",
  },
  ink: "#140f12",
  kingMark: IRON.kingMark,
  litOf: (it: Record<string, any>) =>
    it.kind === "stake"
      ? POST
      : it.kind === "king"
        ? EDGE
        : ((SIDE as Record<string, any>)[it.team] ?? EDGE),
};

// The page's controls keep the day's paper and ink; the little map takes the floor's.
const SKIN = {
  hud: {
    mapGround: {
      grass: {
        rough: PAINT.ground.rough,
        pitch: PAINT.ground.pitch,
        line: PAINT.ground.line,
      },
    },
  },
};

// fx: this match's effects (fx.ts), which draw under and over the pieces.
export function makeForge({
  reduced = false,
  fx = null,
}: { reduced?: boolean; fx?: any } = {}) {
  return {
    id: "forge",
    skin: SKIN,
    reduced,
    set: "iron",
    groundOf: () => PAINT.ground,
    setOf: () => IRON,
    light: { ...DAYLIGHT, shadowFill: "#2b2329" },
    paint: FORGE_PAINT,
    clearing: null,
    ownRough: true,
    sky: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) => {
      fx?.stand(scene); // the first hook of a draw
      drawSky(ctx, cam, kx, B, G, scene, reduced);
    },
    beyond: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) => drawCrater(ctx, cam, kx, B, scene, reduced),
    scenery: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) => {
      drawEnds(ctx, cam, kx, B, scene, fx, reduced);
      drawEmbers(ctx, cam, kx, scene, reduced);
    },
    makeFx: fx ? () => fx : undefined,
    beforePieces: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      shown: Record<string, any>[],
      projs: Record<string, any>[],
      set: Record<string, any>,
      scene: Scene,
    ) => fx?.drawUnder(ctx, cam, kx, scene),
    afterPieces: (ctx: Ctx, cam: Camera, kx: number, B: Edges, scene: Scene) =>
      fx?.draw(ctx, cam, kx, B, scene),
    mapMarks: (
      ctx: Ctx,
      g: Record<string, any>,
      items: Record<string, any>[],
    ) => fx?.drawMarks(ctx, g, items),
  };
}
