import { phrase, sentence, wordTable } from "../game/translate.ts";
import { localize } from "../game/messages.ts";
// A mode's game with another person (docs/MODES.md "With a friend"): Kubb's shared pitch
// (src/net/pitch.ts) with a mode's own way of being made, joined, filled and ended. The
// document, the log, the checks and the reconnects are Kubb's as they are. What Kubb does
// for a person's record (badges, counts, the device's own game log, replays, following) is
// left out: none of it is a mode's.
import { ServedPitch } from "./served.ts";
import { PitchError } from "../net/pitch-client.ts";
import { tune } from "../net/pitch-tune.ts";
import { findingApi } from "../net/finding.ts";
import {
  gameIn,
  joinTeam,
  lobbyOf,
  pruneTeams,
  setOptions,
  sideOf,
} from "../net/lobby.ts";
import { linkOrigin } from "../site/config.ts";
import { openSharePitch } from "../ui/share-pitch.ts";
import { goTo, reload } from "../game/leave-guard.ts";
import { playingSide, shownActor } from "../net/seats.ts";
import { sidesIn } from "../net/sides.ts";
import {
  SOLO_WORDS,
  gamesCard,
  overScenery,
  rulesRefused,
  revOf,
} from "./solo.ts";
import {
  hallIn,
  hallPeople,
  lobbyRows,
  pitchOptionsIn,
  optionValues,
  optionWords,
  pickedOptions,
  seatsIn,
} from "./options.ts";
import { modeOptions, setModeOption } from "./saves.ts";
import { guestLine, paidLine } from "./paid.ts";
import { DOOR_WORDS } from "./door.ts";
import { profileSignedIn } from "../game/profile.ts";

export const PITCH_WORDS = wordTable({
  gone: "There is no game here",
  goneText: "This link has no game behind it, or its game has faded.",
  closed: "This one is not open yet",
  // the mode is paused (the pitch server's refusal, PROTOCOL.md section 4e)
  paused: "This mode is currently unavailable.",
  noCard: "We could not see who you are",
  noCardText: "Check your connection, then try again.",
  again: "TRY AGAIN",
  fresh: "NEW GAME",
  games: "GAMES",
  home: "HOME",
  get shareTitle() {
    return localize("sharePitch.modeTitle");
  },
  shareText: (name: any) => localize("sharePitch.modeMessage", { name }),
  away: (name: any) =>
    sentence`${name} is away. It is their turn: it keeps for a week.`,
  // a week without a throw from the one the game waits for
  longTitle: (name: any) => sentence`${name} has not thrown for a week`,
  longText: (name: any) =>
    sentence`You can keep waiting, or end the game now. It counts as a win for you, as if ${name} had resigned.`,
  longLine: (name: any) => sentence`${name} has not thrown for a week.`,
  end: "END THE GAME",
  // a blind opening throw this device does not hold (Pitch.missingSeal)
  elsewhere: "Your opening throw is on another device",
  elsewhereText:
    "Open this game on the device you threw on. If you cannot, you can end the game. It will not count.",
  // a game begun under rules the mode has changed since (its `rev`)
  changedHost: (mode: string) =>
    sentence`${mode}'s rules changed while this game was being played, so it cannot go on. Start a new one here: you both stay on this pitch.`,
  changedGuest: (mode: string, host: string) =>
    sentence`${mode}'s rules changed while this game was being played, so it cannot go on. ${host} can start a new one here, or you can make one of your own.`,
  wait: "WAIT",
  // the line over the pitch while that card is closed
  changedLine: "NEW RULES: THIS GAME CANNOT GO ON.",
  // the end of a game in lanes, for everybody but the host
  hostAgain: (name: any) => sentence`${name} can start the next one`,
  // a game in lanes that began before this player came
  late: "THE RACE IS ON: YOU ARE WATCHING. YOU ARE IN THE NEXT ONE.",
});
const T = PITCH_WORDS;
const DAY = 24 * 3600 * 1000;

