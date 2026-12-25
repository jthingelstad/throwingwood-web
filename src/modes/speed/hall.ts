// The Speedway's hall, after Home's picture of it (home-background.svg): walls of glass in
// steel arches, one to a lane, over a navy foot with a chequered band and a red rail, long
// yellow banners between the arches, and a warm floor with every lane's colour down its
// sides. The walls are set out once, in metres; a frame projects what is ahead of it and
// fills one path to a colour.
import type { Ctx, Edges } from "../../render/types.ts";
import type { Camera } from "../../engine/answers.ts";
import { projectPoly } from "../../render/camera.ts";
import { groundRect, polyPath } from "../../render/scenery.ts";

export const HALL = {
  glass: "#7dbbcb",
  far: "#3f8ba5", // the hills outside
  cloud: "#d5e9e4",
  bar: "#2f6680", // between the panes
  steel: "#1f4761",
  steelDark: "#0f3044",
  wall: "#4a7c8f", // over the arches: dark enough for the throw's white marks
  cream: "#f3e5be",
  foot: "#204664",
  chequer: ["#fff6de", "#1c2d3e"],
  rail: "#e74928",
  banner: "#f4af21",
  floor: "#b9854f",
  // behind a far baseline: wood stands pale and clear against it
  bay: "#3f7893",
};

export const tune = {
  foot: 1.34, // m, the top of the walls' foot
  rail: 0.13,
  // the band's foot and its squares' side, and how far from a lane's middle it stops:
  // the timing board and its lights stand before plain navy
  chequer: { from: 0.4, square: 0.3, clear: 1.45 },
  beam: 4.59, // m, what the banners hang from
  spring: 2, // m, where an arch leaves its columns
  arch: 1.75, // and how far it rises
  ring: 0.24,
  column: 0.42, // m, half the wall between two arches
  bars: 3, // upright bars in a window
  steps: 20, // sides of an arch
};

// One wall, `length` m along and `top` m high, its bays `bay` m wide from its middle:
// [colour, polygons], back to front, each polygon [u0, z0, u1, z1, ...] with u from the
// wall's middle.
export function setOut(length: number, bay: number, top: number) {
  const layers: any[] = [];
  const layer = (colour: string) => {
    const polys: any[] = [];
    layers.push([colour, polys]);
    return polys;
  };
  const box = (u0: number, z0: number, u1: number, z1: number) => [
    u0,
    z0,
    u1,
    z0,
    u1,
    z1,
    u0,
    z1,
  ];
  const half = length / 2;
  const n = Math.floor((half - bay / 2) / bay + 1e-6); // whole bays only
  const bays = Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * bay);
  const T = tune;
  const r = bay / 2 - T.column;
  const curve = (c: number, rx: number, rise: number) =>
    Array.from({ length: T.steps + 1 }, (_, i) => {
      const a = Math.PI * (1 - i / T.steps);
      return [c + rx * Math.cos(a), T.spring + rise * Math.sin(a)];
    });
  // a band between two such curves, cut in pieces (each convex enough to be clipped)
  const band = (out: number[][], a: number[][], b: number[][]) => {
    for (let i = 0; i < T.steps; i++)
      out.push([...a[i], ...a[i + 1], ...b[i + 1], ...b[i]]);
  };

  const glass = layer(HALL.glass);
  const cloud = layer(HALL.cloud);
  const far = layer(HALL.far);
  const bars = layer(HALL.bar);
  const wall = layer(HALL.wall);
  const steel = layer(HALL.steel);
  const dark = layer(HALL.steelDark);
  const banner = layer(HALL.banner);
  const foot = layer(HALL.foot);
  const light = layer(HALL.chequer[0]);
  const ink = layer(HALL.chequer[1]);
  const rail = layer(HALL.rail);

  bays.forEach((c, k) => {
    glass.push(box(c - r, T.foot, c + r, T.spring));
    glass.push(curve(c, r, T.arch).flat());
    far.push(box(c - r, T.foot, c + r, T.foot + 0.34 + 0.12 * (k % 2)));
    // a cloud in every window, not in the same place
    const at = c + ((k * 37) % 5) * 0.55 - 1.1;
    const z = 2.25 + ((k * 23) % 3) * 0.28;
    cloud.push([
      ...[at - 0.95, z, at + 0.95, z, at + 0.6, z + 0.2, at + 0.3, z + 0.24],
      ...[at + 0.08, z + 0.44, at - 0.3, z + 0.4, at - 0.45, z + 0.2],
    ]);
    for (let i = 1; i <= T.bars; i++) {
      const u = -r + (2 * r * i) / (T.bars + 1);
      const h = T.spring + T.arch * Math.sqrt(1 - (u / r) ** 2);
      bars.push(box(c + u - 0.035, T.foot, c + u + 0.035, h));
    }
    bars.push(box(c - r, T.spring - 0.035, c + r, T.spring + 0.035));
    // the wall over the arch, then the arch: its ring, and the dark of its edge
    const arch = curve(c, r, T.arch);
    band(
      wall,
      arch,
      arch.map(([u]) => [u, top]),
    );
    band(steel, arch, curve(c, r - T.ring, T.arch - T.ring));
    band(
      dark,
      curve(c, r - T.ring, T.arch - T.ring),
      curve(c, r - T.ring - 0.07, T.arch - T.ring - 0.07),
    );
  });
  // the columns between the arches, their steel, and a banner down each
  for (let k = -1; k <= 2 * n; k++) {
    const c = (k - n + 0.5) * bay;
    // (the first and the last run out to the wall's ends)
    wall.push(
      box(
        k < 0 ? -half : c - T.column,
        T.foot,
        k === 2 * n ? half : c + T.column,
        top,
      ),
    );
    if (Math.abs(c) + 0.4 > half) continue; // in a corner: bare wall
    steel.push(box(c - 0.2, T.foot, c + 0.2, T.spring + 0.1));
    dark.push(box(c - 0.3, T.spring + 0.1, c + 0.3, T.spring + 0.24));
    const [z1, z0] = [T.beam - 0.09, 2.75];
    banner.push([c - 0.4, z1, c + 0.4, z1, c + 0.4, z0, c, z0 + 0.3]);
    banner.push([c - 0.4, z1, c, z0 + 0.3, c - 0.4, z0]);
    light.push(box(c - 0.4, 3.7, c + 0.4, 4.1));
    for (let i = 0; i < 4; i++)
      ink.push(
        box(
          c - 0.4 + i * 0.2,
          i % 2 ? 3.7 : 3.9,
          c - 0.2 + i * 0.2,
          i % 2 ? 3.9 : 4.1,
        ),
      );
  }
  steel.push(box(-half, T.beam, half, T.beam + 0.2));
  dark.push(box(-half, T.beam - 0.09, half, T.beam));
  // the foot: navy, a chequered band between the lanes' boards, a red rail
  const q = T.chequer.square;
  const z = T.chequer.from;
  foot.push(box(-half, 0, half, T.foot));
  for (let k = 0; k <= bays.length; k++) {
    const u0 = k ? bays[k - 1] + T.chequer.clear : -half;
    const u1 = k < bays.length ? bays[k] - T.chequer.clear : half;
    light.push(box(u0, z, u1, z + 2 * q));
    const w = (u1 - u0) / Math.max(2, 2 * Math.round((u1 - u0) / q / 2));
    for (let u = u0, i = 0; u < u1 - 0.01; u += w, i++)
      ink.push(box(u, z + (i % 2 ? q : 0), u + w, z + (i % 2 ? 2 : 1) * q));
  }
  rail.push(box(-half, T.foot, half, T.foot + T.rail));
  return layers;
}

