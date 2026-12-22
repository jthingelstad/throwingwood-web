// Speed Kubb's second game read for the screen: who is who, your place, how full a lane is,
// who did what to whom. Plain functions of the engine's view (need().variant): the top of the
// screen (many-hud.js), the hall (speedway.js) and the end (many-end.js) all read it here, so
// they say the same thing. The rules are the engine's.

// The rivals' colours, in lane order (yours is gold, PAINT.lanes[0]). None is the turf's green
// or the red of a crack, and none is ever the only sign: each goes with the rival's number.
export const RIVALS = [
  "#3b82f6",
  "#f08a24",
  "#8b5cf6",
  "#12a5a0",
  "#e64f9c",
  "#8a5a3c",
  "#64748b",
];
export const MINE = "#ffd23f";

export const lanesIn = (view) => Object.keys(view?.lanes ?? {}).sort();

// The lanes in the view's order, yours first.
export function lanesOf(view) {
  const all = lanesIn(view);
  const me = view?.lane ?? "A";
  return [me, ...all.filter((L) => L !== me)];
}

// Whether a lane is still in.
export const isIn = (lane) => !!lane && !lane.out && lane.time == null;

// How many lanes are still in.
export const stillIn = (view) =>
  Object.values(view?.lanes ?? {}).filter(isIn).length;

// A lane's colour, seen from `me`'s lane.
export function colourOf(view, L, me = view?.lane ?? "A") {
  if (L === me) return MINE;
  const i = lanesIn(view)
    .filter((X) => X !== me)
    .indexOf(L);
  return RIVALS[Math.max(0, i) % RIVALS.length];
}

// A rival in a letter or two, for a tile or a kubb: a computer's number ("4" for
// "Club Bot 4"; the first has none in its name and is 1), a person's initials.
export function tagOf(lane, L = "") {
  const name = String(lane?.name ?? "").trim();
  if (lane?.cpu) return /(\d+)$/.exec(name)?.[1] ?? "1";
  const letters = name
    .split(/\s+/)
    .map((w) => [...w][0] ?? "")
    .join("")
    .slice(0, 2);
  return letters.toUpperCase() || L;
}

// A rival's name short enough for a callout: "Bot 4", a person's whole name.
export const shortName = (lane, L = "") =>
  lane?.cpu ? `Bot ${tagOf(lane, L)}` : (lane?.name ?? `Lane ${L}`);

// A lane's kubbs down on the pitch it plays now (a clear sets up a fresh one: its splits run
// on across them, so King Race's progress is not this).
export const downNow = (lane) =>
  Math.max(0, Math.min(5, 5 - (lane?.left ?? 5)));

// The kubbs standing in a lane's field: { n, max }. One that lands on a full one cracks it.
export const fieldOf = (view, lane) => ({
  n: lane?.field?.length ?? 0,
  max: view?.many?.fieldMax ?? 5,
});

// Who sent the kubbs waiting for a lane, one a kubb, in the order they land.
export const waitingFrom = (lane) =>
  (lane?.waiting ?? []).flatMap((w) =>
    Array.from({ length: w.n }, () => w.from),
  );

// Whether what lands with a lane's next baton is more than its field has room for (`t`, ms
// since GO: nobody is cracked before the grace is over).
export function crackComing(view, lane, t = Infinity) {
  if (!isIn(lane) || t < (view.many?.graceUntil ?? 0)) return false;
  const f = fieldOf(view, lane);
  return f.n + Math.min(lane.incoming ?? 0, view.many?.landMax ?? 2) > f.max;
}

// A lane's place now, 1 the best; lanes level share it (the engine's, in or out).
export const placeNow = (view, L = view?.lane) =>
  view?.lanes?.[L]?.place ?? null;

// The place of a lane that is out: the engine's (4.0.8 `place`), else after every lane
// still in.
export const placeOut = (view, L = view?.lane) =>
  view?.lanes?.[L]?.place ?? stillIn(view) + 1;

// The rivals, the one in most trouble first: cracks, then how full it is with what is on its
// way; those out last, the latest first.
export function byTrouble(view, me = view?.lane ?? "A") {
  const of = (L) => view.lanes[L];
  const load = (L) => fieldOf(view, of(L)).n + (of(L).incoming ?? 0);
  return lanesIn(view)
    .filter((L) => L !== me)
    .sort((a, b) => {
      if (isIn(of(a)) !== isIn(of(b))) return isIn(of(a)) ? -1 : 1;
      if (!isIn(of(a))) return (of(b).outAt ?? 0) - (of(a).outAt ?? 0);
      return (
        (of(b).cracks ?? 0) - (of(a).cracks ?? 0) ||
        load(b) - load(a) ||
        (a < b ? -1 : 1)
      );
    });
}

