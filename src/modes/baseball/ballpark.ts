// The ballpark: Baseball Kubb's own place, and no scene of Kubb's (it is in no scene
// list; src/modes/baseball/index.ts hands it to the shell). The ordinary grass pitch,
// 8 by 5 metres, lies on the infield of a small park built to its size: home plate
// behind the home side's baseline, the foul lines opening past the pitch's near
// corners, a dirt infield with its three bases round the far baseline, then a strip of
// outfield, the warning track, a low green wall and the bleachers.
//
// A look for drawWorld (src/render/scenes.ts says what each hook does). Scenery only:
// nothing here is in the physics, and the pitch, the pieces and the camera are the
// game's. Every place is metres in the HOME frame: home's baseline is y = 0, the far
// one y = 8. The pitch is drawn in the thrower's frame, so when the visitors throw the
// park is drawn through the camera turned to the other end (camera.ts
// oppositeEndCamera), and they look in at the plate, the backstop and the grandstand.
//
//   const look = makeBallpark({ reduced });
//   look.cheer()     the crowd jumps for a moment (a run, a king)
// The scene drawn needs `pitchFrame` ("A" | "B") and `variant` (the Baseball view).
import type { Camera, Item } from "../../engine/answers.ts";
import type { Ctx, Edges, Ground, Scene } from "../../render/types.ts";
import {
  oppositeEndCamera,
  project,
  projectPoly,
} from "../../render/camera.ts";
import { FONT, PAINTS, setOf } from "../../render/palette.ts";
import {
  farToNear,
  groundLines,
  groundRect,
  hash,
  horizon,
  inkFor,
  inked,
  middleDepth,
  oaks,
  polyPath,
  skyPoint,
  standAt,
} from "../../render/scenery.ts";
import { DAYLIGHT } from "../../render/world.ts";
import { FIRST_WOOD, INK, PARK, PAPER, RED } from "./paint.ts";
import { inningsOf } from "./words.ts";

export const tune = {
  plateY: -2.7, // home plate; the foul lines run from it at 45 degrees
  plateR: 1.35, // the dirt round it
  // the infield's dirt: a ring round (0, middle), between these two radii
  middle: 3,
  dirtIn: 5.8,
  dirtOut: 7.3,
  first: [6.45, 3.75],
  second: [0, 9.65],
  // the wall: an arc round the same middle from pole to pole, then in to the backstop
  wallR: 9,
  wallH: 0.6,
  track: 0.75, // the warning track inside it
  // the bleachers behind it
  rows: 6,
  rowDeep: 0.55,
  rowUp: 0.3,
  seat: 0.52, // m from one seat to the next
  full: 0.78, // of the seats are taken
  board: { x: 5.6, y: 17.5, w: 6.2, h: 2.3, foot: 2.5 },
  lights: [
    [-14.5, 13],
    [14.5, 13],
    [-14, -7],
    [14, -7],
  ],
  lightH: 8.5,
  cheerMs: 1400,
};

const T = tune;
const deg = Math.PI / 180;

// ---------- the park's shapes, made once ----------

// Where a foul line meets a circle round the middle.
function foulAt(r: number) {
  const p = T.plateY,
    m = T.middle;
  // x = y - p and x^2 + (y - m)^2 = r^2
  const b = -(p + m),
    c = (p * p + m * m - r * r) / 2;
  const y = (-b + Math.sqrt(b * b - 4 * c)) / 2;
  return [y - p, y];
}
const POLE = foulAt(T.wallR);

