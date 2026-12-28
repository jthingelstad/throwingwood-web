import type { Need } from "../engine/answers.ts";
import type { ApiAnswers } from "./api-answers.ts";
import type { Pitch } from "./pitch.ts";
import { phrase, sentence } from "../game/translate.ts";
import { localize } from "../game/messages.ts";
// The ways into a pitch and the cards on its door: the welcome (src/ui/welcome.ts), the
// PIN (src/ui/pin.ts; PROTOCOL.md 4c), joining, watching or switching, a join refused, a
// pitch open elsewhere or gone, and a shared match that is sealed or expired. Methods of
// Pitch (src/net/pitch.ts mixes them in), so `this` is the pitch.
import { botLevelOf } from "../ui/bot-words.ts";
import { PitchError } from "./pitch-client.ts";
import { ACTIVE_TEXT } from "../ui/active-words.ts";
import { findingApi, houseNames } from "./finding.ts";
import { apiCall } from "./api.ts";
import { listQuery, readList } from "./pitch-list.ts";
import { goneCard } from "../ui/gone-pitch.ts";
import { backyardLine } from "../ui/pick-pitch.ts";
import { lobbyOf, optionsOf, isSeat } from "./lobby.ts";
import { LOBBY_TEXT } from "../ui/lobby.ts";
import { welcomeCard } from "../ui/welcome.ts";
import { pinGate } from "../ui/pin.ts";
import { prefs } from "../game/prefs.ts";
import { EXPIRED_REPLAY, expiredTitle, problemText } from "../replay/player.ts";
import { replayFrom } from "../replay/fetch.ts";
import { engineFor } from "../engine/registry.ts";
import { sceneId, sceneName } from "../render/scenes.ts";
import { goTo, reload } from "../game/leave-guard.ts";
import { playerDefault } from "../game/names.ts";
import { pinPitchShown } from "./pitch-names.ts";
import { teamsLine } from "./pitch-lines.ts";
import { START_PITCH } from "./pitch-rules.ts";

export class PitchDoors {
  // ---------- the welcome (src/ui/welcome.ts) ----------

  showWelcome(this: Pitch) {
    if (!this.welcome)
      this.welcome = welcomeCard({
        name: this.game.playerName,
        profile: this.cardName ?? null,
        // SIGN IN comes back here, signed in (the Join board)
        signIn:
          this.accounts && this.signIn
            ? async () => {
                const room = this.room;
                if (!(await this.signIn())) return;
                if (room && this.room === room) await this.joinSignedIn(room);
              }
            : null,
        back: () => this.home(),
        host: null,
        // the scene's picture, drawn by the game (2.1.2: the pitch first)
        game: this.game,
        join: () => this.endWelcome(),
        watch: () => this.justWatch(),
        howto: this.howto
          ? () => {
              this.welcomeClose?.();
              this.howto(() => this.welcoming && this.showWelcome());
            }
          : null,
      });
    this.welcomeClose = this.cards.show(this.welcome.el, this.game, {
      onClose: () => {
        this.welcomeClose = null;
        this.game.showScene?.(null);
      },
    });
    this.welcomeHost();
  }

  // The welcome's "<host> invited you": the host's name as the lobby shows it, once
  // the pitch says who the host is (and it is not this browser).
  welcomeHost(this: Pitch) {
    const r = this.room;
    const host = r?.host && r.host !== r.you ? this.lobbyNameOf(r.host) : null;
    this.welcome?.setHost(host);
    // the pitch first (2.1.2, the Arriving board): its name, scene and who is on a side
    if (!this.welcome?.setPitch || !r?.doc) return;
    const shown = this.welcomePitch(r.doc);
    const l = lobbyOf(r.doc);
    const here = new Set(r.members.map((m: Record<string, any>) => m.id));
    const people: any[] = [];
    for (const side of ["A", "B"])
      for (const id of l.teams[side])
        if (id !== r.you && (here.has(id) || isSeat(id)))
          people.push({
            name: isSeat(id) ? this.seatName(id) : this.lobbyNameOf(id),
            side,
            face: this.faceOf(id),
          });
    // the pitch behind the card in the pitch's scene, as behind the lobby (QA
    // 2026-12-10: it stood in Park, whatever the pitch's scene)
    if (this.welcomeClose && shown.scene) this.game.showScene?.(shown.scene);
    this.welcome.setPitch({
      ...shown,
      people,
      pin: this.record?.pin === true || !!r.pinOn,
    });
  }

