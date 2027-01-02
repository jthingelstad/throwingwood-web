// The second game's end card, in King Race's end card's look (pages.ts): who was the last one
// in, where you finished, and every lane in the order the engine put them, with its cracks,
// clears and the kubbs it sent. Rematch, Home and Games, as King Race's.
import type { ModeContext } from "../types.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { endCard } from "../end-card.ts";
import { endHead, endWay, endWays } from "./pages.ts";
import { tooCloseHead, watchVerdict } from "./verdict.ts";
import { WORDS, clock } from "./words.ts";
import { manyName } from "./many-hud.ts";
import { endShade } from "./end-shade.ts";
import { finishPlace, placeOut, tellApart } from "./many-view.ts";

// The lanes in finishing order: the engine's `order` where it gives one, else by each
// lane's `place` (4.0.8: the winner 1, lanes out sharing a place when they went out
// together), else the winner, then those still in, then the latest out.
export function finishOrder(view: Record<string, any>): string[] {
  if (Array.isArray(view?.order) && view.order.length) {
    const all = Object.keys(view?.lanes ?? {});
    const ordered = [
      ...new Set<string>(view.order.filter((id: string) => all.includes(id))),
    ];
    if (ordered.length === all.length) return ordered;
  }
  const lanes = Object.keys(view?.lanes ?? {});
  const rank = (L: string) => {
    const l = view.lanes[L];
    if (view.winner === L) return Infinity;
    if (l.place != null) return 1e13 - l.place;
    return l.out ? (l.outAt ?? 0) : 1e12 - (l.cracks ?? 0);
  };
  return lanes.sort((a, b) => rank(b) - rank(a));
}

export function manyHead(
  view: Record<string, any>,
  side: string,
  nameOf: (...args: any[]) => any,
) {
  const order = finishOrder(view);
  const place = view.lanes?.[side]?.place ?? order.indexOf(side) + 1;
  const n = order.length;
  // somebody who only watched has no place in it
  if (!side)
    return {
      won: false,
      title: view.winner ? sentence`${nameOf(view.winner)} wins` : WORDS.dead,
      why: view.winner
        ? phrase(
            view.how === "time"
              ? "Ahead when time ran out"
              : "The last one left",
          )
        : "",
    };
  if (view.winner === side)
    return {
      won: true,
      title: phrase("You win"),
      // (won on kubbs when the time ran out: others were still in)
      why: phrase(
        view.how === "time" ? "Ahead when time ran out" : "The last one left",
      ),
    };
  // (level to the last kubb when the time ran out)
  if (view.winner == null)
    return {
      won: false,
      title: WORDS.dead,
      why: sentence`You came ${finishPlace(place)} of ${n}`,
    };
  const won = view.winner;
  return {
    won: false,
    title: sentence`${nameOf(won)} wins`,
    why: place > 0 ? sentence`You came ${finishPlace(place)} of ${n}` : "",
  };
}

// The head of the end shown as you go out, before the race is over: your place is final.
export function outHead(view: Record<string, any>, side: string) {
  const n = Object.keys(view?.lanes ?? {}).length;
  const place = view?.lanes?.[side]?.place ?? placeOut(view, side);
  return {
    won: false,
    title: phrase("You're out"),
    why: sentence`You came ${finishPlace(place)} of ${n}`,
  };
}

// Why a lane went out, where it was not its cracks: in their place in its row.
export const outWord = (lane: Record<string, any>) =>
  lane?.out === "early"
    ? phrase("Early king")
    : lane?.out === "left"
      ? phrase("Left", "race")
      : null;