// The wall as a closed line, counterclockwise from the right foul pole: { x, y, nx, ny
// (outward), at (metres along it), part: "out" (the outfield's) | "side" | "back" }.
const WALL = (() => {
  const pts: any[] = [];
  const a0 = Math.atan2(POLE[1] - T.middle, POLE[0]);
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((Math.PI - 2 * a0) * i) / n;
    pts.push([Math.cos(a) * T.wallR, T.middle + Math.sin(a) * T.wallR, "out"]);
  }
  const left = [
    [-8.7, 4.2, "side"],
    [-8.55, 2.6, "side"],
    [-8.1, 1.0, "side"],
    [-7.3, -0.6, "side"],
    [-6.2, -2.1, "side"],
    [-4.8, -3.4, "back"],
    [-3.2, -4.3, "back"],
    [-1.6, -4.75, "back"],
    [0, -4.9, "back"],
  ];
  pts.push(...left);
  for (let i = left.length - 2; i >= 0; i--)
    pts.push([-left[i][0], left[i][1], left[i][2]]);
  let at = 0;
  return pts.map(([x, y, part], i) => {
    const a = pts[(i + pts.length - 1) % pts.length],
      b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy);
    if (i) at += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    return { x, y, nx: dy / l, ny: -dx / l, at, part };
  });
})();

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
function wallPoint(at: number) {
  for (let i = 0; i + 1 < WALL.length; i++) {
    const a = WALL[i],
      b = WALL[i + 1];
    if (at > b.at) continue;
    const u = (at - a.at) / (b.at - a.at);
    return {
      x: lerp(a.x, b.x, u),
      y: lerp(a.y, b.y, u),
      nx: lerp(a.nx, b.nx, u),
      ny: lerp(a.ny, b.ny, u),
      part: a.part,
    };
  }
  return WALL[WALL.length - 1];
}

const rowZ = (r: number) => T.wallH + 0.05 + r * T.rowUp;
const rowOut = (r: number) => 0.25 + r * T.rowDeep;

// The people: a seat in a row, its shirt and its skin, sorted far to near when drawn.
const CROWD = (() => {
  const out: any[] = [];
  const end = WALL[WALL.length - 1].at;
  let n = 0;
  for (let r = 0; r < T.rows; r++)
    for (let s = T.seat * (0.4 + (r % 2) * 0.5); s < end; s += T.seat) {
      n++;
      if (hash(n * 7 + 3) > T.full) continue;
      const w = wallPoint(s + (hash(n * 11 + 1) - 0.5) * 0.12);
      const d = rowOut(r) + 0.2;
      out.push({
        x: w.x + w.nx * d,
        y: w.y + w.ny * d,
        z: rowZ(r),
        row: r,
        shirt: Math.floor(hash(n * 13 + 5) * PARK.shirts.length),
        skin: Math.floor(hash(n * 17 + 9) * PARK.skin.length),
        when: hash(n * 19 + 2) * Math.PI * 2,
      });
    }
  return out;
})();

// Rings and strips of ground, as { xs, ys }.
const shape = (pts: number[][]) => ({
  xs: pts.map((p: number[]) => p[0]),
  ys: pts.map((p: number[]) => p[1]),
});
const oval = (x: number, y: number, rx: number, ry: any = rx, n = 28) =>
  shape(
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return [x + Math.cos(a) * rx, y + Math.sin(a) * ry];
    }),
  );
function band(
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number,
  n = 36,
) {
  const out: any[] = [],
    back: any[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (a0 + ((a1 - a0) * i) / n) * deg;
    out.push([Math.cos(a) * r1, cy + Math.sin(a) * r1]);
    back.push([Math.cos(a) * r0, cy + Math.sin(a) * r0]);
  }
  return shape(out.concat(back.reverse()));
}
const SKIN = band(T.middle, T.dirtIn, T.dirtOut, 3, 177);
const TRACK = shape([
  ...WALL.map((p) => [p.x, p.y]),
  ...WALL.map((p) => [p.x - p.nx * T.track, p.y - p.ny * T.track]).reverse(),
]);
// the base paths, from the plate's dirt to first and third, along the foul lines
const PATHS = [1, -1].map((s) => {
  const [fx, fy] = T.first;
  const k = Math.SQRT1_2;
  return shape([
    [s * 0.5, T.plateY + 0.5],
    [s * fx, fy],
    [s * (fx + 0.75 * k), fy - 0.75 * k],
    [s * (0.5 + 0.75 * k), T.plateY + 0.5 - 0.75 * k],
  ]);
});
const PLATE = oval(0, T.plateY, T.plateR);
// a bullpen mound in foul ground on each side, with its rubber
const PENS = [1, -1].map((s) => ({
  x: s * 6.15,
  y: 0.75,
  dirt: oval(s * 6.15, 0.75, 0.62, 1.05),
}));
const TREES = Array.from({ length: 46 }, (_, i) => {
  const a = (i / 46) * Math.PI * 2 + hash(i * 5 + 1) * 0.1;
  const r = 21 + hash(i * 7 + 2) * 7;
  return {
    x: Math.cos(a) * r,
    y: 3 + Math.sin(a) * r,
    h: 5 + hash(i * 11 + 3) * 2.6,
    seed: i + 1,
  };
});
const CLOUDS = Array.from({ length: 7 }, (_, i) => ({
  az: -150 + (i / 7) * 300 + hash(i * 13 + 2) * 30,
  el: 5 + hash(i * 17 + 3) * 9,
  size: 2.5 + hash(i * 19 + 4) * 3,
}));

