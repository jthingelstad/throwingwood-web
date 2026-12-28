// A match's end on a shared pitch: back to the lobby, the winner card and who is on it,
// keeping a guest's match and claiming it, the badge levels on the end card, and the
// replay offered after it (docs/CLIENT.md "Badges" and "Replays"). Methods of Pitch
// (src/net/pitch.ts mixes them in), so `this` is the pitch.
import type { Need } from "../engine/answers.ts";
import type { Pitch } from "./pitch.ts";
import { phrase, sentence } from "../game/translate.ts";
import { botName, saysBot } from "../ui/bot-words.ts";
import { PitchResult } from "./pitch-result.ts";
import { cardOf } from "./finding.ts";
import { optionsOf, isSeat, isReplay } from "./lobby.ts";
import { END_TEXT } from "../ui/end-card.ts";
import { openShareCard } from "../ui/cards.ts";
import { profileSignedIn } from "../game/profile.ts";

import { ReplayPlayer, problemText, replayProblem } from "../replay/player.ts";
import { tagLink } from "./tags.ts";
import { gameEnded } from "./history.ts";
import { keepGuestGame } from "./guest-games.ts";
import { openEmbed, EMBED_ORIGIN } from "../ui/embed.ts";
import { majorMinor, withEngineFor } from "../engine/registry.ts";
import { counter } from "./counts.ts";
import { seatProof } from "./badges.ts";
import { teamsLine } from "./pitch-lines.ts";

export class PitchEnd {
  toLobby(this: Pitch) {
    this.result = null;
    this.clearOutOfStep();
    this.mode = "lobby";
    this.match = null;
    this.matchMm = undefined;
    this.served = false;
    this.engineFailed = null; // the next match tries its engine again
    this.refused = null;
    this.local = { n: null, seq: 0 };
    this.head = null;
    this.queue.length = 0;
    this.aimIn.clear();
    this.control = null;
    this.cards.close();
    this.cards.clearPanel();
    this.game.seat = this.seatFor({ sides: [], cpu: false });
    const next = this.roomEngine().engine;
    const engine = this.engines?.loaded?.(next) ?? this.newestEngine;
    this.game.useEngine(engine);
    const mm = majorMinor(engine.version);
    this.behind(optionsOf(this.room.doc, mm), mm!);
    this.syncView();
    this.lobby.show();
    counter().setKid(false);
    counter().screen("/online/lobby");
    this.renderLobby();
    this.lobby.setReplay(false);
    this.lookForReplay();
  }

  // The finished match's replay as this browser saw it: every action from the start,
  // with the start's info and the snapshot it ended on. null when any part is missing.
  replayHere(this: Pitch) {
    const n = this.local.n;
    if (!this.acts || !this.meta || this.acts.length !== this.local.seq)
      return null;
    const snap = this.overSnap ?? this.game.engine.snapshot();
    const r = {
      ...this.meta,
      n,
      h0: this.h0,
      log: this.acts.map((e: Record<string, any>) => ({
        a: e.a,
        h: e.h,
        ts: e.ts ?? null,
      })),
      snap,
      hash: this.head?.h ?? null,
    };
    if (!isReplay(r)) return null;
    // the emotes seen here, as the pitch keeps them (beside the log, never in it)
    return this.emotesHere?.length ? { ...r, emotes: this.emotesHere } : r;
  }

  onNeed(this: Pitch, need: Need) {
    setTimeout(() => this.drain(), 0);
    this.renderNet();
    this.watchTogo();
    if (this.mode !== "match" || need.kind !== "over") return;
    // (the last action may be ours and on its way: the card does not wait for it, as
    // play never waits for `ok`; a refusal brings the pitch's own end back)
    this.overSnap ??= this.game.engine.snapshot();
    const arrived = this.arrivedOver === this.local.n;
    const data = this.replayHere();
    const m = { ...this.match, n: this.local.n, hash: this.head?.h ?? null };
    if (this.sideHere() && !this.refused) {
      const won = need.winner?.winner;
      gameEnded({
        code: this.code,
        n: m.n,
        winner: won === "A" || won === "B" ? won : null,
      });
    }
    if (this.sideHere() && !this.refused && !arrived) this.keepGuest(need, m);
    // the winner card of a match this device played in, once a match
    // (never an arrival at a match already over: a reload of its result is no finish)
    if (
      this.sideHere() &&
      !this.refused &&
      !arrived &&
      this.countedOver !== m.n
    ) {
      this.countedOver = m.n;
      counter().action(
        this.kidHere() ? "match_finished_kid" : "match_finished_online",
      );
    }
    // the badge moment first, then the winner card, once a match (the MatchEnd board;
    // docs/CLIENT.md "Badges"); the winner card at once when there is no moment
    const winner = () => {
      // still this match's end (not the lobby, not the next match)
      if (this.mode === "match" && this.local.n === m.n)
        this.winnerCard(need, m, data, arrived);
    };
    if (!this.result?.current(m.n)) this.result = new PitchResult(this);
    if (arrived) winner();
    else this.result.badgeMoment(need, m, data, winner);
    // `/p/<code>#<n>` opened on a pitch whose last match is over and not yet back in
    // the lobby (everyone left at the winner card): game n's replay, as in the lobby
    if (arrived) this.openHashGame();
    // arrived part way or after the end: the replay is the api's, offered when it is
    // this match and ends on the same hash
    if (!data) this.result.lookForKept(need, m);
  }

