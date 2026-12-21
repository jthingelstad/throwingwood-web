// The rules on one screen.
import { button, h } from "../../ui/dom.js";
import { lights } from "./score.js";

const svg = (box, inner) => {
  const el = h("span.bb-pic", { "aria-hidden": "true" });
  el.innerHTML = `<svg viewBox="${box}" fill="none" stroke="#16130f" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`;
  return el;
};

const RULES = () => [
  [
    h(
      "span.bb-pic.bb-nine",
      { "aria-hidden": "true" },
      Array.from({ length: 9 }, () => h("i")),
    ),
    "Nine innings",
    "Away throws in the top of each inning, home in the bottom.",
  ],
  [
    h("span.bb-pic.bb-six", lights(6, 6, "baton"), lights(3, 3, "strike")),
    "Six batons, three strikes",
    "Your half ends after six batons, or sooner on three misses.",
  ],
  [
    svg(
      "0 0 84 40",
      `<path d="M22 36l12-5 12 5-12 4z" fill="#fff"/><path d="M28 34V8h12v26z" fill="#ecd09a"/><path d="M52 37V25h24v12z" fill="#c79a58"/><path d="M52 14q8-10 16 0M68 14V6M68 14h-8" />`,
    ),
    "A baseline kubb is a run",
    "Clear the field kubbs first, as in Kubb. Then every baseline kubb you topple scores.",
  ],
  [
    svg(
      "0 0 84 40",
      `<path d="M34 39V15h16v24z" fill="#ecd09a"/><path d="M34 15V3l4 5 4-7 4 7 4-5v12z" fill="#f2b705"/>`,
    ),
    "King: a run and a reset",
    "Topple it once your targets are down: one run, one king, and the pitch stands back up. Your half goes on.",
  ],
  [
    svg(
      "0 0 84 40",
      `<path d="M4 8h76" stroke-width="3"/><path d="M26 38V24h9v14z" fill="#ecd09a"/><path d="M42 30q12-2 14-16M50 18l6-5 5 6"/>`,
    ),
    "No advantage line",
    "A field kubb you leave standing joins the baseline you were attacking.",
  ],
  [
    h("span.bb-pic.bb-ninth", { "aria-hidden": "true" }, "9th"),
    "The ninth never runs dry",
    "Batons keep coming until three strikes. Tied after nine? One baton each at the other baseline, away first.",
  ],
];

export function how(ctx) {
  const go = button("Play ball", () => ctx.close?.(), "go big", {
    "data-test": "how-go",
  });
  ctx.root.append(
    h(
      "div.bb-sheet",
      h(
        "div.bb-page.bb-how",
        {
          role: "dialog",
          "aria-label": "How Baseball Kubb plays",
          "data-test": "how",
        },
        h(
          "header",
          h("h1", "Baseball Kubb"),
          h(
            "p",
            "Same wood, same throw, same pitch. You win on runs, not on the king.",
          ),
        ),
        h(
          "div.bb-body",
          h(
            "ul.bb-rules",
            RULES().map(([pic, title, text]) =>
              h("li", pic, h("span", h("b", title), h("span", text))),
            ),
          ),
        ),
        h(
          "footer",
          h(
            "p.bb-key",
            "Baseball Kubb was created by Andy Terveer. A preview on the web: its rules may change while we try it.",
          ),
          go,
        ),
      ),
    ),
  );
  go.focus({ preventScroll: true });
  return {};
}
