// King Race over the pitch: the race clock, both races at a glance under it, and the
// lights that count everybody down to GO. Floating words with an ink edge, no plates:
// the thumb throws at the bottom of the screen, the eye checks the top.
//
//        1:07.9                 the clock: yours, running until your king is down
//     0.8 s ahead               who leads, in kubbs or, level on kubbs, in seconds
//   You   ▮▮▮▯▯ ♛  12           your five and the king, your batons
//   Rob   ▮▮▯▯▯ ♛  14           theirs, smaller
//
// With more than two (up to twelve): theirs is the rival in front, your place goes before the
// gap ("2nd of 5 · 0.8 s behind"), and a tile each under the two says how far everybody is.
import type { ModeContext } from "../types.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { batonGlyph, kingGlyph, kubbGlyph } from "./glyphs.ts";
import { WORDS, clock, progressOf, raceOrder, standing } from "./words.ts";
import { laneName } from "./race.ts";
import { ordinal, tagOf } from "./many-view.ts";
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
  // of more than two, everybody else: a tile each, in the order of their lanes
  const tiles = h("ol.sp-tiles", { "data-test": "speed-others", hidden: true });
  const tileOf = new Map<string, any>();
  const board = h("div.sp-board", lanes, tiles);
  const top = h("div.sp-top", time, gap, board);
  const lights = countdown(ctx);
  root.append(top, lights.el);
  race.shared = !!ctx.shared?.();
  race.away = (L: any) => ctx.away?.(L) === true;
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
  let told = ""; // the rivals as they were last told (race.field)

  const toldNow = () =>
    Object.values(race.field())
      .map((l: any) => `${l.batons}/${l.left}/${l.time}/${l.out}`)
      .join();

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
    if (race.look() || toldNow() !== told) paint(v);
    const t = race.now();
    time.textContent = clock(Math.max(0, t));
    time.classList.toggle("sp-stopped", race.mine?.time != null);
    lights.tick(v, t);
  }

  function update(view: any) {
    race.take(
      view,
      ctx.mySide(),
      ctx.lanes?.() ?? null,
      ctx.lanesFrame?.(),
      ctx.items?.(),
    );
    paint(view);
    aroundMenu();
    if (!raf) frame();
  }

  function paint(view: Record<string, any>) {
    const mine = race.mine;
    told = toldNow();
    const crowd = race.crowd;
    const field = race.field();
    const order = crowd ? raceOrder(view, field) : [];
    const other = race.other;
    const theirs = field[other] ?? null;
    // A spectator watches the first lane without owning it; of more than two, the lane where
    // something happens, as does a player who is out (race.ts look).
    me.update(
      mine,
      ctx.mySide() === race.side
        ? phrase("You")
        : laneName(ctx, mine, race.side, sentence`Lane ${race.side}`),
    );
    them.update(theirs, laneName(ctx, theirs, other, phrase("Them")));
    if (crowd) {
      them.row.style.setProperty("--c", race.colour(other));
      me.row.style.setProperty("--c", race.colour(race.side));
    }
    paintTiles(crowd ? field : {});
    const s = standing(mine, theirs);
    const racing = view.phase === "race" || view.phase === "photo";
    // finished, waiting for the other lane to show it was not sooner: the photo
    const photo = view.phase === "photo";
    const by =
      racing && s && progressOf(mine) + progressOf(theirs) > 0 ? s.words : "";
    const place = order.indexOf(race.side) + 1;
    const gone = crowd && racing && !!view.lanes?.[race.own]?.out;
    gap.textContent = photo
      ? WORDS.photo
      : gone
        ? phrase("You're out")
        : by && crowd
          ? `${ordinal(place)} ${sentence`of ${order.length}`} · ${by}`
          : by;
    gap.dataset.lead = photo ? "photo" : s && !gone ? String(s.lead) : "0";
    root.dataset.phase = view.phase;
    // the race's words for a screen reader: the clock is too fast to read out
    root.setAttribute("aria-label", sentence`Speed Kubb, ${WORDS.game}`);
  }

  function paintTiles(field: Record<string, any>) {
    const all = Object.keys(field).sort();
    tiles.hidden = !all.length;
    for (const L of all) {
      const lane = field[L];
      let t = tileOf.get(L);
      if (!t) {
        const tag = h("b.many-t-tag", { "aria-hidden": "true" });
        const n = h("span.sp-t-n", { "aria-hidden": "true" });
        const said = h("span.sp-sr");
        t = { n, said, li: h("li.many-t", { "data-lane": L }, said, tag, n) };
        tag.textContent = tagOf(lane, L);
        tileOf.set(L, t);
        tiles.append(t.li);
      }
      t.li.hidden = L === race.side;
      t.li.style.setProperty("--c", race.colour(L));
      const n = Math.min(5, progressOf(lane));
      t.n.textContent = lane.time != null ? "♛" : lane.out ? "–" : `${n}/5`;
      t.li.dataset.out = lane.out ? "1" : "";
      t.said.textContent = laneWords(
        laneName(ctx, lane, L, sentence`Lane ${L}`),
        lane,
      );
    }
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
