// The two pages of the mode: the end (who won, what each side earned and spent, the move
// that did the most) and the one screen of rules. Each fills its slot (docs/MODES.md).
import { phrase, sentence } from "../../game/translate.js";
import { button, clear, h } from "../../ui/dom.js";
import { endCard } from "../end-card.js";
import { endSentence } from "../../ui/end-card.js";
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
    h("span", sentence`earned ${t.earned}, spent ${t.spent}`),
    bar,
  );
}

// "Your best move took 4 kubbs", from the engine's totals.best; null when none
// took more than one.
export function bestWords(best, me, nameOf) {
  if (!best?.move || !(best.felled > 1)) return null;
  return best.side === me
    ? sentence`Your best move took ${best.felled} kubbs`
    : sentence`${nameOf(best.side)}'s best move took ${best.felled} kubbs`;
}

// How it ended when the king did not simply fall at the end ("Ole's bomb took the king too
// soon", "Ole resigned"): the engine's line that is neither the best move nor a side's
// totals, which this page draws itself. `bot` is the name shown for the side the engine
// calls "Computer".
export function howWords(lines, names, bot = null) {
  const said = [
    ...names.map((n) => [n, n]),
    ...(bot ? [["Computer", bot]] : []),
  ];
  // Filter the engine's original lines, then translate for display.
  const drawn = ["Best move: ", ...said.map(([n]) => `${n}: `)];
  const line = (lines ?? []).find((l) => !drawn.some((d) => l.startsWith(d)));
  if (!line) return null;
  for (const [n, name] of said) {
    if (line === n + " resigned") return sentence`${name} resigned`;
    if (line === n + "'s bomb took the king")
      return sentence`${name}'s bomb took the king`;
    if (line === n + "'s bomb took the king too soon")
      return sentence`${name}'s bomb took the king too soon`;
  }
  return line;
}

// The line under who won: that, or an early king in the words of Kubb's own end card
// ("You hit the king too soon on turn 1."); null for the plain win. names: { A, B }; me:
// the side that reads "You".
export const endWords = (need, names, me, bot = null) =>
  howWords(need.lines, [names.A, names.B], bot) ||
  (need.how?.endsWith?.(" hit the king too soon")
    ? endSentence(need, { names, me })
    : null);

export function end(ctx) {
  return {
    show(need, view) {
      const me = ctx.mySide();
      const nameOf = (X) => ctx.side(X)?.name ?? sentence`Team ${X}`;
      const won = need.winner?.winner ?? need.winner;
      const T = view?.totals;
      const best = T?.best;
      const words = bestWords(best, me, nameOf);
      const ended = endWords(
        need,
        { A: nameOf("A"), B: nameOf("B") },
        me,
        ["A", "B"].filter((X) => ctx.side(X)?.face?.bot).map(nameOf)[0],
      );
      const title =
        won !== "A" && won !== "B"
          ? phrase("Game over")
          : won === me
            ? phrase("You win")
            : sentence`${nameOf(won)} wins`;
      const order = me === "B" ? ["B", "A"] : ["A", "B"];
      const most = T?.A && T?.B ? Math.max(1, T.A.earned, T.B.earned) : 0;
      const card = endCard(
        ctx,
        "div.pw-page.pw-end",
        { title, test: "power-end" },
        ({ again, other, home, games }) => [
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
                    phrase(view.moves?.find((m) => m.id === best.move)?.name) ??
                      best.move,
                  ),
                  h("span", words),
                ),
              )
            : null,
          ctx.actions?.paid?.() ?? null,
          other,
          h("footer", home, games, again),
        ],
      );
      clear(ctx.root).append(
        h("div.pw-sheet", { "data-scroll": true }, card.el),
      );
      card.focus();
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
      "aria-label": phrase("How Power Kubb plays"),
      "data-test": "power-how",
    },
    h("h1", "Power Kubb"),
    h(
      "p",
      phrase(
        "It is Kubb, and what you do on the pitch fills your meter. Spend it on a move before you throw.",
      ),
    ),
    h(
      "div.pw-cols",
      h(
        "section",
        h("h2", phrase("Earn")),
        h(
          "dl",
          EARNS.map(([what, n]) => [h("dt", what), h("dd", `+${n}`)]),
        ),
        h(
          "p",
          sentence`One move a baton. The meter holds ${ctx.view?.()?.cap ?? 600}. Topple the king early and you still lose, whatever knocked him over.`,
        ),
      ),
      h(
        "section",
        h("h2", phrase("Spend")),
        h(
          "ul",
          moves.map((m) =>
            h(
              "li",
              icon("i", m.id),
              h("b", phrase(m.name)),
              priced ? h("b", String(m.cost)) : h("b"),
              h("span", doesOf(m)),
            ),
          ),
        ),
      ),
    ),
    h(
      "footer",
      button(phrase("Got it"), ctx.close, "go", { "data-test": "how-go" }),
    ),
  );
  clear(ctx.root).append(h("div.pw-sheet", { "data-scroll": true }, page));
  page.querySelector("footer .go")?.focus({ preventScroll: true });
  return {};
}
