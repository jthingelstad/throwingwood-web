// A rival's pitch from above, small, beside your plate: on a phone held upright the camera
// sees no lane but yours, so the two beside it stand here (the hall draws them where the
// screen is wide enough). Its real pieces as the race has them, moving as they fall.
import { h } from "../../ui/dom.js";

// m of the lane shown: its 5 by 8 pitch and a little past the far baseline, where wood rolls.
const VIEW = { x0: -2.7, x1: 2.7, y0: 0.6, y1: 9 };
const WOOD = "#f3dcae";
const LYING = "#b99b66";
const INK = "#16130f";

export function makeMiniLane(side) {
  const canvas = h("canvas.many-mini-map", { "aria-hidden": "true" });
  const tag = h("b.many-mini-who");
  const root = h(
    `div.many-mini.many-mini-${side}`,
    { "aria-hidden": "true", hidden: true },
    tag,
    canvas,
  );
  const g = canvas.getContext?.("2d");
  let drawn = null;

  // pieces: the lane's now ({ kind, x, y, z, axis, from? }). key: what it depends on when
  // nothing moves; the same key draws nothing.
  function draw(pieces, { key, colourOf }) {
    const w = canvas.clientWidth;
    const ht = canvas.clientHeight;
    if (!g || !w || !ht) return;
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    const all = `${key}|${w}x${ht}@${dpr}`;
    if (key != null && all === drawn) return;
    drawn = key == null ? null : all;
    if (canvas.width !== Math.round(w * dpr))
      canvas.width = Math.round(w * dpr);
    if (canvas.height !== Math.round(ht * dpr))
      canvas.height = Math.round(ht * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#6db650";
    g.fillRect(0, 0, w, ht);
    const sx = w / (VIEW.x1 - VIEW.x0);
    const sy = ht / (VIEW.y1 - VIEW.y0);
    const at = (x, y) => [(x - VIEW.x0) * sx, (VIEW.y1 - y) * sy];
    g.fillStyle = "rgba(255,255,255,0.75)";
    g.fillRect(...at(-2.5, 8), 5 * sx, 1);
    for (const p of pieces ?? []) {
      if (p.kind === "stake") continue;
      const [x, y] = at(p.x, p.y);
      const up = Math.abs(p.axis?.[2] ?? 1) > 0.6;
      const king = p.kind === "king";
      const s = king ? 5 : 4;
      if (up) {
        g.fillStyle = INK;
        g.fillRect(x - s / 2 - 1, y - s / 2 - 1, s + 2, s + 2);
        g.fillStyle =
          (p.kind === "kubb" && colourOf?.(p)) || (king ? "#fff" : WOOD);
        g.fillRect(x - s / 2, y - s / 2, s, s);
        continue;
      }
      // lying or flying: a short stroke the way it points
      const len = p.kind === "baton" ? 6 : 4;
      const [ax, ay] = p.axis;
      const n = Math.hypot(ax, ay) || 1;
      g.strokeStyle = p.kind === "baton" ? WOOD : LYING;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x - ((ax / n) * len) / 2, y + ((ay / n) * len) / 2);
      g.lineTo(x + ((ax / n) * len) / 2, y - ((ay / n) * len) / 2);
      g.stroke();
    }
  }
  return {
    el: root,
    set({ name, colour, out }) {
      root.hidden = !name;
      if (tag.textContent !== (name ?? "")) tag.textContent = name ?? "";
      root.style.setProperty("--c", colour ?? "");
      const o = out ? "1" : "";
      if (root.dataset.out !== o) root.dataset.out = o;
    },
    draw,
  };
}
