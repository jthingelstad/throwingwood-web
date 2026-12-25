// The count to GO, for both of Speed's games: 3, 2, 1 a second apart (of the countdown's
// length), then GO for a moment. The hall's lights on the far wall count it too
// (speedway.ts).
import { h } from "../../ui/dom.ts";
import { WORDS } from "./words.ts";

const GO_MS = 900; // how long GO stands

// What the lights show at `t` ms since GO: 0 READY, 1 to 3 the count, 4 GO.
export function countAt(
  { phase, countdown = 3000 }: { phase?: any; countdown?: number },
  t: number,
) {
  if (phase === "ready") return 0;
  if (t >= 0) return 4;
  return Math.min(
    3,
    Math.max(1, Math.floor(((t + countdown) / countdown) * 3) + 1),
  );
}

// ctx: the HUD's. tick(view, t) each frame.
export function countdown(
  ctx: Record<string, any>,
  now: (...args: any[]) => any = () => performance.now(),
) {
  // (said at once: the race starts on it)
  const el = h("div.sp-lights", {
    "data-test": "speed-lights",
    "aria-live": "assertive",
    hidden: true,
  });
  const word = h("b.sp-go.sp-word");
  el.append(word);
  let lit = -1;
  let goneAt: any = null; // when GO came
  let counted = false; // saw the count: GO shows; joined partway, it does not
  return {
    el,
    tick(view: Record<string, any>, t: number) {
      const counting =
        view.phase === "ready" || view.phase === "countdown" || t < 0;
      if (counting) {
        counted = true; // a rematch's count starts GO's moment afresh
        if (t < 0) goneAt = null;
      } else goneAt ??= now() - (counted ? 0 : GO_MS);
      el.hidden = !(counting || now() - goneAt < GO_MS);
      if (el.hidden) return;
      const n = countAt({ ...view, countdown: view.countdown ?? 3000 }, t);
      if (n !== lit) {
        lit = n;
        word.textContent =
          n === 4 ? WORDS.go : n === 0 ? WORDS.ready : String(4 - n);
        word.className = `sp-go sp-word${n === 4 ? " sp-hot" : n > 0 ? " sp-num" : ""}`;
        if (n === 4) {
          goneAt ??= now();
          ctx.sound?.chord?.();
          navigator.vibrate?.(40);
        } else if (n > 0) ctx.sound?.zap?.(0.5);
      }
      el.classList.toggle("sp-calm", !!ctx.reduced?.());
    },
  };
}