  // A side's name in match `m`: a side of one plays under its player's name, a side of
  // several under its team name.
  sideName(this: Pitch, m: Record<string, any>, side: string) {
    const w = this.game?.need?.winner;
    if (w?.winner === side && w.winnerName)
      return w.winnerName === "Computer" ? this.botName() : w.winnerName;
    const ps = m?.players?.[side] ?? [];
    if (ps.length === 1) return this.headerName(side, 0, ps[0].name);
    return m?.cpu === side ? this.botName() : this.teamNameOf(side);
  }

  // The side the game plays, by the match's bot level: "Club Bot" (src/ui/bot-words.ts).
  botName(this: Pitch, mm: any = this.matchMm) {
    return botName(this.botLevel(mm));
  }

  botLevel(this: Pitch, mm: any = this.matchMm) {
    try {
      return optionsOf(this.room.doc, mm)?.computer ?? null;
    } catch {
      return null;
    }
  }

  // The winning side's pictures, by the match's players (3.0), or null.
  winnerFaces(this: Pitch, need: Need, m: Record<string, any>) {
    const side = need?.winner?.winner;
    if (!this.pitches || (side !== "A" && side !== "B")) return null;
    if (m?.cpu === side) return [{ bot: this.botLevel() ?? "club" }];
    const ps = m?.players?.[side] ?? [];
    const out = ps
      .map((p: Record<string, any>) =>
        p?.cpu && !p?.id
          ? { bot: p.level ?? this.botLevel() ?? "club" }
          : this.faceOf(p?.id, p?.level ?? null),
      )
      .filter(Boolean);
    return out.length ? out : null;
  }

  winnerCard(
    this: Pitch,
    need: Need,
    m: Record<string, any>,
    data: any,
    arrived: any,
  ) {
    // PLAY AGAIN is every player's (engine 1.13.1; before, the host's REMATCH): the
    // host's browser starts the match. An observer only watches. One card in place of
    // three since the 3.0 polish (the MatchEnd board, src/ui/end-card.ts): HOME and the
    // score sheet are on MENU above it; LOBBY stays for a player, the way back to the
    // lobby without starting the next game.
    const player = !this.observe;
    const me = this.sideHere();
    const shareOpts = {
      embed: data ? () => this.showEmbed(m.n) : null,
      link: this.linkFor(m.n),
    };
    const rec = this.record;
    const house = !!this.room?.doc?.house;
    const label = rec?.quick ? END_TEXT.quick : this.pitchTitle();
    this.endCardN = m.n;
    this.endCard = this.cards.end({
      need,
      me,
      sides: this.endSides(m),
      head: label ? { label } : null,
      share: () => openShareCard(this.ui, shareOpts),
      replay: data ? () => this.watch(data) : null,
      lead: arrived && data ? "replay" : "again",
      again: player ? { run: () => this.rematch(true) } : null,
      extra: player
        ? [
            [phrase("LOBBY"), () => this.rematch(false), "winner-lobby"],
            ...(this.playOther()
              ? [[phrase("SOMETHING ELSE"), this.playOther(), "winner-other"]]
              : []),
          ]
        : [],
      home: this.home,
      note: player ? null : phrase("The players start the next game."),
      teams: arrived
        ? teamsLine(m.players, (s: string, k: number, name: any) =>
            this.headerName(s, k, name),
          )
        : null,
    });
    // FOLLOW: signed in, on a lasting pitch they do not follow yet (only on a tap,
    // Jamie, 2026-12-11), never a house pitch, a Quick Pitch or one that faded
    if (
      this.signedIn &&
      this.finding &&
      rec &&
      !rec.quick &&
      !house &&
      rec.faded == null &&
      label
    )
      this.offerFollow(this.endCard, label);
    // a card made again (the kept replay come in, REPLAY's way back): the badge row, the
    // chips row or the guest's strip the first one had
    this.result?.endExtrasAgain(m.n);
  }

