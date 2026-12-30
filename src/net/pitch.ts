// A shared pitch (docs/MULTIPLAYER.md): /p/<code> without ?solo=1. Joins the pitch on
// the pitch server (src/net/pitch-client.ts), shows the lobby, and once the host starts,
// drives the Game through its seam (docs/CLIENT.md): the seat says who may act here,
// onAction commits what was done here, applyRemote plays what was done elsewhere, adopt
// takes the pitch's snapshot when this browser is out of step. The rules of who acts and
// the lobby document's reducers are the engine's (vendor/engine/room/), through
// src/net/seats.ts and lobby.js.
//
// This file is the coordinator: starting, the room's engine and the start of a match,
// the pitch's news and its members. Its other parts are methods of the same class kept
// in their own files: the ways in (pitch-doors.ts), making a pitch (pitch-making.ts),
// the player cards (pitch-cards.ts), the lobby (pitch-lobby.ts), a match checked move by
// move (pitch-checked.ts), its end and replay (pitch-end.ts) and emotes
// (pitch-emotes.ts); what several of them use is in pitch-lines.js.
import type { Action, Need, Side } from "../engine/answers.ts";
import type { Doc, Options } from "./types.ts";
import { phrase, sentence } from "../game/translate.ts";
import { bot, saysBot } from "../ui/bot-words.ts";
import { startStamp } from "../game/clock.ts";
import {
  connect,
  pitchIdentity,
  PitchError,
  PITCH_CODE,
  REVISION,
  REVISION_CARDS,
} from "./pitch-client.ts";
import { modePlace } from "../game/placement.ts";
import { cardKeeper, cardOf, cardPayload, findingApi } from "./finding.ts";
import { openPlayer } from "../ui/you.ts";
import { AimSender, AimBuffer } from "./aim.ts";
import {
  lobbyOf,
  joinTeam,
  setOptions,
  pruneTeams,
  lineup,
  matchOptions,
  startMatch,
  backToLobby,
  setGame,
  gameIn,
  seriesOf,
  cleanOptions,
  setSides,
  optionsOf,
  LEVELS,
  sideOf,
  setAccess,
  moveComputer,
  isSeat,
  startCheck,
  mayPlay,
  roomEngineFor,
  carriedBy,
  announce,
  speakAs,
  compareEngines,
  engineConstants,
  pitchFeatures,
  setPitch,
  pitchFixed,
  gameOptions,
  ENGINE,
} from "./lobby.ts";
import { decide } from "./sync.ts";
import { OUT_OF_STEP_WORDS } from "../ui/out-of-step.ts";
import {
  controlFor,
  sameControl,
  mayAct,
  shownActor,
  playingSide,
} from "./seats.ts";
import { Lobby, SEAT_SAYS, LEVEL_WORD, LOBBY_TEXT } from "../ui/lobby.ts";
import { isScreen, shuffled, TEAM_MAX } from "../ui/lobby-words.ts";
import { firstVisit, openJoinCode } from "../ui/welcome.ts";
import { pinInHash } from "../ui/share-pitch.ts";
import { SCENE_TEXT, openScenePicker } from "../ui/scene-tiles.ts";
import { WatchCard } from "../ui/watching.ts";
import { WatchersRow } from "../ui/watchers-row.ts";
import { WatchView } from "../ui/watch-view.ts";
import { onProfile, profileId } from "../game/profile.ts";
import { prefs } from "../game/prefs.ts";
import { throwEntry, THROW_LOCKED } from "../game/throw-level.ts";
import { h } from "../ui/dom.ts";
import { EmoteBar, EmotePlaces, coveredByCard } from "../ui/emotes.ts";
import {
  EXPIRED_LAST,
  EXPIRED_REPLAY,
  expiredTitle,
} from "../replay/player.ts";
import { askReplay, lookupReplay, replayFrom } from "../replay/fetch.ts";
import { gameInHash, gameLines } from "../replay/games.ts";
import { gameStarted } from "./history.ts";
import { KID, levelShown } from "../game/kid-mode.ts";
import { compareMinor, majorMinor } from "../engine/registry.ts";
import { UPDATE_WORDS } from "./update-words.ts";
import { sceneId } from "../render/scenes.ts";
import { goTo, reload } from "../game/leave-guard.ts";
import { lineupFor, themedEngine, withPitchName } from "./pitch-names.ts";

import { counter, sceneAction } from "./counts.ts";
import { momentSelf } from "./badges.ts";
import { crumb } from "./crumbs.ts";
import { engineHasBadges } from "../game/badge-flow.ts";

const SNAPSHOT_BYTES = 64 * 1024; // the existing pitch wire limit
// The first engine whose matches the pitch plays itself (PROTOCOL.md 5c).
const SERVED_FROM = "4.3";
const RESIGN_NOTE_MS = 4000; // how long a refused resignation is said
const utf8 = new TextEncoder();

// The line under the status pill when the member whose turn it is has gone (awayLine):
// its words are their own module, so tools/contract.mjs reads them without the controller.
export { AWAY_WORDS } from "./away-words.ts";
import { AWAY_WORDS, RESIGN_WORDS } from "./away-words.ts";

export { tune } from "./pitch-tune.ts";
import { tune } from "./pitch-tune.ts";
import { unsentStore } from "./unsent.ts";
import { PitchEmotes } from "./pitch-emotes.ts";
import {
  MOVED_WAIT,
  MOVE_AFTER,
  OTHER_WORDS,
  movedAgain,
  sayOver,
} from "../modes/other.ts";
import { PitchDoors } from "./pitch-doors.ts";
import { PitchMaking } from "./pitch-making.ts";
import { PitchChecked } from "./pitch-checked.ts";
import { PitchEnd } from "./pitch-end.ts";
import { PitchLobby } from "./pitch-lobby.ts";
import { PitchCards } from "./pitch-cards.ts";
import {
  namesLine,
  previewOptions,
  NO_CONTROL,
  NO_PLAYERS,
  startRefused,
} from "./pitch-lines.ts";

// PLAY AGAIN with a player gone (startAgain)
const AGAIN_WAITS = (name: string) =>
  sentence`Waiting for ${name}. The next match starts when they are back.`;

import {
  versionNotice,
  typedFromPlayers,
  START_PITCH,
  FADED_WORDS,
  pitchBody,
  makeError,
} from "./pitch-rules.ts";
export {
  versionNotice,
  typedFromPlayers,
  START_PITCH,
  FADED_WORDS,
  pitchBody,
  makeError,
};

export function startPitch(env: any) {
  const p = new Pitch(env);
  p.begin();
  return p;
}

// Asking again for a pitch's games while a result is being verified (lookAgainForResults)
export const RESULT_LOOK_MS = 5000;
export const RESULT_LOOKS = 12;

// the parts' methods (the loop at the end of this file)
export interface Pitch
  extends
    PitchEmotes,
    PitchDoors,
    PitchMaking,
    PitchChecked,
    PitchEnd,
    PitchLobby,
    PitchCards {}
export class Pitch {
  declare linkPin: string | null;
  declare newestEngine: any;
  declare matchMm: any;
  declare served: boolean; // the pitch plays the running match itself
  declare engineWait: any;
  declare engineFailed: any;
  declare mode: any;
  declare sealed: any;
  declare sealedJoin: boolean;
  declare replay: any;
  declare replayFrom: any;
  declare arrivedOver: any;
  declare lastReplay: any;
  declare keptBefore: boolean;
  declare local: any;
  declare head: any;
  declare match: any;
  declare meta: any;
  declare acts: any;
  declare h0: any;
  declare overSnap: any;
  declare queue: any;
  declare stale: boolean;
  declare outOfStep: any;
  declare rebuildWait: any;
  declare refusedWait: boolean;
  declare rebuilding: any;
  declare control: any;
  declare watchNoteUntil: number;
  declare resignNoteUntil: number;
  declare observe: boolean;
  declare welcomes: boolean;
  declare aimOut: AimSender;
  declare aimIn: AimBuffer;
  declare view: WatchView | null;
  declare log: any;
  declare room: any;
  declare apiUrl: any;
  declare fetch: any;
  declare code: any;
  declare names: any;
  declare name: any;
  declare carries: any;
  declare engines: any;
  declare home: any;
  declare keptBeforeJoin: any;
  declare pitchUrl: any;
  declare pitches: any;
  declare accountUrl: any;
  declare finding: any;
  declare accounts: any;
  declare cardKeep: any;
  declare cardWaitMs: any;
  declare cardName: any;
  declare stopProfile: any;
  declare madePin: any;
  declare sentName: any;
  declare WebSocket: any;
  declare lobby: any;
  declare stopName: any;
  declare stopThrow: any;
  declare fixed: boolean;
  declare pinDigits: any;
  declare ready: boolean;
  declare welcoming: boolean;
  declare stuckTimer: any;
  declare stuckNote: any;
  declare timer: any;
  declare aimTimer: any;
  declare game: any;
  declare madeWith: any;
  declare cards: any;
  declare others: any;
  declare movingOn: boolean;
  declare variant: string | null;
  declare gameId: string | null;
  declare menu: any;
  declare ui: any;
  declare togoOff: any;
  declare makeOff: any;
  declare recordAsk: number;
  declare readAhead: any;
  // the page is to have the pitch play what it is (pickOnComing)
  declare wants: boolean;
  declare sat?: boolean; // a mode's page has had its place (src/modes/pitch.ts fill)
  declare inviting: boolean; // PLAY A FRIEND: the link to send goes up on arriving
  declare record: any;
  declare playerSheet: any;
  declare pitchGames: any;
  declare resultTimer: any;
  declare resultLatest: number;
  declare resultLooks: any;
  declare hashGameDone: string;
  declare stopEmotes: any;
  declare roomKey: any;
  declare blockedKey: string | null;
  declare freshness: any;
  declare togoKept: any;
  declare prefetching: any;
  declare pruneTimer: any;
  declare starting: boolean;
  declare refused: any;
  declare result: any;
  declare moment: any;
  declare againFor: any;
  declare againWait: any;
  declare waitingSaid: any;
  declare badgeStart: any;
  declare badges: any;
  declare emotesHere: any;
  declare actAt: number;
  declare ctxKey: any;
  declare raceRetry: any;
  declare claiming: any;
  declare raceSent: any;
  declare togoSent: any;
  declare togoRetry: any;
  declare raceRetryTimer: any;
  declare drainTimer: any;
  declare enteredHost: any;
  declare countedMatch: any;
  declare openKey: string | null;
  declare openHost: any;
  declare outOfStepHost: boolean;
  declare hostCard: any;
  declare net: any;
  declare emotePlaces: EmotePlaces;
  declare emoteBar: EmoteBar;
  declare emoteMine: any;
  declare watchersRow: WatchersRow;
  declare emotesWere: boolean;
  declare emoteMineAsk: any;
  declare emoteCardAt: number;
  declare botEmoteKey: string;
  declare botEmoteN: any;
  declare botEmoteTimer: any;
  declare welcome: any;
  declare signIn: any;
  declare howto: any;
  declare welcomeClose: any;
  declare pinGateUi: any;
  declare pinInert: any;
  declare openMode: any;
  declare togoTimer: any;
  declare sheet: any;
  declare making: any;
  declare findingOn: boolean;
  declare cover: any;
  declare closeOutOfStep: any;
  declare lostSeal: any;
  declare togoSayTimer: any;
  declare togoLost: any;
  declare togoSayFor: any;
  declare namesRefused: any;
  declare countedOver: any;
  declare endCardN: any;
  declare endCard: any;
  declare signedIn: boolean;
  declare lineupKey: any;
  declare sawOpen: boolean;
  declare docCheck: any;
  declare shownCache: any;
  declare rollingTeam: boolean;
  declare teamRolls: any;
  declare wentOn: boolean;
  declare cardRenewed: boolean;
  declare faces: Map<any, any>;
  declare kingNames: any;
  declare following: any;
  declare followBusy: boolean;
  declare followSaid: any;
  declare pushCounted: boolean;

  // env: { game, cards, ui, config, code, home, pitchUrl, apiUrl, sheet?, menu?,
  //        engines?, observe?, togoOff?, WebSocket?, fetch? }
  // pitchUrl: the pitch server (wss://...); apiUrl: the api over HTTPS (kept replays,
  //   shares), "/api" on the site
  // observe: /p/<code>?observe=1, an observer (docs/OBSERVER.md): joins to watch,
  //   never takes a side, the computer or the host, and never writes the document
  // pitches: socialOn("pitches") (2.1, docs/MULTIPLAYER.md "Finding a game"): join with
  //   protocol revision 3 and the signed-in player's card, show the others' cards and
  //   the bot mark, follow a house pitch's `{ t: "house", go }`, and the pitch's place
  //   and WATCH THIS PITCH in the lobby
  // accountUrl: the page's own /api, with the sign-in cookie (the card token, the
  //   place, the watch list); accounts: accounts are on here (socialOn("accounts"))
  // signIn: () => Promise<boolean>, the sign-in sheet; a guest signs in before making a
  //   pitch (3.0)
  // sheet: () => void, opens the score sheet of the Game's engine
  // engines: the page's carried engines (src/engine/registry.ts); a finished match is
  //   looked back at (its replay, its score sheet) with its own when carried
  //   (docs/ENGINES.md). Without it, the Game's engine.
  constructor(env: Record<string, any>) {
    Object.assign(this, env);
    // a link that skips the PIN (src/ui/share-pitch.ts): its digits are taken once,
    // and out of the address at once, so they are never kept, copied or shared on
    this.linkPin = pinInHash(globalThis.location?.hash);
    if (this.linkPin)
      try {
        history.replaceState(
          history.state,
          "",
          location.pathname + location.search,
        );
      } catch {
        // the digits stay in this tab's address; they still go only to the pitch
      }
    // the page's newest engine, the Game's at the start: the lobby, practice behind it,
    // and a match this browser may not play are drawn from it (docs/ENGINES.md)
    this.newestEngine = env.game?.engine ?? null;
    this.served = false;
    this.matchMm = undefined; // the running match's major.minor, when this page plays it
    this.engineWait = null; // a match's engine loading: the pitch's news waits for it
    this.engineFailed = null; // a match's engine that did not load
    this.mode = "lobby"; // lobby | match | replay | gone | sealed
    this.sealed = null; // a shared match's kept replay (showSealed)
    this.sealedJoin = false; // showSealed for an observer at a wiped pitch: JOIN THIS PITCH
    this.replay = null; // the replay player while one plays (src/replay/player.ts)
    this.replayFrom = null; // the mode to go back to
    this.arrivedOver = null; // the match number this browser first saw finished
    this.lastReplay = null; // the pitch's kept replay, for the lobby
    this.keptBefore = false; // the api kept a match from before the live pitch was wiped
    this.local = { n: null, seq: 0 }; // the match and action this browser holds
    this.head = null; // { seq, h }: the newest action this browser knows was committed
    this.match = null; // the match header (players, cpu, host, engine), for the seats
    this.meta = null; // the match's start info, what its replay needs besides the log
    this.acts = null; // the match's log as seen here ([{ a, h, ts }]), null when not whole
    this.h0 = null; // the hash at the match's start
    this.overSnap = null; // the snapshot a finished match ended on
    this.queue = []; // remote actions waiting for a playback (or their aim) to end
    this.stale = false; // the pitch's news was missed (a replay, an engine loading)
    // engine 1.5.0's checks (docs/MULTIPLAYER.md "Checked move by move"): the match is
    // out of step ({ why, refused, seq, from }) once an action another member sent is
    // refused or the match cannot be made again from the pitch's log; it then stays on
    // the last good state and this browser sends nothing more for it
    this.outOfStep = null;
    // a head offered by the pitch, waiting for the match's log to make it again
    // (rebuildMatch): { m, tries, timer }
    this.rebuildWait = null;
    // an action of ours was refused: this page stands on a state the pitch does not
    // have, until the whole match is taken again (onState)
    this.refusedWait = false;
    // a rebuild computed in slices, until it completes (rebuildMatch; engine 1.7.0)
    this.rebuilding = null;
    this.control = null;
    this.watchNoteUntil = 0;
    this.resignNoteUntil = 0; // a resignation the pitch refused, being said (renderNet)
    this.observe = !!env.observe;
    // what this page plays: a game mode and which of its games (src/modes/pitch.ts), or
    // null for Kubb and for a mode's first
    this.variant = null;
    this.gameId = null;
    this.welcomes = true; // a device that has never played is shown the welcome
    this.aimOut = new AimSender();
    this.aimIn = new AimBuffer();
    this.view = null; // the watcher's view (src/ui/watch-view.ts), made when first needed
    this.log = []; // what happened, for the test hook and debugging
  }

