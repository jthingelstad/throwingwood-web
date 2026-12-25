// A race against the computer held while the page was away (both of Speed's games): it
// goes on when the player says so, not mid-swing the moment the phone comes back. The
// card goes in `root`; destroy() takes its listener away.
import { h } from "../../ui/dom.ts";
import { WORDS } from "./words.ts";

export function pausedCard(ctx: Record<string, any>, root: any) {
  const pausedWord = h("b.sp-paused-word.sp-word", WORDS.paused);
  const goOn = h(
    "button.sp-rematch",
    { type: "button", "data-test": "speed-go-on" },
    WORDS.goOn,
  );
  const paused = h(
    "div.sp-paused",
    {
      "data-test": "speed-paused",
      role: "dialog",
      "aria-label": WORDS.paused,
      hidden: true,
    },
    pausedWord,
    goOn,
  );
  const show = (on: boolean) => {
    if (paused.hidden === !on) return;
    paused.hidden = !on;
    if (on) goOn.focus({ preventScroll: true });
  };
  goOn.addEventListener("click", () => {
    ctx.resume?.();
    show(false);
  });
  const onVisible = () => {
    if (document.hidden && ctx.pause?.()) show(true);
  };
  document.addEventListener("visibilitychange", onVisible);
  root.append(paused);
  return {
    show,
    // each frame: the race let go some other way (it ended) takes the card with it
    tick() {
      if (!paused.hidden && !ctx.paused?.()) show(false);
    },
    destroy() {
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
}
