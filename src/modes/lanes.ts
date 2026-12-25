// A race on a shared pitch in its lanes' own order (backend/pitch-server/PROTOCOL.md "A
// race's own order", docs/MULTIPLAYER.md "A race"). Each lane's actions are counted in
// their own lane alone, and the pitch gives each its place in the log as it arrives. Lanes
// commute, so every page ends with one race whatever order they reach it in. So:
// - a throw here goes out at its release and is never taken back for another lane's;
// - the others' go in as they come, with no hash to compare after each;
// - an action the engine refuses is passed over, noted, and the race goes on: it is a fact
//   of its own lane, so every page passes over the same ones;
// - a page that comes back applies what it missed, and its own unanswered ones go again.
// What is for the whole race keeps the pitch's strict order: the host's close, and the
// `end` any racer's page sends once it has every action and sees the race over.
//
// `this.lanes` is there only while such a race runs; without it every method here is
// Kubb's own (src/net/pitch.ts), as for every mode that takes turns.
import type { Action } from "../engine/answers.ts";
import { Pitch } from "../net/pitch.ts";

// The lane an action is for, or null for one for the whole race (the close).
export const laneOf = (a: Record<string, any>) =>
  (a?.type === "resign" ? a.side : a?.lane) ?? null;

// Two actions, one of which may have been through the wire (its keys in any order).
export function sameAction(
  a: Record<string, any>,
  b: Record<string, any>,
): any {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => sameAction(a[k], b[k]))
  );
}

// A log's actions with their lane and their count in it.
export function placed(acts: Record<string, any>[]) {
  const n: Record<string, any> = {};
  return acts.map((x: Record<string, any>) => {
    const lane = laneOf(x.a);
    return lane ? { ...x, lane, k: (n[lane] = (n[lane] ?? 0) + 1) } : { ...x };
  });
}

export class LanePitch extends Pitch {
  declare lanesHeld: any;
  declare lanes: any;
  declare game: any;
  declare waitForLog: any;
  declare cancelRebuildWait: any;
  declare matchHosts: any;
  declare goOutOfStep: any;
  declare adoptSnap: any;

  // ---------- whether a race is played so ----------

  // What the host's `start` says of its lanes: each one's member, null for a computer's.
  // Asked of a pitch that knows them, which looks whether every page there does.
  lanesFor(): any {
    const { game, room } = this;
    if (!game.racing || !room.limits?.lanes) return null;
    const lanes: Record<string, any> = {};
    const all = Object.entries(game.engine.need()?.variant?.lanes ?? {});
    for (const [L, lane] of all) {
      const id = lane.cpu ? null : this.match?.players?.[L]?.[0]?.id;
      if (id === undefined) return null;
      lanes[L] = id;
    }
    if (!all.length) return null;
    this.lanesHeld = [];
    return lanes;
  }

  // The pitch's answer: a race of lanes, or by the ordinary rule. What was made here
  // before it (a very slow line) goes by whichever it is.
  lanesAnswered(n: number, lanes: any) {
    const held = this.lanesHeld ?? [];
    this.lanesHeld = null;
    if (this.mode !== "match" || this.local.n !== n) return;
    this.takeLanes(lanes && Object.keys(lanes));
    for (const x of held) this.onAction(...(x as [any, any, any]));
  }

  // here: how many of each lane's actions this page has; own: those it made, by lane and
  // count (another host's of the same computer lane is held to them); closed: the race is
  // closed here; endAt: the head its end was last sent for.
  takeLanes(ids: string[] | null) {
    this.lanes = ids?.length
      ? {
          here: Object.fromEntries(ids.map((L: string) => [L, 0])),
          own: new Map(),
          closed: false,
          endAt: null,
          again: null,
        }
      : null;
  }

  newLog(n: number, h0: any, meta: Record<string, any>, lanes: any = null) {
    super.newLog(n, h0, meta);
    this.lanesHeld = null;
    this.takeLanes(lanes);
  }

  enterMatch(m: Record<string, any>) {
    // (one just started has its lanes from newLog)
    if (!m.fresh) this.takeLanes(m.lanes ? Object.keys(m.lanes) : null);
    super.enterMatch(m);
  }

  toLobby() {
    this.lanes = this.lanesHeld = null;
    super.toLobby();
  }

  // The pitch keeps no snapshot of a race under way: its names are judged with the match
  // made from the log (adoptSnap, the engine's strict door).
  snapAllowed(
    snap: string | null,
    mm: string | null | undefined,
    players: any,
  ) {
    if (snap == null && this.lanes) return true;
    return super.snapAllowed(snap, mm, players);
  }

  // ---------- what this page makes ----------

