// What Power Kubb's moves look like on the pitch, drawn by the Forge's hooks (forge.ts)
// from the view's `effects` and `events` and the pieces as they are shown: never from a
// guess about the state. One a match; the HUD feeds it (hud.ts) and the Stage gives it
// each throw's recording and frames, as it does every scene's effects.
//
//   sync(view)      the standing effects and the armed move
//   blast(e) broke(p) stood(p) landed(p)    moments, at a place in metres
//   watch, observe, tick, clear             the Stage's calls
//   drawUnder(ctx, cam, kx, scene), draw(ctx, cam, kx, B, scene)
import type { Camera } from "../../engine/answers.ts";
import type { Ctx, Edges, Scene } from "../../render/types.ts";
import { project, projectPoly, unproject } from "../../render/camera.ts";
import { hash, polyPath } from "../../render/scenery.ts";
import { playbackProjectileIds } from "../../render/scenes.ts";
import { INK, PAPER } from "../../render/palette.ts";

const FIRE = ["#fbf6ea", "#ffd23f", "#ff8a1f", "#e5482d"];
const SMOKE = "#d9d3c7";
const SHIELD = "#7fd0ee";
const ROCK = "#b98a68"; // the boulder on the small map
const GOLD = "#f2b705";
const TAU = Math.PI * 2;

