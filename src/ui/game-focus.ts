// The current sheet owns navigation, including when it lives inside the
// dialog that opened it (a lobby seat, for instance). Never tab through it.
import { keysFor } from "../game/inputs.ts";
const layers =
  ".scrim, .lk-scrim, .badge-moment, .emote-pop-scrim, [data-pick-more-card], .lk-settings, .lk-modes-all, .mode-layer-page";
// a game mode's own card over the pitch: a question, the end, its rules
const modeCards = ".mode-layer:not(.mode-layer-page) [role=dialog]";
const controls =
  "button, a[href], input, textarea, select, [role=button], [role=slider], [tabindex]";
const tabs = ".lk-tab, .lk-wtab";

export const shown = (el: any) =>
  !!el &&
  !el.closest("[hidden], [inert]") &&
  el.getClientRects().length > 0 &&
  getComputedStyle(el).visibility !== "hidden";
const enabled = (el: any) =>
  !el.matches(":disabled,[aria-disabled=true]") && shown(el);
export const typing = (el: Record<string, any>) =>
  el.matches("input,textarea,select,[contenteditable=true]");

const last = (els: any) => [...els].reverse().find(shown);
export const isModeCard = (el: Record<string, any>) => !!el?.matches(modeCards);

export function focusLayer(
  ui: Record<string, any>,
  game?: Record<string, any> | undefined,
) {
  const intro = document.querySelector("dialog.opening[open]");
  if (intro) return intro;
  // (the page's own sheets stand over a mode's cards, wherever they are in the page)
  const top =
    last(ui.querySelectorAll(layers)) ?? last(ui.querySelectorAll(modeCards));
  if (top) return top;
  if (!game) return ui;
  // The replay bar lives after the card layer in the DOM. Its winner
  // card and any open sheet still take precedence.
  if (game.driver) {
    const replay = ui.querySelector(".replay-bar");
    if (shown(replay)) return replay;
  }
  const panel = ui.querySelector(".panel-host .panel");
  return shown(panel) ? panel : null;
}

function places(layer: Record<string, any>, tab = false) {
  return [...layer.querySelectorAll(controls)].filter(
    (el) =>
      (el.tabIndex >= 0 || (!tab && el.matches(".tile,[role=radio]"))) &&
      enabled(el),
  );
}
function focus(el: Record<string, any>) {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({
    block: "nearest",
    inline: "nearest",
    behavior: "instant",
  });
}

// `moved`: the player asked for a button. Without it the panel of an automatic raise takes no
// focus: it comes up by itself, and the press that skips a throw would end the raising (BY HAND).
export function takeFocus(layer: any, moved = false) {
  const at = document.activeElement as HTMLElement;
  if (layer.contains(at) && at !== layer && enabled(at)) return at;
  const all = places(layer, true);
  if (!moved && all.some((e) => e.matches("[data-test=raise-hand]")))
    return undefined;
  const first =
    all.find((e) => e.hasAttribute("data-default")) ??
    all.find((e) =>
      e.matches(
        ".lk-backyard .lk-big, .lk-choice[aria-checked=true], .tile[aria-checked=true]",
      ),
    ) ??
    all.find((e) => e.matches(".lk-on, .go, .lk-big-go")) ??
    all[0];
  focus(first);
  return first;
}

// Prefer the next control in the same row or column. Rank by edge gap,
// then by distance across, so a long button can reach a short one below it.
function neighbor(at: Record<string, any>, all: any[], action: string) {
  const horizontal = action === "left" || action === "right";
  const forward = action === "down" || action === "right";
  const [start, end, lo, hi] = horizontal
    ? ["left", "right", "top", "bottom"]
    : ["top", "bottom", "left", "right"];
  const a = at.getBoundingClientRect();
  let best,
    score = Infinity;
  for (const el of all) {
    if (el === at) continue;
    const b = el.getBoundingClientRect();
    const gap = forward ? b[start] - a[end] : a[start] - b[end];
    if (gap < -3) continue;
    const cross = Math.max(0, b[lo] - a[hi], a[lo] - b[hi]);
    const center = Math.abs((b[lo] + b[hi] - a[lo] - a[hi]) / 2);
    const weight = gap + cross * 3 + center * 0.2;
    if (weight < score) {
      best = el;
      score = weight;
    }
  }
  return best;
}