  mayLane() {
    return (
      this.mode === "match" && !this.refused && !this.observe && !this.outOfStep
    );
  }

  // The actions of a release still being computed (Game.sendRace): out now. Whether so.
  sendRace(actions: any[]) {
    if (!this.lanes || !this.mayLane()) return false;
    if (
      !actions.every((a: Record<string, any>) => laneOf(a) in this.lanes.here)
    )
      return false;
    for (const a of actions) this.sendLane(a);
    return true;
  }

  sendLane(a: Record<string, any>) {
    const lane = laneOf(a);
    const k = ++this.lanes.here[lane];
    this.lanes.own.set(`${lane}:${k}`, a);
    this.actAt = Date.now();
    this.note("commit", lane, k);
    this.room.actLane({ n: this.local.n, lane, k, a });
  }

  onAction(
    action: Record<string, any>,
    snap?: string | null,
    hash?: string | null,
  ) {
    if (this.lanesHeld) return void this.lanesHeld.push([action, snap, hash]);
    if (!this.lanes) return super.onAction(action as Action, snap, hash);
    if (!this.mayLane()) return;
    if (laneOf(action)) return this.sendLane(action);
    if (snap == null) return;
    this.lanes.closed = true;
    this.overSnap = snap;
    this.note("commit", "close");
    this.room.actWhole({
      n: this.local.n,
      a: action,
      h: hash,
      snap: this.wireSnap(snap),
    });
  }

  // The race is over here with every action in, and nobody closed it: its end, once a head.
  endLanes() {
    const { lanes: L, room: r, game } = this;
    if (!L) return;
    // The server's final hash may arrive before the last throw has
    // drained. Compare once the engine and the local log have caught up.
    if (L.finish != null) {
      if (
        this.mode !== "match" ||
        this.refused ||
        this.outOfStep ||
        this.rebuilding ||
        this.rebuildWait ||
        this.queue.length ||
        r.pending.length ||
        game.engine.job
      )
        return;
      const h = L.finish;
      L.finish = null;
      L.ended = true;
      if (game.engine.hash().hash !== h) {
        this.note("end differs");
        this.remakeLanes("end");
      }
      return;
    }
    if (L.closed || game.need?.kind !== "over") return;
    if (r.match?.over || r.status !== "open" || r.stateOwed) return;
    // a racer's to say, or the host's who only watches, once the racers have gone
    if (!this.mayLane()) return;
    if (game.need.variant?.lane == null && !r.isHost()) return;
    if (r.pending.length || this.queue.length || L.endAt === r.at.seq) return;
    if (this.rebuilding || this.rebuildWait || game.engine.job) return;
    L.endAt = r.at.seq;
    const { snap, hash } = game.engine.snapshotWithHash();
    this.note("end", L.endAt);
    r.endRace({ n: this.local.n, h: hash, snap: this.wireSnap(snap) });
  }

  // ---------- what the pitch says ----------

  // The log and its head as the socket holds them (its order is the pitch's).
  laneLog() {
    const { room: r } = this;
    this.local.seq = r.at.seq;
    this.head = { seq: r.at.seq, h: r.match?.h ?? null };
    if (r.log?.n === this.local.n)
      this.acts = r.log.acts.map(
        ({ a, h, ts }: { a?: any; h?: any; ts?: any }) => ({
          a,
          h,
          ts: ts ?? null,
        }),
      );
  }

  onOk(e: { dup: boolean; id: string; n: number; seq: number }) {
    if (!this.lanes) return super.onOk(e);
    this.note("ok", e.seq, e.dup ? "dup" : "");
    this.laneLog();
    this.endLanes();
  }

  onRefused(e: Record<string, any>) {
    if (!this.lanes) return super.onRefused(e);
    this.note("refused", e.lane ?? e.whole, e.k ?? "", e.why);
    if (e.n !== this.local.n) return;
    // the end: somebody's action is on its way, and the end goes again after it
    if (e.whole === "end" && e.why === "seq") return;
    // a computer's, which another host sent first: held to ours as it came (laneHere)
    if (
      e.why === "lane" &&
      this.game.need?.variant?.lanes?.[e.lane]?.cpu === true
    )
      return;
    // the pitch does not have it and never will: the race as the pitch has it, from the
    // log here when it was over (or closed on another's), else from the pitch's own
    if (e.why === "over" ? e.whole !== "end" : e.whole === "act")
      return this.remakeLanes(e.why);
    this.lanes.again = e.why;
    this.room.resync();
  }

