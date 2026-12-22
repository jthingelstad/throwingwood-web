// King Race over the pitch: the race clock, both races at a glance under it, and the
// lights that count everybody down to GO. Floating words with an ink edge, no plates:
// the thumb throws at the bottom of the screen, the eye checks the top.
//
//        1:07.9                 the clock: yours, running until your king is down
//     0.8 s ahead               who leads, in kubbs or, level on kubbs, in seconds
//   You   ▮▮▮▯▯ ♛  12           your five and the king, your batons
//   Rob   ▮▮▯▯▯ ♛  14           theirs, smaller
import { h } from "../../ui/dom.js";
import { batonGlyph, kingGlyph, kubbGlyph } from "./glyphs.js";
import { WORDS, clock, progressOf, standing } from "./words.js";
import { laneName } from "./race.js";

const html = (tag, cls, inner) => {
  const el = h(`${tag}.${cls}`);
  el.innerHTML = inner;
  return el;
};

// A lane in words: "You: 3 of 5 kubbs down, 7 batons", then the king's state.
export function laneWords(label, lane) {
  const n = Math.min(5, progressOf(lane));
  const b = lane?.batons ?? 0;
  const king =
    lane?.time != null
      ? ", king down"
      : lane?.out
        ? ", out"
        : lane?.kingOpen
          ? ", king open"
          : "";
  return `${label}: ${n} of 5 kubbs down, ${b} baton${b === 1 ? "" : "s"}${king}`;
}

function laneRow(who) {
  const pips = [];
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
    update(lane, label) {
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

export function makeHud(ctx, race) {
  const root = h("div.sp", { "data-test": "speed-hud" });
  const time = h("b.sp-time.sp-word", { "data-test": "speed-clock" });
  const gap = h("p.sp-gap.sp-word", { "aria-live": "polite" });
  const me = laneRow("me");
  const them = laneRow("them");
  const lanes = h("div.sp-lanes", me.row, them.row);
  const top = h("div.sp-top", time, gap, lanes);
  // the count to GO: the hall's lights on the far wall count it too (speedway.js)
  const lights = h("div.sp-lights", {
    "data-test": "speed-lights",
    hidden: true,
  });
  const go = h("b.sp-go.sp-word");
  lights.append(go);
  // a race against the computer held while the page was away: it goes on when the
  // player says so, not mid-swing the moment the phone comes back
  const pausedWord = h("b.sp-paused-word.sp-word", WORDS.paused);
  const goOn = h(
    "button.sp-rematch",
    { type: "button", "data-test": "speed-go-on" },
    WORDS.goOn,
  );
  const paused = h(
    "div.sp-paused",
    {
      "data-test": "speed-paused",
      role: "dialog",
      "aria-label": WORDS.paused,
      hidden: true,
    },
    pausedWord,
    goOn,
  );
  const showPaused = (on) => {
    if (paused.hidden === !on) return;
    paused.hidden = !on;
    if (on) goOn.focus({ preventScroll: true });
  };
  goOn.addEventListener("click", () => {
    ctx.resume?.();
    showPaused(false);
  });
  const onVisible = () => {
    if (document.hidden && ctx.pause?.()) showPaused(true);
  };
  document.addEventListener("visibilitychange", onVisible);
  // where MENU stands across this layer, for the row held sideways (style.css): it
  // moves with a notch's inset, which the strip's own grid does not know
  const aroundMenu = () => {
    const m = document.querySelector(".menu-btn");
    if (!m || !root.isConnected) return;
    const r = m.getBoundingClientRect();
    const R = root.getBoundingClientRect();
    if (!r.width) return;
    root.style.setProperty("--sp-menu-l", `${Math.round(r.left - R.left)}px`);
    root.style.setProperty("--sp-menu-w", `${Math.round(r.width)}px`);
  };
  addEventListener("resize", aroundMenu);
  // upright, the strip stands centred under the clock, nudged left only as far as it
  // must to keep clear of the minimap at the top right
  let shift = 0;
  const clearOfMap = () => {
    const sideways = matchMedia(
      "(max-height: 500px) and (orientation: landscape)",
    ).matches;
    const m = ctx.minimap?.();
    const b = lanes.getBoundingClientRect();
    const R = root.getBoundingClientRect();
    let want = 0;
    if (
      !sideways &&
      m &&
      m.y < b.bottom - R.top &&
      m.y + m.height > b.top - R.top
    ) {
      const left = b.left - R.left - shift;
      const right = b.right - R.left - shift;
      const room = m.x - 8;
      if (right > room) want = -Math.min(right - room, Math.max(0, left - 6));
    }
    if (want === shift) return;
    shift = want;
    lanes.style.setProperty("--sp-shift", `${Math.round(shift)}px`);
  };
  addEventListener("resize", clearOfMap);
  root.append(top, lights, paused);
  ctx.root.append(root);

  let raf = 0;
  let lit = -1;
  let goneAt = null;
  let counted = false; // saw the count: GO shows; joined partway, it does not
  const reduced = () => ctx.reduced?.();

  function frame() {
    raf = requestAnimationFrame(frame);
    tick();
  }

  // The clock and the lights, every frame: the only things here that move by themselves.
  function tick() {
    const v = race.view;
    if (!v) return;
    const t = race.now();
    const counting = v.phase === "ready" || v.phase === "countdown" || t < 0;
    time.textContent = clock(Math.max(0, t));
    time.classList.toggle("sp-stopped", race.mine?.time != null);
    if (counting) {
      counted = true; // a rematch's count starts the window afresh
      if (t < 0) goneAt = null;
    } else if (goneAt == null && v.phase !== "ready")
      goneAt = performance.now() - (counted ? 0 : 900);
    // the lights: three come on a second apart, then all go green at GO
    if (counting || (goneAt != null && performance.now() - goneAt < 900)) {
      lights.hidden = false;
      const C = v.countdown ?? 3000;
      // 3, 2, 1 a second apart (of the countdown's length), then GO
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
          navigator.vibrate?.(40);
        } else if (n > 0) ctx.sound?.zap?.(0.5);
      }
      lights.classList.toggle("sp-calm", !!reduced());
    } else {
      lights.hidden = true;
    }
  }

  function update(view) {
    race.take(view, ctx.mySide() ?? "A", ctx.lanes?.() ?? null);
    const mine = race.mine;
    const theirs = race.theirs;
    me.update(mine, "You");
    // the name the page gives the side (the computer's too), as the end screen has it
    them.update(theirs, laneName(ctx, theirs, race.other, "Them"));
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
    root.setAttribute("aria-label", `Speed Kubb, ${WORDS.game}`);
    aroundMenu();
    clearOfMap();
    if (!raf) frame();
  }

  return {
    update,
    tick,
    destroy() {
      document.removeEventListener("visibilitychange", onVisible);
      removeEventListener("resize", aroundMenu);
      removeEventListener("resize", clearOfMap);
      cancelAnimationFrame(raf);
      root.remove();
    },
  };
}
