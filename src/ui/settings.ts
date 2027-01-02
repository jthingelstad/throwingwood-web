import type { Names } from "../game/names.ts";
import { learning } from "../game/hand-learning.ts";
import { phrase, wordRows, wordTable } from "../game/translate.ts";
import { language, LANGUAGES } from "../game/language.ts";
import { localize } from "../game/messages.ts";
import { keyNamed } from "../game/inputs.ts";
import { CHECK_LABEL, showCheck } from "./controller-check.tsx";
// The device's settings, in one place (the owner's settings sheet, 2026-11-20):
// your name (a generated one, picked with the name row: src/ui/name-row.ts), the
// throw's level and side, and the sound. Each is kept on
// this device and is never asked per match. The same rows are MENU's top half
// (src/ui/menu.ts, inside every mode) and the /settings/ page, reached from the
// web game's page (openSettingsPage below). Match options (surface, scene, the
// computer's level, ...) are not here: they live on the solo card, the practice
// MENU and the lobby.
import { h, button } from "./dom.ts";
import {
  THROWS,
  throwNote,
  loadThrow,
  loadHand,
  saveThrow,
} from "../game/throw-level.ts";
import { prefs } from "../game/prefs.ts";
import { loadName, saveName } from "../game/player-name.ts";
import { nameRow, nameBuilder } from "./name-row.ts";
import { segBar } from "./seg.ts";
import { profileName, onProfile } from "../game/profile.ts";
import { faceImg } from "./art.ts";
import { youSheet } from "./you.ts";
import { canVibrate, hapticsOn } from "../game/king-moment.ts";

// The words (docs/SYSTEM.md "Words", Settings and the profile).
export const SETTINGS_TEXT = wordTable({
  title: "Settings",
  // the device's rows (the canvas's Settings board), for every player
  device: "This device",
  // a guest's generated name (the Settings board): the face, the name, SHUFFLE
  nameForNow: "Your name",
  shuffle: "SHUFFLE",
  done: "DONE",
  back: "BACK",
  // under the profile's name where a guest has the name picker
  fromProfile: "From your profile.",
  // under a guest's name on a pitch (the lobby, the welcome card): changed in Settings
  inSettings: "Change your name in Settings.",
});

// The solo card's, the lobby's and the welcome card's one name row: on the solo card the
// device's name and CHANGE, which opens the name picker (src/ui/name-row.ts; 2.1.2, the
// Names board), so it is picked where it is shown; a pick is the device's name
// everywhere (setName). There is no level here: from engine 0.13 a person throws on
// one meter (src/game/throw-level.ts). `key` names the row for tests (`<key>-you`, its
// name row `<key>-name`). `caption`: a label over the name ("You are" in the lobby,
// "You will be" on the welcome card); the solo card shows the name alone.
// profile: the signed-in player's profile name (src/game/profile.ts), or null. With one
// the row is that name as plain text and "From your profile.", no CHANGE (Jamie,
// 2026-12-10: the name picker is for players without an account); EDIT PROFILE in
// Settings changes it. setProfile(name|null) switches between the two.
// change: false on a pitch (the lobby, the welcome card; Jamie, 2026-12-10: a guest
// changes their name only in Settings, not on the pitch): a guest's name is plain text
// with "Change your name in Settings.", no CHANGE (`<key>-name-text`, `<key>-name-note`),
// and SETTINGS (`<key>-name-settings`) when `settings` opens them.
export function youRow(
  key: string,
  {
    names,
    name,
    setName = null,
    caption = null,
    profile = null,
    change = true,
    settings = null,
  }: {
    names?: any;
    name?: any;
    setName?: any;
    caption?: any;
    profile?: any;
    change?: boolean;
    settings?: any;
  },
) {
  const row = change
    ? nameRow({
        names,
        kind: "player",
        text: name,
        label: phrase("Your name"),
        key: `${key}-name`,
        onChange: (t: any) => setName?.(t),
      })
    : guestName(key, name, settings);
  const fixed = h("span.name-text", { "data-test": `${key}-profile-name` });
  const mine = h(
    "div.you-profile",
    {
      "data-test": `${key}-profile`,
      role: "group",
      "aria-label": phrase("Your name"),
    },
    fixed,
    h("p.opt-note", SETTINGS_TEXT.fromProfile),
  );
  const el = h(
    `div.you${caption ? ".boxed" : ""}`,
    { "data-test": `${key}-you` },
    caption ? h("span.opt-label.you-caption", caption) : null,
    row.el,
    mine,
  );
  const show = (p: string | null) => {
    const on = typeof p === "string" && p !== "";
    row.el.hidden = on;
    mine.hidden = !on;
    fixed.textContent = on ? p : "";
  };
  show(profile);
  return {
    el,
    setName(v: string) {
      row.set(v);
    },
    setProfile: show,
  };
}

