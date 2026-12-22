// Speed Kubb's second game on the page: up to eight lanes, and the kubbs you knock down land
// on a rival (the engine's modes/speed/many.lua; its view is `need.variant.many` and each
// lane's cracks, incoming and the rest). What a player reads at a glance on a phone:
//
//          2:07.4         ×2  next ×3 in 0:23        the clock and the pressure
//    ┌─────────────────────────────────┐
//    │ You  ▮▮▮▯▯ ♛   ● ● ○            │             your five, your cracks out of three
//    │ ▼ 3 coming · lands in 1.2 s     │             what is about to land on you, and when
//    └─────────────────────────────────┘
//      You hit Club Bot 3 · 6 of 8 in                 who your kubbs went to, who is left
//    Club Bot 2   ▮▮▯▯▯ ●○○ ▼2                         the other seven, a line each
//
// The hit you send and the hit you take play as short words under your plate, never over
// the throw. The name of the game is the engine's one field (many.name), never written here.
import { h } from "../../ui/dom.js";
import { kingGlyph, kubbGlyph } from "./glyphs.js";
import { WORDS, clock } from "./words.js";
import { laneName } from "./race.js";
import { pausedCard } from "./paused.js";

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

// A lane's kubbs down on the pitch it plays now (a clear sets up a fresh one: its splits
// run on across them, so King Race's progress is not this).
export const downNow = (lane) =>
  Math.max(0, Math.min(5, 5 - (lane?.left ?? 5)));

// The place of a lane that is out: the engine's (4.0.8 `place`), else after every lane
// still in.
export const placeOut = (view, L = view?.lane) =>
  view?.lanes?.[L]?.place ?? stillIn(view) + 1;

// The lanes in the view's order, yours first.
export function lanesOf(view) {
  const all = Object.keys(view?.lanes ?? {}).sort();
  const me = view?.lane ?? "A";
  return [me, ...all.filter((L) => L !== me)];
}

// How many lanes are still in.
export const stillIn = (view) =>
  Object.values(view?.lanes ?? {}).filter((l) => !l.out && l.time == null)
    .length;

// The next of the kubbs flying at lane L: { n, at } of the soonest attack still in the air,
// or null. `now` is the race clock.
export function nextLanding(view, L, now) {
  let best = null;
  for (const a of view?.many?.attacks ?? []) {
    if (a.to !== L || a.at <= now) continue;
    if (!best || a.at < best.at) best = { n: a.n, at: a.at, from: a.from };
  }
  return best;
}

// The last lane your kubbs went to, or null.
export function lastHit(view, L) {
  const list = (view?.many?.attacks ?? []).filter((a) => a.from === L);
  return list.at(-1) ?? null;
}

// The pressure in words: "×2", and when it next rises ("next ×3 in 0:23"), or null.
export function pressureWords(many, now) {
  if (!many) return { now: "", next: "" };
  const p = many.pressure ?? 1;
  const next =
    many.pressureNext != null && many.pressureNext > now
      ? `x${p + 1} in ${Math.ceil((many.pressureNext - now) / 1000)} s`
      : "";
  // ("x": the display face has no multiplication sign)
  return { now: `x${p}`, next };
}

export const ordinal = (n) =>
  n +
  (n % 10 === 1 && n % 100 !== 11
    ? "st"
    : n % 10 === 2 && n % 100 !== 12
      ? "nd"
      : n % 10 === 3 && n % 100 !== 13
        ? "rd"
        : "th");

