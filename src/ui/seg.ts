// The segmented bar (the Throwing Wood 1.0 design, "Segmented bar"): one joined bar
// for two to four options, the chosen part ink with paper type. It is every row's
// choice on the web: the solo card, the lobby, MENU and Settings (it replaced the
// loose .seg-btn chips). The iPhone builds the same control (its segmented bar).
//
//   const s = segBar({ choices, value, onPick, key, label })
//   s.el          the bar: role="radiogroup", each part a button with role="radio"
//   s.value()     the value chosen
//   s.set(v)      shows another value as chosen (a change made elsewhere)
//
// disabled: shown, chosen part and all, and nothing picks (the throw locked for a
// match, src/game/throw-level.ts throwLockOf)
//
// choices: [[value, label], ...]. label names the group for a screen reader (else the
// row's label names it through aria-labelledby, `labelledBy`). key: data-key, so a
// row is found (the Scene row's swatches, tests).
//
// The keyboard (the design's "Keyboard (web)"): the bar is one Tab stop, the chosen
// part; the arrow keys (and Home, End) move the choice inside it and pick as they go,
// as a radio group does. A row drawn again after a pick (MENU's render) keeps the
// keyboard's focus on the new bar's chosen part.
import { keyNamed } from "../game/inputs.ts";
import { h } from "./dom.ts";

const NEXT = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function segBar({
  choices,
  value,
  onPick = null,
  key = null,
  label = null,
  labelledBy = null,
  disabled = false,
}: {
  choices?: any;
  value?: any;
  onPick?: any;
  key?: any;
  label?: any;
  labelledBy?: any;
  disabled?: boolean;
}) {
  let current = choices.some(([v]: any[]) => v === value)
    ? value
    : choices[0][0];
  const el = h("div.seg", {
    role: "radiogroup",
    "data-key": key,
    "aria-label": labelledBy ? null : label,
    "aria-labelledby": labelledBy,
    "aria-disabled": disabled ? "true" : null,
  });
  const btns = choices.map(([v, text]: any[]) =>
    h(
      "button.seg-btn",
      {
        type: "button",
        role: "radio",
        "aria-checked": String(v === current),
        tabindex: v === current ? "0" : "-1",
        "data-value": v,
        disabled: disabled ? "" : null,
        onclick: () => pick(v, false),
        onkeydown: (e: any) => onKey(e),
      },
      text,
    ),
  );
  el.append(...btns);

  function show(v: any) {
    current = v;
    for (const b of btns) {
      const on = b.dataset.value === v;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }

  function pick(v: any, fromKey: boolean) {
    if (disabled) return;
    const changed = v !== current;
    show(v);
    if (fromKey)
      btns.find((b: Record<string, any>) => b.dataset.value === v)?.focus();
    if (changed || !fromKey) onPick?.(v);
    if (fromKey) refocus();
  }

  // MENU and Settings draw their rows again after a pick: the keyboard stays on the
  // chosen part of the bar that took this one's place.
  function refocus() {
    if (el.isConnected || !key) return;
    const again = document.querySelector<HTMLElement>(
      `.seg[data-key="${CSS.escape(key)}"] [aria-checked="true"]`,
    );
    again?.focus();
  }

  function onKey(e: any) {
    const i = choices.findIndex(([v]: any[]) => v === current);
    let j: any = null;
    if (e.key in NEXT)
      j =
        (i + (NEXT as Record<string, any>)[e.key] + choices.length) %
        choices.length;
    else if (keyNamed("first", e)) j = 0;
    else if (keyNamed("last", e)) j = choices.length - 1;
    if (j === null || disabled) return;
    e.preventDefault();
    pick(choices[j][0], true);
  }

  return {
    el,
    value: () => current,
    set: show,
  };
}
