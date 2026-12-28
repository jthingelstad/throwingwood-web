// One race as the page sees it, shared by the HUD (which takes the views), the moments
// and the Speedway (which draws the other lane's pitch beside yours). The race clock is
// here: ms since GO, from the game's race clock where it has one (ctx.clock, the start's
// stamp on a shared pitch), else counted on from the last view's `at`.
import type { ModeContext } from "../types.ts";
import { otherOf, raceOrder } from "./words.ts";
import {
  besides,
  colourOf,
  isIn,
  landing,
  landsAlone,
  tellApart,
} from "./many-view.ts";
import { Rivals } from "./rivals.ts";
import { Watch } from "./many-watch.ts";

// How long a rival who went out stays on the pitch beside yours, ms: long enough to see it.
const OUT_STAYS = 3000;

// The second game's crack on your own pitch as it is seen, ms from the baton's result: the
// kubbs land, at `cracks` the field cracks over full, at `swept` they are gone. Only a
// picture over the pitch: the next aim is open under it.
export const CRACK_SHOW = { cracks: 450, swept: 850 };

export class Race {
  declare view: any;
  declare side: any;
  declare own: any;
  declare shared: boolean;
  declare away: ((lane: string) => boolean) | undefined;
  declare watch: Watch | null;
  declare source: any;
  declare at: any;
  declare takenAt: number;
  declare rivals: Rivals;
  declare pair: any;
  declare pairOut: number | null;
  declare told: any;
  declare landed: any;
  declare crack: any;

  constructor() {
    this.view = null;
    this.side = "A"; // the lane on this page's own pitch: yours, or the one watched
    this.own = "A"; // the lane you race in, null for a watcher
    this.shared = false; // on a shared pitch: a player who is out watches the others
    this.away = undefined; // (lane) => whether its person has gone from the pitch
    this.watch = null; // which lane a watcher sees (many-watch.ts), while one does
    this.source = null; // () => ms since GO, or null
    this.at = null; // the view's clock when it was taken, and when
    this.takenAt = 0;
    this.rivals = new Rivals(); // the other lanes' pieces (piecesAt)
    this.pair = []; // the second game's rivals beside yours, [left, right] (beside)
    this.pairOut = null; // when one of them went out
    this.told = null; // the view the page tells (seen)
    this.landed = null; // where your last kubbs landed: { batons, kubbs } (the engine's event)
    this.crack = null; // your field cracking (cracking)
  }

  // view: the engine's need().variant. side: this device's lane when the view does not
  // say (the engine's `lane`). items: the other lanes' pieces as they stand, by lane, where
  // the game hands them over (the race's view().lanes[K].items), else the view's own; frame:
  // the one they are in. main: the pieces of the pitch the game shows as its own.
  take(
    view: Record<string, any>,
    side: any,
    items: any = null,
    frame = "A",
    main: any = null,
  ) {
    const before = this.view;
    this.view = tellApart(view);
    this.own = view?.lane || side || (view?.many || this.crowd ? null : "A");
    const now = performance.now();
    this.look(now);
    const land = view?.many
      ? view.events?.find(
          (e: Record<string, any>) => e.kind === "land" && e.lane === this.side,
        )
      : null;
    if (land)
      this.landed = {
        batons: view.lanes[this.side].batons,
        kubbs: land.kubbs ?? [],
      };
    if (view?.at != null && view.at !== before?.at) {
      this.at = view.at;
      this.takenAt = performance.now();
    }
    const clock = this.clock();
    // (the game's own pitch is this lane, the engine's first for somebody with none)
    const first = view?.lane ?? Object.keys(view?.lanes ?? {}).sort()[0];
    for (const X of Object.keys(view?.lanes ?? {})) {
      if (X === this.side && !this.watch) continue;
      // (the game's lanes are { X: { items } }, Race:view's)
      const got =
        items?.[X]?.items ??
        view.lanes[X].items ??
        (this.watch && X === first ? main : null);
      if (got) this.rivals.take(X, view.lanes[X], got, clock, now, frame);
    }
  }

  // The lane on this page's own pitch: yours; for a watcher, or a player out of a shared
  // race, where something happens. Whether it is another one now.
  look(now = performance.now()) {
    const v = this.view;
    const out = !!v?.lanes?.[this.own]?.out;
    const watching =
      (!!v?.many || this.crowd) && (!this.own || (this.shared && out));
    if (!watching) this.watch = null;
    else if (!this.watch) {
      this.watch = new Watch();
      // (your own pitch a moment more, as you went out)
      if (this.own) Object.assign(this.watch, { lane: this.own, since: now });
    }
    const side = this.watch
      ? this.watch.at(v, this.clock(), now, this.away)
      : (this.own ?? "A");
    if (side === this.side) return false;
    this.side = side;
    this.pair = [];
    this.pairOut = this.told = this.crack = this.landed = null;
    return true;
  }

  // Lane X's colour as this page has it: yours is gold.
  colour(X: any) {
    return colourOf(this.view, X, this.own);
  }