// A guest's name where it is not changed (a pitch, the solo card, the share card): the
// name, where to change it and, when `settings` is given, SETTINGS to go there.
export function guestName(
  key: string,
  name: string,
  settings: ((...args: any[]) => any) | undefined,
) {
  const text = h("span.name-text", { "data-test": `${key}-name-text` }, name);
  return {
    el: h(
      "div.you-profile.you-guest",
      {
        "data-test": `${key}-name`,
        role: "group",
        "aria-label": phrase("Your name"),
      },
      h(
        "div.you-guest-line",
        text,
        settings
          ? button(phrase("SETTINGS"), settings, "small quiet", {
              "data-test": `${key}-name-settings`,
            })
          : null,
      ),
      h(
        "p.opt-note",
        { "data-test": `${key}-name-note` },
        SETTINGS_TEXT.inSettings,
      ),
    ),
    set(v: string) {
      if (typeof v === "string") text.textContent = v;
    },
  };
}

// Throw side (src/game/game.ts setMeterSide): the screen edge the throw's bar sits at.
export const SIDES = wordRows([
  ["left", "Left"],
  ["right", "Right"],
]);
export const SOUND = wordRows([
  ["on", "On"],
  ["off", "Off"],
]);

// The rows for a device:
//   { names, name, setName(t), profile, meterSide, setMeterSide(v),
//     muted, setMuted(on), haptics, setHaptics(on) (null where nothing vibrates) }
// render() draws them again after a pick. `profile`: the signed-in player's profile
// name (src/game/profile.ts), or null; with one there is no name row (the name is the
// profile's, changed with EDIT PROFILE).
export function deviceRows(
  dev: Record<string, any>,
  render: (...args: any[]) => any,
  {
    profile = dev.profile,
    nameRow: withName = true,
  }: { profile?: any; nameRow?: boolean } = {},
) {
  const guest = !profile && withName;
  const using = dev.engine?.row() ?? null;
  // the name picker (2.1.2: word buttons, four names to take, SHUFFLE THESE), a guest's
  const name: any =
    guest &&
    nameBuilder({
      names: dev.names,
      kind: "player",
      text: dev.name,
      label: phrase("Your name"),
      key: "settings-name",
      onChange: (t: any) => dev.setName(t),
    });
  const row = (
    test: string,
    label: string,
    control: any,
    note: any = null,
    noteTest: any = null,
  ) =>
    h(
      "div.opt",
      { "data-test": test },
      h("span.opt-label", label),
      control,
      note ? h("p.opt-note", { "data-test": noteTest }, note) : null,
    );
  // the Throw row (the Settings board): its label over a bar the card's width
  const wide = (...args: Parameters<typeof row>) => {
    const el = row(...args);
    el.classList.add("opt-wide");
    return el;
  };
  return [
    guest
      ? h(
          "div.opt.opt-name",
          { "data-test": "settings-name-row" },
          h("span.opt-label", phrase("Your name")),
          name.el,
        )
      : null,
    guest ? h("hr.rule") : null,
    // the sound as a choice that shows which it is (it was one button, SOUND: ON,
    // that read as its own state)
    dev.setMuted
      ? row(
          "mute",
          phrase("Sound"),
          seg(
            SOUND,
            dev.muted ? "off" : "on",
            (v) => {
              dev.setMuted(v === "off");
              render();
            },
            "sound",
            phrase("Sound"),
          ),
        )
      : null,
    // Haptics (web 3.1.29): the king's buzz (src/game/king-moment.ts), only on a
    // device that can vibrate
    dev.setHaptics
      ? row(
          "haptics",
          phrase("Haptics"),
          seg(
            SOUND,
            dev.haptics ? "on" : "off",
            (v) => {
              dev.setHaptics(v === "on");
              render();
            },
            "haptics",
            phrase("Haptics"),
          ),
        )
      : null,
    // the person's throw (engine 1.3 on): the meter's bars, the device's. Locked while
    // this browser plays a match on a pitch (`throwLocked`, its reason in the note)
    dev.setThrowLevel
      ? wide(
          "menu-throw",
          phrase("Throw", "noun"),
          seg(
            THROWS,
            dev.throwLevel,
            (v) => {
              dev.setThrowLevel(v);
              render();
            },
            "throw",
            phrase("Throw", "noun"),
            !!dev.throwLocked,
          ),
          throwNote(dev),
          "menu-throw-note",
        )
      : null,
    // an account given an engine on trial (src/game/engine-choice.ts); /settings/ only:
    // a match in MENU keeps the engine it began on
    using
      ? wide(
          "menu-engine",
          phrase("Using engine"),
          seg(
            using.choices,
            using.value,
            (v) => {
              dev.engine.pick(v);
              render();
            },
            "engine",
            phrase("Using engine"),
          ),
        )
      : null,
    row(
      "menu-side",
      phrase("Throw side"),
      seg(
        SIDES,
        dev.meterSide,
        (v) => {
          dev.setMeterSide(v);
          render();
        },
        "meter-side",
        phrase("Throw side"),
      ),
    ),
  ].filter(Boolean);
}

