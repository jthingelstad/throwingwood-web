// A mode's rules (its module's `how`) with no game under them, over the page `ui`.
// `options`: what is picked for the next game, every option of the mode's (options.ts).
import { h } from "../ui/dom.ts";
import { keyNamed } from "../game/inputs.ts";

export function openHow(mod: Record<string, any>, ui: any, options: any = {}) {
  if (!mod?.how) return () => {};
  const root = h("div.mode-how", { "data-test": "mode-how" });
  const layer = h(
    "div.mode-layer.mode-layer-page",
    mod.css ? h("style", mod.css) : null,
    root,
  );
  const reduced = () =>
    !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let part: any = null;
  const close = () => {
    document.removeEventListener("keydown", key, true);
    part?.destroy?.();
    layer.remove();
  };
  const key = (e: any) => {
    if (!keyNamed("back", e)) return;
    e.stopPropagation();
    close();
  };
  document.addEventListener("keydown", key, true);
  ui.append(layer);
  part = mod.how({ root, close, options, reduced }) ?? null;
  return close;
}
