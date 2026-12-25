// The other lanes' pieces as this page shows them. Each rival's throw is drawn as it was
// made: the engine keeps every lane's last throw and says where its wood was at any moment of
// it (showAt with a lane, engine 4.0.3), and the race's clock says which moment it is now, so
// a race held holds that baton in the air too. Only the lanes drawn are asked for. What
// cannot be flown (a throw heard of long after it was made) slides to where it lies.
import { pieceKeys } from "../../render/piece-keys.ts";
import { tune as fieldTune } from "./field.ts";

export const tune = {
  ease: 0.35, // s a piece takes to where it now is, when no throw carries it there
  late: 0.1, // s after its release a throw may be heard of and still start where the clock is
  catchUp: 1.6, // one heard of later starts at its release, this fast until it is level
  tooLate: 2, // s: later than this it is not flown
  skip: 0.3, // s of a throw missed between two frames: its wood eases over the gap
  same: 0.5, // m: a baton lying nearer than this to one before is that one
};

const pose = (p: Record<string, any>) => [
  p.x,
  p.y,
  p.z ?? 0,
  p.qw ?? 1,
  p.qx ?? 0,
  p.qy ?? 0,
  p.qz ?? 0,
];
const alike = (a: Record<string, any>[], b: Record<string, any>[]) =>
  a.length === b.length &&
  a.every((p, i) => {
    const q = pose(b[i]);
    return (
      p.id === b[i].id && pose(p).every((v, j) => Math.abs(v - q[j]) < 1e-6)
    );
  });

// Piece b on its way from where a was, e (0 to 1) of it done.
function between(a: Record<string, any>, b: Record<string, any>, e: number) {
  const p = pose(a);
  const q = pose(b);
  const turn =
    p[3] * q[3] + p[4] * q[4] + p[5] * q[5] + p[6] * q[6] < 0 ? -1 : 1;
  const m = q.map((v, i) => (i < 3 ? p[i] : p[i] * turn) * (1 - e) + v * e);
  const n = Math.hypot(m[3], m[4], m[5], m[6]) || 1;
  const [x, y, z] = m;
  const [qw, qx, qy, qz] = m.slice(3).map((v) => v / n);
  return { ...b, x, y, z, qw, qx, qy, qz };
}

// Each of `to` eased from its own place in `from`. A piece not there before is where it is.
// (Every baton has the one id, so a baton is told by where it lies.)
function eased(
  from: Record<string, any>[] | null,
  to: Record<string, any>[],
  e: number,
) {
  if (!from || e >= 1) return to;
  const keyed = new Map(
    pieceKeys(from).map((k: string, i: number) => [k, from[i]]),
  );
  const batons = from.filter((p: Record<string, any>) => p.kind === "baton");
  const keys = pieceKeys(to);
  return to.map((b: Record<string, any>, i: number) => {
    if (b.kind !== "baton") {
      const a = keyed.get(keys[i]);
      return a ? between(a, b, e) : b;
    }
    const at = batons.findIndex(
      (a: Record<string, any>) =>
        Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < tune.same,
    );
    return at < 0 ? b : between(batons.splice(at, 1)[0], b, e);
  });
}

export class Rivals {
  declare lanes: Map<any, any>;
  declare ask: any;
  declare reduced: boolean;

  constructor() {
    this.lanes = new Map<any, any>();
    this.ask = null; // (lane, s) => its last throw s after the release: { items, done }
    this.reduced = false;
  }

  // Lane X as the race's view has it, with its pieces as they stand after its last throw.
  // clock: ms since GO; now: performance.now(). frame: the end the pieces are given from
  // ("A" | "B"), the picture's own; the throw's record comes in it too.
  take(
    X: string,
    lane: Record<string, any>,
    items: Record<string, any>[],
    clock: number,
    now: number,
    frame = "A",
  ) {
    const was = this.lanes.get(X);
    const thrown = lane?.last?.t ?? null;
    const swung = !!was && was.frame !== frame; // seen from the other end now
    const p = {
      lane,
      frame,
      to: items,
      t: thrown,
      from: swung ? null : (was?.from ?? null), // what it eases from, and since when
      since: was?.since ?? 0,
      flight: was?.flight ?? null,
      told: was?.told ?? null, // the lane before its throw in the air
      // the kubbs its last throw brought down on it, and whose each sent kubb is
      landed: (lane?.field ?? []).filter(
        (k: Record<string, any>) => thrown != null && k.at >= thrown,
      ),
      owners: new Map(was?.owners),
      shown: swung ? null : (was?.shown ?? null),
      drawn: was?.drawn ?? -1e9,
    };
    for (const k of lane?.field ?? []) p.owners.set(k.id, k.from);
    this.lanes.set(X, p);
    if (!was) return;
    const fresh = thrown !== was.t;
    if (swung && p.flight) {
      if (this.reduced) p.flight = p.told = null;
      else p.flight = { ...p.flight, before: items };
    }
    if (!fresh && (p.flight || swung || alike(was.to, items))) return;
    // (a lane not on the screen has nothing to ease from)
    p.from = this.reduced || now - p.drawn > 250 ? null : p.shown;
    p.since = now;
    p.flight = p.told = null;
    if (!fresh || thrown == null || !this.ask) return;
    const late = Math.max(0, (clock - thrown) / 1000);
    if (late > tune.tooLate) return;
    p.told = was.lane;
    p.flight = {
      t: thrown,
      late: late > tune.late ? late : 0,
      s: 0,
      before: swung ? items : was.to,
      owners: was.owners,
    };
  }

