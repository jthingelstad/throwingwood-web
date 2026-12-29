// Speed Kubb's second game on the page: up to twelve lanes, and the kubbs you knock down land
// on a rival (the engine's modes/speed/many.lua; its view is `need.variant.many` and each
// lane's cracks, incoming and the rest; many-view.ts reads it). On a phone, from the top:
//
//    1st of 8     0:53.7                             your place, always, then the clock
//                 x1                                 and the pressure ("x2 in 9 s", near it)
//    [7 ●●○] [4 ●●○] [2 ●○○] ...                     the rivals, most trouble first, by number
//    [ ▮▮▯▯▯ ♛    ●○○ ]                              yours: the five and the king, your cracks,
//    [ 4|6|_|_|_   Next throw: 2 land ]              your field (who sent each kubb), and what
//    [             4 in the air       ]              your next baton brings, or how full it is
//    You cracked Bot 4                               one short callout at a time
//
// Nothing here is over the throw. The name of the game is the engine's one field (many.name),
// never written here.

import type { ModeContext } from "../types.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { kingGlyph, kubbGlyph } from "./glyphs.ts";
import { clock } from "./words.ts";
import { laneName } from "./race.ts";
import { countdown } from "./countdown.ts";
import { CRACK_SHOW } from "./race.ts";
import { pausedCard } from "./paused.ts";
import { makeTips } from "./many-tips.ts";
import {
  Callouts,
  byTrouble,
  callouts,
  comingWords,
  danger,
  downNow,
  fieldOf,
  isIn,
  lanesIn,
  lastHit,
  manyLaneWords,
  nextBaton,
  ordinal,
  placeNow,
  pressureWords,
  tagOf,
  waitingFrom,
  shortName,
} from "./many-view.ts";

const html = (tag: string, cls: string, inner: string) => {
  const el = h(`${tag}.${cls}`);
  el.innerHTML = inner;
  return el;
};

// A lane's name: "You", else the race's (a computer's is its bot name, "Club Bot 3", where
// the page's own names for a side stop at B), else the page's.
const RAIL = 280; // the throw's rail on a wide screen (src/game/layout.ts railW)
const AFTER_GO = 1200; // ms: GO is away from the screen

// A lane by the one name it has all over the game: "Bot 4", as its tile's number and the
// callouts say it; a person's own.
export function manyName(
  ctx: any,
  view: Record<string, any>,
  L: string | undefined,
  side: string,
) {
  if (L === side) return phrase("You");
  const lane = view?.lanes?.[L!];
  if (lane?.cpu) return shortName(lane, L);
  return lane?.name ?? laneName(ctx, lane, L!, sentence`Lane ${L}`);
}

function cracksRow(cls: string) {
  const el = h(`span.${cls}`, { "aria-hidden": "true" });
  const dots = [0, 1, 2].map(() => h("i.many-crack"));
  el.append(...dots);
  return {
    el,
    set(n: number, of = 3) {
      dots.forEach((d, i) => {
        d.hidden = i >= of;
        d.classList.toggle("on", i < n);
      });
    },
  };
}

function pipsRow(cls: string, king = true) {
  const el = h(`span.${cls}`, { "aria-hidden": "true" });
  const pips: any[] = [];
  for (let i = 0; i < 5; i++) {
    const p = html("span", "sp-pip", kubbGlyph());
    pips.push(p);
    el.append(p);
  }
  const k = king ? html("span", "sp-pip sp-king", kingGlyph()) : null;
  if (k) el.append(k);
  return {
    el,
    set(lane: Record<string, any>) {
      const n = downNow(lane);
      pips.forEach((p, i) => p.classList.toggle("down", i < n));
      k?.classList.toggle("open", !!lane?.kingOpen && lane?.time == null);
    },
  };
}

