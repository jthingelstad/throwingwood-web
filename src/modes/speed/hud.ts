// King Race over the pitch: the race clock, both races at a glance under it, and the
// lights that count everybody down to GO. Floating words with an ink edge, no plates:
// the thumb throws at the bottom of the screen, the eye checks the top.
//
//        1:07.9                 the clock: yours, running until your king is down
//     0.8 s ahead               who leads, in kubbs or, level on kubbs, in seconds
//   You   ▮▮▮▯▯ ♛  12           your five and the king, your batons
//   Rob   ▮▮▯▯▯ ♛  14           theirs, smaller
import type { ModeContext } from "../types.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { batonGlyph, kingGlyph, kubbGlyph } from "./glyphs.ts";
import { WORDS, clock, progressOf, standing } from "./words.ts";
import { laneName } from "./race.ts";
import { countdown } from "./countdown.ts";
import { pausedCard } from "./paused.ts";

const html = (tag: string, cls: string, inner: string) => {
  const el = h(`${tag}.${cls}`);
  el.innerHTML = inner;
  return el;
};

// A lane in words: "You: 3 of 5 kubbs down, 7 batons", then the king's state.
export function laneWords(label: string, lane: Record<string, any>) {
  const n = Math.min(5, progressOf(lane));
  const b = lane?.batons ?? 0;
  const king =
    lane?.time != null
      ? phrase(", king down")
      : lane?.out
        ? ", " + phrase("Out").toLowerCase()
        : lane?.kingOpen
          ? phrase(", king open")
          : "";
  return sentence`${label}: ${n} of 5 kubbs down, ${b} baton${b === 1 ? "" : "s"}${king}`;
}

function laneRow(who: string) {
  const pips: any[] = [];
  const row = h(`div.sp-lane.sp-${who}`, { "data-test": `speed-lane-${who}` });
  const name = h("span.sp-who.sp-word");
  const track = h("span.sp-track");
  for (let i = 0; i < 5; i++) {
    const p = html("span", "sp-pip", kubbGlyph());
    pips.push(p);
    track.append(p);
  }
  const king = html("span", "sp-pip sp-king", kingGlyph());
  track.append(king);
  const batons = h("span.sp-batons.sp-word");
  const count = h("span");
  batons.append(html("i", "sp-b", batonGlyph()), count);
  // what the marks say, in words, for a screen reader; the marks are hidden from it
  const said = h("span.sp-sr");
  name.setAttribute("aria-hidden", "true");
  track.setAttribute("aria-hidden", "true");
  batons.setAttribute("aria-hidden", "true");
  row.append(said, name, track, batons);
  let shown = -1;
  return {
    row,
    update(lane: Record<string, any>, label: string) {
      name.textContent = label;
      const n = progressOf(lane);
      pips.forEach((p, i) => p.classList.toggle("down", i < n));
      // the pip that just fell pops (not on the first view: a race opened part way)
      if (shown >= 0 && n > shown && n <= 5) pips[n - 1].classList.add("pop");
      king.classList.toggle("open", !!lane?.kingOpen && lane?.time == null);
      king.classList.toggle("down", lane?.time != null);
      king.classList.toggle("out", !!lane?.out);
      if (shown >= 0 && lane?.time != null && shown < 6)
        king.classList.add("pop");
      shown = lane?.time != null ? 6 : n;
      count.textContent = String(lane?.batons ?? 0);
      said.textContent = laneWords(label, lane);
      row.classList.toggle("out", !!lane?.out);
    },
  };
}

export function makeHud(ctx: ModeContext, race: Record<string, any>) {
  const root = h("div.sp", { "data-test": "speed-hud" });
  const time = h("b.sp-time.sp-word", { "data-test": "speed-clock" });
  const gap = h("p.sp-gap.sp-word", { "aria-live": "polite" });
  const me = laneRow("me");
  const them = laneRow("them");
  const lanes = h("div.sp-lanes", me.row, them.row);
  const top = h("div.sp-top", time, gap, lanes);
  const lights = countdown(ctx);
  root.append(top, lights.el);
  // a race against the computer held while the page was away (paused.ts)
  const pause = pausedCard(ctx, root);
  ctx.root.append(root);

  // Held sideways the clock and the lanes stand either side of MENU, wherever the page has
  // put it (style.css)
  const aroundMenu = () => {
    const menu = document.querySelector(".menu-btn")?.getBoundingClientRect();
    if (!menu?.width) return;
    const { left } = root.getBoundingClientRect();
    root.style.setProperty("--sp-menu-l", `${Math.round(menu.left - left)}px`);
    root.style.setProperty("--sp-menu-w", `${Math.round(menu.width)}px`);
  };
  addEventListener("resize", aroundMenu);

  let raf = 0;
  let told: any = null; // their lane as it was last told (race.theirs)

  function frame() {
    raf = requestAnimationFrame(frame);
    tick();
  }

  // The clock and the lights, every frame: the only things here that move by themselves.
  function tick() {
    pause.tick();
    const v = race.view;
    if (!v) return;
    // their baton has landed: what it did is told now
    if (race.theirs !== told) paint(v);
    const t = race.now();
    time.textContent = clock(Math.max(0, t));
    time.classList.toggle("sp-stopped", race.mine?.time != null);
    lights.tick(v, t);
  }

  function update(view: any) {
    race.take(
      view,
      ctx.mySide() ?? "A",
      ctx.lanes?.() ?? null,
      ctx.lanesFrame?.(),
    );
    paint(view);
    aroundMenu();
    if (!raf) frame();
  }

  function paint(view: Record<string, any>) {
    const mine = race.mine;
    const theirs = (told = race.theirs);
    // A spectator watches the first lane without owning it.
    me.update(
      mine,
      ctx.mySide() === race.side
        ? phrase("You")
        : laneName(ctx, mine, race.side, sentence`Lane ${race.side}`),
    );
    them.update(theirs, laneName(ctx, theirs, race.other, phrase("Them")));
    const s = standing(mine, theirs);
    const racing = view.phase === "race" || view.phase === "photo";
    // finished, waiting for the other lane to show it was not sooner: the photo
    const photo = view.phase === "photo";
    gap.textContent = photo
      ? WORDS.photo
      : racing && s && progressOf(mine) + progressOf(theirs) > 0
        ? s.words
        : "";
    gap.dataset.lead = photo ? "photo" : s ? String(s.lead) : "0";
    root.dataset.phase = view.phase;
    // the race's words for a screen reader: the clock is too fast to read out
    root.setAttribute("aria-label", sentence`Speed Kubb, ${WORDS.game}`);
  }

  return {
    update,
    tick,
    destroy() {
      pause.destroy();
      removeEventListener("resize", aroundMenu);
      cancelAnimationFrame(raf);
      root.remove();
    },
  };
}
