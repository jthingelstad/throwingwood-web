// The hand is the 4.x throw. The older practice trial shares the drawing.
// The same arm angles as the bar (render/throw-hud.ts), drawn as the swing itself: a hand
// holding the baton (or the kubb) hangs from a shoulder nobody sees, swings back to the
// white stripes and forward to the gold. The marks stand at the tip, so the hand never
// covers them, and a thin line from the tip says exactly where it is.
import type { Ctx } from "./types.ts";
import type { Layout } from "../game/types.ts";
import { phrase } from "../game/translate.ts";
import { FONT, WOOD } from "./palette.ts";
import { hudTune } from "./throw-hud.ts";

export const handTune = {
  tip: 138, // px from the shoulder to the tip, at full size
  hand: 54, // px from the shoulder to the grip
  band: 30, // px: the marks' depth, out from the tip
  gap: 5,
  top: 0.3, // the swing's top, no higher than this much of the pitch
  ease: 0.18, // s: from its size at rest to its full size
  rest: 0.72, // its size while the throw is aimed
  restAlpha: 0.8,
  hold: 2600, // ms a let-down swing stays, frozen where it was missed
  ink: "#17140f",
  skin: "#f3c79c",
  skinShade: "#dba377",
  wood: "#e6bd80",
  woodShade: "#c5935a",
  sleeve: "#f2b705",
  sleeveShade: "#d39a00",
  good: "#3fae4a",
  bad: "#e0402b",
};

const RAD = Math.PI / 180;

// Where the swing stands on a screen laid out by layout.ts (L). Upright: the middle of the
// pitch, over the controls. Wide: beside the pitch, over the THROW button in the rail at the
// meter's edge, a little wider than the rail where the grass has the room.
export function handBox(L: Layout, lesson = false) {
  const t = handTune;
  const reach = t.tip + t.gap + t.band;
  const s = L.safe;
  if (L.rail) {
    const floor = L.hint!.y - 12;
    const half = Math.min(L.rail.width * 0.66, (floor - s.top - 8) / 2);
    const k = Math.min(1.25, half / reach);
    const r = reach * k;
    const x = L.meterSide === "left" ? s.left + 10 + r : L.W - s.right - 10 - r;
    return { x, y: floor - r, k, reach: r };
  }
  const p = L.pitch;
  // A short upright lesson aims at a much nearer kubb than the baseline.
  // Keep the whole stroke between its cue and its target, even at full reach.
  if (lesson && L.H <= 680 && L.H > L.W) {
    const r = 0.13 * L.H;
    return { x: (p.x0 + p.x1) / 2, y: 0.45 * L.H, k: r / reach, reach: r };
  }
  const floor = Math.min(p.y1, L.tray?.y ?? p.y1) - 8;
  const room = Math.max(120, floor - Math.max(s.top, floor * t.top));
  const k = Math.min(1.25, ((p.x1 - p.x0) / 2 - 8) / reach, room / (2 * reach));
  return {
    x: (p.x0 + p.x1) / 2,
    y: floor - reach * k - 6,
    k,
    reach: reach * k,
  };
}

// A point `r` px (at full size) from the shoulder at arm angle `a`: 0 hangs down, back is
// to the left, forward to the right.
export const handAt = (b: Record<string, any>, a: number, r: number) => [
  b.x + Math.sin(a * RAD) * r * b.k,
  b.y + Math.cos(a * RAD) * r * b.k,
];

const canvasAngle = (a: number) => (90 - a) * RAD;

// What a tap was worth against its band.
export const inBand = (v: number, lo: number, hi: number) => v >= lo && v <= hi;

