// The second game's end card, in King Race's end card's look (pages.js): who was the last one
// in, where you finished, and every lane in the order the engine put them, with its cracks,
// clears and the kubbs it sent. Rematch, Home and Games, as King Race's.
import { h } from "../../ui/dom.js";
import { WORDS, clock } from "./words.js";
import { manyName } from "./many-hud.js";
import { endShade } from "./end-shade.js";
import { ordinal, placeOut } from "./many-view.js";

// The lanes in finishing order: the engine's `order` where it gives one, else by each
// lane's `place` (4.0.8: the winner 1, lanes out sharing a place when they went out
// together), else the winner, then those still in, then the latest out.
export function finishOrder(view) {
  if (Array.isArray(view?.order) && view.order.length) return view.order;
  const lanes = Object.keys(view?.lanes ?? {});
  const rank = (L) => {
    const l = view.lanes[L];
    if (view.winner === L) return Infinity;
    if (l.place != null) return 1e13 - l.place;
    return l.out ? (l.outAt ?? 0) : 1e12 - (l.cracks ?? 0);
  };
  return lanes.sort((a, b) => rank(b) - rank(a));
}

export function manyHead(view, side, nameOf) {
  const order = finishOrder(view);
  const place = view.lanes?.[side]?.place ?? order.indexOf(side) + 1;
  const n = order.length;
  if (view.winner === side)
    return { won: true, title: "You win", why: "The last one in" };
  // (level to the last kubb when the time ran out)
  if (view.winner == null)
    return {
      won: false,
      title: WORDS.dead,
      why: `You came ${ordinal(place)} of ${n}`,
    };
  const won = view.winner;
  return {
    won: false,
    title: `${nameOf(won)} wins`,
    why: place > 0 ? `You came ${ordinal(place)} of ${n}` : "",
  };
}

// The head of the end shown as you go out, before the race is over: your place is final.
export function outHead(view, side) {
  const n = Object.keys(view?.lanes ?? {}).length;
  const place = view?.lanes?.[side]?.place ?? placeOut(view, side);
  return {
    won: false,
    title: "You're out",
    why: `You came ${ordinal(place)} of ${n}`,
  };
}

// Why a lane went out, where it was not its cracks: in their place in its row.
export const outWord = (lane) =>
  lane?.out === "early" ? "Early king" : lane?.out === "left" ? "Left" : null;

export function manyEnd(ctx) {
  const root = h("div.sp-end", { "data-test": "speed-end" });
  const unshade = endShade(root);
  ctx.root.append(root);
  let shown = null;
  // a way out asked for while the rest of the race runs on (the end shown early): taken
  // once the race is over, so the finished game is sent before the next begins
  let pending = null;
  return {
    show(need, view) {
      if (shown === view) return;
      shown = view;
      const early = need?.kind !== "over";
      if (!early && pending) {
        // after this turn: the match's over is still being entered, and the game sends
        // the finished race from it (solo.js finish) before the next one may start
        const go = pending;
        pending = null;
        setTimeout(go, 0);
        return;
      }
      const side = view?.lane ?? ctx.mySide() ?? "A";
      const nameOf = (X) => manyName(ctx, view, X, side);
      const head = early ? outHead(view, side) : manyHead(view, side, nameOf);
      const order = finishOrder(view);
      const of = view?.many?.cracksOut ?? 3;
      const table = h(
        "table.sp-splits.many-table",
        { "data-test": "many-places" },
        h(
          "thead",
          h(
            "tr",
            h("th", { scope: "col" }, ""),
            h("th", { scope: "col" }, ""),
            h("th", { scope: "col" }, "Cracks"),
            h("th", { scope: "col" }, "Sent"),
            h("th", { scope: "col" }, "Put out"),
            h("th", { scope: "col" }, "Out at"),
          ),
        ),
        h(
          "tbody",
          ...order.map((L, i) => {
            const l = view.lanes[L] ?? {};
            return h(
              `tr${L === side ? ".sp-me" : ""}`,
              h("td", early && !l.out ? "" : String(l.place ?? i + 1)),
              h("th", { scope: "row" }, nameOf(L)),
              h("td", outWord(l) ?? `${l.cracks ?? 0}/${of}`),
              h("td", String(l.sent ?? 0)),
              h("td", String(l.ko ?? 0)),
              h("td", l.outAt != null ? clock(l.outAt) : ""),
            );
          }),
        ),
      );
      const wait = (fn) => {
        pending = fn;
        const say = root.querySelector(".many-finishing");
        if (say) say.textContent = WORDS.finishingGo;
        for (const b of root.querySelectorAll(".sp-end-go button"))
          b.disabled = true;
      };
      const again = ctx.actions?.again;
      const home = ctx.actions?.home;
      const games = ctx.actions?.games;
      root.replaceChildren(
        h(
          `div.sp-end-in${head.won ? ".sp-won" : ""}`,
          h("h2.sp-word.sp-end-title", head.title),
          head.why ? h("p.sp-end-why.sp-word", head.why) : null,
          h("div.sp-splits-wrap", table),
          early
            ? h("p.many-finishing", { role: "status" }, WORDS.finishing)
            : (ctx.actions?.paid?.() ?? null),
          h(
            "div.sp-end-go",
            again
              ? h(
                  "button.sp-rematch",
                  {
                    type: "button",
                    "data-test": "speed-rematch",
                    onclick: () => (early ? wait(again) : again()),
                  },
                  WORDS.rematch,
                )
              : null,
            home
              ? h(
                  "button.sp-home",
                  {
                    type: "button",
                    onclick: () => (early ? wait(home) : home()),
                  },
                  WORDS.home,
                )
              : null,
            games
              ? h(
                  "button.sp-home",
                  {
                    type: "button",
                    "data-test": "end-games",
                    onclick: () => (early ? wait(games) : games()),
                  },
                  WORDS.games,
                )
              : null,
          ),
        ),
      );
      root.querySelector(".sp-rematch")?.focus({ preventScroll: true });
    },
    destroy() {
      unshade();
      root.remove();
    },
  };
}
