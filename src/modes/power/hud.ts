// Power Kubb's parts over the pitch: the meter for both sides, the tray of moves, the
// aiming of a move, what the other player bought, and the feed to the pitch's own
// effects (fx.ts).
//
// The meter is on the left edge, away from the throw's bar on the right: two tubes on one
// scale, yours wide and theirs thin, ten cells of 60. The page shows a view only when the
// throw behind it has been shown (docs/MODES.md); then each amount flies from the kubb or
// baton that paid it into its tube. Nothing here waits: every flight is a picture over a
// state the engine already has, so the next throw may start at any time.
import type { ModeContext } from "../types.ts";
import type { Spot } from "../../engine/answers.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { focusLayer, typing } from "../../ui/game-focus.ts";
import { keyIs, keysFor } from "../../game/inputs.ts";
import { world } from "./fx.ts";
import { TEAM } from "../../render/palette.ts";
import {
  aimWords,
  boltSvg,
  doesOf,
  iconOf,
  multiWord,
  nextUp,
  payout,
  reached,
  trayOrder,
  whyNot,
  whyWords,
} from "./moves.ts";

export const tune = {
  stagger: 0.11, // s between a throw's amounts
  rise: 0.2, // s an amount stands over what paid it
  fly: 0.42, // s it takes to the tube
  ease: 13, // a tube's catch-up rate, 1/s
  got: 1.7, // s a move newly within reach is named
  call: 2100, // ms the other player's purchase shows
  look: 1700, // ms the whole pitch stays up to show where a move went
  pick: 46, // px: how near a tap must come to a kubb
  size: { 10: 25, 20: 32, 50: 46 }, // px, an amount's type
};

const other = (s: string) => (s === "A" ? "B" : "A");
const svg = (tag: string, html: string) => {
  const el = h(tag, { "aria-hidden": "true" });
  el.innerHTML = html;
  return el;
};
const smooth = (u: number) => u * u * (3 - 2 * u);

// Does a spot look like one the engine would take? It colours the ring and refuses nothing.
export function spotOk(area: Record<string, any>, at: Spot | null) {
  if (!area || !at) return false;
  if (at.x < area.x0 || at.x > area.x1 || at.y < area.y0 || at.y > area.y1)
    return false;
  return !(area.keep || []).some(
    (k: { r: number; x: number; y: number }) =>
      Math.hypot(at.x - k.x, at.y - k.y) < k.r,
  );
}

// The ground lit while a point move is aimed: the move's `targets`, or with none the
// buyer's own half, clear of the king and of every standing kubb. A picture only: the engine takes or refuses the spot (its `why`).
export function boulderArea(
  view: Record<string, any>,
  items: any[] = [],
  m: any = null,
  shown: (...args: any[]) => any = (p) => p,
) {
  const T = m?.targets;
  if (T?.keep) {
    // the engine's own bounds, turned to the end the pitch is seen from
    const a = shown({ x: T.x0, y: T.y0 }),
      b = shown({ x: T.x1, y: T.y1 });
    return {
      x0: Math.min(a.x, b.x),
      x1: Math.max(a.x, b.x),
      y0: Math.min(a.y, b.y),
      y1: Math.max(a.y, b.y),
      r: T.r,
      keep: T.keep.map((k: { r: number; x: number; y: number }) => ({
        ...shown(k),
        r: k.r + T.r,
      })),
    };
  }
  const { r = 0.35, king = 1 } = view?.boulder ?? {};
  const keep = items
    .filter((i) => (i.kind === "kubb" || i.kind === "king") && i.y < 5.5)
    .map((i) => ({ x: i.x, y: i.y, r: r + (i.kind === "king" ? king : 0.1) }));
  return { x0: -2.25, x1: 2.25, y0: 0.25, y1: 4, r, keep };
}

// A move's targets with a place on the pitch each: the engine's ids, found among the
// pieces shown. One that lies nowhere (a kubb out of the game) has no place and no ring.
export function targetsOf(
  m: Record<string, any>,
  items: any[] = [],
  shown: (...args: any[]) => any = (p) => p,
) {
  return (m.targets ?? [])
    .map((t: Record<string, any>) => (typeof t === "object" ? t : { kubb: t }))
    .map((t: Record<string, any>) => {
      const it = items.find((i) => i.id === t.kubb);
      if (it) return { ...t, x: it.x, y: it.y };
      return Number.isFinite(t.x) ? shown(t) : t;
    });
}

// The mode's `hud`: one panel for the side this device plays, made again when that changes.
// event(e) is the feed from the mode's `moments`.
export function hud(ctx: ModeContext, fx: any) {
  const taught = { earn: false, spend: false };
  let panel: any = null,
    me: any;
  return {
    update(view: any, need: any) {
      const now = ctx.mySide();
      if (!panel || now !== me) {
        panel?.destroy();
        me = now;
        panel = makePanel({ ctx, fx, me, taught });
      }
      panel.take(view, need);
    },
    event: (e: any) => panel?.event(e),
    back: () => !!panel?.back(), // the shell's Escape: true when this took it
    choosing: () => !!panel?.choosing(),
    pad: (action: any) => !!panel?.pad(action),
    destroy() {
      panel?.destroy();
      panel = null;
    },
  };
}

