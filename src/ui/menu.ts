// The menu, from MENU in the header's plate (src/game/hud.ts). The 1.0 design: a two
// by two grid of plain buttons (Settings, Score sheet, How to throw, Feedback), then
// Raising (a match that raises by hand, for the side this browser plays), BACK TO
// THE MATCH as the one go button, and RESIGN and HOME quiet; at its foot, small, the
// release label (src/site/release.ts): "0.2.0 (0.8.1)". Settings opens the device's
// settings as a card of their own over the pitch (src/ui/settings.ts
// settingsCard), DONE at its bottom right back to the menu. Watching, the View row;
// on the practice pitch, that pitch's own Surface and Scene (the practice menu was
// not drawn: its rows stay as they were, under the grid). A match's own options are
// not here: they are set on the solo card or in the lobby; Raising is the part-way
// choice the raise panel also offers (REST OF GAME, BY HAND).
import { phrase, wordRows, wordTable } from "../game/translate.ts";
import { say } from "../game/hand.ts";
import { throwNext } from "../game/throw-level.ts";
import { keyNamed } from "../game/inputs.ts";

import { h, button, clear } from "./dom.ts";
import { seg, settingsCard } from "./settings.ts";
import { profileName } from "../game/profile.ts";
import { sceneId } from "../render/scenes.ts";
import { optionRows } from "../net/lobby.ts";
import { openScenePicker, scenePlate, SCENE_TEXT } from "./scene-tiles.ts";

// watching the computer (src/main.ts watchView)
const VIEWS = wordRows([
  ["wide", "Wide"],
  ["thrower", "Thrower's"],
]);
const RAISING = wordRows([
  ["hand", "By hand"],
  ["auto", "Automatic"],
]);

// The device rows' view of a Game and its Sound: read as each row is drawn, so the
// Settings card, drawn again after a pick, shows the values as they now are.
function gameDevice(game: Record<string, any>, sound: Record<string, any>) {
  return {
    names: game.names,
    get name() {
      return game.playerName;
    },
    // the signed-in player's profile name, or null (src/game/profile.ts)
    get profile() {
      return profileName();
    },
    setName: (t: any) => game.setPlayerName(t),
    get meterSide() {
      return game.meterSide;
    },
    setMeterSide: (v: any) => game.setMeterSide(v),
    get throwLevel() {
      return game.throwLevel;
    },
    setThrowLevel: (v: any) => game.setThrowLevel(v),
    // why the throw cannot change now (a match on a pitch), or null
    get throwLocked() {
      return game.standardOnly ? say("race") : (game.throwLocked?.() ?? null);
    },
    // a pick now is for the next game
    get throwNext() {
      return throwNext(game);
    },
    get muted() {
      return sound?.muted;
    },
    setMuted: sound
      ? (on: any) => {
          sound.unlock();
          sound.setMuted(on);
        }
      : null,
  };
}

export const RESIGN_ASK = wordTable({
  title: "Resign this game?",
  words: "This cannot be undone.",
  no: "KEEP PLAYING",
  yes: "RESIGN",
});

export class Menu {
  declare hooks: any;
  declare btn: any;
  declare el: any;
  declare root: any;
  declare settings: any;
  declare asking: boolean;
  declare render: any;
  declare body: any;
  declare esc: any;
  declare alone: boolean;
  declare looks: ReturnType<typeof setInterval> | undefined;

  // hooks: { game, sound, howto, home, resign?, scene?, sheet?, rules?, report?, view?, release?: { text, detail }, mode }
  // view: { get() -> "wide" | "thrower", set(v) }
  constructor(root: any, hooks: Record<string, any>) {
    this.hooks = hooks;
    // MENU as a word inside the header's plate (src/game/hud.ts menuSlot)
    this.btn = h(
      "button.btn.small.menu-btn",
      {
        type: "button",
        "aria-label": phrase("Menu"),
        "aria-expanded": "false",
        "data-test": "menu",
        onclick: () => (this.el ? this.close() : this.open()),
      },
      // round, three bars (the new look's score strip, game.css .menu-bars)
      h("span.menu-bars", { "aria-hidden": "true" }, h("i"), h("i"), h("i")),
    );
    (hooks.game?.hud?.menuSlot ?? root).append(this.btn);
    this.root = root;
    this.el = null;
  }

