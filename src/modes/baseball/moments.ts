// The big moments: what a throw did, said once over the pitch in a word, and the card
// between halves. A tap, Space, Enter or Escape ends one early. The game waits for each
// (docs/MODES.md), so they are short: the pitch has already shown the throw.
import type { ModeContext } from "../types.ts";
import { phrase } from "../../game/translate.ts";
import { button, clear, h } from "../../ui/dom.ts";
import { boxCard } from "./end.ts";
import { flash, halfCard } from "./words.ts";

export const tune = {
  card: 6500, // ms the card between halves stands before it goes by itself
  cardShort: 3800, // and after a half with nothing to read
};

// `ctx` places it over the pitch's middle.
export function flashEl(
  ctx: ModeContext,
  { word, sub, tone, ms }: { word?: any; sub?: any; tone?: any; ms?: any },
) {
  const mid = ctx.screenOf?.({ x: 0, y: 4 });
  const wide = innerWidth > innerHeight;
  const king = wide && mid ? Math.round(mid.x - innerWidth / 2) : 0;
  // a close view has the king far to a side or out of the picture: the word stays in the
  // middle then, not half off the screen with it
  const off = Math.abs(king) <= innerWidth / 4 ? king : 0;
  const el = h(
    "div.bb-flash",
    {
      role: "status",
      "data-test": "moment",
      "data-tone": tone,
    },
    h("span.bb-word", { class: word.length > 8 ? "long" : "" }, word),
    h("span.bb-sub", sub),
  );
  el.style.animationDuration = `${ms}ms`;
  el.style.setProperty("--bb-x", `${off}px`);
  return el;
}

export function moments(ctx: ModeContext, park: Record<string, any>) {
  const name = (X: any) => ctx.side(X).name;
  let end: any = null; // finishes what shows now

  // el over the pitch for ms, or until it is ended (a tap anywhere, if `tap`)
  function show(
    el: any,
    ms: number | undefined,
    { tap = true }: { tap?: boolean } = {},
  ) {
    end?.();
    // one word at a time: "Play ball!" gives way (hud.ts)
    ctx.root.querySelector(".bb-flash")?.remove();
    return new Promise<void>((done) => {
      const cover = tap ? h("div.bb-tap", { "aria-hidden": "true" }) : null;
      let timer: any = 0;
      const stop = () => {
        if (end !== stop) return;
        end = null;
        clearTimeout(timer);
        removeEventListener("keydown", key, true);
        clear(ctx.root);
        done();
      };
      const key = (e: any) => {
        if (!["Escape", " ", "Enter"].includes(e.key) || !tap) return;
        e.preventDefault();
        e.stopPropagation();
        stop();
      };
      end = stop;
      stop.hold = () => clearTimeout(timer);
      cover?.addEventListener("pointerdown", (e: any) => {
        e.preventDefault();
        stop();
      });
      addEventListener("keydown", key, true);
      ctx.root.append(...[cover, el].filter(Boolean));
      timer = setTimeout(stop, ms);
    });
  }

  function between(event: any, view: Record<string, any>) {
    const words = halfCard(event, view, ctx.need(), name);
    if (!words) return null;
    const ms = words.long ? tune.card : tune.cardShort;
    let release: any = null;
    const go = button(words.go, () => end?.(), "go bb-go", {
      "data-test": "half-go",
    });
    go.style.setProperty("--bb-ms", `${ms}ms`);
    const box = button(
      phrase("Box score"),
      () => {
        // read as long as you like: the game waits and the card no longer goes by itself
        end?.hold();
        go.classList.add("held");
        release ??= ctx.hold();
        el.append(boxCard(ctx, view, () => sheet()?.remove()));
        sheet()?.querySelector("button")?.focus({ preventScroll: true });
      },
      "",
      { "data-test": "half-box" },
    );
    const sheet = () => el.querySelector(".bb-sheet");
    const el = h(
      "div.bb-between",
      h(
        "div.bb-card",
        { role: "dialog", "aria-label": words.title, "data-test": "half-over" },
        words.eyebrow ? h("p.bb-eyebrow", words.eyebrow) : null,
        h("h2", words.title),
        h(
          "ul.bb-rows",
          words.rows.map((r) =>
            h(
              "li",
              h("b", { "data-tone": r.tone, "aria-hidden": "true" }, r.mark),
              h("span", r.text),
            ),
          ),
        ),
        // only where the game can wait for it: the host's own hold ends in 8 s, and
        // play would go on behind the open box score
        h("div.bb-actions", ctx.hold ? box : null, go),
      ),
    );
    const shown = show(el, ms, { tap: false });
    go.focus({ preventScroll: true });
    return shown.finally(() => release?.());
  }

  return {
    async play(event: any, view: Record<string, any>) {
      const said = flash(event, view, name);
      if (said) {
        if (said.cheer) park.look?.cheer();
        await show(flashEl(ctx, said), said.ms);
      }
      if (event.kind === "half") await between(event, view);
    },
    skip() {
      end?.();
    },
    destroy() {
      end?.();
    },
  };
}