  get you() {
    return this.room?.you;
  }

  // our own actions the pitch has not answered yet
  get pending() {
    return this.room?.pending.length ?? 0;
  }

  // the api calls' options (src/net/api.ts): a test's fetch when it gave one
  apiOpts() {
    return { url: this.apiUrl, ...(this.fetch ? { fetch: this.fetch } : {}) };
  }

  // ---------- starting ----------

  async begin() {
    const { game, cards } = this;
    const kept = prefs.get("pitchOptions", {});
    this.behind(kept);
    if (!PITCH_CODE.test(this.code))
      return this.joinFailed(new PitchError("bad-pitch"));
    // 3.0, the pitch record: NEW PITCH (/p/?make=1) asks the making card's choices
    // first, the api makes the pitch and its code, and this page joins that code
    // (docs/MULTIPLAYER.md "Making a pitch")
    this.wants = new URLSearchParams(location.search).get("pick") === "1";
    this.inviting = this.wants; // (Home's PLAY A FRIEND, once it knows the Backyard's code)
    if (this.recordMaking()) {
      if (!(await this.makeRecord())) return;
    }
    // the device's name (src/game/player-name.ts): a generated one, kept on the device
    this.names = game.names;
    const name = game.playerName;
    this.name = name;
    // the engines this page plays a pitch on, newest first: the newest and each live
    // older engine, so a player whose client is a minor behind (the App Store's
    // iPhone) still shares one (docs/ENGINES.md). An older engine kept for replays
    // alone is for looking back at its matches, never for a new one, so it is not
    // announced.
    this.carries = this.engines?.live?.() ?? [this.engines?.newest ?? ENGINE];
    this.buildHud();
    // A shared link is immutable. A player join itself can publish an opening,
    // so resolve a configured replay service before creating a socket.
    if (this.apiUrl) {
      const close = cards.notice({
        kicker: sentence`PITCH ${this.code}`,
        title: phrase("Opening pitch…"),
        actions: [[phrase("HOME"), this.home]],
        test: "pitch-lookup",
      });
      try {
        this.keptBeforeJoin = await lookupReplay({
          ...this.apiOpts(),
          code: this.code,
        });
      } catch (err) {
        return this.joinFailed(
          new PitchError(err.code === "bad-pitch" ? "bad-pitch" : "lookup"),
        );
      } finally {
        close();
      }
      if (this.mode === "gone") return;
      const kept = this.keptBeforeJoin;
      if (kept?.pitch !== this.code || typeof kept.sealed !== "boolean")
        return this.joinFailed(new PitchError("lookup"));
      if (kept.sealed) return this.showSealed();
    }
    if (!this.pitchUrl) {
      cards.notice({
        kicker: sentence`PITCH ${this.code}`,
        title: phrase("No pitches here"),
        text: bot(
          "This copy of the game has no pitch server, so friends can't join this pitch. You can still play the computer.",
        ),
        actions: [
          [bot("PLAY THE COMPUTER"), () => this.solo(), "go"],
          [phrase("HOME"), this.home],
        ],
        test: "no-rooms",
      });
      return;
    }
    // 2.1: the signed-in player's card, asked for before the join (a moment at most);
    // a watcher's too (3.0: a signed-in watcher shows by their card in the Watching
    // list and the Crowd; the pitch server reads a card on any role's join and gives a
    // watcher no seat for it, PROTOCOL.md 3b)
    let cardName: any = null;
    if (this.pitches && this.accountUrl) {
      this.finding = findingApi({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      });
      if (this.accounts) {
        // the pitch the cards are for, so playing here keeps this device the one in
        // use (API.md "The device in use"); a watcher's card never takes it
        this.cardKeep = cardKeeper({
          api: this.finding,
          pitch: this.code,
          watch: Boolean(this.observe),
        });
        const token = await Promise.race([
          this.cardKeep.ensure(),
          new Promise((done) =>
            setTimeout(() => done(null), this.cardWaitMs ?? tune.cardWaitMs),
          ),
        ]);
        cardName = cardPayload(token)?.name ?? null;
        // another device of the account is in use: a player is not joined as a guest,
        // but told, with USE HERE (a watcher watches as a guest)
        if (!token && !this.observe && this.cardKeep.elsewhere()) {
          this.joinFailed(new PitchError("elsewhere", ""));
          return;
        }
      }
    }
    if (!(await this.mayOpen())) return;
    // a signed-in player is their card's name on the pitch, typed (3.0) or made; the
    // device's name is a guest's
    this.cardName = cardName;
    if (this.cardKeep) {
      // a card that came after the wait: the pitch is joined again with it (cardCame)
      if (!cardName)
        this.cardKeep.ensure().then(
          (t: any) => this.cardCame(t),
          () => this.cardCame(null),
        );
      // a profile made, saved or signed out of in Settings while here (Codex on #395):
      // a new card, and the lobby's and welcome's name with it
      this.stopProfile = onProfile(() => this.profileChanged());
    }
    this.startEmotes();
    try {
      this.room = connect({
        url: this.pitchUrl,
        // the PIN this page made the pitch with: the maker's first join carries it
        // like anyone's (PROTOCOL.md 4d)
        pin: this.madePin ?? null,
        // revision 3 and the card while the `pitches` switch is on; else revision 2,
        // exactly as before (PROTOCOL.md section 3b)
        rev: this.pitches ? REVISION_CARDS : REVISION,
        card: () => this.cardKeep?.get() ?? null,
        ...this.joinWith(),
        // emotes (3.0): the join says `emotes: 1` while this page shows them
        emotes: () => this.emotesOn(),
        pitch: this.code,
        // who this browser is on this pitch: the member id and the key the pitch gave
        // it (PROTOCOL.md section 3a), kept per pitch; an observer is a member of its
        // own, never this browser's player
        identity: pitchIdentity(this.code, {
          role: this.observe ? "observer" : "player",
        }),
        role: this.observe ? "observer" : "player",
        unsent: this.observe ? null : unsentStore(this.code),
        // engine and engines: what this page carries, the newest until it knows the
        // pitch (the engine's docs/ROOM.md "Speaking down"; Pitch.speak)
        // and the person's throw (engine 1.3 on), left out at Standard as the engine
        // leaves it out
        // in classic words until the pitch is known to be all 2.1 (pitch-names.ts)
        me: {
          // a signed-in player is their card's name on the pitch (PROTOCOL.md 3b), in
          // classic words until the pitch is known to be all 2.1 (pitch-names.ts)
          name: (this.sentName = this.names.classic(
            "player",
            this.ownName(name),
          )),
          level: game.level,
          ...throwEntry(game.throwLevel),
          ...this.announcement(null),
        },
        ...(this.WebSocket ? { WebSocket: this.WebSocket } : {}),
      });
    } catch (err) {
      this.joinFailed(err);
      return;
    }
    const room = this.room;

    this.lobby = this.makeLobby(name);

    // a change of name in MENU (or the first one typed in the lobby): the pitch hears it
    this.stopName = game.onPlayerName((v: any) => this.nameChanged(v));
    // a change of throw (Settings, the lobby): the pitch hears it as me.throw
    this.stopThrow = game.onThrowLevel((t: any) => this.throwChanged(t));

    game.seat = this.seatFor({ sides: [], cpu: false });
    game.onAction = (a: Action, snap: any, hash: any) =>
      this.onAction(a, snap, hash);
    // a race's clock: ms since the match's start on the server's clock (Game.raceNow); none
    // while a start is on its way, and the race counts down on this page's own
    game.raceSince = () => {
      const at =
        this.mode === "match" ? this.room?.startedAt?.(this.local.n) : null;
      return at == null ? null : this.room.serverNow() - at;
    };
    game.laneAway = (L: string) => this.laneAway(L);
    game.onNeed = (need: any) => this.onNeed(need);
    game.seatForNeed = (need: any) => this.seatForNeed(need);
    game.whoActs = (need: any) => this.who(need);
    game.sideFace = (X: string) => this.sideFace(X);
    game.remoteFeed = () => this.remoteAim();
    // how many actions others made wait behind the one playing (a watcher catches up)
    game.backlogOf = () => this.queue.length;
    game.togoClock = () => this.togoClock();
    game.sendTogo = (a: any) => this.sendTogo(a);
    game.onRelease = (pre: any) => this.castRelease(pre);
    // a blind baton's reveal, kept on the device with the match (keepBlind)
    game.onBlindKept = (kept: any) => this.keepBlind(kept);
    // the throw is locked while this browser plays a match here (PROTOCOL.md "me")
    game.throwLocked = () => this.throwLock();
    cards.who = (need: any) => this.who(need);

    room.on("status", () => this.onStatus());
    room.on("state", (e: any) => this.onState(e));
    room.on("members", () => this.onMembers());
    room.on("left", () => this.pruneLater());
    room.on("doc", (e: any) => this.onDoc(e));
    room.on("start", (e: any) => this.onStart(e));
    room.on("acts", (acts: any) => this.onActs(acts));
    // revision 2: the match's start and log, after a full state (rebuildMatch)
    room.on("log", () => this.onLog());
    room.on("ok", (e: any) => this.onOk(e));
    room.on("refused", (e: any) => {
      this.resignRefused(e);
      this.onRefused(e);
    });
    room.on("cast", (e: any) => this.onCast(e));
    room.on("emote", (e: any) => this.onEmote(e));
    room.on("move", (e: any) => this.onMove(e));
    room.on("error", (e: Record<string, any>) => {
      this.note("pitch", e.code);
      // an emote refused (PROTOCOL.md section 5 "emote"): nothing said; one the card
      // does not own (bought since it was made) or no card: a new card, joined again
      if (e.re === "emote") {
        if (e.code === "not-owned" || e.code === "no-card")
          this.emoteCardAgain();
        return;
      }
      // a change the pitch holds to its record (3.0): this pitch is fixed
      if (e.code === "fixed" && !this.fixed) {
        this.fixed = true;
        this.renderLobby();
      }
    });
    // 2.1: a busy house copy sends this player on to the next (PROTOCOL.md 4b)
    room.on("house", ({ go }: { go?: any }) => this.toHouseCopy(go));
    room.on("card", (c: any) => this.onCard(c));
    // the PIN (2.1.2, PROTOCOL.md 4c): asked for before a new member is made; whether
    // the pitch has one
    room.on("pin-ask", (a: any) => this.askPin(a));
    // the digits this device set are forgotten once the pitch has none, or another
    // member (a host after this one) set a new PIN
    room.on("pin", ({ on, by }: { on?: any; by?: any }) => {
      if (!on || (by && by !== this.room?.you)) this.pinDigits = null;
      this.renderLobby();
    });
    room.on("failed", (err: any) => {
      if (this.ready) this.joinFailed(err);
    });

    // a device that has never played sees the welcome first, on a pitch someone else
    // made (onReady takes it away for the host of a new pitch), unless the host of
    // another pitch brought it along
    this.welcoming =
      !this.observe &&
      this.welcomes &&
      !this.broughtHere() &&
      firstVisit(prefs);
    if (this.welcoming) this.showWelcome();
    else this.lobby.show();
    this.renderLobby();
    room.ready.then(
      () => this.onReady(),
      (err: any) => this.joinFailed(err),
    );
    this.stuckTimer = setTimeout(() => {
      if (room.status === "connecting") {
        this.stuckNote = phrase("Still trying to reach the pitch...");
        this.lobby.say(this.stuckNote);
      }
    }, tune.stuckMs);
    this.timer = setInterval(() => this.tick(), tune.tickMs);
    this.aimTimer = setInterval(() => this.castAim(), tune.aimMs);
  }

  // ---------- what a game mode's pitch does its own way (src/modes/pitch.ts) ----------

  // What stands behind the lobby: a practice pitch on the document's options.
  behind(options: Options, mm?: string) {
    this.game.newPractice(previewOptions(options, mm));
  }

  // Whether this page may join the code (nothing said by Kubb: the pitch decides), what
  // else its join says, and what else its match's setup has.
  async mayOpen() {
    return true;
  }
  joinWith(): Record<string, any> {
    return this.anyMode
      ? { variant: "any", renew: () => this.cardKeep?.renew(), lanes: true }
      : {};
  }
  // Whether this page goes wherever the pitch does: it carries the game modes too, so its
  // join says that it plays any of them (PROTOCOL.md section 4f).
  get anyMode() {
    return !!(this.pitches && this.others?.any?.());
  }

  // What is played here is the lobby document's to say, and the host changes it between
  // matches. A page plays one mode, or Kubb, so when the document names another this page
  // opens again as that one: the same pitch, the same player, the same seat. True when it
  // is on its way there.
  followGame(doc = this.room?.doc) {
    if (this.mode === "gone") return true;
    if (!doc || !this.anyMode || this.wants) return false;
    const next = gameIn(doc);
    if (next.variant === this.variant && this.sameGame(next.game)) return false;
    const { variant, game } = next;
    // with no seat once a game has been played here, or after giving one up, they sit this
    // one out too; somebody who has only just come takes a place in it (src/modes/pitch.ts)
    const chose = this.sat || (doc.n ?? 0) > 0;
    const out =
      chose && !this.observe && !this.welcoming && !sideOf(doc, this.you);
    this.movingOn = true;
    this.shut();
    sayOver(this.ui, {
      title: OTHER_WORDS.changing,
      actions: [[phrase("HOME"), this.home]],
      test: "game-changing",
    });
    this.others.go(this.code, variant, { game, moved: !this.welcoming, out });
    return true;
  }
  // Whether `game` (null: the mode's first) is this page's own.
  sameGame(_game: string | null) {
    return true;
  }

  // The id of the first game of this page's mode, for a mode of several.
  firstGame(): string | null {
    return null;
  }

  // This page came to play what it is (`pick=1`, and PLAY A FRIEND): its player's Backyard
  // is played as this mode, whatever was played there last, when they are its host and
  // nobody is in a match. Otherwise the page follows the pitch, as any other does.
  async pickOnComing({ picks = true } = {}) {
    if (!this.wants) return;
    const doc = this.room?.doc;
    if (picks && this.picksGame() && !doc?.started && !this.room.match) {
      // (the first write of a new pitch's document is no pick)
      if (!doc) await this.write((d: any) => lobbyOf(d));
      await this.playNext({
        variant: this.variant ?? "kubb",
        ...(this.variant ? { game: this.gameId } : this.playsFirst()),
      });
    }
    this.wants = false;
    this.takeCode(this.code); // a reload follows the pitch
  }