  // The lane as the page may tell it: a throw in the air has changed nothing yet.
  told(X: string, clock: number) {
    const p = this.lanes.get(X);
    if (!p) return null;
    return p.told && this.unseen(X, clock) > 0 ? p.told : p.lane;
  }

  // ms until lane X's throw in the air is known, 0 when none is.
  unseen(X: string, clock: number) {
    const p = this.lanes.get(X);
    if (!p?.told || p.lane.known == null) return 0;
    // (one that is catching up shows it later than the race's clock has it)
    const f = p.flight;
    const at = f?.late
      ? Math.max(
          p.lane.known,
          f.t + f.late * 1000 + (p.lane.known - f.t) / tune.catchUp,
        )
      : p.lane.known;
    return Math.max(0, at - clock);
  }

  // Lane X's pieces now, each { id, kind, team, x, y, z, qw, qx, qy, qz } and, for a kubb sent
  // to it, `owner` (the lane it came from); null when the race gave none.
  at(X: string, clock: number, now: number) {
    const p = this.lanes.get(X);
    if (!p) return null;
    const flown = p.flight ? this.fly(X, p, clock, now) : null;
    const items = flown?.items ?? p.to;
    const ms = flown?.ms ?? clock;
    const whose = flown?.owners ?? p.owners;
    const e = Math.min(1, Math.max(0, (now - p.since) / 1000 / tune.ease));
    const landed = new Map<any, any>(
      p.landed.map((k: Record<string, any>) => [k.id, k]),
    );
    // a kubb landing now is no piece of the throw before it, though it has its id
    const down = (it: Record<string, any>) =>
      landed.has(it.id) && ms >= landed.get(it.id).at;
    let list = items.filter(
      (it: Record<string, any>) => !down(it) && (flown || !landed.has(it.id)),
    );
    list = eased(p.from, list, e * e * (3 - 2 * e));
    list = list.map((it: Record<string, any>) =>
      whose.has(it.id) ? { ...it, owner: whose.get(it.id) } : it,
    );
    for (const it of p.to) {
      if (!down(it)) continue;
      const u = Math.min(1, (ms - landed.get(it.id).at) / fieldTune.drop);
      const up = this.reduced ? 0 : fieldTune.from * (1 - u * u);
      list.push({ ...it, z: it.z + up, owner: p.owners.get(it.id) });
    }
    p.shown = list;
    p.drawn = now;
    return list;
  }

  // The throw in the air: { items, ms, owners } at the moment shown (ms, the race's clock), or
  // null once it is over.
  fly(X: string, p: Record<string, any>, clock: number, now: number) {
    const f = p.flight;
    const over = () => {
      p.flight = null;
      p.from = this.reduced ? null : p.shown;
      p.since = now;
      return null;
    };
    // with reduced motion nothing flies: the wood lies there once the throw is known
    if (this.reduced)
      return this.unseen(X, clock) > 0
        ? { items: f.before, ms: clock, owners: f.owners }
        : over();
    const c = (clock - f.t) / 1000;
    const s = Math.max(
      f.s,
      f.late ? Math.min(c, (c - f.late) * tune.catchUp) : c,
    );
    const r = this.ask(X, s);
    // (nothing to draw while the engine makes a race again; no throw at all in one restored)
    if (!r?.items)
      return r?.pending
        ? { items: p.shown ?? f.before, ms: f.t, owners: f.owners }
        : over();
    if (r.done) return over();
    // (the picture has swung round and the race's view is not told yet)
    if ((r.view === "B" ? "B" : "A") !== p.frame)
      return { items: p.shown ?? p.to, ms: f.t + f.s * 1000, owners: f.owners };
    if (s - f.s > tune.skip) {
      p.from = p.shown;
      p.since = now;
    }
    f.s = s;
    return { items: r.items, ms: f.t + s * 1000, owners: f.owners };
  }
}
