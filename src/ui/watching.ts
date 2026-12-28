// The card an observer sees between matches (/p/<code>?observe=1, docs/OBSERVER.md),
// in place of the lobby: who is on each team, who is watching, and the ways on. An
// observer has no name box, no team buttons, no options and no START: it watches. It
// answers the calls the pitch makes on its lobby (src/ui/lobby.ts), so Pitch drives
// either the same way.
import { phrase, sentence } from "../game/translate.ts";
import { faceImg } from "./art.ts";
import { h, button, clear } from "./dom.ts";
import { GamesList } from "./games-list.ts";
import { tonight, tonightWords } from "../replay/games.ts";
import { linkOrigin } from "../site/config.ts";
import { lobbyOf, isSeat, optionsOf } from "../net/lobby.ts";
import { sceneId, sceneName } from "../render/scenes.ts";
import { watchersOf } from "./lobby-words.ts";

export class WatchCard {
  declare cards: any;
  declare game: any;
  declare hooks: any;
  declare closeFn: any;
  declare status: any;
  declare state: any;
  declare tonightEl: any;
  declare teamsBox: any;
  declare watchList: any;
  declare note: any;
  declare lastLine: any;
  declare replayBtn: any;
  declare games: GamesList;
  declare el: any;
  declare scene: string;
  declare replayOn: any;
  declare gamesOn: boolean;

  // hooks: { replay(), join(), home() }
  constructor(
    cards: Record<string, any>,
    game: Record<string, any>,
    hooks: Record<string, any>,
    { code }: { code?: any },
  ) {
    this.cards = cards;
    this.game = game;
    this.hooks = hooks;
    this.closeFn = null;
    this.status = h("span.lobby-status");
    this.state = h("p.watch-state", { "data-test": "watch-state" });
    // tonight's running score (2.1.2, src/replay/games.ts tonight)
    this.tonightEl = h("p.lobby-tonight", {
      hidden: true,
      "data-test": "watch-tonight",
    });
    this.teamsBox = h("div.watch-teams", { "data-test": "watch-teams" });
    this.watchList = h("p.watchers", { "data-test": "watchers" });
    this.note = h("p.lobby-note", {
      role: "status",
      hidden: true,
      "data-test": "lobby-note",
    });
    // the last match's result once its replay has expired (Lobby.setLast)
    this.lastLine = h("p.lobby-last", {
      "data-test": "lobby-last",
      hidden: true,
    });
    this.replayBtn = button(phrase("REPLAY"), () => hooks.replay?.(), "small", {
      "data-test": "lobby-replay",
      hidden: true,
    });
    // the pitch's games, from two (src/ui/games-list.ts)
    this.games = new GamesList({
      link: (n: any) => `${linkOrigin()}/p/${code}#${n}`,
    });
    this.el = h(
      "div.card.options.lobby.watch-card",
      { "data-test": "watch-card" },
      h("p.kicker", sentence`PITCH ${code}  `, this.status),
      h("h2.display", phrase("Watching")),
      this.tonightEl,
      this.state,
      this.teamsBox,
      h("div.watch-row", this.watchList),
      this.lastLine,
      this.note,
      this.games.el,
      h(
        "div.row",
        this.replayBtn,
        button(phrase("JOIN THIS PITCH"), () => hooks.join?.(), "", {
          "data-test": "watch-join",
        }),
        button(phrase("HOME"), () => hooks.home()),
      ),
    );
  }

  get shown() {
    return !!this.closeFn;
  }

  show() {
    if (this.closeFn) return;
    this.closeFn = this.cards.show(this.el, this.game, {
      onClose: () => {
        this.closeFn = null;
        this.game?.showScene?.(null);
        // THIS PITCH'S GAMES goes with the watch card
        this.games.close();
      },
    });
    this.showScene();
  }

  // The pitch behind the card shows the pitch's Scene while the card is up, as the
  // lobby's does (QA 2026-12-10: it was Park, whatever the pitch's); a match then
  // draws its own view's.
  showScene() {
    if (this.closeFn && this.scene) this.game?.showScene?.(this.scene);
  }

