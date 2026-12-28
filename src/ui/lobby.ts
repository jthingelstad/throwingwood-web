// The lobby on a pitch link (docs/MULTIPLAYER.md "The lobby"), as the redesign's "A pitch
// with friends" boards draw it (LWait, LSeatOpen, LSeatPerson, LSeatBot, LMenu, LOptions,
// LGuest, LTablet; web 3.1.4). One thing to do, PLAY (READY for everyone but the host),
// and the seats, Us and Them, that a tap fills. Everything else is in a card: a seat's
// (invite, sit, add a bot; a player's profile, MOVE, REMOVE; a bot's level), the pitch
// menu (Share, Options, Change scene, PIN, Shuffle teams, the last game) and the game's
// options. Cards, never sheets, centered, at most 420 px.
//
// This class is what Pitch drives (src/net/pitch.ts): it keeps the same calls the lobby
// always had (show, hide, update, say, setHead, setReplay, ...) and turns them into one
// view (a signal) that the screen, src/ui/lobby.tsx, draws with Preact. The words and
// the seats' plain rules are src/ui/lobby-words.ts.
import type { Doc } from "../net/types.ts";
import { phrase, sentence } from "../game/translate.ts";
import { signal } from "@preact/signals";
import { bot, botName, seatLabel } from "./bot-words.ts";
import { linkOrigin } from "../site/config.ts";
import { h } from "./dom.ts";
import { mount } from "./preact/bridge.ts";
import { GamesList } from "./games-list.ts";
import { tonight, tonightWords } from "../replay/games.ts";
import {
  MATCH_OPTIONS,
  engineConstants,
  isSeat,
  lobbyOf,
  optionRows,
  optionsOf,
} from "../net/lobby.ts";
import { roomEngine, roomEngineMinor } from "../net/room-engine.ts";
import { sceneId, sceneName, takesScene } from "../render/scenes.ts";
import { togoUsed } from "./cards.ts";
import { withoutKid } from "../game/kid-mode.ts";
import { teamDefault } from "../game/names.ts";
import { THROW_DEFAULT } from "../game/throw-level.ts";
import { LobbyScreen } from "./lobby.tsx";
import {
  LOBBY_TEXT,
  LEVEL_WORD,
  SEAT_SAYS,
  BOT_LEVELS,
  botLevelName,
  headFacts,
  gameLine,
  watchingLine,
  watchersOf,
  seatPlan,
  sidesOf,
  sideWords,
  sidesChoices,
  seatSpoken,
  TEAM_MAX,
} from "./lobby-words.ts";

export {
  LOBBY_TEXT,
  LEVEL_WORD,
  SEAT_SAYS,
  BOT_LEVELS,
  botLevelName,
  headFacts,
  gameLine,
  watchingLine,
  seatSpoken,
};
export {
  seatLine,
  COMPUTER_ROW,
  KID_SWITCH,
  BOT_PLAYS,
} from "./lobby-words.ts";

const L = LOBBY_TEXT;

// the engine's rows the lobby leaves out: the set, which the scene decides, and Games
// (every PLAY is one game); the scene is the owner's (Change scene in the menu)
export const HIDDEN_ROWS = new Set(["set", "games"]);
// the options' order (the LOptions board), the empty side's last
const LOBBY_ORDER = [
  "opening",
  "raising",
  "wind",
  "togo",
  "stacking",
  "computer",
];

export class Lobby {
  declare cards: any;
  declare game: any;
  declare hooks: any;
  declare code: any;
  declare closeFn: any;
  declare names: any;
  declare youName: any;
  declare profile: string | null;
  declare throwV: any;
  declare head: any;
  declare noteText: any;
  declare engineText: any;
  declare saidText: any;
  declare replayOn: boolean;
  declare gamesOn: boolean;
  declare lastText: any;
  declare tonightText: any;
  declare finding: any;
  declare base: any;
  declare view: any;
  declare card: any;
  declare games: GamesList;
  declare act: any;
  declare el: any;
  declare botPick: any;
  declare ownScene: boolean;
  declare sceneChoices: any;
  declare scene: any;
  declare held: any;
  declare openSheet: any;
  declare st: any;
  declare mySide: string | null;
  declare isHost: boolean;
  declare open: boolean;
  declare play: any;
  declare shutText: string;

