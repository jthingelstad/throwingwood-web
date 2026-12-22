// The final: who won and how, the line score, the box score and what to do next. And the
// box score alone, opened between halves.
import { button, clear, h } from "../../ui/dom.js";
import { BOX_KEY, boxTable, lineTable } from "./score.js";
import { finish, inningsOf, status } from "./words.js";

const scores = (ctx, view) => [
  h("div.bb-board", lineTable(view, ctx.side)),
  h("div.bb-boxed", boxTable(view, ctx.side)),
  h("p.bb-key", BOX_KEY),
];

// How many innings it was, when that is not the six of an ordinary game.
const eyebrow = (view) =>
  inningsOf(view) === 6
    ? "Final · Baseball Kubb"
    : `Final · Baseball Kubb · ${inningsOf(view)} innings`;

export function boxCard(ctx, view, close) {
  return h(
    "div.bb-sheet",
    { role: "dialog", "aria-label": "Box score", "data-test": "box-score" },
    h(
      "div.bb-page",
      h(
        "header",
        h("p.bb-eyebrow", "Baseball Kubb"),
        h("h2", "Box score"),
        h(
          "p",
          status(view, null, (X) => ctx.side(X).name),
        ),
      ),
      h("div.bb-body", scores(ctx, view)),
      h("footer", button("Back to the game", close, "go")),
    ),
  );
}

export function end(ctx) {
  return {
    show(need, view) {
      const name = (X) => ctx.side(X).name;
      const said = finish(need, view, name, ctx.mySide());
      const { again, home, games } = ctx.actions ?? {};
      const other = ctx.actions?.other?.();
      const page = h(
        "div.bb-page",
        { role: "dialog", "aria-label": said.title, "data-test": "final" },
        h(
          "header",
          h("p.bb-eyebrow", eyebrow(view)),
          h("h1", said.title),
          h("p", said.line),
        ),
        h(
          "div.bb-body",
          scores(ctx, view),
          ctx.actions?.paid?.() ?? null,
          other
            ? button("Play something else", other, "quiet", {
                "data-test": "end-other",
              })
            : null,
        ),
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
      clear(ctx.root).append(h("div.bb-sheet", page));
      page.querySelector("footer .go")?.focus({ preventScroll: true });
    },
  };
}