  get mine() {
    return this.view?.lanes?.[this.side] ?? null;
  }
  // King Race with more than two in it.
  get crowd() {
    return !this.view?.many && Object.keys(this.view?.lanes ?? {}).length > 2;
  }
  // Its lanes as they are seen: a rival's baton in the air has changed nothing yet.
  field(): Record<string, any> {
    const lanes = this.view?.lanes ?? {};
    if (this.view?.phase === "over") return lanes;
    const clock = this.clock();
    return Object.fromEntries(
      Object.keys(lanes).map((L) => [
        L,
        L === this.side ? lanes[L] : (this.rivals.told(L, clock) ?? lanes[L]),
      ]),
    );
  }
  // King Race's other lane, as it is seen: its baton in the air has changed nothing yet.
  get theirs() {
    const lane = this.view?.lanes?.[this.other] ?? null;
    if (!lane || this.view.many || this.view.phase === "over") return lane;
    return this.rivals.told(this.other, this.clock()) ?? lane;
  }
  // ms until what lane X's baton in the air does may be told.
  unseen(X: string) {
    return this.view?.phase === "over"
      ? 0
      : this.rivals.unseen(X, this.clock());
  }
  // The other lane: of more than two, the rival in front.
  get other() {
    if (!this.crowd) return otherOf(this.side);
    return raceOrder(this.view, this.field()).find((L) => L !== this.side)!;
  }

  // Whose pitch stands `n` places from yours in King Race (1 to the right, -1 to the left),
  // or null. Everybody keeps the same neighbours: a race of two has one, to the right.
  neighbour(n: number): string | null {
    if (!n || !this.view || this.view.many) return null;
    if (!this.crowd) return n === 1 ? otherOf(this.side) : null;
    const all = Object.keys(this.view.lanes).sort();
    // right, left, two to the right, two to the left, while there is somebody left
    const nth = Math.abs(n) * 2 - (n > 0 ? 1 : 0);
    if (nth >= all.length) return null;
    const at = all.indexOf(this.side) + n;
    return all[((at % all.length) + all.length) % all.length];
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
  seeCrack(was: Record<string, any> | null, v: Record<string, any>) {
    const { batons, out } = v?.lanes?.[this.side] ?? {};
    if (this.watch) return;
    if (landsAlone(v)) return this.seeLanding(was, v);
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
        ...l.kept.map((k: any) => ({ ...k, new: false })),
        ...l.stood.map((from: string, i: number) => ({
          ...spots[i],
          from,
          new: true,
        })),
      ],
    };
  }

  // The same where kubbs land by themselves: the engine's lane says what its last one did, and
  // the field it found full.
  seeLanding(was: Record<string, any> | null, v: Record<string, any>) {
    const { landing: l, out } = v.lanes?.[this.side] ?? {};
    const old = was?.lanes?.[this.side];
    if (!l?.cracked || out || !old || old.landing?.t === l.t) return;
    this.crack = {
      at: performance.now(),
      batons: null,
      cracks: old.cracks ?? 0,
      field: (l.full ?? []).map((k: any) => ({ ...k, new: false })),
    };
  }

  // Your field cracking now: { field, cracks, age, stage }, or null. `field`: the kubbs in it
  // ({ from, id, x, y, new }), `cracks` you had before; stage 0: they land, 1: it cracks.
  // Over with your next baton, when it was a baton's (`batons`).
  cracking(now = performance.now()) {
    const c = this.crack;
    if (!c) return null;
    const age = now - c.at;
    const next = c.batons != null && this.mine?.batons !== c.batons;
    if (age >= CRACK_SHOW.swept || next) return (this.crack = null);
    return { ...c, age, stage: age < CRACK_SHOW.cracks ? 0 : 1 };
  }

  // The time what lands next on your pitch is judged at, ms since GO: now, or while your baton
  // is in the air its release (a kubb due since then lands after the next one). Where kubbs
  // land by themselves a baton holds none of them up.
  dueAt() {
    const t = this.race();
    if (landsAlone(this.view)) return t;
    const thrown = this.told !== this.view ? this.mine?.last?.t : null;
    return thrown == null ? t : Math.min(t, thrown);
  }

  // The second game: the lanes of the two rivals beside yours, [left, right] (many-view.ts
  // besides). One who goes out stays a moment, then the next one in takes the pitch.
  beside(now = performance.now()) {
    const v = this.view;
    if (!v?.many) return [null, null];
    const live = this.pair.every((L: string) => !L || isIn(v.lanes[L]));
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

  // A rival's pieces now (rivals.ts at), or null when the game gave none.
  piecesAt(X: string, now = performance.now()) {
    return this.rivals.at(X, this.clock(), now);
  }
}

// A lane's name: a person's as the race has it (their card's), a computer's as the page
// names it (its level, "Pro Bot"), the way Kubb's end screen does.
export function laneName(
  ctx: ModeContext,
  lane: Record<string, any>,
  X: string | number,
  fallback: any,
) {
  const page = ctx.side(X)?.name;
  return (lane?.cpu ? (page ?? lane?.name) : (lane?.name ?? page)) ?? fallback;
}