  // hooks: { name(text), team(side|null), option(key, v), start(), share(), home(),
  //   teamName(side, t), addComputer(side, level), seatLevel(id, level),
  //   removeSeat(id), moveMember(id, side), kick(id), scene(choices, value),
  //   pitchCard(), replay(), view(id), ready(on), shuffle(), sides(n), root() }
  constructor(
    cards: any,
    game: Record<string, any>,
    hooks: Record<string, any>,
    { code, name, profile = null }: { code?: any; name?: any; profile?: any },
  ) {
    this.cards = cards;
    this.game = game;
    this.hooks = hooks;
    this.code = code;
    this.closeFn = null;
    this.names = game.names;
    this.youName = name;
    this.profile = typeof profile === "string" && profile ? profile : null;
    this.throwV = game.throwLevel ?? THROW_DEFAULT;
    this.head = {};
    this.noteText = "";
    this.engineText = "";
    this.saidText = "";
    this.shutText = "";
    this.play = null;
    this.replayOn = false;
    this.gamesOn = false;
    this.lastText = "";
    this.tonightText = "";
    this.finding = null;
    this.base = null;
    // what the screen draws, and the one card open over it (null: none)
    this.view = signal(null);
    this.card = signal(null);
    // the pitch's games, from two (src/ui/games-list.ts)
    this.games = new GamesList({
      link: (n: any) => `${linkOrigin()}/p/${code}#${n}`,
    });
    this.act = this.actions();
    this.el = h("div.lb-host", { "data-test": "lobby-host" });
    mount(
      LobbyScreen,
      { view: this.view, card: this.card, act: this.act },
      this.el,
    );
    this.draw();
  }

  // What the screen's buttons do.
  actions() {
    const hk = this.hooks;
    const close = () => (this.card.value = null);
    return {
      back: () => hk.home?.(),
      open: (c: any) => (this.card.value = c),
      close,
      sit: (side: any) => {
        close();
        hk.team?.(side);
      },
      sitOut: () => {
        close();
        hk.team?.(null);
      },
      // the share card takes this card's place, or the card's Escape would close it
      // first (Codex on #474)
      share: () => {
        close();
        hk.share?.();
      },
      addBot: (side: any, level: any) => {
        this.botPick = level;
        close();
        hk.addComputer?.(side, level);
      },
      setLevel: (id: any, level: any) => hk.seatLevel?.(id, level),
      removeBot: (id: any) => {
        close();
        hk.removeSeat?.(id);
      },
      move: (id: any, side: any) => {
        close();
        hk.moveMember?.(id, side);
      },
      kick: (id: any) => {
        close();
        hk.kick?.(id);
      },
      // VIEW PROFILE: the profile takes the card's place, as the old sheet did
      view: (id: any) => {
        close();
        hk.view?.(id);
      },
      option: (k: any, v: any) => hk.option?.(k, v),
      sides: (n: any) => hk.sides?.(n),
      teamName: (side: any, t: any) => hk.teamName?.(side, t),
      scene: () => {
        if (!this.ownScene || !this.sceneChoices) return;
        close();
        hk.scene?.(this.sceneChoices, this.scene);
      },
      shuffleTeams: () => {
        close();
        hk.shuffle?.();
      },
      replay: () => {
        close();
        hk.replay?.();
      },
      games: () => {
        close();
        this.games.open();
      },
      follow: () => hk.follow?.(),
      pitchCard: () => {
        const s = hk.pitchCard?.();
        if (s) {
          close();
          this.sheet(s);
        }
      },
      other: () => {
        close();
        hk.other?.()?.();
      },
      start: () => hk.start?.(),
      ready: (on: any) => hk.ready?.(on),
      newName: () => this.shuffle(),
      setThrow: (v: any) => this.game.setThrowLevel?.(v),
      names: this.names,
    };
  }