function makePanel({
  ctx,
  fx,
  me,
  taught,
}: {
  ctx?: any;
  fx?: any;
  me?: any;
  taught?: any;
}) {
  const { root } = ctx;
  const reduced = ctx.reduced();
  const colors = { A: TEAM.A.fill, B: TEAM.B.fill };
  const project = (x: any, y: any, z: number) => fx.project(x, y, z);
  const unproject = (x: any, y: any) => fx.unproject(x, y);
  const mine = me ?? "A";
  let view: any = null,
    over = false,
    canBuy = false,
    batch: any[] = [], // the last action's events, let go together on the next frame
    aiming: any = null, // the move being aimed
    trayOpen = false,
    seen: Record<string, any> = {}, // each tube's last settled value, for "within reach"
    layout = "",
    raf = 0,
    last = 0;
  const pend = { A: 0, B: 0 }; // earned but still in the air
  const shown = { A: 0, B: 0 };
  const flights: any[] = [];

  // ---------- the parts ----------
  const tube = (side: string, cls: string) => {
    const num = h("div.pw-num.pw-word", "0");
    const fill = h("div.pw-fill"),
      edge = h("div.pw-edge"),
      cost = h("div.pw-cost"),
      hot = h("div.pw-hot");
    fill.append(hot);
    const body = h("div.pw-tube", fill, cost, h("div.pw-cells"), edge);
    const el = h(`div.pw-col.${cls}`, num, body);
    el.style.setProperty("--c", (colors as Record<string, any>)[side]);
    return { el, num, fill, edge, cost, hot, body, text: "0", heat: 0 };
  };
  const tubes: Record<string, any> = {
    [mine]: tube(mine, "pw-me"),
    [other(mine)]: tube(other(mine), "pw-them"),
  };
  const next = svg("i", "");
  next.className = "pw-next pw-disc";
  next.hidden = true;
  tubes[other(mine)].el.append(next);
  const spendWord = h("span", phrase("Spend"));
  const spend = h("span.pw-spend", h("kbd.pw-key", "P"), spendWord);
  const dock = h(
    "button.pw-dock",
    { type: "button", onclick: () => toggle(), "data-test": "power-meter" },
    h("div.pw-tubes", tubes[mine].el, tubes[other(mine)].el),
    spend,
  );
  const tip = h("div.pw-tip", { role: "status" });
  const armedEl = h("div.pw-armed", {
    hidden: true,
    "data-test": "power-armed",
  });
  const el = h("div.pw", armedEl, dock, tip);
  root.append(el);
  let shade: any = null,
    tray: any = null,
    pick: any = null,
    call: any = null,
    armedMove: any = null,
    tipUntil = 0;

  const local = (r: any) => {
    const o = el.getBoundingClientRect();
    return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
  };
  // Where the top of a side's fill is now, on the page.
  const tipOf = (side: string) => {
    const r = local(tubes[side].body.getBoundingClientRect());
    return {
      x: r.x + r.w / 2,
      y:
        r.y +
        r.h *
          (1 -
            Math.min(
              1,
              (shown as Record<string, any>)[side] / (view?.cap || 600),
            )),
    };
  };

  function say(words: any, seconds = 4) {
    tip.textContent = words;
    const r = local(dock.getBoundingClientRect());
    // low on the screen, where the arc is nearest and the target is not
    tip.style.left = `${r.x + r.w + 10}px`;
    tip.style.bottom = `${el.clientHeight - r.y - r.h + 4}px`;
    tip.classList.add("on");
    tipUntil = clock() + seconds;
  }
  const clock = () => performance.now() / 1000;

  // ---------- the tray ----------
  function preview(m: Record<string, any> | null) {
    const t = tubes[mine],
      cap = view.cap || 600,
      have = view.power[mine];
    t.cost.style.display = m ? "block" : "none";
    if (!m) {
      setNum(mine, Math.round((shown as Record<string, any>)[mine]));
      return;
    }
    t.cost.style.bottom = `${(100 * (have - m.cost)) / cap}%`;
    t.cost.style.height = `${(100 * m.cost) / cap}%`;
    setNum(mine, have - m.cost);
  }
  // The names of the moves that just came within reach, away.
  function unname() {
    for (const g of el.querySelectorAll(".pw-got")) g.remove();
    dock.classList.remove("naming");
  }
  function toggle(open = !trayOpen) {
    if (aiming) return cancelAim();
    if (open === trayOpen || (open && (!view || me == null))) return;
    trayOpen = open;
    dock.classList.toggle("open", open);
    dock.setAttribute("aria-expanded", String(open));
    spendWord.textContent = open ? phrase("Close") : phrase("Spend");
    // SCHLIESSEN: smaller, so the list beside it keeps its width on a phone
    spend.classList.toggle("wordy", spendWord.textContent.length > 8);
    shade?.remove();
    tray?.remove();
    shade = tray = null;
    previewed = null;
    if (view) preview(null);
    if (!open) return;
    tip.classList.remove("on");
    unname();
    shade = h("div.pw-shade", { onclick: () => toggle(false) });
    tray = h("div.pw-tray", {
      role: "group",
      "aria-label": phrase("Power moves"),
      "data-test": "power-tray",
    });
    el.insertBefore(shade, dock);
    el.append(tray);
    fillTray();
    place();
    if (padInUse()) stepRow(1); // a controller has no pointer: a row is lit from the start
  }
  let previewed: any = null,
    picked: any = null; // the move a number named: the same number again buys it
  function fillTray() {
    picked = null;
    if (!tray) return;
    const have = view.power[mine],
      can = canBuy;
    const byCost = trayOrder(view.moves);
    tray.replaceChildren(
      ...byCost.map((m, i) => {
        const ok = m.ok && can;
        const why =
          m.ok && !can ? phrase("On your own throw") : whyNot(m, have);
        const hold = (on: boolean) => {
          if (!ok) return;
          previewed = on ? m : null;
          row.classList.toggle("held", on);
          preview(previewed);
        };
        const row = h(
          "button.pw-row",
          {
            type: "button",
            disabled: !ok,
            "data-test": `power-${m.id}`,
            style: { "--i": i },
            onclick: () => buy(m),
            onpointerenter: () => hold(true),
            onpointerdown: () => hold(true),
            onpointerleave: () => hold(false),
            onpointercancel: () => hold(false),
            onfocus: () => hold(true),
            onblur: () => {
              hold(false);
              if (picked === m.id) picked = null;
            },
          },
          h("kbd.pw-key", keysFor("pickMove")[i] ? String(i + 1) : ""),
          Object.assign(svg("span", iconOf(m.id)), { className: "pw-icon" }),
          h("span", h("b", phrase(m.name)), h("small", doesOf(m))),
          h(
            "span.pw-price",
            h("b", String(m.cost)),
            h("small", ok ? sentence`leaves ${have - m.cost}` : why),
          ),
        );
        row.style.setProperty("--i", i);
        return row;
      }),
    );
  }

  function buy(m: Record<string, any>, at: any = null): any {
    if (!m?.ok || !canBuy) return;
    if (m.aim && !at) return startAim(m);
    const placed = !!aiming;
    endLook();
    const res = ctx.act({ act: "buy", move: m.id, ...at });
    if (res?.ok === false) {
      // aimed at the wrong spot: say why and leave the aim up for another
      if (aiming)
        pick.words.textContent = sentence`${whyWords(res.why, m.id)}. Try again`;
      else say(whyWords(res.why, m.id), 3);
      return;
    }
    if (aiming) endAim();
    toggle(false);
    if (placed) look();
  }
  // A placed move is seen where it went: the whole pitch stays up a moment longer, or
  // until the player does anything, so the next throw never waits for it.
  let looking: any = 0;
  function look() {
    ctx.whole?.(true);
    looking = setTimeout(endLook, tune.look);
    for (const k of ["pointerdown", "keydown", "wheel"])
      window.addEventListener(k, endLook, true);
  }
  function endLook() {
    if (!looking) return;
    clearTimeout(looking);
    looking = 0;
    for (const k of ["pointerdown", "keydown", "wheel"])
      window.removeEventListener(k, endLook, true);
    if (!aiming) ctx.whole?.(false);
  }

  // ---------- aiming a move on the pitch ----------
  const shownAt = (p: Record<string, any>) => fx.turn(world(p, view.frame));
  function startAim(m: Record<string, any>): any {
    const list = m.aim === "kubb" ? targetsOf(m, ctx.items(), shownAt) : null;
    // nothing to choose between: a fallen kubb is not on the pitch to be tapped
    const seen = list?.filter((t: Record<string, any>) => Number.isFinite(t.x));
    if (list?.length && !seen.length) return buy(m, { kubb: list[0].kubb });
    toggle(false);
    aiming = m;
    fx.targets = {
      list: seen,
      area: list ? null : boulderArea(view, ctx.items(), m, shownAt),
      at: null,
    };
    ctx.whole?.(true);
    const words = h("div.pw-tip", aimWords(m));
    const ask = h(
      "div.pw-ask",
      Object.assign(svg("span", iconOf(m.id)), { className: "pw-icon" }),
      words,
      h(
        "button.pw-cancel",
        {
          type: "button",
          onclick: (e: any) => (e.stopPropagation(), cancelAim()),
        },
        phrase("Cancel"),
      ),
    );
    pick = h("div.pw-pick", { "data-test": "power-pick" }, ask);
    pick.words = words;
    pick.ask = ask;
    let down = false;
    const local = (e: any): [number, number] => {
      const o = el.getBoundingClientRect();
      return [e.clientX - o.left, e.clientY - o.top];
    };
    const point = (e: any) => {
      const at = targetAt(...local(e));
      if (fx.targets) fx.targets.at = at;
      return at;
    };
    pick.addEventListener("pointerdown", (e: any) => {
      if (e.target.closest(".pw-cancel")) return;
      down = true;
      pick.setPointerCapture?.(e.pointerId);
      point(e);
    });
    pick.addEventListener("pointermove", (e: any) => {
      if (down || e.pointerType === "mouse") point(e);
    });
    pick.addEventListener("pointercancel", () => (down = false));
    pick.addEventListener("pointerup", (e: any) => {
      if (!down) return;
      down = false;
      choose(point(e));
      if (!aiming) swallow();
    });
    el.append(pick);
    dock.classList.add("away");
    unname();
    place();
    // from the keyboard or a controller there is a pick to move from the start
    if (document.documentElement.dataset.input) nudge(null);
  }
  // The click that follows the tap which placed a move would land on what was under the
  // pick: the meter, or THROW.
  function swallow() {
    const cover = h("div.pw-pick.pw-over");
    el.append(cover);
    setTimeout(() => cover.remove(), 350);
  }
  function choose(at: Record<string, any>) {
    if (!at || !aiming) return;
    if (at.kubb != null) return buy(aiming, { kubb: at.kubb });
    // the colour under the finger is a hint: whether it may stand there is the engine's say
    const { frame } = view;
    const { x, y } = world(fx.turn(at), frame);
    buy(aiming, {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      ...(frame && { frame }),
    });
  }
  function targetAt(px: number, py: number | undefined) {
    const T = fx.targets;
    if (T.list) {
      let best: any = null,
        near = tune.pick;
      for (const t of T.list) {
        const p = project(t.x, t.y, 0.08);
        const d = p ? Math.hypot(p[0] - px, p[1] - py!) : Infinity;
        if (d < near) [best, near] = [t, d];
      }
      return best;
    }
    const at = unproject(px, py);
    return at && { ...at, ok: spotOk(T.area, at) };
  }
  function endAim() {
    aiming = null;
    fx.targets = null;
    pick?.remove();
    pick = null;
    dock.classList.remove("away");
    ctx.whole?.(false);
  }
  // Escape, or a controller's back: true when there was something here to close.
  function back() {
    if (aiming) cancelAim();
    else if (trayOpen) toggle(false);
    else return false;
    return true;
  }
  function cancelAim() {
    if (!aiming) return;
    endAim();
    toggle(true);
  }

  // ---------- keys ----------
  // INPUTS.md "Power Kubb's keys". P opens and closes the tray; a number shows its move and,
  // pressed again, buys it, as Enter does; while aiming the arrows move the pick and Enter
  // takes it; Escape closes. No one press spends power, a held key's repeats least of all.
  // Taken before the game sees them.
  function onKey(e: any) {
    if (!view || over || me == null || e.metaKey || e.ctrlKey || e.altKey)
      return;
    if (root.parentNode?.querySelector(".mode-how > *")) return;
    // a menu, a sheet or a text field on top has the keyboard to itself
    const ui = root.closest("#ui");
    if (ui && focusLayer(ui) !== ui) return;
    if (e.target?.isContentEditable || (e.target?.matches && typing(e.target)))
      return;
    let took = true;
    const n = keysFor("pickMove").indexOf(e.code);
    if (e.repeat && (aiming || trayOpen) && keyIs("select", e)) {
      // (still held from the press that opened, picked or bought)
    } else if (canBuy && keyIs("moves", e)) {
      if (!e.repeat) toggle();
    } else if (canBuy && !aiming && n >= 0) {
      if (!e.repeat) number(n);
    } else if (aiming) {
      const way = ["up", "down", "left", "right"].find((w) => keyIs(w, e));
      if (keyIs("back", e)) back();
      else if (way) nudge(way);
      else if (keyIs("select", e)) choose(fx.targets?.at);
    } else if (trayOpen && keyIs("back", e)) back();
    else took = false;
    // an open tray keeps the arrows, Enter and Space from the throw
    if (trayOpen && !took) {
      const down = keyIs("down", e);
      if (down || keyIs("up", e)) {
        stepRow(down ? 1 : -1);
        took = true;
      } else if (!keyIs("focus", e)) {
        e.stopPropagation(); // Enter and Space press the focused row
        return;
      }
    }
    if (!took) return;
    e.preventDefault();
    e.stopPropagation();
  }
  // The next row that can be bought, round the end.
  function stepRow(by: number) {
    const rows = [...tray.querySelectorAll("button:not([disabled])")];
    const i = rows.indexOf(document.activeElement);
    const n = rows.length;
    const row = rows[((i < 0 && by < 0 ? n : i) + by + n) % (n || 1)];
    row?.focus();
    row?.scrollIntoView?.({ block: "nearest" });
  }

  // ---------- a controller ----------
  // INPUTS.md: X opens and closes the tray as P does, the left stick or the D-pad moves in
  // it and on the pitch, A picks, B backs out (`back`). True: the game does not see it.
  const padInUse = () => {
    const input = document.documentElement.dataset.input;
    return !!input && input !== "keys";
  };
  const choosing = () => trayOpen || !!aiming;
  function pad(action: any) {
    endLook();
    if (!view || over || me == null) return false;
    if (action === "moves") {
      if (canBuy || choosing()) toggle();
      return true;
    }
    if (!choosing()) return false;
    const way = ({ previous: "left", next: "right" } as any)[action] ?? action;
    if (["up", "down", "left", "right"].includes(way)) {
      if (aiming) nudge(way);
      else stepRow(way === "down" || way === "right" ? 1 : -1);
    } else if (action === "select") {
      if (aiming) choose(fx.targets?.at);
      else if (tray.contains(document.activeElement))
        (document.activeElement as HTMLElement).click();
    }
    return true;
  }
  function number(n: number) {
    const m = trayOrder(view.moves)[n];
    if (!m) return;
    if (trayOpen && picked === m.id) return buy(m);
    toggle(true);
    const row = tray?.querySelector(`[data-test="power-${m.id}"]`);
    row?.focus(); // one that cannot be bought takes no focus, and says why
    row?.scrollIntoView?.({ block: "nearest" });
    picked = m.ok ? m.id : null;
  }
  function nudge(way: string | null) {
    const T = fx.targets;
    if (!T) return;
    const dx = way === "left" ? -1 : way === "right" ? 1 : 0,
      dy = way === "up" ? 1 : way === "down" ? -1 : 0;
    if (T.list) {
      const n = T.list.length;
      const i = T.list.indexOf(T.at);
      if (!way) return void (T.at = T.list[0]);
      T.at =
        T.list[
          (i + (dx + dy > 0 ? 1 : -1) + n + (i < 0 && dx + dy < 0 ? 1 : 0)) % n
        ];
      return;
    }
    const a = T.area,
      was = T.at ?? { x: (a.x0 + a.x1) / 2, y: (a.y0 + a.y1) / 2 };
    const at = {
      x: Math.max(a.x0, Math.min(a.x1, was.x + (T.at ? dx * 0.1 : 0))),
      y: Math.max(a.y0, Math.min(a.y1, was.y + (T.at ? dy * 0.1 : 0))),
    };
    T.at = { ...at, ok: spotOk(a, at) };
  }
  window.addEventListener("keydown", onKey, true);

  // ---------- a throw's earnings ----------
  function spot(e: any, items: any[]) {
    const it =
      (e.kubb != null &&
        items?.find((i: Record<string, any>) => i.id === e.kubb)) ||
      (e.why === "baton" &&
        items?.find((i: Record<string, any>) =>
          fx.flight?.ids?.includes(i.id),
        )) ||
      items?.findLast?.((i: Record<string, any>) => i.kind === "baton");
    const p = it && project(it.x, it.y, 0.12);
    const { W, H } = box;
    const q = p ?? [W / 2, H * 0.42];
    return {
      x: Math.max(40, Math.min(W - 70, q[0])),
      y: Math.max(90, Math.min(H - 90, q[1])),
    };
  }
  function hush() {
    tip.classList.remove("on");
    tipUntil = 0;
  }
  function release(events: any[] | undefined, items: any) {
    hush();
    const pay = payout(events);
    const lastExtra = pay.earns.findLast((e) => e.why === "extra");
    const { W, H } = box;
    const roof = layout === "tall" ? 236 : layout === "low" ? 70 : 90;
    const piles = new Map<any, any>(); // the amounts of one place, over one another
    for (const [i, e] of pay.earns.entries()) {
      const from = spot(e, items);
      const px =
        (tune.size as Record<string, any>)[e.amount] ??
        25 + Math.min(26, e.amount * 0.4);
      const word = e === lastExtra ? multiWord(pay.felled) : "";
      const node = h(
        "div.pw-fly.pw-word",
        { style: { fontSize: `${word ? px + 10 : px}px`, opacity: 0 } },
        word ? `${word} +${e.amount}` : `+${e.amount}`,
        svg("span", boltSvg((colors as Record<string, any>)[e.side])),
      );
      el.append(node);
      const half = node.offsetWidth / 2 + 8;
      const f = {
        node,
        side: e.side,
        amount: e.amount,
        at: clock() + i * tune.stagger,
        tall: node.offsetHeight + 2,
        from: { x: Math.max(half, Math.min(W - half, from.x)), y: from.y },
        big: e.amount >= 50 || !!word,
      };
      flights.push(f);
      // what the other side gets goes under the kubb, the thrower's over it
      const key = `${Math.round(from.x / 90)}${e.why === "lost" ? "u" : ""}`;
      if (!piles.has(key)) piles.set(key, []);
      piles.get(key).push(f);
    }
    for (const [key, pile] of piles) {
      const under = key.endsWith("u");
      const tall = pile.reduce(
        (sum: any, f: Record<string, any>) => sum + f.tall,
        0,
      );
      let y = pile[0].from.y + (under ? 34 : -18);
      if (!under) y = Math.max(y, Math.min(roof + tall, H - 120));
      for (const f of pile) {
        f.from.y = y;
        y += under ? f.tall : -f.tall;
      }
    }
    const buys = events!.some((e: any) => e.kind === "buy");
    for (const e of events!) {
      // what the recording already showed in the air is not shown twice
      if (e.kind === "blast" && !fx.cued.has("blast"))
        fx.blast(world(e, view.frame));
      else if (e.kind === "buy") bought(e);
      else if (e.kind === "effect" && buys) started(e);
      else if (e.kind === "effect" && e.move === "shield") broken(e); // a shield's effect with no purchase is its end
    }
  }
  function broken(e: any) {
    if (fx.cued.has("broke")) return;
    fx.broke(world(e, view.frame));
  }
  function started(e: any) {
    if (e.move === "heal") fx.stood(world(e, view.frame));
  }
  function bought(e: any) {
    const m = view.moves.find((k: Record<string, any>) => k.id === e.move);
    fx.roar(e.side, e.cost / 200);
    if (e.move === "bandit") steal(e.side);
    // your own move is said too, but for one that shows on the baton
    const own = e.side === me;
    if (own) unname();
    // (what `armed` shows is on the baton already)
    if (own && view.armed === e.move) return;
    call?.remove();
    call = h(
      "div.pw-call",
      { role: "status", "data-test": "power-call" },
      Object.assign(svg("i", iconOf(e.move)), { className: "pw-disc" }),
      h(
        "div",
        h(
          "p",
          own
            ? doesOf(m ?? { id: e.move })
            : sentence`${ctx.side(e.side)?.said ?? ctx.side(e.side)?.name ?? phrase("The other side")} spent ${e.cost}`,
        ),
        h("div.pw-word", phrase(m?.name) ?? phrase("Power")),
      ),
    );
    call.style.setProperty("--c", (colors as Record<string, any>)[e.side]);
    el.append(call);
    const gone = call;
    setTimeout(() => gone.remove(), tune.call);
  }
  // The stolen baton goes across, from their tube to yours or the other way.
  function steal(side: any) {
    const node = svg("i", iconOf("bandit"));
    node.className = "pw-fly";
    node.style.cssText = "width:54px;height:54px";
    node.firstChild.style.cssText = "width:100%;height:100%";
    el.append(node);
    const from = tipOf(other(side));
    flights.push({
      node,
      side,
      amount: 0,
      at: clock(),
      from: { x: from.x + 90, y: from.y - 40 },
      big: false,
    });
  }

  function step(now: number) {
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i],
        t = now - f.at;
      if (t < 0) continue;
      const total = tune.rise + tune.fly;
      if (t >= total) {
        (pend as Record<string, any>)[f.side] -= f.amount;
        tubes[f.side].heat = f.big ? 1 : Math.max(tubes[f.side].heat, 0.55);
        if (f.amount) fx.flare(f.side, f.big ? 1 : 0.35);
        f.node.remove();
        flights.splice(i, 1);
        continue;
      }
      const to = tipOf(f.side);
      const u = reduced ? 0 : smooth(Math.max(0, (t - tune.rise) / tune.fly));
      const pop = Math.min(1, t / 0.12);
      const x = f.from.x + (to.x - f.from.x) * u;
      const y =
        f.from.y + (to.y - f.from.y) * u - Math.sin(Math.PI * u) * 46 - pop * 8;
      const s =
        (0.5 + 0.5 * pop + 0.18 * Math.sin(Math.PI * pop)) * (1 - 0.45 * u);
      f.node.style.opacity = 1;
      f.node.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) scale(${s})`;
    }
  }

  function setNum(side: string, v: number) {
    const t = tubes[side],
      s = String(v);
    if (t.text !== s) t.num.textContent = t.text = s;
  }

  // The moves an earning brought within reach, each named at its price on the tube.
  function name(moves: any[]) {
    if (trayOpen) return;
    const r = local(tubes[mine].body.getBoundingClientRect());
    let y = Infinity;
    for (const [i, m] of moves.entries()) {
      const at = r.y + r.h * (1 - m.cost / (view.cap || 600)) - 23;
      y = Math.max(120, Math.min(at, y - 50));
      nameOne(m, i, y);
    }
  }
  function nameOne(m: Record<string, any>, i: number, top: number) {
    const node = h(
      "div.pw-got",
      Object.assign(svg("i", iconOf(m.id)), { className: "pw-disc" }),
      h("span.pw-word", phrase(m.name)),
    );
    el.append(node);
    const b = local(tubes[other(mine)].body.getBoundingClientRect());
    const x = b.x + b.w + 8;
    dock.classList.add("naming");
    const a = node.animate(
      reduced
        ? [
            { transform: `translate(${x}px,${top}px)` },
            { transform: `translate(${x}px,${top}px)` },
          ]
        : [
            {
              transform: `translate(${x - 30}px,${top}px) scale(.3)`,
              opacity: 0,
            },
            {
              transform: `translate(${x}px,${top}px) scale(1.12)`,
              opacity: 1,
              offset: 0.1,
            },
            {
              transform: `translate(${x}px,${top}px)`,
              opacity: 1,
              offset: 0.17,
            },
            {
              transform: `translate(${x}px,${top}px)`,
              opacity: 1,
              offset: 0.85,
            },
            {
              transform: `translate(${x - 40}px,${top}px) scale(.4)`,
              opacity: 0,
            },
          ],
      { duration: tune.got * 1000, delay: i * 120, fill: "both" },
    );
    a.onfinish = () => {
      node.remove();
      if (!el.querySelector(".pw-got")) dock.classList.remove("naming");
    };
  }

  function drawMeter(dt: number) {
    const cap = view.cap || 600;
    for (const side of ["A", "B"]) {
      const t = tubes[side];
      const goal = Math.max(
        0,
        view.power[side] - (pend as Record<string, any>)[side],
      );
      const was = (shown as Record<string, any>)[side];
      let v =
        was + (goal - was) * (reduced ? 1 : 1 - Math.exp(-dt * tune.ease));
      if (Math.abs(goal - v) < 0.4) v = goal;
      (shown as Record<string, any>)[side] = v;
      fx.fire(side, v / cap, dt);
      if (v !== was || !t.drawn) {
        t.drawn = true;
        t.fill.style.transform = `scaleY(${v / cap})`;
        t.edge.style.transform = `translateY(${-(v / cap) * (t.body.clientHeight - 5)}px)`;
        t.edge.style.opacity = v > 0 ? 1 : 0;
        if (!(side === mine && previewed)) setNum(side, Math.round(v));
      }
      if (t.heat > 0 || t.hotWas) {
        t.heat = Math.max(0, t.heat - dt * 3.4);
        t.hot.style.opacity = t.heat * 0.7;
        t.num.style.transform = `scale(${1 + 0.28 * t.heat})`;
        t.hotWas = t.heat > 0;
      }
      if (side === me && v === goal) {
        const from = seen[side] ?? goal;
        if (goal > from) {
          const got = reached(view.moves, from, goal).slice(-3);
          // not over the tray or an aim, nor what a purchase just put out of reach
          const calm = !trayOpen && !aiming && !view.bought;
          if (calm) name(got);
          if (got.length && calm) {
            dock.classList.remove("pop");
            void dock.offsetWidth;
            dock.classList.add("pop");
            if (!taught.spend) {
              taught.spend = "due";
            }
          }
        }
        seen[side] = goal;
      }
    }
  }

  // ---------- where things go ----------
  function place() {
    const { W, H } = box;
    const now = H > W * 1.05 ? "tall" : H < 460 ? "low" : "wide";
    if (now !== layout) {
      el.classList.remove("tall", "low", "wide");
      el.classList.add(now);
      layout = now;
    }
    const room =
      now === "tall"
        ? Math.min(270, H * 0.32)
        : now === "low"
          ? H - 112 - 84 - (el.classList.contains("panelled") ? 74 : 0)
          : Math.min(330, H - 186 - 130);
    el.style.setProperty("--pw-tube", `${Math.round(Math.max(90, room))}px`);
    for (const t of Object.values(tubes)) t.drawn = false;
    const r = local(dock.getBoundingClientRect());
    if (tray) {
      tray.style.left = `${r.x + r.w + 6}px`;
      // never past the right edge, however wide the button is
      tray.style.maxWidth = `${W - r.x - r.w - 16}px`;
      if (now === "wide") {
        tray.style.top = `${Math.max(12, Math.min(r.y, H - tray.offsetHeight - 12))}px`;
      } else
        tray.style.bottom = `${now === "low" ? 10 : Math.max(10, H - r.y - r.h + 4)}px`;
      // more moves than fit scroll
      const foot = now === "wide" ? 12 : parseFloat(tray.style.bottom);
      const most = H - foot - (now === "tall" ? 78 : 10);
      tray.classList.toggle("long", tray.scrollHeight > most);
      tray.style.maxHeight = `${most}px`;
    }
    if (pick) {
      // under the header's own lines, however many the turn takes
      const said = document
        .querySelector(".strip-label")
        ?.getBoundingClientRect();
      const under = said?.height ? local(said).y + said.height + 8 : 0;
      pick.ask.style.top =
        now === "tall"
          ? "236px"
          : `${Math.max(now === "low" ? 112 : 110, under)}px`;
    }
  }

  function drawArmed() {
    const id = view.armed;
    if (id !== armedMove) {
      armedMove = id;
      armedEl.hidden = !id;
      dock.classList.toggle("armed", !!id);
      if (id) {
        hush();
        unname();
      }
      if (id) {
        const m = view.moves.find((k: Record<string, any>) => k.id === id);
        armedEl.replaceChildren(
          Object.assign(svg("i", iconOf(id)), { className: "pw-disc" }),
          h("span.pw-word", phrase(m?.name) ?? phrase("Power")),
        );
        armedEl.classList.remove("in");
        void armedEl.offsetWidth;
        armedEl.classList.add("in");
      }
    }
    if (!id) return;
    // (and not over what the other side just bought, said across the middle)
    armedEl.style.visibility =
      fx.thrown || aiming || call?.isConnected ? "hidden" : "";
    const { W, H } = box;
    const a = fx.shown?.scene.arc?.[0];
    const p = a && project(a[0], a[1], a[2]);
    // beside the hand, left of the arc, so neither the arc nor the target is covered
    const foot = layout === "tall" ? 206 : layout === "low" ? 164 : 150;
    const x = Math.max(150, Math.min(W - 110, (p?.[0] ?? W / 2) - 64));
    const y = Math.max(120, Math.min(H - foot, (p?.[1] ?? H) - 30));
    const bob = reduced ? 0 : Math.sin(clock() * 2.6) * 3;
    armedEl.style.transform = `translate(${x}px,${y + bob}px) translateX(-50%)`;
  }

  // ---------- each view, each event, each frame ----------
  function take(v: Record<string, any>, need: Record<string, any>) {
    const first = !view;
    view = v;
    over = need?.kind === "over";
    if (first)
      for (const s of ["A", "B"])
        (shown as Record<string, any>)[s] = seen[s] = v.power[s];
    if (aiming) endAim();
    // the raise and punishment panels take the foot of the screen
    const panel = need?.kind === "raise" || need?.kind === "punish";
    if (panel !== el.classList.contains("panelled")) {
      el.classList.toggle("panelled", panel);
      place();
    }
    fx.sync(v, need);
    fillTray();
    if (first) {
      place();
      drawMeter(0);
    }
  }
  function event(e: any) {
    batch.push(e);
    if (e.kind === "earn" && e.amount > 0)
      (pend as Record<string, any>)[e.side] += e.amount;
  }
  const box = { W: el.clientWidth, H: el.clientHeight };
  const sized = new ResizeObserver(() => {
    box.W = el.clientWidth;
    box.H = el.clientHeight;
    if (view) place();
  });
  sized.observe(el);

  function frame(ms: number) {
    raf = requestAnimationFrame(frame);
    const now = ms / 1000;
    const dt = Math.min(0.1, Math.max(0, now - last));
    last = now;
    if (!view) return;
    if (batch.length) {
      const events = batch;
      batch = [];
      release(events, ctx.items());
    }
    const could = canBuy;
    canBuy =
      me != null && !over && !fx.thrown && ctx.mayAct() && !ctx.swinging();
    step(clock());
    drawMeter(dt);
    drawArmed();
    if (could !== canBuy) {
      fillTray();
      if (!canBuy) {
        if (aiming) endAim();
        toggle(false);
      }
    }
    // not before the power that pays for it has landed in the tube
    const there = view.power[mine] - (pend as Record<string, any>)[mine];
    const ready =
      canBuy &&
      view.moves.some((m: Record<string, any>) => m.ok && m.cost <= there);
    if (dock.ready !== (ready || trayOpen)) {
      dock.ready = ready || trayOpen;
      dock.classList.toggle("ready", ready || trayOpen);
    }
    const up = over ? null : nextUp(view.moves, there);
    if (next.move !== (up?.id ?? null)) {
      next.move = up?.id ?? null;
      next.hidden = !up;
      if (up) {
        next.innerHTML = iconOf(up.id);
        next.style.bottom = `calc(${up.cost / (view.cap || 600)} * var(--pw-tube))`;
      }
    }
    const label = sentence`Power: you have ${view.power[mine]}, they have ${view.power[other(mine)]}.${ready ? phrase(" Spend it") : ""}`;
    if (dock.label !== label)
      dock.setAttribute("aria-label", (dock.label = label));
    teach(ready);
    // a hint is for before the throw: in flight its place is SKIP's
    if (tipUntil && (clock() > tipUntil || !canBuy)) {
      tip.classList.remove("on");
      tipUntil = 0;
    }
  }
  // Two sentences, each once: what fills the meter, and that it can be spent.
  function teach(ready: any) {
    if (me == null || trayOpen || aiming || fx.thrown) return;
    if (view.totals?.[mine]?.earned > 0) taught.earn = true;
    if (!taught.earn && canBuy && view.power[mine] === 0) {
      taught.earn = true;
      say(phrase("Every baton earns power. Kubbs earn more."), 6);
    } else if (
      taught.spend !== true &&
      ready &&
      !flights.length &&
      !view.armed
    ) {
      if (taught.spend === "due" || view.power[mine] > 0) {
        taught.spend = true;
        taught.earn = true;
        say(phrase("You have power. Spend it before you throw."), 6);
      }
    }
  }

  raf = requestAnimationFrame(frame);
  return {
    take,
    event,
    back,
    choosing,
    pad,
    destroy() {
      cancelAnimationFrame(raf);
      sized.disconnect();
      window.removeEventListener("keydown", onKey, true);
      endLook();
      if (aiming) endAim();
      el.remove();
    },
  };
}
