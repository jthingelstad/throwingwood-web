// One race as the page sees it, shared by the HUD (which takes the views), the moments
// and the Speedway (which draws the other lane's pitch beside yours). The race clock is
// here: ms since GO, from the game's race clock where it has one (ctx.clock, the start's
// stamp on a shared pitch), else counted on from the last view's `at`.
import { otherOf } from "./words.js";
import { pieceKeys } from "../../render/piece-keys.js";
import { besides, isIn, landing } from "./many-view.js";

// How long a rival who went out stays on the pitch beside yours, ms: long enough to see it.
const OUT_STAYS = 3000;

// The second game's crack on your own pitch as it is seen, ms from the baton's result: the
// kubbs land, at `cracks` the field cracks over full, at `swept` they are gone. Only a
// picture over the pitch: the next aim is open under it.
export const CRACK_SHOW = { cracks: 450, swept: 850 };

export class Race {
  constructor() {
    this.view = null;
    this.side = "A";
    this.source = null; // () => ms since GO, or null
    this.at = null; // the view's clock when it was taken, and when
    this.takenAt = 0;
    this.fell = new Map(); // lane:id -> when (performance.now()) it fell on the page
    this.listeners = new Set();
    this.pieces = new Map(); // lane -> { from, to, at, ease } (settle)
    this.pair = []; // the second game's rivals beside yours, [left, right] (beside)
    this.pairOut = null; // when one of them went out
    this.told = null; // the view the page tells (seen)
    this.landed = null; // where your last kubbs landed: { batons, kubbs } (the engine's event)
    this.crack = null; // your field cracking (cracking)
  }

  // view: the engine's need().variant. side: this device's lane when the view does not
  // say (the engine's `lane`). items: the other lanes' pieces as they stand, by lane, where
  // the game hands them over (the race's view().lanes[K].items), else the view's own.
  take(view, side, items = null) {
    const before = this.view;
    this.view = view;
    this.side = view?.lane || side || "A";
    const now = performance.now();
    const land = view?.many
      ? view.events?.find((e) => e.kind === "land" && e.lane === this.side)
      : null;
    if (land)
      this.landed = {
        batons: view.lanes[this.side].batons,
        kubbs: land.kubbs ?? [],
      };
    for (const X of Object.keys(view?.lanes ?? {})) {
      // (the game's lanes are { X: { items } }, Race:view's)
      const got = items?.[X]?.items ?? view.lanes[X].items;
      if (got) this.settle(X, got, now);
    }
    if (view?.at != null && view.at !== before?.at) {
      this.at = view.at;
      this.takenAt = performance.now();
    }
    // kubbs newly down on either lane fall from now (the Speedway's pitches)
    for (const X of Object.keys(view?.lanes ?? {})) {
      for (const id of view.lanes[X].down ?? []) {
        const k = `${X}:${id}`;
        if (!this.fell.has(k)) this.fell.set(k, before ? now : -1e9);
      }
    }
    for (const fn of this.listeners) fn(view);
  }

  get mine() {
    return this.view?.lanes?.[this.side] ?? null;
  }
  get theirs() {
    return this.view?.lanes?.[otherOf(this.side)] ?? null;
  }
  get other() {
    return otherOf(this.side);
  }

  // The second game's view as the page may tell it: your own throw changes the state as you
  // release it, and what it did (a kubb down, one landed, a crack) is not told until its wood
  // has done it (the lane's `known`). The view before, until then.
  seen() {
    const v = this.view;
    const mine = this.mine;
    const old = this.told?.lanes?.[this.side];
    if (
      old &&
      mine &&
      v.phase !== "over" &&
      !mine.out &&
      mine.batons > old.batons &&
      mine.known > this.race()
    )
      return this.told;
    if (v !== this.told) this.seeCrack(this.told, v);
    return (this.told = v);
  }

  // Your baton is told, and what landed after it cracked your field: the field as it was over
  // full, to be seen for a moment.
  seeCrack(was, v) {
    const { batons, out } = v?.lanes?.[this.side] ?? {};
    if (!v?.many || !was || was.lanes?.[this.side]?.batons === batons) return;
    const l = landing(was, v, this.side);
    this.crack = null;
    if (!l?.cracked || out) return;
    const spots = this.landed?.batons === batons ? this.landed.kubbs : [];
    this.crack = {
      at: performance.now(),
      batons,
      cracks: was.lanes[this.side].cracks ?? 0,
      field: [
        ...l.kept.map((k) => ({ ...k, new: false })),
        ...l.stood.map((from, i) => ({ ...spots[i], from, new: true })),
      ],
    };
  }

  // Your field cracking now: { field, cracks, age, stage }, or null. `field`: the kubbs in it
  // ({ from, id, x, y, new }), `cracks` you had before; stage 0: they land, 1: it cracks.
  // Over with your next baton.
  cracking(now = performance.now()) {
    const c = this.crack;
    if (!c) return null;
    const age = now - c.at;
    if (age >= CRACK_SHOW.swept || this.mine?.batons !== c.batons)
      return (this.crack = null);
    return { ...c, age, stage: age < CRACK_SHOW.cracks ? 0 : 1 };
  }