export function manyEnd(ctx: ModeContext) {
  const root = h("div.sp-end", { "data-test": "speed-end" });
  const unshade = endShade(root);
  ctx.root.append(root);
  let shown: any = null;
  // a way out asked for while the rest of the race runs on (the end shown early): taken
  // once the race is over, so the finished game is sent before the next begins
  let pending: any = null;
  let unwatch: any = null;
  let asked: any = null; // looks again who may press PLAY AGAIN: the host may go
  const might = () => ctx.actions?.mayAgain?.() ?? true;
  return {
    show(need: Record<string, any>, view: Record<string, any>) {
      tellApart(view);
      if (shown === view) return;
      shown = view;
      const early = need?.kind !== "over";
      const may = might();
      clearInterval(asked);
      asked = early
        ? null
        : setInterval(() => {
            if (might() === may) return;
            shown = null;
            this.show(need, view);
          }, 1000);
      if (!early && pending) {
        // after this turn: the match's over is still being entered, and the game sends
        // the finished race from it (solo.ts finish) before the next one may start
        const go = pending;
        pending = null;
        setTimeout(go, 0);
        return;
      }
      const side = view?.lane ?? ctx.mySide() ?? null;
      const nameOf = (X: string) => manyName(ctx, view, X, side);
      const head = early ? outHead(view, side) : manyHead(view, side, nameOf);
      const order = finishOrder(view);
      const of = view?.many?.cracksOut ?? 3;
      // (the last two of a race too close to call share the top, neither the winner)
      const places: Record<string, any> = {};
      const placeOf = (L: string, i: number) => {
        const l = view.lanes[L] ?? {};
        return early && !l.out ? "" : String(l.place ?? i + 1);
      };
      const table = h(
        "table.sp-splits.many-table",
        { "data-test": "many-places" },
        early
          ? null
          : h(
              "caption",
              { "data-test": "many-final" },
              phrase("Final standings"),
            ),
        h(
          "thead",
          h(
            "tr",
            h("th", { scope: "col" }, ""),
            h("th", { scope: "col" }, ""),
            h("th", { scope: "col" }, phrase("Cracks")),
            h("th", { scope: "col" }, phrase("Sent")),
            h("th", { scope: "col" }, phrase("Put out")),
            h("th", { scope: "col" }, phrase("Out at")),
          ),
        ),
        h(
          "tbody",
          ...order.map((L, i) => {
            const l = view.lanes[L] ?? {};
            return h(
              `tr${L === side ? ".sp-me" : ""}`,
              (places[L] = h("td", placeOf(L, i))),
              h("th", { scope: "row" }, nameOf(L)),
              h("td", outWord(l) ?? `${l.cracks ?? 0}/${of}`),
              h("td", String(l.sent ?? 0)),
              h("td", String(l.ko ?? 0)),
              h("td", l.outAt != null ? clock(l.outAt) : ""),
            );
          }),
        ),
      );
      const wait = (fn: any) => {
        pending = fn;
        const say = root.querySelector(".many-finishing");
        if (say) say.textContent = WORDS.finishingGo;
        for (const b of root.querySelectorAll(".sp-end-go button"))
          b.disabled = true;
      };
      const top = endHead();
      const paid = early ? null : ctx.actions?.paid?.() || null;
      const card = endCard(
        ctx,
        "div.sp-end-in",
        {
          title: head.title,
          way: endWay,
          take: (fn) => (early ? wait(fn) : fn()),
        },
        ({
          again,
          other,
          home,
          games,
        }: {
          again?: any;
          other?: any;
          home?: any;
          games?: any;
        }) => [
          top.el,
          h("div.sp-splits-wrap", table),
          early
            ? h("p.many-finishing", { role: "status" }, WORDS.finishing)
            : paid,
          early || !ctx.actions?.waits?.()
            ? null
            : h(
                "p.many-finishing",
                { "data-test": "many-waits" },
                ctx.actions.waits(),
              ),
          endWays(again, other, home, games),
        ],
      );
      unwatch?.();
      unwatch = watchVerdict(view, paid, (state, row) => {
        top.say(card.el, state, head, () => tooCloseHead(view, row, side));
        // (and no place is said for them while it is checked)
        order.slice(0, 2).forEach((L, i) => {
          places[L].textContent = state === "stands" ? placeOf(L, i) : "–";
        });
      });
      root.replaceChildren(card.el);
      card.focus();
    },
    destroy() {
      clearInterval(asked);
      unwatch?.();
      unshade();
      root.remove();
    },
  };
}