  // The pitch's name and scene on the welcome (a game mode's own: src/modes/pitch.ts).
  welcomePitch(this: Pitch, doc?: any): any {
    let scene = "day";
    try {
      scene = sceneId(optionsOf(doc).scene)!;
    } catch {
      scene = "day";
    }
    return {
      // a Quick Pitch's head says so, never its tag (the States board)
      name: this.record?.quick ? LOBBY_TEXT.quick : this.pitchTitle(),
      // and nobody can follow one: it ends a day after everyone leaves
      follow: !this.record?.quick,
      scene,
      sceneName: sceneName(scene),
    };
  }

  // JOIN THE GAME: the lobby, where a side is picked.
  endWelcome(this: Pitch) {
    if (!this.welcoming) return;
    this.welcoming = false;
    this.welcomeClose?.();
    if (this.mode === "lobby") {
      this.lobby.show();
      this.renderLobby();
    }
  }

  // ---------- the PIN (src/ui/pin.ts; PROTOCOL.md 4c) ----------

  // The pitch refused the join for its PIN: needed, wrong or wait. The gate stands over
  // the page until a join with the right PIN is taken (onReady closes it).
  askPin(
    this: Pitch,
    { why, retry, pitch }: { why?: any; retry?: any; pitch?: any },
  ) {
    clearTimeout(this.stuckTimer);
    // the link carried the PIN: join with it once, and ask only if it was not it
    if (why === "needed" && this.linkPin && !this.pinGateUi) {
      const pin = this.linkPin;
      this.linkPin = null;
      if (this.room) {
        this.room.joinWithPin(pin);
        return;
      }
    }
    if (this.pinGateUi) {
      this.pinGateUi.ask(why, retry);
      return;
    }
    this.welcomeClose?.();
    const gate = pinGate(this.ui, {
      pitch: pinPitchShown(pitch, (a) =>
        this.game.engine.call("names.check", a),
      ),
      game: this.game,
      onJoin: (digits: string) => this.room?.joinWithPin(digits),
      // a player may watch instead; watching asks for the PIN too
      onWatch: this.observe ? null : () => this.justWatch(),
      onCancel: () => this.home(),
    });
    this.pinGateUi = gate;
    // the page under it is inert while it stands (as the other sheets)
    this.pinInert = [...this.ui.children].filter(
      (c) => c !== gate.el && !c.inert,
    );
    for (const c of this.pinInert) c.inert = true;
    if (why !== "needed") gate.ask(why, retry);
  }

  // welcome: show the welcome card after (a join taken), not after a failed one
  closePinGate(this: Pitch, { welcome = true }: { welcome?: boolean } = {}) {
    if (!this.pinGateUi) return;
    this.pinGateUi.close();
    this.pinGateUi = null;
    for (const c of this.pinInert ?? []) c.inert = false;
    this.pinInert = null;
    if (welcome && this.welcoming) this.showWelcome();
  }

  // The host's PIN: sent to the pitch and kept in memory on this device only, to show
  // here for the life of the pitch (never stored)
  setPin(this: Pitch, pin: string | null) {
    if (!this.room?.isHost()) return;
    if (!this.room.setPin(pin)) return;
    this.pinDigits = pin;
  }

  // JUST WATCH: the same link as an observer (docs/OBSERVER.md). The page joined as a
  // player behind the welcome (to say who invited it); that member leaves the pitch
  // first, so the visitor is one member, the observer, and not also a player left
  // behind away (QA play-through 2026-12-02: "Plucky Poplar, Plucky Poplar II").
  justWatch(this: Pitch) {
    this.switchRole(true);
  }

  // JOIN THIS PITCH (an observer): the same link without ?observe=1, the lobby. The
  // observer member leaves first, as above.
  joinPitch(this: Pitch) {
    this.switchRole(false);
  }

