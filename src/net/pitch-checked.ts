// A shared match checked move by move (engine 1.5.0; docs/MULTIPLAYER.md): whom this
// browser trusts, a match rebuilt from its log, waiting for a log, out of step, the blind
// throw to go kept across a reload, a kick, and adopting a match or a snapshot. Methods of
// Pitch (src/net/pitch.ts mixes them in), so `this` is the pitch.
import type { Doc } from "./types.ts";
import type { Need, Sides } from "../engine/answers.ts";
import type { Pitch } from "./pitch.ts";
import { phrase, sentence } from "../game/translate.ts";
import { outOfStepCard, kickCard } from "../ui/out-of-step.ts";
import { backToLobby } from "./lobby.ts";
import { controlFor, senderMay } from "./seats.ts";
import { h } from "../ui/dom.ts";
import { NAMES_REPLAY } from "../replay/player.ts";
import { NamesRefused } from "../engine/index.ts";
import { tune } from "./pitch-tune.ts";
import { typedFromPlayers } from "./pitch-rules.ts";
import { NO_CONTROL, NO_PLAYERS } from "./pitch-lines.ts";

const BLIND_KEY = "kubb.blind.";
// a pitch nobody is on is wiped after 30 days, its match long over
const BLIND_DAYS = 30;
const BLIND_MAX = 40;

// The sealed batons of pitches long gone, and the oldest past BLIND_MAX, taken off this
// device; `keep` never. One kept before they had a time counts as the oldest.
export function pruneBlind(storage: any, keep: string, now = Date.now()) {
  const all: any[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(BLIND_KEY) || key === keep) continue;
    let at = 0;
    try {
      at = JSON.parse(storage.getItem(key))?.at ?? 0;
    } catch {
      at = -1; // unreadable: of no use
    }
    all.push({ key, at });
  }
  all.sort((a, b) => b.at - a.at);
  all.forEach(({ key, at }: { key?: any; at?: any }, i) => {
    const old = at !== 0 && now - at > BLIND_DAYS * 24 * 3600 * 1000;
    if (old || i >= BLIND_MAX - 1) storage.removeItem(key);
  });
}

const TOGO_STUCK =
  "The throw for first could not be finished, so that game has no result.";

// Whether `need` is a blind throw to go with a resignation waiting, every side's baton
// committed, and one still not shown.
export function resignedStuck(need: any) {
  if (need?.kind !== "togo" || !need.blind || !need.resignPending) return false;
  const { committed = {} } = need.blind;
  const thrown = need.thrown ?? {};
  const sides = ["A", "B"].filter((s) => !need.throwers?.[s]?.cpu);
  return (
    sides.every((s) => thrown[s] || committed[s]) &&
    sides.some((s) => !thrown[s])
  );
}

export class PitchChecked {
  // ---------- engine 1.5.0: checked move by move ----------

  // Whether this match is played under engine 1.5's checks: this page plays it, and the
  // pitch has not refused it. Every engine the web carries (3.2 on) has applyFrom and
  // rebuild, so the match's own engine is not asked.
  trusted(this: Pitch) {
    return (
      this.mode === "match" &&
      !this.refused &&
      !this.served && // (the pitch checked every move of one it plays)
      this.matchMm !== undefined
    );
  }

  // Every member who has been host during this match (the socket keeps them with the
  // log), else the host now.
  matchHosts(this: Pitch) {
    const L = this.room?.log;
    const hosts = L && L.n === this.local.n ? (L.start?.hosts ?? []) : [];
    const now = this.room?.host;
    return now && !hosts.includes(now) ? [...hosts, now] : [...hosts];
  }

  // applyFrom's ctx for a queued action: the host as of its frame, or every host of the
  // match for one replayed in a resume; the match's players (read only for a start
  // whose players carry no key).
  trustCtx(this: Pitch, e: Record<string, any>) {
    return {
      host: e.host ?? e.hosts ?? this.matchHosts(),
      players: this.match?.players ?? NO_PLAYERS,
    };
  }

