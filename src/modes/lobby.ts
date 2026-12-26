import { phrase, sentence, wordTable } from "../game/translate.ts";
import { localize } from "../game/messages.ts";
// A mode's pitch between games (docs/MODES.md "With a friend"): one card with who is on it
// and the link to send. One a side, so there is no team to pick and no START: the first two
// to come play each other, and the game begins when both are here. A mode's options
// (options.ts) are the host's to pick while they wait, and said to everybody else. It
// answers the calls the pitch makes on its lobby (src/ui/lobby.ts), as an observer's card
// does (src/ui/watching.ts).
import { faceImg } from "../ui/art.ts";
import { h, button, clear } from "../ui/dom.ts";
import { lobbyOf } from "../net/lobby.ts";
import { optionRows, optionWords } from "./options.ts";

export const LOBBY_WORDS = wordTable({
  waiting: "Send the link to a friend",
  waitingLine:
    "The game starts when they open it. Leave any time: it waits in Games.",
  // a guest's, and a Quick Pitch's: no list has it
  waitingQuick:
    "The game starts when they open it. The link ends a day after everyone leaves.",
  ready: "Here we go",
  readyLine: "The game is about to start.",
  watching: "You are watching",
  opening: "Opening pitch…",
  watchingLine: "The game shows here when it starts.",
  open: "An open place",
  you: (name: string) => sentence`${name} (you)`,
  get share() {
    return localize("sharePitch.modeShare");
  },
  start: "START THE GAME",
  other: "PLAY SOMETHING ELSE",
  games: "GAMES",
  home: "HOME",
  reconnecting: "Connecting again…",
});
const T = LOBBY_WORDS;

export class ModeLobby {
  declare cards: any;
  declare hooks: any;
  declare closeFn: any;
  declare joining: boolean;
  declare noteText: any;
  declare title: any;
  declare line: any;
  declare places: any;
  declare options: any;
  declare note: any;
  declare shareBtn: any;
  declare startBtn: any;
  declare otherBtn: any;
  declare el: any;
  declare engineText: any;
  declare shutText: any;
  declare optionsKey: string;

  // hooks: { share(), start(), other() -> function or null, games(), home(),
  //   options() -> the mode's (options.ts), pick(option, value),
  //   listed() -> whether this pitch is in this player's Games }
  constructor(
    cards: Record<string, any>,
    mod: Record<string, any>,
    hooks: Record<string, any>,
  ) {
    this.cards = cards;
    this.hooks = hooks;
    this.closeFn = null;
    this.joining = false; // this page is taking the free side (pitch.ts fill)
    this.noteText = "";
    this.title = h("h2.display");
    this.line = h("p", { "data-test": "mode-lobby-line" });
    this.places = h("ul.mode-places", { "data-test": "mode-places" });
    this.options = h("div.mode-options", {
      hidden: true,
      "data-test": "mode-options",
    });
    this.note = h("p.lobby-note", {
      role: "status",
      hidden: true,
      "data-test": "lobby-note",
    });
    this.shareBtn = button(T.share, hooks.share, "go", {
      "data-test": "mode-share",
    });
    // only once a game could not begin by itself
    this.startBtn = button(T.start, hooks.start, "go", {
      "data-test": "mode-start",
      hidden: true,
    });
    this.otherBtn = button(T.other, () => hooks.other?.()?.(), "quiet", {
      "data-test": "mode-other-open",
      hidden: true,
    });
    this.el = h(
      "div.card.notice-card.mode-lobby",
      { "data-test": "mode-lobby" },
      h("p.kicker", mod.name, mod.beta ? " · " + phrase("Preview") : ""),
      mod.beta ? h("p", phrase("Moves and balance may change.")) : null,
      this.title,
      this.line,
      this.places,
      this.options,
      this.note,
      h(
        "div.row",
        this.shareBtn,
        this.startBtn,
        button(T.games, hooks.games),
        this.otherBtn,
        button(T.home, hooks.home, "quiet"),
      ),
    );
  }

  get shown() {
    return !!this.closeFn;
  }
  show() {
    if (!this.closeFn) this.closeFn = this.cards.show(this.el);
  }
  hide() {
    this.closeFn?.();
    this.closeFn = null;
  }

  say(text: string) {
    this.noteText = text ?? "";
    this.note.textContent = this.noteText;
    this.note.hidden = !this.noteText;
  }
  announce(text: string) {
    this.say(text);
  }
  // what keeps the game from starting (a player on another version), or null
  setEngine(text: string) {
    if (text || this.engineText) this.say(text);
    this.engineText = text;
  }
  setReplay() {}
  // No game starts here (its mode is paused): `text` stands for all the lobby says, and
  // GAMES and HOME are the ways on.
  shut(text: string) {
    this.shutText = text;
    this.say("");
    this.showShut();
  }
  showShut() {
    if (!this.shutText) return;
    this.title.textContent = this.shutText;
    this.line.textContent = "";
    this.startBtn.hidden = true;
  }

  // Drawn again only when they change, so a button keeps its focus.
  showOptions(picked: { innings: number } | undefined, mine: boolean) {
    const options = this.hooks.options?.() ?? [];
    const key = JSON.stringify([options, picked ?? null, mine]);
    if (key === this.optionsKey) return;
    this.optionsKey = key;
    const at = this.options.contains?.(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.value
      : null;
    clear(this.options);
    this.options.hidden = !options.length;
    if (mine) {
      this.options.append(...optionRows(options, picked, this.hooks.pick));
      if (at != null)
        this.options.querySelector(`[data-value="${at}"]`)?.focus();
    } else
      this.options.append(
        h(
          "p",
          { "data-test": "mode-options-said" },
          optionWords(options, picked, { all: true }).join(" · "),
        ),
      );
  }

  update({
    you,
    doc,
    status,
    nameOf,
    faceOf,
    host,
    stuck = false,
  }: {
    you?: any;
    doc?: any;
    status?: any;
    nameOf?: any;
    faceOf?: any;
    host?: any;
    stuck?: boolean;
  }) {
    const teams = lobbyOf(doc).teams;
    const ids = [teams.A[0] ?? null, teams.B[0] ?? null];
    const full = ids.every(Boolean);
    const mine = ids.includes(you);
    const say = full
      ? [T.ready, T.readyLine]
      : mine
        ? [T.waiting, this.hooks.listed?.() ? T.waitingLine : T.waitingQuick]
        : this.joining
          ? [T.opening, ""]
          : [T.watching, T.watchingLine];
    // come to play, and the place is on its way: nobody is told they watch meanwhile
    this.places.hidden = !full && !mine && this.joining;
    this.title.textContent = say[0];
    this.line.textContent = status === "reconnecting" ? T.reconnecting : say[1];
    this.shareBtn.hidden = full || !mine;
    this.startBtn.hidden = !(full && stuck && host === you);
    this.otherBtn.hidden = full || !this.hooks.other?.();
    this.showOptions(doc?.variantOptions, host === you && !full);
    clear(this.places);
    for (const id of ids)
      this.places.append(
        h(
          "li",
          { class: id ? null : "open" },
          !id
            ? h("i.mode-place-open", { "aria-hidden": "true" })
            : faceOf
              ? faceImg(faceOf(id) ?? {}, 36)
              : null,
          h("span", !id ? T.open : id === you ? T.you(nameOf(id)) : nameOf(id)),
        ),
      );
    this.showShut();
  }
}
