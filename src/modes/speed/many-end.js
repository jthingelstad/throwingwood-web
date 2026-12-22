// The second game's end card, in King Race's end card's look (pages.js): who was the last one
// in, where you finished, and every lane in the order the engine put them, with its cracks,
// clears and the kubbs it sent. Rematch, Home and Games, as King Race's.
import { h } from "../../ui/dom.js";
import { WORDS, clock } from "./words.js";
import { manyName, ordinal } from "./many-hud.js";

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
  if (view.winner === side || place === 1)
    return { won: true, title: "You win", why: "The last one in" };
  const won = view.winner ?? order[0];
  return {
    won: false,
    title: `${nameOf(won)} wins`,
    why: place > 0 ? `You came ${ordinal(place)} of ${n}` : "",
  };
}

export function manyEnd(ctx) {
  const root = h("div.sp-end", { "data-test": "speed-end" });
  ctx.root.append(root);
  let shown = null;
  return {
    show(need, view) {
      if (shown === view) return;
      shown = view;
      const side = view?.lane ?? ctx.mySide() ?? "A";
      const nameOf = (X) => manyName(ctx, view, X, side);
      const head = manyHead(view, side, nameOf);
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
              h("td", String(l.place ?? i + 1)),
              h("th", { scope: "row" }, nameOf(L)),
              h("td", `${l.cracks ?? 0}/${of}`),
              h("td", String(l.sent ?? 0)),
              h("td", String(l.ko ?? 0)),
              h("td", l.outAt != null ? clock(l.outAt) : ""),
            );
          }),
        ),
      );
      const again = ctx.actions?.again;
      const home = ctx.actions?.home;
      const games = ctx.actions?.games;
      root.replaceChildren(
        h(
          `div.sp-end-in${head.won ? ".sp-won" : ""}`,
          h("h2.sp-word.sp-end-title", head.title),
          head.why ? h("p.sp-end-why.sp-word", head.why) : null,
          h("div.sp-splits-wrap", table),
          ctx.actions?.paid?.() ?? null,
          h(
            "div.sp-end-go",
            again
              ? h(
                  "button.sp-rematch",
                  {
                    type: "button",
                    "data-test": "speed-rematch",
                    onclick: () => again(),
                  },
                  WORDS.rematch,
                )
              : null,
            home
              ? h(
                  "button.sp-home",
                  { type: "button", onclick: () => home() },
                  WORDS.home,
                )
              : null,
            games
              ? h(
                  "button.sp-home",
                  {
                    type: "button",
                    "data-test": "end-games",
                    onclick: () => games(),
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
      root.remove();
    },
  };
}