  // A match on an engine before 1.5.0: an action whose sender may not send it is
  // refused before it is applied (senderMay, the same rule as 1.5's), and the match is
  // out of step. Returns whether it was refused.
  senderRefused(this: Pitch, e: Record<string, any>) {
    let need: any = null;
    try {
      need = this.game.engine.need();
    } catch {
      return false;
    }
    const ctx = { ...this.ctx(), host: e.host ?? e.hosts ?? this.matchHosts() };
    let may = false;
    try {
      may = senderMay(e.action, need, ctx, e.from, this.matchMm);
    } catch (err) {
      this.note("sender-check", String(err?.message || err));
      return false;
    }
    if (may) return false;
    this.local.seq = e.seq - 1;
    this.goOutOfStep({
      why: "not a sender of this action",
      refused: "sender",
      seq: e.seq,
      from: e.from,
    });
    return true;
  }

  // The match made again from its start and the pitch's log (engine 1.5.0's rebuild),
  // and the offered head `m` (its seq, hash and snapshot) verified against it, never
  // taken. Verified: in step on the rebuilt state, the log whole here. Otherwise the
  // match is out of step and stays on the last good state. Waits for the log when it
  // is not here yet (the socket's `log` pages follow a full state; onLog).
  rebuildMatch(this: Pitch, m: Record<string, any>) {
    const L = this.room?.log;
    const acts =
      L && L.n === m.n
        ? L.acts.filter((x: Record<string, any>) => x.seq <= m.seq)
        : null;
    if (!acts || acts.length !== m.seq) return this.waitForLog(m);
    this.cancelRebuildWait();
    const engine = this.game.engine;
    const start = L.start ?? {};
    const failed = (err: any) => ({
      ok: false,
      applied: 0,
      snap: null,
      why: String(err?.message || err),
    });
    // made again in slices where the engine has them (engine 1.7.0), a page that is
    // drawn: nothing is applied or sent until it completes (`rebuilding`)
    const token = { m, held: [] };
    let r;
    try {
      r = engine.rebuild(
        {
          ...(start.snap
            ? { start: start.snap }
            : { setup: start.meta?.setup ?? this.meta?.setup }),
          h0: start.h0 ?? m.h0 ?? undefined,
          log: acts.map((x: Record<string, any>) => ({
            a: x.a,
            from: x.m ?? null,
            h: x.h,
          })),
          ctx: { host: this.matchHosts(), players: this.match?.players },
          check: true,
          head: { h: m.hash, ...(m.snap ? { snap: m.snap } : {}) },
        },
        this.game.sliceable?.()
          ? (full: Record<string, any>) => {
              if (this.rebuilding !== token) return;
              this.rebuilding = null;
              this.rebuilt(m, acts, start, full);
              if (token.held.length) this.onActs(token.held);
            }
          : null,
      );
    } catch (err) {
      r = failed(err);
    }
    if (r?.inFlight) {
      this.rebuilding = token;
      return;
    }
    this.rebuilt(m, acts, start, r);
  }

  // Arriving at a match under way or over: until its log is in and made again nothing of
  // it can be drawn, and what is on the screen is the lobby's practice pitch. The page's
  // own loading card stands over it meanwhile, a few seconds at most (tune.coverMs).
  coverRebuild(this: Pitch) {
    if (this.cover || !(this.rebuilding || this.rebuildWait)) return;
    const el = h(
      "div.loading.match-loading",
      { "data-test": "match-loading", role: "status" },
      h("h1.display.loading-title", "Kubb", h("span", "Throwing Wood")),
      h("p.loading-text", phrase("Setting out the pitch...")),
    );
    this.ui.append(el);
    this.game.covered = true; // nothing else to draw: the work takes the frame
    const since = Date.now();
    const timer = setInterval(() => {
      if (
        this.mode === "match" &&
        (this.rebuilding || this.rebuildWait) &&
        Date.now() - since < tune.coverMs
      )
        return;
      this.uncover();
    }, 50);
    this.cover = { el, timer };
  }

  uncover(this: Pitch) {
    if (!this.cover) return;
    clearInterval(this.cover.timer);
    this.cover.el.remove();
    this.cover = null;
    this.game.covered = false;
  }

  // A sliced rebuild whose job went with its session (a match adopted over it): it is
  // over, and what came in meanwhile is taken as it would have been.
  rebuildDropped(this: Pitch) {
    const held = this.rebuilding?.held ?? [];
    this.rebuilding = null;
    if (held.length) this.onActs(held);
    else this.drain();
  }