// st: the dial's state (game.ts timedDial), with `live` (a swing is on), `miss`
// ("power", "release", "soon": where a let-down swing was missed), `thrown` (s since the
// release tap), `kubb` (a kubb is thrown). mono: Black & White.
export function drawThrowHand(
  ctx: Ctx,
  box: Record<string, any>,
  st: Record<string, any>,
  { alpha = 1, mono = false }: { alpha?: number; mono?: boolean } = {},
) {
  const t = handTune;
  const swinging = st.live || st.miss || st.thrown != null;
  const b = box;
  const ink = mono ? "#000000" : t.ink;
  const px = (v: number) => v * b.k;
  const arm = st.arm ?? 0;
  const mark = t.tip + t.gap + t.band / 2;
  ctx.save();
  ctx.lineJoin = "round";
  const arc = (
    r: number,
    a1: number,
    a2: number,
    width: number,
    color: string | CanvasGradient | CanvasPattern,
    a: number,
  ) => {
    if (st.layer && st.thrown != null) return;
    ctx.globalAlpha = a;
    ctx.lineCap = "butt";
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(b.x, b.y, px(r), canvasAngle(a2), canvasAngle(a1));
    ctx.stroke();
  };
  const word = (
    text: string,
    [x, y]: any[],
    size: number,
    fill = "#ffffff",
  ) => {
    ctx.globalAlpha = alpha;
    ctx.font = `${size}px ${FONT.display}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 5;
    ctx.strokeStyle = ink;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
  };
  // the path the tip takes
  const back = st.powerHi != null ? Math.min(178, st.powerHi + 22) : 150;
  const front = Math.min(120, (st.releaseHi ?? 70) + 25);
  arc(mark, -back, front, px(9), ink, alpha * (mono ? 1 : 0.25));
  arc(mark, -back, front, px(5), "#ffffff", alpha * (mono ? 1 : 0.6));
  const zone = (lo: number, hi: number, color: string, hot: any) => {
    const edge = 3 / px(mark) / RAD;
    const depth = px(t.band) + (hot ? 8 : 0);
    arc(mark, lo - edge, hi + edge, depth + 6, ink, alpha);
    arc(mark, lo, hi, depth, color, alpha);
  };
  const forward = st.phase === "swinging";
  if (st.powerLo != null) {
    const hot = st.live && !forward;
    zone(-st.powerHi, -st.powerLo, "#ffffff", hot);
    // its stripes, so it is not told from the gold by colour alone
    const n = Math.max(1, Math.round((st.powerHi - st.powerLo) / 4));
    for (let i = 1; i < n; i++) {
      const a = -st.powerLo - ((st.powerHi - st.powerLo) * i) / n;
      const p = handAt(b, a, t.tip + t.gap);
      const q = handAt(b, a, t.tip + t.gap + t.band);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(...(p as [number, number]));
      ctx.lineTo(...(q as [number, number]));
      ctx.stroke();
    }
  }
  if (st.releaseLo != null)
    zone(
      st.releaseLo,
      st.releaseHi,
      mono ? "#ffffff" : hudTune.release,
      st.live && forward,
    );
  // the hand, and what it holds until it lets go
  const flown = st.thrown != null;
  const swing = flown
    ? arm + (Math.max(arm, 105) - arm) * (1 - Math.exp(-st.thrown * 7))
    : arm;
  const [hx, hy] = handAt(b, swing, t.hand);
  ctx.globalAlpha = swinging ? alpha : 1; // solid at rest, so nothing shows through it
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-swing * RAD);
  ctx.scale(b.k * 0.96, b.k * 0.96);
  const opts = { ink, mono, held: flown ? null : st.kubb ? "kubb" : "baton" };
  if (st.layer) glassGrip(ctx, st, opts, swing);
  else grip(ctx, opts);
  ctx.restore();
  if (st.layer && flown) {
    ctx.restore();
    return;
  }
  // where the tip is, exactly
  if (swinging && !flown) {
    const p = handAt(b, arm, t.tip - 6);
    const q = handAt(b, arm, t.tip + t.gap + t.band + 5);
    for (const [w, c] of [
      [6, ink],
      [2.5, "#ffffff"],
    ] as [number, string][]) {
      ctx.lineCap = "round";
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(...(p as [number, number]));
      ctx.lineTo(...(q as [number, number]));
      ctx.stroke();
    }
  }
  // where each tap fell: a tick in its mark, or a cross
  const dot = (a: number, ok: boolean) => {
    const [x, y] = handAt(b, a, mark);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, 7);
    ctx.fillStyle = mono ? (ok ? "#ffffff" : "#000000") : ok ? t.good : t.bad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = mono && ok ? "#000000" : "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, 7);
    ctx.stroke();
    ctx.beginPath();
    if (ok) {
      ctx.moveTo(x - 5, y);
      ctx.lineTo(x - 1, y + 4);
      ctx.lineTo(x + 5, y - 4);
    } else {
      ctx.moveTo(x - 4, y - 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.moveTo(x + 4, y - 4);
      ctx.lineTo(x - 4, y + 4);
    }
    ctx.stroke();
  };
  if (
    st.powerLo != null &&
    st.back &&
    (forward || flown) &&
    st.miss !== "power"
  )
    dot(-st.back, inBand(st.back, st.powerLo, st.powerHi));
  if (flown && st.releaseLo != null)
    dot(arm, inBand(arm, st.releaseLo, st.releaseHi));
  if (st.miss) dot(arm, false);
  // the marks' names, inside the path, the next one larger
  const name = (text: any, a: number, on: boolean) =>
    word(
      text,
      handAt(b, a, t.tip - (on ? 34 : 30)),
      Math.max(14, px(on ? 25 : 19)),
    );
  const next = !swinging || st.miss ? null : forward ? "release" : "power";
  if (
    !flown &&
    st.powerLo != null &&
    next !== "release" &&
    !(st.layer && b.k < 0.95)
  )
    name(
      st.words?.("power") ?? phrase("POWER"),
      -(st.powerLo + st.powerHi) / 2 - 27,
      next === "power",
    );
  if (!flown && st.releaseLo != null && !(st.layer && b.k < 0.95))
    name(
      st.words?.("release") ?? phrase("RELEASE"),
      (st.releaseLo + st.releaseHi) / 2 + (st.layer ? 35 : 24),
      next === "release",
    );
  // what happened, in words, over the swing
  const said = st.words ? null : handWords(st);
  if (said) {
    const size = Math.max(17, Math.min(25, px(25)));
    // on the side of the shoulder the hand is not
    const y = b.y + px(Math.abs(swing) > 90 ? 48 : -62);
    word(said[0], [b.x, y], size * 1.2);
    if (said[1]) word(said[1], [b.x, y + size * 1.35], size * 0.82);
  }
  ctx.restore();
}

// What a let-down swing was, and what to do about it; the timing of a throw made.
export function handWords(st: Record<string, any>) {
  if (st.miss === "power")
    return [phrase("NO POWER TAP"), phrase("TAP AT THE WHITE")];
  if (st.miss === "release")
    return [phrase("NO RELEASE TAP"), phrase("TAP AT THE GOLD")];
  if (st.miss === "soon")
    return [phrase("TAPPED TOO SOON"), phrase("WAIT FOR THE GOLD")];
  if (st.miss === "start")
    return [phrase("TAPPED TOO SOON"), phrase("WAIT FOR THE WHITE")];
  if (st.thrown == null || st.releaseLo == null) return null;
  const power =
    st.powerLo == null || inBand(st.back, st.powerLo, st.powerHi)
      ? null
      : st.back < st.powerLo
        ? phrase("POWER TOO SOON: SHORT")
        : phrase("POWER TOO LATE: LONG");
  const release = inBand(st.arm, st.releaseLo, st.releaseHi)
    ? null
    : st.arm < st.releaseLo
      ? phrase("RELEASE TOO SOON: RIGHT")
      : phrase("RELEASE TOO LATE: LEFT");
  if (!power && !release) return [phrase("GOOD THROW")];
  return power && release ? [power, release] : [power ?? release];
}

// Paint the whole grip before blending it over the pitch. Otherwise each
// overlapping finger, outline and shadow would make the target more opaque.
// Only a palm-sized surface is repainted, never a second full-size pitch.
function glassGrip(
  ctx: Ctx,
  st: Record<string, any>,
  opts: Record<string, any>,
  angle: any,
) {
  const layer = st.layer;
  const c = layer.getContext("2d");
  c.setTransform(3, 0, 0, 3, 120, 240);
  c.clearRect(-40, -80, 80, 180);
  const open = Math.min(1, (st.thrown ?? 0) * 9);
  grip(c, { ...opts, depth: true, angle, open });
  ctx.globalAlpha *= 0.68;
  ctx.drawImage(layer, -40, -80, 80, 180);
}

// Project an inclined cylinder or squared post along the grip. The end
// tilts toward us through the swing, keeping its far edge at the cursor.
// Use the same birch highlights, grain and hard shadows as the pitch.
function heldWood(
  ctx: Ctx,
  kubb: boolean,
  angle: number,
  ink: string | CanvasGradient | CanvasPattern,
) {
  const tilt = (16 + 8 * Math.cos(angle * RAD)) * RAD;
  const w = kubb ? 15 : 9;
  const d = w * Math.sin(tilt);
  const y = 87 - d;
  const light = Math.cos((angle - 35) * RAD);
  const fill = (
    path: any,
    color: string | CanvasGradient | CanvasPattern,
    edge = 0,
  ) => {
    const p = new Path2D(path);
    ctx.fillStyle = color;
    ctx.fill(p);
    if (edge) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = edge;
      ctx.stroke(p);
    }
  };
  if (kubb) {
    const x = 7 + 3 * Math.sin(angle * RAD);
    fill(`M-18 0H18V${y}L${x} 87L-18 ${y}Z`, WOOD.light, 3);
    fill(`M${x} 0H17V${y}L${x} 86Z`, WOOD.shade);
    fill(`M-17 ${y}L${-x} ${y - d}L17 ${y}L${x} 86Z`, WOOD.end, 1.5);
    fill(`M${x - 2} 34h2v${y - 36}h-2Z`, WOOD.bevel);
  } else {
    const side = ctx.createLinearGradient(-w, 0, w, 0);
    side.addColorStop(0, WOOD.shade);
    side.addColorStop(0.4 - light * 0.24, WOOD.top);
    side.addColorStop(0.57 - light * 0.23, WOOD.light);
    side.addColorStop(1, WOOD.endShade);
    fill(`M-9 0H9V${y}A9 ${d} 0 0 1 -9 ${y}Z`, side, 3);
    fill("M-5 39Q-2 48 -5 69Q-4 52 -5 39M3 46Q6 62 3 76Q4 65 3 46", WOOD.grain);
    ctx.beginPath();
    ctx.ellipse(0, y, 8.6, d, 0, 0, 2 * Math.PI);
    ctx.fillStyle = WOOD.end;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-1, y, 4, d * 0.45, 0, 0, 2 * Math.PI);
    ctx.strokeStyle = WOOD.ring;
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(70,36,10,.24)";
  ctx.fillRect(kubb ? -16 : -8, 28, kubb ? 32 : 16, 10);
}

// The forearm and the fist hanging down, the wrist at 0,0, round a baton or a kubb: the palm
// behind it, four fingers across it and the thumb over them. Every part is solid, each in a
// light and a shaded tone as the game's own pieces are. Exported for its picture.
export function grip(
  ctx: Ctx,
  {
    ink,
    mono,
    held,
    depth = false,
    angle = 0,
    open = 0,
  }: {
    ink?: any;
    mono?: any;
    held?: any;
    depth?: boolean;
    angle?: number;
    open?: number;
  },
) {
  const t = handTune;
  const tone = (c: any) => (mono ? "#ffffff" : c);
  const part = (
    d: any,
    color: string,
    {
      width = 3,
      shade = null,
      by = null,
    }: { width?: number; shade?: any; by?: any } = {},
  ) => {
    const path = new Path2D(d);
    if (depth && !mono && (color === t.skin || color === t.sleeve)) {
      const light = ctx.createLinearGradient(-18, -8, 20, 7);
      const sleeve = color === t.sleeve;
      light.addColorStop(0, sleeve ? "#ffdd75" : "#ffdfb8");
      light.addColorStop(0.48, color);
      light.addColorStop(1, sleeve ? t.sleeveShade : t.skinShade);
      ctx.fillStyle = light;
    } else ctx.fillStyle = tone(color);
    ctx.fill(path);
    if (shade && !mono) {
      ctx.save();
      ctx.clip(path);
      ctx.fillStyle = shade;
      ctx.fill(new Path2D(by));
      ctx.restore();
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = ink;
    ctx.stroke(path);
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // the forearm, and the wrist into the back of the hand
  part(
    "M-13 -62C-12 -44 -10 -34 -10 -24C-15 -18 -20 -10 -20 2L-19 26C-18 34 -10 37 -2 36L12 34C18 32 20 24 20 14L20 -4C20 -14 14 -20 11 -26C11 -36 13 -46 14 -62Z",
    t.skin,
    {
      shade: t.skinShade,
      by: "M4 -64H24V40H8C12 20 10 0 6 -14C2 -26 5 -44 4 -64Z",
    },
  );
  // what it holds, against the palm
  if (held && depth && !mono) heldWood(ctx, held === "kubb", angle, ink);
  else if (held === "kubb") {
    part("M-16 0H16V76H-16Z", t.wood, {
      shade: t.woodShade,
      by: "M8 -2H19V78H8Z",
    });
  } else if (held) {
    part("M-9 0H9V81C9 90 -9 90 -9 81Z", t.wood, {
      shade: t.woodShade,
      by: "M3 -2H12V92H3Z",
    });
  }
  // four fingers from the knuckles at the back, their tips toward the front
  const w = held === "kubb" ? 4 : 0;
  for (const [y, l, r] of [
    [27, -17, 9],
    [16.5, -20, 12],
    [6, -21.5, 13],
    [-4.5, -20, 11],
  ]) {
    const a = l - w / 2;
    const b = r + w + open * (12 + (27 - y) / 5);
    ctx.save();
    ctx.translate(a, y);
    ctx.rotate(open * (y - 11) * 0.009);
    ctx.translate(-a, -y);
    const h = 5.6;
    part(
      `M${a + h} ${y - h}H${b - h}A${h} ${h} 0 0 1 ${b - h} ${y + h}H${a + h}A${h} ${h} 0 0 1 ${a + h} ${y - h}Z`,
      t.skin,
      {
        width: 2.4,
        shade: t.skinShade,
        by: `M${a - 2} ${y + 2.6}H${b + 2}V${y + 8}H${a - 2}Z`,
      },
    );
    ctx.restore();
  }
  // the thumb, from the wrist over the first two fingers
  ctx.save();
  ctx.translate(11, -17);
  ctx.rotate(-open * 1.1);
  ctx.translate(-11, 17);
  part(
    "M13 -23C20 -17 22 -8 18 -1C15 5 9 9 3 8C-2 7 -2 0 3 -1C7 -2 8 -5 6 -9C5 -14 7 -20 13 -23Z",
    t.skin,
    { width: 2.6, shade: t.skinShade, by: "M22 -20C20 -4 12 2 0 4V14H26V-20Z" },
  );
  ctx.restore();
  // the sleeve, pushed up the arm, with its cuff
  part("M-18 -56C-20 -78 21 -78 19 -56L17 -36H-16Z", t.sleeve, {
    shade: t.sleeveShade,
    by: "M7 -84H24V-32H8Z",
  });
  part("M-18 -44C-6 -40 8 -40 19 -44L18 -33C8 -29 -6 -29 -17 -33Z", t.sleeve, {
    width: 2.6,
  });
}
