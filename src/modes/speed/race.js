// One race as the page sees it, shared by the HUD (which takes the views), the moments
// and the Speedway (which draws the other lane's pitch beside yours). The race clock is
// here: ms since GO, from the game's race clock where it has one (ctx.clock, the start's
// stamp on a shared pitch), else counted on from the last view's `at`.
import { otherOf } from "./words.js";

export class Race {
  constructor() {
    this.view = null;
    this.side = "A";
    this.source = null; // () => ms since GO, or null
    this.at = null; // the view's clock when it was taken, and when
    this.takenAt = 0;
    this.fell = new Map(); // lane:id -> when (performance.now()) it fell on the page
    this.listeners = new Set();
  }

  take(view, side) {
    const before = this.view;
    this.view = view;
    this.side = side || "A";
    if (view?.at != null && view.at !== before?.at) {
      this.at = view.at;
      this.takenAt = performance.now();
    }
    // kubbs newly down on either lane fall from now (the Speedway's pitches)
    const now = performance.now();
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
    const real = this.source?.();
    if (real != null && Number.isFinite(real)) return real;
    if (this.at == null)
      return v.phase === "ready" ? -(v.countdown ?? 3000) : 0;
    if (!this.running()) return this.at;
    return this.at + (performance.now() - this.takenAt);
  }

  // When (performance.now()) a lane's piece fell on the page, or null while it stands.
  fellAt(lane, id) {
    return this.fell.get(`${lane}:${id}`) ?? null;
  }
}