  // The rest of rebuildMatch, with rebuild's answer `r`.
  rebuilt(
    this: Pitch,
    m: Record<string, any>,
    acts: Record<string, any>[],
    start: Record<string, any>,
    r: Record<string, any>,
  ) {
    this.uncover();
    // what came in after this head stays queued; what it covers is in the rebuild
    this.queue = this.queue.filter((e: Record<string, any>) => e.seq > m.seq);
    // r.ok: every action of the log was taken, every hash agreed, the start was h0.
    // A head whose snapshot is not the rebuilt one (a forged "Team A won" uploaded with
    // an honest action) is not taken: the rebuilt match is, and it is in step with the
    // log, which every member made.
    const good = r.ok === true;
    if (good && r.verified !== true) this.note("head-refused", m.seq);
    this.local.seq = good ? m.seq : (r.applied ?? 0);
    this.head = { seq: this.local.seq, h: r.hash ?? null };
    if (!good) {
      this.note("rebuild-refused", r.refusedAt ?? r.differsAt ?? null, r.why);
      this.goOutOfStep({
        why: r.why ?? "the head is not the match made again",
        refused: r.refused ?? null,
        seq: (r.refusedAt ?? r.differsAt ?? r.applied ?? 0) + 1,
        from: r.refusedAt != null ? (acts[r.refusedAt]?.m ?? null) : null,
      });
    } else {
      // the log is whole here now: the replay at the end needs no api
      this.acts = acts.map((x: Record<string, any>) => ({
        a: x.a,
        h: x.h,
        ts: x.ts ?? null,
      }));
      this.h0 = start.h0 ?? this.h0;
      this.meta = start.meta ?? this.meta;
      this.note("rebuilt", m.seq);
    }
    if (r.snap) {
      this.overSnap = r.over ? r.snap : null;
      if (!this.adoptSnap(r.snap, m.n)) return;
    }
    if (good) this.takeLeft(m.n);
    if (good) this.drain();
  }

  // What this player did here that the page before this one could not give the pitch (its
  // line was down, and it was closed): played again on the match as it stands, under the
  // checks another member's action has, and committed. Only while the game comes out as it
  // did then, to the hash; from the first that does not, nothing.
  takeLeft(this: Pitch, n: number) {
    const list = this.room?.leftFor?.(n) ?? [];
    // (somebody's action is already on its way here: the match has gone on)
    if (!list.length || this.room.match?.seq !== this.local.seq) return;
    const { engine } = this.game;
    let snap = engine.snapshot();
    let took = 0;
    for (const x of list) {
      if (x.seq !== this.local.seq + 1 || !this.mayTake()) break;
      let r: any = null;
      try {
        r = engine.applyFrom({
          a: x.a,
          from: this.room.you,
          ctx: { host: this.room.host, players: this.match?.players ?? [] },
        });
      } catch (err) {
        r = { ok: false, why: String(err?.message || err) };
      }
      const h = r?.ok === false ? null : engine.hash().hash;
      if (h !== x.h) {
        this.note("left", x.seq, r?.why ?? "differs");
        break;
      }
      snap = engine.snapshot();
      this.onAction(x.a, snap, h);
      took++;
    }
    this.room.keepUnsent();
    this.note("left", took, list.length);
    this.adoptSnap(snap, n);
  }

  mayTake(this: Pitch) {
    return (
      this.mode === "match" && !this.refused && !this.observe && !this.outOfStep
    );
  }

  // The head's log is on its way (or the pitch could not send it now): nothing is
  // applied or sent meanwhile; asked for again every few seconds, a few times, and the
  // match is out of step if it never comes.
  waitForLog(this: Pitch, m: Record<string, any>) {
    const w = this.rebuildWait;
    if (w) {
      w.m = m;
      return;
    }
    this.note("rebuild-wait", m.seq);
    const wait: Record<string, any> = { m, tries: 0, timer: null };
    const again = () => {
      if (this.rebuildWait !== wait) return;
      if (++wait.tries > tune.logTries) {
        this.cancelRebuildWait();
        return this.goOutOfStep({
          why: "the match's log did not come",
          refused: null,
          seq: wait.m.seq,
          from: null,
        });
      }
      this.room.resync();
      wait.timer = setTimeout(again, tune.logWaitMs);
    };
    wait.timer = setTimeout(again, tune.logWaitMs);
    this.rebuildWait = wait;
    if (this.control !== NO_CONTROL && this.mode === "match") {
      this.control = NO_CONTROL;
      this.game.seat = this.seatFor(NO_CONTROL);
    }
  }