  // ---------- showing ----------

  get shown() {
    return !!this.closeFn;
  }

  show() {
    // held while the pitch's maker is making it (src/ui/make-pitch.ts)
    if (this.closeFn || this.held) return;
    // (Cards.show closes us when another card takes the screen)
    this.closeFn = this.cards.show(this.el, this.game, {
      scrim: "lobby-scrim",
      onClose: () => {
        this.closeFn = null;
        this.card.value = null;
        this.closeSheets();
        this.game?.showScene?.(null);
        // the pitch's games go with the lobby (a match the host starts)
        this.games.close();
      },
    });
    this.showScene();
  }

  // The pitch behind the lobby shows the room's scene while the lobby is up (a pitch
  // whose next match cannot take one: the day); a match then draws its own view's.
  showScene() {
    // (a mode's place is its own, and is there already)
    if (this.closeFn && !this.play) this.game?.showScene?.(this.scene ?? "day");
  }

  hide() {
    this.games.close();
    this.card.value = null;
    this.closeSheets();
    if (this.closeFn) this.closeFn();
  }

  // Where another screen's sheets go: the game's layer over everything.
  get root() {
    return this.hooks.root?.() ?? this.el.closest?.("#ui") ?? document.body;
  }

  // One sheet of another screen's (the pitch's card, the scene picker, a profile) at a
  // time over the lobby; it closes with the lobby.
  sheet(s: any) {
    this.openSheet?.close?.("replaced");
    this.openSheet = s;
    return s;
  }

  closeSheets() {
    this.openSheet?.close?.("lobby");
    this.openSheet = null;
  }

  // ---------- what Pitch tells it ----------

  // head: { mode, pin, quick, house, card, signedIn, pinCode, maker, following,
  //   followBusy, followSaid }
  setHead(head: any) {
    this.head = head ?? {};
    this.draw();
  }

  // The pitch's place and FOLLOW (src/ui/pitch-place.ts), kept for a page that mounts
  // it; the pitch's card carries it.
  setFinding(el: any) {
    this.finding = el ?? null;
  }

  setReplay(on: any) {
    this.replayOn = !!on;
    this.draw();
  }

  // the pitch's games (src/replay/games.ts): listed from two, in place of REPLAY
  setGames(lines: any, watch: any, now = Date.now()) {
    this.gamesOn = this.games.set(lines, watch);
    const t = tonight(lines, now);
    this.tonightText = t ? tonightWords(t) : "";
    this.draw();
  }

  // The last match's result once its replay has expired, or null.
  setLast(text: string) {
    this.lastText = text || "";
    this.draw();
  }

  // A word over PLAY: a refusal, a change made, a pitch not reached yet.
  say(text: string) {
    this.noteText = text || "";
    this.draw();
  }

  // A seat change the host made, said once to a screen reader.
  announce(text: any) {
    this.saidText = "";
    this.draw();
    if (text)
      requestAnimationFrame(() => {
        this.saidText = text;
        this.draw();
      });
  }

  // Why the next match cannot start, or null when it can. While it cannot, PLAY is off.
  setEngine(text: string) {
    if ((text || "") === this.engineText) return;
    this.engineText = text || "";
    this.draw();
  }

  // No game starts here now (its mode is paused): `text` stands for all the lobby says
  // over PLAY, or null once one may again.
  shut(text: string | null) {
    this.shutText = text || "";
    this.draw();
  }

  // the signed-in player's card name (Pitch.setCardName), or null for a guest
  setProfile(p: string | null) {
    this.profile = typeof p === "string" && p !== "" ? p : null;
    this.draw();
  }

  // The device's name changed (Settings, or NEW NAME here)
  setName(v: any) {
    if (typeof v === "string") this.youName = v;
    this.draw();
  }

  shuffle() {
    let text: any = null;
    try {
      text = this.names.roll("player").text;
    } catch {
      text = null;
    }
    if (text) this.hooks.name?.(text);
  }