// The same settings with no game around them: read from and written to the prefs
// the game reads when it starts (src/game/game.ts, src/game/sound.ts). names: the
// engine's door (src/game/names.ts).
export function prefsDevice(store: any = prefs, names: Names, hand4 = false) {
  return {
    names,
    name: loadName(store, names),
    setName(t: string) {
      this.name = saveName(store, names, t);
    },
    // the signed-in player's profile name, or null (src/game/profile.ts)
    get profile() {
      return profileName();
    },
    meterSide: store.get("meterSide", "right") === "left" ? "left" : "right",
    setMeterSide(v: string) {
      this.meterSide = v === "left" ? "left" : "right";
      store.set("meterSide", this.meterSide);
    },
    throwLevel: hand4 ? loadHand(store) : loadThrow(store),
    setThrowLevel(v: string) {
      const previous = this.throwLevel;
      this.throwLevel = saveThrow(store, v, hand4);
      if (hand4 && this.throwLevel !== previous) learning.levelChanged();
    },
    muted: !!store.get("muted", false),
    setMuted(on: boolean) {
      this.muted = !!on;
      store.set("muted", this.muted);
    },
    // Haptics: the king's buzz, where the device can vibrate (src/game/king-moment.ts)
    haptics: hapticsOn(store),
    setHaptics: canVibrate()
      ? function (this: any, on: any) {
          this.haptics = !!on;
          store.set("haptics", on ? "on" : "off");
        }
      : null,
  };
}

// /settings/: the device's settings as a card of their own, reached from the gear on
// the web game's page, with DONE back to it. The engine is loaded for the names only.
export function openSettingsPage(
  root: any,
  {
    home,
    names,
    release = null,
    hand4 = false,
    onWrong = null,
    engine = null,
  }: {
    home?: any;
    names?: any;
    release?: any;
    hand4?: boolean;
    onWrong?: any;
    engine?: { row: () => any; pick: (mm: string) => void } | null;
  },
) {
  const dev = Object.assign(prefsDevice(prefs, names, hand4), { engine });
  // the card is the page: its title is the page's one h1
  const body = settingsCard(dev, {
    done: home,
    release,
    onWrong,
    heading: "h1",
  });
  root.append(h("div.scrim", body.el));
  const esc = (e: any) => {
    if (keyNamed("back", e)) home();
  };
  window.addEventListener("keydown", esc);
  return body.el;
}

