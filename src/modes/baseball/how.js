// The rules on one screen.
import { phrase, sentence } from "../../game/translate.js";
import { button, h } from "../../ui/dom.js";
import { lights } from "./score.js";
import { cap, count, inningsOf, ordinal } from "./words.js";

const svg = (box, inner) => {
  const el = h("span.bb-pic", { "aria-hidden": "true" });
  el.innerHTML = `<svg viewBox="${box}" fill="none" stroke="#16130f" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`;
  return el;
};

const RULES = (n) => [
  [
    h(
      "span.bb-pic.bb-innings",
      { "aria-hidden": "true" },
      Array.from({ length: n }, () => h("i")),
    ),
    sentence`${cap(count(n))} innings`,
    phrase("Away bats in the top of each inning, home in the bottom."),
  ],
  [
    h("span.bb-pic.bb-six", lights(6, 6, "baton"), lights(3, 3, "strike")),
    phrase("Six batons, three strikes"),
    phrase("A half ends after six batons, or sooner on three misses."),
  ],
  [
    svg(
      "0 0 84 40",
      `<path d="M22 36l12-5 12 5-12 4z" fill="#fff"/><path d="M28 34V8h12v26z" fill="#ecd09a"/><path d="M52 37V25h24v12z" fill="#c79a58"/><path d="M52 14q8-10 16 0M68 14V6M68 14h-8" />`,
    ),
    phrase("A baseline kubb is a run"),
    phrase(
      "Clear the field kubbs first. A base that falls with the last one counts only if the baton hit the field kubb first.",
    ),
  ],
  [
    svg(
      "0 0 84 40",
      `<path d="M34 39V15h16v24z" fill="#ecd09a"/><path d="M34 15V3l4 5 4-7 4 7 4-5v12z" fill="#f2b705"/>`,
    ),
    phrase("King: a run and a reset"),
    phrase(
      "Once your targets are down, even on a rebound: a run, a king, the pitch stands again and your half goes on.",
    ),
  ],
  [
    svg(
      "0 0 84 40",
      `<path d="M14 38h56" stroke-width="3"/><path d="M22 37V25h30v12z" fill="#ecd09a"/><path d="M52 37V25h10l-4 3 6 3-6 3 4 3z" fill="#f2b705"/><path d="M66 4l12 12M78 4L66 16" stroke="#c0392b" stroke-width="3.5"/>`,
    ),
    phrase("An early king gives a run away"),
    phrase(
      "Too soon, and the other side gets the run and the king. The pitch stands again and your half is over.",
    ),
  ],
  [
    svg(
      "0 0 84 40",
      `<path d="M4 8h76" stroke-width="3"/><path d="M26 38V24h9v14z" fill="#ecd09a"/><path d="M42 30q12-2 14-16M50 18l6-5 5 6"/>`,
    ),
    phrase("No advantage line"),
    phrase("A field kubb left standing joins the baseline you were attacking."),
  ],
  [
    h("span.bb-pic.bb-last", { "aria-hidden": "true" }, ordinal(n)),
    phrase("The last inning never runs dry"),
    sentence`Batons keep coming until three strikes. Tied after ${count(n)}? Most kings wins, then a throw-off: one baton each, away first.`,
  ],
];

export function how(ctx) {
  const go = button(phrase("Play ball"), () => ctx.close?.(), "go big", {
    "data-test": "how-go",
  });
  ctx.root.append(
    h(
      "div.bb-sheet",
      h(
        "div.bb-page.bb-how",
        {
          role: "dialog",
          "aria-label": phrase("How Baseball Kubb plays"),
          "data-test": "how",
        },
        h(
          "header",
          h("h1", "Baseball Kubb"),
          h(
            "p",
            phrase(
              "Kubb in turns, with innings and runs: not baseball with a bat. Same wood, same throw.",
            ),
          ),
        ),
        h(
          "div.bb-body",
          h(
            "ul.bb-rules",
            RULES(inningsOf(ctx.view?.() ?? ctx.options)).map(
              ([pic, title, text]) =>
                h("li", pic, h("span", h("b", title), h("span", text))),
            ),
          ),
        ),
        h(
          "footer",
          h(
            "p.bb-key",
            phrase(
              "Baseball Kubb was created by Andy Terveer. A preview on the web: its rules may change while we try it.",
            ),
          ),
          go,
        ),
      ),
    ),
  );
  go.focus({ preventScroll: true });
  return {};
}