  // The device's throw changed (in Settings, or picked here).
  setThrow(v: string) {
    this.throwV = v ?? THROW_DEFAULT;
    this.draw();
  }

  // ---------- update ----------

  // st: { you, host, members, doc, status, nameOf(id), teamName(side), seatName(id),
  //   seatIsBot(id), bots, cardOf(id), cardLine(card), faceOf(id), engine, ownScene, pitchName,
  //   pitchTag, pitchRecord }, engine the major.minor the next match runs
  //   on (null when none is carried by all: then the newest's options are shown).
  //   play: a game mode's own (ModePitch.playFacts), null for Kubb: { name, place, seats,
  //   line, rows, values, beta, hall, people, fill }: `hall` a game with a lane for each player,
  //   one list and no sides, with `people` in the order they take their lanes and `fill`
  //   the computers in the rest
  update(st: Record<string, any>) {
    this.st = st;
    const play = (this.play = st.play ?? null);
    const most = play?.seats ?? TEAM_MAX;
    const l = lobbyOf(st.doc);
    const byId = new Map<any, any>(
      st.members.map((m: Record<string, any>) => [m.id, m]),
    );
    const isHost = st.host === st.you;
    const open = st.status === "open";
    const loaded = !st.engine || !!roomEngine(st.engine);
    const mm = st.engine && loaded ? st.engine : undefined;
    const options = optionsOf(st.doc, mm);
    const kid = options.computer === "kid";
    const comps = l.computers ?? {};
    const throws = takesThrows(st.engine);
    const cardsOn = !!st.cardOf;
    // a card's avatar and place, "Beach king · Göteborg, Sweden" (the old player sheet's)
    const aboutOf = (id: string | null) => {
      const card = st.cardOf?.(id);
      return card && st.cardLine ? st.cardLine(card) || null : null;
    };
    // who is on each side, in throwing order: the members on the pitch and the seats
    const shown: Record<string, any> = {};
    for (const side of ["A", "B"])
      shown[side] = l.teams[side].filter((id: string | null) =>
        isSeat(id) ? !!comps[id!] : byId.has(id),
      );
    const mySide = shown.A.includes(st.you)
      ? "A"
      : shown.B.includes(st.you)
        ? "B"
        : null;
    // a READY left on: off again once you leave your seat or the pitch plays
    if (this.mySide && !mySide && byId.get(st.you)?.me?.ready)
      this.hooks.ready?.(false);
    this.mySide = mySide;
    this.isHost = isHost;
    this.open = open;
    const anySeat = ["A", "B"].some((s) =>
      shown[s].some((id: string | null) => isSeat(id)),
    );
    const sides = sidesOf(st.doc);
    const plan = seatPlan(shown, sides, { unseated: !mySide, most });
    // (the engine's own "Team A", which a side with no name has, in the player's language)
    const teamName = (s: string) => {
      const name = st.teamName?.(s);
      return name && name !== teamDefault(s) ? name : sentence`Team ${s}`;
    };
    const word = sideWords(mySide, teamName);
    const seatOf = (id: string | null, side: string, i: number, of: number) => {
      if (isSeat(id)) {
        const level = comps[id!].level;
        const name = seatLabel(st.seatName?.(id)) ?? botName(level);
        const named = !!st.seatIsBot?.(id);
        return {
          kind: "bot",
          id,
          side,
          name,
          level,
          shownLevel: kid ? "kid" : level,
          face: st.faceOf ? { bot: kid ? "kid" : level } : null,
          line: kid
            ? LEVEL_WORD.kid
            : named
              ? L.bot
              : `${bot("computer")} · ${LEVEL_WORD[level] ?? level}`,
          // "Pro Bot, Pro, 1 of 2 in Team B" (a name that says Bot drops "computer")
          spoken: named
            ? seatSpoken(name, kid ? "kid" : level, i + 1, of, side).replace(
                `, ${bot("computer")},`,
                ",",
              )
            : seatSpoken(name, kid ? "kid" : level, i + 1, of, side),
        };
      }
      const m = byId.get(id);
      const you = id === st.you;
      const host = id === st.host;
      const ready = !host && m.me?.ready === true;
      const away = !m.connected;
      const guest = cardsOn && !st.cardOf?.(id);
      const thr = throws ? (m.me?.throw ?? THROW_DEFAULT) : null;
      const words = [
        you ? L.you : null,
        host ? L.host : null,
        ready ? L.isReady : null,
        away ? L.away : null,
      ].filter(Boolean);
      // the throw has a line of its own on every person's seat, yours too (Jamie,
      // 2026-12-19: "it should show what playing level each player is using"), so
      // the line keeps the guest word when there is room
      if (words.length <= (you ? 1 : 0)) words.push(guest ? L.guest : null);
      return {
        kind: you ? "you" : "person",
        id,
        side,
        // everyone's name as the pitch has it, yours too (a name the pitch server
        // refused reads as it does to the others)
        name: st.nameOf(id),
        face: st.faceOf ? st.faceOf(id) : null,
        host,
        ready,
        away,
        guest,
        throw: thr,
        throwLine: thr ? L.throwLine(thr) : null,
        tag: st.cardOf?.(id)?.tag ?? null,
        about: aboutOf(id),
        line: words.filter(Boolean).join(" · "),
      };
    };
    const seats: Record<string, any> = {};
    for (const side of ["A", "B"]) {
      const ids = shown[side];
      seats[side] = plan[side].map((s: Record<string, any>, i: any) =>
        s.open
          ? { kind: "open", side, key: `open-${side}-${i}` }
          : seatOf(s.id, side, i, ids.length),
      );
    }
    // a game with a lane each: one list, the people as they take their lanes, a place for
    // whoever has none yet, then the computers that race in the rest
    let list: any = null;
    if (play?.hall) {
      const seated = play.people.map((id: string, i: number) =>
        seatOf(id, shown.A.includes(id) ? "A" : "B", i, play.people.length),
      );
      const side = shown.B.length < shown.A.length ? "B" : "A";
      const room = shown[side].length < most;
      list = [
        ...seated,
        ...(room ? [{ kind: "open", side, key: "open-hall" }] : []),
        ...play.fill.map((p: Record<string, any>) => ({
          kind: "fill",
          key: p.id,
          name: seatLabel(p.name) ?? botName(p.level),
          face: st.faceOf ? { bot: p.level } : null,
          line: L.bot,
        })),
      ];
    }
    // Watching: everyone on the pitch with no seat (you first, when you have none)
    const watchers = watchersOf(st.members, shown)
      .sort((a, b) => (a.id === st.you ? -1 : b.id === st.you ? 1 : 0))
      .map((m) => ({
        id: m.id,
        you: m.id === st.you,
        name: st.nameOf(m.id),
        face: st.faceOf ? st.faceOf(m.id) : null,
        guest: cardsOn && !st.cardOf?.(m.id),
        tag: st.cardOf?.(m.id)?.tag ?? null,
        about: aboutOf(m.id),
      }));
    const emptySide = ["A", "B"].some((s) => !shown[s].length);
    // the options: the host's to set, everyone else's to read. The rows are the next
    // match's engine's, the values the room's. The Computer row's form: the empty
    // side's level, the Kid match switch (only to turn off one a document already
    // holds: docs/MULTIPLAYER.md "Kid matches"), or none.
    const computerRow = play
      ? null
      : emptySide
        ? "empty"
        : anySeat && options.computer === "kid"
          ? "kid"
          : null;
    const scened = !play && loaded && takesScene(engineConstants(mm));
    this.scene = scened ? sceneId(options.scene) : "day";
    let rows, unavailable;
    let newer: any[] = [];
    if (play) rows = [];
    else
      try {
        const card = optionRows(this.scene, mm);
        rows = card.rows;
        unavailable = card.unavailable;
        newer = newerRows(st.doc, this.scene, mm, rows);
      } catch {
        rows = mm
          ? engineConstants(mm).MATCH_OPTIONS
          : loaded
            ? MATCH_OPTIONS
            : MATCH_OPTIONS.filter(([k]) => k in l.options);
      }
    rows = withoutKid(rows.filter(([k]: any[]) => !HIDDEN_ROWS.has(k)));
    this.sceneChoices = rows!.find(([k]) => k === "scene")?.[2] ?? null;
    const optRows = play
      ? play.rows
      : rows!
          .filter(([k]) => k !== "scene")
          .filter(([k]) => k !== "computer" || computerRow)
          // no Throw for first row in a Kid match, where the engine skips it (togoUsed)
          .filter(
            ([k]) => k !== "togo" || togoUsed(options, computerRow != null),
          )
          .sort(
            (a, b) =>
              (LOBBY_ORDER.indexOf(a[0]) + 1 || 99) -
              (LOBBY_ORDER.indexOf(b[0]) + 1 || 99),
          )
          .map(([k, label, choices]) => ({ k, label, choices }));
    this.ownScene = !!st.ownScene && !l.started;
    // the pitch's name, else its tag; a Quick Pitch by its own words
    const pn = st.pitchName ?? null;
    // people seated (bots alone never play: PLAY waits for a person)
    const players = [...shown.A, ...shown.B].filter((id) => !isSeat(id)).length;
    // PLAY waits for nobody on an empty side (a bot plays it) but for each open seat on
    // a side someone sits on (LWait: "1 seat open: tap it to fill")
    this.base = {
      you: st.you,
      isHost,
      otherOn: open && !!this.hooks.other?.(),
      open,
      mySide,
      status: st.status,
      pitchName: pn,
      pitchTag: st.pitchTag ?? null,
      hostName: st.host ? st.nameOf(st.host) : null,
      word,
      teamNames: { A: teamName("A"), B: teamName("B") },
      seats,
      counts: { A: shown.A.length, B: shown.B.length },
      openSeats: list ? 0 : plan.open,
      emptySides: list ? [] : plan.empty,
      sides,
      sidesChoices: sidesChoices(shown, most),
      seatMax: most,
      list,
      play: play && { name: play.name, beta: !!play.beta },
      watchers,
      watchingLine:
        watchers.length && watchers.every((w) => w.you)
          ? L.watchYou
          : watchingLine(watchers.filter((w) => !w.you).map((w) => w.name)),
      players,
      options: play ? play.values : options,
      optRows,
      unavailable: unavailable ?? null,
      // the newest engine's settings the next game's engine lacks (newerRows)
      newerRows: newer.map(({ k, label }: { k?: any; label?: any }) => ({
        k,
        label: L.rows[k] ?? label,
      })),
      newerVersion: newer.length ? roomEngineMinor() : null,
      newerOff: (() => {
        const on = newer.filter((r) => r.on).map((r) => L.rows[r.k] ?? r.label);
        return on.length ? L.newerOff(on) : null;
      })(),
      computerRow,
      kid,
      throws,
      cardsOn,
      bots: !!st.bots,
      emptyBot: play ? bot("Computer") : botLevelName(options.computer),
      gameLine: [
        play?.name,
        list
          ? null
          : gameLine(play ? ({} as any) : options, {
              sides,
              seated: (mySide === "B" ? ["B", "A"] : ["A", "B"]).map(
                (s) => shown[s].length,
              ),
            }),
        play?.line,
      ]
        .filter(Boolean)
        .join(" · "),
      hasProfile: !!st.cardOf,
    };
    // the pitch's games: their head's name and scene
    this.games.setPitch({
      record: st.pitchRecord,
      name: pn ?? st.pitchTag ?? null,
      scene: play?.place ?? sceneName(this.scene ?? "day"),
    });
    this.draw();
    this.showScene();
  }