// How near a lane is to going out: 2 when what lands next would put it out, 1 with one crack
// left, else 0.
export function danger(view, L = view?.lane, t = Infinity) {
  const lane = view?.lanes?.[L];
  if (!isIn(lane)) return 0;
  if ((view.many?.cracksOut ?? 3) - (lane.cracks ?? 0) > 1) return 0;
  return crackComing(view, lane, t) ? 2 : 1;
}

// The two rivals on the pitches beside yours, [left, right]: the nearest lanes still in,
// counting round. `was` is the pair before: a rival stays where it is while it is in.
export function besides(view, me = view?.lane ?? "A", was = []) {
  const all = lanesIn(view);
  const at = all.indexOf(me);
  const n = all.length;
  const round = (step) =>
    Array.from(
      { length: n - 1 },
      (_, i) => all[(((at + step * (i + 1)) % n) + n) % n],
    );
  const live = (L) => isIn(view.lanes[L]);
  const kept = was.map((L) => (L && live(L) ? L : null));
  const pair = [kept[0] ?? null, kept[1] ?? null];
  for (const [i, step] of [
    [1, 1],
    [0, -1],
  ])
    pair[i] ??= round(step).find((L) => live(L) && !pair.includes(L)) ?? null;
  // (fewer rivals in than pitches: the one that stood there last stays, out)
  return pair.map((L, i) => L ?? was[i] ?? null);
}

// The next of the kubbs flying at lane L: { n, at, from } of the soonest attack still in the
// air, or null. `now` is the race clock.
export function nextLanding(view, L, now) {
  let best = null;
  for (const a of view?.many?.attacks ?? []) {
    if (a.to !== L || a.at <= now) continue;
    if (!best || a.at < best.at) best = { n: a.n, at: a.at, from: a.from };
  }
  return best;
}

// The last lane your kubbs went to, or null.
export function lastHit(view, L) {
  const list = (view?.many?.attacks ?? []).filter((a) => a.from === L);
  return list.at(-1) ?? null;
}

// Who sent the last kubb lane L took in (the order they reach it: by time, then by lane),
// which is the one that cracked it when it has just cracked. Or null.
export function lastFrom(view, L) {
  if (view?.lanes?.[L]?.by) return view.lanes[L].by;
  const said = (view?.events ?? []).findLast(
    (e) => e.kind === "crack" && e.lane === L,
  );
  if (said?.by) return said.by;
  const list = (view?.many?.attacks ?? [])
    .filter((a) => a.to === L)
    .sort((a, b) => a.at - b.at || (a.from < b.from ? -1 : 1))
    .flatMap((a) => Array.from({ length: a.n }, () => a.from));
  const taken = list.length - (view?.lanes?.[L]?.incoming ?? 0);
  return list[taken - 1] ?? null;
}

// Two kubbs and more with one baton.
export const multiWord = (n) =>
  n === 2 ? "Double!" : n === 3 ? "Triple!" : `${n} with one baton!`;

const FIELD_FIRST = "Field kubbs first";

