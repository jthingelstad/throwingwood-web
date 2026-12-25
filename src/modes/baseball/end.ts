// The final: who won and how, the line score, the box score and what to do next. And the
// box score alone, opened between halves.
import type { ModeContext } from "../types.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { button, clear, h } from "../../ui/dom.ts";
import { endCard } from "../end-card.ts";
import { BOX_KEY, boxTable, lineTable } from "./score.ts";
import { finish, inningsOf, status } from "./words.ts";

const scores = (ctx: Record<string, any>, view: any) => [
  h("div.bb-board", lineTable(view, ctx.side)),
  h("div.bb-boxed", boxTable(view, ctx.side)),
  h("p.bb-key", phrase(BOX_KEY)),
];

// How many innings it was, when that is not the six of an ordinary game.
const eyebrow = (view: Record<string, any>) =>
  inningsOf(view) === 6
    ? phrase("Final · Baseball Kubb")
    : sentence`Final · Baseball Kubb · ${inningsOf(view)} innings`;

export function boxCard(
  ctx: Record<string, any>,
  view: Record<string, any>,
  close: ((...args: any[]) => any) | undefined,
) {
  return h(
    "div.bb-sheet",
    {
      role: "dialog",
      "aria-label": phrase("Box score"),
      "data-test": "box-score",
    },
    h(
      "div.bb-page",
      h(
        "header",
        h("p.bb-eyebrow", "Baseball Kubb"),
        h("h2", phrase("Box score")),
        h(
          "p",
          status(view, null, (X) => ctx.side(X).name),
        ),
      ),
      h("div.bb-body", { "data-scroll": true }, scores(ctx, view)),
      h("footer", button(phrase("Back to the game"), close, "go")),
    ),
  );
}

export function end(ctx: ModeContext) {
  return {
    show(need: Record<string, any>, view: Record<string, any>) {
      const name = (X: any) => ctx.side(X).name;
      const said = finish(need, view, name, ctx.mySide());
      const card = endCard(
        ctx,
        "div.bb-page",
        { title: said.title, test: "final" },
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
          h(
            "header",
            h("p.bb-eyebrow", eyebrow(view)),
            h("h1", said.title),
            h("p", said.line),
          ),
          h(
            "div.bb-body",
            { "data-scroll": true },
            scores(ctx, view),
            ctx.actions?.paid?.() ?? null,
            other,
          ),
          h("footer", home, games, again),
        ],
      );
      clear(ctx.root).append(h("div.bb-sheet", card.el));
      card.focus();
    },
  };
}