// Settings as a page off Pick a pitch (its gear, for every player): pushed in from the
// right as the profile and a pitch's card are (src/ui/push.ts; Jamie, 2026-12-11),
// "Settings" and BACK in its head, its own history entry, the device's rows under it.
// The /settings/ page (openSettingsPage) stays for links from elsewhere.
export function openSettingsOver(
  root: any,
  {
    names,
    release = null,
    onClose = null,
    hand4 = false,
  }: { names?: any; release?: any; onClose?: any; hand4?: boolean },
) {
  const dev = prefsDevice(prefs, names, hand4);
  let sheet: any = null;
  const card = settingsCard(dev, {
    done: () => sheet?.close(),
    release,
    inPage: true,
  });
  card.el.removeAttribute("role");
  card.el.removeAttribute("aria-label");
  card.el.classList.add("settings-in-page");
  sheet = youSheet(root, {
    kicker: SETTINGS_TEXT.title,
    close: [SETTINGS_TEXT.back, "settings-back"],
    test: "settings-over",
    page: () => openSettingsOver(root, { names, release, onClose, hand4 }),
    body: [card.el],
    onClose: (why: any) => {
      card.destroy?.();
      onClose?.(why);
    },
  });
  return sheet;
}

// A guest's name on Settings (the Settings board, 3.0 polish): the grey guest face, the
// name and SHUFFLE, which spins a new one from the engine's words
// (names.roll("player")).
export function guestNameRow(
  dev: Record<string, any>,
  render: (...args: any[]) => any,
) {
  const face = faceImg({}, 40);
  face.classList.add("you-face");
  return h(
    "section.you-section",
    { "data-test": "settings-name-row" },
    h("p.you-label", SETTINGS_TEXT.nameForNow),
    h(
      "div.you-guest-name",
      face,
      h(
        "span.display.you-guest-text",
        { "data-test": "settings-name-text" },
        dev.name,
      ),
      button(
        SETTINGS_TEXT.shuffle,
        () => {
          let next: any = null;
          try {
            next = dev.names?.roll("player")?.text ?? null;
          } catch {
            next = null;
          }
          if (typeof next === "string" && next) {
            dev.setName(next);
            render();
            // the row is drawn again: the keyboard stays on the new SHUFFLE
            globalThis.document
              ?.querySelector?.<HTMLElement>(
                "[data-test=settings-name-shuffle]",
              )
              ?.focus({ preventScroll: true });
          }
        },
        "small",
        { "data-test": "settings-name-shuffle" },
      ),
    ),
  );
}

// Capture the session when the picker opens. An old card must not write
// the newly signed-in player's choice or overwrite the guest preference.
export function languageRow() {
  const openedFor = language.owner;
  return {
    owner: openedFor,
    label: localize("language.title"),
    test: "settings-language",
    value: language.choice ?? "auto",
    choices: [
      ["auto", localize("language.automatic")],
      ...LANGUAGES.map((code) => [code, localize("language." + code)]),
    ],
    note: language.signedIn ? localize("language.account") : null,
    locked: language.busy ? localize("language.saving") : null,
    error: language.failed
      ? localize("language.failed")
      : language.missing
        ? localize("language.missing")
        : null,
    onPick: (value: string) =>
      language.select(value === "auto" ? null : value, openedFor),
    // under the language, while the game speaks another than its own
    wrong:
      language.code === "en"
        ? null
        : phrase("Does a translation sound wrong? Tell us."),
  };
}