  // FOLLOW by the pitch's name on the end card, once the api says it is not followed.
  async offerFollow(this: Pitch, card: any, label: string) {
    let list: any = null;
    try {
      list = await this.finding.watching();
    } catch {
      return;
    }
    if (this.endCard !== card) return;
    if (list.some((w: Record<string, any>) => w.code === this.code)) return;
    card.setFollow(() => this.finding.watch(this.code), label);
  }

  // The sides of match m as the end card shows them: each player's name and face, a
  // bot as "<Level> Bot"; a tap opens their sheet (openPlayer).
  endSides(this: Pitch, m: Record<string, any>) {
    const out: Record<string, any> = { A: [], B: [], names: {} };
    const members = this.room?.members ?? [];
    for (const side of ["A", "B"]) {
      const ps = m?.players?.[side] ?? [];
      ps.forEach((p: Record<string, any>, k: number) => {
        if (!p) return;
        const bot = (p.cpu && !p.id) || m?.cpu === side || isSeat(p.id);
        const level = p.level ?? this.botLevel() ?? "club";
        const card = bot
          ? null
          : cardOf(members.find((x: Record<string, any>) => x.id === p.id));
        const name = bot
          ? saysBot(p.name)
            ? p.name
            : botName(level)
          : (card?.name ?? this.headerName(side, k, p.name));
        out[side].push({
          name,
          // an account's first name in the headline ("Kai wins"); a made name whole
          short: card?.name ? String(card.name).split(" ")[0] : null,
          face: bot
            ? { bot: level }
            : (this.faceOf(p.id, p.level ?? null) ?? {}),
          open: p.id
            ? () =>
                this.openPlayer(p.id, {
                  side,
                  level: bot ? level : null,
                  page: true,
                })
            : null,
        });
      });
      // the bot that took a side nobody sat on is in the match's `cpu` alone
      if (!ps.length && m?.cpu === side)
        out[side].push({
          name: this.botName(),
          short: null,
          face: { bot: this.botLevel() ?? "club" },
          open: null,
        });
      out.names[side] =
        m?.cpu === side ? this.botName() : this.sideName(m, side);
    }
    return out;
  }

  // A guest's seat in game m (signed out, accounts on): kept on this device for Your
  // games and claimed for the account once they sign in (src/net/guest-games.ts), with
  // the seat's proof worked out now from the member key.
  async keepGuest(this: Pitch, need: Need, m: Record<string, any>) {
    if (profileSignedIn() === true || !this.room?.key) return;
    const me = this.sideHere();
    const w = need?.winner?.winner;
    const sides: any = this.endSides(m);
    const them = me === "A" ? "B" : "A";
    let proof: any = null;
    try {
      proof = await seatProof(this.code, m.n, this.room.key);
    } catch {
      proof = null;
    }
    const rec = this.record;
    keepGuestGame({
      kind: "pitch",
      code: this.code,
      n: m.n,
      proof,
      won: w === "A" || w === "B" ? w === me : null,
      vs: sides[them].map((p: Record<string, any>) => p.name),
      with: sides[me]
        .filter(
          (p: Record<string, any>) => p.name !== this.lobbyNameOf(this.you),
        )
        .map((p: Record<string, any>) => p.name),
      pitch: {
        name: rec?.quick ? null : this.pitchName(),
        tag: this.pitchTag(),
        scene: rec?.scene ?? this.room?.doc?.scene ?? null,
      },
    });
  }

  // ---------- the badge levels on the end card (docs/CLIENT.md "Badges") ----------

  // This seat of match n kept for the signed-in account (POST account/claim), with the
  // proof of the member key this browser holds for the pitch. The match may not be kept
  // whole yet (its last pushes on their way): asked again a few times.
  async claimMatch(this: Pitch, n: number, tries = 0): Promise<any> {
    const b = this.badges;
    const key = this.room?.key;
    if (!b || !key) return null;
    const proof = await seatProof(this.code, n, key);
    try {
      return await b.api.claim({ pitch: this.code, n, proof });
    } catch (err) {
      if (err?.code === "not-yet" && tries < 4) {
        await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
        return this.claimMatch(n, tries + 1);
      }
      if (err?.code === "claimed") return { claimed: true };
      throw err;
    }
  }