// A wall set out, standing from (x0, y0) to (x1, y1): only what is in the picture.
export function drawWall(
  ctx: Ctx,
  cam: Camera,
  B: Edges,
  layers: any,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  const [ux, uy] = [(x1 - x0) / L, (y1 - y0) / L];
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const xs: any[] = [];
  const ys: any[] = [];
  const zs: any[] = [];
  const depth = (u: number) =>
    (mx + ux * u - cam.px) * cam.fx + (my + uy * u - cam.py) * cam.fy;
  for (const [colour, polys] of layers) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (const p of polys) {
      const n = p.length / 2;
      // behind the camera: nothing of it to clip
      if (depth(p[0]) < -1 && depth(p[2]) < -1) continue;
      for (let i = 0; i < n; i++) {
        xs[i] = mx + ux * p[2 * i];
        ys[i] = my + uy * p[2 * i];
        zs[i] = p[2 * i + 1];
      }
      const q = projectPoly(cam, xs, ys, zs, n);
      if (q.length < 6) continue;
      let left = Infinity;
      let right = -Infinity;
      for (let i = 0; i < q.length; i += 2) {
        left = Math.min(left, q[i]);
        right = Math.max(right, q[i]);
      }
      if (right < B.left || left > B.right) continue;
      polyPath(ctx, q);
    }
    ctx.fill();
  }
}

// A chequered line across the floor, two squares deep, from (x0, y) to (x1, y).
export function chequerLine(
  ctx: Ctx,
  cam: Camera,
  x0: number,
  x1: number,
  y: number,
  square: number,
) {
  groundRect(ctx, cam, x0, y, x1, y + 2 * square, HALL.chequer[0]);
  ctx.fillStyle = HALL.chequer[1];
  ctx.beginPath();
  for (let x = x0, i = 0; x < x1 - 0.01; x += square, i++) {
    const v = y + (i % 2 ? square : 0);
    const p = projectPoly(
      cam,
      [x, x + square, x + square, x],
      [v, v, v + square, v + square],
      null,
      4,
    );
    if (p.length >= 6) polyPath(ctx, p);
  }
  ctx.fill();
}

// What `draw(ctx)` draws, kept as a picture while the camera stands still: filling walls this
// full costs more than all the wood on a slow device. A moving camera has them drawn as they
// are; the second frame from one place makes the picture.
export function makeStill() {
  let key = "";
  let kept: any = null; // { canvas, of }: the picture, and the key it is of
  return (ctx: Ctx, cam: Camera, draw: any) => {
    const at = ctx.getTransform?.();
    if (!at || !ctx.canvas || typeof document === "undefined") return draw(ctx);
    const { width, height } = ctx.canvas;
    const { a, b, c, d, e, f } = at;
    const now = JSON.stringify([cam, a, b, c, d, e, f, width, height]);
    const stood = now === key;
    key = now;
    if (!stood) return draw(ctx);
    if (kept?.of !== now) {
      const canvas = kept?.canvas ?? document.createElement("canvas");
      canvas.width = width; // (and clears it)
      canvas.height = height;
      const own = canvas.getContext("2d");
      own.setTransform(a, b, c, d, e, f);
      draw(own);
      kept = { canvas, of: now };
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(kept.canvas, 0, 0);
    ctx.restore();
  };
}