  // The host's pick of what is played here next, between matches: everyone keeps their
  // seat, and each page follows (followGame). A match that just ended is left for the lobby
  // in the same write. Resolves true once the pitch has it.
  async playNext(pick: Record<string, any>) {
    // (the engine reads no game as the one played now, within a mode: its first is named)
    if (pick.variant === this.variant && pick.game === null)
      pick = { ...pick, game: this.firstGame() };
    const win = this.game?.need?.kind === "over" ? this.winSide() : null;
    const wrote = await this.write((d: any) => {
      if (!this.room.isHost()) return undefined;
      const lobby = d?.started ? backToLobby(d, d.n, win, false) : d;
      return lobby ? setGame(lobby, pick) : undefined;
    });
    return !!wrote;
  }
  // The names of those here whose app does not play every mode: they are taken off when
  // the mode or the game changes.
  leftBehind() {
    return (this.room?.members ?? [])
      .filter(
        (m: Record<string, any>) => m.connected && !m.any && m.id !== this.you,
      )
      .map((m: Record<string, any>) => this.nameOf(m.id));
  }
  matchSetup(_opts?: any): any {}
  // A race's lanes, to ask that it is played in each lane's own order, and the pitch's
  // answer (src/modes/lanes.ts).
  lanesFor(): any {
    return null;
  }
  lanesAnswered(_n?: any, _lanes?: any): any {}

  // PLAY SOMETHING ELSE: the host's, on a page with game modes
  // (`env.others`, src/main.ts), between matches; null when there is nothing to offer.
  playOther() {
    return this.picksGame() ? () => this.others.open(this) : null;
  }
  // Whether "Play something else" brought this page here (src/modes/pitch.ts pitchHref).
  broughtHere() {
    return new URLSearchParams(location.search).get("moved") === "1";
  }
  // A Kubb pitch the host of another one just made for everybody there (`?moved=1`): made
  // already, whoever comes first, so its record says what it is and nobody is asked. A
  // Backyard is the same: its player's, whoever is the first to come to it.
  async movedHere() {
    const { finding } = this;
    if (!finding) return;
    const rec = await finding.pitchRecord(this.code).catch(() => null);
    // the lobby's head, a moment later, reads this one (loadRecord)
    if (rec && rec.faded == null) this.readAhead = rec;
    if (!rec?.backyard && !this.broughtHere()) return;
    if (rec?.scene && rec.faded == null)
      this.madeWith = {
        scene: rec.scene,
        open: rec.mode !== "invite",
        name: rec.name ?? null,
        tag: rec.tag ?? null,
      };
  }
  // A watcher the host moved here, before any player has arrived: the page says so and
  // tries again (src/modes/other.ts movedAgain). True when it does.
  waitForOthers() {
    const next = this.observe && movedAgain(location.href);
    if (!next) return false;
    this.shut();
    this.room?.leave();
    this.cards.notice({
      title: OTHER_WORDS.waiting,
      actions: [[phrase("HOME"), this.home]],
      test: "others-coming",
    });
    setTimeout(() => location.replace(next), MOVED_WAIT.ms);
    return true;
  }

  // The host took everyone to another pitch; or everyone but this player, whom a pitch
  // server before 71 leaves behind without an account: that is said, and no more.
  onMove({
    to,
    variant,
    game = null,
  }: {
    to?: any;
    variant?: any;
    game?: any;
  }) {
    if (to) return this.followTo(to, variant, game);
    this.lobby?.say?.(OTHER_WORDS.left);
    if (this.mode === "match")
      sayOver(this.ui, {
        title: OTHER_WORDS.left,
        actions: [
          ...(this.observe
            ? []
            : [[phrase("LOBBY"), () => this.rematch(false), "go"]]),
          [phrase("HOME"), this.home],
        ],
        test: "others-left",
      });
  }

  // Whether this player has a place in the match or lobby here.
  placed() {
    return !!(
      sideOf(this.room?.doc, this.you) ||
      (this.mode === "match" && playingSide(this.ctx(), this.you))
    );
  }

  // After the others, in the order that keeps the players playing (MOVE_AFTER). While it
  // waits this page plays no more here and follows no second move; HOME still goes home.
  followTo(to: any, variant: any, game = null) {
    if (!this.others || this.movingOn) return;
    this.movingOn = true;
    if (this.observe) return this.others.go(to, variant, { game, moved: true });
    const placed = this.placed();
    this.shut();
    sayOver(this.ui, {
      title: OTHER_WORDS.going,
      actions: [[phrase("HOME"), this.home]],
      test: "others-going",
    });
    this.others.go(to, variant, {
      game,
      // (who has not said yet whether they play is welcomed there)
      moved: !this.welcoming,
      after: placed ? MOVE_AFTER.placed : MOVE_AFTER.unplaced,
    });
  }

  // The card between matches: the lobby, or an observer's.
  makeLobby(name?: any): any {
    const { game, cards } = this;
    return this.observe
      ? new WatchCard(
          cards,
          game,
          {
            replay: () => this.lastReplay && this.watch(this.lastReplay),
            join: () => this.joinPitch(),
            home: this.home,
          },
          { code: this.code },
        )
      : new Lobby(
          cards,
          game,
          {
            name: (t: any) => this.setName(t),
            // the name row's SETTINGS: a guest's name changes there (Jamie, 2026-12-10)
            settings: this.menu ? () => this.menu.settingsAlone() : null,
            teamName: (side: string, t: any) => this.setTeamName(side, t),
            team: (side: any) => this.pickTeam(side),
            addComputer: (side: string, level: any) =>
              this.addSeat(side, level),
            seatLevel: (id: string, level: any) => this.seatLevel(id, level),
            // the host's MOVE TO on a player's card (the LSeatPerson board)
            moveMember: (id: string, side: any) => this.moveMember(id, side),
            // VIEW PROFILE on a player's card
            view: (id: any) => this.viewPlayer(id),
            // READY on everyone's but the host's (me.ready, PROTOCOL.md "me")
            ready: (on: any) => this.setReady(on),
            // the host's Shuffle teams and Sides (the LMenu and LOptions boards)
            shuffle: () => this.shuffleTeams(),
            sides: (n: any) => this.setSides(n),
            // the head's picture: the pitch's card (src/ui/pitch-card.ts)
            pitchCard: () => this.openCard(),
            // FOLLOW in the head (Follow a pitch)
            follow: () => this.toggleFollow(),
            root: () => this.ui,
            moveSeat: (id: string, side: string, index: number, how: string) =>
              this.moveSeat(id, side, index, how),
            removeSeat: (id: any) => this.removeSeat(id),
            option: (k: string, v: any) => this.setOption(k, v),
            // the host changes the scene of what is played here
            scene: (choices: any, value: any) => this.pickScene(choices, value),
            start: () => this.start(),
            kick: (id: any) => this.askKick(id),
            share: () => this.share(),
            replay: () => this.lastReplay && this.watch(this.lastReplay),
            // the host's PLAY SOMETHING ELSE in the lobby's menu, or null
            other: () => this.playOther(),
            home: this.home,
          },
          // signed in with a profile, its name, with no picker (Jamie, 2026-12-10)
          { code: this.code, name, profile: this.cardName },
        );
  }

  async onReady() {
    clearTimeout(this.stuckTimer);
    this.closePinGate();
    const room = this.room;
    if (this.stuckNote && this.lobby.noteText === this.stuckNote)
      this.lobby.say("");
    // An empty live pitch may still have a kept replay from an earlier game.
    if (room.v === 0 && !room.match) {
      // a finished pitch left empty for 30 days is wiped while the api keeps its
      // record a year: the lobby still offers that match (lookForReplay), or past
      // its 28 days says how it ended. The api answers every well formed code,
      // `replay: null` when it keeps none.
      this.keptBefore =
        !!this.keptBeforeJoin?.replay || this.keptBeforeJoin?.expired === true;
      const players = room.members.filter(
        (m: Record<string, any>) => m.connected && m.role !== "observer",
      );
      if (this.observe && players.length === 0) return this.nothingToWatch();
    }
    if (room.v === 0 && !this.madeWith) await this.movedHere();
    // a document of its own is written below for a new pitch
    await this.pickOnComing({ picks: room.v !== 0 });
    if (this.mode === "gone" || this.followGame()) return;
    this.ready = true;
    // a pitch this page made through the api (makeRecord) is new here whatever the
    // pitch server wrote into its lobby first
    const fresh = room.v === 0 || !!this.madeWith;
    // the counts (docs/ANALYTICS.md): how this page came to the pitch, and its lobby
    counter().action(
      this.observe
        ? "pitch_watched"
        : room.isHost() && fresh
          ? "pitch_created"
          : "pitch_joined",
    );
    if (this.mode === "lobby") counter().screen("/online/lobby");
    // opened from a Follow a pitch notification (src/sw/service-worker.js adds
    // ?from=push): counted once, and the address made plain again
    this.countPushOpened();
    // the host who made this pitch goes straight to the lobby
    if (this.welcoming && room.isHost() && fresh) this.endWelcome();
    // the host's own options go in on a new pitch, and OPEN from the web game's page
    // (/p/<code>?open=1) makes it an open game
    if (!this.observe && room.isHost() && fresh) {
      const saved = prefs.get("pitchOptions", {});
      const o = cleanOptions(saved);
      // the computer's level (engine 0.9 on): cleanOptions knows only the five, and
      // an engine before 0.9 ignores it
      // (a kept Kid is Beginner: Kid is gone, src/game/kid-mode.ts)
      if (LEVELS.includes(saved?.computer) || saved?.computer === KID)
        o.computer = levelShown(saved.computer);
      // and the scene the host last picked, always named (engine 0.14: the scene
      // decides the surface and set, so a kept surface may come back changed)
      o.scene = previewOptions(saved).scene;
      if (saved?.surface === "grid") o.surface = "grid";
      // the throw to go (engine 1.4): on unless the host last turned it off
      if (this.takesTogo())
        o.togo = this.togoOff || saved?.togo === "off" ? "off" : "on";
      // no best of (2.1.2: every START is one game): a length kept from before is left
      // out, so a new pitch is one game at a time
      // ?open=1 (an older link from the web game's page) starts the card on Open
      const open = new URLSearchParams(location.search).get("open") === "1";
      // the document as made: the game's options, then the pitch's own fields. Engine
      // 3.0 writes the pitch's with setPitch (scene, who can join, name); an older
      // engine with the scene in setOptions, setAccess and the name. Who can join is
      // written both ways: a retry after a failed Open write must land on Invite only.
      const made = ({
        scene,
        open,
        name,
        tag = null,
      }: {
        scene?: any;
        open?: any;
        name?: any;
        tag?: any;
      }) =>
        this.write((doc) => {
          let d = setOptions(doc, gameOptions(o, scene)) ?? lobbyOf(doc);
          if (pitchFixed())
            return (
              setPitch(d, {
                scene,
                open: !!open,
                name: name ?? null,
                // its tag (engine 3.0.2 writes it once), as the record has it
                ...(tag ? { tag } : {}),
              }) ?? d
            );
          d = setAccess(d, !!open) ?? d;
          return name ? (withPitchName(d, name) ?? d) : d;
        });
      // Making a pitch (2.1.2; Jamie, 2026-12-10): its scene, who can find it and a PIN
      // are asked once, here, and stay with the pitch (src/ui/make-pitch.ts). A local
      // test not about it makes the pitch as before (the `testMakePitch` pref).
      // made through the api (makeRecord): the pitch server wrote its scene, name and
      // who can find it from the record; this page writes the game's options and lets
      // setPitch settle the scene's surface, set and wind. The same fields as the
      // record, so nothing is refused `fixed`.
      if (this.madeWith) {
        const m = this.madeWith;
        this.madeWith = null;
        made(m);
      } else if (this.fixed) {
        // a 3.0 pitch (it refused a change `fixed`), its lobby not yet written: nothing
        // of the pitch's own is this page's to write
      } else if (!this.makeOff && !room.doc?.house) {
        this.renderLobby();
        this.mountFinding();
        return this.showMaking({ options: o, open, made });
      } else made({ scene: o.scene, open, name: null });
    }
    this.renderLobby();
    this.lookForReplay();
    this.mountFinding();
    this.inviteFriend();
  }

  // ---------- the pitch's record, and the scene ----------

  // The record as this account reads it (`mine`, its PIN, who can find it), for the
  // lobby's head. Asked on arriving, and again whenever the account changes
  // (profileChanged); only the newest answer counts.
  async loadRecord() {
    if (!this.finding || this.observe) return;
    const ask = (this.recordAsk = (this.recordAsk ?? 0) + 1);
    this.renderLobby();
    let rec: any = this.readAhead;
    this.readAhead = null;
    try {
      rec ??= await this.finding.pitchRecord(this.code);
    } catch {
      rec = null;
    }
    if (ask !== this.recordAsk) return;
    this.record = rec && typeof rec === "object" ? rec : null;
    await this.loadFollowing();
    if (ask === this.recordAsk) this.renderLobby();
  }

  // Whether this player picks what is played here, the scene with it.
  picksGame() {
    const { room } = this;
    return !!(
      this.anyMode &&
      !this.observe &&
      room?.isHost() &&
      !room.doc?.house
    );
  }

  // CHANGE on the lobby's scene: the host's picker, then the lobby's own document
  // (playNext).
  pickScene(choices: any, value: any) {
    if (!this.picksGame() || this.mode !== "lobby" || this.room.doc?.started)
      return;
    // the Pickers board's Change scene: a tap picks (the pitch behind shows it), DONE
    // keeps it, the scrim or Escape puts it back
    const pick = async (v: any) => {
      if (v === value) return;
      if (v == null || !(await this.playNext({ scene: v })))
        return this.lobby?.showScene?.();
      prefs.set("pitchOptions", { ...prefs.get("pitchOptions", {}), scene: v });
      const name = choices.find(([c]: any[]) => c === v)?.[1] ?? v;
      this.lobby?.say(SCENE_TEXT.changed(name));
    };
    const sheet = openScenePicker(this.ui, {
      choices,
      value,
      game: this.game,
      go: () => SCENE_TEXT.done,
      test: "lobby-scene-picker",
      onPreview: (v: any) => this.game.showScene?.(v),
      onPick: (v: any) => pick(v),
      onClose: (ok: any) => {
        if (!ok) pick(null);
      },
    });
    this.lobby?.sheet?.(sheet);
  }

  // VIEW PROFILE on a player's card in the lobby: their Player page from their tag (the
  // Identity board), else the profile from their card, or a guest's plain sheet.
  viewPlayer(id: string) {
    if (!id || isSeat(id)) return null;
    const card = cardOf(
      this.room?.members.find((m: Record<string, any>) => m.id === id),
    );
    const sheet =
      card?.tag && id !== this.you && this.finding?.lookup
        ? openPlayer(this.ui, {
            tag: card.tag,
            api: this.finding,
            game: this.game,
          })
        : this.openPlayer(id, {
            side: this.room?.doc ? sideOf(this.room.doc, id) : null,
          });
    this.playerSheet = sheet;
    this.lobby?.sheet?.(sheet);
    return sheet;
  }

  // READY (the LGuest board): a member's own `me.ready`, which the pitch server merges
  // and relays as it does any field of `me` (PROTOCOL.md "me"); the host's lobby shows
  // it on the seat. Nothing waits on it: the host still starts the game. Off again when
  // the match starts or the member leaves their seat.
  setReady(on: boolean) {
    if (!this.room || this.mode !== "lobby") return;
    const now = !!this.room.me?.ready;
    if (!!on === now) return;
    this.room.setMe({ ready: on ? true : null });
    this.renderLobby();
  }

  // The most players a side takes, and what the lobby says of a game mode (ModePitch).
  get seatsMost() {
    return TEAM_MAX;
  }
  playFacts(): any {
    return null;
  }