  // The same link as an observer or not: this page's member leaves the pitch for good
  // (`leave`, PROTOCOL.md: the member is forgotten), then the page loads as the other.
  switchRole(this: Pitch, observe: boolean) {
    this.welcoming = false;
    this.room?.leave();
    const u = new URL(location.href);
    if (observe) u.searchParams.set("observe", "1");
    else u.searchParams.delete("observe");
    goTo(u.toString());
  }

  joinFailed(this: Pitch, err: any) {
    // a join refused after the PIN (full, no-pitch): the notice is the visitor's to
    // read, not under the gate
    this.closePinGate({ welcome: false });
    if (!this.shut()) return;
    if (err instanceof PitchError && err.code === "lookup") {
      return this.cards.notice({
        kicker: sentence`PITCH ${this.code}`,
        title: phrase("Could not open this pitch"),
        text: phrase("The pitch could not be looked up. Try this link again."),
        actions: [
          [phrase("TRY AGAIN"), reload, "go"],
          [phrase("HOME"), this.home],
        ],
        test: "join-lookup",
      });
    }
    let code = err instanceof PitchError ? err.code : "error";
    if (code === "house") return this.toHouseCopy(err.go);
    if (code === "bad-pitch" || code === "bad-member") code = "bad-room";
    // the host took this browser off the pitch (now, or before: it is refused again)
    if (code === "replaced" && (err.kicked || this.room?.kicked))
      code = "kicked";
    // another device of the account is in use (API.md "The device in use")
    if (code === "elsewhere") return this.showElsewhere(reload);
    if (code === "faded")
      return this.showGone(
        err.pitch?.quick || this.record?.quick ? "quick" : "faded",
        err.pitch ?? null,
      );
    // a dead link (the Join board): what happened, and a game to play instead
    if (code === "no-pitch") return this.noPitch();
    // a game mode's pitch, by a link that does not say so
    if (code === "update" && err.why === "variant" && this.openMode)
      return this.openMode(this.code).then(
        (went: any) => went || this.joinNotice(code, err),
      );
    return this.joinNotice(code, err);
  }

