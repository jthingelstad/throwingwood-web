// King Race's two screens: the end (your time, theirs, the splits, your best, REMATCH)
// and the rules on one screen.
import { h } from "../../ui/dom.js";
import { batonGlyph, kingGlyph, kubbGlyph } from "./glyphs.js";
import {
  WORDS,
  bestOf,
  clock,
  keepBest,
  otherOf,
  kubbsOf,
  progressOf,
} from "./words.js";

const glyph = (svg, cls = "") => {
  const el = h(`i.sp-g${cls}`);
  el.innerHTML = svg;
  return el;
};

// What the end says first: who won, and how.
function headline(need, view, side, nameOf) {
  const winner = need?.over?.winner ?? need?.winner ?? null;
  const how = need?.over?.how ?? need?.how ?? null;
  const won = winner === side;
  const other = nameOf(otherOf(side));
  if (how === "early")
    return won
      ? { won, title: "You win", why: `${other} toppled the king early` }
      : { won, title: WORDS.early, why: "The king fell before your five" };
  if (how === "time")
    return won
      ? { won, title: "You win", why: "Most kubbs down at five minutes" }
      : { won, title: `${other} wins`, why: "Most kubbs down at five minutes" };
  return won
    ? { won, title: "You win", why: null }
    : { won, title: `${other} wins`, why: null };
}

export function end(ctx) {
  const root = h("div.sp-end", { "data-test": "speed-end" });
  ctx.root.append(root);
  let shown = null;
  return {
    show(need, view) {
      const side = view?.lane ?? ctx.mySide() ?? "A";
      if (shown === view) return;
      shown = view;
      const other = otherOf(side);
      const nameOf = (X) =>
        X === side ? "You" : (ctx.side(X)?.name ?? "Them");
      const me = view?.lanes?.[side] ?? {};
      const them = view?.lanes?.[other] ?? {};
      const head = headline(need, view, side, nameOf);
      const before = keepBest(view?.game, me.time);
      const best = bestOf(view?.game);
      const isBest = me.time != null && (before == null || me.time < before);

      // the big number: your time; lost, the winner's, and how far you got under it
      const how = need?.over?.how ?? need?.how ?? null;
      const kubbs = kubbsOf(view);
      const n = progressOf(me, kubbs);
      const got =
        n >= kubbs
          ? "Your king was open"
          : `You had ${n} of ${kubbs} kubbs down`;
      let big = clock(me.time);
      let under = null;
      if (me.time == null && me.out) big = "Out";
      else if (me.time == null && how === "time") {
        // the headline says most kubbs down won; the splits say how many
        big = clock(view?.limit ?? 300000, { tenths: false });
      } else if (me.time == null) {
        big = clock(them.time);
        under = `${nameOf(other)}'s time. ${got}.`;
      }

      // the splits: each kubb's time, and the king's, the faster of the two marked
      const cols = [0, 1, 2, 3, 4, 5];
      const cell = (lane, i, mine) => {
        const t = lane.splits?.[i];
        const o = (mine ? them : me).splits?.[i];
        const faster = t != null && (o == null || t < o);
        return h(`td${faster ? ".sp-fast" : ""}`, t != null ? clock(t) : "–");
      };
      const table = h(
        "table.sp-splits",
        h(
          "thead",
          h(
            "tr",
            h("th", { scope: "col" }, h("span.visually-hidden", "Who")),
            cols.map((i) =>
              h(
                "th",
                {
                  scope: "col",
                  "aria-label": i < 5 ? `Kubb ${i + 1}` : "King",
                },
                i < 5 ? glyph(kubbGlyph()) : glyph(kingGlyph(), ".sp-k"),
              ),
            ),
            h(
              "th",
              { scope: "col", "aria-label": "Batons" },
              glyph(batonGlyph(), ".sp-bt"),
            ),
          ),
        ),
        h(
          "tbody",
          h(
            "tr.sp-me",
            h("th", { scope: "row" }, "You"),
            cols.map((i) => cell(me, i, true)),
            h("td", String(me.batons ?? 0)),
          ),
          h(
            "tr",
            h("th", { scope: "row" }, nameOf(other)),
            cols.map((i) => cell(them, i, false)),
            h("td", String(them.batons ?? 0)),
          ),
        ),
      );

      const again = ctx.actions?.again;
      const home = ctx.actions?.home;
      root.replaceChildren(
        h(
          `div.sp-end-in${head.won ? ".sp-won" : ""}`,
          h("h2.sp-word.sp-end-title", head.title),
          head.why ? h("p.sp-end-why.sp-word", head.why) : null,
          h("p.sp-end-time.sp-word", { "data-test": "speed-end-time" }, big),
          under ? h("p.sp-end-under", under) : null,
          h(
            "p.sp-end-best",
            isBest
              ? h(
                  "b.sp-new",
                  before == null
                    ? "Your first King Race time"
                    : `New best, ${clock(before - me.time)} faster`,
                )
              : best != null
                ? `Your best ${clock(best)}`
                : null,
          ),
          h("div.sp-splits-wrap", table),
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

export function how(ctx) {
  const close = h(
    "button.sp-rematch",
    { type: "button", onclick: () => ctx.close() },
    "Got it",
  );
  const root = h(
    "div.sp-how",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "sp-how-title",
      "data-test": "speed-how",
    },
    h(
      "div.sp-how-in",
      h("h2.sp-word#sp-how-title", WORDS.game),
      h(
        "ol",
        h(
          "li",
          "You and your opponent each get a pitch of your own, side by side, and as many batons as you can throw.",
        ),
        h(
          "li",
          "At GO, knock down your five baseline kubbs. Every throw is from your baseline.",
        ),
        h("li", "Then the king. First king down wins."),
        h("li", "Topple the king before your five are down and you are out."),
        h("li", "After five minutes, the most kubbs down wins."),
      ),
      close,
    ),
  );
  const key = (e) => {
    if (e.key === "Escape") ctx.close();
  };
  addEventListener("keydown", key);
  ctx.root.append(root);
  close.focus();
  return {
    destroy() {
      removeEventListener("keydown", key);
      root.remove();
    },
  };
}