// ---------- drawing ----------

function fill(
  ctx: Ctx,
  cam: Camera,
  s: Record<string, any>,
  color: string,
  edge: any = null,
  w = 0,
) {
  const p = projectPoly(cam, s.xs, s.ys, null, s.xs.length);
  if (p.length < 6) return;
  ctx.beginPath();
  polyPath(ctx, p);
  ctx.fillStyle = color;
  ctx.fill();
  if (!edge) return;
  ctx.strokeStyle = edge;
  ctx.lineWidth = w;
  ctx.lineJoin = "round";
  ctx.stroke();
}

// Which end is home's: until the lag's winner has chosen, the side throwing is.
export function homeIsNear(scene: Record<string, any>) {
  const v = scene?.variant;
  if (!v || v.phase === "lag" || v.phase === "choose") return true;
  const home = v.away === "A" ? "B" : "A";
  return (scene.pitchFrame || "A") === home;
}

function drawSky(ctx: Ctx, cam: Camera, kx: number, B: Edges, t: number) {
  const hz = horizon(cam);
  if (!hz || hz.y < B.top) return;
  const W = B.right - B.left;
  const low = Math.min(B.bottom, hz.y + Math.abs(hz.slope) * W + 2);
  const g = ctx.createLinearGradient(0, B.top, 0, Math.max(B.top + 1, hz.y));
  g.addColorStop(0, PARK.sky.top);
  g.addColorStop(1, PARK.sky.low);
  ctx.fillStyle = g;
  ctx.fillRect(B.left - 2, B.top - 2, W + 4, low - B.top + 2);
  for (const c of CLOUDS) {
    const p = skyPoint(cam, ((c.az + t * 0.3 + 180) % 360) - 180, c.el);
    if (!p) continue;
    const r = c.size * deg * cam.f;
    if (p[0] + r < B.left || p[0] - r > B.right || p[1] + r < B.top) continue;
    ctx.fillStyle = PARK.cloud.face;
    ctx.beginPath();
    for (const [ox, oy, rr] of [
      [-0.62, 0, 0.3],
      [-0.2, -0.14, 0.42],
      [0.26, -0.18, 0.36],
      [0.62, 0, 0.26],
    ]) {
      ctx.moveTo(p[0] + (ox + rr) * r, p[1] + oy * r);
      ctx.arc(p[0] + ox * r, p[1] + oy * r, rr * r, 0, Math.PI * 2);
    }
    ctx.rect(p[0] - r * 0.9, p[1], r * 1.8, r * 0.2);
    ctx.fill();
  }
}

// The field under the pitch: the mown outfield, the track, the dirt and its chalk.
function drawField(ctx: Ctx, cam: Camera, kx: number) {
  for (let x = -10; x < 10; x += 2)
    groundRect(ctx, cam, x, -5.5, x + 1, 13, PARK.mown);
  const w = 1.4 / kx;
  fill(ctx, cam, TRACK, PARK.track);
  fill(ctx, cam, SKIN, PARK.dirt, PARK.dirtEdge, w);
  for (const p of PATHS) fill(ctx, cam, p, PARK.dirt);
  fill(ctx, cam, PLATE, PARK.dirt, PARK.dirtEdge, w);
  for (const p of PENS) {
    fill(ctx, cam, p.dirt, PARK.dirt, PARK.dirtEdge, w);
    groundRect(ctx, cam, p.x - 0.3, p.y, p.x + 0.3, p.y + 0.12, PARK.bag);
  }
  // the foul lines, and the boxes beside the plate
  for (const s of [1, -1])
    fill(
      ctx,
      cam,
      shape([
        [s * 0.55, T.plateY + 0.55],
        [s * POLE[0], POLE[1]],
        [s * (POLE[0] - 0.1), POLE[1]],
        [s * 0.45, T.plateY + 0.55],
      ]),
      PARK.chalk,
    );
  const box: any[] = [];
  for (const s of [1, -1]) {
    const x0 = s * 0.32,
      x1 = s * 0.95,
      y0 = T.plateY - 0.75,
      y1 = T.plateY + 0.6;
    box.push([x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1]);
    box.push([x0, y1, x0, y0]);
  }
  groundLines(ctx, cam, box, PARK.chalk, 1.5 / kx);
  const y = T.plateY;
  fill(
    ctx,
    cam,
    shape([
      [-0.2, y + 0.2],
      [0.2, y + 0.2],
      [0.2, y],
      [0, y - 0.2],
      [-0.2, y],
    ]),
    PARK.bag,
    INK,
    1 / kx,
  );
}

