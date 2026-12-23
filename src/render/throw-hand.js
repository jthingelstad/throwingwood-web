// The throw drawn as a hand: a trial, off unless a device asks for it with ?throw=hand (main.js).
// The same arm angles as the bar (render/throw-hud.js), drawn as the swing itself: a hand
// holding the baton (or the kubb) hangs from a shoulder nobody sees, swings back to the
// white stripes and forward to the gold. The marks stand at the tip, so the hand never
// covers them, and a thin line from the tip says exactly where it is.
import { FONT } from "./palette.js";
import { hudTune } from "./throw-hud.js";

export const handTune = {
  tip: 138, // px from the shoulder to the tip, at full size
  hand: 58, // px from the shoulder to the grip
  band: 30, // px: the marks' depth, out from the tip
  gap: 5,
  top: 0.3, // the swing's top, no higher than this much of the pitch
  ease: 0.18, // s: from its size at rest to its full size
  rest: 0.72, // its size while the throw is aimed
  restAlpha: 0.8,
  hold: 2600, // ms a let-down swing stays, frozen where it was missed
  ink: "#17140f",
  skin: "#f0c49a",
  sleeve: "#f2b705",
  good: "#3fae4a",
  bad: "#e0402b",
};

const RAD = Math.PI / 180;

// Where the swing stands: the middle of the pitch, over the controls. pitch: layout.js
// L.pitch; floor: the y the lowest mark stays above.
export function handBox({ pitch, top = 0, floor }) {
  const t = handTune;
  const w = pitch.x1 - pitch.x0;
  const reach = t.tip + t.gap + t.band;
  const room = Math.max(120, floor - Math.max(top, floor * t.top));
  const k = Math.min(1.25, (w / 2 - 8) / reach, room / (2 * reach));
  return {
    x: (pitch.x0 + pitch.x1) / 2,
    y: floor - reach * k - 6,
    k,
    reach: reach * k,
  };
}

// A point `r` px (at full size) from the shoulder at arm angle `a`: 0 hangs down, back is
// to the left, forward to the right.
export const handAt = (b, a, r) => [
  b.x + Math.sin(a * RAD) * r * b.k,
  b.y + Math.cos(a * RAD) * r * b.k,
];

const canvasAngle = (a) => (90 - a) * RAD;

// What a tap was worth against its band.
export const inBand = (v, lo, hi) => v >= lo && v <= hi;

// st: the dial's state (game.js timedDial), with `live` (a swing is on), `miss`
// ("power", "release", "soon": where a let-down swing was missed), `thrown` (s since the
// release tap), `kubb` (a kubb is thrown). mono: Black & White.
export function drawThrowHand(ctx, box, st, { alpha = 1, mono = false } = {}) {
  const t = handTune;
  const swinging = st.live || st.miss || st.thrown != null;
  const b = box;
  const ink = mono ? "#000000" : t.ink;
  const px = (v) => v * b.k;
  const arm = st.arm ?? 0;
  const mark = t.tip + t.gap + t.band / 2;
  ctx.save();
  ctx.lineJoin = "round";
  const arc = (r, a1, a2, width, color, a) => {
    ctx.globalAlpha = a;
    ctx.lineCap = "butt";
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(b.x, b.y, px(r), canvasAngle(a2), canvasAngle(a1));
    ctx.stroke();
  };
  const word = (text, [x, y], size, fill = "#ffffff") => {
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
  const zone = (lo, hi, color, hot) => {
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
      ctx.moveTo(...p);
      ctx.lineTo(...q);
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
  ctx.globalAlpha = alpha;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-swing * RAD);
  ctx.scale(b.k * 1.12, b.k * 1.12);
  grip(ctx, { ink, mono, held: flown ? null : st.kubb ? "kubb" : "baton" });
  ctx.restore();
  // where the tip is, exactly
  if (swinging && !flown) {
    const p = handAt(b, arm, t.tip - 6);
    const q = handAt(b, arm, t.tip + t.gap + t.band + 5);
    for (const [w, c] of [
      [6, ink],
      [2.5, "#ffffff"],
    ]) {
      ctx.lineCap = "round";
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.moveTo(...p);
      ctx.lineTo(...q);
      ctx.stroke();
    }
  }
  // where each tap fell: a tick in its mark, or a cross
  const dot = (a, ok) => {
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
  const name = (text, a, on) =>
    word(
      text,
      handAt(b, a, t.tip - (on ? 34 : 30)),
      Math.max(14, px(on ? 25 : 19)),
    );
  const next = !swinging || st.miss ? null : forward ? "release" : "power";
  if (!flown && st.powerLo != null && !(next === "release"))
    name("POWER", -(st.powerLo + st.powerHi) / 2 - 27, next === "power");
  if (!flown && st.releaseLo != null)
    name("RELEASE", (st.releaseLo + st.releaseHi) / 2 + 24, next === "release");
  // what happened, in words, over the swing
  const said = handWords(st);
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
export function handWords(st) {
  if (st.miss === "power") return ["NO POWER TAP", "TAP AT THE WHITE"];
  if (st.miss === "release") return ["NO RELEASE TAP", "TAP AT THE GOLD"];
  if (st.miss === "soon") return ["TAPPED TOO SOON", "WAIT FOR THE GOLD"];
  if (st.miss === "start") return ["TAPPED TOO SOON", "WAIT FOR THE WHITE"];
  if (st.thrown == null || st.releaseLo == null) return null;
  const power =
    st.powerLo == null || inBand(st.back, st.powerLo, st.powerHi)
      ? null
      : st.back < st.powerLo
        ? "POWER TOO SOON: SHORT"
        : "POWER TOO LATE: LONG";
  const release = inBand(st.arm, st.releaseLo, st.releaseHi)
    ? null
    : st.arm < st.releaseLo
      ? "RELEASE TOO SOON: RIGHT"
      : "RELEASE TOO LATE: LEFT";
  if (!power && !release) return ["GOOD THROW"];
  return power && release ? [power, release] : [power ?? release];
}

// The hand hanging down from the wrist at 0,0, holding a baton or a kubb by its end.
function grip(ctx, { ink, mono, held }) {
  const t = handTune;
  const fill = (c) => (mono ? "#ffffff" : c);
  const shape = (path, color, width = 3.2) => {
    if (color) {
      ctx.fillStyle = fill(color);
      ctx.fill(path);
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = ink;
    ctx.stroke(path);
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (held === "kubb") {
    shape(new Path2D("M-15 4H15V71H-15Z"), "#e3bd84");
    shape(new Path2D("M6 34V66"), null, 1.6);
  } else if (held) {
    shape(
      new Path2D("M-8 4H8V64C8 69 5 71 0 71C-5 71 -8 69 -8 64Z"),
      "#dcae6d",
    );
    shape(new Path2D("M3 36V62"), null, 1.6);
  }
  shape(
    new Path2D(
      "M-11 -34C-12 -20 -15 -10 -17 2C-19 14 -16 26 -8 29L9 29C17 26 19 13 16 2C14 -9 12 -20 11 -34Z",
    ),
    t.skin,
  );
  shape(
    new Path2D(
      "M-16 6C-6 3 6 3 13 7M-17 14C-6 11 6 11 14 15M-14 22C-5 19 5 19 12 22",
    ),
    null,
    2.2,
  );
  shape(
    new Path2D("M12 -4C20 0 21 12 14 20C9 22 6 17 9 12C10 7 8 3 6 0"),
    t.skin,
    2.6,
  );
  shape(new Path2D("M-15 -56L15 -56L13 -29L-13 -29Z"), t.sleeve);
}