  cancelRebuildWait(this: Pitch) {
    if (!this.rebuildWait) return;
    clearTimeout(this.rebuildWait.timer);
    this.rebuildWait = null;
  }

  // The socket has the match's log (after a full state): the head waiting for it.
  onLog(this: Pitch) {
    const w = this.rebuildWait;
    if (!w || this.mode !== "match") return;
    this.rebuildMatch(w.m);
    if (!this.rebuildWait && !this.outOfStep) this.refreshSeat();
  }

  // The match cannot go on as it is: one calm card, the last good state kept, nothing
  // more sent for it, the host offered TAKE OFF, NEW MATCH and LEAVE.
  goOutOfStep(
    this: Pitch,
    info: {
      from: string | null;
      refused: string | null;
      seq: number;
      why: string;
    },
  ) {
    if (this.outOfStep) return;
    this.outOfStep = { ...info, n: this.local.n };
    this.queue.length = 0;
    clearTimeout(this.drainTimer);
    this.cancelRebuildWait();
    this.forgetRace?.();
    this.note("out-of-step", info.seq ?? null, info.refused ?? null, info.why);
    this.control = NO_CONTROL;
    if (this.mode === "match") this.game.setSeat(this.seatFor(NO_CONTROL));
    this.showOutOfStep();
    this.renderNet();
  }

  showOutOfStep(this: Pitch) {
    const o = this.outOfStep;
    if (!o || this.mode !== "match") return;
    const r = this.room;
    const host = !!r?.isHost();
    this.outOfStepHost = host;
    this.closeOutOfStep?.();
    const from = o.from;
    const kick =
      host &&
      from &&
      from !== r.you &&
      r.members.some((x: Record<string, any>) => x.id === from)
        ? { name: this.nameOf(from), go: () => this.kickNow(from) }
        : null;
    this.closeOutOfStep = outOfStepCard(this.cards, {
      code: this.code,
      host,
      kick,
      newMatch: host
        ? () => {
            this.closeOutOfStep?.();
            this.rematch();
          }
        : null,
      leave: this.home,
    });
  }

  clearOutOfStep(this: Pitch) {
    this.cancelRebuildWait();
    if (!this.outOfStep) return;
    this.outOfStep = null;
    this.closeOutOfStep?.();
    this.closeOutOfStep = null;
  }

  // A blind throw to go's sealed batons (Game.blindKept), kept on this device with the
  // match's number, before the commitment is sent: a page reloaded between its
  // commitment and its reveal reveals once it is back (restoreBlind), or the round
  // would wait for good (the engine takes no second commitment for a side). Each pitch's
  // newest match is kept, so a player in several matches at once can finish each one's
  // throw to go (a mode's match may wait days for the other side), in localStorage
  // (beside the member's key, never in its `kubb.pitch.` slots, which the socket prunes).
  blindKey(this: Pitch) {
    return BLIND_KEY + this.code;
  }

  keepBlind(this: Pitch, kept: Map<any, any>) {
    try {
      pruneBlind(localStorage, this.blindKey());
      localStorage.setItem(
        this.blindKey(),
        JSON.stringify({ n: this.local.n, kept: [...kept], at: Date.now() }),
      );
    } catch {
      // no storage: the reveal lives as long as the page
    }
  }

  restoreBlind(this: Pitch, n: number) {
    let saved: any = null;
    try {
      saved = JSON.parse(localStorage.getItem(this.blindKey()) || "null");
    } catch {
      saved = null;
    }
    if (saved?.n === n && Array.isArray(saved.kept))
      this.game.blindKept = new Map(
        saved.kept.filter(
          (row: any[]) => Array.isArray(row) && row.length === 2,
        ),
      );
    else
      try {
        localStorage.removeItem(this.blindKey());
      } catch {
        // nothing kept
      }
  }

