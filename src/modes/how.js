// A mode's rules (its module's `how`) with no game under them, over the page `ui`.
import { h } from "../ui/dom.js";
import { keyNamed } from "../game/inputs.js";

export function openHow(mod, ui) {
  if (!mod?.how) return () => {};
  const root = h("div.mode-how", { "data-test": "mode-how" });
  const layer = h(
    "div.mode-layer.mode-layer-page",
    mod.css ? h("style", mod.css) : null,
    root,
  );
  let part = null;
  const close = () => {
    document.removeEventListener("keydown", key, true);
    part?.destroy?.();
    layer.remove();
  };
  const key = (e) => {
    if (!keyNamed("back", e)) return;
    e.stopPropagation();
    close();
  };
  document.addEventListener("keydown", key, true);
  ui.append(layer);
  part = mod.how({ root, close, reduced: () => false }) ?? null;
  return close;
}
