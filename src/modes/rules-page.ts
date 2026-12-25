// How a mode plays, on one page that looks the same in every mode: its name on wood, its
// rules on paper, and "Got it" at the foot, always on the screen (styles/game/modes.css).
// A mode's `how(ctx)` fills it (docs/MODES.md).
//   title  the game's name; lead: a line under it, or null
//   label  what the page is, read out; test, cls: the mode's own names for it
//   body   the rules, as nodes
import { phrase } from "../game/translate.ts";
import { button, clear, h } from "../ui/dom.ts";

export function rulesPage(
  ctx: Record<string, any>,
  {
    title,
    lead = null,
    label,
    test,
    cls,
    body,
  }: {
    title?: any;
    lead?: any;
    label?: any;
    test?: any;
    cls?: any;
    body?: any;
  },
) {
  const go = button(phrase("Got it"), () => ctx.close?.(), "go big", {
    "data-test": "how-go",
  });
  const page = h(
    "div.rules-page",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-label": label ?? title,
      "data-test": test,
    },
    h("header", h("h1", title), lead ? h("p", lead) : null),
    h(`div.rules-body.${cls}`, { "data-scroll": true }, body),
    h("footer", go),
  );
  clear(ctx.root).append(h("div.rules-scrim", page));
  go.focus({ preventScroll: true });
  return page;
}