  // Another racer's page, or this one's, gave the race's end.
  onEnd({ n, h }: { n?: any; h?: any }) {
    const L = this.lanes;
    if (!L || n !== this.local.n || this.mode !== "match") return;
    this.laneLog();
    if (h == null || L.ended) return;
    L.finish = h;
    this.endLanes();
  }

  onState(e: Record<string, any>) {
    const { doc, match } = e;
    const same =
      this.lanes &&
      this.mode === "match" &&
      !this.engineWait &&
      doc?.started &&
      doc.match &&
      match?.n === this.local.n;
    if (!same) return super.onState(e);
    // nothing here is undone: what this page lacks comes as `acts`, or with the log (onLog)
    this.note("state", match.seq, match.full ? "full" : "");
    if (match.over && match.h != null && !this.lanes.ended)
      this.lanes.finish = match.h;
    this.laneLog();
    this.onMembers();
  }

  // The host may have changed: a race that was over already may be this page's to end.
  onMembers() {
    super.onMembers();
    if (this.lanes) this.endLanes();
  }

  onLog() {
    const L = this.lanes;
    if (!L || this.rebuildWait || this.mode !== "match") return super.onLog();
    const { log } = this.room;
    if (log.n !== this.local.n) return;
    this.laneLog();
    if (L.again) {
      const why = L.again;
      L.again = null;
      return this.remakeLanes(why);
    }
    const acts = placed(log.acts);
    // closed here, and the pitch has gone on without it
    if (L.closed && acts.every((x) => x.lane)) return this.remakeLanes("close");
    this.onActs(
      acts
        .filter((x: Record<string, any>) =>
          x.lane ? x.k > (L.here[x.lane] ?? 0) : !L.closed,
        )
        .map((x: Record<string, any>) => ({
          ...x,
          n: log.n,
          from: x.m ?? null,
          hosts: log.start?.hosts ?? null,
        })),
    );
  }