// Where a code opens: in its mode, or as Kubb's.
// Everyone "Play something else" brought is marked `moved`: they are not welcomed a second
// time, a Kubb pitch asks nothing (Pitch.movedHere), and a watcher who gets there before
// any player tries again (Pitch.waitForOthers). `out`: they had no place on this pitch and
// are given none by themselves (ModePitch.fill).
export function pitchHref(
  code: string,
  variant: string | null,
  {
    game = null,
    moved = false,
    out = false,
    here = globalThis.location,
  }: { game?: string | null; moved?: boolean; out?: boolean; here?: any } = {},
) {
  const q = new URLSearchParams(here?.search ?? "");
  for (const k of [
    "make",
    "open",
    "solo",
    "resume",
    "play",
    "moved",
    "out",
    "game",
    "friend",
    "pick",
  ])
    q.delete(k);
  if (moved) q.set("moved", "1");
  if (variant && out) q.set("out", "1");
  if (variant) q.set("variant", variant);
  else q.delete("variant");
  if (variant && game) q.set("game", game);
  const s = q.toString();
  return `/p/${code}${s ? `?${s}` : ""}`;
}

const OUT = () =>
  new URLSearchParams(globalThis.location?.search ?? "").get("out") === "1";

// The side a member with no place takes on `doc`, or null when both are taken (they watch).
// `most`: how many a side has room for; of two with room, the one with fewer.
export function freeSide(doc: any, you: any, most = 1) {
  const l = lobbyOf(doc);
  const { A, B } = l.teams;
  if (l.started || A.includes(you) || B.includes(you)) return null;
  const s = B.length < A.length ? "B" : "A";
  return l.teams[s].length < most ? s : null;
}

export function startModePitch(env: any) {
  const p = new ModePitch(env);
  p.begin();
  return p;
}

export class ModePitch extends ServedPitch {
  declare madeHere: boolean;
  declare variant: any;
  declare gameId: string | null;
  declare hallFor: string | null;
  declare hallHere: any;
  // the end card's line of what match n paid
  declare paidShown: { n: number; el: any } | null;
  declare goneSince: Map<string, number>;
  declare cardWaitMs: number;
  declare game: any;
  declare code: any;
  declare home: any;
  declare games: any;
  declare accountUrl: any;
  declare fetch: any;
  declare cards: any;
  declare mod: any;
  declare takeCode: any;
  declare shut: any;
  declare closePinGate: any;
  declare optionList: any;
  declare write: any;
  declare shareSheet: any;
  declare ui: any;
  declare nameOf: any;
  declare filling: boolean;
  declare stopped: boolean;
  declare sat: boolean; // this page took its place already (fill)
  declare ctxSeen: any;
  declare ctxHere: any;
  declare longTimer: any;
  declare closeLong: any;
  declare longAsked: string;
  declare longAsks: string | null;
  declare longAskTimer: any;
  declare claiming: boolean;
  declare outOfStepHost: boolean;
  declare closeOutOfStep: any;
  declare watchTogo: any;

  // env: Pitch's, and { mod, games() }
  constructor(env: Record<string, any>) {
    super({ ...env, badges: null });
    this.variant = env.mod.id;
    // which of the mode's games: what the address asks for, then the pitch's own for good
    this.gameId = new URLSearchParams(location.search).get("game");
    // a seat here follows the account, so a signed-in player's card is worth waiting for
    if (profileSignedIn()) this.cardWaitMs = 15000;
    // a race's throw goes out at its release where the race is in its lanes' own order
    this.game.sendRace = (actions: any) => this.sendRace(actions);
    this.game.useMode(env.mod, {
      actions: {
        ...(this.observe
          ? {}
          : { again: () => this.rematch(this.straightOn()) }),
        // asked when the end shows, and while it does: the host may go
        mayAgain: () => this.mayAgain(),
        // who the others wait for then
        waits: () =>
          this.mayAgain()
            ? null
            : T.hostAgain(this.lobbyNameOf(this.room?.host)),
        // asked when the end shows: a function for the host, else null
        other: () => this.playOther(),
        // the line of what the game paid this player, asked when the end shows
        ...(this.observe
          ? {}
          : {
              paid: () => this.paidHere(),
            }),
        home: this.home,
        games: this.games,
      },
    });
  }

  api() {
    return findingApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
  }