// A bag: a low square of canvas, a corner toward the plate.
function bag(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  x: number,
  y: number,
  r: number,
  z: number,
) {
  const at = project(cam, x, y, 0);
  if (!at) return;
  const xs = [x - r, x, x + r, x],
    ys = [y, y + r, y, y - r];
  const w = inkFor((cam.f / at[2]) * r * 3, kx) * 0.6;
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK;
  ctx.lineWidth = w;
  const face = (px: number[], py: number[], pz: number[], color: string) => {
    const p = projectPoly(cam, px, py, pz, 4);
    if (p.length < 6) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    polyPath(ctx, p);
    ctx.fill();
    ctx.stroke();
  };
  // the sides turned to the camera, then the top
  if (z > 0.01)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const mx = (xs[i] + xs[j]) / 2,
        my = (ys[i] + ys[j]) / 2;
      if ((mx - x) * (cam.px - mx) + (my - y) * (cam.py - my) <= 0) continue;
      face(
        [xs[i], xs[j], xs[j], xs[i]],
        [ys[i], ys[j], ys[j], ys[i]],
        [0, 0, z, z],
        PARK.bagSide,
      );
    }
  face(xs, ys, [z, z, z, z], PARK.bag);
}

// The field kubbs on or by the baseline (the engine's `view.first`) must fall before a base
// kubb counts, and stand among kubbs that look the same: they are painted red, on the
// small map too (Jamie, 2026-12-24). `first` is the view's list: { id }.
export function markFirst(
  items: { id: string; kind: string; x: number; y: number }[],
  first: { id: string; x: number; y: number }[] | undefined,
) {
  if (!first?.length) return items;
  const ids = new Set(
    first.map((k: { id: string; x: number; y: number }) => k.id),
  );
  return items.map((it: { id: string; kind: string; x: number; y: number }) =>
    it.kind === "kubb" && ids.has(it.id)
      ? { ...it, wood: FIRST_WOOD, fill: RED }
      : it,
  );
}

// The run of wall the camera sees: from the farthest post both ways, while the posts
// are in front of the camera and not between it and the pitch.
function seen(cam: Camera) {
  const near = middleDepth(cam);
  const n = WALL.length;
  // a post's depth: the least of all that stands on it, from its foot to the rail behind
  // the last row (a camera that looks down has the top nearer than the foot)
  const high = (rowZ(T.rows - 1) + 0.75) * cam.fz;
  const deep = (x: number, y: number) =>
    (x - cam.px) * cam.fx + (y - cam.py) * cam.fy - cam.pz * cam.fz;
  const o = rowOut(T.rows);
  const d = WALL.map(
    (p) =>
      Math.min(deep(p.x, p.y), deep(p.x + p.nx * o, p.y + p.ny * o)) +
      Math.min(0, high),
  );
  const ok = (i: number) =>
    d[i] > 2 && (d[i] > near || Math.abs(WALL[i].x) > 6);
  let far = 0;
  for (let i = 1; i < n; i++) if (d[i] > d[far]) far = i;
  if (!ok(far)) return [];
  const run = [far];
  for (let i = 1; i < n && ok((far + i) % n); i++) run.push((far + i) % n);
  for (let i = 1; i < n && ok((far - i + n) % n); i++) {
    const j = (far - i + n) % n;
    if (run.includes(j)) break;
    run.unshift(j);
  }
  return run.map((i) => WALL[i]);
}