// A lane in words for a screen reader.
export function manyLaneWords(label, lane, cracksOut = 3) {
  if (lane?.out) return `${label}: out`;
  const n = downNow(lane);
  const c = lane?.cracks ?? 0;
  const inc = lane?.incoming ?? 0;
  return `${label}: ${n} of 5 kubbs down, ${c} of ${cracksOut} cracks${inc ? `, ${inc} coming` : ""}`;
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

export function makeManyHud(ctx, race) {
  const root = h("div.sp.many", { "data-test": "many-hud" });
  const time = h("b.sp-time.sp-word", { "data-test": "speed-clock" });
  const press = h("b.many-press.sp-word", { "data-test": "many-pressure" });
  const pressNext = h("span.many-press-next.sp-word");
  const head = h(
    "div.many-head",
    time,
    h("span.many-press-box", press, pressNext),
  );

  // yours: the plate
  const mineSaid = h("span.sp-sr");
  const minePips = pipsRow("many-mine-pips sp-track");
  const mineCracks = cracksRow("many-mine-cracks");
  const coming = h("p.many-coming.sp-word", { "data-test": "many-coming" });
  const plate = h(
    "div.many-plate",
    { "data-test": "many-mine" },
    mineSaid,
    h(
      "div.many-mine-row",
      h("b.many-you.sp-word", { "aria-hidden": "true" }, "You"),
      minePips.el,
      mineCracks.el,
    ),
    coming,
  );
  // the other seven: a row of small tiles, three crack dots each and no name. The one you
  // hit last is lit, one whose kubbs are coming at you flashes red, one out goes dark.
  const tiles = h("ol.many-tiles", { "data-test": "many-others" });
  // the hit line: one hit at a time, the only place a rival's name shows
  const hit = h("p.many-hit.sp-word", {
    "data-test": "many-hit",
    "aria-live": "polite",
  });
  const side = h("div.many-side", tiles, hit);
  const top = h("div.many-top", h("div.many-row", head, side), plate);

  const rows = new Map();
  const rowOf = (L) => {
    let r = rows.get(L);
    if (r) return r;
    const said = h("span.sp-sr");
    const cracks = cracksRow("many-t-cracks");
    const li = h("li.many-t", { "data-lane": L }, said, cracks.el);
    tiles.append(li);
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
    if (menu?.width && menu.left > left && menu.left < right) {
      if (right - (menu.right + 12) > menu.left - 8 - left)
        left = Math.max(left, menu.right + 12);
      else right = Math.min(right, menu.left - 8);
    }
    root.style.setProperty("--many-left", `${Math.round(left)}px`);
    root.style.setProperty(
      "--many-right",
      `${Math.max(8, Math.round(W - right))}px`,
    );
  };
  addEventListener("resize", clear);

  let raf = 0;
  let lit = -1;
  let goneAt = null;
  let seen = 0; // events taken, by count of attacks seen
  let seenCracks = null;
  let seenClears = null;
  let seenOut = null;
  let outAt = null; // { place, of } when your lane went out

  const nameOf = (L) => manyName(ctx, race.view, L, race.side);

  // A hit or a moment on the hit line: the newest replaces the one before.
  function say(text, cls) {
    hit.className = `many-hit sp-word ${cls}`;
    hit.textContent = text;
    // (again from the start when the same words come twice)
    hit.style.animation = "none";
    void hit.offsetWidth;
    hit.style.animation = "";
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    tick();
  }

  let cleared = 0;
  function tick() {
    const v = race.view;
    if (!v) return;
    // (the minimap's place is known once the game has laid out: look again now and then)
    if (performance.now() - cleared > 1000) {
      cleared = performance.now();
      clear();
    }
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
    if (mine?.out)
      coming.textContent = outAt
        ? `You're out · ${ordinal(outAt.place)} of ${outAt.of}`
        : "You're out";
    else if (inc > 0) {
      coming.textContent = next
        ? `▼ ${inc} coming · lands in ${((next.at - t) / 1000).toFixed(1)} s`
        : `▼ ${inc} waiting · lands on your next baton`;
    } else
      coming.textContent =
        t < (v.many?.graceUntil ?? 0)
          ? "Nothing coming · no cracks yet"
          : "Nothing coming";
    coming.dataset.soon = next && next.at - t < 1000 ? "1" : inc > 0 ? "0" : "";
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
    const me = race.side;
    const mine = view.lanes?.[me];
    const of = view.many?.cracksOut ?? 3;
    minePips.set(mine);
    mineCracks.set(mine?.cracks ?? 0, of);
    mineSaid.textContent = manyLaneWords("You", mine, of);
    plate.dataset.out = mine?.out ? "1" : "";
    const last = lastHit(view, me);
    for (const L of lanesOf(view).slice(1)) {
      const lane = view.lanes[L];
      const r = rowOf(L);
      r.cracks.set(lane?.cracks ?? 0, of);
      r.li.dataset.out = lane?.out ? "1" : "";
      r.li.dataset.hit = last?.to === L && !lane?.out ? "1" : "";
      r.said.textContent = manyLaneWords(nameOf(L), lane, of);
    }
    // the moments: each attack once, from you or on you; a clear; a crack; out
    const attacks = view.many?.attacks ?? [];
    if (seenCracks != null) {
      for (const a of attacks.slice(seen)) {
        if (a.from === me) say(`${a.n} → ${nameOf(a.to)}`, "many-sent");
        else if (a.to === me) say(`${a.n} ← ${nameOf(a.from)}`, "many-taken");
      }
      if ((mine?.clears ?? 0) > seenClears)
        say("Cleared · a crack healed", "many-clear");
      if ((mine?.cracks ?? 0) > seenCracks) say("Cracked", "many-cracked");
      for (const L of lanesOf(view).slice(1))
        if (view.lanes[L]?.out && !seenOut.has(L))
          say(`${nameOf(L)} is out`, "many-ko");
    }
    if (mine?.out && !outAt)
      outAt = {
        place: placeOut(view),
        of: Object.keys(view.lanes ?? {}).length,
      };
    seen = attacks.length;
    seenCracks = mine?.cracks ?? 0;
    seenClears = mine?.clears ?? 0;
    seenOut = new Set(lanesOf(view).filter((L) => view.lanes[L]?.out));
    root.dataset.phase = view.phase;
    root.setAttribute("aria-label", `Speed Kubb, ${view.many?.name ?? ""}`);
    if (!raf) frame();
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
