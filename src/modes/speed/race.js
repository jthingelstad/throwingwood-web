// One race as the page sees it, shared by the HUD (which takes the views), the moments
// and the Speedway (which draws the other lane's pitch beside yours). The race clock is
// here: ms since GO, from the game's race clock where it has one (ctx.clock, the start's
// stamp on a shared pitch), else counted on from the last view's `at`.
import { otherOf } from "./words.js";
import { besides, isIn } from "./many-view.js";
import { Rivals } from "./rivals.js";

// How long a rival who went out stays on the pitch beside yours, ms: long enough to see it.
const OUT_STAYS = 3000;

export class Race {
  constructor() {
    this.view = null;
    this.side = "A";
    this.source = null; // () => ms since GO, or null
    this.at = null; // the view's clock when it was taken, and when
    this.takenAt = 0;
    this.rivals = new Rivals(); // the other lanes' pieces (piecesAt)
    this.pair = []; // the second game's rivals beside yours, [left, right] (beside)
    this.pairOut = null; // when one of them went out
    this.told = null; // the view the page tells (seen)
  }

  // view: the engine's need().variant. side: this device's lane when the view does not
  // say (the engine's `lane`). items: the other lanes' pieces as they stand, by lane, where
  // the game hands them over (the race's view().lanes[K].items), else the view's own; frame:
  // the one they are in.
  take(view, side, items = null, frame = "A") {
    const before = this.view;
    this.view = view;
    this.side = view?.lane || side || "A";
    const now = performance.now();
    if (view?.at != null && view.at !== before?.at) {
      this.at = view.at;
      this.takenAt = performance.now();
    }
    const clock = this.clock();
    for (const X of Object.keys(view?.lanes ?? {})) {
      if (X === this.side) continue;
      // (the game's lanes are { X: { items } }, Race:view's)
      const got = items?.[X]?.items ?? view.lanes[X].items;
      if (got) this.rivals.take(X, view.lanes[X], got, clock, now, frame);
    }
  }

  get mine() {
    return this.view?.lanes?.[this.side] ?? null;
  }
  // King Race's other lane, as it is seen: its baton in the air has changed nothing yet.
  get theirs() {
    const lane = this.view?.lanes?.[this.other] ?? null;
    if (!lane || this.view.many || this.view.phase === "over") return lane;
    return this.rivals.told(this.other, this.clock()) ?? lane;
  }
  // ms until what lane X's baton in the air does may be told.
  unseen(X) {
    return this.view?.phase === "over"
      ? 0
      : this.rivals.unseen(X, this.clock());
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
    return (this.told = v);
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

  // ms since GO on the game's own clock, which runs on when the race is decided: a baton
  // still in the air then lands.
  clock() {
    const t = this.source?.();
    return t != null && Number.isFinite(t) ? t : this.race();
  }

  // A rival's pieces now (rivals.js at), or null when the game gave none.
  piecesAt(X, now = performance.now()) {
    return this.rivals.at(X, this.clock(), now);
  }
}

// A lane's name: a person's as the race has it (their card's), a computer's as the page
// names it (its level, "Pro Bot"), the way Kubb's end screen does.
export function laneName(ctx, lane, X, fallback) {
  const page = ctx.side(X)?.name;
  return (lane?.cpu ? (page ?? lane?.name) : (lane?.name ?? page)) ?? fallback;
}
