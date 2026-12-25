// A kubb a person puts down by hand: Kubb's punishment kubb (the engine's `punish` need,
// anywhere legal in the half), or one a game mode asks for (`need.variant.place`, anywhere
// legal on a line: Baseball's kubb left standing). Both are one screen (game.ts phase
// "punish"); this file is what differs.

// The mode's kubb to place, or null: { side, kubb, left, from, at, free }, in the view's
// frame. `free` is the stretches of the line it may stand in, left to right.
import type { Need } from "../engine/answers.ts";
export function modePlace(need: Need | null) {
  const place = need?.kind === "variant" ? need.variant?.place : null;
  return place?.free?.length && place.at ? place : null;
}

export const tune = {
  ring: 21, // px: the ring round the kubb being placed, whatever the camera makes of it
  arrow: 7, // px: its arrows' size
};

// The ring round the kubb in hand, with an arrow each way it can still go: from this high
// it is a few px wide and looks like the ones that stand already. at: its place on the
// screen, [x, y] in CSS px. colours: { ink, fill }.
export function drawHandle(
  ctx: Record<string, any>,
  at: any,
  free: Record<string, any>,
  x: number,
  { ink, fill }: { ink?: any; fill?: any },
) {
  if (!at) return;
  const xs = free.flatMap((s: Record<string, any>) => [s.x0, s.x1]);
  const [cx, cy] = [at[0], at[1] - 4]; // its middle, not its foot
  const { ring, arrow } = tune;
  const line = (width: any, colour: string) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.stroke();
  };
  ctx.save();
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.arc(cx, cy, ring, 0, Math.PI * 2);
  line(6, ink);
  line(3, fill);
  for (const way of [-1, 1]) {
    if (!xs.some((e: number) => (e - x) * way > 0.005)) continue;
    const tip = cx + way * (ring + 6 + arrow);
    ctx.beginPath();
    ctx.moveTo(tip, cy);
    ctx.lineTo(tip - way * arrow, cy - arrow);
    ctx.lineTo(tip - way * arrow, cy + arrow);
    ctx.closePath();
    line(4, ink);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.restore();
}

// The nearest place on the line to x that is free. `from` is where the kubb is now, given
// for a step (the arrows, a stick): a step into a taken stretch goes on past it, where
// the nearest free place would be the one it came from.
export function onLine(
  free: { x0: number; x1: number; y0: number; y1: number }[],
  x: number,
  from: any = null,
) {
  const spans = free
    .map((s: { x0: number; x1: number; y0: number; y1: number }) => ({
      a: Math.min(s.x0, s.x1),
      b: Math.max(s.x0, s.x1),
      y: s.y0,
    }))
    .sort(
      (
        p: { a: number; b: number; y: number },
        q: { a: number; b: number; y: number },
      ) => p.a - q.a,
    );
  let best: any = null;
  for (const s of spans) {
    const at = Math.max(s.a, Math.min(s.b, x));
    const d = Math.abs(at - x);
    if (!best || d < best.d) best = { x: at, y: s.y, d };
  }
  const dir = from == null ? 0 : Math.sign(x - from);
  if (dir && best.d > 0 && (best.x - from) * dir <= 1e-9) {
    const next =
      dir > 0
        ? spans.find(
            (s: { a: number; b: number; y: number }) => s.a > from + 1e-9,
          )
        : spans.findLast(
            (s: { a: number; b: number; y: number }) => s.b < from - 1e-9,
          );
    if (next) return { x: dir > 0 ? next.a : next.b, y: next.y };
  }
  return { x: best.x, y: best.y };
}
