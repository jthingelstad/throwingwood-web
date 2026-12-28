// The second game's field on your pitch: every kubb sent to you stands there in its sender's
// colour with the sender's number over it, drops in where it lands, and the ground says how
// full it is and carries a crack for each one you have. The engine's lane says which kubbs
// they are (`field`: { id, from, at, x, y }); this draws them, and moves nothing it counts.
import type { Ctx, Edges } from "../../render/types.ts";
import type { Camera, Item } from "../../engine/answers.ts";
import type { Race } from "./race.ts";
import { project } from "../../render/camera.ts";
import { groundLines, groundRect } from "../../render/scenery.ts";
import { INK } from "../../render/palette.ts";
import { fieldOf, tagOf } from "./many-view.ts";

export const tune = {
  drop: 420, // ms a kubb falls
  from: 2.4, // m, the height it falls from
  ring: 650, // ms the ring round it lasts once it is down
  flash: 700, // ms the field flashes as it cracks
};

const mix = (hex: string, to: string, t: number) => {
  const at = (h: string, i: number) =>
    parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  const c = [0, 1, 2].map((i) =>
    Math.round(at(hex, i) + (at(to, i) - at(hex, i)) * t),
  );
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
};

// A whole kubb painted in a colour: the wood's tones (world.ts DAY_PAINT.wood).
const woods = new Map<any, any>();
export function woodOf(colour: string) {
  let w = woods.get(colour);
  if (!w) {
    const deep = mix(colour, "#16130f", 0.35);
    w = {
      top: mix(colour, "#ffffff", 0.35),
      light: colour,
      shade: deep,
      end: mix(colour, "#ffffff", 0.35),
      endShade: deep,
      grain: mix(colour, "#16130f", 0.2),
      grainShade: mix(colour, "#16130f", 0.5),
      ring: deep,
      bevel: mix(colour, "#ffffff", 0.5),
    };
    woods.set(colour, w);
  }
  return w;
}

const near = (it: Record<string, any>, k: Record<string, any>) =>
  Math.hypot(it.x - k.x, it.y - k.y) < 0.02;

