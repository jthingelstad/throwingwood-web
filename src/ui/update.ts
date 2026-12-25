// The notice that a new version of the game is out (src/net/freshness.ts):
// small, bottom left, never in the way of a throw. RELOAD reloads only when
// the player presses it. On a shared pitch with a match on, it says to reload
// after the match and offers no button: a reload mid-match would drop this
// player from the pitch. LATER hides it for this page. `changed`: the deploy changed
// the versions of the game the site plays (an engine dropped or added), so this tab
// may no longer share a pitch with friends who have the new one: it says so.
import { phrase } from "../game/translate.ts";
import { h, button, clear } from "./dom.ts";
import { UPDATE_WORDS } from "../net/update-words.ts";
import { reload } from "../game/leave-guard.ts";

export function showUpdate(
  root: any,
  {
    canReload = () => true,
    every = 2000,
    changed = false,
  }: { canReload?: (...args: any[]) => any; every?: number; changed?: boolean },
) {
  const el = h("div.update-note", {
    role: "status",
    "data-test": "update",
  });
  let shown: any = null;
  const render = () => {
    const can = canReload();
    if (can === shown) return;
    shown = can;
    clear(el).append(
      h(
        "span.update-text",
        can
          ? changed
            ? UPDATE_WORDS.reload
            : phrase("A new version is out")
          : phrase("A new version is out: reload after this match"),
      ),
      can
        ? button(phrase("RELOAD"), reload, "small go", {
            "data-test": "update-reload",
          })
        : "",
      button(phrase("LATER"), () => close(), "small"),
    );
  };
  const timer = setInterval(render, every);
  const close = () => {
    clearInterval(timer);
    el.remove();
  };
  render();
  // first in #ui, so every card and menu opened over the pitch covers it
  root.prepend(el);
  return { close, render };
}
