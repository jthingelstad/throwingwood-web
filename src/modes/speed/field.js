// The second game's field on your pitch: every kubb sent to you stands there in its sender's
// colour with the sender's number over it, drops in where it lands, and the ground says how
// full it is and carries a crack for each one you have. The engine's lane says which kubbs
// they are (`field`: { id, from, at, x, y }); this draws them, and moves nothing it counts.
import { project } from "../../render/camera.js";
import { groundLines, groundRect } from "../../render/scenery.js";
import { INK } from "../../render/palette.js";
import { colourOf, fieldOf, tagOf } from "./many-view.js";

export const tune = {
  drop: 420, // ms a kubb falls
  from: 2.4, // m, the height it falls from
  ring: 650, // ms the ring round it lasts once it is down
  flash: 700, // ms the field flashes as it cracks
};

const mix = (hex, to, t) => {
  const at = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  const c = [0, 1, 2].map((i) =>
    Math.round(at(hex, i) + (at(to, i) - at(hex, i)) * t),
  );
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
};

// A whole kubb painted in a colour: the wood's tones (world.js DAY_PAINT.wood).
const woods = new Map();
export function woodOf(colour) {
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

const near = (it, k) => Math.hypot(it.x - k.x, it.y - k.y) < 0.02;

// race: this match's Race.
export function makeField(race, { reduced = false } = {}) {
  const from = new Map(); // a kubb's id -> the lane it came from, kept while it flies off
  const landed = new Map(); // id@at -> when (performance.now()) it began to fall here
  let cracks = null;
  let crackedAt = -1e9;
  let list = [];

  // What a kubb of the field is doing now: 0 not here yet, 1 down, between: falling.
  function fall(k, now, t) {
    const key = `${k.id}@${k.at}`;
    let at = landed.get(key);
    if (at == null) {
      if (t < k.at) return 0;
      // one that landed long since (a page opened part way) is simply there
      at = t - k.at > 1500 ? -1e9 : now;
      landed.set(key, at);
    }
    return Math.min(1, Math.max(1e-3, (now - at) / tune.drop));
  }

  function see() {
    const lane = race.view?.many ? race.mine : null;
    list = lane?.field ?? [];
    for (const k of list) if (k.from) from.set(k.id, k.from);
    const n = lane?.cracks ?? 0;
    if (cracks != null && n > cracks) crackedAt = performance.now();
    cracks = n;
    return lane;
  }

  return {
    // The pieces as this game shows them: a sent kubb in its sender's colour, in the air
    // until it lands. (world.js `pieces`; the small map's too.)
    pieces(items) {
      if (!race?.view?.many) return items;
      see();
      const now = performance.now();
      const t = race.race();
      const out = [];
      for (const it of items ?? []) {
        const L = it.kind === "kubb" ? from.get(it.id) : null;
        if (!L) {
          out.push(it);
          continue;
        }
        const colour = colourOf(race.view, L, race.side);
        const painted = { ...it, wood: woodOf(colour), fill: colour };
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
      return out;
    },

    // Under the pieces: how full the field is, the cracks in it, a ring where one lands.
    ground(ctx, cam, kx, B, turned) {
      const lane = race?.view?.many ? race.mine : null;
      if (!lane) return;
      const now = performance.now();
      const f = fieldOf(race.view, lane);
      const Y = (y) => (turned ? 8 - y : y);
      const X = (x) => (turned ? -x : x);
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
      for (let i = 0; i < (lane.cracks ?? 0) && i < CRACKS.length; i++) {
        const segs = CRACKS[i].map(([a, b, c, d]) => [X(a), Y(b), X(c), Y(d)]);
        groundLines(ctx, cam, segs, "#2c3a22", 4 / kx);
        groundLines(ctx, cam, segs, "#120f0b", 2 / kx);
      }
      for (const k of lane.field ?? []) {
        const at = landed.get(`${k.id}@${k.at}`);
        const since = at == null ? -1 : now - at - tune.drop;
        if (since < 0 || since > tune.ring) continue;
        const p = since / tune.ring;
        const colour = colourOf(race.view, k.from, race.side);
        const r = reduced ? 0.35 : 0.12 + 0.5 * p;
        const ring = [];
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

    // Over the pieces: the sender's number on a small plate above each.
    tags(ctx, cam, kx, items) {
      for (const it of items ?? []) {
        if (!it.sent) continue;
        const p = project(cam, it.x, it.y, (it.z ?? 0.075) + 0.13);
        if (!p) continue;
        const s = cam.f / p[2];
        const size = Math.max(12 / kx, Math.min(22 / kx, 0.12 * s));
        ctx.font = `900 ${size}px "Londrina Solid", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const w = Math.max(
          size * 1.15,
          ctx.measureText(it.sent.tag).width + 6 / kx,
        );
        const h = size * 1.12;
        const y = p[1] - h / 2;
        ctx.fillStyle = INK;
        ctx.fillRect(
          p[0] - w / 2 - 2 / kx,
          y - h / 2 - 2 / kx,
          w + 4 / kx,
          h + 4 / kx,
        );
        ctx.fillStyle = it.sent.colour;
        ctx.fillRect(p[0] - w / 2, y - h / 2, w, h);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3 / kx;
        ctx.lineJoin = "round";
        ctx.strokeText(it.sent.tag, p[0], y + size * 0.04);
        ctx.fillStyle = "#fff";
        ctx.fillText(it.sent.tag, p[0], y + size * 0.04);
      }
    },
  };
}

// The cracks across the field, one for each taken (m, the lane's frame).
const jag = (pts) => pts.slice(1).map((p, i) => [...pts[i], ...p]);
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