  // A guest is asked to sign in for the games after this one: a seat in a mode's match
  // cannot be claimed (backend/api/API.md "Claiming a match").
  paidHere() {
    if (!this.local) return null;
    if (profileSignedIn() === false)
      return this.accounts && this.signIn
        ? guestLine({ signIn: this.signIn })
        : null;
    // one line a match: an end card drawn again keeps it, and what it has found out
    const { n } = this.local;
    const had = this.paidShown;
    if (had && had.n === n) return had.el;
    const el = paidLine(
      this.api(),
      { variant: this.variant, code: this.code, n },
      { played: profileSignedIn() === true && this.playedHere() },
    );
    const shown = (this.paidShown = { n, el });
    // (one whose card went before the answer came is asked for again)
    el.row.then((row: Record<string, any> | null) => {
      if (!row && !el.isConnected && this.paidShown === shown)
        this.paidShown = null;
    });
    return el;
  }
  // Whether this player had a place in the match shown and it goes on their account, which
  // takes a player card: the pitch knows an account by it.
  playedHere() {
    const me = this.room?.members?.find(
      (m: Record<string, any>) => m.id === this.you,
    );
    if (!me?.card) return false;
    return Object.values(this.match?.players ?? {})
      .flat()
      .some((p: any) => p?.id === this.you);
  }

  // A game of lanes that bots fill up (Kubb 99) goes back to the lobby after each one, where
  // the host's PLAY begins the next.
  get byLobby() {
    return this.hall?.fill > 2;
  }
  // PLAY AGAIN there is the host's, who takes everybody along; anybody's in the others.
  mayAgain() {
    return !this.byLobby || !!this.room?.isHost();
  }
  // Whether PLAY AGAIN goes straight into the next game. A race with somebody here who has no
  // place yet goes by the lobby, where they take one.
  straightOn() {
    if (!this.hall) return true;
    const doc = this.room?.doc;
    return (
      !this.byLobby &&
      !(this.room?.members ?? []).some(
        (m: Record<string, any>) =>
          m.connected && m.role === "player" && !sideOf(doc, m.id),
      )
    );
  }

  // ---------- making and joining ----------

  // The game's pitch with a lane for each player (options.ts hallIn), or null for two sides.
  get hall() {
    if (this.hallFor !== this.gameId) {
      this.hallFor = this.gameId;
      this.hallHere = hallIn(this.game?.engine, this.variant, this.gameId);
    }
    return this.hallHere;
  }
  freeHere(doc = this.room?.doc) {
    return freeSide(doc, this.you, this.seatsMost);
  }

  // The mode's own place, with nothing thrown.
  behind() {
    this.game.newPractice({});
  }

  recordMaking() {
    return (
      !this.observe &&
      !!this.accountUrl &&
      new URLSearchParams(location.search).get("make") === "1"
    );
  }

  // A mode of several games asks which, unless the address says.
  async pickGame() {
    const games = this.mod.pitchGames ?? [];
    if (!games.length) return;
    if (!games.some((g: Record<string, any>) => g.id === this.gameId))
      this.gameId = await new Promise((resolve) => {
        const card = gamesCard(this.mod, games, {
          choose: (id: any) => (close(), resolve(id)),
          home: this.home,
          levels: false,
        });
        const close = this.cards.show(card, null, {
          scrim: "mode-games-scrim",
        });
        overScenery(this.mod, card);
      });
    // (the first is a pitch with no game named)
    if (this.gameId === games[0].id) this.gameId = null;
  }

  // A mode is played with a friend in the player's Backyard; NEW PITCH makes another.
  async makeRecord() {
    // (which game comes after: the pitch is only where it is played)
    if (!(await super.makeRecord())) return false;
    if (this.mod.pitchGames?.length) {
      await this.pickGame();
      this.wants = true; // its record was made before the choice (pickOnComing)
    }
    if (this.mode === "gone") return false;
    this.madeHere = true;
    this.welcomes = false; // whoever made it is no visitor
    return true;
  }
  playsFirst() {
    return {
      variant: this.variant,
      ...(this.gameId ? { game: this.gameId } : {}),
    };
  }

  // The code is this mode's before anything of the mode is said to it: Kubb's pitch, or
  // another mode's, opens as what it is.
  async mayOpen() {
    if (this.record) return true;
    let rec;
    try {
      rec = await this.finding.pitchRecord(this.code, "any");
    } catch {
      this.joinFailed(new PitchError("lookup"));
      return false;
    }
    if (this.mode === "gone") return false;
    if (!rec || rec.faded != null) {
      this.noPitch();
      return false;
    }
    this.record = rec;
    if ((rec.variant ?? null) !== this.variant) {
      // the record follows the lobby a moment late, so what is played here is asked of the
      // pitch itself (followGame)
      if (this.anyMode) return true;
      this.shut();
      goTo(pitchHref(this.code, rec.variant, { game: rec.game ?? null }));
      return false;
    }
    if (!this.wants) this.gameId = rec.game ?? null;
    return true;
  }

  firstGame(): string | null {
    return this.mod.pitchGames?.[0]?.id ?? null;
  }

