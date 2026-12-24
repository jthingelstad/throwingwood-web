// Kubb 99's three additions as the screen tells them (kubb-engine docs/notes/races.md "Ramp,
// showdown and spill"): the kubbs coming faster, the last two's showdown, and a lane that goes
// out sending its field on. Plain functions of the engine's view; a game without them (its
// `many` has none of `ramp`, `showdown`, `spill`) gets null and "" from all of them.
import { phrase, sentence } from "../../game/translate.js";
import { isIn, lanesIn, shortName } from "./many-view.js";

// Whether this game is played with any of them.
export const hasExtras = (view) =>
  !!(view?.many?.ramp || view?.many?.spill || view?.many?.showdown);

// What each kubb a lane knocks down sends, at `t` (ms since GO): its showdown's own pressure
// once it is in one, else everybody's. { p, next }: `next` is when it rises again. The view may
// be some seconds old, so a rise since is counted here.
export function pressureAt(view, lane, t) {
  // (the showdown is on, and your first throw in it still to come: it counts at its pressure)
  const duel = view?.many?.showdown;
  if (duel?.step && !lane?.showdown && t >= duel.from)
    return {
      p: duel.pressure + Math.floor((t - duel.from) / duel.step),
      next: null,
    };
  const from = lane?.showdown ?? view?.many;
  const p = from?.pressure ?? 1;
  const next = from?.pressureNext ?? null;
  return next != null && t >= next ? { p: p + 1, next: null } : { p, next };
}

// The pressure's line under the clock: "Sends x2", and in its last seconds when it rises.
const SOON = 10000;
export function sendsWords(view, lane, t) {
  const { p, next } = pressureAt(view, lane, t);
  if (!view?.many?.showdown && next != null && next > t && next - t <= SOON)
    return sentence`x${p + 1} in ${Math.ceil((next - t) / 1000)} s`;
  return sentence`Sends x${p}`;
}

// The showdown as lane `me` sees it, or null: { them (the other lane), from, on (its time has
// come), entered (your first throw in it is made), place: 1 ahead, 0 level, -1 behind }.
export function duelOf(view, me, t) {
  const s = view?.many?.showdown;
  const mine = view?.lanes?.[me];
  if (!s || !isIn(mine)) return null;
  const them = lanesIn(view).find((L) => L !== me && isIn(view.lanes[L]));
  if (!them) return null;
  const a = mine.place ?? 1;
  const b = view.lanes[them].place ?? 1;
  return {
    them,
    from: s.from,
    on: t >= s.from,
    entered: !!mine.showdown,
    place: Math.sign(b - a),
  };
}

export const duelWord = (place) =>
  place > 0 ? phrase("Ahead") : place < 0 ? phrase("Behind") : phrase("Even");

// The lanes that went out between two views, in order.
export function newKnockouts(was, view) {
  const had = new Set((was?.many?.knockouts ?? []).map((k) => k.lane));
  return (view?.many?.knockouts ?? []).filter((k) => !had.has(k.lane));
}

// The kubbs sent between two views: [{ from, to, n, at, spill }]. Two sent alike at one moment
// are two; `spill` is a field sent on by a lane as it went out.
export function newAttacks(was, view) {
  const key = (a) => `${a.from}>${a.to}@${a.at}x${a.n}`;
  const had = new Map();
  for (const a of was?.many?.attacks ?? [])
    had.set(key(a), (had.get(key(a)) ?? 0) + 1);
  const out = [];
  for (const a of view?.many?.attacks ?? []) {
    const n = had.get(key(a)) ?? 0;
    if (n) had.set(key(a), n - 1);
    else out.push({ ...a });
  }
  for (const k of view?.many?.knockouts ?? []) {
    if (k.n == null) continue;
    const a = out.findLast(
      (x) =>
        x.from === k.lane && x.to === k.to && x.at === k.lands && x.n === k.n,
    );
    if (a) a.spill = true;
  }
  return out;
}

// ---------- the big words ----------

export function rampBanner(p) {
  return {
    kind: "ramp",
    title: sentence`Kubbs x${p}`,
    line: sentence`Each kubb you knock down sends ${p}`,
    ms: 2000,
  };
}

export function showdownBanner(view, duel) {
  const who = shortName(view.lanes[duel.them], duel.them);
  return {
    kind: "showdown",
    title: phrase("Showdown!"),
    line: sentence`You and ${who}. Clean pitch, one crack at most.`,
    ms: 3000,
    first: true,
  };
}

// A lane going out, seen from `me`'s: who did it and whose way its field went.
export function knockoutBanner(view, k, me) {
  if (k.lane === me) return null; // (the end says it)
  const who = (L) => shortName(view.lanes[L], L);
  const mine = k.by === me;
  const atMe = k.to === me && isIn(view.lanes[me]);
  return {
    kind: atMe ? "danger" : mine ? "good" : "out",
    title: mine
      ? sentence`You knocked out ${who(k.lane)}`
      : k.by
        ? sentence`${who(k.by)} knocked out ${who(k.lane)}`
        : sentence`${who(k.lane)} is out`,
    line: atMe
      ? sentence`${k.n} kubbs are flying at you!`
      : k.to
        ? sentence`${k.n} kubbs fly to ${who(k.to)}`
        : k.how === "early"
          ? phrase("Early king")
          : "",
    ms: mine || atMe ? 2200 : 1500,
    small: !mine && !atMe,
  };
}

// The big words one at a time: a showdown goes before what waits, and a small one that has
// waited too long says nothing.
export class Banners {
  constructor({ stale = 3000 } = {}) {
    this.stale = stale;
    this.queue = [];
    this.now = null;
  }
  push(b, t) {
    if (!b) return;
    // (a rise of the pressure while a showdown begins is not the news)
    if (b.first) this.queue = this.queue.filter((x) => x.kind !== "ramp");
    this.queue[b.first ? "unshift" : "push"]({ ...b, t });
  }
  // The one to show at `t` (ms), or null.
  at(t) {
    if (this.now && t - this.now.shown < this.now.ms) {
      // yours and the showdown do not wait behind somebody else's
      if (!(this.now.small && this.queue.some((b) => !b.small)))
        return this.now;
    }
    this.now = null;
    this.queue = this.queue.filter((b) => b.first || t - b.t <= this.stale);
    const i = this.queue.findIndex((b) => !b.small);
    const [next] = this.queue.splice(Math.max(0, i), 1);
    if (next) this.now = { ...next, shown: t };
    return this.now;
  }
}