  // A resignation waits for the throw to go (the engine takes it once somebody is on
  // turn). Where every baton is committed and one is never revealed, that never comes:
  // whoever holds it has gone, or lost what this device keeps above. A few seconds on, the
  // host's page takes the pitch back to the lobby, the match with no result, by the write
  // LOBBY makes, which every client follows. Looked at on each need and change of members.
  // A committed baton cannot be thrown again. When the local seal has
  // gone, give its owner the existing resignation path. No other player
  // resigns, and a valid return still reveals through Game.blindStep.
  missingSeal(this: Pitch) {
    const g = this.game;
    const side = g?.localSide;
    const need = g?.need;
    if (
      !/^4\.[12]\./.test(g?.engine?.version ?? "") ||
      this.mode !== "match" ||
      this.observe ||
      this.refused ||
      this.outOfStep ||
      g.driver ||
      !side ||
      this.room?.status !== "open" ||
      this.room.pending?.length ||
      this.queue?.length
    )
      return null;
    if (
      need?.kind !== "togo" ||
      need.resignPending ||
      need.thrown?.[side] ||
      !need.blind?.committed?.[side] ||
      need.throwers?.[side]?.cpu
    )
      return null;
    if (!resignedStuck({ ...need, resignPending: side })) return null;
    // Only the member who committed could have retained the reveal. A
    // teammate may now control the same side after a disconnect. Prefer
    // the recorded sender. When the log is absent ask the engine who
    // would throw this baton (committed sides are no longer in owe).
    const log = this.room.log;
    const sender =
      log?.n === this.local.n &&
      log?.acts?.findLast(
        ({ a }: { a?: any }) =>
          a?.type === "togoCommit" && a.side === side && a.round === need.round,
      )?.m;
    if (
      sender
        ? sender !== this.you
        : !controlFor(this.ctx(), this.you, {
            ...need,
            owe: [side],
          }).togo?.includes(side)
    )
      return null;
    const kept = g.blindKept?.get(`${need.round}:${side}`);
    if (kept?.reveal?.type === "togoReveal" && kept.reveal.side === side)
      return null;
    return side;
  }

  // What the player is told then. `giveUp` ends the match with no result.
  lostSealCard(this: Pitch, giveUp: (...args: any[]) => any) {
    return {
      title: phrase("Opening throw lost"),
      text: phrase(
        "Return to the lobby and start a new game. This game won’t count.",
      ),
      actions: [
        [phrase("Back to lobby"), giveUp, "go"],
        [phrase("HOME"), this.home, "quiet"],
      ],
    };
  }

  watchTogo(this: Pitch) {
    const side = this.missingSeal();
    if (!side && this.lostSeal) {
      this.lostSeal.close?.();
      this.lostSeal = null;
    }
    if (side && !this.lostSeal) {
      const n = this.local.n;
      const round = this.game.need.round;
      const recover = () => {
        if (
          this.local.n !== n ||
          this.game.need?.round !== round ||
          this.missingSeal() !== side
        )
          return;
        this.lostSeal?.close?.();
        this.lostSeal = null;
        this.game.resign(side);
      };
      this.lostSeal = {
        close: this.cards.notice({
          ...this.lostSealCard(recover),
          test: "opening-lost",
        }),
      };
    }
    this.watchTogoLost();
    clearTimeout(this.togoTimer);
    this.togoTimer = null;
    if (!this.togoStuck()) return;
    const { n } = this.local;
    this.togoTimer = setTimeout(() => {
      this.togoTimer = null;
      if (this.local.n === n && this.togoStuck()) this.endTogo();
    }, tune.togoStuckMs);
  }

  // Every page, not the host's alone: a resigned throw to go still not shown after a
  // moment is lost, and the line says so (togoLostLine) until the host's page goes back.
  watchTogoLost(this: Pitch) {
    const { n } = this.local;
    if (this.mode !== "match" || !resignedStuck(this.game?.need)) {
      clearTimeout(this.togoSayTimer);
      this.togoSayTimer = null;
      this.togoLost = null;
      return;
    }
    if (this.togoLost === n || (this.togoSayFor === n && this.togoSayTimer))
      return;
    clearTimeout(this.togoSayTimer);
    this.togoSayFor = n;
    this.togoSayTimer = setTimeout(() => {
      this.togoSayTimer = null;
      if (this.local.n !== n || !resignedStuck(this.game?.need)) return;
      this.togoLost = n;
      this.renderNet();
    }, tune.togoSayMs);
  }

  // The words for a resignation in the throw to go that no turn will end, or null when
  // this is not one: nothing in its first moment.
  togoLostLine(this: Pitch, need: Need) {
    if (!resignedStuck(need)) return null;
    return this.togoLost === this.local.n ? phrase(TOGO_STUCK) : "";
  }