const lift = (cam: Camera, p: Record<string, any>, out: number, z: number) =>
  project(cam, p.x + p.nx * out, p.y + p.ny * out, z);

function strip(ctx: Ctx, a: any[], b: any[]) {
  ctx.beginPath();
  a.forEach((p: number[], i: number) =>
    ctx[i ? "lineTo" : "moveTo"](p[0], p[1]),
  );
  for (let i = b.length - 1; i >= 0; i--) ctx.lineTo(b[i][0], b[i][1]);
  ctx.closePath();
}
function line(ctx: Ctx, a: any[]) {
  ctx.beginPath();
  a.forEach((p: number[], i: number) =>
    ctx[i ? "lineTo" : "moveTo"](p[0], p[1]),
  );
  ctx.stroke();
}

function drawStands(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  B: Edges,
  t: number,
  cheer: number,
) {
  const run = seen(cam);
  if (run.length < 2) return;
  const row = (out: number, z: number) => run.map((p) => lift(cam, p, out, z));
  const foot = row(0, 0),
    top = row(0, T.wallH);
  const lastR = T.rows - 1;
  const up = row(rowOut(T.rows), rowZ(lastR));
  const rail = row(rowOut(T.rows), rowZ(lastR) + 0.75);
  const mid = foot[Math.floor(foot.length / 2)];
  const ink = inkFor((cam.f / mid![2]) * 1.2, kx);
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";
  // the back rail, the benches, a line a row
  strip(ctx, up, rail);
  ctx.fillStyle = PARK.back;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = ink;
  line(ctx, rail);
  strip(ctx, top, up);
  ctx.fillStyle = PARK.bench;
  ctx.fill();
  ctx.strokeStyle = PARK.benchLine;
  ctx.lineWidth = ink * 0.6;
  for (let r = 1; r <= lastR; r++) line(ctx, row(rowOut(r), rowZ(r) - 0.02));
  drawCrowd(ctx, cam, kx, B, t, cheer);
  // the wall, its yellow cap, the numbers on it
  strip(ctx, foot, top);
  ctx.fillStyle = PARK.wall;
  ctx.fill();
  dugouts(ctx, cam, run);
  ctx.strokeStyle = PARK.wallShade;
  ctx.lineWidth = ink * 0.6;
  for (let i = 1; i < run.length - 1; i += 2) line(ctx, [foot[i], top[i]]);
  strip(ctx, top, row(0, T.wallH + 0.07));
  ctx.fillStyle = PARK.cap;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = ink;
  line(ctx, foot);
  ctx.lineWidth = ink * 0.7;
  line(ctx, top);
  line(ctx, row(0, T.wallH + 0.07));
  marks(ctx, cam, B);
}

// People in their seats: a shirt, a head. When something happens they jump.
function drawCrowd(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  B: Edges,
  t: number,
  cheer: number,
) {
  const near = middleDepth(cam);
  const shirts = PARK.shirts.map((): number[] => []);
  const skins = PARK.skin.map((): number[] => []);
  const m = 0.3;
  for (const c of CROWD) {
    const d = (c.x - cam.px) * cam.fx + (c.y - cam.py) * cam.fy;
    if (d < 0.6 || (d < near && Math.abs(c.x) < 6)) continue;
    const jump = cheer ? Math.abs(Math.sin(t * 9 + c.when)) * 0.16 * cheer : 0;
    const p = project(cam, c.x, c.y, c.z + jump);
    if (!p) continue;
    const s = cam.f / p[2];
    if (
      p[0] < B.left - s ||
      p[0] > B.right + s ||
      p[1] < B.top - s ||
      p[1] - s > B.bottom
    )
      continue;
    shirts[c.shirt].push(p[0], p[1], s);
    skins[c.skin].push(p[0], p[1], s);
  }
  shirts.forEach((list, k) => {
    if (!list.length) return;
    ctx.fillStyle = PARK.shirts[k];
    ctx.beginPath();
    for (let i = 0; i < list.length; i += 3) {
      const [x, y, s] = [list[i], list[i + 1], list[i + 2]];
      const h = m * s;
      ctx.moveTo(x - 0.17 * s, y + 0.06 * s);
      ctx.lineTo(x - 0.15 * s, y - h * 0.8);
      ctx.lineTo(x - 0.08 * s, y - h);
      ctx.lineTo(x + 0.08 * s, y - h);
      ctx.lineTo(x + 0.15 * s, y - h * 0.8);
      ctx.lineTo(x + 0.17 * s, y + 0.06 * s);
    }
    ctx.fill();
  });
  skins.forEach((list, k) => {
    if (!list.length) return;
    ctx.fillStyle = PARK.skin[k];
    ctx.beginPath();
    for (let i = 0; i < list.length; i += 3) {
      const [x, y, s] = [list[i], list[i + 1], list[i + 2]];
      ctx.moveTo(x + 0.1 * s, y - 0.38 * s);
      ctx.arc(x, y - 0.38 * s, 0.1 * s, 0, Math.PI * 2);
    }
    ctx.fill();
  });
}