  // (a page that cannot say it plays any mode names its own)
  joinWith() {
    return {
      variant: this.anyMode ? "any" : this.variant,
      renew: () => this.cardKeep?.renew(),
      lanes: true,
    };
  }
  // Until this page has shown its lobby, another game of the same mode is only taken.
  followGame(doc = this.room?.doc) {
    const { variant, game } = gameIn(doc);
    if (
      doc &&
      this.anyMode &&
      !this.ready &&
      !this.wants &&
      variant === this.variant
    ) {
      if (!this.sameGame(game)) this.optionList = null;
      this.gameId = game;
    }
    return super.followGame(doc);
  }
  sameGame(game: string | null) {
    const first = this.firstGame();
    return (game ?? first) === (this.gameId ?? first);
  }

  // A card in place of the page's game, for good.
  stop({
    title,
    text,
    again = false,
    test,
  }: {
    title?: any;
    text?: any;
    again?: boolean;
    test?: any;
  }) {
    this.shut();
    this.cards.notice({
      kicker: this.mod.name,
      title,
      text,
      actions: [
        ...(again ? [[T.again, reload, "go"]] : []),
        [T.games, this.games, again ? "" : "go"],
        [T.home, this.home, "quiet by-back"],
      ],
      test,
    });
  }

  noPitch(): any {
    this.stop({ title: T.gone, text: T.goneText, test: "mode-no-pitch" });
  }

  joinFailed(err: Record<string, any>) {
    if (err?.code === "variant") {
      if (err.why === "other" && err.variant) {
        this.shut();
        return goTo(pitchHref(this.code, err.variant));
      }
      // (any other why is a pitch server before 71, which wants a card of everybody)
      const card = err.why !== "account";
      return this.stop({
        title: card ? T.noCard : T.paused,
        text: card ? T.noCardText : null,
        again: card,
        test: "mode-refused",
      });
    }
    if (err?.code === "no-pitch" && this.waitForOthers()) return;
    if (err?.code === "no-pitch" || err?.code === "faded")
      return this.noPitch();
    return super.joinFailed(err);
  }

  async onReady() {
    await this.pickOnComing();
    if (this.mode === "gone" || this.followGame()) return;
    // The pitch server writes the mode into the document from the pitch's record, before
    // anybody plays. One that does not is older than game modes (before server 50): it
    // would keep the match as Kubb's, so nothing is played on it.
    if (this.room.doc?.variant !== this.variant) {
      this.stop({ title: T.closed, text: DOOR_WORDS.soon, test: "mode-soon" });
      return this.room.close();
    }
    this.room.on("end", (e: any) => this.onEnd(e));
    clearTimeout(this.stuckTimer);
    this.closePinGate();
    if (this.stuckNote && this.lobby.noteText === this.stuckNote)
      this.lobby.say("");
    this.ready = true;
    // back on a pitch where this player has a place, or on their own: no visitor
    const { teams } = lobbyOf(this.room.doc);
    if (this.record?.mine || [...teams.A, ...teams.B].includes(this.you))
      this.endWelcome();
    this.renderLobby();
    this.inviteFriend();
  }

  // The welcome's head is the mode: its name, its place and its picture. A mode's pitch
  // cannot be followed.
  welcomePitch() {
    return {
      name: this.mod.name,
      sceneName: this.mod.home?.place ?? null,
      picture: this.mod.art,
      follow: false,
    };
  }

  // Signed in on the welcome: the page's new profile brings the card (profileChanged).
  async joinSignedIn() {}

  // ---------- filling it ----------

  // The lobby is Kubb's (src/ui/lobby.ts), told what this mode plays: its name, its place,
  // the most a side takes, its options, and in a game of lanes who races.
  playFacts() {
    const doc = this.room?.doc;
    const { options, hall } = this;
    const lineup = hall ? this.lobbyLineup()?.players : null;
    return {
      name: this.gameName,
      place: phrase(this.mod.home?.place ?? this.mod.name),
      seats: this.seatsMost,
      beta: !!this.mod.beta,
      line: optionWords(options, doc?.variantOptions, { all: true }).join(
        " · ",
      ),
      rows: lobbyRows(options),
      values: optionValues(options, doc?.variantOptions),
      hall: !!hall,
      people: hallPeople(
        doc,
        new Set(
          (this.room?.members ?? []).map((m: Record<string, any>) => m.id),
        ),
      ),
      fill: lineup
        ? sidesIn(lineup).flatMap((L) =>
            lineup[L].filter((p: Record<string, any>) => p.cpu),
          )
        : [],
    };
  }
  get seatsMost() {
    return seatsIn(this.game?.engine, this.variant, this.gameId);
  }
  setOption(option: string, value: any) {
    return this.pickOption(option, value);
  }