  // your name as you see it: the profile's when signed in, else the device's
  youShown() {
    return this.profile ?? this.youName ?? "";
  }

  // The view the screen draws: what update() worked out, with the words set since.
  draw() {
    const b = this.base;
    const hd = this.head ?? {};
    const quick = !!hd.quick;
    const title = quick ? L.quick : (b?.pitchName ?? b?.pitchTag ?? null);
    const scene = this.scene ?? "day";
    const place = this.play?.place ?? sceneName(scene);
    const facts = headFacts({
      scene: place,
      mode: hd.mode ?? null,
      pin: hd.pin,
      quick,
      house: hd.house ?? null,
      tag: !quick && b?.pitchName ? b.pitchTag : null,
    });
    const status =
      b?.status === "connecting"
        ? phrase("Connecting…")
        : b?.status === "reconnecting"
          ? phrase("Reconnecting…")
          : "";
    this.view.value = {
      ready: !!b,
      ...(b ?? {}),
      title,
      facts,
      scene,
      quick,
      quickNote: quick && !hd.signedIn,
      houseOn: !!hd.house,
      mode: hd.mode ?? null,
      pinOn: !!hd.pin,
      pinCode: hd.pinCode ?? null,
      maker: hd.maker ?? null,
      cardOn: !!hd.card,
      following: hd.following ?? null,
      followBusy: !!hd.followBusy,
      followSaid: hd.followSaid ?? "",
      ownScene: !!this.ownScene && !!this.sceneChoices,
      sceneName: place,
      statusText: status,
      note: this.shutText ? "" : this.noteText,
      engineNote: this.shutText || this.engineText,
      said: this.saidText,
      replayOn: this.replayOn,
      gamesOn: this.gamesOn,
      lastText: this.lastText,
      tonightText: this.tonightText,
      youName: this.youShown(),
      guestYou: !this.profile,
      throwV: this.throwV,
      canName: !this.profile && !!this.hooks.name,
      botPick: this.botPick ?? "club",
      readyMe: !!this.st?.members?.find(
        (m: Record<string, any>) => m.id === this.st.you,
      )?.me?.ready,
    };
  }
}