  open() {
    const { game, howto, home } = this.hooks;
    game.modal++;
    const body = h("div.card.menu", {
      "data-test": "menu-card",
      role: "dialog",
      "aria-label": phrase("Menu"),
    });
    const scrim = h("div.scrim.menu-scrim", body);
    scrim.addEventListener("pointerdown", (e: any) => {
      if (e.target === scrim) this.close();
    });
    this.settings = null;
    this.asking = false;
    const matchOn = () =>
      game.mode === "match" && !!game.need && game.need.kind !== "over";
    // (in a race, whoever is out or home has nothing left to give up)
    const raced = () => {
      const race = game.need?.variant;
      const mine = race?.lanes?.[race.lane];
      return !!mine?.out || mine?.time != null;
    };
    const mayResign = () =>
      matchOn() && game.localSide !== null && !raced() && !!this.hooks.resign;
    let offered = false;
    const render = () => {
      clear(body);
      offered = mayResign();
      if (this.asking) return body.append(...this.resignCard());
      const n = game.need;
      const inMatch = matchOn();
      const plays = game.localSide != null || !!game.seat?.sides?.length;
      const canResign = offered;
      // (resignNext: said while others' actions wait here, sent after them)
      const resigning = !!(n?.resignPending || game.resignNext);
      // the release label, "0.2.0 (0.8.1)"
      const r = this.hooks.release;
      const release = typeof r === "string" ? { text: r } : r?.text ? r : null;
      const act = (fn: (...args: any[]) => any) => () => {
        this.close();
        fn();
      };
      // Raising: the part-way choice for a match that raises by hand, this
      // browser's own (src/game/auto-raise.ts)
      const raising =
        inMatch &&
        plays &&
        !game.racing && // a race raises nothing
        !game.unattended &&
        (game.matchRaising === "hand" || game.autoRaise?.seen);
      const grid = [
        // the MMenu board's rows: one or two plain words each
        button(phrase("Settings"), () => this.openSettings(), "menu-row", {
          "data-test": "menu-settings",
        }),
        this.hooks.sheet && game.mode === "match"
          ? button(phrase("Score sheet"), act(this.hooks.sheet), "menu-row", {
              "data-test": "menu-sheet",
            })
          : null,
        button(phrase("How to throw"), act(howto), "menu-row", {
          "data-test": "menu-howto",
        }),
        // a game mode's own rules (docs/MODES.md)
        this.hooks.rules
          ? button(phrase("How it plays"), act(this.hooks.rules), "menu-row", {
              "data-test": "menu-rules",
            })
          : null,
        this.hooks.report
          ? button(phrase("Feedback"), act(this.hooks.report), "menu-row", {
              "data-test": "report",
            })
          : null,
      ].filter(Boolean);
      const row = (test: string, label: any, control: any) =>
        h(
          "div.opt",
          { "data-test": test },
          h("span.opt-label", label),
          control,
        );
      // DOM append writes a null as the text "null": leave the absent rows out
      const back = button(
        phrase("BACK TO THE PITCH"),
        () => this.close(),
        "go wide",
        {
          "data-default": true,
          "data-test": "menu-back",
        },
      );
      // In play the two sticks and the D-pad are busy. The menu also
      // reaches the pitch buttons that otherwise need a pointer.
      if (document.documentElement?.dataset?.input) {
        for (const control of this.root.querySelectorAll(
          ".tray-pair button, [data-test=reset], .emote-btn, [data-test=cpu-speed]",
        )) {
          if (!control.getClientRects().length || control.disabled) continue;
          const label =
            control.getAttribute("aria-label") || control.textContent;
          grid.push(
            button(
              label,
              act(() => control.click()),
              "menu-row",
            ),
          );
        }
      }
      const rows = [
        h("h2.display", phrase("Menu")),
        back,
        h("div.menu-grid", grid),
        raising
          ? row(
              "menu-raising",
              phrase("Raising"),
              seg(
                RAISING,
                game.autoRaise?.game ? "auto" : "hand",
                (v) => {
                  game.setRaise(v);
                  render();
                },
                "raising",
                phrase("Raising"),
              ),
            )
          : null,
        this.hooks.view
          ? row(
              "menu-view",
              phrase("View"),
              seg(
                VIEWS,
                this.hooks.view.get(),
                (v) => {
                  this.hooks.view.set(v);
                  render();
                },
                "view",
                phrase("View"),
              ),
            )
          : null,
        // the practice pitch's Scene as picture tiles (engine 0.14), from the
        // engine's card (pitch.optionRows). A scene, its surface and its set are one
        // unit (engine 1.10.0), so there is no Surface row.
        ...(game.mode === "practice" && this.hooks.scene
          ? this.practiceRows(game)
          : []),
        h(
          "div.card-foot",
          canResign
            ? button(
                resigning ? phrase("RESIGNING...") : phrase("RESIGN"),
                () => this.askResign(),
                "quiet",
                { disabled: resigning, "data-test": "menu-resign" },
              )
            : h("span"),
          button(phrase("HOME"), home, "quiet", { "data-test": "menu-home" }),
        ),
        release
          ? h(
              "p.menu-version",
              { "data-test": "menu-version" },
              h("span", { "data-test": "menu-version-label" }, release.text),
            )
          : null,
      ];
      body.append(...rows.filter(Boolean));
    };
    this.render = render;
    render();
    this.root.append(scrim);
    this.el = scrim;
    this.body = body;
    // Opened as a match came in or ended behind it: what it offers follows.
    clearInterval(this.looks);
    this.looks = setInterval(() => {
      if (this.settings || this.asking || mayResign() === offered) return;
      const at = (document.activeElement as HTMLElement | null)?.dataset?.test;
      render();
      if (at)
        body
          .querySelector(`[data-test="${at}"]`)
          ?.focus({ preventScroll: true });
    }, 250);
    this.btn.setAttribute("aria-expanded", "true");
    this.esc = (e: any) => {
      if (!keyNamed("back", e)) return;
      if (this.settings) this.closeSettings();
      else if (this.asking) this.askResign(false);
      else this.close();
    };
    window.addEventListener("keydown", this.esc);
    requestAnimationFrame(() =>
      body.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
  }

  // RESIGN asks first, in the menu's own place: the menu stays open under the question, so
  // what it holds (a race against the computer) stays held, and a shared pitch's game goes
  // on behind it. No, or Escape, is back to the menu or the pitch with nothing changed.
  askResign(on = true) {
    if (!this.el) return;
    this.asking = on;
    this.body.setAttribute(
      "aria-label",
      on ? RESIGN_ASK.title : phrase("Menu"),
    );
    this.render();
    this.body
      .querySelector(on ? "[data-default]" : "[data-test=menu-resign]")
      ?.focus({ preventScroll: true });
  }

  resignCard() {
    return [
      h("h2.display", RESIGN_ASK.title),
      h("p", RESIGN_ASK.words),
      button(RESIGN_ASK.no, () => this.close(), "go wide", {
        "data-default": true,
        "data-test": "resign-no",
      }),
      h(
        "div.card-foot",
        h("span"),
        button(
          RESIGN_ASK.yes,
          () => {
            this.close();
            // (a shared pitch's game may have ended while this asked)
            if (this.hooks.game.need?.kind !== "over") this.hooks.resign();
          },
          "quiet",
          { "data-test": "resign-yes" },
        ),
      ),
    ];
  }

  // Settings from the menu: the device's rows as a card of their own in the menu's
  // place, DONE (or Escape) back to the menu.
  // Practice's Scene tiles.
  practiceRows(game: Record<string, any>) {
    const scene = sceneId(game.viewData?.scene);
    let card;
    try {
      card = optionRows(scene);
    } catch {
      return [];
    }
    const sceneRow = card.rows.find(([k]: any[]) => k === "scene");
    const name = sceneRow[2].find(([v]: any[]) => v === scene)?.[1] ?? scene;
    // the Scene row: the scene as a plate, CHANGE opens the scene picker (2.1.2)
    return [
      h(
        "div.opt.opt-scene",
        { "data-test": "menu-scene" },
        h("span.opt-label", { id: "menu-label-scene" }, sceneRow[1]),
        scenePlate({
          id: scene,
          name,
          game,
          test: "menu-scene-plate",
          change: () =>
            openScenePicker(this.root, {
              choices: sceneRow[2],
              value: scene,
              game,
              go: () => SCENE_TEXT.done,
              test: "menu-scene-picker",
              onPick: (v: string | number | null | undefined) => {
                if (v === scene) return;
                this.hooks.scene(v);
                this.render?.();
              },
            }),
        }),
      ),
    ];
  }

  openSettings() {
    if (!this.el || this.settings) return;
    const { game, sound } = this.hooks;
    const dev = gameDevice(game, sound);
    const card = settingsCard(dev, {
      done: () => this.closeSettings(),
      release: null,
      onWrong: this.hooks.report
        ? () => {
            this.close();
            this.hooks.report({ translation: true });
          }
        : null,
    });
    this.settings = card;
    this.body.hidden = true;
    this.el.append(card.el);
  }

  // Settings alone, from a card's SETTINGS (the lobby's and the welcome card's name
  // row): the menu opens on Settings, and DONE or Escape closes it all, back to the card.
  settingsAlone() {
    if (!this.el) this.open();
    this.alone = true;
    this.openSettings();
  }

  closeSettings() {
    if (!this.settings) return;
    if (this.alone) return this.close();
    this.settings.destroy?.();
    this.settings.el.remove();
    this.settings = null;
    if (!this.body) return;
    this.body.hidden = false;
    this.render?.();
    this.body
      .querySelector("[data-test=menu-settings]")
      ?.focus({ preventScroll: true });
  }

  close() {
    this.alone = false;
    if (!this.el) return;
    clearInterval(this.looks);
    this.el.remove();
    this.el = null;
    this.settings?.destroy?.();
    this.settings = null;
    this.body = null;
    this.hooks.game.modal = Math.max(0, this.hooks.game.modal - 1);
    this.btn.setAttribute("aria-expanded", "false");
    window.removeEventListener("keydown", this.esc);
    // the keyboard goes back to MENU (a card the menu opens takes it from there, and
    // gives it back to MENU when it closes)
    if (this.btn.isConnected) this.btn.focus({ preventScroll: true });
  }
}