// The dugouts: a dark opening in the side walls, on the plate's side of the bases.
function dugouts(ctx: Ctx, cam: Camera, run: Record<string, any>[]) {
  ctx.fillStyle = PARK.dugout;
  for (let i = 0; i + 1 < run.length; i++) {
    const a = run[i],
      b = run[i + 1];
    const y = (a.y + b.y) / 2;
    if (a.part !== "side" || b.part !== "side" || y < -1.4 || y > 1.9) continue;
    strip(
      ctx,
      [lift(cam, a, 0, 0.06), lift(cam, b, 0, 0.06)],
      [lift(cam, a, 0, T.wallH - 0.08), lift(cam, b, 0, T.wallH - 0.08)],
    );
    ctx.fill();
  }
}

// How far the wall stands from the plate, painted on it: true metres.
const MARKS = (() => {
  const out: any[] = [];
  const [a, b] = [WALL[0].at, WALL[26].at];
  for (const u of [0.06, 0.28, 0.5, 0.72, 0.94]) {
    const p = wallPoint(lerp(a, b, u));
    out.push({
      ...p,
      text: `${Math.round(Math.hypot(p.x, p.y - T.plateY))} M`,
    });
  }
  return out;
})();
function marks(ctx: Ctx, cam: Camera, B: Edges) {
  ctx.fillStyle = PAPER;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const near = middleDepth(cam);
  for (const m of MARKS) {
    const p = project(cam, m.x, m.y, T.wallH * 0.5);
    if (!p || p[2] < near || p[0] < B.left - 20 || p[0] > B.right + 20)
      continue;
    // seen from the side the number narrows with the wall
    const face = Math.abs(m.nx * cam.fx + m.ny * cam.fy);
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.scale(Math.max(0.35, face), 1);
    ctx.font = `900 ${(cam.f / p[2]) * T.wallH * 0.68}px ${FONT.display}`;
    ctx.fillText(m.text, 0, 0);
    ctx.restore();
  }
}

function pole(ctx: Ctx, cam: Camera, kx: number, s: number) {
  const x = s * POLE[0],
    y = POLE[1];
  const a = project(cam, x, y, 0),
    b = project(cam, x, y, 3.4);
  if (!a || !b || a[2] < middleDepth(cam)) return;
  const k = cam.f / a[2];
  inked(
    ctx,
    () => ctx.rect(a[0] - k * 0.045, b[1], k * 0.09, a[1] - b[1]),
    PARK.cap,
    INK,
    inkFor(k * 2, kx) * 0.6,
  );
}

function lights(
  ctx: Ctx,
  at: { d: number; s: number; x: number; y: number },
  kx: number,
) {
  const { x, y, s } = at;
  const H = T.lightH * s,
    w = inkFor(H, kx) * 0.6;
  inked(
    ctx,
    () => ctx.rect(x - s * 0.09, y - H, s * 0.18, H),
    PARK.post,
    INK,
    w,
  );
  inked(
    ctx,
    () => ctx.rect(x - s * 1.1, y - H - s * 1.1, s * 2.2, s * 1.2),
    PARK.post,
    INK,
    w,
  );
  ctx.fillStyle = "#fff6d0";
  ctx.beginPath();
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 2; j++) {
      const cx = x + s * (i - 1.5) * 0.52,
        cy = y - H - s * (0.24 + j * 0.52);
      ctx.moveTo(cx + s * 0.2, cy);
      ctx.arc(cx, cy, s * 0.2, 0, Math.PI * 2);
    }
  ctx.fill();
}