  hide() {
    this.games.close();
    if (this.closeFn) this.closeFn();
  }

  setReplay(on: any) {
    this.replayOn = on;
    this.replayBtn.hidden = !on || this.gamesOn;
  }

  // the pitch's games (src/replay/games.ts): listed from two, in place of WATCH THE
  // LAST MATCH
  setGames(lines: any, watch: any, now = Date.now()) {
    this.gamesOn = this.games.set(lines, watch);
    this.replayBtn.hidden = !this.replayOn || this.gamesOn;
    const t = tonight(lines, now);
    this.tonightEl.textContent = t ? tonightWords(t) : "";
    this.tonightEl.hidden = !t;
  }

  setLast(text: string) {
    this.lastLine.textContent = text || "";
    this.lastLine.hidden = !text;
  }

  say(text: string) {
    this.note.textContent = text || "";
    this.note.hidden = !text;
  }

  // the lobby's: an observer starts nothing and throws nothing
  setEngine() {}
  // a name changed in MENU: the Watching line shows it when the room says so
  setName() {}

  // st: as Lobby.update's
  update(st: Record<string, any>) {
    const l = lobbyOf(st.doc);
    let scene: any = "day";
    try {
      scene = sceneId(optionsOf(st.doc).scene);
    } catch {
      scene = "day";
    }
    this.games.setPitch({
      record: st.pitchRecord,
      name: st.pitchName ?? st.pitchTag ?? null,
      scene: st.play?.place ?? sceneName(scene),
    });
    // (a mode's place is its own, and is there already)
    this.scene = st.play ? null : scene;
    this.showScene();
    const byId = new Map(st.members.map((m: Record<string, any>) => [m.id, m]));
    clear(this.teamsBox);
    let players = 0;
    // a game with a lane for each player has no sides: everyone in it, in one line
    const race: string[] | null = st.play?.hall ? st.play.people : null;
    if (race) {
      players = race.length;
      this.teamsBox.append(
        h(
          "p.watch-team",
          { "data-test": "watch-racers" },
          race.length
            ? race.map((id) => st.nameOf(id)).join(", ")
            : phrase("nobody yet"),
        ),
      );
    }
    for (const side of race ? [] : ["A", "B"]) {
      // members by their names, and a computer seat by its own (a seat is no member)
      const names = l.teams[side]
        .map((id: string) =>
          byId.has(id) ? st.nameOf(id) : isSeat(id) ? st.seatName?.(id) : null,
        )
        .filter(Boolean);
      players += l.teams[side].filter((id: string) => byId.has(id)).length;
      this.teamsBox.append(
        h(
          "p.watch-team",
          { "data-test": `watch-team-${side}` },
          h("span.opt-label", sentence`Team ${side} `),
          names.length ? names.join(", ") : phrase("nobody yet"),
        ),
      );
    }
    this.state.textContent = players
      ? st.host
        ? sentence`Waiting for ${st.nameOf(st.host)} to start the match.`
        : phrase("Waiting for the host to start the match.")
      : phrase("Nobody has picked a side yet.");
    const watching = watchersOf(st.members, l.teams);
    clear(this.watchList);
    this.watchList.append(h("span.opt-label", phrase("Watching ")));
    watching.forEach((m: Record<string, any>, i: number) => {
      if (i) this.watchList.append(", ");
      this.watchList.append(
        h(
          `span.who${m.connected ? "" : ".away"}`,
          // their avatar (3.0): a signed-in watcher's card, a guest's grey mark
          st.faceOf ? faceImg(st.faceOf(m.id), 18) : null,
          st.nameOf(m.id) + (m.id === st.you ? " (you)" : ""),
        ),
      );
    });
    this.status.textContent =
      st.status === "connecting"
        ? phrase("· CONNECTING")
        : st.status === "reconnecting"
          ? phrase("· RECONNECTING")
          : "";
  }
}
