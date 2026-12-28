// Which lane somebody watching the second game, or a King Race of more than two, sees large: a watcher, a room's screen, or a
// player who is out. It goes to where something happens: a crack about to come, one that just
// came, a clear; in King Race a kubb down. While a person is still in, it is a person's lane, never a computer's, and
// never the empty pitch of somebody who is away while there is another to show.
import { danger, isIn, lanesIn } from "./many-view.ts";

export const WATCH = {
  least: 4000, // ms a lane is shown at the least
  most: 12000, // and at the most, while another could be
  gone: 3000, // a lane that went out is seen this long
  fresh: 2500, // how long what just happened counts
};

export class Watch {
  declare lane: string | null;
  declare since: number;
  declare outAt: number | null;
  declare was: any;
  declare hot: Record<string, any>;

  constructor() {
    this.lane = null;
    this.since = -1e9; // when it was turned to
    this.outAt = null; // when it went out
    this.was = null; // the view before
    this.hot = {}; // lane -> { at, worth } of what last happened in it
  }

  // The lanes there are to show: people still in and here, else whoever is in and here,
  // else whoever is in, else all. `away`: whether a lane's person has gone from the pitch.
  static from(
    view: Record<string, any>,
    away: (lane: string) => boolean = () => false,
  ) {
    const all = lanesIn(view);
    const still = all.filter((L) => isIn(view.lanes[L]));
    const here = still.filter((L) => !away(L));
    const inn = here.length ? here : still;
    const people = here.filter((L) => !view.lanes[L].cpu);
    return people.length ? people : inn.length ? inn : all;
  }

  // What happened between the views, by lane.
  note(view: Record<string, any>, now: any) {
    const was = this.was?.lanes;
    this.was = view;
    if (!was) return;
    for (const L of lanesIn(view)) {
      const a = was[L] ?? {};
      const b = view.lanes[L];
      const worth =
        b.out && !a.out
          ? 5
          : (b.cracks ?? 0) > (a.cracks ?? 0)
            ? 4
            : (b.clears ?? 0) > (a.clears ?? 0)
              ? 3
              : !view.many && b.left < a.left
                ? 2
                : 0;
      if (worth) this.hot[L] = { at: now, worth };
    }
  }

  // How much there is to see in a lane now.
  worth(
    view: Record<string, any>,
    L: string,
    t: number | undefined,
    now: number,
  ) {
    const hot = this.hot[L];
    const just = hot && now! - hot.at < WATCH.fresh ? hot.worth : 0;
    return Math.max(just, danger(view, L, t) * 2);
  }

  // The lane to show large now. `t`: ms since GO, `now`: performance.now(), `away` as above.
  at(view: Record<string, any>, t: any, now: number, away: any) {
    if (view !== this.was) this.note(view, now);
    const lanes = Watch.from(view, away);
    const age = now! - this.since;
    const go = (L: string | null) => {
      this.lane = L;
      this.since = now;
      this.outAt = null;
      return L;
    };
    if (!this.lane || !view.lanes[this.lane]) return go(lanes[0]);
    if (view.phase === "over") return this.lane;
    if (!isIn(view.lanes[this.lane])) {
      this.outAt ??= now;
      if (now! - this.outAt! < WATCH.gone) return this.lane;
    } else if (lanes.includes(this.lane) && age < WATCH.least) return this.lane;
    const others = lanes.filter((L) => L !== this.lane);
    if (!others.length) return this.lane;
    const best = others
      .map((L) => ({ L, w: this.worth(view, L, t, now) }))
      .sort((a, b) => b.w - a.w || (a.L < b.L ? -1 : 1))[0];
    if (!lanes.includes(this.lane)) return go(best.L);
    if (best.w > this.worth(view, this.lane, t, now)) return go(best.L);
    // nothing anywhere: the next one round, so everybody is seen
    if (age >= WATCH.most)
      return go(others.find((L) => L > this.lane!) ?? others[0]);
    return this.lane;
  }
}