// What happened between two views, as short callouts: [{ text, kind, rank }], what matters
// most first. rank 3: yours to know at once; 2: worth a line; 1: only when nothing else is.
export function callouts(was, view, me = view?.lane ?? "A") {
  if (!was?.many || !view?.many) return [];
  const out = [];
  const add = (rank, kind, text) => out.push({ rank, kind, text });
  const who = (L) => shortName(view.lanes[L], L);
  const of = view.many.cracksOut ?? 3;
  for (const L of lanesIn(view)) {
    const a = was.lanes?.[L] ?? {};
    const b = view.lanes[L];
    const cracked = (b.cracks ?? 0) > (a.cracks ?? 0);
    const by = cracked || (b.out && !a.out) ? lastFrom(view, L) : null;
    if (L === me) {
      if (b.out && !a.out) continue; // (the end says it)
      if (cracked)
        add(
          3,
          "bad",
          `${by ? `${who(by)} cracked you` : "Cracked"} · ${of - b.cracks} left`,
        );
      else if ((b.clears ?? 0) > (a.clears ?? 0))
        add(
          3,
          "clear",
          a.cracks > b.cracks ? "Cleared · a crack healed" : "Cleared",
        );
      // a base kubb struck with the field still up was stood up again: say why
      if (b.last?.early?.length && b.last.t !== a.last?.t)
        add(2, "bad", FIELD_FIRST);
    } else if (b.out && !a.out) {
      const mine = b.out === "cracked" && by === me;
      add(
        mine ? 3 : 2,
        mine ? "good" : "out",
        mine ? `You put ${who(L)} out` : `${who(L)} is out`,
      );
    } else if (cracked && by === me) add(2, "good", `You cracked ${who(L)}`);
  }
  // one baton that took two or more of yours, unless what it did to a rival or your pitch is
  // the news (one line a baton, the weightier)
  const last = view.lanes[me]?.last;
  const took = last?.took ?? 0;
  const multi = took >= 2 && last.t !== was.lanes?.[me]?.last?.t;
  if (multi && !out.some((c) => c.rank === 3 || c.kind === "good")) {
    const i = out.findIndex((c) => c.text === FIELD_FIRST);
    if (i >= 0) out.splice(i, 1);
    add(2.5, "multi", multiWord(took));
  }
  const had = was.many.attacks?.length ?? 0;
  if ((view.many.attacks?.length ?? 0) > had) {
    // (the list is in the order they land: what is new is what the old one has not)
    const key = (a) => `${a.from}>${a.to}@${a.at}`;
    const seen = new Set((was.many.attacks ?? []).map(key));
    for (const a of view.many.attacks) {
      if (seen.has(key(a))) continue;
      if (a.from === me && !multi)
        add(1, "good", `Sent ${a.n} to ${who(a.to)}`);
      else if (a.to === me && isIn(view.lanes[me]))
        add(2, "bad", `${who(a.from)} sent you ${a.n}`);
    }
  }
  if (stillIn(view) === 2 && stillIn(was) > 2 && isIn(view.lanes[me])) {
    const last = lanesIn(view).find((L) => L !== me && isIn(view.lanes[L]));
    add(3, "clear", `Only ${who(last)} left`);
  }
  return out.sort((a, b) => b.rank - a.rank);
}

// The callouts one at a time: each stays `hold` ms at least, the next by rank. What is not
// worth the wait is dropped: a line about two throws ago says nothing.
export class Callouts {
  constructor({ hold = 1300, stay = 2600, stale = 2500, most = 3 } = {}) {
    Object.assign(this, { hold, stay, stale, most });
    this.queue = [];
    this.now = null;
  }

  push(list, t) {
    for (const c of list) this.queue.push({ ...c, t });
    this.queue.sort((a, b) => b.rank - a.rank || a.t - b.t);
    this.queue.length = Math.min(this.queue.length, this.most);
  }

  // The callout to show at `t` (ms), or null.
  at(t) {
    const cur = this.now;
    const age = cur ? t - cur.shown : Infinity;
    this.queue = this.queue.filter((c) => t - c.t <= this.stale);
    if (age >= this.hold && this.queue.length)
      this.now = { ...this.queue.shift(), shown: t };
    else if (age >= this.stay) this.now = null;
    return this.now;
  }
}

// The pressure in words: "x2", and in its last seconds when it next rises ("x3 in 9 s"),
// else "": a count that runs all the time is only one more number.
const PRESS_SOON = 10000;
export function pressureWords(many, now) {
  if (!many) return { now: "", next: "" };
  const p = many.pressure ?? 1;
  const next =
    many.pressureNext != null &&
    many.pressureNext > now &&
    many.pressureNext - now <= PRESS_SOON
      ? `x${p + 1} in ${Math.ceil((many.pressureNext - now) / 1000)} s`
      : "";
  // ("x": the display face has no multiplication sign)
  return { now: `x${p}`, next };
}

export const ordinal = (n) =>
  n +
  (n % 10 === 1 && n % 100 !== 11
    ? "st"
    : n % 10 === 2 && n % 100 !== 12
      ? "nd"
      : n % 10 === 3 && n % 100 !== 13
        ? "rd"
        : "th");

// A lane in words for a screen reader.
export function manyLaneWords(label, lane, cracksOut = 3) {
  if (lane?.out) return `${label}: out`;
  const inc = lane?.incoming ?? 0;
  const field = lane?.field?.length ?? 0;
  return [
    `${label}: ${downNow(lane)} of 5 kubbs down`,
    ...(field ? [`${field} in the field`] : []),
    `${lane?.cracks ?? 0} of ${cracksOut} cracks`,
    ...(inc ? [`${inc} coming`] : []),
  ].join(", ");
}