  // The game's own name, in a mode of several ("Kubb 99"), else the mode's.
  get gameName() {
    const games = this.mod.pitchGames;
    const g = this.gameId
      ? games?.find((x: Record<string, any>) => x.id === this.gameId)
      : games?.[0];
    return g?.name ?? this.mod.name;
  }

  // ---------- the mode's options (options.ts) ----------

  // The engine's, asked once.
  get options() {
    return (this.optionList ??= pitchOptionsIn(
      this.game.engine,
      this.variant,
      this.gameId,
    ));
  }
  // where what is picked is remembered: a game in lanes has its own
  get optionsKept() {
    return this.hall && this.gameId
      ? `${this.variant}.${this.gameId}`
      : this.variant;
  }

  // The host picks one while they wait. It is remembered for the next game too; the
  // document has it for this pitch's games, a rematch among them.
  async pickOption(option: string, value: string | number) {
    setModeOption(this.optionsKept, option, value);
    await this.write((d: Record<string, any>) =>
      this.room.isHost()
        ? this.withOptions(d, { ...d.variantOptions, [option]: value })
        : undefined,
    );
    this.renderLobby();
  }

  // `doc` with `picked` of the options, or undefined when that changes nothing.
  withOptions(doc: any, picked: Record<string, any> | null) {
    if (!this.options.length) return undefined;
    return setOptions(doc, {
      variantOptions: pickedOptions(this.options, picked),
    });
  }

  // The link names the mode, so whoever opens it comes in by the mode's own door.
  linkFor() {
    const game = this.gameId ? `&game=${this.gameId}` : "";
    return `${linkOrigin()}/p/${this.code}?variant=${this.variant}${game}`;
  }
  share() {
    this.shareSheet = openSharePitch(this.ui, {
      link: this.linkFor(),
      title: T.shareTitle,
      text: T.shareText(this.hall ? this.gameName : this.mod.name),
    });
  }

  // A race starts with whoever is here (startHall), whose own START begins again by itself
  // when it is refused (`tries`).
  async start(tries = 0) {
    return this.hall && !tries ? this.startHall() : super.start(tries);
  }

  renderLobby() {
    super.renderLobby();
    this.fill();
  }

  // A race is run by everyone in it at once, so it starts only with every racer connected
  // (the pitch server holds a start to the same: PROTOCOL.md section 4e). A mode that
  // takes turns starts without the other player, whose turn waits for them. The racers
  // with a place who are not here, by id.
  missing() {
    return this.mod.pace === "race" ? this.seatsAway() : [];
  }

  // START in a game of lanes: whoever has a place and is not here gives it up, to a computer
  // (the pitch starts a race only with every racer connected), and may be back for the next.
  async startHall() {
    const { room } = this;
    if (!room?.isHost() || this.mode !== "lobby" || this.starting) return;
    this.lobby.say("");
    for (let i = 0; i < 3 && this.mode === "lobby"; i++) {
      if (this.missing().length) {
        const here = () =>
          room.members
            .filter((m: Record<string, any>) => m.connected)
            .map((m: Record<string, any>) => m.id);
        await this.write((d: any) => pruneTeams(d, here()));
      }
      await super.start();
      if (this.mode !== "lobby" || !this.missing().length) return;
    }
  }

  // Whoever comes to play takes a place on the side with fewer, once a visit: after that
  // where they sit, or whether they sit out, is theirs. The host's PLAY begins the game.
  async fill() {
    const r = this.room;
    if (!this.ready || this.mode !== "lobby" || r?.status !== "open") return;
    if (this.observe || this.filling || this.starting || this.stopped) return;
    if (this.welcoming || this.sat) return; // to play or only to watch is theirs to say first
    const l = lobbyOf(r.doc);
    if (l.started) return;
    // (who sat out the last game here sits out this one, until they take a place)
    if (OUT() || sideOf(r.doc, this.you)) {
      this.sat = true;
      return;
    }
    if (!this.freeHere(r.doc)) return;
    this.filling = true;
    await this.write((d: any) => {
      const side = d?.variant === this.variant && this.freeHere(d);
      const next = side ? joinTeam(d, this.you, side) : undefined;
      // a pitch this player made begins with what they picked last
      const mine = this.madeHere || this.record?.mine;
      return next && mine && !l.n && r.isHost()
        ? (this.withOptions(next, modeOptions(this.optionsKept)) ?? next)
        : next;
    });
    this.filling = false;
    this.renderLobby();
  }