// Your field, a slot for each kubb it holds: a kubb in it in its sender's colour with the
// sender's number, one your next baton brings hollow, in the slot it will take.
function fieldRow() {
  const el = h("span.many-field", {
    "aria-hidden": "true",
    "data-test": "many-field",
  });
  const slots: any[] = [];
  let was = "";
  return {
    el,
    // `t`: when what is due is judged; `over`: the kubbs of a field cracking now
    set(
      view: Record<string, any>,
      lane: Record<string, any>,
      colour: (lane: string) => string,
      t: number | undefined,
      over: any = null,
    ) {
      const { max } = fieldOf(view, lane);
      const kubbs = [
        ...(over ?? lane?.field ?? []).map((k: Record<string, any>) => ({
          from: k.from,
          in: true,
        })),
        ...(over
          ? []
          : waitingFrom(lane)
              .slice(0, nextBaton(view, lane, t).lands)
              .map((from: any) => ({ from, in: false }))),
      ].slice(0, max);
      const key = `${max}|${kubbs.map((k) => k.from + (k.in ? 1 : 0)).join()}`;
      if (key === was) return;
      was = key;
      while (slots.length < max) {
        slots.push(h("i.many-slot"));
        el.append(slots.at(-1));
      }
      slots.forEach((s, i) => {
        const k = kubbs[i];
        s.hidden = i >= max;
        s.dataset.kubb = k ? (k.in ? "in" : "coming") : "";
        s.textContent = k ? tagOf(view.lanes[k.from], k.from) : "";
        s.style.setProperty("--c", k ? colour(k.from) : "");
      });
    },
  };
}

// A line made smaller until it is whole in its place: a language with longer words says as
// much as English does. Called when its words change.
function fit(el: any) {
  el.style.fontSize = "";
  const { clientWidth: room, scrollWidth: wide } = el;
  if (!room || wide <= room) return;
  const size = parseFloat(getComputedStyle(el).fontSize);
  el.style.fontSize = `${Math.max(11, Math.floor(((size * room) / wide) * 10) / 10)}px`;
}