// Settings and Your profile are separate (Jamie, 2026-12-11). A guest can
// shuffle a name here. Signed in, the profile supplies the name. Keep the
// device caption inside its section since Language can follow the account.
//
// The foot holds the version line at the left and DONE, a quiet word, at the right.
// MENU opens it over the match (src/ui/menu.ts) and /settings/ shows it alone, from the
// gear on Pick a pitch that every player sees. done: DONE (and Escape, which the opener
// listens for). release: { text } or null. heading: the title's element, "h2" over a
// match, "h1" where the card is the page. It is drawn again when signing in or out
// turns the name row on or off.
// onWrong: opens the feedback card about a translation (src/ui/report.ts), or null.
// inPage: inside a page that has its own head (openSettingsOver): no title and no DONE
export function settingsCard(
  dev: Record<string, any>,
  {
    done,
    release = null,
    heading = "h2",
    inPage = false,
    onWrong = null,
  }: {
    done?: any;
    release?: any;
    heading?: string;
    inPage?: boolean;
    onWrong?: any;
  },
) {
  const picker = h("section.you-section.settings-language", {
    "data-test": "settings-language",
  });
  function drawLanguage(held = false) {
    const row = languageRow();
    picker.setAttribute("lang", language.code);
    const bar = seg(
      row.choices,
      row.value,
      row.onPick,
      "language",
      row.label,
      !!row.locked,
    );
    picker.replaceChildren(
      h("span.you-label", row.label),
      bar,
      h("p.you-muted", { role: "status" }, row.error ?? row.locked ?? row.note),
      row.wrong && onWrong
        ? button(row.wrong, onWrong, "quiet settings-wrong", {
            "data-test": "translation-wrong",
          })
        : "",
    );
    if (held && !row.locked)
      bar
        .querySelector('[aria-checked="true"]')
        ?.focus({ preventScroll: true });
  }
  drawLanguage();

  const page = heading === "h1";
  const sub = heading === "h1" ? "h2" : "h3";
  const el = h(`div.card.menu.settings${page ? ".settings-page" : ""}`, {
    "data-test": "settings",
    role: "dialog",
    "aria-label": SETTINGS_TEXT.title,
  });
  // signed in with a profile: the guest's name row goes (the name is the profile's,
  // changed on Your profile)
  const signedIn = () => !!dev.profile;
  const shapeNow = () => `${signedIn()} ${!!dev.engine?.row()}`;
  let shape: any = null;
  const render = () => {
    const profiled = signedIn();
    shape = shapeNow();
    const title = SETTINGS_TEXT.title;
    el.setAttribute("aria-label", title);
    el.dataset.profile = profiled ? "1" : "0";
    const rows = deviceRows(dev, render, {
      profile: profiled ? (dev.profile ?? "") : null,
      nameRow: false,
    });
    const device = h(
      "section.you-section.settings-device",
      h(
        `${sub}.you-label.you-ink.settings-heading`,
        { "data-test": "settings-heading" },
        SETTINGS_TEXT.device,
      ),
      ...rows,
      button(phrase(CHECK_LABEL), () => showCheck(), "wide", {
        "data-test": "controller-check",
      }),
    );
    const body = [profiled ? null : guestNameRow(dev, render), device, picker];
    el.replaceChildren(
      inPage
        ? ""
        : h(`${heading}.display`, { "data-test": "settings-title" }, title),
      ...body.filter(Boolean),
      h(
        "div.card-foot.settings-foot",
        release?.text
          ? h(
              "span.menu-version",
              { "data-test": "settings-version" },
              release.text,
            )
          : h("span"),
        inPage
          ? null
          : button(SETTINGS_TEXT.done, done, "quiet", {
              "data-default": true,
              "data-test": "settings-done",
            }),
      ),
    );
  };
  let drawnLanguage = language.code;
  const stopLanguage = language.subscribe(() => {
    // Only the picker needs to change during a save. Once the locale
    // changes, rebuild the whole card, including its title and controls.
    const held = picker.contains?.(globalThis.document?.activeElement);
    if (language.code !== drawnLanguage) {
      drawnLanguage = language.code;
      render();
    }
    drawLanguage(held);
  });
  render();
  // the profile came or went (src/game/profile.ts): drawn again while the card is up;
  // a card taken away stops listening at the next change
  let shown = true;
  const stop = onProfile(() => {
    if (!shown || (el.isConnected === false && el.dataset.drawn === "1")) {
      stop();
      return;
    }
    // the same shape draws nothing new: a redraw would take the keyboard off its row
    if (shapeNow() === shape) return;
    const focused = !!el.contains?.(globalThis.document?.activeElement);
    render();
    if (focused)
      el.querySelector("[data-default]")?.focus({ preventScroll: true });
  });
  el.dataset.drawn = "1";
  // DONE takes the focus on the first frame, unless the keyboard is already on a row
  requestAnimationFrame(() => {
    if (el.contains(globalThis.document?.activeElement)) return;
    el.querySelector("[data-default]")?.focus({ preventScroll: true });
  });
  return {
    el,
    render,
    destroy() {
      shown = false;
      stopLanguage();
      stop();
    },
  };
}

// A row's segmented bar (src/ui/seg.ts). key: the row's data-key (the Scene row's
// swatches; the keyboard's focus kept across a redraw).
export function seg(
  choices: string[][],
  value: string,
  onPick: (...args: any[]) => any,
  key: any = null,
  label: any = null,
  disabled = false,
) {
  return segBar({ choices, value, onPick, key, label, disabled }).el;
}
