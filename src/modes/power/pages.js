// The two pages of the mode: the end (who won, what each side earned and spent, the move
// that did the most) and the one screen of rules. Each fills its slot (docs/MODES.md).
import { button, clear, h } from "../../ui/dom.js";
import { TEAM } from "../../render/palette.js";
import { byPrice, doesOf, EARNS, iconOf, NAMES } from "./moves.js";

const icon = (tag, id) => {
  const el = h(tag, { "aria-hidden": "true" });
  el.innerHTML = iconOf(id);
  return el;
};

// One side's line: its name, two numbers, and a bar as long as what it earned, solid as
// far as what it spent.
function sideLine(name, side, t, most) {
  const bar = h("div.pw-bar", h("i"));
  const set = (k, v) => bar.firstChild.style.setProperty(k, v);
  set("--c", TEAM[side].fill);
  set("--earned", `${(100 * t.earned) / most}%`);
  set("--spent", `${(100 * t.spent) / Math.max(1, t.earned)}%`);
  return h(
    "div.pw-line",
    h("span", name),
    h("span", `earned ${t.earned}, spent ${t.spent}`),
    bar,
  );
}

// "Your best move took 4 kubbs", from the engine's totals.best; null when none
// took more than one.
export function bestWords(best, me, nameOf) {
  if (!best?.move || !(best.felled > 1)) return null;
  const whose = best.side === me ? "Your" : `${nameOf(best.side)}'s`;
  return `${whose} best move took ${best.felled} kubbs`;
}

// How it ended when the king did not simply fall at the end ("Ole's bomb took the king too
// soon", "Ole resigned"): the engine's line that is neither the best move nor a side's
// totals, which this page draws itself.
export function howWords(lines, names) {
  const drawn = ["Best move: ", ...names.map((n) => `${n}: `)];
  return (lines ?? []).find((l) => !drawn.some((d) => l.startsWith(d))) ?? null;
}

export function end(ctx) {
  return {
    show(need, view) {
      const me = ctx.mySide();
      const nameOf = (X) => ctx.side(X)?.name ?? `Team ${X}`;
      const won = need.winner?.winner ?? need.winner;
      const T = view?.totals;
      const best = T?.best;
      const words = bestWords(best, me, nameOf);
      const ended = howWords(need.lines, [nameOf("A"), nameOf("B")]);
      const title =
        won !== "A" && won !== "B"
          ? "Game over"
          : won === me
            ? "You win"
            : `${nameOf(won)} wins`;
      const order = me === "B" ? ["B", "A"] : ["A", "B"];
      const most = T?.A && T?.B ? Math.max(1, T.A.earned, T.B.earned) : 0;
      const { again, home, games } = ctx.actions ?? {};
      const other = ctx.actions?.other?.();
      const page = h(
        "div.pw-page.pw-end",
        { role: "dialog", "aria-label": title, "data-test": "power-end" },
        h("h1", title),
        ended ? h("p", ended) : null,
        most
          ? h(
              "div.pw-vs",
              order.map((s) => sideLine(nameOf(s), s, T[s], most)),
            )
          : null,
        words
          ? h(
              "div.pw-best",
              icon("i", best.move),
              h(
                "div",
                h(
                  "b",
                  view.moves?.find((m) => m.id === best.move)?.name ??
                    best.move,
                ),
                h("span", words),
              ),
            )
          : null,
        ctx.actions?.paid?.() ?? null,
        other
          ? button("Play something else", other, "quiet", {
              "data-test": "end-other",
            })
          : null,
        h(
          "footer",
          home
            ? button("Home", home, "quiet", { "data-test": "end-home" })
            : null,
          games
            ? button("Games", games, "", { "data-test": "end-games" })
            : null,
          again
            ? button("Play again", again, "go", { "data-test": "end-again" })
            : null,
        ),
      );
      clear(ctx.root).append(h("div.pw-sheet", page));
      page.querySelector("footer .go")?.focus({ preventScroll: true });
    },
  };
}

export function how(ctx) {
  const priced = ctx.view?.()?.moves;
  const moves = priced ? byPrice(priced) : NAMES;
  const page = h(
    "div.pw-page.pw-how",
    {
      role: "dialog",
      "aria-label": "How Power Kubb plays",
      "data-test": "power-how",
    },
    h("h1", "Power Kubb"),
    h(
      "p",
      "It is Kubb, and what you do on the pitch fills your meter. Spend it on a move before you throw.",
    ),
    h(
      "div.pw-cols",
      h(
        "section",
        h("h2", "Earn"),
        h(
          "dl",
          EARNS.map(([what, n]) => [h("dt", what), h("dd", `+${n}`)]),
        ),
        h(
          "p",
          `One move a baton. The meter holds ${ctx.view?.()?.cap ?? 600}. Topple the king early and you still lose, whatever knocked him over.`,
        ),
      ),
      h(
        "section",
        h("h2", "Spend"),
        h(
          "ul",
          moves.map((m) =>
            h(
              "li",
              icon("i", m.id),
              h("b", m.name),
              priced ? h("b", String(m.cost)) : h("b"),
              h("span", doesOf(m)),
            ),
          ),
        ),
      ),
    ),
    h("footer", button("Got it", ctx.close, "go", { "data-test": "how-go" })),
  );
  clear(ctx.root).append(h("div.pw-sheet", page));
  page.querySelector("footer .go")?.focus({ preventScroll: true });
  return {};
}