// race: this match's Race.
export function makeField(
  race: Race,
  { reduced = false }: { reduced?: boolean } = {},
) {
  const from = new Map<any, any>(); // a kubb's id -> the lane it came from, kept while it flies off
  const landed = new Map<any, any>(); // id@at -> when (performance.now()) it began to fall here
  let cracks: any = null;
  let crackedAt = -1e9;
  let show: any = null; // the field cracking (race.ts cracking)
  let list: any[] = [];
  let side = race.side;

  // What a kubb of the field is doing now: 0 not here yet, 1 down, between: falling.
  function fall(k: Record<string, any>, now: number, t: number) {
    const key = `${k.id}@${k.at}`;
    let at = landed.get(key);
    if (at == null) {
      // (nor one that lands after a crack, until the crack has been seen)
      if (t < k.at || show) return 0;
      // one that landed long since (a page opened part way) is simply there
      at = t - k.at > 1500 ? -1e9 : now;
      landed.set(key, at);
    }
    return Math.min(1, Math.max(1e-3, (now - at) / tune.drop));
  }

  function see() {
    // another lane is watched: nothing of the last one's stands here
    if (side !== race.side) {
      side = race.side;
      from.clear();
      landed.clear();
      cracks = null;
      crackedAt = -1e9;
    }
    const lane = race.view?.many ? race.mine : null;
    list = lane?.field ?? [];
    for (const k of list) if (k.from) from.set(k.id, k.from);
    // your own crack is told with the baton's result, once what landed is down
    const told = lane ? race.seen()?.lanes?.[race.side] : null;
    show = race.cracking();
    const n = show?.stage === 0 ? show.cracks : (told?.cracks ?? 0);
    if (cracks != null && n > cracks) crackedAt = performance.now();
    cracks = n;
    return lane;
  }

  // The lane a watcher sees, its throws flown as the pitches beside have them (rivals.ts at).
  function watched(items: any, now: number | undefined) {
    return (race.piecesAt(race.side, now) ?? items ?? []).map(
      (it: Record<string, any>) => {
        if (it.kind !== "kubb" || !it.owner) return it;
        const colour = race.colour(it.owner);
        const painted: Record<string, any> = {
          ...it,
          wood: woodOf(colour),
          fill: colour,
        };
        if (!it.toppled && list.some((f) => f.id === it.id))
          painted.sent = {
            e: 1,
            tag: tagOf(race.view.lanes[it.owner], it.owner),
            colour,
          };
        return painted;
      },
    );
  }

  return {
    // The pieces as this game shows them: a sent kubb in its sender's colour, in the air
    // until it lands. (world.ts `pieces`; the small map's too.)
    pieces(items: Record<string, any>[]) {
      // (King Race has a lane to watch too, and nothing sent)
      if (!race?.view?.many && !race?.watch) return items;
      see();
      const now = performance.now();
      if (race.watch) return watched(items, now);
      const t = race.race();
      const out: any[] = [];
      for (const it of items ?? []) {
        const L = it.kind === "kubb" ? from.get(it.id) : null;
        if (!L) {
          out.push(it);
          continue;
        }
        const colour = race.colour(L);
        const painted: Record<string, any> = {
          ...it,
          wood: woodOf(colour),
          fill: colour,
        };
        const k =
          !it.toppled && list.find((f) => f.id === it.id && near(it, f));
        if (k) {
          const e = fall(k, now, t);
          if (e === 0) continue;
          if (e < 1 && !reduced)
            painted.z = (it.z ?? 0.075) + tune.from * (1 - e * e);
          painted.sent = { e, tag: tagOf(race.view.lanes[L], L), colour };
        }
        out.push(painted);
      }
      // the field as it was over full, standing until it is swept
      for (const k of show?.field ?? []) {
        if (k.x == null) continue; // (where it landed was not said)
        const e = k.new ? Math.min(1, Math.max(1e-3, show.age / tune.drop)) : 1;
        const colour = race.colour(k.from);
        out.push({
          id: `cracked-${k.id}`,
          kind: "kubb",
          team: "A",
          x: k.x,
          y: k.y,
          z: 0.075 + (reduced ? 0 : tune.from * (1 - e * e)),
          qw: 1,
          qx: 0,
          qy: 0,
          qz: 0,
          wood: woodOf(colour),
          fill: colour,
          sent: { e, tag: tagOf(race.view.lanes[k.from], k.from), colour },
        });
      }
      return out;
    },

    // Under the pieces: how full the field is, the cracks in it, a ring where one lands.
    ground(ctx: Ctx, cam: Camera, kx: number, B: Edges, turned: boolean) {
      const lane = race?.view?.many ? race.mine : null;
      if (!lane) return;
      const now = performance.now();
      // (as it is told: the baton in the air has changed nothing yet)
      const f = fieldOf(race.view, race.seen()?.lanes?.[race.side] ?? lane);
      if (show) f.n = show.field.length;
      const Y = (y: number) => (turned ? 8 - y : y);
      const X = (x: number) => (turned ? -x : x);
      const flash = Math.max(0, 1 - (now - crackedAt) / tune.flash);
      const left = f.max - f.n;
      const alpha = flash
        ? 0.55 * flash
        : left <= 0
          ? 0.42
          : left === 1
            ? 0.2
            : 0;
      if (alpha > 0) {
        ctx.globalAlpha = alpha;
        groundRect(
          ctx,
          cam,
          -2.5,
          Math.min(Y(4), Y(8)),
          2.5,
          Math.max(Y(4), Y(8)),
          flash || left <= 0 ? "#d8321f" : "#f2a51a",
        );
        ctx.globalAlpha = 1;
      }
      // full: ruled off in red too, so it is not told by a tint alone
      if (left <= 0) {
        const [a, b] = [Y(4), Y(8)];
        groundLines(
          ctx,
          cam,
          [
            [-2.5, a, 2.5, a],
            [2.5, a, 2.5, b],
            [2.5, b, -2.5, b],
            [-2.5, b, -2.5, a],
          ],
          "#d8321f",
          5 / kx,
        );
      }
      for (let i = 0; i < (cracks ?? 0) && i < CRACKS.length; i++) {
        const segs = CRACKS[i].map(([a, b, c, d]) => [X(a), Y(b), X(c), Y(d)]);
        groundLines(ctx, cam, segs, "#2c3a22", 4 / kx);
        groundLines(ctx, cam, segs, "#120f0b", 2 / kx);
      }
      for (const k of lane.field ?? []) {
        const at = landed.get(`${k.id}@${k.at}`);
        const since = at == null ? -1 : now - at - tune.drop;
        if (since < 0 || since > tune.ring) continue;
        const p = since / tune.ring;
        const colour = race.colour(k.from);
        const r = reduced ? 0.35 : 0.12 + 0.5 * p;
        const ring: any[] = [];
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          const b = ((i + 1) / 20) * Math.PI * 2;
          ring.push([
            X(k.x) + r * Math.cos(a),
            Y(k.y) + r * Math.sin(a),
            X(k.x) + r * Math.cos(b),
            Y(k.y) + r * Math.sin(b),
          ]);
        }
        ctx.globalAlpha = 1 - p;
        groundLines(ctx, cam, ring, colour, 4 / kx);
        ctx.globalAlpha = 1;
      }
    },

    // Over the pieces: the sender's number on a small plate above each, clear of the kubbs
    // and of each other (sent kubbs land close together): one with no room over its own kubb
    // goes higher, on a stem down to it.
    tags(ctx: Ctx, cam: Camera, kx: number, items: Item[]) {
      const kubbs: any[] = [];
      for (const it of items ?? []) {
        if (it.kind !== "kubb" || it.toppled) continue;
        const top = project(cam, it.x, it.y, (it.z ?? 0.075) + 0.08);
        const foot = project(cam, it.x, it.y, (it.z ?? 0.075) - 0.075);
        if (!top || !foot) continue;
        const s = cam.f / top[2];
        kubbs.push({ it, x: top[0], y: top[1], foot: foot[1], s });
      }
      const tags: any[] = [];
      for (const k of kubbs) {
        const { sent } = k.it;
        if (!sent) continue;
        const size = Math.max(12 / kx, Math.min(22 / kx, 0.12 * k.s));
        ctx.font = `900 ${size}px "Londrina Solid", sans-serif`;
        const w = Math.max(
          size * 1.15,
          ctx.measureText(sent.tag).width + 6 / kx,
        );
        tags.push({ ...k, sent, size, w: w + 4 / kx, h: size * 1.12 + 4 / kx });
      }
      const bodies = kubbs.map((k) => ({
        it: k.it,
        x0: k.x - 0.035 * k.s,
        x1: k.x + 0.035 * k.s,
        y0: k.y,
        y1: k.foot,
      }));
      const laid = layTags(tags, bodies, 2 / kx);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (const t of laid) {
        if (t.top - t.y < 6 / kx + t.h / 2) continue;
        ctx.beginPath();
        ctx.moveTo(t.x, t.top);
        ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4 / kx;
        ctx.stroke();
        ctx.strokeStyle = t.sent.colour;
        ctx.lineWidth = 2 / kx;
        ctx.stroke();
      }
      for (const { x, y, w, h, size, sent } of laid) {
        const b = 2 / kx;
        ctx.font = `900 ${size}px "Londrina Solid", sans-serif`;
        ctx.fillStyle = INK;
        ctx.fillRect(x - w / 2, y - h / 2, w, h);
        ctx.fillStyle = sent.colour;
        ctx.fillRect(x - w / 2 + b, y - h / 2 + b, w - 2 * b, h - 2 * b);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3 / kx;
        ctx.strokeText(sent.tag, x, y + size * 0.04);
        ctx.fillStyle = "#fff";
        ctx.fillText(sent.tag, x, y + size * 0.04);
      }
    },
  };
}

