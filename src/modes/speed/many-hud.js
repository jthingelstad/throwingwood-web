// Speed Kubb's second game on the page: up to eight lanes, and the kubbs you knock down land
// on a rival (the engine's modes/speed/many.lua; its view is `need.variant.many` and each
// lane's cracks, incoming and the rest; many-view.js reads it). On a phone, from the top:
//
//    1st of 8     0:53.7                             your place, always, then the clock
//                 x1  x2 in 37 s                     and the pressure
//    [7 ●●○] [4 ●●○] [2 ●○○] ...                     the rivals, most trouble first, by number
//    [Bot 8] [ You ▮▮▯▯▯ ♛  ●○○ ] [Bot 2]             your plate, a real rival either side
//            [ 4|6|_|_|_  2 in 1.2 s ]            your field: who sent each kubb, what is
//                                                 coming next into it, and how full it is
//    You cracked Bot 4                               one short callout at a time
//
// Nothing here is over the throw. The name of the game is the engine's one field (many.name),
// never written here.
import { h } from "../../ui/dom.js";
import { kingGlyph, kubbGlyph } from "./glyphs.js";
import { WORDS, clock } from "./words.js";
import { laneName } from "./race.js";
import { pausedCard } from "./paused.js";
import { makeMiniLane } from "./mini-lane.js";
import {
  Callouts,
  byTrouble,
  callouts,
  colourOf,
  danger,
  crackComing,
  downNow,
  fieldOf,
  isIn,
  lastHit,
  manyLaneWords,
  nextLanding,
  ordinal,
  placeNow,
  placeOut,
  pressureWords,
  shortName,
  tagOf,
  waitingFrom,
} from "./many-view.js";

const html = (tag, cls, inner) => {
  const el = h(`${tag}.${cls}`);
  el.innerHTML = inner;
  return el;
};