// The scoreboard over the outfield bleachers: the same line score as the page's, too
// far off to be anything but a picture of it, with the two totals large.
function board(
  ctx: Ctx,
  cam: Camera,
  kx: number,
  B: Edges,
  v: Record<string, any>,
) {
  const b = T.board;
  const at = standAt(cam, b.x, b.y, B, middleDepth(cam), 7);
  if (!at) return;
  const { x, y, s } = at;
  const w = inkFor(s * 3, kx);
  const W = b.w * s,
    H = b.h * s,
    top = y - (b.foot + b.h) * s;
  inked(
    ctx,
    () => {
      ctx.rect(x - W * 0.36, top + H, s * 0.2, b.foot * s);
      ctx.rect(x + W * 0.36 - s * 0.2, top + H, s * 0.2, b.foot * s);
    },
    PARK.post,
    INK,
    w * 0.7,
  );
  inked(ctx, () => ctx.rect(x - W / 2, top, W, H), PARK.board, INK, w);
  // the crown over it: a king's, not a club's
  inked(
    ctx,
    () => {
      const cw = s * 0.62,
        ch = s * 0.6;
      ctx.moveTo(x - cw, top);
      ctx.lineTo(x - cw, top - ch);
      ctx.lineTo(x - cw * 0.5, top - ch * 0.5);
      ctx.lineTo(x, top - ch * 1.1);
      ctx.lineTo(x + cw * 0.5, top - ch * 0.5);
      ctx.lineTo(x + cw, top - ch);
      ctx.lineTo(x + cw, top);
      ctx.closePath();
    },
    PARK.cap,
    INK,
    w,
  );
  // the game's innings, spread across the board's width
  const n = inningsOf(v ?? {}),
    cell = (W * 0.594) / n,
    x0 = x - W * 0.45,
    tall = H * 0.32;
  const away = v?.away === "B" ? "B" : "A";
  const rows = [away, away === "A" ? "B" : "A"];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  rows.forEach((side, r) => {
    const l = v?.line?.[side];
    const cy = top + H * (0.29 + r * 0.42);
    ctx.fillStyle = "#0f2412";
    ctx.beginPath();
    for (let i = 0; i < n; i++)
      ctx.rect(x0 + i * cell * 1.13, cy - tall / 2, cell, tall);
    ctx.rect(x + W * 0.25, cy - tall / 2, W * 0.2, tall);
    ctx.fill();
    ctx.fillStyle = PAPER;
    if (tall * kx > 9) {
      ctx.font = `900 ${tall * 0.9}px ${FONT.display}`;
      for (let i = 0; i < n; i++) {
        const runs = l?.innings?.[i];
        if (runs != null)
          ctx.fillText(
            String(runs),
            x0 + i * cell * 1.13 + cell / 2,
            cy,
            cell * 0.8,
          );
      }
    }
    ctx.fillStyle = PARK.cap;
    ctx.font = `900 ${tall * 1.05}px ${FONT.display}`;
    ctx.fillText(String(l?.R ?? 0), x + W * 0.35, cy);
  });
}

