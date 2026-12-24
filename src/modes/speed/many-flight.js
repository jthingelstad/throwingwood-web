// A kubb sent is seen to go: it flies over the screen from where it stood to the rival it is
// sent to, and one sent to you from its sender to your field, in its sender's colour with the
// sender's number, for as long as the engine has it in the air. A picture only, over the game
// and never in the way of a tap; with reduced motion the place it goes to flashes instead.
import { h } from "../../ui/dom.js";

const MOST = 6; // kubbs drawn of one lot: the last says how many more
const STEPS = 14;

// The way of one kubb: keyframes on an arc from a to b, `up` px high, turning end over end.
export function arc(a, b, { up = 90, turns = 1, size = 1 } = {}) {
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const u = i / STEPS;
    const x = a.x + (b.x - a.x) * u;
    const y = a.y + (b.y - a.y) * u - up * 4 * u * (1 - u);
    const s = size * (1 + 0.5 * 4 * u * (1 - u)) * (1 - 0.25 * u);
    return {
      offset: u,
      transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${Math.round(360 * turns * u)}deg) scale(${s.toFixed(2)})`,
    };
  });
}

export function makeFlights({ reduced = () => false } = {}) {
  const el = h("div.many-flights", { "aria-hidden": "true" });
  const live = new Set();

  function bump(target, kind) {
    target?.animate?.(
      [
        { transform: "scale(1)", filter: "brightness(1)" },
        {
          transform: `scale(${kind === "big" ? 1.5 : 1.22})`,
          filter: "brightness(1.9)",
        },
        { transform: "scale(1)", filter: "brightness(1)" },
      ],
      { duration: kind === "big" ? 420 : 260, easing: "ease-out" },
    );
  }

  // from: [{ x, y }] a place for each kubb (the last for the rest); to: the element they go to;
  // delay, ms: when they leave and how long they fly; kind "big" for a whole field, "far" for
  // kubbs between two rivals.
  function send({ from, to, n, colour, tag, delay = 0, ms = 900, kind = "" }) {
    const r = to?.getBoundingClientRect?.();
    if (!r?.width || !from.length || n < 1) return;
    const end = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    if (reduced()) {
      const t = setTimeout(() => (live.delete(t), bump(to, kind)), delay + ms);
      live.add(t);
      return;
    }
    const shown = kind === "far" ? 1 : Math.min(n, MOST);
    for (let i = 0; i < shown; i++) {
      const k = h(`i.many-fly${kind ? `.many-fly-${kind}` : ""}`);
      k.style.setProperty("--c", colour);
      k.textContent = i === shown - 1 && n > shown && !kind ? `+${n - i}` : tag;
      el.append(k);
      const a = from[Math.min(i, from.length - 1)];
      const off = (i - (shown - 1) / 2) * (kind === "big" ? 16 : 9);
      const way = Math.hypot(end.x - a.x, end.y - a.y);
      const anim = k.animate(
        arc(
          { x: a.x + (from.length > 1 ? 0 : off), y: a.y },
          { x: end.x + off * 0.4, y: end.y },
          {
            up: kind === "far" ? 18 : Math.min(120, 30 + way * 0.18),
            turns: kind === "far" ? 1 : 2,
          },
        ),
        {
          duration: ms,
          delay: delay + i * 70,
          fill: "backwards",
          easing: "cubic-bezier(0.35, 0, 0.7, 1)",
        },
      );
      live.add(anim);
      const done = () => {
        live.delete(anim);
        k.remove();
      };
      anim.onfinish = () => (done(), bump(to, kind));
      anim.oncancel = done;
    }
  }

  return {
    el,
    send,
    destroy() {
      for (const x of live)
        typeof x === "object" && x.cancel ? x.cancel() : clearTimeout(x);
      live.clear();
      el.remove();
    },
  };
}