// The settings the page's newest engine offers that the next game's engine `mm` does
// not (docs/ENGINES.md "A setting an older pitch lacks"): a pitch plays on the newest
// engine every player carries, so one player with only an older Throwing Wood makes
// it an older pitch, and a newer setting (Kubb Stacking, engine 3.3) cannot be played
// there. Each is shown as not on this pitch, never left out without a word; `on` when
// the document holds it set away from its default (read by the newest engine, which
// knows where it is kept), so the lobby says it is off for this game. `rows` the next
// game's card's rows. Empty on a pitch that plays the newest.
export function newerRows(
  doc: Doc,
  scene: string,
  mm: string | undefined,
  rows: any[][],
) {
  const newest = roomEngineMinor();
  if (!mm || !newest || mm === newest) return [];
  let all;
  try {
    all = optionRows(scene, newest).rows;
  } catch {
    return [];
  }
  const have = new Set(rows.map(([k]) => k));
  const fresh = all.filter(
    ([k]: any[]) => k !== "scene" && !have.has(k) && !HIDDEN_ROWS.has(k),
  );
  if (!fresh.length) return [];
  let held: Record<string, any> = {};
  let defaults: Record<string, any> = {};
  try {
    held = optionsOf(doc, newest) ?? {};
    defaults = engineConstants(newest).OPTION_DEFAULTS ?? {};
  } catch {
    // the rows are still shown; nothing is said to be on
  }
  return fresh.map(([k, label]: any[]) => ({
    k,
    label,
    on: held[k] != null && defaults[k] != null && held[k] !== defaults[k],
  }));
}

// Whether the engine `mm` (the next match's) has throw levels (engine 1.3 on).
function takesThrows(mm: any) {
  // an engine not loaded yet is asked once it is (the lobby is drawn again then)
  if (mm && !roomEngine(mm)) return false;
  try {
    return Array.isArray(engineConstants(mm || undefined)?.THROW_LEVELS);
  } catch {
    return false;
  }
}