function cycle(all: any, at: any, step: number) {
  return all[(all.indexOf(at) + step + all.length) % all.length];
}

export function navigate(layer: Record<string, any>, action: string) {
  const at = takeFocus(layer, action !== "select");
  if (!at) return;
  if (
    (action === "next" || action === "previous") &&
    layer.querySelector("[data-step]")
  ) {
    layer.querySelector(`[data-step="${action}"]`)?.click();
    return;
  }
  if (action === "select") {
    if (!typing(at) || at.type === "checkbox" || at.type === "radio")
      at.click();
    return;
  }
  const page = action === "next" || action === "previous";
  const tab = action === "tab" || action === "reverse";
  if (page || tab) {
    const step = action === "previous" || action === "reverse" ? -1 : 1;
    const bar = page ? [...layer.querySelectorAll(tabs)].filter(enabled) : [];
    if (bar.length) {
      const next = cycle(
        bar,
        bar.find((t) => t.classList.contains("lk-on")),
        step,
      );
      focus(next);
      next.click();
    } else focus(cycle(places(layer, true), at, step));
    return;
  }
  // A segmented choice already has a keyboard action that picks and
  // restores the focus on redraw. Up/down still leave the row.
  if (at.matches(".seg-btn") && (action === "left" || action === "right")) {
    const key = keysFor(action)[0];
    at.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
      }),
    );
    return;
  }
  // past a row's end, a layer with pages turns the page (the emote picker's `data-edge`):
  // sideways from a tile only the tiles are its neighbours, never ‹ or › under them
  const sideways = action === "left" || action === "right";
  const paged = sideways && !!layer.querySelector("[data-edge]");
  const next = neighbor(
    at,
    paged && at.matches(".emote-tile")
      ? places(layer).filter((el) => el.matches(".emote-tile"))
      : places(layer),
    action,
  );
  const edge =
    !next && paged ? layer.querySelector(`[data-edge="${action}"]`) : null;
  if (edge && enabled(edge)) edge.click();
  else if (next) focus(next);
  else if (action === "down" || action === "up") {
    const scroller =
      layer.querySelector(".lk-page-main,.lk-card,.card,[data-scroll]") ??
      layer.closest("[data-scroll]") ??
      layer;
    scroller.scrollBy({ top: action === "down" ? 100 : -100 });
  }
}

// Use each screen's own back action. A sheet with its own Escape handler
// gets the event at its focused control. No blind history.back() on a pitch.
export function goBack(layer: Record<string, any>, ui: Record<string, any>) {
  if (layer.matches(".opening")) {
    layer.click();
    return true;
  }
  const back = [
    ...layer.querySelectorAll(
      [
        ".games-back",
        ".lk-close",
        ".by-back",
        ".welcome-back",
        "[data-pick-more-close]",
        ".end-home",
        "[data-test=settings-back]",
        "[data-test=locker-back]",
        "[data-test=other-back]",
        "[data-test=modes-close]",
        "[data-test=lobby-home]",
        "[data-test=make-pitch-cancel]",
        "[data-test=replay-close]",
        "[data-test=replay-back-to-pitch]",
        "[data-test=tag-page-home]",
        "[data-test=winner-home]",
        "[data-test=signin-page-home]",
        "[data-test=tv-page-home]",
      ].join(","),
    ),
  ].find(enabled);
  if (back) {
    back.click();
    return true;
  }
  if (layer === ui) {
    // Only follow entries this Home pushed. A direct link never goes
    // back to an unrelated page or to a previous match.
    if (history.state?.gameTab) {
      history.back();
      return true;
    }
    const play = [...layer.querySelectorAll('[data-tab="play"]')].find(shown);
    if (shown(play) && !play.classList.contains("lk-on")) play.click();
    focus(layer.querySelector(".lk-backyard .lk-big"));
    return true;
  }
  return false;
}