  // The pitch starts no game of a paused mode (PROTOCOL.md section 4e): the lobby says that
  // alone.
  startStopped(why: string) {
    if (why !== "variant") return false;
    this.stopped = true;
    this.lobby.shut(T.paused);
    return true;
  }
  // the mode is back: the host's page, opened again, began a game
  onStart(e: any) {
    if (this.stopped) {
      this.stopped = false;
      this.lobby.shut(null);
    }
    return super.onStart(e);
  }

  publishOpen() {}
  mountFinding(): any {}
  async loadRecord() {}
  lookForReplay(): any {}
  takesTogo() {
    return false;
  }

  // A mode that opens with a throw to go: where an app on engine 4.1 plays too, its blind
  // form, so that neither player sees the other's first, and two pages agree on it to the
  // last bit (the open form keeps 22.0 where a page that got it as JSON has 22). Where the
  // pitch plays the match, startOn (src/net/pitch.ts) asks for both at once in its place.
  // A mode without one ignores it.
  matchSetup(opts: { seed: number }) {
    Object.assign(opts, { togoBlind: true }, this.mod.match ?? {});
  }

  // ---------- playing ----------

  // A turn waits for its player while nobody else on their side is here: to the seats'
  // rules, which would give it to the host, that side's players are all here. A teammate who
  // is here takes the turn of one who is not, as in Kubb.
  ctx() {
    const ctx = super.ctx();
    if (ctx !== this.ctxSeen) {
      this.ctxSeen = ctx;
      const players = sidesIn(ctx.players)
        .map((s) => ctx.players[s] ?? [])
        .filter((side) => !side.some((p: any) => ctx.connected.includes(p.id)))
        .flat();
      this.ctxHere = ctx.connected;
      ctx.connected = [
        ...new Set([...ctx.connected, ...players.map((p) => p.id)]),
      ].filter(Boolean);
    }
    return ctx;
  }

  // The tiles and the plate of a game in lanes stand where the watchers' faces would: they
  // go under the minimap, and on an upright phone under the callouts' line below it too.
  watchersUnder() {
    const m = this.hall ? this.game?.L?.minimap : null;
    if (!m || m.y >= innerHeight / 2) return null;
    const line = innerWidth < 600 && innerHeight > innerWidth ? 28 : 0;
    return { x: m.x, y: m.y, height: m.height + line };
  }

  // In a game in lanes names are told apart in the lanes' order, as the race does it from its
  // own lanes, so nobody is "II" in the one and not in the other.
  apartFirst() {
    if (!this.hall) return [];
    const players = this.mode === "match" ? this.match?.players : null;
    if (players)
      return sidesIn(players).flatMap((L) =>
        players[L].map((p: Record<string, any>) => p.id),
      );
    const members = this.room?.members ?? [];
    return hallPeople(
      this.room?.doc,
      new Set(members.map((m: Record<string, any>) => m.id)),
    );
  }

  // Whether the person whose lane it is has gone from the pitch, for their tile.
  laneAway(lane: string | number) {
    const p = this.match?.players?.[lane]?.[0];
    if (!this.hall || this.mode !== "match" || !p || p.cpu) return false;
    return !this.room?.members.find((m: Record<string, any>) => m.id === p.id)
      ?.connected;
  }