  // ---------- a replay ----------

  // Why a kept match will not play here: "old" (made on an engine the site no longer
  // carries), "names" (a name the game did not make) or null (src/replay/player.ts).
  replayIssue(this: Pitch, r: any) {
    return replayProblem(r, {
      engines: this.engines?.newest ? this.engines : null,
      engine: this.newestEngine,
    });
  }

  // A kept replay as the api answers it: one this engine reads, or one made on an
  // engine the site no longer carries (shown with the one sentence, never played).
  keptCheck(this: Pitch, r: any) {
    return this.replayIssue(r) === "old" || isReplay(r);
  }

  // The one sentence for a kept match that will not play, over whatever is up.
  replayRefused(this: Pitch, why: any) {
    this.note("replay-refused", why);
    const close = this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: phrase("Cannot replay this match"),
      text: problemText(why),
      actions: [
        [
          phrase("OK"),
          () => {
            close();
            // back to what was up: the lobby, or the winner card
            if (this.mode === "lobby") this.lobby?.show();
            else if (this.game.need?.kind === "over")
              this.onNeed(this.game.need);
          },
          "go",
        ],
      ],
      test: "replay-refused",
    });
  }

  // WATCH REPLAY (the winner card) or WATCH THE LAST MATCH (the lobby): the match
  // played again here (src/replay/player.ts), read only. The pitch stays joined; its
  // news is looked at again at BACK TO THE PITCH.
  watch(this: Pitch, data: any) {
    if (
      this.mode !== "match" &&
      this.mode !== "lobby" &&
      this.mode !== "sealed"
    )
      return;
    const why = this.replayIssue(data);
    if (why) return this.replayRefused(why);
    // the match's own engine: at once when it is loaded (the newest always is), else
    // once it has loaded, if the page is still where it was
    const from = this.mode;
    return withEngineFor(
      this.engines,
      data.engine,
      this.game.engine,
      (engine: any) => {
        if (this.mode === from) this.playReplay(data, engine);
      },
    );
  }

  playReplay(this: Pitch, data: any, engine: any) {
    this.replayFrom = this.mode;
    this.mode = "replay";
    counter().screen("/replay");
    this.lobby?.hide();
    this.cards.close();
    this.cards.clearPanel?.();
    this.syncView();
    this.replay = new ReplayPlayer({
      game: this.game,
      root: this.ui,
      data,
      home: this.home,
      menu: this.menu,
      close: () => this.endReplay(),
      embed: () => this.showEmbed(data.n),
      link: this.linkFor(data.n, data.tag),
      engine,
    });
    this.replay.start();
    this.note("replay", data.n);
  }

  // SCORE SHEET (the winner card, MENU): the match on screen, from the Game's engine,
  // which is the match's own while it is on screen (docs/ENGINES.md).
  openSheet(this: Pitch) {
    return this.sheet?.();
  }

  // EMBED: the HTML that shows this pitch's match on another site.
  // n: one game of the pitch (its replay's embed), else the pitch's last
  showEmbed(this: Pitch, n: any = null) {
    openEmbed(this.ui, { game: this.game, code: this.code, n });
  }

  // The pitch's address, as its share card gives it.
  get link() {
    return `${EMBED_ORIGIN}/p/${(this as unknown as Pitch).code}`;
  }

  // One game's address: its tag's page when the game has a tag (3.0: the replay's
  // `tag`, else its line in the pitch's games), else the pitch's with `#<n>`
  // (src/replay/games.ts).
  linkFor(this: Pitch, n: number, tag: any = null) {
    const t =
      tag ??
      (n
        ? this.pitchGames?.find?.((l: Record<string, any>) => l.n === n)?.tag
        : null);
    return tagLink(EMBED_ORIGIN, t) ?? (n ? `${this.link}#${n}` : this.link);
  }

  endReplay(this: Pitch) {
    const p = this.replay;
    if (!p) return;
    this.replay = null;
    p.destroy();
    const from = this.replayFrom;
    this.mode = from;
    if (from === "sealed") {
      this.adoptSnap(this.sealed.snap, this.sealed.n); // the winner card again (sealedCard)
      return;
    }
    if (from === "match") {
      // back where the match was (the snapshot the Game held is the engine's now: the
      // replay played on it), then the pitch as it is now
      this.syncView();
      if (this.overSnap) this.adoptSnap(this.overSnap);
      this.catchUp(true);
      return;
    }
    if (from === "lobby") this.toLobby();
    this.catchUp(true);
  }
}