export function makeManyHud(ctx: ModeContext, race: Record<string, any>) {
  race.shared = !!ctx.shared?.();
  race.away = (L: any) => ctx.away?.(L) === true;
  const root = h("div.sp.many", { "data-test": "many-hud" });
  // your place: the one thing read first
  const place = h("b.many-place-n.sp-word");
  const placeOf = h("span.many-place-of.sp-word");
  const placeBox = h(
    "div.many-place",
    { "data-test": "many-place" },
    place,
    placeOf,
  );
  const time = h("b.sp-time.sp-word", { "data-test": "speed-clock" });
  const press = h("b.many-press.sp-word", { "data-test": "many-pressure" });
  const pressNext = h("span.many-press-next.sp-word");
  // close to going out: said beside your place, over the pressure's line
  const warn = h("b.many-warn", { "data-test": "many-warn", role: "status" });
  const head = h(
    "div.many-head",
    time,
    h("span.many-press-box", press, pressNext),
    warn,
  );

  // yours: the plate
  const mineSaid = h("span.sp-sr");
  // whose pitch it is, for somebody watching
  const mineName = h("b.many-mine-name.sp-word", {
    "data-test": "many-watched",
    hidden: true,
  });
  const minePips = pipsRow("many-mine-pips sp-track");
  const mineCracks = cracksRow("many-mine-cracks");
  // what your next baton brings, and under it what else was sent
  const comingLine = h("b");
  const comingMore = h("small");
  const coming = h(
    "p.many-coming.sp-word",
    { "data-test": "many-coming" },
    comingLine,
    comingMore,
  );
  const gauge = fieldRow();
  const plate = h(
    "div.many-plate",
    { "data-test": "many-mine" },
    mineSaid,
    mineName,
    h("div.many-mine-row", minePips.el, mineCracks.el),
    h("div.many-field-row", gauge.el, coming),
  );
  // the other seven: a row of small tiles, the one in most trouble first, each its number in
  // its colour and its crack dots. The one you hit last is underlined, one whose kubbs are
  // coming at you flashes, one out is crossed out.
  const tiles = h("ol.many-tiles", { "data-test": "many-others" });
  // one callout at a time
  const hit = h("p.many-hit.sp-word", {
    "data-test": "many-hit",
    "aria-live": "polite",
  });
  // in its place while it is empty: what matters now, said once (many-tips.ts)
  const tip = h("p.many-tip", {
    "data-test": "many-tip",
    role: "status",
    hidden: true,
  });
  const tips = makeTips();
  const top = h(
    "div.many-top",
    h("div.many-row", placeBox, head),
    tiles,
    plate,
    hit,
    tip,
  );

  const rows = new Map<any, any>();
  const rowOf = (L: string | undefined) => {
    let r = rows.get(L);
    if (r) return r;
    const said = h("span.sp-sr");
    const cracks = cracksRow("many-t-cracks");
    const lane = race.view.lanes[L!];
    const tag = h("b.many-t-tag", { "aria-hidden": "true" });
    tag.textContent = tagOf(lane, L);
    // a person's own name, where there is room for it (style.css)
    const name = h("span.many-t-name", { "aria-hidden": "true" }, nameOf(L));
    // the kubbs in its field, and its place once it is out: for somebody watching
    const more = h("span.many-t-more", { "aria-hidden": "true" });
    const li = h(
      "li.many-t",
      { "data-lane": L, "data-who": lane?.cpu ? "cpu" : "person" },
      said,
      tag,
      name,
      cracks.el,
      more,
    );
    li.style.setProperty("--c", race.colour(L));
    r = { li, said, cracks, more };
    rows.set(L, r);
    return r;
  };

  // the count to GO, as King Race has it
  const lights = countdown(ctx);

  root.append(top, lights.el);
  // held while the page is away, as King Race is (paused.ts)
  const pause = pausedCard(ctx, root);
  ctx.root.append(root);

  // The block takes the free band at the top: right of the minimap where it stands at the
  // left (a wide screen), and short of MENU and of the minimap where it stands at the right
  // (a phone). The minimap is drawn on the canvas: ctx.minimap gives its box.
  const clear = () => {
    const m = ctx.minimap?.();
    const menu = document.querySelector(".menu-btn")?.getBoundingClientRect();
    const W = innerWidth;
    let left = 8;
    let right = W - 8;
    if (m && m.y < innerHeight / 2) {
      if (m.x + m.width / 2 < W / 2) left = Math.max(left, m.x + m.width + 12);
      else right = Math.min(right, m.x - 8);
    }
    // MENU inside the band: the wider side of it (a wide screen sets MENU by the minimap,
    // and the room is to its right)
    let other: any = null; // the band on MENU's other side, where the tiles go held sideways
    if (menu?.width && menu.left > left && menu.left < right) {
      other = left;
      if (right - (menu.right + 12) > menu.left - 8 - left)
        left = Math.max(left, menu.right + 12);
      else right = Math.min(right, menu.left - 8);
    }
    root.style.setProperty("--many-left", `${Math.round(left)}px`);
    // the middle of the pitch on a wide screen: what the throw's rail leaves (the minimap is
    // at the other edge)
    const rail =
      race.watch && !race.own
        ? 0 // (a watcher has no throw)
        : m && m.x + m.width / 2 > W / 2
          ? -RAIL
          : RAIL;
    root.style.setProperty("--many-mid", `${Math.round((W - rail) / 2)}px`);
    root.dataset.split = other != null && left > other ? "1" : "";
    root.style.setProperty("--many-other", `${Math.round(other ?? left)}px`);
    root.style.setProperty(
      "--many-other-w",
      `${Math.round(other != null && menu ? menu.left - 8 - other : W)}px`,
    );
    root.style.setProperty(
      "--many-right",
      `${Math.max(8, Math.round(W - right))}px`,
    );
  };
  addEventListener("resize", clear);

  let raf = 0;
  let shown: any = null; // the view the page shows (race.seen)
  let was: any = null; // the view before, for what happened since
  const calls = new Callouts();
  let calling: any = null;
  let order = ""; // the tiles as they stand
  let orderedAt = -1e9;

  const nameOf = (L: string | undefined) =>
    manyName(ctx, race.view, L, race.own);

  // The callout now, if it is another one.
  function call(now: number) {
    const c = calls.at(now);
    if (c === calling) return;
    calling = c;
    hit.className = `many-hit sp-word${c ? ` many-${c.kind}` : ""}`;
    hit.textContent = c?.text ?? "";
    if (!c) return;
    fit(hit);
    // (again from the start when the same words come twice)
    hit.style.animation = "none";
    void hit.offsetWidth;
    hit.style.animation = "";
  }

  // The tiles in the order of who is in most trouble, a second apart at least: a row that
  // jumps with every baton reads as nothing.
  function sortTiles(now: number) {
    if (now - orderedAt < 1000) return;
    // (a watcher's stand in the lanes' order, people first: a list to find somebody in)
    const next = race.own ? byTrouble(race.view, race.own) : lanesIn(race.view);
    const key = next.join("");
    if (key === order) return;
    order = key;
    orderedAt = now;
    tiles.append(...next.map((L) => rowOf(L).li));
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    tick();
  }

  let cleared = 0;
  let wasAt: any = null; // the race clock a frame ago: it stands while the race is held
  function tick() {
    pause.tick();
    if (!race.view) return;
    // (a watcher is turned to where something happens)
    // your own throw's outcome, told once its wood has done it
    if (race.look() || race.seen() !== shown) paint();
    const v = shown;
    // (the minimap's place is known once the game has laid out: look again now and then)
    if (performance.now() - cleared > 1000) {
      cleared = performance.now();
      clear();
    }
    const now = performance.now();
    call(now);
    sortTiles(now);
    const t = race.race();
    time.textContent = clock(Math.max(0, t));
    const pw = pressureWords(v.many, t);
    press.textContent = pw.now;
    press.dataset.level = String(Math.min(4, v.many?.pressure ?? 1));
    pressNext.textContent = pw.next;
    const mine = v.lanes?.[race.side];
    // a rival whose kubbs are in the air at you flashes
    const at = new Set(
      (v.many?.attacks ?? [])
        .filter(
          (a: Record<string, any>) =>
            a.to === race.side && a.at > t && !mine?.out,
        )
        .map((a: Record<string, any>) => a.from),
    );
    for (const [L, r] of rows) {
      // (the person has gone from the pitch: their tile says so while they are in)
      const away = !!ctx.away?.(L) && isIn(v.lanes?.[L]);
      if (r.away !== away) {
        r.away = away;
        r.li.dataset.away = away ? "1" : "";
        paint();
      }
      const on = at.has(L) ? "1" : "";
      if (r.li.dataset.atMe !== on) r.li.dataset.atMe = on;
    }
    const f = fieldOf(v, mine);
    const due = race.dueAt();
    // your field cracking: over full as the kubbs land, then the crack, then what is left
    const over = race.cracking(now);
    const { crack } = nextBaton(v, mine, due);
    const words = comingWords(v, mine, due);
    const line = mine?.out
      ? phrase("Out")
      : over
        ? over.stage
          ? phrase("Cracked!")
          : phrase("Too full!")
        : words.line ||
          (f.n >= f.max ? phrase("Full!") : sentence`${f.n} of ${f.max}`);
    const more = over || mine?.out ? "" : words.more;
    const anew =
      comingLine.textContent !== line || comingMore.textContent !== more;
    if (comingLine.textContent !== line) {
      // (a phone held sideways has room for "Next" alone: style.css)
      const [next, rest] = line.split(" throw:");
      comingLine.replaceChildren(
        ...(rest ? [next, h("span", " throw"), `:${rest}`] : [line]),
      );
    }
    if (comingMore.textContent !== more) comingMore.textContent = more;
    comingMore.hidden = !more;
    if (anew) fit(coming);
    const bad = !!over || crack;
    coming.dataset.soon = bad || f.n >= f.max ? "1" : words.line ? "0" : "";
    plate.dataset.full = bad
      ? "3"
      : f.n >= f.max
        ? "2"
        : f.n === f.max - 1
          ? "1"
          : "";
    gauge.set(v, mine, (L: any) => race.colour(L), due, over?.field);
    mineCracks.set(
      over?.stage === 0 ? over.cracks : (mine?.cracks ?? 0),
      v.many?.cracksOut ?? 3,
    );
    const gone = !!race.watch && !!race.own;
    const d = gone ? "out" : String(danger(v, race.side, due));
    if (root.dataset.danger !== d) {
      root.dataset.danger = d;
      warn.textContent = gone
        ? phrase("You're out")
        : d === "2"
          ? phrase("Last crack coming")
          : d === "1"
            ? phrase("One crack left")
            : "";
      warn.hidden = d === "0";
    }
    lights.tick(v, t);
    // (never over the count, GO, a callout or a held race; a watcher needs none)
    const free = t > AFTER_GO && t !== wasAt && !calling;
    wasAt = t;
    const said = tips.at(v, race.watch ? null : race.own, due, now, free);
    if (tip.textContent !== said) tip.textContent = said;
    if (tip.hidden !== !said) {
      tip.hidden = !said;
      // (a phone held sideways has the meter under the callouts: there it is under the plate)
      const under = root.dataset.split
        ? plate.getBoundingClientRect().bottom + 4
        : hit.offsetTop;
      tip.style.top = `${under}px`;
    }
  }

  function update(view: any) {
    race.take(
      view,
      ctx.mySide(),
      ctx.lanes?.() ?? null,
      ctx.lanesFrame?.(),
      ctx.items?.(),
    );
    paint();
    if (!raf) frame();
  }

  function paint() {
    const view = (shown = race.seen());
    const { own, side } = race;
    const me = side;
    const mine = view.lanes?.[me];
    root.dataset.watch = race.watch ? (own ? "out" : "1") : "";
    mineName.hidden = !race.watch;
    if (race.watch) {
      mineName.textContent = nameOf(side);
      plate.style.setProperty("--c", race.colour(side));
    }
    const of = view.many?.cracksOut ?? 3;
    minePips.set(mine);
    mineSaid.textContent = manyLaneWords(nameOf(side), mine, of);
    plate.dataset.out = mine?.out ? "1" : "";
    const all = Object.keys(view.lanes ?? {}).length;
    // (a player who is out has their own place there, whoever they watch)
    const n = placeNow(view, own ?? me);
    place.textContent = n == null ? "" : ordinal(n);
    placeOf.textContent = sentence`of ${all}`;
    // a crack of your own: felt too, where the device can (the callout names whose it was)
    if (
      was &&
      own === side &&
      (mine?.cracks ?? 0) > (was.lanes?.[me]?.cracks ?? 0) &&
      !mine.out
    )
      navigator.vibrate?.([60, 40, 60]);
    tiles.dataset.crowd = all > 8 ? "1" : "";
    const last = lastHit(view, me);
    for (const L of Object.keys(view.lanes ?? {})) {
      if (L === own) continue;
      const lane = view.lanes[L];
      const r = rowOf(L);
      r.li.dataset.on = race.watch && L === side ? "1" : "";
      const f = fieldOf(view, lane);
      r.more.textContent = isIn(lane)
        ? r.away
          ? phrase("away")
          : `${f.n}/${f.max}`
        : lane?.place != null
          ? ordinal(lane.place)
          : "";
      r.cracks.set(lane?.cracks ?? 0, of);
      r.li.dataset.out = isIn(lane) ? "" : "1";
      r.li.dataset.hit = last?.to === L && isIn(lane) ? "1" : "";
      r.said.textContent = manyLaneWords(nameOf(L), lane, of);
    }
    if (was !== view)
      calls.push(
        callouts(was, view, own).map((c) =>
          c.crack && race.cracking() ? { ...c, after: CRACK_SHOW.cracks } : c,
        ),
        performance.now(),
      );
    was = view;
    root.dataset.phase = view.phase;
    root.setAttribute(
      "aria-label",
      sentence`Speed Kubb, ${view.many?.name ?? ""}`,
    );
  }

  return {
    update,
    tick,
    destroy() {
      pause.destroy();
      removeEventListener("resize", clear);
      cancelAnimationFrame(raf);
      root.remove();
    },
  };
}