  togoStuck(this: Pitch) {
    const r = this.room;
    if (this.mode !== "match" || this.observe || this.outOfStep) return false;
    if (!r?.isHost() || r.status !== "open" || r.pending?.length) return false;
    return resignedStuck(this.game?.need);
  }

  async endTogo(this: Pitch) {
    const { n } = this.local;
    this.note("togo-stuck", n);
    await this.write((d: Doc) => backToLobby(d, n));
    if (this.mode === "lobby") this.lobby.say(phrase(TOGO_STUCK));
  }

  // The host's TAKE OFF (the lobby's member row): asked first, then the pitch's `kick`.
  askKick(this: Pitch, id: string) {
    if (!this.room?.isHost() || id === this.you) return;
    kickCard(this.cards, {
      pitch: this.pitchName() ?? this.pitchTag() ?? null,
      name: this.nameOf(id),
      go: () => this.kickNow(id),
      // the question took the lobby's place: it comes back
      done: () => {
        if (this.mode !== "lobby") return;
        this.lobby.show();
        this.renderLobby();
      },
    });
  }

  kickNow(this: Pitch, id: string) {
    const sent = this.room?.kick(id);
    this.note("kick", id, sent ? "sent" : "not sent");
    // the out-of-step card again, without the member taken off
    if (this.outOfStep) {
      this.outOfStep = { ...this.outOfStep, from: null };
      this.showOutOfStep();
    }
  }

  adoptMatch(this: Pitch, m: Record<string, any>) {
    this.queue.length = 0;
    this.local.seq = m.seq;
    this.head = { seq: m.seq, h: m.hash };
    // the log here is no longer whole: the replay comes from the api
    this.acts = null;
    if (m.over) this.overSnap = m.snap;
    this.adoptSnap(m.snap, m.n);
  }

  // Is a pitch's snapshot one the engine would show? names.check on the match's own
  // engine (the newest when it is not loaded): every name and line in it, both copies.
  // A typed name passes names.check on its shape alone (engine 3.0), so one in the
  // snapshot must also be a name of the match header's players, which the pitch server
  // checked against the members' signed cards (PROTOCOL.md "Typed names"); the snapshot
  // itself is opaque to the server, so a forged start could carry any typed name.
  snapAllowed(
    this: Pitch,
    snap: string | null,
    mm: string | null | undefined,
    players: Sides<any> | undefined,
  ) {
    const e =
      this.engines?.loaded?.(mm) ?? this.newestEngine ?? this.game.engine;
    try {
      const r = e.call("names.check", { snap });
      return r.allowed === true && typedFromPlayers(r, players);
    } catch {
      return false;
    }
  }

  // Every snapshot from outside is adopted through the engine's strict door
  // (Game.adopt, restoreChecked). A refusal changes nothing in the Game, and the page
  // says the match cannot be shown. Returns whether it was adopted.
  adoptSnap(this: Pitch, snap: string, n: any = this.local?.n ?? null) {
    // a later snapshot of the match (a resync, its winner card) names no typed name its
    // header's players do not (snapAllowed); the strict door judges the rest
    if (this.match?.players) {
      let r: any = null;
      try {
        r = this.game.engine.call("names.check", { snap });
      } catch {}
      if (r && !typedFromPlayers(r, this.match.players)) {
        this.refuseNames(n);
        return false;
      }
    }
    try {
      this.game.adopt(snap, null, { partWay: this.local?.seq > 0 });
      // a race's own refused actions, again at once: before the aim the adopt opened
      // can throw (src/net/pitch.ts retryRace)
      this.retryRace?.();
      return true;
    } catch (err) {
      if (!(err instanceof NamesRefused)) throw err;
      this.refuseNames(n);
      return false;
    }
  }

  // A match whose names the game did not make: not shown. The engine's places are for
  // a developer's log only; the player sees one sentence.
  refuseNames(this: Pitch, n: number) {
    if (this.namesRefused === n) return;
    this.namesRefused = n;
    this.note("names-refused", n);
    if (this.mode === "match") this.mode = "gone";
    this.lobby?.hide();
    this.cards.notice({
      kicker: sentence`PITCH ${this.code}`,
      title: phrase("Cannot show this match"),
      text: phrase(NAMES_REPLAY),
      actions: [[phrase("HOME"), this.home, "go"]],
      test: "names-refused",
    });
  }
}