  joinNotice(this: Pitch, code: string, err: any) {
    // the States board's lines (the same on the web and iPhone)
    const text = {
      full: phrase(
        "This pitch is full. Watch it: a watcher can take a seat when one opens.",
      ),
      "bad-room": phrase(
        "That is not a pitch's link. Pitch links come from Start a pitch on the home page.",
      ),
      "no-pitch": phrase(
        "No pitch with that code. It may have closed: a pitch closes 30 days after its last game.",
      ),
      replaced: phrase(
        "This pitch is open in another tab or window of this browser.",
      ),
      kicked: phrase("The host took you off this pitch."),
      update: phrase(
        "This pitch plays on a newer Throwing Wood. Reload to get it, then join again.",
      ),
    }[code];
    this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title:
        code === "full"
          ? phrase("This pitch is full")
          : code === "bad-room" || code === "no-pitch"
            ? phrase("No such pitch")
            : code === "replaced"
              ? phrase("Open somewhere else")
              : code === "kicked"
                ? phrase("Taken off this pitch")
                : code === "update"
                  ? phrase("Update needed")
                  : phrase("Could not join"),
      text:
        text ||
        sentence`Something went wrong joining the pitch (${String(err?.message || err)}).`,
      actions:
        code === "kicked"
          ? [[phrase("HOME"), this.home, "go"]]
          : [
              code === "replaced"
                ? [phrase("USE IT HERE"), reload, "go"]
                : code === "update"
                  ? [phrase("RELOAD"), reload, "go"]
                  : code === "full" && !this.observe
                    ? [phrase("WATCH"), () => this.switchRole(true), "go"]
                    : code === "no-pitch" || code === "bad-room"
                      ? // the States board: JOIN ANOTHER, Join with a code (2.1.2)
                        [phrase("JOIN ANOTHER"), () => this.joinAnother(), "go"]
                      : [
                          phrase("START A PITCH"),
                          () => goTo(START_PITCH),
                          "go",
                        ],
              [phrase("HOME"), this.home],
            ],
      test: `join-${code}`,
    });
  }

  // This page is off the pitch for good; false when it already was.
  shut(this: Pitch) {
    clearTimeout(this.stuckTimer);
    clearTimeout(this.togoTimer);
    clearInterval(this.timer);
    this.forgetRace?.();
    clearInterval(this.aimTimer);
    if (this.mode === "gone") return false;
    this.stopEmotes?.();
    this.mode = "gone";
    this.lobby?.hide();
    return true;
  }

  // Nobody has used this code, or (a pitch server before 70) it plays a game mode this
  // link does not name: that is opened instead (openMode, main.ts).
  async noPitch(this: Pitch): Promise<any> {
    if (await this.openMode?.(this.code)) return;
    // A watch link can lose its mode too. If it really is an empty pitch, a
    // finished game may still be there to watch.
    if (this.observe) return this.nothingToWatch();
    this.showGone("closed");
  }

  // Another device of the account is the one in use (Jamie, 2026-12-19; API.md "The
  // device in use"): this one stays signed in, and USE HERE makes it the one in use,
  // then joins again.
  showElsewhere(this: Pitch, reload: () => void, text: any = ACTIVE_TEXT.line) {
    const T = ACTIVE_TEXT;
    this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: T.title,
      text,
      actions: [
        [
          T.useHere,
          async () => {
            try {
              await (
                this.finding ?? findingApi({ base: this.accountUrl })
              ).useHere();
              reload();
            } catch {
              this.showElsewhere(reload, localize("active.failed"));
            }
          },
          "go",
        ],
        [T.home, this.home],
      ],
      test: "join-elsewhere",
    });
  }

  // A dead link (the Join board, "A dead link"): a pitch the pitch server closed (30
  // days with no game), a 3.0 pitch whose record faded (90 days with no game, or its
  // maker pulled up stakes; PROTOCOL.md 4d), or a Quick Pitch a day after its last
  // player left. One line on what happened, then the Backyard and the top two of the
  // ranked list, and PICK A PITCH; its maker sees OPEN AGAIN instead.
  async showGone(this: Pitch, why: any, pitch: any = null) {
    const base = this.accountUrl ?? null;
    // a faded pitch's refusal names only its name and scene: its maker is known from
    // the record, read here with the sign-in when the page has not read it yet
    if (why === "faded" && !this.record && base)
      try {
        const answer = await apiCall<ApiAnswers["GET /pitch/{code}"]>({
          base,
          call: `pitch/${encodeURIComponent(this.code)}`,
          credentials: "same-origin",
        });
        if (answer?.pitch) this.record = answer.pitch;
      } catch {
        // not known: the list, as for anyone
      }
    const rec = this.record;
    const scene = sceneId(pitch?.scene ?? rec?.scene ?? "day");
    this.game.showScene?.(scene);
    const mine = why === "faded" && rec?.mine === true && !!base;
    const solo = prefs.get("solo", null);
    const card = goneCard({
      scene,
      why,
      backyard: {
        href: "/p/?solo=1&play=1",
        scene: solo?.scene ?? "day",
        line: backyardLine(solo, (id: string) => sceneName(sceneId(id))),
      },
      onBack: () => this.home(),
      onPick: () => this.home(),
      openAgain: mine
        ? async () => {
            // the pitch card's call (src/net/finding.ts openAgain)
            await findingApi({ base }).openAgain(this.code);
            location.reload();
          }
        : null,
      sceneName: (id: string) => sceneName(sceneId(id)),
      house: houseNames(this.game.engine),
    });
    this.cards.show(card.el, this.game, { modal: true });
    if (mine || !base) return;
    apiCall({
      base,
      call: "pitches/list",
      query: listQuery({
        filter: "all",
        modes: this.pitches && !!this.others?.any?.(),
      }),
    })
      .then((answer) => card.setRows(readList(answer).pitches))
      .catch(() => {});
  }

  // ---------- a shared match ----------

  // A match against the computer shared from a winner card (docs/CHECKS.md, backend/api
  // `share`) is a sealed pitch: it is watched, never joined. Its page shows the finished
  // match from the api's kept replay, as a browser arriving after a pitch's end sees it:
  // the result, WATCH REPLAY, the score sheet and EMBED. No lobby, seats or rematch.
  // join: an observer at a finished pitch the pitch server has since wiped (not sealed,
  // nobody on it; nothingToWatch) sees its kept match the same way, with JOIN THIS PITCH
  // (the lobby, where a new match can start) in place of a rematch.
  async showSealed(this: Pitch, { join = false }: { join?: boolean } = {}) {
    this.mode = "sealed";
    this.sealedJoin = join;
    if (this.keptBeforeJoin?.expired) return this.showExpired({ join });
    const r = replayFrom(this.keptBeforeJoin, (r) => this.keptCheck(r));
    if (this.mode !== "sealed") return;
    // a kept match that will not play here: an observer hears there is no game
    if (!r && join) {
      this.mode = "lobby";
      return this.noGame();
    }
    // A kept snapshot can only be restored on its own engine. An engine
    // download that fails can be retried from the same card as a missing replay.
    const why = r && this.replayIssue(r);
    let engine;
    if (r && !why) {
      try {
        engine = await engineFor(this.engines, r.engine, this.game.engine);
      } catch (error) {
        this.note("engine-failed", r.engine, String(error));
      }
      if (this.mode !== "sealed") return;
    }
    if (!r || (!why && !engine)) {
      this.stopEmotes?.();
      this.mode = "gone";
      this.cards.notice({
        kicker: sentence`PITCH ${this.code}`,
        title: phrase("Could not show the match"),
        text: phrase(
          "This pitch is a shared match, and it could not be loaded just now. Try again in a moment.",
        ),
        actions: [
          [phrase("TRY AGAIN"), reload, "go"],
          [phrase("HOME"), this.home],
        ],
        test: "sealed-missing",
      });
      return;
    }
    // a shared match made on an engine the site no longer carries (or with a name
    // the game did not make): the one sentence (docs/ENGINES.md "Looking back at a
    // match")
    if (why) {
      this.stopEmotes?.();
      this.mode = "gone";
      this.note("sealed-refused", why);
      this.arrivedOver = r.n;
      this.cards.notice({
        kicker: sentence`PITCH ${this.code}`,
        title: phrase("Cannot replay this match"),
        text: problemText(why),
        actions: [[phrase("HOME"), this.home, "go"]],
        test: "sealed-old",
      });
      return;
    }
    this.sealed = r;
    this.arrivedOver = r.n;
    this.note("sealed", r.n);
    this.game.seatForNeed = null;
    this.game.whoActs = () => null;
    this.game.sideFace = null;
    this.cards.who = () => null;
    this.game.onNeed = (need: Need) => {
      if (this.mode === "sealed" && need?.kind === "over")
        this.sealedCard(need);
    };
    this.game.useEngine(engine);
    this.adoptSnap(r.snap, r.n);
  }

  // A kept match past the replay window (src/replay/window.ts; the api answers
  // `expired` and the match's `result`, its names checked there): the result, the day
  // it ended and one sentence. No engine is loaded and nothing is played.
  showExpired(this: Pitch, { join = false }: { join?: boolean } = {}) {
    const kept = this.keptBeforeJoin;
    this.stopEmotes?.();
    this.mode = "gone";
    this.note("expired", kept.sealed ? "sealed" : "kept");
    const n = Number.isInteger(kept.n) ? kept.n : null;
    if (n !== null) this.arrivedOver = n;
    this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: expiredTitle(kept.result),
      text: phrase(EXPIRED_REPLAY),
      actions: [
        ...(join
          ? [[phrase("JOIN THIS PITCH"), () => this.joinPitch(), "go"]]
          : []),
        [phrase("HOME"), this.home, join ? "" : "go"],
      ],
      test: "replay-expired",
    });
  }

  sealedCard(this: Pitch, need: Need) {
    const r = this.sealed;
    this.cards.winner(need, {
      rematch: this.sealedJoin ? () => this.joinPitch() : null,
      again: phrase("JOIN THIS PITCH"),
      sheet: this.sheet ? () => this.openSheet() : null,
      home: this.home,
      replay: () => this.watch(r),
      embed: () => this.showEmbed(),
      link: this.link,
      first: true,
      // the kept replay passed names.check whole (replayIssue above)
      teams: teamsLine(
        r.players,
        (_: any, k: number, name: string) => name ?? playerDefault(k + 1),
      ),
      botLevel: botLevelOf(r.start),
    });
  }

  solo(this: Pitch) {
    const u = new URL(location.href);
    u.searchParams.set("solo", "1");
    goTo(u.toString());
  }
}