// The grandstand's roof behind the plate, on posts, and the net before it.
const ROOF = WALL.filter((p) => p.part === "back");
function roof(ctx: Ctx, cam: Camera, kx: number) {
  const near = middleDepth(cam);
  const at = (out: number, z: number) => ROOF.map((p) => lift(cam, p, out, z));
  const back = at(rowOut(T.rows) + 0.2, 4.5),
    front = at(0.9, 3.95),
    lip = at(0.9, 3.65);
  if ([...front, ...back, ...lip].some((p) => !p || p[2] < near)) return;
  const s = cam.f / front[4]![2];
  const w = inkFor(s * 3, kx);
  ctx.strokeStyle = PARK.post;
  ctx.lineWidth = Math.max(1 / kx, s * 0.09);
  for (let i = 0; i < ROOF.length; i += 2) {
    const a = lift(cam, ROOF[i], 0.9, rowZ(1)),
      b = lift(cam, ROOF[i], 0.9, 3.7);
    if (a && b) line(ctx, [a, b]);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = w;
  strip(ctx, front, back);
  ctx.fillStyle = PARK.roof;
  ctx.fill();
  ctx.stroke();
  strip(ctx, front, lip);
  ctx.fillStyle = PARK.roofShade;
  ctx.fill();
  ctx.stroke();
}
function net(ctx: Ctx, cam: Camera, kx: number) {
  const near = middleDepth(cam);
  const mid = ROOF.slice(1, -1);
  const low = mid.map((p) => lift(cam, p, 0, T.wallH));
  const high = mid.map((p) => lift(cam, p, 0, 2.9));
  if (low.concat(high).some((p) => !p || p[2] < near)) return;
  ctx.strokeStyle = "rgba(22,19,15,0.35)";
  ctx.lineWidth = 0.8 / kx;
  ctx.beginPath();
  for (let i = 0; i + 1 < mid.length; i++)
    for (let u = 0; u < 1; u += 0.25) {
      const f = (a: number[] | null, b: number[] | null, k: number) =>
        lerp(a![k], b![k], u);
      ctx.moveTo(f(low[i], low[i + 1], 0), f(low[i], low[i + 1], 1));
      ctx.lineTo(f(high[i], high[i + 1], 0), f(high[i], high[i + 1], 1));
    }
  for (let z = 0; z <= 1; z += 0.125)
    low.forEach((a, i) => {
      const b = high[i];
      ctx[i ? "lineTo" : "moveTo"](
        lerp(a![0], b![0], z),
        lerp(a![1], b![1], z),
      );
    });
  ctx.stroke();
}

export function makeBallpark({
  reduced = false,
  first = () => null,
}: { reduced?: boolean; first?: (...args: any[]) => any } = {}) {
  const now = () => globalThis.performance?.now?.() ?? 0;
  let cheerAt = -Infinity;
  const cheer = () => {
    if (reduced) return 0;
    const u = (now() - cheerAt) / T.cheerMs;
    return u >= 0 && u < 1 ? 1 - u * u : 0;
  };
  const cameraOf = (cam: Camera, scene: Scene) =>
    homeIsNear(scene) ? cam : oppositeEndCamera(cam);
  const timeOf = (scene: Record<string, any>) =>
    reduced ? 0 : scene.time || 0;
  return {
    id: "ballpark",
    skin: null, // the day's controls
    reduced,
    groundOf: () => PARK.ground,
    setOf,
    light: DAYLIGHT,
    paint: PAINTS.day.paint,
    clearing: null,
    ownRough: true,
    pieces: (items: Item[]) => markFirst(items, first()),
    cheer() {
      cheerAt = now();
    },
    sky: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) => drawSky(ctx, cameraOf(cam, scene), kx, B, timeOf(scene)),
    beyond: (
      ctx: Ctx,
      cam: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) => drawField(ctx, cameraOf(cam, scene), kx),
    scenery(
      ctx: Ctx,
      cam0: Camera,
      kx: number,
      B: Edges,
      G: Ground,
      scene: Scene,
    ) {
      const cam = cameraOf(cam0, scene);
      const near = middleDepth(cam);
      const t = timeOf(scene);
      const trees: any[] = [];
      for (const e of farToNear(cam, TREES)) {
        const at = standAt(cam, e.x, e.y, B, near, e.h * 0.6);
        if (at) trees.push({ at, h: e.h, seed: e.seed });
      }
      oaks(ctx, trees, kx, PARK.oak);
      for (const [x, y] of T.lights) {
        const at = standAt(cam, x, y, B, near, 9);
        if (at) lights(ctx, at, kx);
      }
      board(ctx, cam, kx, B, scene.variant);
      drawStands(ctx, cam, kx, B, t, cheer());
      roof(ctx, cam, kx);
      net(ctx, cam, kx);
      for (const s of [1, -1]) pole(ctx, cam, kx, s);
      for (const [x, y] of [T.first, T.second, [-T.first[0], T.first[1]]]) {
        const p = project(cam, x, y, 0);
        if (p) bag(ctx, cam, kx, x, y, 0.27, 0.07);
      }
    },
  };
}
