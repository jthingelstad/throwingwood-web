// The two pages of the mode: the end (who won, what each side earned and spent, the move
// that did the most) and the one screen of rules. Each fills its slot (docs/MODES.md).
import type { ModeContext } from "../types.ts";
import type { Sides } from "../../engine/answers.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { clear, h } from "../../ui/dom.ts";
import { endCard } from "../end-card.ts";
import { endSentence } from "../../ui/end-card.ts";
import { rulesPage } from "../rules-page.ts";
import { TEAM } from "../../render/palette.ts";
import { byPrice, doesOf, EARNS, iconOf, NAMES } from "./moves.ts";

const icon = (tag: string, id: string) => {
  const el = h(tag, { "aria-hidden": "true" });
  el.innerHTML = iconOf(id);
  return el;
};

// One side's line: its name, two numbers, and a bar as long as what it earned, solid as
// far as what it spent.
function sideLine(
  name: any,
  side: string,
  t: Record<string, any>,
  most: number,
) {
  const bar = h("div.pw-bar", h("i"));
  const set = (k: string, v: string) => bar.firstChild.style.setProperty(k, v);
  set("--c", (TEAM as Record<string, any>)[side].fill);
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
export function bestWords(
  best: { felled: number; move: string; side: string } | null,
  me: string,
  nameOf: (...args: any[]) => any,
) {
  if (!best?.move || !(best.felled > 1)) return null;
  return best.side === me
    ? sentence`Your best move took ${best.felled} kubbs`
    : sentence`${nameOf(best.side)}'s best move took ${best.felled} kubbs`;
}

// How it ended when the king did not simply fall at the end ("Ole's bomb took the king too
// soon", "Ole resigned"): the engine's line that is neither the best move nor a side's
// totals, which this page draws itself. A name is a string, or [the engine's, the one
// shown]. `bot` is the name shown for the side the engine
// calls "Computer".
export function howWords(
  lines: string[] | undefined,
  names: (string | string[])[],
  bot: any = null,
) {
  const said = [
    ...names.map((n) => (typeof n === "string" ? [n, n] : n)),
    ...(bot ? [["Computer", bot]] : []),
  ];
  // Filter the engine's original lines, then translate for display.
  const drawn = ["Best move: ", ...said.map(([n]) => `${n}: `)];
  const line = (lines ?? []).find(
    (l: string) => !drawn.some((d) => l.startsWith(d)),
  );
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
export const endWords = (
  need: Record<string, any>,
  names: Sides<string>,
  me: string,
  bot: any = null,
) =>
  howWords(
    need.lines,
    // the engine's lines have a side of several by its team name
    (["A", "B"] as const).flatMap((X) => [
      names[X],
      ...(need.teams?.[X] && need.teams[X] !== names[X]
        ? [[need.teams[X], names[X]]]
        : []),
    ]),
    bot,
  ) ||
  (need.how?.endsWith?.(" hit the king too soon")
    ? endSentence(need, { names, me })
    : null);

export function end(ctx: ModeContext) {
  return {
    show(need: Record<string, any>, view: Record<string, any>) {
      const me = ctx.mySide();
      const nameOf = (X: string) => ctx.side(X)?.name ?? sentence`Team ${X}`;
      // in a sentence
      const saying = (X: string) => ctx.side(X)?.said ?? nameOf(X);
      const won = need.winner?.winner ?? need.winner;
      const T = view?.totals;
      const best = T?.best;
      const words = bestWords(best, me, saying);
      const ended = endWords(
        need,
        { A: saying("A"), B: saying("B") },
        me,
        ["A", "B"].filter((X) => ctx.side(X)?.face?.bot).map(nameOf)[0],
      );
      const title =
        won !== "A" && won !== "B"
          ? phrase("Game over")
          : won === me
            ? phrase("You win")
            : sentence`${saying(won)} wins`;
      const order = me === "B" ? ["B", "A"] : ["A", "B"];
      const most = T?.A && T?.B ? Math.max(1, T.A.earned, T.B.earned) : 0;
      const card = endCard(
        ctx,
        "div.pw-page.pw-end",
        { title, test: "power-end" },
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
                    phrase(
                      view.moves?.find(
                        (m: Record<string, any>) => m.id === best.move,
                      )?.name,
                    ) ?? best.move,
                  ),
                  h("span", words),
                ),
              )
            : null,
          ctx.actions?.paid?.() ?? null,
          h("footer", home, games, other, again),
        ],
      );
      clear(ctx.root).append(
        h("div.pw-sheet", { "data-scroll": true }, card.el),
      );
      card.focus();
    },
  };
}

export function how(ctx: ModeContext) {
  const priced = ctx.view?.()?.moves;
  const moves = priced ? byPrice(priced) : NAMES;
  rulesPage(ctx, {
    title: "Power Kubb",
    lead: phrase(
      "It is Kubb, and what you do on the pitch fills your meter. Spend it on a move before you throw.",
    ),
    label: phrase("How Power Kubb plays"),
    test: "power-how",
    cls: "pw-how",
    body: [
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
    ],
  });
  return {};
}