  onActs(acts: Record<string, any>[]) {
    const L = this.lanes;
    if (!L) return super.onActs(acts);
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true;
      return;
    }
    if (this.mode !== "match" || this.outOfStep) return;
    this.laneLog();
    if (this.rebuilding && this.game.engine.job)
      return void this.rebuilding.held.push(...acts);
    if (this.rebuilding) return this.rebuildDropped();
    if (this.rebuildWait) return;
    const mine = acts.filter((a: Record<string, any>) => a.n === this.local.n);
    if (!mine.length) return this.endLanes();
    this.actAt = Date.now();
    // closed here before these were in: the pitch does not take that close (Pitch client
    // dropWhole), and the race is made again without it
    if (L.closed) return this.remakeLanes("close");
    for (const a of mine)
      this.queue.push({
        seq: a.seq,
        lane: a.lane ?? laneOf(a.a),
        k: a.k,
        action: a.a,
        hash: a.h ?? null,
        due: 0,
        over: a.over,
        from: a.from ?? null,
        host: a.host ?? null,
        hosts: a.hosts ?? null,
      });
    this.drain();
  }

  // ---------- into the engine ----------

  // Whether a queued action is here already: one a stand-in host of a computer's lane also
  // made. A throw is the seed's, so the same; a mark may not be, and then the pitch's stands.
  laneHere(e: Record<string, any>) {
    const L = this.lanes;
    if (!e.lane || e.k > (L.here[e.lane] ?? 0)) return false;
    const own = L.own.get(`${e.lane}:${e.k}`);
    if (own && !sameAction(own, e.action)) L.differs = true;
    return true;
  }

  drain() {
    const L = this.lanes;
    if (L && this.queue.length) {
      this.queue = this.queue.filter(
        (e: Record<string, any>) => !this.laneHere(e),
      );
      if (L.differs) {
        L.differs = false;
        return this.remakeLanes("computer");
      }
    }
    super.drain();
    this.endLanes();
  }

  applied(e: Record<string, any>, trusted: boolean, r: Record<string, any>) {
    const L = this.lanes;
    if (!L) return super.applied(e, trusted, r);
    if (e.lane) L.here[e.lane] = Math.max(L.here[e.lane] ?? 0, e.k);
    else L.closed = true;
    const ok = !!r && r.ok !== false;
    if (!ok) this.note("skipped", e.seq, r?.refused ?? "", r?.why);
    else this.note("apply", e.seq);
    if (this.overSnap) this.overSnap = this.game.engine.snapshot();
    // the close is of the whole race, its hash with it. Where they differ, one of ours is
    // here that the pitch will refuse (onRefused), or this page went wrong: made again
    if (!e.lane && !this.room.pending.length)
      if (!ok || this.game.engine.hash().hash !== e.hash)
        return (this.remakeLanes("close"), false);
    return true;
  }

  // ---------- the race made again ----------
  // For a page that joins or reloads (Pitch.enterMatch), and where what is here can never
  // be the pitch's: a close under which another throw came in, a throw after the end.

  remakeLanes(why: string) {
    const L = this.lanes;
    if (!L || this.mode !== "match" || this.outOfStep) return;
    const { room, game } = this;
    this.note("remake", why);
    if (room.log?.n !== this.local.n || this.rebuilding) {
      L.again = why;
      if (!this.rebuilding) room.resync();
      return;
    }
    // (a throw of ours still being computed is in what is sent, so in what is made)
    if (game.engine.job) game.engine.finish();
    this.rebuildMatch({ n: this.local.n, seq: room.at.seq });
  }

  rebuildMatch(m: Record<string, any>) {
    if (!this.lanes) return super.rebuildMatch(m);
    const { room, game } = this;
    const log = room.log?.n === m.n ? room.log : null;
    if (!log || log.acts.length !== room.at.seq) return this.waitForLog(m);
    this.cancelRebuildWait();
    this.queue.length = 0;
    // the pitch's, then ours it does not have yet (one whose answer was lost is in both)
    const had = new Set(log.acts.map((x: Record<string, any>) => x.id));
    const acts = placed([
      ...log.acts,
      ...room.pending
        .filter(
          (p: Record<string, any>) => p.lane && p.n === m.n && !had.has(p.id),
        )
        .map((p: Record<string, any>) => ({ a: p.msg.a, m: room.you })),
    ]);
    const token = { m, held: [] };
    const make = (list: Record<string, any>[], done: any) => {
      const start = log.start ?? {};
      try {
        return game.engine.rebuild(
          {
            ...(start.snap
              ? { start: start.snap }
              : { setup: start.meta?.setup ?? this.meta?.setup }),
            h0: start.h0 ?? undefined,
            log: list.map((x: Record<string, any>) => ({
              a: x.a,
              from: x.m ?? null,
              // (the hash of a race that ended with no close is its last lane action's)
              ...(x.h != null && !x.lane ? { h: x.h } : {}),
            })),
            ctx: { host: this.matchHosts(), players: this.match?.players },
            check: true,
          },
          done,
        );
      } catch (err) {
        return { ok: false, snap: null, why: String(err?.message || err) };
      }
    };
    const made = (first: Record<string, any>) => {
      let r = first;
      let list = acts;
      // one the engine refuses is passed over, as it was by every page that had it live
      while (r.ok !== true && r.h0ok !== false && list[r.refusedAt]?.lane) {
        this.note(
          "skipped",
          (list[r.refusedAt] as any).seq ?? "",
          r.refused,
          r.why,
        );
        list = list.filter(
          (_: Record<string, any>, i: number) => i !== r.refusedAt,
        );
        r = make(list, null);
      }
      this.lanesMade(m, acts, log, r, token.held);
    };
    const r = make(
      acts,
      game.sliceable?.()
        ? (full: Record<string, any>) => {
            if (this.rebuilding !== token) return;
            this.rebuilding = null;
            made(full);
          }
        : null,
    );
    if (r?.inFlight) this.rebuilding = token;
    else made(r);
  }

  lanesMade(
    m: Record<string, any>,
    acts: Record<string, any>[],
    log: Record<string, any>,
    r: Record<string, any>,
    held: any[],
  ) {
    const L = this.lanes;
    if (!L || this.mode !== "match" || this.local.n !== m.n) return;
    for (const lane of Object.keys(L.here))
      L.here[lane] = acts.filter(
        (x: Record<string, any>) => x.lane === lane,
      ).length;
    L.closed = acts.some((x: Record<string, any>) => !x.lane);
    this.h0 = log.start?.h0 ?? this.h0;
    this.meta = log.start?.meta ?? this.meta;
    this.laneLog();
    if (r.ok !== true)
      this.goOutOfStep({
        why: r.why ?? "the race is not the one made again",
        refused: r.refused ?? null,
        seq: (r.refusedAt ?? r.differsAt ?? r.applied ?? 0) + 1,
        from: null,
      });
    else this.note("rebuilt", acts.length);
    this.overSnap = r.over ? r.snap : null;
    if (r.snap && !this.adoptSnap(r.snap, m.n)) return;
    if (this.outOfStep) return;
    const again = L.again;
    L.again = null;
    if (again) return this.remakeLanes(again);
    if (held.length) this.onActs(held);
    else this.drain();
  }

  // The race was adopted over while it was being made again: made again once more.
  rebuildDropped() {
    if (!this.lanes) return super.rebuildDropped();
    this.rebuilding = null;
    this.remakeLanes("dropped");
  }
}
