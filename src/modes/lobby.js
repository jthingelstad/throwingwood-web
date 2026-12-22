// A mode's pitch between games (docs/MODES.md "With a friend"): one card with who is on it
// and the link to send. One a side, so there is no team to pick, no option and no START:
// the first two to come play each other, and the game begins when both are here. It
// answers the calls the pitch makes on its lobby (src/ui/lobby.js), as an observer's card
// does (src/ui/watching.js).
import { faceImg } from "../ui/art.js";
import { h, button, clear } from "../ui/dom.js";
import { lobbyOf } from "../net/lobby.js";

export const LOBBY_WORDS = {
  waiting: "Send the link to a friend",
  waitingLine:
    "The game starts when they open it. Leave any time: it waits in Games.",
  ready: "Here we go",
  readyLine: "The game is about to start.",
  watching: "You are watching",
  watchingLine: "The game shows here when it starts.",
  open: "An open place",
  you: (name) => `${name} (you)`,
  share: "SHARE THE LINK",
  start: "START THE GAME",
  other: "PLAY SOMETHING ELSE",
  games: "GAMES",
  home: "HOME",
  reconnecting: "Connecting again…",
};
const T = LOBBY_WORDS;

export class ModeLobby {
  // hooks: { share(), start(), other() -> function or null, games(), home() }
  constructor(cards, mod, hooks) {
    this.cards = cards;
    this.hooks = hooks;
    this.closeFn = null;
    this.noteText = "";
    this.title = h("h2.display");
    this.line = h("p", { "data-test": "mode-lobby-line" });
    this.places = h("ul.mode-places", { "data-test": "mode-places" });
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
      h("p.kicker", mod.name),
      this.title,
      this.line,
      this.places,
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

  say(text) {
    this.noteText = text ?? "";
    this.note.textContent = this.noteText;
    this.note.hidden = !this.noteText;
  }
  announce(text) {
    this.say(text);
  }
  // what keeps the game from starting (a player on another version), or null
  setEngine(text) {
    if (text || this.engineText) this.say(text);
    this.engineText = text;
  }
  setReplay() {}

  update({ you, doc, status, nameOf, faceOf, host, stuck = false }) {
    const teams = lobbyOf(doc).teams;
    const ids = [teams.A[0] ?? null, teams.B[0] ?? null];
    const full = ids.every(Boolean);
    const mine = ids.includes(you);
    const say = full
      ? [T.ready, T.readyLine]
      : mine
        ? [T.waiting, T.waitingLine]
        : [T.watching, T.watchingLine];
    this.title.textContent = say[0];
    this.line.textContent = status === "reconnecting" ? T.reconnecting : say[1];
    this.shareBtn.hidden = full || !mine;
    this.startBtn.hidden = !(full && stuck && host === you);
    this.otherBtn.hidden = full || !this.hooks.other?.();
    clear(this.places);
    for (const id of ids)
      this.places.append(
        h(
          "li",
          { class: id ? null : "open" },
          id && faceOf ? faceImg(faceOf(id) ?? {}, 36) : null,
          h("span", !id ? T.open : id === you ? T.you(nameOf(id)) : nameOf(id)),
        ),
      );
  }
}