export const LIFE = {
  blast: 1.25,
  broke: 0.8,
  stood: 1.1,
  landed: 0.9,
  fall: 0.26, // a boulder's drop
  scorch: 150, // fades over the match
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const out = (u: number) => 1 - (1 - clamp01(u)) ** 3;
const back = (u: number) => {
  const v = clamp01(u) - 1;
  return 1 + 2.7 * v ** 3 + 1.7 * v ** 2;
};

// A flat ring or disc on the ground at (x, y), r metres, as a path.
function groundCircle(
  ctx: Ctx,
  cam: Camera,
  x: number,
  y: number,
  r: number,
  z = 0,
  n = 28,
) {
  const xs: any[] = [],
    ys: any[] = [],
    zs: any[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU;
    xs.push(x + Math.cos(t) * r);
    ys.push(y + Math.sin(t) * r);
    zs.push(z);
  }
  const p = projectPoly(cam, xs, ys, zs, n);
  if (p.length >= 6) polyPath(ctx, p);
}

function star(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  points: number,
  seed: number,
  inner = 0.55,
) {
  for (let i = 0; i < points * 2; i++) {
    const t = (i / (points * 2)) * TAU - Math.PI / 2;
    const l = (i % 2 ? inner : 0.85 + 0.3 * hash(seed + i)) * r;
    const px = x + Math.cos(t) * l,
      py = y + Math.sin(t) * l * 0.88;
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

function plus(ctx: Ctx, x: number, y: number, r: number) {
  const w = r * 0.36;
  ctx.rect(x - w, y - r, w * 2, r * 2);
  ctx.rect(x - r, y - w, r * 2, w * 2);
}

/* A see-through trail as one ribbon: [four corners, age] for each stretch younger than
   `life`, neighbours sharing their edge so nothing is painted twice. `points` are
   { x, y, half } on the screen, null where the trail is behind the camera. */
export function ribbon(
  points: ({ half: number; x: number; y: number } | null)[],
  age: (...args: any[]) => any,
  life = 0.45,
) {
  let nx = 0;
  let ny = 1;
  const edge = points.map(
    (p: { half: number; x: number; y: number } | null, i: number) => {
      if (!p) return null;
      const a = points[i - 1] ?? p;
      const b = points[i + 1] ?? p;
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (long > 0.01) [nx, ny] = [(a.y - b.y) / long, (b.x - a.x) / long];
      return [
        [p.x + nx * p.half, p.y + ny * p.half],
        [p.x - nx * p.half, p.y - ny * p.half],
      ];
    },
  );
  const out: any[] = [];
  for (let i = 1; i < edge.length; i++) {
    const was = edge[i - 1];
    const is = edge[i];
    if (was && is && age(i) < life)
      out.push([[was[0], is[0], is[1], was[1]], age(i)]);
  }
  return out;
}
const axis = (q: Record<string, any>) => {
  const w = q.qw ?? 1,
    x = q.qx ?? 0,
    y = q.qy ?? 0,
    z = q.qz ?? 0;
  return [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
};

// A place the engine gives, in the match's own frame. A view says which frame its places
// are in: "B" is Team B's end; "A", "world" and none are the match's.
export const world = (p: Record<string, any>, frame: string | undefined) =>
  frame === "B" && Number.isFinite(p.x) ? { ...p, x: -p.x, y: 8 - p.y } : p;

// A shield's outline round (x, y), w and h from its middle to its edges.
function shieldPath(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.lineTo(x + w, y - h * 0.72);
  ctx.quadraticCurveTo(x + w, y + h * 0.55, x, y + h);
  ctx.quadraticCurveTo(x - w, y + h * 0.55, x - w, y - h * 0.72);
  ctx.closePath();
}

export class PowerFx {
  declare reduced: boolean;
  declare clock: any;
  declare effects: any;
  declare armed: any;
  declare rock: any;
  declare flight: any;
  declare moments: any;
  declare playing: boolean;
  declare thrown: boolean;
  declare cues: any;
  declare shown: any;
  declare cued: Set<any>;
  declare heat: any;
  declare targets: any;
  declare boulder: any;

  constructor({
    reduced = false,
    clock = () => performance.now() / 1000,
  }: { reduced?: boolean; clock?: (...args: any[]) => any } = {}) {
    this.reduced = reduced;
    this.clock = clock;
    this.effects = [];
    this.armed = null;
    this.rock = undefined; // the boulder on the pitch: { e, up, since }, null for none
    this.flight = null; // { move, ids, trail } while a powered baton is shown flying
    this.moments = [];
    this.playing = false; // a throw is being shown
    this.thrown = false; // and no view has come since
    this.cues = []; // what the recording says happens in the air, and when
    this.shown = null; // the last frame: its camera, scale and scene
    this.cued = new Set<any>(); // which of them this throw's recording showed
    // each side's furnace: how full, a payday's flare, a purchase's roar (0 to 1)
    this.heat = {
      A: { level: 0, flare: 0, roar: 0 },
      B: { level: 0, flare: 0, roar: 0 },
    };
    this.targets = null; // while a move is aimed: { list | area, r, at }
  }

  sync(view: Record<string, any>, need: Record<string, any>) {
    this.effects = (view?.effects ?? []).map((e: Record<string, any>) =>
      world(e, view.frame),
    );
    this.settle(need);
    this.armed = view?.armed ?? null;
    this.boulder = view?.boulder ?? null;
    this.thrown = false;
  }
  // A moment at a kubb ({ kubb }) or at a spot of the match's frame ({ x, y }).
  add(kind: string, e: Record<string, any>) {
    this.moments.push({ ...e, kind, born: this.clock() });
  }
  // A bought boulder is listed at once and stands from the engine turn `starts`, the other
  // side's next: until then its place is only marked. It drops in when that turn comes.
  settle(need: Record<string, any>) {
    const e = this.effects.find(
      (e: Record<string, any>) => e.move === "boulder" && Number.isFinite(e.x),
    );
    const was = this.rock;
    const up = !(need?.turn < e?.starts);
    this.rock = e ? { e, up, since: -Infinity } : null;
    if (!e || !up || was === undefined) return; // it stood when the page opened
    if (was?.up && was.e.id === e.id) this.rock.since = was.since;
    else {
      this.rock.since = this.clock();
      this.landed(e);
    }
  }
  // Places are kept here in the match's own frame (`world` below), where A's baseline is
  // y = 0; the pitch is shown from the thrower's end. The turn is its own inverse, so this
  // goes both ways.
  turn(p: Record<string, any>, scene: any = this.shown?.scene) {
    return scene?.pitchFrame === "B" ? { ...p, x: -p.x, y: 8 - p.y } : p;
  }
  // A boulder that stands is a piece like any other: put among this draw's pieces before
  // they are read, so it hides what is behind it and is hidden by what is before it.
  // (The scene is the Stage's own copy, made for one draw.)
  stand(scene: Record<string, any>) {
    if (!this.rock?.up) return;
    const at = this.turn(this.rock.e, scene);
    const { half, hz } = this.rockSize();
    const u = clamp01((this.clock() - this.rock.since) / LIFE.fall);
    const back = scene.pitchFrame === "B";
    scene.items = (scene.items || []).concat({
      id: "boulder",
      kind: "rock",
      x: at.x,
      y: at.y,
      z: hz + (this.reduced ? 0 : 2.4 * (1 - u * u)),
      hx: half,
      hy: half,
      hz,
      qw: back ? 0 : 1,
      qx: 0,
      qy: 0,
      qz: back ? 1 : 0,
    });
  }
  rockSize() {
    const r = this.rock?.e.r ?? this.boulder?.r ?? 0.354; // round its corners
    return {
      half: this.boulder?.hx ?? r / Math.SQRT2,
      hz: this.boulder?.hz ?? 0.22,
    };
  }
  fire(side: string, level: number, dt: number) {
    const h = this.heat[side];
    h.level = clamp01(level);
    h.flare = Math.max(0, h.flare - dt * 1.3);
    h.roar = Math.max(0, h.roar - dt * 0.75);
  }
  flare(side: string, u: number) {
    const h = this.heat[side];
    if (!this.reduced) h.flare = Math.max(h.flare, u);
  }
  roar(side: string, u: number) {
    if (!this.reduced) this.heat[side].roar = clamp01(u);
  }
  // The camera and the pieces of the frame on the screen, for the HUD: a place in metres
  // to CSS px and back.
  see(ctx: Ctx, cam: Camera, scene: Scene) {
    const { a, e, f } = ctx.getTransform();
    const dpr = ctx.canvas.width / (ctx.canvas.clientWidth || 1);
    this.shown = { cam, scene, k: a / dpr, ox: e / dpr, oy: f / dpr };
  }
  project(x: number, y: number, z = 0) {
    const v = this.shown;
    const p = v && project(v.cam, x, y, z);
    return p ? [v.ox + v.k * p[0], v.oy + v.k * p[1]] : null;
  }
  unproject(px: number, py: number) {
    const v = this.shown;
    return v && unproject(v.cam, (px - v.ox) / v.k, (py - v.oy) / v.k);
  }

  blast(e: Record<string, any>) {
    this.add("blast", e);
    this.flight = null; // the fuse is spent
  }
  broke(p: Record<string, any>) {
    this.add("broke", p);
  }
  stood(p: { r: number; x: number; y: number }) {
    this.add("stood", p);
  }
  landed(p: Record<string, any>) {
    this.add("landed", p);
  }

  // ---------- the Stage's calls ----------
  // A throw's recording arrives before the HUD's next update, so `armed` is still the
  // move this baton carries.
  watch(rec: Record<string, any>) {
    const ids = playbackProjectileIds(null, rec);
    this.playing = this.thrown = true;
    this.cues = [];
    const { blast, shieldHit } = rec?.result ?? {};
    if (blast) this.cues.push({ ...blast, kind: "blast" });
    if (shieldHit) this.cues.push({ ...shieldHit, kind: "broke" });
    this.cued = new Set<any>();
    this.flight = this.armed ? { move: this.armed, ids, trail: [] } : null;
  }
  observe(items: Record<string, any>[], t: number) {
    for (const c of this.cues.filter((c: Record<string, any>) => t >= c.t)) {
      if (c.kind === "blast")
        this.blast(this.turn(c)); // shown as thrown
      else {
        this.broke({ ...this.turn(c), kubb: c.id });
        this.effects = this.effects.filter(
          (e: any) => e.move !== "shield" || e.kubb !== c.id,
        );
      }
      this.cued.add(c.kind);
    }
    this.cues = this.cues.filter((c: Record<string, any>) => t < c.t);
    const f = this.flight;
    if (!f) return;
    const it = items?.find((i: Record<string, any>) => f.ids.includes(i.id));
    if (!it) return;
    const last = f.trail.at(-1);
    if (!last || Math.hypot(it.x - last.x, it.y - last.y, it.z - last.z) > 0.12)
      f.trail.push({ x: it.x, y: it.y, z: it.z, born: this.clock() });
    if (f.trail.length > 40) f.trail.shift();
  }
  tick() {
    this.flight = null;
    this.playing = false;
  }
  clear() {
    this.tick();
  }

  // ---------- under the pieces ----------
  drawUnder(ctx: Ctx, cam: Camera, kx: number, scene: Scene) {
    this.see(ctx, cam, scene);
    const now = this.clock();
    for (const m of this.moments) {
      if (m.kind !== "blast") continue;
      const u = (now - m.born) / LIFE.scorch;
      if (u >= 1) continue;
      const { x, y } = this.turn(m, scene);
      ctx.globalAlpha = 0.42 * (1 - u ** 3) * clamp01((now - m.born) * 8);
      ctx.fillStyle = "#1d1517";
      ctx.beginPath();
      groundCircle(ctx, cam, x, y, m.r * 0.92, 0, 17);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    for (const e of this.effects) {
      if (e.move !== "shield") continue;
      const at = this.place(e, scene);
      if (!at) continue;
      ctx.beginPath();
      groundCircle(ctx, cam, at.x, at.y, 0.2);
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = SHIELD;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.6 / kx;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    if (this.rock && !this.rock.up) this.drawGhost(ctx, cam, kx, scene);
    this.drawTargets(ctx, cam, kx, now);
  }

  // Where a boulder will come down: its square on the floor, hatched.
  drawGhost(ctx: Ctx, cam: Camera, kx: number, scene: Scene) {
    const { x, y } = this.turn(this.rock.e, scene);
    const { half: a } = this.rockSize();
    const square = (r: number) =>
      projectPoly(
        cam,
        [x - r, x + r, x + r, x - r],
        [y - r, y - r, y + r, y + r],
        null,
        4,
      );
    ctx.lineJoin = "round";
    for (const [color, width] of [
      [INK, 6],
      [PAPER, 2.8],
    ] as [string, number][]) {
      ctx.beginPath();
      polyPath(ctx, square(a));
      if (color === INK) {
        ctx.fillStyle = "rgba(29, 21, 23, 0.4)";
        ctx.fill();
      }
      for (const s of [-1, 1]) {
        const p = project(cam, x - a * 0.55, y - a * 0.55 * s, 0);
        const q = project(cam, x + a * 0.55, y + a * 0.55 * s, 0);
        if (!p || !q) continue;
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(q[0], q[1]);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width / kx;
      ctx.stroke();
    }
  }

  // Where an effect stands: its kubb as shown, else its own spot.
  place(e: Record<string, any>, scene: Record<string, any>) {
    const it =
      e.kubb != null &&
      (scene.items || []).find((i: Record<string, any>) => i.id === e.kubb);
    if (it) return it;
    return Number.isFinite(e.x) && Number.isFinite(e.y)
      ? this.turn(e, scene)
      : null;
  }

  drawTargets(ctx: Ctx, cam: Camera, kx: number, now: number) {
    const T = this.targets;
    if (!T) return;
    if (T.area) {
      const a = T.area;
      ctx.save();
      // the half, less a circle round each thing it must keep clear of
      const half = projectPoly(
        cam,
        [a.x0, a.x1, a.x1, a.x0],
        [a.y0, a.y0, a.y1, a.y1],
        null,
        4,
      );
      for (const k of a.keep || []) {
        ctx.beginPath();
        polyPath(ctx, half);
        groundCircle(ctx, cam, k.x, k.y, k.r);
        ctx.clip("evenodd");
      }
      ctx.beginPath();
      polyPath(ctx, half);
      ctx.clip();
      ctx.fillStyle = "rgba(251, 246, 234, 0.24)";
      ctx.fill();
      ctx.restore();
    }
    const pulse = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now * 5);
    for (const t of T.list || []) {
      const on = T.at?.kubb === t.kubb;
      ctx.beginPath();
      groundCircle(ctx, cam, t.x, t.y, on ? 0.34 : 0.24 + 0.05 * pulse);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7 / kx;
      ctx.stroke();
      ctx.strokeStyle = on ? GOLD : PAPER;
      ctx.lineWidth = 3.4 / kx;
      ctx.stroke();
    }
    if (T.area && T.at) {
      ctx.beginPath();
      groundCircle(ctx, cam, T.at.x, T.at.y, T.area.r || 0.2);
      ctx.fillStyle = T.at.ok
        ? "rgba(242, 183, 5, 0.55)"
        : "rgba(229, 72, 45, 0.5)";
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4 / kx;
      ctx.stroke();
    }
  }

  // ---------- over the pieces ----------
  draw(ctx: Ctx, cam: Camera, kx: number, B: Edges, scene: Scene) {
    const now = this.clock();
    const items = scene.items || [];
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (this.armed === "lowg" || this.flight?.move === "lowg")
      this.drawMotes(ctx, cam, kx, now);
    for (const e of this.effects) {
      if (e.move === "shield")
        this.drawShield(ctx, cam, kx, now, this.place(e, scene));
      if (e.move === "bandit" && Number.isFinite(e.x))
        this.drawMark(ctx, cam, kx, this.turn(e, scene));
    }
    this.drawFlight(ctx, cam, kx, now, items);
    const keep: any[] = [];
    for (const m of this.moments) {
      const age = now - m.born;
      if (
        age <
        (m.kind === "blast"
          ? LIFE.scorch
          : (LIFE as Record<string, any>)[m.kind])
      )
        keep.push(m);
      const at =
        age < (LIFE as Record<string, any>)[m.kind] && this.place(m, scene);
      if (at)
        (this as Record<string, any>)[`draw_${m.kind}`](
          ctx,
          cam,
          kx,
          age / (LIFE as Record<string, any>)[m.kind],
          {
            ...m,
            x: at.x,
            y: at.y,
          },
        );
    }
    this.moments = keep;
    ctx.restore();
  }

  // ---------- the small map ----------
  // The boulder where it stands (an outline until it does), and a shield behind the kubb
  // it is on, until it is used. The map is drawn after the pitch and from the same end.
  drawMarks(ctx: Ctx, g: Record<string, any>, items: any[] = []) {
    const at = (p: Record<string, any>) => [
      g.x + (p.x + 2.5) * g.s,
      g.y + (8 - p.y) * g.s,
    ];
    ctx.lineJoin = "round";
    if (this.rock) {
      const [x, y] = at(this.turn(this.rock.e));
      const a = Math.max(3.5, this.rockSize().half * g.s);
      ctx.beginPath();
      ctx.moveTo(x - a, y + a);
      ctx.lineTo(x - a, y - a * 0.4);
      ctx.lineTo(x - a * 0.3, y - a);
      ctx.lineTo(x + a, y - a * 0.6);
      ctx.lineTo(x + a, y + a);
      ctx.closePath();
      if (this.rock.up) {
        ctx.fillStyle = ROCK;
        ctx.fill();
      } else ctx.setLineDash([2, 1.5]);
      ctx.strokeStyle = this.rock.up ? INK : PAPER;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const e of this.effects) {
      if (e.move !== "shield") continue;
      const it = this.place(e, { items });
      if (!it) continue;
      const [x, y] = at(it);
      const r = Math.max(6.5, g.s * 0.42);
      shieldPath(ctx, x, y, r * 0.9, r);
      ctx.fillStyle = SHIELD;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  // Low gravity: grit lifts off the floor.
  drawMotes(ctx: Ctx, cam: Camera, kx: number, now: number) {
    ctx.fillStyle = PAPER;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1 / kx;
    ctx.beginPath();
    for (let i = 0; i < 46; i++) {
      const u = this.reduced
        ? hash(i)
        : (now * (0.1 + 0.1 * hash(i * 3)) + hash(i)) % 1;
      const p = project(
        cam,
        (hash(i * 5 + 1) - 0.5) * 6.4,
        hash(i * 7 + 2) * 9,
        u * 1.7,
      );
      if (!p) continue;
      const r =
        Math.max(1.1 / kx, (0.035 * cam.f) / p[2]) * Math.sin(u * Math.PI);
      ctx.moveTo(p[0] + r, p[1]);
      ctx.arc(p[0], p[1], r, 0, TAU);
    }
    ctx.stroke();
    ctx.fill();
  }

  drawShield(
    ctx: Ctx,
    cam: Camera,
    kx: number,
    now: number,
    at: Record<string, any>,
  ) {
    if (!at) return;
    const p = project(cam, at.x, at.y, 0.1);
    if (!p) return;
    const s = cam.f / p[2],
      w = Math.max(0.15 * s, 7 / kx),
      h = Math.max(0.2 * s, 9 / kx);
    const path = (g: number) => shieldPath(ctx, p[0], p[1], w * g, h * g);
    path(1);
    ctx.fillStyle = "rgba(127, 208, 238, 0.42)";
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.6 / kx;
    ctx.stroke();
    ctx.strokeStyle = SHIELD;
    ctx.lineWidth = 2.2 / kx;
    ctx.stroke();
    // a glint crosses it now and then
    const g = this.reduced ? -1 : ((now * 0.45 + at.x * 0.13) % 1) * 3 - 1;
    if (g > -1 && g < 1) {
      ctx.save();
      path(0.86);
      ctx.clip();
      ctx.strokeStyle = "rgba(251, 246, 234, 0.85)";
      ctx.lineWidth = w * 0.3;
      ctx.beginPath();
      ctx.moveTo(p[0] + g * w * 1.6 - w * 0.5, p[1] + h);
      ctx.lineTo(p[0] + g * w * 1.6 + w * 0.5, p[1] - h);
      ctx.stroke();
      ctx.restore();
    }
  }

  // The powered baton in the air: a bomb's red band, fuse and smoke, a bonus baton's
  // gold, the floating one's rings.
  drawFlight(
    ctx: Ctx,
    cam: Camera,
    kx: number,
    now: number,
    items: Record<string, any>[],
  ) {
    const f = this.flight;
    if (!f) return;
    const it = items.find((i) => f.ids.includes(i.id));
    if (!it) return;
    if (f.move === "bomb") {
      for (const [i, t] of f.trail.entries()) {
        const age = now - t.born;
        if (age > 0.75 || i % 2) continue;
        const p = project(cam, t.x, t.y, t.z + age * 0.25);
        if (!p) continue;
        ctx.globalAlpha = 0.8 * (1 - age / 0.75);
        ctx.fillStyle = SMOKE;
        ctx.beginPath();
        ctx.arc(p[0], p[1], ((0.03 + age * 0.11) * cam.f) / p[2], 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (f.trail.length > 1) {
      const wide = f.move === "giant" ? 0.1 : 0.05;
      const color = f.move === "lowg" ? PAPER : GOLD;
      ctx.fillStyle = color;
      for (const [quad, age] of ribbon(
        f.trail.map((t: Record<string, any>) => {
          const p = project(cam, t.x, t.y, t.z);
          return p && { x: p[0], y: p[1], half: (wide * cam.f) / p[2] / 2 };
        }),
        (i) => now - f.trail[i].born,
      )) {
        ctx.globalAlpha = 0.6 * (1 - age / 0.45);
        ctx.beginPath();
        for (const [x, y] of quad) ctx.lineTo(x, y);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (f.move !== "bomb" && f.move !== "bonus") return;
    const a = axis(it);
    const at = (d: number) =>
      project(cam, it.x + a[0] * d, it.y + a[1] * d, it.z + a[2] * d);
    const [p, q] = [at(-0.105), at(0.105)];
    if (!p || !q) return;
    const w = Math.max(3 / kx, (0.046 * cam.f) / p[2]);
    ctx.lineCap = "butt";
    ctx.strokeStyle = f.move === "bomb" ? FIRE[3] : GOLD;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
    ctx.lineCap = "round";
    if (f.move !== "bomb") return;
    const tip = at(0.2);
    if (!tip) return;
    const r =
      Math.max(5 / kx, (0.07 * cam.f) / tip[2]) *
      (0.8 + 0.4 * hash((now * 24) | 0));
    ctx.fillStyle = FIRE[1];
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2 / kx;
    ctx.beginPath();
    star(ctx, tip[0], tip[1], r, 5, (now * 24) | 0, 0.4);
    ctx.stroke();
    ctx.fill();
  }

  // ---------- moments ----------
  // The blast: a flash, a ragged ball of fire over a ring that runs out to the blast's
  // true edge, then smoke that rolls up and goes.
  draw_blast(
    ctx: Ctx,
    cam: Camera,
    kx: number,
    u: number,
    m: Record<string, any>,
  ) {
    const p = project(cam, m.x, m.y, 0.12);
    if (!p) return;
    const s = cam.f / p[2];
    const R = Math.max(m.r * s * 1.05, 26 / kx);
    const seed = Math.round(m.x * 91 + m.y * 37);
    ctx.lineWidth = 3 / kx;
    ctx.strokeStyle = PAPER;
    if (u < 0.4) {
      ctx.globalAlpha = 1 - u / 0.4;
      ctx.beginPath();
      groundCircle(ctx, cam, m.x, m.y, m.r * out(u / 0.25));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    for (let i = 0; i < 11; i++) {
      const t = clamp01((u - 0.12 - 0.02 * i) / 0.8);
      if (t <= 0 || t >= 1) continue;
      const th = (i / 11) * TAU + hash(seed + i);
      const far = R * (0.35 + 0.6 * out(t));
      const r =
        R *
        (0.2 + 0.2 * hash(seed + i * 3)) *
        Math.sin(Math.PI * Math.min(1, t * 0.72 + 0.28));
      ctx.beginPath();
      ctx.arc(
        p[0] + Math.cos(th) * far,
        p[1] + Math.sin(th) * far * 0.45 - R * 0.9 * t,
        Math.max(0, r),
        0,
        TAU,
      );
      ctx.fillStyle = SMOKE;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8 / kx;
      ctx.globalAlpha = clamp01((1 - t) * 2.2);
      ctx.stroke();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (u < 0.42) {
      const g = back(u / 0.2) * (1 - clamp01((u - 0.26) / 0.16));
      const y = p[1] - R * 0.25;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6 / kx;
      for (const [i, c] of [
        [0, FIRE[3]],
        [1, FIRE[2]],
        [2, FIRE[1]],
        [3, FIRE[0]],
      ] as [number, string][]) {
        ctx.beginPath();
        star(
          ctx,
          p[0],
          y,
          Math.max(0, R * g * (1.12 - i * 0.27)),
          11 - i,
          seed + i * 40,
          0.62,
        );
        if (!i) ctx.stroke();
        ctx.fillStyle = c;
        ctx.fill();
      }
    }
    // stones thrown out
    if (this.reduced || u > 0.75) return;
    ctx.fillStyle = "#8d8390";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4 / kx;
    ctx.beginPath();
    const t = u / 0.75;
    for (let i = 0; i < 12; i++) {
      const th = hash(seed + i * 9) * TAU,
        far = m.r * (0.5 + 2.2 * hash(seed + i * 5)) * out(t);
      const q = project(
        cam,
        m.x + Math.cos(th) * far,
        m.y + Math.sin(th) * far,
        Math.max(0, (2.4 + 1.6 * hash(seed + i)) * t * (1 - t)),
      );
      if (!q) continue;
      const r = Math.max(1.6 / kx, (0.035 * cam.f) / q[2]);
      ctx.moveTo(q[0] + r, q[1]);
      ctx.lineTo(q[0], q[1] + r);
      ctx.lineTo(q[0] - r, q[1] + r * 0.2);
      ctx.lineTo(q[0] - r * 0.2, q[1] - r);
      ctx.closePath();
    }
    ctx.stroke();
    ctx.fill();
  }

  // A shield's end: it flies apart.
  draw_broke(
    ctx: Ctx,
    cam: Camera,
    kx: number,
    u: number,
    m: Record<string, any>,
  ) {
    const p = project(cam, m.x, m.y, 0.12);
    if (!p) return;
    const s = Math.max(cam.f / p[2], 55 / kx);
    ctx.globalAlpha = 1 - u ** 2;
    ctx.fillStyle = SHIELD;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8 / kx;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const th = (i / 10) * TAU + hash(i) * 0.4;
      const d = s * (0.12 + 0.55 * out(u) * (0.6 + 0.6 * hash(i * 3)));
      const x = p[0] + Math.cos(th) * d,
        y = p[1] + Math.sin(th) * d * 0.9 + s * 0.35 * u * u;
      const r = s * 0.075,
        a = th + u * 5;
      for (let k = 0; k < 3; k++) {
        const b = a + (k * TAU) / 3;
        ctx[k ? "lineTo" : "moveTo"](
          x + Math.cos(b) * r,
          y + Math.sin(b) * r * (k ? 0.7 : 1.3),
        );
      }
      ctx.closePath();
    }
    ctx.stroke();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // A kubb stood back up: a ring under it and crosses that rise.
  draw_stood(
    ctx: Ctx,
    cam: Camera,
    kx: number,
    u: number,
    m: Record<string, any>,
  ) {
    const p = project(cam, m.x, m.y, 0);
    if (!p) return;
    const s = Math.max(cam.f / p[2], 70 / kx);
    ctx.globalAlpha = 1 - u;
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 4 / kx;
    ctx.beginPath();
    groundCircle(ctx, cam, m.x, m.y, 0.15 + 0.35 * out(u));
    ctx.stroke();
    ctx.globalAlpha = clamp01((1 - u) * 2);
    ctx.fillStyle = FIRE[3];
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2 / kx;
    ctx.beginPath();
    for (let i = 0; i < 5; i++)
      plus(
        ctx,
        p[0] + (i - 2) * s * 0.11,
        p[1] - s * (0.1 + (0.35 + 0.3 * hash(i + 4)) * out(u)),
        s * 0.042,
      );
    ctx.stroke();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // A boulder come down: dust runs out from under it.
  draw_landed(
    ctx: Ctx,
    cam: Camera,
    kx: number,
    life: number,
    m: Record<string, any>,
  ) {
    const drop = this.reduced ? 0 : LIFE.fall / LIFE.landed;
    if (life < drop) return;
    const u = (life - drop) / (1 - drop);
    const p = project(cam, m.x, m.y, 0);
    if (!p) return;
    const s = cam.f / p[2],
      r = m.r || 0.2;
    ctx.globalAlpha = clamp01((1 - u) * 1.6);
    ctx.fillStyle = SMOKE;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4 / kx;
    for (let i = 0; i < 9; i++) {
      const th = (i / 9) * TAU;
      ctx.beginPath();
      ctx.arc(
        p[0] + Math.cos(th) * s * r * (1 + 1.3 * out(u)),
        p[1] + Math.sin(th) * s * r * 0.45 * (1 + out(u)) - s * 0.06 * u,
        s * r * 0.42 * (1 - u * 0.6),
        0,
        TAU,
      );
      ctx.stroke();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // A ghost baton where one was taken.
  drawMark(ctx: Ctx, cam: Camera, kx: number, e: any) {
    const p = project(cam, e.x - 0.15, e.y, 0.02),
      q = project(cam, e.x + 0.15, e.y, 0.02);
    if (!p || !q) return;
    ctx.setLineDash([5 / kx, 4 / kx]);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 3 / kx;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