  // A game in lanes puts out whoever has been away too long: the host's page says so for
  // their lane, and the pitch judges it (PROTOCOL.md section 5b "Away in a race").
  tick() {
    super.tick();
    this.putOutAway();
  }
  putOutAway() {
    const { game, room } = this;
    if (!this.hall || !this.lanes || this.mode !== "match") return;
    if (!room?.isHost() || room.status !== "open" || !this.mayLane()) return;
    if (!game.racing || game.engine.job || this.rebuilding || this.rebuildWait)
      return;
    if (this.queue.length || game.need?.kind === "over") return;
    const now = room.serverNow();
    this.goneSince ??= new Map();
    for (const [lane, list] of Object.entries(this.match?.players ?? {})) {
      const id = list[0]?.cpu ? null : list[0]?.id;
      if (!id || id === this.you) continue;
      const m = room.members.find((x: Record<string, any>) => x.id === id);
      if (m?.connected) {
        this.goneSince.delete(id);
        continue;
      }
      // (one who left the pitch: since this page saw it)
      if (!this.goneSince.has(id)) this.goneSince.set(id, m?.since ?? now);
      if (now - this.goneSince.get(id)! < tune.laneAwayMs) continue;
      const at = game.engine.need()?.variant?.lanes?.[lane];
      if (!at || at.out || at.time != null) continue;
      // the lane's own clock, when it last acted: whoever went out since came after them
      const t = Math.max(0, at.clock ?? 0);
      // asked again only after as long, should the pitch say they are not
      this.goneSince.set(id, now - tune.laneAwayMs + 5000);
      const a = { type: "variant", act: "leave", lane, t };
      if (game.applyRemote(a)?.ok === false) continue;
      this.onAction(a);
    }
  }

  watchingLine() {
    return this.hall && !this.observe ? T.late : super.watchingLine();
  }

  awayLine(need: any = this.game?.need) {
    if (this.mode !== "match" || !need || need.kind === "over") return "";
    const ctx = this.ctx();
    const actor = shownActor(need, ctx);
    if (!actor || actor === this.you || this.ctxHere.includes(actor)) return "";
    if (actor.startsWith("cpu")) return ""; // a bot is never away
    return this.longDue()
      ? T.longLine(this.nameOf(actor))
      : T.away(this.nameOf(actor));
  }

  // ---------- a week without a throw (PROTOCOL.md section 4e) ----------

  // Whether this player may end the game for the other side now: the pitch says from when,
  // and the engine ends the match at once on that side's resignation while a throw or a
  // choice is its own to make, or in the opening throw when told to (engine 4.0.15).
  longDue() {
    const at = this.room?.claimAt?.();
    if (at == null || this.room.serverNow() < at) return false;
    return !!this.longSide();
  }

  // The other side, where its resignation would end the match at once, else null.
  longSide() {
    const { game } = this;
    const need = game?.need;
    if (this.mode !== "match" || this.observe || this.outOfStep) return null;
    const togo = need?.kind === "togo";
    if (togo && !game.engine.has("resignNow")) return null;
    if (!togo && need?.kind !== "throw" && need?.kind !== "variant")
      return null;
    if (game.phase === "play" || game.engine.job || game.behind()) return null;
    const side = ({ A: "B", B: "A" } as Record<string, any>)[
      playingSide(this.ctx(), this.you)
    ];
    // (the pitch says a time only while the opening throw waits on the other side)
    if (side && togo) return need.thrown?.[side] ? null : side;
    if (!side || need.side !== side) return null;
    return JSON.parse(game.engine.snapshot()).save?.game?.attacker === side
      ? side
      : null;
  }

  // Asked once a visit for each turn that has waited that long, or when it comes to that.
  watchLong() {
    clearTimeout(this.longTimer);
    const at = this.room?.claimAt?.();
    if (this.mode !== "match" || at == null) {
      this.askLong();
      return this.closeLong?.();
    }
    const left = at - this.room.serverNow();
    if (left > 0) {
      this.longTimer = setTimeout(() => this.renderNet(), Math.min(left, DAY));
      return;
    }
    const key = `${this.local.n}:${this.local.seq}`;
    if (this.longAsked === key || !this.longDue()) return;
    this.longAsked = key;
    const { need } = this.game;
    const name =
      need.kind === "togo"
        ? this.game.sideLook(this.longSide()).name
        : this.nameOf(shownActor(need, this.ctx()));
    const close = this.cards.notice({
      kicker: this.mod.name,
      title: T.longTitle(name),
      text: T.longText(name),
      actions: [
        [T.wait, () => this.closeLong?.()],
        [T.end, () => this.endLong(), "go"],
      ],
      test: "mode-long",
    });
    this.closeLong = () => {
      this.closeLong = null;
      close();
    };
  }

  // The pitch says when in what a page is given as it joins: a page left open since the
  // last action asks for it again, a day after that.
  askLong() {
    const key = `${this.local?.n}:${this.local?.seq}`;
    if (this.longAsks === key) return;
    clearTimeout(this.longAskTimer);
    this.longAsks = this.mode === "match" ? key : null;
    if (!this.longAsks || this.observe || this.mod.pace === "race") return;
    this.longAskTimer = setTimeout(() => {
      if (this.longAsks === key && this.longSide()) this.room.resync();
    }, DAY);
  }