// A lane's name: "You", else the race's (a computer's is its bot name, "Club Bot 3", where
// the page's own names for a side stop at B), else the page's.
export function manyName(ctx, view, L, side) {
  if (L === side) return "You";
  const lane = view?.lanes?.[L];
  return lane?.name ?? laneName(ctx, lane, L, `Lane ${L}`);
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
// sender's number, one on its way hollow, in the slot it will take.
function fieldRow() {
  const el = h("span.many-field", {
    "aria-hidden": "true",
    "data-test": "many-field",
  });
  const slots = [];
  let was = "";
  return {
    el,
    set(view, lane, me) {
      const { max } = fieldOf(view, lane);
      const kubbs = [
        ...(lane?.field ?? []).map((k) => ({ from: k.from, in: true })),
        ...waitingFrom(lane).map((from) => ({ from, in: false })),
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
  const coming = h("p.many-coming.sp-word", { "data-test": "many-coming" });
  const gauge = fieldRow();
  const crackWord = h("p.many-crack-word.sp-word", {
    "data-test": "many-crack-word",
    hidden: true,
  });
  const plate = h(
    "div.many-plate",
    { "data-test": "many-mine" },
    mineSaid,
    h("div.many-mine-row", minePips.el, mineCracks.el),
    h("div.many-field-row", gauge.el, coming),
  );
  // the two rivals beside you, from above (a phone held upright; the hall has them else)
  const minis = [makeMiniLane("l"), makeMiniLane("r")];
  // the other seven: a row of small tiles, the one in most trouble first, each its number in
  // its colour and its crack dots. The one you hit last is underlined, one whose kubbs are
  // coming at you flashes, one out is crossed out.
  const tiles = h("ol.many-tiles", { "data-test": "many-others" });
  // one callout at a time
  const hit = h("p.many-hit.sp-word", {
    "data-test": "many-hit",
    "aria-live": "polite",
  });
  const top = h(
    "div.many-top",
    h("div.many-row", placeBox, head),
    tiles,
    h("div.many-lanes", minis[0].el, plate, minis[1].el),
    hit,
    crackWord,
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
  const lights = h("div.sp-lights", { hidden: true });
  const go = h("b.sp-go.sp-word");
  lights.append(go);

  root.append(top, lights);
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
  let lit = -1;
  let goneAt = null;
  let shown = null; // the view the page shows (race.seen)
  let cracking = 0;
  let was = null; // the view before, for what happened since
  const calls = new Callouts();
  let calling = null;
  let order = ""; // the tiles as they stand
  let orderedAt = -1e9;
  let outAt = null; // { place, of } when your lane went out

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

  // The rivals beside you on their small pitches.
  function drawMinis(now) {
    if (!minis[0].el.offsetParent && !minis[1].el.offsetParent) return;
    race.beside(now).forEach((L, i) => {
      if (!L) return;
      minis[i].draw(race.piecesAt(L, now), {
        key: race.moving(L, now) ? null : `${L}${race.movedAt(L)}`,
        colourOf: (p) => {
          const k = race.view.lanes[L].field?.find((k) => k.id === p.id);
          return k ? colourOf(race.view, k.from, race.side) : null;
        },
      });
    });
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    tick();
  }

  let cleared = 0;
  function tick() {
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
    drawMinis(now);
    const t = race.race();
    const counting = v.phase === "ready" || v.phase === "countdown" || t < 0;
    time.textContent = clock(Math.max(0, t));
    const pw = pressureWords(v.many, t);
    press.textContent = pw.now;
    press.dataset.level = String(Math.min(4, v.many?.pressure ?? 1));
    pressNext.textContent = pw.next;
    const mine = v.lanes?.[race.side];
    const next = nextLanding(v, race.side, t);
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
    const inc = mine?.incoming ?? 0;
    const f = fieldOf(v, mine);
    const crack = crackComing(v, mine, t);
    let say;
    if (mine?.out) say = "Out";
    else if (inc > 0) {
      const when = next ? `${((next.at - t) / 1000).toFixed(1)} s` : "next";
      say = crack ? `Crack ${when}` : `${inc} ${next ? "in " : ""}${when}`;
    } else say = f.n >= f.max ? "Full!" : `${f.n} of ${f.max}`;
    if (coming.textContent !== say) coming.textContent = say;
    coming.dataset.soon = crack || f.n >= f.max ? "1" : inc > 0 ? "0" : "";
    plate.dataset.full = crack
      ? "3"
      : f.n >= f.max
        ? "2"
        : f.n === f.max - 1
          ? "1"
          : "";
    const d = String(danger(v, race.side, t));
    if (root.dataset.danger !== d) {
      root.dataset.danger = d;
      warn.textContent =
        d === "2" ? "Last crack coming" : d === "1" ? "One crack left" : "";
      warn.hidden = d === "0";
    }
    // the lights
    if (counting || (goneAt != null && performance.now() - goneAt < 900)) {
      lights.hidden = false;
      const C = v.countdown ?? 3000;
      const n =
        v.phase === "ready"
          ? 0
          : t >= 0
            ? 4
            : Math.min(3, Math.max(1, Math.floor(((t + C) / C) * 3) + 1));
      if (n !== lit) {
        lit = n;
        go.textContent =
          n === 4 ? WORDS.go : n === 0 ? WORDS.ready : String(4 - n);
        go.className = `sp-go sp-word${n === 4 ? " sp-hot" : n > 0 ? " sp-num" : ""}`;
        if (n === 4) {
          goneAt ??= performance.now();
          ctx.sound?.chord?.();
        } else if (n > 0) ctx.sound?.zap?.(0.5);
      }
    } else lights.hidden = true;
    if (counting) goneAt = null;
    else goneAt ??= performance.now() - 900;
  }

  function update(view) {
    race.take(view, ctx.mySide() ?? "A", ctx.lanes?.() ?? null);
    paint();
    if (!raf) frame();
  }

  function paint() {
    const view = (shown = race.seen());
    const me = race.side;
    const mine = view.lanes?.[me];
    const of = view.many?.cracksOut ?? 3;
    minePips.set(mine);
    mineCracks.set(mine?.cracks ?? 0, of);
    mineSaid.textContent = manyLaneWords("You", mine, of);
    plate.dataset.out = mine?.out ? "1" : "";
    const all = Object.keys(view.lanes ?? {}).length;
    const n = placeNow(view, me);
    place.textContent = n == null ? "" : ordinal(n);
    placeOf.textContent = `of ${all}`;
    gauge.set(view, mine, me);
    // a crack of your own: said large, once
    if (
      was &&
      (mine?.cracks ?? 0) > (was.lanes?.[me]?.cracks ?? 0) &&
      !mine.out
    ) {
      crackWord.textContent = "Cracked";
      crackWord.hidden = false;
      crackWord.style.animation = "none";
      void crackWord.offsetWidth;
      crackWord.style.animation = "";
      clearTimeout(cracking);
      cracking = setTimeout(() => (crackWord.hidden = true), 1100);
      navigator.vibrate?.([60, 40, 60]);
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
    race.beside().forEach((L, i) =>
      minis[i].set(
        L
          ? {
              name: shortName(view.lanes[L], L),
              colour: colourOf(view, L, me),
              out: !isIn(view.lanes[L]),
            }
          : {},
      ),
    );
    if (was !== view) calls.push(callouts(was, view, me), performance.now());
    was = view;
    if (mine?.out && !outAt) outAt = { place: placeOut(view), of: all };
    root.dataset.phase = view.phase;
    root.setAttribute("aria-label", `Speed Kubb, ${view.many?.name ?? ""}`);
  }

  return {
    update,
    tick,
    destroy() {
      pause.destroy();
      clearTimeout(cracking);
      removeEventListener("resize", clear);
      cancelAnimationFrame(raf);
      root.remove();
    },
  };
}
