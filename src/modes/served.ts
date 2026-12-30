// A race the pitch plays (backend/pitch-server/PROTOCOL.md 5c, docs/MULTIPLAYER.md "A game
// the pitch plays"; the engine's docs/SESSION.md "A race on a server"). The pitch's engine
// has the whole race: the computers, the kubbs that land, the marks, the close. This page
// makes its own player's throws and nothing else:
// - a throw here goes out at its release, and is seen here at once;
// - the pitch's `act`s come in one order, each with its lane as it is after it, and the
//   engine takes them (Game.raceTake). The answer to a throw made here is most often what
//   is here already, and then nothing changes;
// - a refused one is taken back, by the lane the refusal comes with;
// - a page that comes back takes the pitch's snapshot, and plays its own throws the pitch
//   has not answered on it.
//
// Every method here is LanePitch's own (src/modes/lanes.ts) for any other match.
import { LanePitch, laneOf } from "./lanes.ts";

export class ServedPitch extends LanePitch {
  get servedRace(): boolean {
    return !!this.served && this.mode === "match" && !!this.game?.racing;
  }

  // The lanes' own order is the relay's: a match the pitch plays has one order, its own.
  takeLanes(ids: string[] | null) {
    super.takeLanes(this.served ? null : ids);
  }

  enterMatch(m: Record<string, any>) {
    super.enterMatch(m.served ? { ...m, lanes: null } : m);
  }

  lanesAnswered(n: number, lanes: any) {
    if (!this.served) return super.lanesAnswered(n, lanes);
    const held = this.lanesHeld ?? [];
    this.lanesHeld = null;
    if (this.mode !== "match" || this.local.n !== n) return;
    this.takeLanes(null);
    for (const [a] of held) this.onAction(a);
  }

  // ---------- what this page makes ----------

  sendRace(actions: any[]) {
    if (this.lanesHeld || !this.servedRace) return super.sendRace(actions);
    for (const a of actions) this.onAction(a);
    return true;
  }

  onAction(a: Record<string, any>, snap?: string | null, hash?: string | null) {
    if (this.lanesHeld || !this.servedRace)
      return super.onAction(a, snap, hash);
    if (!this.mayLane() || !laneOf(a)) return;
    this.actAt = Date.now();
    this.note("commit", laneOf(a));
    this.room.act({ n: this.local.n, a });
  }

  // ---------- what the pitch says ----------

  onOk(e: any) {
    if (!this.servedRace) return super.onOk(e);
    this.note("ok", e.seq, e.dup ? "dup" : "");
    // one the page before this one made was in the state this page took, and was played on
    // top of it: the pitch's state is taken as it is
    if (e.again && e.dup) this.takeAgain();
  }

  onRefused(e: Record<string, any>) {
    if (!this.servedRace) return super.onRefused(e);
    this.note("refused", e.why, e.because ?? "");
    if (e.n !== this.local.n) return;
    if (e.lane && typeof e.state === "string")
      this.game.raceTake({ lane: e.lane, state: e.state, reset: true });
    else this.takeAgain();
  }

  // The pitch's state is asked for and taken, whatever is here.
  takeAgain() {
    this.refusedWait = true;
    this.room.resync();
  }

  onActs(acts: Record<string, any>[]) {
    if (!this.servedRace) return super.onActs(acts);
    if (this.refused?.unreadable || this.outOfStep) return;
    if (this.engineWait) {
      this.stale = true;
      return;
    }
    for (const x of acts) {
      if (x.n !== this.local.n || x.seq <= this.local.seq) continue;
      if (x.seq !== this.local.seq + 1) {
        this.note("gap", this.local.seq, x.seq);
        return this.takeAgain();
      }
      this.local.seq = x.seq;
      this.head = { seq: x.seq, h: x.h ?? null };
      this.acts?.push({ a: x.a, h: x.h ?? null, ts: x.ts ?? null });
      this.actAt = Date.now();
      const { a, lane, state, last, landing, nextAt, events } = x;
      let r: any = null;
      try {
        r = this.game.raceTake({
          a,
          lane,
          state,
          last,
          landing,
          nextAt,
          events,
        });
      } catch (err) {
        r = { ok: false, why: String((err as Error)?.message || err) };
      }
      if (r?.ok === false) {
        this.note("take", x.seq, r.why);
        return this.takeAgain();
      }
      if (!x.over) continue;
      // (a throw still worked out here is done first: the engine takes the end after it)
      if (r?.held) this.game.engine.finish();
      this.overSnap = this.game.engine.snapshot();
      // the end is one for all: a page that has another takes the pitch's
      if (x.h && this.game.engine.hash().hash !== x.h) {
        this.note("end differs");
        return this.takeAgain();
      }
    }
  }

  onState(e: Record<string, any>) {
    const { doc, match } = e;
    const same =
      this.servedRace &&
      !this.engineWait &&
      doc?.started &&
      doc.match &&
      match?.full &&
      match.n === this.local.n;
    if (!same) {
      super.onState(e);
      // joined, or reloaded, with a throw still to be answered
      if (this.servedRace) this.playUnanswered();
      return;
    }
    const redo = this.refusedWait;
    this.refusedWait = false;
    if (redo || this.local.seq !== match.seq) {
      this.note("adopt", match.seq);
      this.adoptMatch({ ...doc.match, ...match, hash: match.h });
      this.playUnanswered();
    }
    this.onMembers();
  }

  // This page's throws the pitch has not answered, on the state just taken: they go to the
  // pitch again by themselves (PitchClient), and the player's lane has them meanwhile.
  playUnanswered() {
    if (this.refused || this.outOfStep) return;
    for (const p of this.room.pending ?? [])
      if (p.n === this.local.n && p.race) this.game.raceAgain(p.msg.a);
  }
}
