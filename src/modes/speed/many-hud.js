// Speed Kubb's second game on the page: up to eight lanes, and the kubbs you knock down land
// on a rival (the engine's modes/speed/many.lua; its view is `need.variant.many` and each
// lane's cracks, incoming and the rest; many-view.js reads it). On a phone, from the top:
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
import { phrase, sentence } from "../../game/translate.js";
import { h } from "../../ui/dom.js";
import { kingGlyph, kubbGlyph } from "./glyphs.js";
import { WORDS, clock } from "./words.js";
import { laneName } from "./race.js";
import { countdown } from "./countdown.js";
import { CRACK_SHOW } from "./race.js";
import { pausedCard } from "./paused.js";
import { makeTips } from "./many-tips.js";
import { makeFlights } from "./many-flight.js";
import {
  Banners,
  duelOf,
  duelWord,
  hasExtras,
  knockoutBanner,
  newAttacks,
  newKnockouts,
  pressureAt,
  rampBanner,
  sendsWords,
  showdownBanner,
} from "./many-extras.js";
import {
  Callouts,
  byTrouble,
  callouts,
  comingWords,
  colourOf,
  danger,
  downNow,
  fieldOf,
  isIn,
  lastHit,
  manyLaneWords,
  nextBaton,
  ordinal,
  placeNow,
  pressureWords,
  tagOf,
  waitingFrom,
  shortName,
} from "./many-view.js";

const html = (tag, cls, inner) => {
  const el = h(`${tag}.${cls}`);
  el.innerHTML = inner;
  return el;
};

// A lane's name: "You", else the race's (a computer's is its bot name, "Club Bot 3", where
// the page's own names for a side stop at B), else the page's.
const RAIL = 280; // the throw's rail on a wide screen (src/game/layout.js railW)
const AFTER_GO = 1200; // ms: GO is away from the screen

// A lane by the one name it has all over the game: "Bot 4", as its tile's number and the
// callouts say it; a person's own.
export function manyName(ctx, view, L, side) {
  if (L === side) return phrase("You");
  const lane = view?.lanes?.[L];
  if (lane?.cpu) return shortName(lane, L);
  return lane?.name ?? laneName(ctx, lane, L, sentence`Lane ${L}`);
}

function cracksRow(cls) {
  const el = h(`span.${cls}`, { "aria-hidden": "true" });
  const dots = [0, 1, 2].map(() => h("i.many-crack"));
  el.append(...dots);
  return {
    el,
    set(n, of = 3) {
      dots.forEach((d, i) => {
        d.hidden = i >= of;
        d.classList.toggle("on", i < n);
      });
    },
  };
}