  endLong() {
    const side = this.longDue() ? this.longSide() : null;
    this.closeLong?.();
    if (!side) return;
    this.claiming = true;
    try {
      this.game.resign(side, { now: this.game.need.kind === "togo" });
    } finally {
      this.claiming = false;
    }
  }

  countMatch() {}

  // A game begun under rules this page no longer plays: the mode's `rev` moved on while it
  // was played (a deploy, and a reload). The match is out of step for good, so it is said
  // in the mode's own words, never as a fault: the host starts a new game on this pitch,
  // which everybody here plays (NEW GAME is Kubb's NEW MATCH), and the other player waits
  // for that or makes a pitch of their own. Any other out of step is Kubb's card.
  changedRules() {
    const start =
      this.room?.log?.n === this.local?.n ? this.room?.log?.start : null;
    const setup = (this.meta ?? start?.meta)?.setup;
    const was = setup?.variantRev;
    const now = revOf(this.game.engine, this.variant);
    if (was != null && now != null && was !== now) return true;
    if (start?.snap && rulesRefused(this.game.engine, { start: start.snap }))
      return true;
    const rules = setup?.variantOptions?.rules;
    if (rules == null) return false;
    const list = this.game.engine.call("modes", {})?.modes ?? [];
    const def = list.find((m: Record<string, any>) => m.id === this.variant);
    const game = def?.games?.find(
      (g: { id: string; rules: number }) => g.id === setup.game,
    );
    return !!game && game.rules !== rules;
  }

  renderNet() {
    super.renderNet();
    this.watchLong();
    if (this.mode === "match" && this.outOfStep && this.changedRules())
      this.net.textContent = T.changedLine;
  }

  showOutOfStep() {
    if (!this.outOfStep || this.mode !== "match" || !this.changedRules())
      return super.showOutOfStep();
    const r = this.room;
    const host = !!r?.isHost();
    this.outOfStepHost = host;
    this.closeOutOfStep?.();
    // the link was on the screen: this game is not one to send (as when a game begins)
    this.shareSheet?.close();
    this.shareSheet = null;
    const mine = () => {
      this.shut();
      const q = new URLSearchParams(location.search);
      for (const k of ["open", "solo", "resume", "play", "moved"]) q.delete(k);
      q.set("make", "1");
      q.set("variant", this.variant);
      const first = this.mod.pitchGames?.[0]?.id;
      if (first) q.set("game", this.gameId ?? first);
      goTo(`/p/?${q}`);
    };
    const close = this.cards.notice({
      kicker: this.mod.name,
      title: this.mod.changed?.title ?? SOLO_WORDS.changed,
      text: host
        ? T.changedHost(this.mod.name)
        : T.changedGuest(this.mod.name, this.nameOf(r?.host)),
      actions: host
        ? [
            [T.fresh, () => (close(), this.rematch()), "go"],
            [T.home, this.home, "quiet by-back"],
          ]
        : [
            [T.wait, () => close()],
            [T.fresh, mine, "go"],
            [T.home, this.home, "quiet by-back"],
          ],
      test: "mode-changed",
    });
    this.closeOutOfStep = close;
  }

  // A seat here follows the account, so the throw is most likely safe on another of the
  // player's devices: going back to that one comes first.
  lostSealCard(giveUp: () => void) {
    return {
      kicker: this.mod.name,
      title: T.elsewhere,
      text: T.elsewhereText,
      actions: [
        [T.home, this.home, "go"],
        [T.end, giveUp, "quiet"],
      ],
    };
  }

  onNeed(need: Record<string, any>) {
    setTimeout(() => this.drain(), 0);
    this.renderNet();
    this.watchTogo();
    if (this.mode !== "match") return;
    // the friend came while the link was still on the screen: the game has begun
    this.shareSheet?.close();
    this.shareSheet = null;
    if (need.kind !== "over") return;
    this.overSnap ??= this.game.engine.snapshot();
    if (this.mod.end) return; // the mode's own (src/game/mode-host.ts)
    this.cards.notice({
      kicker: this.mod.name,
      title: need.title ?? SOLO_WORDS.over,
      text: need.text ?? null,
      actions: [
        ...(this.observe
          ? []
          : [[SOLO_WORDS.again, () => this.rematch(true), "go"]]),
        [SOLO_WORDS.games, this.games],
        [SOLO_WORDS.home, this.home, "quiet by-back"],
      ],
      test: "mode-over",
    });
  }
}
