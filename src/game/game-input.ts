import { controllerReader, glyph, menuKeys, keyIs, keysFor } from "./inputs.ts";
import { stepTarget } from "./target-step.ts";
import {
  focusLayer,
  goBack,
  isModeCard,
  navigate,
  takeFocus,
  typing,
} from "../ui/game-focus.ts";
import {
  checking,
  checkFrame,
  checkTap,
  backFromCheck,
  controllerLag,
  offerCheck,
} from "../ui/controller-check.tsx";

// One listener for the page. Home and standalone cards have no GameLoop.
// A running pitch takes over polling before advancing the meter each frame.
export function gameInput(ui: Record<string, any>) {
  const read = controllerReader();
  const root = document.documentElement;
  let game: any = null,
    family: any = null,
    plan = "arc",
    handoff = false;
  let lastFocus: any = null,
    lastPosition: any = null;
  const badge = document.createElement("span");
  badge.className = "focus-glyph";
  badge.setAttribute("aria-hidden", "true");
  badge.hidden = true;
  document.body.append(badge);
  function use(next: any) {
    if (family === next) return;
    family = next;
    if (!family) {
      delete root.dataset.input;
      badge.hidden = true;
    } else {
      root.dataset.input = family;
      for (const action of [
        "throw",
        "view",
        "moves",
        "menu",
        "aim",
        "stand",
        "back",
        "next",
        "previous",
        "trigger",
      ])
        root.style.setProperty(
          "--key-" + action,
          JSON.stringify(glyph(next, action) ?? ""),
        );
      badge.textContent = glyph(next, "select") as string;
    }
    try {
      if (next) sessionStorage.setItem("kubb:input", next);
      else sessionStorage.removeItem("kubb:input");
    } catch {
      /* private browsing */
    }
  }
  try {
    const previous = sessionStorage.getItem("kubb:input");
    if (["keys", "ps", "switch", "plain", "xbox"].includes(previous!)) {
      use(previous);
      handoff = previous !== "keys";
    }
  } catch {
    /* storage unavailable */
  }

  // The control a player moved to with Tab: Space and Enter are that one's. A button
  // that has the focus from a click, or got it back from a sheet that closed, gives it up
  // to the throw (the button over the pitch says "Space THROW").
  let tabbing = false,
    tabbed: any = null;
  document.addEventListener("focusin", (e) => {
    tabbed = tabbing ? e.target : null;
  });
  function letGo(e: Record<string, any>) {
    const t = e.target;
    if (
      e.repeat ||
      t === tabbed ||
      typing(t) ||
      // the row an open tray has lit: Enter buys it
      t.closest(".pw-tray") ||
      !keyIs("throw", e) ||
      !t.matches("button, a, [role=button], [role=slider]") ||
      !game ||
      game.scenery ||
      game.observing ||
      game.driver ||
      game.modal
    )
      return;
    t.blur();
  }

  function back(layer: Record<string, any>) {
    if (checking()) {
      backFromCheck();
      return true;
    }
    // (over a mode's card, what is under it: the mode's own back, else MENU)
    if (layer && !layer.matches(".panel") && !isModeCard(layer))
      return goBack(layer, ui);
    if (game?.hud.tray?.open) return false;
    // a finished game goes home from its card, as Kubb's does
    const home = layer?.querySelector("[data-test=end-home]");
    if (home) {
      home.click();
      return true;
    }
    if (game?.modeHost?.back()) return true;
    if (game?.timedSwing) game.cancelSwipe();
    else ui.querySelector(".menu-btn")?.click();
    return true;
  }
  function key(e: KeyboardEvent & { target: any }) {
    if (!e.isTrusted || e.metaKey || e.altKey || e.ctrlKey) return;
    use("keys");
    const action = menuKeys[e.code];
    const layer = focusLayer(ui, game);
    if (keyIs("focus", e)) {
      tabbing = true;
      setTimeout(() => (tabbing = false), 0);
    } else if (!layer) letGo(e);
    if (
      layer?.matches(".panel") &&
      game.phase === "punish" &&
      e.code.startsWith("Arrow")
    ) {
      movePunishment({
        dx: Number(action === "right") - Number(action === "left"),
        dy: Number(action === "up") - Number(action === "down"),
      });
    } else if (action === "back") {
      if (!e.repeat && !back(layer)) return;
    } else if (!layer) {
      if (
        keyIs("skip", e) &&
        !e.repeat &&
        !typing(e.target) &&
        game.fastCpu &&
        game.cpuTurn()
      ) {
        game.skipCpu();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (!keyIs("view", e) || game.observing || game.modal || typing(e.target))
        return;
      if (!e.repeat) game.setPitchView(!game.pitchOn());
    } else if (keyIs("focus", e)) {
      if (layer === ui) return;
      navigate(layer, e.shiftKey ? "reverse" : "tab");
    } else if (!action || typing(e.target)) return;
    else if (layer.matches(".replay-bar") && keyIs("pause", e)) {
      // Always use the replay's playback action. Suppress the focused
      // button's native click and the game's Space-to-skip for this press.
      if (!e.repeat) layer.querySelector("[data-test=replay-play]")?.click();
    } else if (action === "select") {
      if (e.repeat && checking()) {
        e.preventDefault();
        return;
      }
      if (
        !e.repeat &&
        checking() &&
        e.target.matches(".check-meter + .row .go")
      ) {
        checkTap(e.timeStamp);
      } else if (
        layer.contains(e.target) &&
        e.target !== layer &&
        e.target !== ui &&
        !(e.code === "Space" && e.target.matches("a"))
      )
        return;
      else if (!e.repeat) navigate(layer, action);
    } else if (
      // (its own left and right: a segmented choice, the home's game modes)
      e.target.matches(".seg-btn, [data-sideways]") &&
      ["left", "right"].includes(action)
    )
      return;
    else navigate(layer, action);
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  window.addEventListener("keydown", key, true);
  const pointer = () => use(null);
  window.addEventListener("pointerdown", pointer, true);
  window.addEventListener("wheel", pointer, true);
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.isTrusted) pointer();
    },
    true,
  );

  function onPitch(sample: Record<string, any>) {
    const { actions, aim, stand, time } = sample;
    const act = actions[0];
    if (act === "view") {
      if (game.observing) ui.querySelector("[data-test=view]")?.click();
      else game.setPitchView(!game.pitchOn());
      return;
    }
    if (game.modal || game.driver || game.scenery || game.frozen) return;
    if (act === "throw") {
      if (game.fastCpu && game.cpuTurn()) {
        game.skipCpu();
        return;
      }
      if (game.phase === "play") {
        game.skip();
        return;
      }
      if (game.phase === "lift") {
        game.skipLifts();
        return;
      }
    }
    if (
      game.phase !== "aim" ||
      !game.mayAct() ||
      !game.out?.aim ||
      game.out.aim.watching ||
      game.ptr ||
      game.engine.job
    )
      return;
    if (act === "throw" || act === "trigger") {
      if (!game.timedSwing && offerCheck(game)) return;
      game.throwButton(time / 1000, controllerLag() / 1000);
      return;
    }
    if (game.timedSwing || game.handLocked?.()) return;
    game.aimInput();
    game.nudge.input();
    game.cards?.dropCue();
    game.padAim = aim;
    game.padStand = stand;
    if (act === "targetLeft" || act === "targetRight") {
      const args = stepTarget(
        {
          items: game.items,
          aim: game.out.aim,
          kingShot: game.need?.setup?.kingShot,
          screenOf: (p: Record<string, any>) => game.screenOf(p),
        },
        act === "targetLeft" ? -1 : 1,
      );
      if (args) game.aimResult(game.engine.setTarget(...args));
    }
    if (act === "arc" || act === "side") plan = act;
    if (act === "higher" || act === "lower")
      game.planStep(plan, act === "higher" ? 1 : -1);
    if (root.dataset.plan !== plan) root.dataset.plan = plan;
  }

  // A mode's own part of the pitch (Power Kubb's moves): whether it took the press.
  const modeTook = (action: any) =>
    !(game.modal || game.driver || game.scenery || game.frozen) &&
    !!game.modeHost?.pad(action);

  function movePunishment({ dx, dy }: { dx?: any; dy?: any }) {
    const p = game.punishAt ?? game.need.cursor;
    game.punishMove(p.x + 0.05 * dx, p.y + 0.05 * dy, true);
  }

  function dispatch(sample: Record<string, any>, layer: any) {
    use(sample.family);
    const action = sample.actions[0];
    if (
      action === "back" ||
      (action === "menu" && layer?.matches(".menu-scrim"))
    ) {
      if (!back(layer)) {
        const el = layer ? takeFocus(layer) : null;
        (el ?? window).dispatchEvent(
          new KeyboardEvent("keydown", {
            code: keysFor("back")[0],
            key: keysFor("back")[0],
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      return;
    }
    if (action === "menu") {
      if (
        layer &&
        !layer.matches(".end-scrim,.panel,.replay-bar") &&
        !isModeCard(layer)
      )
        layer
          .querySelector("[data-test=lobby-menu], [data-test=home-settings]")
          ?.click();
      else ui.querySelector(".menu-btn")?.click();
      return;
    }
    if (!layer) {
      if (modeTook(action)) return;
      if (document.activeElement!.matches("button,a,[role=slider]"))
        (document.activeElement as HTMLElement).blur();
      return onPitch(sample);
    }
    if (layer.matches(".panel") && game.phase === "punish" && sample.aim) {
      movePunishment(sample.aim);
    }
    if (!action) return;
    if (
      checking() &&
      (action === "select" || action === "trigger") &&
      (action === "trigger" ||
        takeFocus(layer)?.matches(".check-meter + .row .go"))
    ) {
      checkTap(sample.time);
      return;
    }
    if (action !== "trigger") navigate(layer, action);
  }

  function frame() {
    if (game) game.padAim = game.padStand = null;
    const inactive = document.hidden || !document.hasFocus();
    // With no pad and no keyboard, leave layout and focus entirely alone.
    let layer;
    const sample = read(() => {
      layer = focusLayer(ui, game);
      return layer?.matches(".panel") && game.phase === "punish"
        ? "punish"
        : layer
          ? true
          : game?.modeHost?.choosing()
            ? "moves"
            : false;
    }, inactive || handoff);
    handoff = false;
    if (sample) dispatch(sample, layer);
    checkFrame();
    if (!family || inactive) return;
    const top = sample || layer === undefined ? focusLayer(ui, game) : layer;
    const at = top && takeFocus(top);
    badge.hidden = !at || typing(at);
    if (at !== lastFocus) {
      lastFocus = at;
      at?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    }
    if (!badge.hidden) {
      const r = at.getBoundingClientRect();
      const x = Math.max(20, Math.min(innerWidth - 24, r.right - 4));
      const y = r.top > 22 ? r.top + 2 : r.bottom - 2;
      const pos = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-50%)`;
      if (lastPosition !== pos) badge.style.transform = lastPosition = pos;
    }
  }
  function standalone() {
    if (game?.loop.running) return;
    frame();
    requestAnimationFrame(standalone);
  }
  requestAnimationFrame(standalone);
  return (g: Record<string, any>) => {
    game = g;
    g.loop.poll = frame;
  };
}