  // The time what lands next on your pitch is judged at, ms since GO: now, or while your baton
  // is in the air its release (a kubb due since then lands after the next one).
  dueAt() {
    const t = this.race();
    const thrown = this.told !== this.view ? this.mine?.last?.t : null;
    return thrown == null ? t : Math.min(t, thrown);
  }

  // The second game: the lanes of the two rivals beside yours, [left, right] (many-view.js
  // besides). One who goes out stays a moment, then the next one in takes the pitch.
  beside(now = performance.now()) {
    const v = this.view;
    if (!v?.many) return [null, null];
    const live = this.pair.every((L) => !L || isIn(v.lanes[L]));
    if (this.pair.length && live) this.pairOut = null;
    else if (this.pair.length && (this.pairOut ??= now) + OUT_STAYS > now)
      return this.pair;
    if (!this.pair.length || !live) {
      this.pair = besides(v, this.side, this.pair);
      this.pairOut = null;
    }
    return this.pair;
  }

  // When a lane's pieces last changed, and whether they still move.
  movedAt(X) {
    return this.pieces.get(X)?.at ?? 0;
  }
  moving(X, now = performance.now()) {
    const p = this.pieces.get(X);
    return !!p && now - p.at < p.ease * 1000 + 50;
  }

  // Whether the race's clock runs: counting down, racing, or waiting on the photo.
  running() {
    const p = this.view?.phase;
    return p === "countdown" || p === "race" || p === "photo";
  }

  // ms since GO now on your clock: negative in the countdown, your time once you finish.
  now() {
    if (this.mine?.time != null) return this.mine.time;
    return this.race();
  }

  // ms since GO now on the race's clock, which runs until the race is decided.
  race() {
    const v = this.view;
    if (!v) return 0;
    // the race is over: its clock stopped when it was decided
    if (v.phase === "over" && v.decided != null) return v.decided;
    const real = this.source?.();
    if (real != null && Number.isFinite(real)) return real;
    if (this.at == null)
      return v.phase === "ready" ? -(v.countdown ?? 3000) : 0;
    if (!this.running()) return this.at;
    return this.at + (performance.now() - this.takenAt);
  }

  // A lane's pieces as they stand, new: each moves from where it was drawn to there over
  // `ease` s, so a throw that arrives late still plays as a fall, never a jump.
  settle(X, items, now, ease = 0.35) {
    const was = this.pieces.get(X);
    const from = was ? this.piecesAt(X, now) : null;
    this.pieces.set(X, { from, to: items, at: now, ease: was ? ease : 0 });
  }

  // A lane's pieces at `now` (performance.now()): { id, kind, team, x, y, z, axis }, or
  // null when the game gave none (the Speedway then draws from the counts).
  piecesAt(X, now = performance.now()) {
    const p = this.pieces.get(X);
    if (!p) return null;
    const k = p.ease > 0 ? Math.min(1, (now - p.at) / 1000 / p.ease) : 1;
    const e = k * k * (3 - 2 * k);
    // (a lane keeps every baton thrown under one id: pieceKeys tells them apart)
    const was = p.from ?? [];
    const before = new Map(pieceKeys(was).map((k, i) => [k, was[i]]));
    const keys = pieceKeys(p.to);
    return p.to.map((it, i) => {
      const to = posed(it);
      const a = before.get(keys[i]);
      if (!a || e >= 1) return to;
      const mix = (u, v) => u + (v - u) * e;
      const ax = a.axis.map((v, i) => mix(v, to.axis[i]));
      const n = Math.hypot(...ax) || 1;
      return {
        ...to,
        x: mix(a.x, to.x),
        y: mix(a.y, to.y),
        z: mix(a.z, to.z),
        axis: ax.map((v) => v / n),
      };
    });
  }

  // When (performance.now()) a lane's piece fell on the page, or null while it stands.
  fellAt(lane, id) {
    return this.fell.get(`${lane}:${id}`) ?? null;
  }
}

// An engine item ({ id, kind, team, x, y, z, qw, qx, qy, qz }) as the Speedway draws a
// neighbour's piece: its centre and its long axis, the body's z turned by its rotation.
// A lane's name: a person's as the race has it (their card's), a computer's as the page
// names it (its level, "Pro Bot"), the way Kubb's end screen does.
export function laneName(ctx, lane, X, fallback) {
  const page = ctx.side(X)?.name;
  return (lane?.cpu ? (page ?? lane?.name) : (lane?.name ?? page)) ?? fallback;
}

export function posed(it) {
  if (it.axis) return it;
  const { qw = 1, qx = 0, qy = 0, qz = 0 } = it;
  return {
    id: it.id,
    kind: it.kind,
    team: it.team,
    x: it.x,
    y: it.y,
    z: it.z ?? 0,
    axis: [
      2 * (qx * qz + qw * qy),
      2 * (qy * qz - qw * qx),
      1 - 2 * (qx * qx + qy * qy),
    ],
  };
}