// Where each number goes: { x, y } its middle, over its kubb (x, y the kubb's top), moved up
// past any standing kubb (`bodies`) and any number already laid. The farthest first: it is
// highest on the screen, so the nearer ones go over it. Screen units, `gap` between two.
export function layTags(
  tags: Record<string, any>[],
  bodies: Record<string, any>[],
  gap: number,
) {
  const laid: any[] = [];
  const order = [...tags].sort(
    (a, b) => b.it.y - a.it.y || (a.it.id < b.it.id ? -1 : 1),
  );
  for (const t of order) {
    const boxes = [
      ...bodies.filter((b: Record<string, any>) => b.it !== t.it),
      ...laid.map((l) => ({
        x0: l.x - l.w / 2,
        x1: l.x + l.w / 2,
        y0: l.y - l.h / 2,
        y1: l.y + l.h / 2,
      })),
    ].filter((b) => b.x0 < t.x + t.w / 2 + gap && b.x1 > t.x - t.w / 2 - gap);
    let bottom = t.y - gap;
    for (let again = true; again;) {
      again = false;
      for (const b of boxes)
        if (b.y0 < bottom + gap && b.y1 > bottom - t.h - gap) {
          bottom = b.y0 - gap - 1e-6;
          again = true;
        }
    }
    laid.push({ ...t, top: t.y, y: bottom - t.h / 2 });
  }
  return laid;
}

// The cracks across the field, one for each taken (m, the lane's frame).
const jag = (pts: number[][]) =>
  pts.slice(1).map((p: number[], i: number) => [...pts[i], ...p]);
const CRACKS = [
  [
    ...jag([
      [-2.5, 5.2],
      [-1.9, 5.5],
      [-1.5, 5.1],
      [-0.8, 5.6],
      [-0.3, 5.3],
      [0.3, 5.9],
    ]),
    ...jag([
      [-0.8, 5.6],
      [-0.9, 6.1],
      [-0.5, 6.4],
    ]),
  ],
  [
    ...jag([
      [2.5, 6.9],
      [1.9, 6.5],
      [1.4, 6.9],
      [0.8, 6.3],
      [0.2, 6.7],
      [-0.6, 6.3],
    ]),
    ...jag([
      [1.4, 6.9],
      [1.2, 7.4],
      [1.6, 7.8],
    ]),
  ],
  [
    ...jag([
      [-2.5, 7.4],
      [-1.7, 7],
      [-1.1, 7.5],
      [-0.2, 7.1],
      [0.6, 7.6],
    ]),
    ...jag([
      [2.5, 4.9],
      [1.7, 5.3],
      [1.1, 4.8],
      [0.5, 5.2],
    ]),
  ],
];