  // The host's Sides (the LOptions board): how many seats each side shows, 1, 2, 3 or
  // 6, kept as the document's own top-level `sides` (src/net/lobby.ts setSides). Open
  // seats on a side someone sits on keep PLAY off until they are filled.
  async setSides(n: number) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    await this.write((d) => setSides(d, n));
    this.renderLobby();
  }

  // The host's Shuffle teams (the LMenu board): the same people and bots dealt to the
  // two sides at random, each side keeping its size, through the engine's reducers.
  async shuffleTeams(rand: (...args: any[]) => any = Math.random) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    let stuck = false;
    const r = await this.write((doc: Doc) => {
      stuck = false;
      const l = lobbyOf(doc);
      const same = (a: string[], b: string[]) =>
        a.length === b.length && a.every((x: string) => b.includes(x));
      // A deal that puts everyone on the side they are on already would still rejoin
      // them, which starts a new series and clears its results: deal again, a few
      // times, and change nothing if it keeps coming out the same.
      let to: Record<string, any> = shuffled(l.teams, rand);
      for (let i = 0; i < 8 && same(to.A, l.teams.A); i++)
        to = shuffled(l.teams, rand);
      if (same(to.A, l.teams.A) && same(to.B, l.teams.B)) {
        stuck = true;
        return undefined;
      }
      let d = doc;
      // everyone off, then the bots to their places, then the people after them
      for (const id of [...l.teams.A, ...l.teams.B])
        if (!isSeat(id)) d = joinTeam(d, id, null) ?? d;
      // A bot can only go to a side with room: move them in passes, so a full side
      // frees a seat before a bot comes to it.
      const sideNow = (id: string) =>
        lobbyOf(d).teams.A.includes(id)
          ? "A"
          : lobbyOf(d).teams.B.includes(id)
            ? "B"
            : null;
      for (let moved = true; moved;) {
        moved = false;
        for (const side of ["A", "B"])
          for (const id of to[side]) {
            if (!isSeat(id) || sideNow(id) === side) continue;
            const next = moveComputer(d, id, side);
            if (next) ((d = next), (moved = true));
          }
      }
      for (const side of ["A", "B"])
        to[side].forEach((id: string, i: number) => {
          if (isSeat(id)) d = moveComputer(d, id, side, i) ?? d;
        });
      for (const side of ["A", "B"])
        for (const id of to[side])
          if (!isSeat(id)) d = joinTeam(d, id, side) ?? d;
      // every player and bot seated where the deal put them, or nothing changes
      const got = lobbyOf(d).teams;
      if (!same(got.A, to.A) || !same(got.B, to.B)) {
        stuck = true;
        return undefined;
      }
      return d === doc ? undefined : d;
    });
    if (r) this.lobby.announce(LOBBY_TEXT.shuffled);
    else if (stuck) this.lobby.say(LOBBY_TEXT.noShuffle);
    this.renderLobby();
  }

  // The host's MOVE TO TEAM on a player's sheet: that member to the other side, as their
  // own JOIN would (the engine's joinTeam).
  async moveMember(id: string, side: string) {
    if (!this.room?.isHost() || this.mode !== "lobby" || id === this.you)
      return;
    const full = lobbyOf(this.room.doc).teams[side]?.length >= this.seatsMost;
    const r = await this.write((d) => joinTeam(d, id, side));
    if (!r && full) this.lobby.say(sentence`Team ${side} is full.`);
    this.renderLobby();
    if (r) this.lobby.announce(SEAT_SAYS.across(this.lobbyNameOf(id), side));
  }

  // Between matches, a pitch that has had one offers its last finished match
  // (WATCH THE LAST MATCH) when the api keeps its replay. Asked over HTTPS
  // (src/replay/fetch.ts), once on arriving and after each match.
  async lookForReplay(): Promise<any> {
    const doc = this.room?.doc;
    if (this.mode !== "lobby" || !this.apiUrl) return;
    // a wiped pitch's kept match is offered before the new pitch has a document
    if (!this.keptBefore && (!doc || lobbyOf(doc).n < 1)) return;
    const a = await askReplay({ ...this.apiOpts(), code: this.code });
    const r = replayFrom(a, (r) => this.keptCheck(r));
    this.lastReplay = r;
    this.lobby?.setReplay(!!r);
    // past the replay window: the last match's result and the sentence instead
    this.lobby?.setLast?.(!r && a?.expired ? phrase(EXPIRED_LAST) : null);

    // the pitch's games, each with its own replay (src/replay/games.ts)
    this.pitchGames = a ? gameLines(a, this.game.names) : this.pitchGames;
    this.lobby?.setGames?.(this.pitchGames ?? [], (n: any) =>
      this.watchGame(n),
    );
    this.openHashGame();
    this.lookAgainForResults();
  }

  // A game whose result is still being verified (the api's `winner: null` until it has
  // played the match again) counts for nobody in tonight's score: while one is, and the
  // page is in the lobby, the games are asked for again every RESULT_LOOK_MS, at most
  // RESULT_LOOKS times, so the score catches up once it is verified.
  lookAgainForResults() {
    clearTimeout(this.resultTimer);
    const lines = this.pitchGames ?? [];
    // a newer game starts the count again
    const latest = Math.max(0, ...lines.map((l: Record<string, any>) => l.n));
    if (latest !== this.resultLatest) {
      this.resultLatest = latest;
      this.resultLooks = 0;
    }
    const pending = lines.some((l: Record<string, any>) => l.winner === null);
    if (!pending) {
      this.resultLooks = 0;
      return;
    }
    if ((this.resultLooks ?? 0) >= RESULT_LOOKS) return;
    this.resultLooks = (this.resultLooks ?? 0) + 1;
    this.resultTimer = setTimeout(() => {
      if (this.mode === "lobby") this.lookForReplay();
    }, RESULT_LOOK_MS);
  }

  // `/p/<code>#<n>`: game n's replay, once, on arriving (Jamie, 2026-12-04). A
  // later change of the fragment (a game's link opened on this page) does the same.
  openHashGame() {
    const n = gameInHash(location.hash);
    if (!n || this.hashGameDone === location.hash) return;
    if (this.mode !== "lobby" && !this.matchOver()) return;
    this.hashGameDone = location.hash;
    this.watchGame(n);
  }

  // A finished match on screen (its winner card): a game's link may open over it.
  matchOver() {
    return this.mode === "match" && this.game.need?.kind === "over";
  }

  // One game of the pitch, played again here: the last one from hand, any other read
  // from the api by its number. A game with no replay says so.
  async watchGame(n: number) {
    if (this.lastReplay?.n === n) return this.watch(this.lastReplay);
    const a = await askReplay({ ...this.apiOpts(), code: this.code, n });
    const r = replayFrom(a, (r) => this.keptCheck(r));
    if (this.mode !== "lobby" && this.mode !== "sealed" && !this.matchOver())
      return;
    if (r?.n === n) return this.watch(r);
    // past its 28 days (src/replay/window.ts): how it ended, and the sentence
    const gone = a?.expired === true && a.n === n;
    const close = this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: gone
        ? sentence`Game ${n}: ${expiredTitle(a.result)}`
        : sentence`No replay of game ${n}`,
      text: gone
        ? phrase(EXPIRED_REPLAY)
        : phrase("This pitch keeps no replay of that game."),
      actions: [
        [
          phrase("OK"),
          () => {
            close();
            if (this.matchOver()) {
              if (this.overSnap) this.adoptSnap(this.overSnap); // its winner card again
            } else this.lobby?.show();
          },
          "go",
        ],
      ],
      test: "no-game-replay",
    });
  }

  // An observer found no game on the pitch: no player connected, or the join refused
  // `no-pitch` (the pitch server keeps no pitch for the code: never used, or wiped after
  // 48 empty hours). Before it says so, it asks what the api keeps for the code (the
  // answer obtained before the join): a kept match, sealed (a shared match) or not (a
  // finished pitch since wiped), is shown as a finished match (showSealed); only a code
  // with nothing kept is "No game here".
  async nothingToWatch() {
    if (this.waitForOthers()) return;
    this.mode = "lobby";
    clearInterval(this.timer);
    clearInterval(this.aimTimer);
    const kept = this.keptBeforeJoin;
    if (this.mode !== "lobby") return;
    if (!kept?.replay && !kept?.expired) return this.noGame();
    this.note(kept.sealed ? "sealed-code" : "kept-code");
    this.room?.leave();
    this.lobby?.hide();
    return this.showSealed({ join: !kept.sealed });
  }

  // An observer found an empty pitch with nothing kept: it leaves, so the pitch keeps
  // no member, and says so.
  noGame() {
    clearInterval(this.timer);
    clearInterval(this.aimTimer);
    this.stopEmotes?.();
    this.mode = "gone";
    this.note("no-game");
    this.room.leave();
    this.lobby?.hide();
    this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: phrase("No game here"),
      text: phrase(
        "Nobody is playing on this pitch. Open games are listed on the home page.",
      ),
      actions: [
        [phrase("JOIN THIS PITCH"), () => this.joinPitch(), "go"],
        [phrase("HOME"), this.home],
      ],
      test: "no-game",
    });
  }

  // JOIN ANOTHER on a pitch that is not there: Join with a code over the card, to the
  // pitch it names (this address's other parts kept, as a test's overrides travel)
  joinAnother() {
    openJoinCode(document.getElementById("ui") ?? document.body, {
      go: (code: string) => {
        const u = new URL(location.href);
        u.pathname = `/p/${code}`;
        u.hash = "";
        u.searchParams.delete("observe");
        goTo(u.toString());
      },
    });
  }

  // ---------- the room's engine (docs/ENGINES.md "Playing together") ----------

  // What this browser announces while the room's engine is `engine` (null: not known):
  // since engine 3.0.3 { engine: "3.0.3+engines", engines, features: ["botNames"] }, so
  // every `me` (on join and each speak) says it takes bot names, with the whole version.
  announcement(engine: any) {
    return announce(this.carries, engine) ?? { engine: ENGINE };
  }

  // Say it to the room when it changed.
  speak(engine: any) {
    const room = this.room;
    if (!room) return;
    const a = this.announcement(engine);
    const me = room.me || {};
    if (
      me.engine === a.engine &&
      JSON.stringify(me.engines ?? null) ===
        JSON.stringify(a.engines ?? null) &&
      JSON.stringify(me.features ?? null) === JSON.stringify(a.features ?? null)
    )
      return;
    room.setMe(a);
    this.note("announce", a.engine);
  }

  // The room's engine, kept while the document, the members and the host are the same:
  // { engine, missing, unknown } for the next match (the host and the lineup's players,
  // this browser among them only when it plays or hosts), and `speak`, the engine this
  // browser announces, which counts it either way.
  roomEngine() {
    const r = this.room;
    const k = this.roomKey;
    if (
      k &&
      k.doc === r.doc &&
      k.members === r.members &&
      k.host === r.host &&
      k.you === r.you
    )
      return k.value;
    const mine = roomEngineFor(r.doc, r.members, r.host, r.you, this.carries);
    const counted = r.isHost() || !!sideOf(r.doc, r.you);
    const room = counted ? mine : roomEngineFor(r.doc, r.members, r.host);
    const value = { ...room, speak: mine.engine };
    this.roomKey = {
      doc: r.doc,
      members: r.members,
      host: r.host,
      you: r.you,
      value,
    };
    return value;
  }

  // In the lobby: announce the room's engine, fetch its bundle ahead of START, and say
  // what keeps the next match from starting when the players share no engine.
  lobbyEngine() {
    const r = this.room;
    if (!this.lobby || this.mode !== "lobby" || r.status !== "open") return;
    const e = this.roomEngine();
    // Announce the level before the engine. That way another host can use
    // this player's own level as soon as it sees the new announcement.
    this.game.useThrowEngine?.(e.speak);
    this.speak(e.speak);
    this.sayName();
    this.prefetch(e.engine);
    this.keepTogo(e.engine);
    const text = e.engine ? null : this.blockedText(e);
    this.lobby.setEngine(text);
    const key = text && JSON.stringify([e.missing, e.unknown]);
    if (key && key !== this.blockedKey) {
      this.note("engine-blocked", e.missing.length, e.unknown.length);
      // the players share no version: this tab may be the one left open across a
      // deploy, so it asks now rather than at its next ten minutes (src/net/freshness.ts)
      this.freshness?.check?.(true);
    }
    this.blockedKey = key;
  }

  // Whether the room's engine (or the one named) has the throw to go (engine 1.4).
  takesTogo(mm: any = undefined) {
    try {
      return (engineConstants(mm).MATCH_OPTIONS || []).some(
        ([k]: any[]) => k === "togo",
      );
    } catch {
      return false;
    }
  }

  // The host keeps the throw to go's setting in the document (engine 1.4): the engine's
  // own default is off, the game's is on, and a write by an engine before 1.4 (an
  // iPhone host before this one) drops it. Written once a document while the next
  // match's engine has it, nobody has started, and it is missing.
  keepTogo(mm: string | null | undefined) {
    const r = this.room;
    if (!r?.isHost() || !mm || !this.takesTogo(mm)) return;
    const doc = r.doc;
    if (!doc || doc.started || doc.settings?.togo) return;
    if (this.togoKept === doc) return;
    this.togoKept = doc;
    const saved = prefs.get("pitchOptions", {});
    const togo = this.togoOff || saved?.togo === "off" ? "off" : "on";
    this.write((d) =>
      d.settings?.togo
        ? null
        : setOptions(
            d,
            gameOptions({ togo }, sceneId(optionsOf(d, mm).scene), mm),
            mm,
          ),
    );
  }

  // Load a carried engine before it is needed (the room's, ahead of START).
  prefetch(mm: string | null | undefined) {
    const reg = this.engines;
    if (!mm || !reg?.has(mm) || reg.loaded(mm) || this.prefetching === mm)
      return;
    this.prefetching = mm;
    reg.loadEngine(mm).then(
      () => {
        this.prefetching = null;
        // the lobby's rows are the room engine's: drawn again now it is in
        this.renderLobby();
      },
      (err: any) => {
        this.prefetching = null;
        this.note("prefetch", mm, String(err?.message || err));
      },
    );
  }

  // The engine a match on major.minor `mm` is played with here: null when the page does
  // not carry it. A promise while it loads.
  async engineOf(mm: string | null | undefined) {
    const reg = this.engines;
    if (!reg?.newest) return mm === ENGINE ? this.newestEngine : null;
    if (!reg.has(mm)) return null;
    return reg.loaded(mm) ?? (await reg.loadEngine(mm));
  }

  // The lobby's words when no engine is carried by the host and every player: who stands
  // in the way and what to do, in a player's words. The site plays the newest engine
  // and the live older ones (docs/ENGINES.md), so a player on an engine older than all
  // of them is told to update, and this page, when it is the older one, to reload. No
  // version numbers: "the newest" says what to get.
  blockedText(e: Record<string, any>) {
    const r = this.room;
    const byId = new Map<any, any>(
      r.members.map((m: Record<string, any>) => [m.id, m]),
    );
    const carriedOf = (id: string) =>
      id === r.you ? this.carries : carriedBy(byId.get(id)?.me);
    const missing = [...new Set([...e.missing, ...e.unknown])];
    const mine = this.carries[0];
    const lines: any[] = [];
    if (missing.includes(r.you))
      lines.push(
        phrase(
          "This pitch needs the newest version of the game. Reload the page to update.",
        ),
      );
    const older: any[] = [];
    const newer: any[] = [];
    for (const id of missing) {
      if (id === r.you) continue;
      const list = carriedOf(id);
      if (list.length && compareEngines(list[0], mine) > 0) newer.push(id);
      else older.push(id);
    }
    const who = (ids: string[]) =>
      namesLine(ids.map((id: any) => this.nameOf(id)));
    const has = (ids: string[]) => (ids.length > 1 ? "have" : "has");
    // kindly (docs/VERSIONS.md "What a pitch says"): the host hears who, everyone else
    // that a player needs to update
    if (older.length)
      lines.push(
        r.isHost()
          ? UPDATE_WORDS.host(older.map((id) => this.nameOf(id)))
          : UPDATE_WORDS.someone(older.length),
      );
    if (newer.length && !missing.includes(r.you))
      lines.push(
        sentence`${who(newer)} ${has(newer)} a newer version of the game than this page. Reload the page to update, or ${who(newer)} can watch.`,
      );
    return lines.join(" ") || null;
  }

  // A refused version can only be watched if its snapshot was readable.
  showVersion(p: Record<string, any>, after: any = null) {
    const v = versionNotice(p.engine, p.match, p.why, !p.unreadable);
    this.note("engine", p.why, p.match ?? null);
    const close = this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: v.title,
      text: v.text,
      actions: [
        ...(v.reload ? [[phrase("RELOAD"), reload, "go"]] : []),
        p.unreadable
          ? [phrase("HOME"), this.home, v.reload ? "" : "go"]
          : [
              phrase("WATCH"),
              () => {
                close();
                after?.();
              },
              v.reload ? "" : "go",
            ],
      ],
      test: "engine-differs",
    });
  }

  // The host forgets members who left the room for good, between matches.
  pruneLater() {
    clearTimeout(this.pruneTimer);
    this.pruneTimer = setTimeout(() => {
      if (!this.room.isHost() || this.mode !== "lobby") return;
      const ids = this.room.members.map((m: Record<string, any>) => m.id);
      this.write((d) => pruneTeams(d, ids));
    }, 300);
  }

  // START (the host): the match is made here, on the room's engine, then committed. The
  // write checks the room's engine and the lineup again on the document it goes on: a
  // member who joined, left or changed seat meanwhile changes them, and START begins
  // again from there (a few times at most).
  async start(tries = 0): Promise<any> {
    const room = this.room;
    if (!room.isHost() || this.mode !== "lobby" || this.starting) return;
    const doc = room.doc;
    // every name the match takes passes the check here first, so an honest host never
    // starts a match the pitch server would refuse (docs/MULTIPLAYER.md "Names")
    const e = this.roomEngine();
    // the seats with no kept name are named by the lineup (engine 3.0.3), on the
    // match's engine, from every member on the pitch
    this.game.useThrowEngine?.(e.speak);
    // setMe has already updated our presence. Its broadcast can still be
    // in flight when the host presses START or requests a rematch.
    const players = room.members.map((m: Record<string, any>) =>
      m.id === room.you ? { ...m, me: { ...m.me, throw: room.me?.throw } } : m,
    );
    let lu: any = this.checkedLineup(lineup(doc, players, e.engine));
    if (!lu) {
      this.lobby.say(phrase("Nobody is on a team yet."));
      return;
    }
    if (!e.engine) {
      this.note("start-refused", e.missing.length, e.unknown.length);
      this.lobbyEngine();
      return;
    }
    const mm = e.engine;
    // the room's engine first: startCheck is that engine's own call, and an older one
    // answers only once it has loaded (the lobby's prefetch may not be done, or failed)
    let engine: any = null;
    this.starting = true;
    try {
      engine = await this.engineOf(mm);
    } catch (err) {
      this.note("engine-failed", mm, String(err?.message || err));
    } finally {
      this.starting = false;
    }
    if (!engine) {
      this.lobby.say(
        phrase(
          "This match's version of Throwing Wood didn't load. Reload the page to try again.",
        ),
      );
      return;
    }
    if (!room.isHost() || this.mode !== "lobby") return;
    // the room moved while the engine loaded: from the top
    if (room.doc !== doc) return tries < 3 ? this.start(tries + 1) : undefined;
    // a match on an engine without the themed words (1.13) takes every name in classic
    // words, whatever a member last sent (src/net/pitch-names.ts)
    if (!themedEngine(mm)) lu = this.classicLineup(lu);
    // an engine before 3.0 takes no typed name: its stand-in
    else lu = lineupFor(lu, mm, this.names);
    const ok = startCheck(
      lu.players,
      speakAs(room.members, mm),
      room.you,
      mm,
      doc,
    );
    if (!ok.ok && ok.why) {
      // the lineup itself (engine 0.17): no person plays, a team over six, a seat's
      // level; the engine's own sentence
      this.lobby.say(ok.text);
      this.note("start-refused", ok.why);
      return;
    }
    if (!ok.ok) {
      const who = [...ok.differ, ...ok.unknown].map((id) => this.nameOf(id));
      this.lobby.say(UPDATE_WORDS.host(who));
      this.note("start-refused", ok.differ.length, ok.unknown.length);
      return;
    }
    const now = new Date();
    const opts = matchOptions(
      doc,
      lu,
      {
        seed: Math.floor(Math.random() * 2 ** 31),
        start: startStamp(now),
      },
      mm,
    );
    this.matchSetup(opts);
    // the blind throw to go (engine 1.5.0): the match's engine has it, so every player
    // has it (mayPlay), and the option is in the start, so every member's engine plays
    // commit and reveal. An older match engine plays the open form.
    if (opts.togo && pitchFeatures(mm).togoBlind) opts.togoBlind = true;
    // where the pitch plays the match, both throw at once on its count, and it keeps each
    // baton until both are in: nothing to seal (src/game/togo-count.ts)
    if (compareMinor(mm, SERVED_FROM) >= 0) {
      delete opts.togoBlind;
      opts.togoTogether = true;
    }
    // a side of several plays under the team name the host picked in the lobby (or
    // one rolled now); a side of one under its player's name (matchOptions)
    for (const s of ["A", "B"]) {
      const t = opts.teams?.[s];
      if (!t || lu.cpu === s || (lu.players[s] ?? []).length < 2) continue;
      const picked = doc?.teamNames?.[s];
      const name = this.names.valid("team", picked).ok
        ? picked
        : this.names.roll("team").text;
      t.name = themedEngine(mm) ? name : this.names.classic("team", name);
    }
    const n = lobbyOf(doc).n + 1;
    this.match = { players: lu.players, cpu: lu.cpu };
    this.matchMm = mm;
    this.refused = null;
    // until the pitch answers: it plays every match it has the engine for, and then the
    // computers' throws are not this page's
    this.served = !!mm && compareMinor(mm, SERVED_FROM) >= 0;
    this.clearOutOfStep();
    this.game.forgetBlind?.();
    this.local = { n, seq: 0 };
    this.mode = "match";
    this.lobby.hide();
    this.game.useEngine(engine);
    this.control = this.controlHere();
    this.game.seat = this.seatFor(this.control);
    this.game.newMatch(opts);
    const { snap, hash } = this.game.engine.snapshotWithHash();
    this.speak(mm);
    this.note("start-on", mm);
    // The document gets the match's header (who plays, the computer, the host, the
    // engine) and its number; the snapshot, the hash and `meta` (what a replay needs
    // besides the log) go beside it in the start (PROTOCOL.md `start`), never in it.
    const full = startMatch(
      doc,
      {
        snap,
        hash,
        players: lu.players,
        cpu: lu.cpu,
        host: room.you,
        setup: opts,
        members: speakAs(room.members, mm),
      },
      mm,
    );
    if (!full) {
      this.mode = "lobby";
      this.toLobby();
      this.lobby.say(phrase("The match couldn't start. Try again."));
      return;
    }
    const fm = full.match;
    const header = {
      ...full,
      match: {
        n: fm.n,
        players: fm.players,
        cpu: fm.cpu ?? null,
        host: fm.host,
        engine: fm.engine,
      },
    };
    // `engine` is the match's major.minor (what picks the engine to replay it on);
    // `version` the full one it was started on, for the records (the old rider's `e`).
    const meta = {
      v: 1,
      setup: fm.setup,
      engine: fm.engine,
      version: engine.version ?? null,
      players: fm.players,
      cpu: fm.cpu ?? null,
    };
    this.match = header.match;
    // the host gets no `start` frame of its own (onStart): its faces are taken here
    this.takeFaces(header.match);
    this.newLog(n, hash, meta);
    const lanes = this.lanesFor();
    let r: any = null;
    let why: any = null;
    let said = "";
    try {
      r = await room.start({ doc: header, n, h: hash, snap, meta, lanes });
    } catch (err) {
      why = err.code;
      said = startRefused(err);
      this.note("start", why);
    }
    // a race whose racer had just gone, an option newer than this page, or a player whose
    // account has the mode no more (PROTOCOL.md section 4e): it stays in the lobby, and
    // the last two say why
    if (!r && ["away", "options", "variant"].includes(why)) {
      if (this.mode === "match" && this.local.n === n) this.toLobby();
      if (why !== "away" && !this.startStopped(why)) this.lobby.say(said);
      return;
    }
    if (!r) {
      // someone wrote first (a member joined or changed side): from the top on the
      // newer document, a few times at most
      this.note("start-lost", tries + 1);
      if (this.mode === "match" && this.local.n === n) this.toLobby();
      if (tries < 3 && room.doc && !lobbyOf(room.doc).started)
        return this.start(tries + 1);
      // refused every time, or never written: said, so START never does nothing. With no
      // answer at all it may have begun, and the pitch's news tells
      if (this.mode === "lobby" && !["closed", "uncertain"].includes(why))
        this.lobby.say(phrase("The match couldn't start. Try again."));
      room.resync();
      return;
    }
    if (this.mode === "match" && this.local.n === n)
      this.takeServed(!!r.served);
    if (lanes) this.lanesAnswered(n, r.lanes ?? null);
    // the host's own start is not entered from the pitch's news: counted here
    if (this.mode === "match" && this.local.n === n)
      this.countMatch({ n, fresh: true }, mm);
    if (this.mode === "match") this.afterEnter();
  }

  // PLAY AGAIN or NEXT GAME (any player, engine 1.13.1): back to the lobby with the
  // same teams and this match's winner, counted in a series, and `again`, which the
  // host's browser answers by starting the next match (startAgain). LOBBY (`again`
  // false): back to the lobby to change teams or options. `win` is the side this
  // browser's own engine saw win.
  rematch(again = true) {
    this.result = null;
    this.moment?.close?.(true);
    const win = this.game?.need?.kind === "over" ? this.winSide() : null;
    // the match it was pressed on: tried again after another's press, it never ends the
    // next one
    const n = this.local.n;
    this.write((d) => backToLobby(d, n, win, again));
  }

  // The side that won the match on screen ("A" or "B"), or null.
  winSide() {
    const s = this.game?.need?.winner?.winner;
    return s === "A" || s === "B" ? s : null;
  }

  // The host, between matches: PLAY AGAIN asked (the document's `again`) is answered
  // with START, once a match number, so a start the engine refuses (a player on another
  // version) is said once and left to the host's START.
  // It waits for a player who has gone: everybody's lobby says who for, and it starts by
  // itself once they are back. The host may press START sooner, or change the teams, which
  // leaves the next match to START too.
  startAgain() {
    const r = this.room;
    if (this.mode !== "lobby" || r?.status !== "open" || this.starting) return;
    const l = r.doc?.again ? lobbyOf(r.doc) : null;
    const asked = !!l?.again && this.againFor !== l.n;
    const gone = asked ? this.seatsAway() : [];
    this.sayWaiting(gone.length ? AGAIN_WAITS(this.nameOf(gone[0])) : "");
    if (!asked || !r.isHost()) return;
    const teams = JSON.stringify(l.teams);
    if (gone.length) {
      if (this.againWait?.n !== l.n) this.againWait = { n: l.n, teams };
      return;
    }
    const wait = this.againWait;
    this.againWait = null;
    if (wait?.n === l.n && wait.teams !== teams) {
      this.againFor = l.n;
      return;
    }
    this.againFor = l.n;
    this.note("again", l.n);
    this.start();
  }

  // The people with a place on a team who are not connected, by id (a computer's seat is
  // never away).
  seatsAway() {
    const { teams } = lobbyOf(this.room?.doc);
    const here = new Set(
      (this.room?.members ?? [])
        .filter((m: { connected: boolean; id: string }) => m.connected)
        .map((m: { connected: boolean; id: string }) => m.id),
    );
    return [...teams.A, ...teams.B].filter(
      (id) => !id.startsWith("cpu:") && !here.has(id),
    );
  }

  // The lobby's line while PLAY AGAIN waits, and off again; another line is left alone.
  sayWaiting(text: string) {
    const was = this.waitingSaid ?? "";
    if (text === was) return;
    this.waitingSaid = text;
    // (a watcher's card does not say what it shows)
    if (text || (this.lobby.noteText ?? was) === was) this.lobby.say(text);
  }

  // The signed-in player's badges before match n, asked before verification can count
  // it: at its start, or on the way back into it (a page loaded again part way through).
  // Asked only at the end, a level this match earned could look like one held already.
  takeBadgeStart(n: number) {
    this.badgeStart =
      this.badges &&
      !this.observe &&
      profileId() &&
      !this.kidHere() &&
      engineHasBadges(this.matchMm)
        ? { n, owner: profileId(), self: momentSelf(this.badges.api, true) }
        : null;
  }

  // A new match's log, kept here so its replay can be watched at its end without asking
  // the api; null when this browser has not seen every action.
  newLog(n: number, h0: any, meta: any, _lanes?: any) {
    if (this.result?.n !== n) this.result = null;
    this.refusedWait = false;
    this.forgetRace();
    this.takeBadgeStart(n);
    // a new match: the last one's badge moment, if still up, goes (no winner card after)
    this.moment?.close?.(true);
    this.acts = [];
    this.emotesHere = [];
    this.actAt = Date.now();
    this.h0 = h0;
    this.meta = meta;
    if (this.game) this.game.resignNext = null;
    this.head = { seq: 0, h: h0 };
    this.overSnap = null;
    this.local = { n, seq: 0 };
  }

  // ---------- the match ----------

  // Who acts now, for the seats (src/net/seats.ts): one object while the match, the
  // host and the members are the same, so the seats' answers are kept between changes
  // and the render loop never crosses to the engine for them.
  ctx() {
    const r = this.room;
    const members = r?.members || [];
    const host = r?.host;
    const k = this.ctxKey;
    if (k && k.members === members && k.host === host && k.match === this.match)
      return k.ctx;
    const ctx = {
      players: this.match?.players || NO_PLAYERS,
      cpu: this.match?.cpu ?? null,
      host,
      connected: members
        .filter((m: { connected: boolean; id: string }) => m.connected)
        .map((m: { connected: boolean; id: string }) => m.id),
    };
    this.ctxKey = { members, host, match: this.match, ctx };
    return ctx;
  }

  // The pitch's answer to a start: whether it plays the match itself (PROTOCOL.md 5c).
  // If it does not, this page is the host as ever, the computer's throws its own.
  takeServed(served: boolean) {
    if (this.served === served) return;
    this.served = served;
    this.control = this.controlHere();
    this.game.setSeat(this.seatFor(this.control));
    if (this.control?.cpu && this.game.need?.cpu)
      this.game.adopt(this.game.engine.snapshot());
  }

  // This browser's control: none while its engine may not play this match (mayPlay).
  controlHere(n: any = this.game?.need) {
    // a throw to go's need says whose baton this browser throws (engine 1.4)
    return this.refused || this.observe || this.outOfStep || this.rebuildWait
      ? NO_CONTROL
      : this.controlOf(n?.kind === "togo" ? n : null);
  }

  // (a computer in a match the pitch plays is the pitch's, whoever is host)
  controlOf(togo: any) {
    const c = controlFor(this.ctx(), this.you, togo);
    return this.served && c.cpu ? { ...c, cpu: false } : c;
  }

  seatFor(control: Record<string, any>) {
    // a race's lanes are its racers': a member with none (a watcher who became host)
    // throws for no lane, and still runs the computer's lanes as host (Race:setControl
    // would give it the first person's lane its sides name)
    const racer =
      !this.game?.racing || playingSide(this.ctx(), this.you) != null;
    return {
      sides: racer ? control.sides : [],
      cpu: control.cpu,
      // (whatever is on the pitch now: a race's seat is made before the race is)
      ...(this.served ? { served: true } : {}),
      // this member, for a race: its lane is the seat whose key this is (docs/MODES.md)
      me: this.you,
      ...(Array.isArray(control.togo) ? { togo: control.togo } : {}),
      mayAct: (need: Need) =>
        this.mode === "match" &&
        !this.refused &&
        !this.observe &&
        !this.outOfStep &&
        !this.rebuildWait &&
        !this.refusedWait &&
        // a race names the lane it asks of: only ever this member's own
        (need?.lane
          ? !!need.local && !need.cpu
          : mayAct(need, this.ctx(), this.you)),
    };
  }

  // The seat for a throw to go the game is about to enter, or null when it stands: a host
  // may stand in for both sides, so without the need's own `togo` its baton would go in
  // for a side that is away until the next refreshSeat.
  seatForNeed(need: Need) {
    if (this.mode !== "match" || need?.kind !== "togo") return null;
    const c = this.controlHere(need);
    if (sameControl(c, this.control)) return null;
    this.control = c;
    return this.seatFor(c);
  }

  // Seats are recomputed when members or the host change, and on the
  // controller's clock; never in the middle of a playback.
  refreshSeat() {
    const game = this.game;
    // never in the middle of a playback or a watched raise (src/game/lift.ts)
    if (this.mode !== "match" || game.phase === "play" || game.phase === "lift")
      return;
    const c = this.controlHere();
    game.localSide = this.sideHere();
    this.syncView();
    if (!sameControl(c, this.control)) {
      const gotCpu = c.cpu && !this.control?.cpu;
      this.control = c;
      game.setSeat(this.seatFor(c));
      // the new host takes over a computer's throw the old host was holding
      if (gotCpu && game.need?.cpu && !this.busy())
        game.adopt(game.engine.snapshot());
      return;
    }
    // a raise or punishment kubb that has become (or stopped being) ours
    if (["wait", "raise", "punish"].includes(game.phase)) {
      const may = game.mayAct();
      if (may !== (game.phase !== "wait")) game.enter(game.engine.view());
    }
  }

  busy() {
    return this.pending > 0 || this.queue.length > 0;
  }

  // An action taken here: committed at once (PROTOCOL.md `act`: the action, the hash
  // and snapshot after it), and play goes on without waiting for the answer. The pitch
  // client sends it again after a reconnect until the pitch answers; a refusal (someone
  // else was first) brings the whole pitch back (onRefused).
  // A pitch in lanes has its own (src/modes/pitch.ts): whether a lane's person has gone, and
  // what the watchers' faces go beneath.
  laneAway(_lane: string) {
    return false;
  }
  watchersUnder(): { x: number; y: number; height: number } | null {
    return null;
  }

  onAction(
    action: Record<string, any>,
    snap?: string | null,
    hash?: string | null,
  ) {
    // a race's own action made while a rebuild is awaited (a sliced throw completing in
    // it, Game.adopt): taken again over the pitch's state with any refused (retryRace)
    if (
      this.game.racing &&
      this.mode === "match" &&
      (this.rebuildWait || this.refusedWait) &&
      !this.refused &&
      !this.observe &&
      !this.outOfStep
    ) {
      (this.raceRetry ??= []).push({
        n: this.local.n,
        seq: Infinity,
        a: action,
      });
      return;
    }
    if (
      this.mode !== "match" ||
      this.refused ||
      this.observe ||
      this.outOfStep ||
      this.rebuildWait ||
      snap == null
    )
      return;
    // after a refused one (a throw being worked out as it came): on the same state the
    // pitch does not have, so never sent either
    if (this.refusedWait) return this.note("unsent", action?.type);
    // made on a state others have gone on from (their actions still wait here): never
    // sent, as the pitch would take it for the one after them. The pitch's state again,
    // as for one it refused.
    if (this.queue.length && !this.game.racing) {
      this.note("behind", action?.type, this.queue.length);
      this.onRefused({ seq: this.local.seq, why: "behind" });
      return;
    }
    const engine = this.game.engine;
    const wireSnap = this.wireSnap(snap);
    const n = this.local.n;
    const seq = this.local.seq + 1;
    this.local.seq = seq;
    this.head = { seq, h: hash };
    this.acts?.push({ a: action, h: hash, ts: Date.now() });
    this.actAt = Date.now();
    let over = false;
    try {
      over = engine.need()?.kind === "over";
    } catch {
      // no need to read: not the end
    }
    if (over) this.overSnap = snap;
    this.room.act({
      n,
      seq,
      a: action,
      h: hash,
      snap: wireSnap,
      over,
      ...(this.claiming ? { claim: true } : {}),
    });
    this.note("commit", seq);
    // a race's own actions until the pitch takes them: one refused for its seq is
    // applied again after the other lane's, unchanged (lanes commute; retryRace)
    if (this.game.racing) (this.raceSent ??= []).push({ n, seq, a: action });
    // a baton to go is kept until the pitch takes it: both sides release at once, so
    // the other's may take this seq first (onRefused)
    if (action?.type === "togo") this.togoSent = { n, seq, a: action };
  }

  // The count of a throw to go both sides make at once, in a match the pitch plays, on
  // this page's clock; null in any other (Game.togo).
  togoClock() {
    if (this.mode !== "match" || !this.served) return null;
    const { match } = this.room;
    const t = match?.n === this.local.n ? match.togo : null;
    if (!t) return { round: null, at: null, held: [] };
    const at =
      t.at === null ? null : performance.now() + t.at - this.room.serverNow();
    return { ...t, at };
  }

  // This side's baton in it, or its miss: to the pitch alone, which sends it back with the
  // other side's. Nothing is played here before that. Whether it went.
  sendTogo(a: any) {
    if (!this.togoClock()) return false;
    const { n, seq } = this.local;
    this.room.act({ n, seq: seq + 1, a, unplayed: true });
    this.note("togo", a.type, a.side);
    return true;
  }

  // A snapshot as the pitch takes it: compact where whole it is too large.
  wireSnap(snap: string) {
    const engine = this.game.engine;
    const limit = this.room.limits?.snapBytes ?? SNAPSHOT_BYTES;
    return engine.has?.("snapshotTransfer") &&
      utf8.encode(snap).byteLength > limit
      ? engine.snapshotTransfer(snap)
      : snap;
  }

  onOk({
    seq,
    dup,
    served,
    was,
    own,
    h,
  }: {
    seq?: any;
    dup?: any;
    served?: boolean;
    was?: any;
    own?: any;
    h?: any;
  }) {
    this.note("ok", seq, dup ? "dup" : "");
    // a match the pitch plays: ours went in after somebody else's (a resignation and a
    // baton to go are taken wherever they come), or came out otherwise there. The pitch's
    // is the match.
    if (served && (was !== seq || (h != null && own != null && h !== own))) {
      this.note("differs", was, seq);
      this.room.resync();
    }
    if (this.raceSent)
      this.raceSent = this.raceSent.filter(
        (x: Record<string, any>) => x.seq > seq,
      );
    this.watchTogo(); // a resignation made here counts once the pitch has it
  }

  // This player's resignation was not taken and the match goes on: said over the pitch for
  // a moment, or the menu's RESIGN looks as if it did nothing. (A match already over, or
  // another one by now, has nothing to say.)
  resignRefused({ n, why, a }: { n?: any; why?: any; a?: any }) {
    if (a?.type !== "resign" || n !== this.local?.n) return;
    if (["over", "match", "no-match"].includes(why)) return;
    this.resignNoteUntil = Date.now() + RESIGN_NOTE_MS;
    this.renderNet();
    setTimeout(() => this.renderNet(), RESIGN_NOTE_MS + 50);
  }

  // Someone else committed this seq first: their action is on its way, or already here;
  // the whole pitch is asked for and its snapshot taken (onState).
  onRefused({ n, seq, why }: { n?: any; seq?: any; why?: any }) {
    this.note("refused", seq, why);
    this.queue.length = 0;
    if (this.mode === "match" && (n ?? this.local.n) === this.local.n)
      this.refusedWait = true;
    // our baton to go lost the race for its seq to the other side's: it is thrown
    // again here once the pitch's state is in (retryTogo), not lost
    const t = this.togoSent;
    if (t && t.n === this.local.n && seq <= t.seq) this.togoRetry = t;
    this.game.togo?.sent.clear(); // (one the pitch did not take is thrown again)
    this.togoSent = null;
    // a race's own actions from this seq on wait for the pitch's state (retryRace); one
    // refused because the race is over is dropped there (the engine refuses it too)
    const mine = (this.raceSent ?? []).filter(
      (x: Record<string, any>) => x.n === this.local.n && x.seq >= seq,
    );
    if (mine.length) {
      const have = new Set(
        (this.raceRetry ?? []).map((x: Record<string, any>) => x.seq),
      );
      this.raceRetry = [
        ...(this.raceRetry ?? []),
        ...mine.filter((x: Record<string, any>) => !have.has(x.seq)),
      ].sort((x, y) => x.seq - y.seq);
      this.raceSent = this.raceSent.filter(
        (x: Record<string, any>) => x.seq < seq,
      );
    }
    this.room.resync();
  }

  // A race's own actions kept for a refusal, and their retry: gone with the match they
  // were for (a new match, an out of step one, this page leaving the pitch).
  forgetRace() {
    clearTimeout(this.raceRetryTimer);
    this.raceRetryTimer = null;
    this.raceSent = null;
    this.raceRetry = null;
  }

  // After the pitch's state is taken: a race's own actions the pitch refused, applied
  // again in order after what it holds, each committed as the next action.
  retryRace(soon = false) {
    const list = this.raceRetry;
    if (!list?.length) return;
    if (this.mode !== "match" || this.outOfStep) {
      this.raceRetry = null;
      return;
    }
    // a rebuild still being made: once it is in
    if (this.rebuilding || this.rebuildWait) {
      clearTimeout(this.raceRetryTimer);
      this.raceRetryTimer = setTimeout(() => this.retryRace(), 50);
      return;
    }
    // a sliced rebuild ends inside its own job's last slice: as soon as that returns,
    // before the next frame, so the aim the adopt opened takes no swing first
    if (this.game.engine.job) {
      if (!soon) queueMicrotask(() => this.retryRace(true));
      else {
        clearTimeout(this.raceRetryTimer);
        this.raceRetryTimer = setTimeout(() => this.retryRace(), 16);
      }
      return;
    }
    this.raceRetry = null;
    // the seat the refusal took (controlHere is empty while refused or rebuilding) is
    // this member's again before its actions go in: refreshSeat waits out a playback,
    // and the throw the pitch refused may have been in flight here
    const c = this.controlHere();
    if (!sameControl(c, this.control)) {
      this.control = c;
      this.game.seat = this.seatFor(c);
      this.game.engine.setControl(this.game.seat);
    }
    for (const x of list) {
      if (x.n !== this.local.n) continue;
      const r = this.game.reapplyRace(x.a);
      this.note(
        phrase("race again"),
        x.a?.type,
        r?.ok === false ? r.why : "ok",
      );
    }
  }

  // After the pitch's state is taken: the baton to go the pitch refused, applied again
  // and committed as the next action, while the match still owes it.
  retryTogo() {
    const t = this.togoRetry;
    if (!t) return;
    this.togoRetry = null;
    if (this.mode !== "match" || this.local.n !== t.n) return;
    if (this.game.reapplyTogo(t.a)) this.note("togo again", t.a.side);
  }

  // ---------- the pitch's news ----------

  // `joined` (every connect) and `state` (a resync): the lobby document and the match
  // as the pitch holds them. A whole match (`full`) comes with the snapshot at its head;
  // a resume only with the header, its missed actions following as `acts`.
  onState({ doc, match }: { doc?: any; match?: any }) {
    if (this.mode === "gone" || this.mode === "sealed") return;
    if (this.followGame(doc)) return;
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true; // looked at again when the replay ends or the engine is in
      return;
    }
    const started = !!doc?.started && !!doc?.match && !!match;
    if (!started) {
      if (this.mode === "match") this.toLobby();
      this.onMembers();
      this.renderLobby();
      return;
    }
    // A reconnect can send the full head again. No session was adopted
    // for this match, so there is nothing here to compare to its hash.
    if (this.refused?.unreadable && this.local.n === match.n)
      return this.onMembers();
    if (match.full) {
      const m = { ...doc.match, ...match, hash: match.h, snap: match.snap };
      if (this.mode === "match" && this.local.n === match.n) {
        // the same match: in step unless the head moved past this browser, or its hash
        // is not the head's. This browser's own actions not answered yet (the pitch
        // client sends them again now) may stand between the head and here: then here
        // is the head with them played, and nothing is taken.
        // (the hash first: asking for it ends a throw still being computed, which is then
        // one of this browser's own)
        let hash: any = null;
        try {
          hash = this.game.engine.hash().hash;
        } catch {}
        const own = this.ownAhead(match);
        const behind = this.local.seq !== match.seq + own.length;
        const redo = this.refusedWait;
        this.refusedWait = false;
        const differs =
          redo || hash === null || hash !== (own.at(-1)?.h ?? match.h);
        if (this.outOfStep) {
          // out of step: the match stays where it last agreed (a new match clears it)
        } else if (this.trusted()) {
          // engine 1.5.0: a head is never taken on trust. pitch.decide with verify says
          // "rebuild" where it said "adopt"; "same" with another hash is made again too
          const d = decide(
            { n: this.local.n, seq: this.local.seq - own.length },
            {
              started: true,
              match: { n: match.n, seq: match.seq, snap: match.snap ?? "" },
            },
            null,
            false,
            { verify: true },
          );
          if (d.kind !== "same" || differs) {
            this.note(
              "rebuild",
              match.seq,
              d.kind,
              d.why ?? (differs ? "hash" : ""),
            );
            this.rebuildMatch(m);
          }
        } else if (behind || differs) {
          this.note("adopt", match.seq, behind ? "behind" : "hash");
          this.adoptMatch(m);
        }
      } else {
        // joined or reloaded mid-match: the faces of the players here now (a resync of
        // the same match keeps the ones taken before)
        this.takeFaces(m);
        this.enterMatch(m);
      }
    } else if (this.mode !== "match" || this.local.n !== match.n) {
      // a resume of a match this page is not in (it cannot be, but be safe)
      this.room.resync();
    }
    this.retryTogo();
    this.retryRace();
    this.onMembers();
  }

  // This browser's actions after the head `match` that the pitch has not answered, as
  // { seq, h }, when they follow on from it one by one; [] otherwise.
  ownAhead(match: { n: number; seq: number }) {
    const out: any[] = [];
    let seq = match.seq;
    const mine = (this.room.pending ?? [])
      .filter((p: Record<string, any>) => p.n === match.n && p.seq > match.seq)
      .sort((x: Record<string, any>, y: Record<string, any>) => x.seq - y.seq);
    for (const p of mine) {
      if (p.seq !== seq + 1) return [];
      seq = p.seq;
      out.push({ seq: p.seq, h: p.h ?? p.msg?.h });
    }
    return out;
  }

  // A lobby write (ours or anyone's). A rematch takes the pitch back to the lobby; a
  // new match comes as its own `start`.
  onDoc({ doc }: { doc?: any }) {
    if (this.mode === "gone" || this.mode === "sealed") return;
    if (this.followGame(doc)) return;
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true;
      return;
    }
    if (!doc?.started && this.mode === "match") this.toLobby();
    this.renderLobby();
  }

  // The host started a match.
  // A start refused for good (`why`): true when the pitch has said so itself (a mode's).
  startStopped(_why?: any): any {
    return false;
  }

  onStart({
    doc,
    n,
    h,
    snap,
    meta,
    lanes,
    served,
  }: {
    doc?: any;
    n?: any;
    h?: any;
    snap?: any;
    meta?: any;
    lanes?: any;
    served?: boolean;
  }) {
    if (this.mode === "gone" || this.mode === "sealed") return;
    if (this.followGame(doc)) return;
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true;
      return;
    }
    // A fresh start has no commitments yet. Clear the last match's sealed
    // batons before newLog sets local.n, or enterMatch sees the same number
    // and the guest silently plays its previous opening again.
    this.game.forgetBlind?.();
    this.newLog(n, h, meta, lanes && Object.keys(lanes));
    this.takeFaces(doc.match);
    // READY is for one game: off again as it starts
    if (this.room?.me?.ready) this.room.setMe({ ready: null });
    this.enterMatch({
      ...doc.match,
      n,
      seq: 0,
      hash: h,
      snap,
      over: false,
      fresh: true,
      served,
    });
  }

  // Actions others committed, in order. Each must be the next after this browser's;
  // a gap (something missed) asks for the whole pitch.
  onActs(acts: Record<string, any>[]) {
    // Never feed another engine's actions to the practice session behind
    // an update notice. A different match or the lobby clears the refusal.
    if (this.refused?.unreadable) return;
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true;
      return;
    }
    // a rebuild being computed in slices (engine 1.7.0): what comes in meanwhile is held
    // as it came and taken once the rebuilt head is this browser's (rebuildMatch), so its
    // sequence and log follow on from that head
    if (this.rebuilding && this.game.engine.job) {
      this.rebuilding.held.push(...acts);
      return;
    }
    if (this.rebuilding) this.rebuildDropped();
    // out of step, nothing more is played; waiting for a head's log, what comes after
    // the head is in the next state (the pitch sends the log before any later frame)
    if (this.mode !== "match" || this.outOfStep || this.rebuildWait) return;
    // a race's own throw still being computed (Game.raceLanded) goes out first, made and
    // sent on the sequence it was thrown on: finished inside the loop below, it would go
    // with the next number and a hash that lacks what came in, which the pitch would take
    // and no member's rebuild could make again
    if (this.game.racing && this.game.engine.job && this.game.raceSlicedActs)
      this.game.engine.finish();
    const now = Date.now();
    for (const a of acts) {
      if (a.n !== this.local.n || a.seq <= this.local.seq) continue;
      if (a.seq !== this.local.seq + 1) {
        this.note("gap", this.local.seq, a.seq);
        this.queue.length = 0;
        this.room.resync();
        return;
      }
      this.local.seq = a.seq;
      this.head = { seq: a.seq, h: a.h };
      this.acts?.push({ a: a.a, h: a.h, ts: a.ts });
      this.actAt = Date.now();
      // a throw is drawn after its aim has played out on this screen (src/net/aim.ts)
      // (a race shows no other lane's aim: its throw counts at once)
      const due =
        now +
        (a.a?.type === "throw" && !this.game.racing
          ? this.aimIn.holdFor(a.ts, now)
          : 0);
      this.queue.push({
        seq: a.seq,
        action: a.a,
        hash: a.h,
        due,
        over: a.over,
        // who sent it, and the host as of its frame (every host of the match for one
        // replayed in a resume): engine 1.5's applyFrom
        from: a.from ?? null,
        host: a.host ?? null,
        hosts: a.hosts ?? null,
      });
    }
    this.drain();
  }

  // Play the queued actions, one playback at a time; each must end on the committed
  // hash, or the whole pitch is asked for (its snapshot is the head's). Held, like a
  // playback, while a raise is watched (`lift`, src/game/lift.ts): the Game would only
  // queue the action and answer nothing; the raise's own end drains again (onNeed), and
  // what waits here hurries the watched raise (game.backlog).
  drain() {
    const game = this.game;
    game.backlog ??= () => this.queue.length;
    game.onReleased ??= () => this.drain();
    // a head waiting for its log to be made again, or a match out of step: nothing is
    // applied (rebuildMatch drains once it is in step)
    // (a rebuild or an action computed in slices, engine 1.7.0: what comes after waits
    // for it, as it waits for a playback; its completion drains again)
    // (a rebuild dropped with the session it ran on, a match adopted over it, is over)
    if (this.rebuilding && !game.engine.job) return this.rebuildDropped();
    if (this.rebuildWait || this.outOfStep || this.rebuilding) return;
    while (
      this.queue.length &&
      // (a race's other lanes go on while this lane's throw plays)
      (game.phase !== "play" || game.racing) &&
      game.phase !== "lift" &&
      !game.engine.job &&
      // a game mode's moment is playing (src/game/mode-host.ts): onReleased drains
      !game.modeHost?.holding
    ) {
      const e = this.queue[0];
      // a throw waits for its aim to play out, but not for a watcher behind (more
      // than this one waiting): it catches up (Game.catchingUp)
      const behind = this.queue.length > 1 && !!game.watcher?.();
      if (e.due > Date.now() && !behind) {
        clearTimeout(this.drainTimer);
        this.drainTimer = setTimeout(() => this.drain(), e.due - Date.now());
        return;
      }
      this.queue.shift();
      const trusted = this.trusted();
      // a match this page does not check move by move (refused): the sender is
      // checked here first (senderMay over pitch.mayAct)
      // (the pitch checked every one of a match it plays)
      if (
        !trusted &&
        !this.served &&
        this.matchMm !== undefined &&
        this.senderRefused(e)
      )
        return;
      let r;
      try {
        r = game.applyRemote(
          e.action,
          trusted ? { from: e.from, ctx: this.trustCtx(e) } : null,
          // a throw computed in slices (engine 1.7.0): judged once it is complete
          (full: Record<string, any>) => {
            if (this.applied(e, trusted, full)) this.drain();
          },
        );
      } catch (err) {
        r = { ok: false, why: String(err?.message || err) };
      }
      if (r?.inFlight) return;
      if (!this.applied(e, trusted, r)) return;
    }
    // (a resignation made while they waited)
    if (!this.queue.length) game.caughtUp?.();
  }

  // An incoming action's answer `r` from the Game (applyRemote): refused, out of step;
  // off the committed hash, a resync; else in step. Returns whether to go on.
  applied(e: Record<string, any>, trusted: boolean, r: Record<string, any>) {
    const game = this.game;
    // engine 1.5.0: a refused action is not a resync: the match is out of step,
    // on the last good state, the one before it
    if (trusted && r && r.ok === false) {
      this.local.seq = e.seq - 1;
      this.goOutOfStep({
        why: r.why ?? null,
        refused: r.refused ?? "engine",
        seq: e.seq,
        from: e.from,
      });
      return false;
    }
    // (one of ours on its way that the pitch takes after this one: its answer says)
    const ours =
      this.served &&
      this.room.pending?.some(
        (p: Record<string, any>) => p.anywhere && p.n === this.local.n,
      );
    const ok =
      r && r.ok !== false && (ours || game.engine.hash().hash === e.hash);
    this.note("apply", e.seq, ok ? "ok" : "resync");
    if (!ok) {
      this.queue.length = 0;
      this.room.resync();
      return false;
    }
    if (e.over) this.overSnap = game.engine.snapshot();
    return true;
  }

  // The match's own engine (docs/ENGINES.md "Playing together"): a carried one not loaded
  // yet holds the pitch's news until it has (waitFor); one this page does not carry is
  // watched, never played, and says so. `m`: the header with n, seq, hash, snap, over.
  enterMatch(m: Record<string, any>) {
    const mm = majorMinor(m.engine);
    const reg = this.engines?.newest ? this.engines : null;
    const carried = reg ? reg.has(mm) : mm === ENGINE;
    const failed = this.engineFailed === mm;
    if (carried && reg && !failed && !reg.loaded(mm)) return this.waitFor(mm);
    // a match whose snapshot holds a name or line the game did not make (a forged
    // start: an honest host checks its names, and so does the pitch server, but the
    // snapshot is opaque to the server) is not shown: the engine judges the whole
    // snapshot (names.check, since 0.13.4), and every adopt below goes through its
    // strict door too
    if (carried && !this.snapAllowed(m.snap, mm, m.players))
      return this.refuseNames(m.n);
    // another match than the one out of step: it starts afresh
    if (this.outOfStep && this.outOfStep.n !== m.n) this.clearOutOfStep();
    if (this.local.n !== m.n) {
      this.game.forgetBlind?.();
      this.restoreBlind(m.n);
    }
    this.mode = "match";
    this.served = !!m.served;
    this.arrivedOver = m.over ? m.n : null;
    this.match = {
      players: m.players,
      cpu: m.cpu ?? null,
      host: m.host,
      engine: m.engine,
    };
    if (!m.fresh) {
      // arrived part way (or after the end): the log so far is not here
      this.acts = null;
      this.meta = m.meta ?? null;
      this.h0 = m.h0 ?? null;
    }
    this.local = { n: m.n, seq: m.seq };
    this.head = { seq: m.seq, h: m.hash };
    this.overSnap = m.over ? m.snap : null;
    this.queue.length = 0;
    this.aimIn.clear();
    this.lobby?.hide();
    this.cards.close();
    this.game.shownCards.clear();
    // Check every member before giving out control: a watcher can become host and
    // run the computer too. A refused engine never takes either side or the CPU.
    const permission = failed
      ? { ok: false, why: "load", engine: ENGINE, match: mm }
      : carried
        ? mayPlay(mm!, m, mm!)
        : mayPlay(ENGINE, m);
    this.refused = permission.ok ? null : permission;
    this.matchMm = this.refused ? undefined : mm;
    this.enteredHost = this.room.host; // checkRefusedHost: a host that changes after
    const before = this.game.engine;
    this.game.useEngine(
      this.refused ? this.newestEngine : (reg?.loaded(mm) ?? this.newestEngine),
    );
    // Another engine has nothing to draw or aim until this match is made on it, which
    // waits for the pitch's log (rebuildMatch): what was up behind is put away.
    if (this.game.engine !== before) this.game.putAway();
    this.control = this.controlHere();
    this.game.seat = this.seatFor(this.control);
    this.game.localSide = this.sideHere();
    this.syncView();
    // back in a match under way whose start this page did not see
    if (!m.over && this.game.localSide && this.badgeStart?.n !== m.n)
      this.takeBadgeStart(m.n);
    this.countMatch(m, mm);
    // a match on an engine this page does not carry (docs/ENGINES.md) is
    // watched at most: its snapshot is drawn when this engine can read it, and the card
    // says why it is not played; one it cannot read is not drawn at all
    // (one it carries whose file did not come is the same: another engine never plays it)
    if (!carried || failed) {
      try {
        this.game.adopt(m.snap); // the strict door: a refusal is not drawn either
      } catch (err) {
        this.refused = { ...this.refused, unreadable: true };
        // Practice behind the lobby has its own always-local turn. Put it
        // away until the next lobby or a match this client can load.
        this.game.putAway();
        this.note("adopt-refused", mm, String(err?.message || err));
      }
      this.note("start", m.n, m.seq);
      this.showVersion(this.refused);
      this.afterEnter();
      return;
    }
    // engine 1.5.0: the head is never taken on trust. The match is made again from its
    // start and the pitch's log and the head verified against it (rebuildMatch); until
    // the log is in, nothing is drawn of it and nothing is sent. An older engine has no
    // rebuild: its head is adopted, as before (docs/MULTIPLAYER.md "On a mixed pitch").
    if (this.trusted()) {
      this.overSnap = null;
      this.rebuildMatch(m);
      if (this.mode !== "match") return;
      if (!m.fresh) this.coverRebuild();
    } else {
      if (!this.adoptSnap(m.snap, m.n)) return;
      if (this.served && !m.fresh && !m.over) this.takeLeft(m.n);
    }
    // a match that ended with no `over` on its last action: the engine says so, after
    // the winner card went up, so it goes up again as an arrival's
    if (
      !m.over &&
      !this.rebuildWait &&
      !this.outOfStep &&
      this.game.engine.need().kind === "over"
    ) {
      this.arrivedOver = m.n;
      this.overSnap = m.snap;
      if (this.game.need?.kind === "over") this.onNeed(this.game.need);
    }
    this.note("start", m.n, m.seq);
    if (!this.refused) this.speak(mm);
    if (this.refused) this.showVersion(this.refused);
    else if (!this.game.localSide && this.arrivedOver !== m.n) {
      // a watcher arriving at a match under way; never at one that is over
      this.watchNoteUntil = Date.now() + tune.watchNoteMs;
    }
    this.afterEnter();
  }

  // The counts of a match on the pitch (docs/ANALYTICS.md), once a match: its screen,
  // and its start for a player here who saw it start; a Kid match (the lobby's Kid
  // match, `computer` "kid") counts only its start and its end.
  kidHere(mm: any = this.matchMm) {
    try {
      return optionsOf(this.room.doc, mm)?.computer === "kid";
    } catch {
      return false;
    }
  }

  // Your online games (src/net/history.ts): a game this device plays a side in, kept
  // on the device with its link; a reload keeps the same line.
  keepGame(m: Record<string, any>, mm: string | null | undefined) {
    const side = this.sideHere();
    if (!side || this.refused) return;
    let sr: any = null;
    try {
      sr = seriesOf(this.room?.doc, null, mm);
    } catch {
      sr = null;
    }
    gameStarted({
      code: this.code,
      n: m.n,
      side,
      names: { A: this.sideName(m, "A"), B: this.sideName(m, "B") },
      of: sr?.of ?? 1,
      game: sr?.game ?? null,
    });
  }

  countMatch(m: Record<string, any>, mm: string | null | undefined) {
    if (this.countedMatch === m.n) return;
    this.countedMatch = m.n;
    const kid = this.kidHere(mm);
    counter().setKid(kid);
    counter().screen("/online/match");
    this.keepGame(m, mm);
    if (!m.fresh || !this.sideHere() || this.refused) return;
    if (kid) return counter().action("match_started_kid");
    counter().action("match_started_online");
    let scene: any = null;
    try {
      scene = sceneAction(sceneId(optionsOf(this.room.doc, mm)?.scene));
    } catch {
      scene = null;
    }
    if (scene) counter().action(scene);
  }

  // A match's carried engine is loading: the pitch's news waits, then the whole pitch is
  // asked for afresh.
  waitFor(mm: string | null | undefined) {
    if (this.engineWait === mm) return;
    this.engineWait = mm;
    this.note("engine-wait", mm);
    this.engines.loadEngine(mm).then(
      () => {
        this.engineWait = null;
        this.catchUp(true);
      },
      (err: any) => {
        this.engineWait = null;
        this.engineFailed = mm;
        this.note("engine-failed", mm, String(err?.message || err));
        this.catchUp(true);
      },
    );
  }

  // The pitch's news was held (a replay, an engine loading): the whole pitch again.
  catchUp(always = false) {
    if (!this.stale && !always) return;
    this.stale = false;
    this.room.resync();
  }

  afterEnter() {
    this.aimOut.reset();
  }

  // The words for the others when the member whose turn it is has gone (QA,
  // 2026-11-22: a dropped player's turn just waited, with nobody told). The engine's
  // seats say who may act (pitch/seats.lua actorsFor): a throw goes to its owner, else
  // the first connected teammate, else the host; a raise or punishment kubb to any
  // connected member of the side, else the host. So the line says who throws now, or
  // that everyone waits (the host is away too: the pitch hands the host on after 15 s).
  // Empty when nobody is away, and for the one who is.
  awayLine(need: any = this.game?.need) {
    if (this.mode !== "match" || !need || need.kind === "over") return "";
    if (need.cpu) return "";
    const ctx = this.ctx();
    const here = (id: string) => ctx.connected.includes(id);
    const up = (s: string) => s.toUpperCase();
    const owner = need.kind === "throw" ? need.setup?.thrower?.key : null;
    const actor = shownActor(need, ctx);
    if (!actor || actor === "cpu") return "";
    const gone = owner && !here(owner) ? owner : !here(actor) ? actor : null;
    if (!gone || gone === this.you) return "";
    const away = AWAY_WORDS.away(up(this.nameOf(gone)));
    if (!here(actor)) return `${away} ${AWAY_WORDS.waiting}`;
    if (actor === this.you) return `${away} ${AWAY_WORDS.you(need.kind)}`;
    return `${away} ${AWAY_WORDS.other(up(this.nameOf(actor)), need.kind)}`;
  }

  // A resignation waiting for its side's turn (the engine's need.resignPending, or one
  // made here while others' actions still play), said to everyone on the pitch.
  resignLine(need: any = this.game?.need) {
    const side = need?.resignPending || this.game?.resignNext;
    if (this.mode !== "match" || !side || need?.kind === "over") return "";
    // a throw to go that cannot be finished: no turn comes, the game has no result
    const lost = this.togoLostLine(need);
    if (lost != null) return lost;
    const ctx = this.ctx();
    if (playingSide(ctx, this.you) === side && !(ctx.players[side]?.length > 1))
      return RESIGN_WORDS.you;
    return RESIGN_WORDS.other(
      (need.teams?.[side] || sentence`Team ${side}`).toUpperCase(),
    );
  }

  // Who acts, for the HUD and the engine's cards: the words, (3.0) the picture of whoever
  // acts (actorFace) for the whose-turn line, and the throw owner's (ownerFace) for the
  // header, which names the owner.
  who(need: Need) {
    const w = this.whoWords(need);
    if (!w) return w;
    const face = this.actorFace(need);
    const ownerFace = this.actorFace(need, { owner: true });
    return face || ownerFace ? { ...w, face, ownerFace } : w;
  }

  whoWords(need: Need) {
    if (this.mode !== "match" || !need || need.kind === "over") return null;
    // the throw to go (engine 1.4): this browser's own baton, else the teams still
    // owing theirs (Game.drawStill says the same while it waits)
    if (need.kind === "togo") {
      const togo = need.together ? this.game.togo : null;
      const here = need.side && !togo?.done(need) && this.game.mayAct(need);
      // (its count waits for whoever is away)
      if (here && !(togo && this.togoClock()?.at === null))
        return { text: phrase("YOUR THROW TO GO"), mine: true };
      const away = (togo?.owe(need) ?? need.owe ?? []) as string[];
      const owe = away
        .filter((s) => !here || s !== need.side)
        .map((s) =>
          (need.teams?.[s as Side] || sentence`Team ${s}`).toUpperCase(),
        );
      return owe.length
        ? {
            text: sentence`WAITING FOR ${owe.join(phrase(" AND "))}`,
            mine: false,
          }
        : null;
    }
    const ctx = this.ctx();
    const actor = shownActor(need, ctx);
    if (actor === "cpu") {
      // a computer player in a team (engine 0.17): its name and level
      // (a side the computer plays whole still says COMPUTER THROWS)
      const th = need.setup?.thrower;
      if (th?.cpu && ctx.cpu !== need.side) {
        const who =
          (th.key && this.nameOf(th.key)) || th.name || bot("COMPUTER");
        // "CLUB BOT THROWS": a name that says Bot carries no mark (engine 3.0.3)
        return {
          text: (saysBot(who)
            ? sentence`${who} THROWS`
            : sentence`${who} THROWS · ${bot("COMPUTER")} · ${LEVEL_WORD[th.level!] ?? th.level ?? ""}`
          ).toUpperCase(),
          mine: false,
          cpu: true,
        };
      }
      return { text: bot("COMPUTER THROWS"), mine: false };
    }
    const mine = !this.refused && mayAct(need, ctx, this.you);
    const up = (s: string) => s.toUpperCase();
    if (need.kind === "throw") {
      const owner = need.setup?.thrower?.key;
      if (mine)
        return {
          text:
            owner && owner !== this.you
              ? sentence`YOUR THROW FOR ${up(this.nameOf(owner))}`
              : phrase("YOUR THROW"),
          mine,
        };
      return { text: sentence`${up(this.nameOf(actor))} THROWS`, mine };
    }
    const team = up(
      need.team || need.teams?.[need.side!] || sentence`TEAM ${need.side}`,
    );
    // a game mode's own question (Baseball's lag winner: bat first or last)
    const choice = need.kind === "variant" && !modePlace(need);
    const verb = choice
      ? phrase("IS CHOOSING")
      : need.kind === "raise"
        ? phrase("RAISES")
        : phrase("PLACES A KUBB");
    if (mine)
      return {
        text: choice
          ? phrase("YOUR CHOICE")
          : need.kind === "raise"
            ? phrase("YOUR RAISE")
            : phrase("PLACE YOUR KUBB"),
        mine,
      };
    // (a team's kubbs are the team's; its answer is one player's)
    const many = !choice && ctx.players[need.side!]?.length > 1;
    return { text: `${many ? team : up(this.nameOf(actor))} ${verb}`, mine };
  }

  // ---------- members, the host, casts ----------

  onStatus() {
    const s = this.room.status;
    crumb("net", s); // an error report's breadcrumb and connection (src/net/crumbs.ts)
    this.openKey = null; // a new connection (or a new host) says it again
    // joined, the first time or after a drop that asked for the PIN again: the gate goes
    // (onReady covers only the first)
    if (s === "open") this.closePinGate({ welcome: !this.ready });
    // back after a drop: a PIN set meanwhile by another host would not be known here, so
    // the digits this device remembered are not shown as the pitch's any more
    if (s === "open" && this.ready) this.pinDigits = null;
    if (s === "replaced")
      return this.joinFailed(
        new PitchError(
          this.room.elsewhere
            ? "elsewhere"
            : this.room.kicked
              ? "kicked"
              : "replaced",
          "",
        ),
      );
    this.renderNet();
    this.renderLobby();
  }

  onMembers() {
    // someone whose turn it is has gone, or come back (awayLine)
    this.renderNet();
    this.watchTogo();
    if (this.room.host !== this.openHost) {
      this.openHost = this.room.host;
      this.openKey = null;
    }
    this.refreshSeat();
    this.checkRefusedHost();
    // out of step and the host has changed: the card says what this browser can do now
    if (this.outOfStep && !!this.room.isHost() !== this.outOfStepHost)
      this.showOutOfStep();
    this.renderLobby();
  }

  // The host runs the computer's turns on the match's engine. A browser that may not
  // play the match and becomes host mid-match (the host before it left) cannot: say so
  // once a match, with the way out (another member hosts once this one leaves).
  checkRefusedHost() {
    const r = this.room;
    if (this.mode !== "match" || !this.refused || !r.isHost()) return;
    if (r.host === this.enteredHost) return; // host from the start: its card says it
    if (!this.match?.cpu || r.match?.over || this.hostCard === this.local.n)
      return;
    this.hostCard = this.local.n;
    this.note("host-refused", this.local.n);
    const close = this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: phrase("You are the host now"),
      text: phrase(
        "Reload to get the newest version. Or leave, and someone else can host.",
      ),
      actions: [
        [phrase("LEAVE THE PITCH"), this.home, "go"],
        [phrase("RELOAD"), reload],
        [phrase("WATCH"), () => close()],
      ],
      test: "host-refused",
    });
  }

  onCast(e: Record<string, any>) {
    const d = e.d;
    if (!d || typeof d !== "object") return;
    // only aim is drawn; anything else is dropped (a `shout`, the retired Holler, the
    // pitch drops before it reaches here: docs/EMOTES.md "No more Holler")
    if (d.t === "aim" && this.mode === "match") this.aimIn.push(e, Date.now());
  }

  // Someone else's aim for this frame (Game.remoteFeed): drawn about 100 ms behind,
  // between their samples (src/net/aim.ts); null when it has not changed.
  remoteAim() {
    if (this.mode !== "match") return null;
    const before = this.aimIn.drawn;
    const s = this.aimIn.at(Date.now());
    return s && s !== before ? s : null;
  }

  tick() {
    const room = this.room;
    if (!room || this.mode === "gone") return;
    this.drain();
    this.refreshSeat();
    this.publishOpen();
    this.renderNet();
    this.emoteFrame();
  }

  // May this browser's aim go out now: its own throw in a match.
  aiming() {
    const game = this.game;
    return (
      this.mode === "match" &&
      this.room?.status === "open" &&
      game.phase === "aim" &&
      game.need?.kind === "throw" &&
      game.mayAct()
    );
  }

  // While it is this browser's throw: its aim, up to 15 a second, when it changed.
  castAim() {
    if (!this.aiming()) return;
    let st;
    try {
      st = this.game.aimState();
    } catch {
      return;
    }
    const d = this.aimOut.sample(st, performance.now());
    if (d) this.room.cast(d);
  }

  // The throw went (Game.onRelease): the aim as it stood just before, sent to every
  // watcher whatever the rate (`all`), so each sees the swing let go.
  castRelease(pre: Record<string, any>) {
    if (!this.aiming()) return;
    let st = pre;
    if (!st) {
      try {
        st = this.game.aimState();
      } catch {
        return;
      }
    }
    const d = this.aimOut.sample(st, performance.now(), { force: true });
    if (d) this.room.cast(d, true);
    this.aimOut.reset();
  }

  // Why this device's throw cannot change now, or null (Jamie, 2026-12-19: "once the
  // game starts, you should not be able to change your difficulty level"): while a
  // match this browser has a seat in runs, MENU's Throw row is shown disabled with this
  // reason, and the pitch keeps the seat's level whatever a `me` says (PROTOCOL.md
  // section 5 "me"). Free again on the end card and in the lobby.
  throwLock() {
    if (this.mode !== "match" || this.game?.need?.kind === "over") return null;
    return this.sideHere() ? phrase(THROW_LOCKED) : null;
  }

  // The side this browser plays in the match: none for an observer or a refused engine.
  sideHere() {
    return this.refused || this.observe
      ? null
      : playingSide(this.ctx(), this.you);
  }

  // Anyone with no side in the match watches it with the watcher's view: the wide view
  // and the free camera (src/ui/watch-view.ts, docs/OBSERVER.md). Players keep theirs.
  syncView() {
    const on = this.mode === "match" && !this.game.localSide;
    if (!on && !this.view) return;
    this.view ??= new WatchView({
      game: this.game,
      ui: this.ui,
      menu: this.menu,
    });
    if (on) this.view.on();
    else this.view.off();
  }

  // ---------- the HUD: connection, emotes ----------

  buildHud() {
    this.net = h("div.hud.net", { "data-test": "net", hidden: true });
    this.ui.append(this.net);
    // its height, for the verdict that stands under it upright (screens.css --net-h)
    if (typeof ResizeObserver === "function")
      new ResizeObserver(() =>
        document.documentElement.style.setProperty(
          "--net-h",
          `${Math.ceil(this.net.offsetHeight)}px`,
        ),
      ).observe(this.net);
    // emotes (3.0, docs/CLIENT.md "Emotes"): the emote button, for a
    // signed-in member, and the three places they play, with their sounds through the
    // game's (src/game/emote-sound.ts)
    this.emotePlaces = new EmotePlaces({ sound: this.game?.sound ?? null });
    this.emoteBar = new EmoteBar({
      ui: this.ui,
      mine: () => this.emoteMine,
      send: (id: any) => this.sendEmote(id),
    });
    this.ui.append(this.emotePlaces.el, this.emoteBar.bar);
    // who watches, as faces under the header in a match: a tap opens their player card
    // (src/ui/watchers-row.ts; Jamie, 2026-12-19)
    this.watchersRow = new WatchersRow({
      open: (id: string) => this.openPlayer(id),
      under: () => this.watchersUnder(),
    });
    this.ui.append(this.watchersRow.el);
  }

  // Each frame: the watchers' faces while a match is on the screen and nothing covers it
  // (a 3.0 pitch: the faces are the cards'), the connected observers in the order they
  // joined
  watchersFrame() {
    if (!this.watchersRow) return;
    const shown =
      !!this.pitches && this.mode === "match" && !coveredByCard(this.ui);
    const list = shown
      ? (this.room?.members ?? [])
          .filter(
            (m: Record<string, any>) =>
              m.role === "observer" && m.connected && !isScreen(m),
          )
          .map((m: Record<string, any>) => ({
            id: m.id,
            name: this.lobbyNameOf(m.id),
            face: this.faceOf(m.id),
            you: m.id === this.you,
          }))
      : [];
    this.watchersRow.set(list, shown);
  }

  // Is this member a watcher (an observer: their emotes play in the crowd's bubble)
  isWatcher(id: string) {
    if (id === this.you) return !!this.observe;
    return this.room?.members?.some(
      (m: Record<string, any>) => m.id === id && m.role === "observer",
    );
  }

  renderNet() {
    const s = this.room?.status;
    let text = "";
    if (this.mode === "match") {
      if (this.outOfStep) text = OUT_OF_STEP_WORDS.line;
      else if (s === "reconnecting" || s === "connecting")
        text = phrase("RECONNECTING");
      else if ((text = this.resignLine() || this.awayLine())) {
        // a side has resigned, or someone whose turn it is is away
      } else if (
        Date.now() < this.resignNoteUntil &&
        this.game.need?.kind !== "over"
      ) {
        text = phrase("That didn't work. Try again.").toUpperCase();
      } else if (
        Date.now() < this.watchNoteUntil &&
        // a match that is over is not under way (QA play-through 2026-12-02: a
        // fresh device opening a resigned pitch had the line over the winner card)
        this.game.need?.kind !== "over"
      )
        text = this.watchingLine();
    }
    if (this.net.textContent !== text) {
      this.net.textContent = text;
      this.net.hidden = !text;
      this.net.classList.toggle("warn", text === phrase("RECONNECTING"));
    }
  }

  // What a page with no place in the match is told as it opens on it.
  watchingLine() {
    return this.observe
      ? phrase("YOU ARE WATCHING THIS MATCH.")
      : phrase(
          "THE MATCH IS UNDER WAY: YOU ARE WATCHING. PICK A SIDE FOR THE NEXT ONE.",
        );
  }

  note(...what: any[]) {
    this.log.push([Date.now(), ...what]);
    if (this.log.length > 200) this.log.shift();
  }

  // For tests (window.__kubb.pitch).
  state() {
    const g = this.game;
    return {
      mode: this.mode,
      you: this.you,
      host: this.room?.host,
      status: this.room?.status,
      local: { ...this.local },
      pending: this.pending,
      queued: this.queue.length,
      v: this.room?.v,
      docSeq: this.room?.match?.seq ?? null,
      docHash: this.room?.match?.h ?? null,
      // (not while a job is in flight: asking would finish it)
      hash:
        !this.refused?.unreadable && g.mode === "match" && !g.engine.job
          ? g.engine.hash().hash
          : null,
      phase: g.phase,
      side: sideOf(this.room?.doc, this.you),
      open: lobbyOf(this.room?.doc).open,
      members: this.room?.members.length ?? 0,
      playing: this.mode === "match" ? playingSide(this.ctx(), this.you) : null,
      control: this.control,
      mayAct: this.mode === "match" ? g.mayAct() : false,
      who: g.whoActs?.(g.need) ?? null,
      // the engines (docs/ENGINES.md): the Game's, the match's, and what this browser says
      engine: g.engine?.version ?? null,
      matchEngine: this.room?.doc?.match?.engine ?? null,
      aimSent: this.aimOut.k,
      aimHeard: this.aimIn.samples.length,
      announced: this.room?.me?.engine ?? null,
      // the watcher's view (docs/OBSERVER.md)
      observe: this.observe,
      observing: g.observing,
      wide: g.viewName,
      camMoved: g.freeCam?.moved ?? false,
      // engine 1.5.0's checks (docs/MULTIPLAYER.md "Checked move by move")
      trusted: this.trusted(),
      outOfStep: this.outOfStep ? { ...this.outOfStep } : null,
      rebuildWait: !!this.rebuildWait,
      blind: !!g.need?.blind,
    };
  }
}

// The pitch's parts kept in their own modules (their methods are Pitch's, `this` the
// pitch), each copied onto Pitch.prototype as a method of the class would be.
for (const part of [
  PitchEmotes,
  PitchDoors,
  PitchMaking,
  PitchChecked,
  PitchEnd,
  PitchLobby,
  PitchCards,
])
  for (const [name, d] of Object.entries(
    Object.getOwnPropertyDescriptors(part.prototype),
  ))
    if (name !== "constructor") {
      // two parts, or a part and the class, never name the same method
      if (Object.hasOwn(Pitch.prototype, name))
        throw new Error(`Pitch.${name} is defined twice`);
      Object.defineProperty(Pitch.prototype, name, d);
    }