function pipsRow(cls, king = true) {
  const el = h(`span.${cls}`, { "aria-hidden": "true" });
  const pips = [];
  for (let i = 0; i < 5; i++) {
    const p = html("span", "sp-pip", kubbGlyph());
    pips.push(p);
    el.append(p);
  }
  const k = king ? html("span", "sp-pip sp-king", kingGlyph()) : null;
  if (k) el.append(k);
  return {
    el,
    set(lane) {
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
  const slots = [];
  let was = "";
  return {
    el,
    // `t`: when what is due is judged; `over`: the kubbs of a field cracking now
    set(view, lane, me, t, over = null) {
      const { max } = fieldOf(view, lane);
      const kubbs = [
        ...(over ?? lane?.field ?? []).map((k) => ({ from: k.from, in: true })),
        ...(over
          ? []
          : waitingFrom(lane)
              .slice(0, nextBaton(view, lane, t).lands)
              .map((from) => ({ from, in: false }))),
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
        s.style.setProperty("--c", k ? colourOf(view, k.from, me) : "");
      });
    },
  };
}

export function makeManyHud(ctx, race) {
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
    h("div.many-mine-row", minePips.el, mineCracks.el),
    h("div.many-field-row", gauge.el, coming),
  );
  // the other seven: a row of small tiles, the one in most trouble first, each its number in
  // its colour and its crack dots. The one you hit last is underlined, one whose kubbs are
  // coming at you flashes, one out is crossed out.
  const tiles = h("ol.many-tiles", { "data-test": "many-others" });
  // the showdown: the one rival left, in the tiles' place, set out as yours is under it
  const themName = h("b.many-them-name");
  const themField = fieldRow();
  const themCracks = cracksRow("many-them-cracks");
  const them = h(
    "div.many-them",
    { "data-test": "many-them", hidden: true },
    themName,
    themField.el,
    themCracks.el,
  );
  // the big moments: the kubbs coming faster, a lane out, the showdown (many-extras.js)
  const bannerTitle = h("b.many-banner-title");
  const bannerLine = h("span.many-banner-line");
  const banner = h(
    "div.many-banner",
    { "data-test": "many-banner", role: "status", hidden: true },
    bannerTitle,
    bannerLine,
  );
  const banners = new Banners();
  const flights = makeFlights({ reduced: () => !!ctx.reduced?.() });
  // one callout at a time
  const hit = h("p.many-hit.sp-word", {
    "data-test": "many-hit",
    "aria-live": "polite",
  });
  // in its place while it is empty: what matters now, said once (many-tips.js)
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
    them,
    plate,
    hit,
    tip,
  );

  const rows = new Map();
  const rowOf = (L) => {
    let r = rows.get(L);
    if (r) return r;
    const said = h("span.sp-sr");
    const cracks = cracksRow("many-t-cracks");
    const tag = h("b.many-t-tag", { "aria-hidden": "true" });
    tag.textContent = tagOf(race.view.lanes[L], L);
    const li = h("li.many-t", { "data-lane": L }, said, tag, cracks.el);
    li.style.setProperty("--c", colourOf(race.view, L, race.side));
    r = { li, said, cracks };
    rows.set(L, r);
    return r;
  };

  // the count to GO, as King Race has it
  const lights = countdown(ctx);

  root.append(top, banner, flights.el, lights.el);
  // held while the page is away, as King Race is (paused.js)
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
    let other = null; // the band on MENU's other side, where the tiles go held sideways
    if (menu?.width && menu.left > left && menu.left < right) {
      other = left;
      if (right - (menu.right + 12) > menu.left - 8 - left)
        left = Math.max(left, menu.right + 12);
      else right = Math.min(right, menu.left - 8);
    }
    root.style.setProperty("--many-left", `${Math.round(left)}px`);
    // the middle of the pitch on a wide screen: what the throw's rail leaves (the minimap is
    // at the other edge)
    const rail = m && m.x + m.width / 2 > W / 2 ? -RAIL : RAIL;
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
  let shown = null; // the view the page shows (race.seen)
  let was = null; // the view before, for what happened since
  const calls = new Callouts();
  let calling = null;
  let order = ""; // the tiles as they stand
  let orderedAt = -1e9;

  const nameOf = (L) => manyName(ctx, race.view, L, race.side);

  // The callout now, if it is another one.
  function call(now) {
    const c = calls.at(now);
    if (c === calling) return;
    calling = c;
    hit.className = `many-hit sp-word${c ? ` many-${c.kind}` : ""}`;
    hit.textContent = c?.text ?? "";
    if (!c) return;
    // (again from the start when the same words come twice)
    hit.style.animation = "none";
    void hit.offsetWidth;
    hit.style.animation = "";
  }

  // The tiles in the order of who is in most trouble, a second apart at least: a row that
  // jumps with every baton reads as nothing.
  function sortTiles(now) {
    if (now - orderedAt < 1000) return;
    const next = byTrouble(race.view, race.side);
    const key = next.join("");
    if (key === order) return;
    order = key;
    orderedAt = now;
    tiles.append(...next.map((L) => rowOf(L).li));
  }

  // A big moment now, if it is another one.
  let bannered = null;
  function say(now) {
    const b = banners.at(now);
    if (b === bannered) return;
    bannered = b;
    banner.hidden = !b;
    root.dataset.banner = b ? "1" : "";
    if (!b) return;
    banner.className = `many-banner many-banner-${b.kind}${b.small ? " many-banner-small" : ""}`;
    bannerTitle.textContent = b.title;
    bannerLine.textContent = b.line;
    bannerLine.hidden = !b.line;
    // (in the free band under the block, over the far wall)
    // (on a phone on its side there is no such band: the free corner, by the stylesheet)
    const low = root.clientHeight < 500 && root.clientWidth > root.clientHeight;
    banner.dataset.low = low ? "1" : "";
    // (where the callout is beside the block, under your plate: never over your place)
    const under = root.dataset.split
      ? plate.getBoundingClientRect().bottom + 6
      : hit.getBoundingClientRect().top;
    banner.style.top = low ? "" : `${Math.round(under)}px`;
    banner.style.animation = "none";
    void banner.offsetWidth;
    banner.style.animation = "";
  }

  // The kubbs sent since the last view, each on its way (many-flight.js).
  function fly(old, view) {
    const t = race.race();
    const me = race.side;
    const at = (L) => (duel?.them === L ? them : rowOf(L).li);
    const mid = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    for (const a of newAttacks(old, view)) {
      const known = view.lanes[a.from]?.known ?? t;
      const delay = Math.max(0, Math.min(1500, known - t));
      const ms = Math.max(600, Math.min(1500, a.at - Math.max(t, known)));
      if (a.at < t - 1500) continue; // (a page opened part way)
      flights.send({
        from:
          a.from === me
            ? a.spill
              ? [mid(plate)]
              : spots(old, view, a.n)
            : [mid(at(a.from))],
        to: a.to === me ? gauge.el : at(a.to),
        n: a.n,
        colour: colourOf(view, a.from, me),
        tag: a.from === me ? "" : tagOf(view.lanes[a.from], a.from),
        delay,
        ms,
        kind: a.spill ? "big" : a.from !== me && a.to !== me ? "far" : "",
      });
    }
  }
  // Where the kubbs your last baton knocked down stood, on the screen.
  function spots(old, view, n) {
    const me = race.side;
    const down = new Set(view.lanes[me].last?.field ?? []);
    const far = ctx.lanesFrame?.() === "B" ? 0 : 8;
    const list = (old.lanes[me]?.field ?? []).filter((k) => down.has(k.id));
    while (list.length < Math.min(n, 6))
      list.push({ x: ((list.length % 5) - 2) * 0.7, y: far });
    return list
      .map((k) => ctx.screenOf?.({ x: k.x, y: k.y }))
      .filter((p) => p && Number.isFinite(p.x));
  }

  let duel = null; // the showdown, once two are left (many-extras.js duelOf)
  let duelSaid = false;
  let pressed = null; // the pressure as it was last shown
  function extras(v, t, now) {
    const mine = v.lanes?.[race.side];
    duel = duelOf(v, race.side, t);
    root.dataset.duel = duel ? "1" : "";
    tiles.hidden = !!duel;
    them.hidden = !duel;
    if (duel) {
      const lane = v.lanes[duel.them];
      them.style.setProperty("--c", colourOf(v, duel.them, race.side));
      themName.textContent = nameOf(duel.them);
      themField.set(v, lane, race.side, t);
      themCracks.set(lane.cracks ?? 0, v.many?.cracksOut ?? 3);
      place.textContent = duelWord(duel.place);
      placeOf.textContent = "";
      place.dataset.lead = String(duel.place);
      if (duel.on && !duelSaid) {
        duelSaid = true;
        banners.push(showdownBanner(v, duel), now);
      }
    }
    const { p } = pressureAt(v, mine, t);
    if (
      pressed != null &&
      p > pressed &&
      !duel &&
      v.many.ramp &&
      isIn(mine) &&
      t > AFTER_GO
    )
      banners.push(rampBanner(p), now);
    if (pressed != null && p > pressed)
      press.animate?.([{ transform: "scale(2)" }, { transform: "scale(1)" }], {
        duration: 500,
        easing: "ease-out",
      });
    pressed = p;
    press.textContent = sendsWords(v, mine, t);
    press.dataset.level = String(Math.min(4, p));
    pressNext.textContent = "";
    say(now);
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    tick();
  }

  let cleared = 0;
  let wasAt = null; // the race clock a frame ago: it stands while the race is held
  function tick() {
    pause.tick();
    if (!race.view) return;
    // your own throw's outcome, told once its wood has done it
    if (race.seen() !== shown) paint();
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
    if (hasExtras(v)) extras(v, t, now);
    // a rival whose kubbs are in the air at you flashes
    const at = new Set(
      (v.many?.attacks ?? [])
        .filter((a) => a.to === race.side && a.at > t && !mine?.out)
        .map((a) => a.from),
    );
    for (const [L, r] of rows) {
      const on = at.has(L) ? "1" : "";
      if (r.li.dataset.atMe !== on) r.li.dataset.atMe = on;
    }
    const f = fieldOf(v, mine);
    const due = race.dueAt();
    // your field cracking: over full as the kubbs land, then the crack, then what is left
    const over = race.cracking(now);
    const { crack, lands } = nextBaton(v, mine, due);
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
    if (comingLine.textContent !== line) {
      // (a phone held sideways has room for "Next" alone: style.css)
      const [next, rest] = line.split(" throw:");
      comingLine.replaceChildren(
        ...(rest ? [next, h("span", " throw"), `:${rest}`] : [line]),
      );
    }
    if (comingMore.textContent !== more) comingMore.textContent = more;
    comingMore.hidden = !more;
    const bad = !!over || crack;
    coming.dataset.soon = bad || f.n >= f.max ? "1" : words.line ? "0" : "";
    plate.dataset.full = bad
      ? "3"
      : f.n >= f.max
        ? "2"
        : f.n === f.max - 1
          ? "1"
          : "";
    gauge.set(v, mine, race.side, due, over?.field);
    mineCracks.set(
      over?.stage === 0 ? over.cracks : (mine?.cracks ?? 0),
      v.many?.cracksOut ?? 3,
    );
    const d = String(danger(v, race.side, due));
    if (root.dataset.danger !== d) {
      root.dataset.danger = d;
      warn.textContent =
        d === "2"
          ? phrase("Last crack coming")
          : d === "1"
            ? phrase("One crack left")
            : "";
      warn.hidden = d === "0";
    }
    lights.tick(v, t);
    // (never over the count, GO, a callout or a held race; a watcher needs none)
    const free = t > AFTER_GO && t !== wasAt && !calling && !bannered;
    wasAt = t;
    const said = tips.at(v, ctx.mySide() && race.side, due, now, free);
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

  function update(view) {
    race.take(
      view,
      ctx.mySide() ?? "A",
      ctx.lanes?.() ?? null,
      ctx.lanesFrame?.(),
    );
    paint();
    if (!raf) frame();
  }

  function paint() {
    const view = (shown = race.seen());
    const me = race.side;
    const mine = view.lanes?.[me];
    const of = view.many?.cracksOut ?? 3;
    minePips.set(mine);
    mineSaid.textContent = manyLaneWords(phrase("You"), mine, of);
    plate.dataset.out = mine?.out ? "1" : "";
    const all = Object.keys(view.lanes ?? {}).length;
    const n = placeNow(view, me);
    place.textContent = n == null ? "" : ordinal(n);
    placeOf.textContent = sentence`of ${all}`;
    // a crack of your own: felt too, where the device can (the callout names whose it was)
    if (
      was &&
      (mine?.cracks ?? 0) > (was.lanes?.[me]?.cracks ?? 0) &&
      !mine.out
    )
      navigator.vibrate?.([60, 40, 60]);
    if (was && was !== view && hasExtras(view)) {
      fly(was, view);
      for (const k of newKnockouts(was, view)) {
        banners.push(knockoutBanner(view, k, me), performance.now());
        rowOf(k.lane).li.animate?.(
          [
            { transform: "scale(1)" },
            { transform: "scale(1.7) rotate(-8deg)", offset: 0.3 },
            { transform: "scale(1)" },
          ],
          { duration: 600, easing: "ease-out" },
        );
      }
    }
    const last = lastHit(view, me);
    for (const L of Object.keys(view.lanes ?? {})) {
      if (L === me) continue;
      const lane = view.lanes[L];
      const r = rowOf(L);
      r.cracks.set(lane?.cracks ?? 0, of);
      r.li.dataset.out = isIn(lane) ? "" : "1";
      r.li.dataset.hit = last?.to === L && isIn(lane) ? "1" : "";
      r.said.textContent = manyLaneWords(nameOf(L), lane, of);
    }
    if (was !== view)
      calls.push(
        callouts(was, view, me).map((c) =>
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
      flights.destroy();
      removeEventListener("resize", clear);
      cancelAnimationFrame(raf);
      root.remove();
    },
  };
}
