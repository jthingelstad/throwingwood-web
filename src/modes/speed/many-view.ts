// Speed Kubb's second game read for the screen: who is who, your place, how full a lane is,
// who did what to whom. Plain functions of the engine's view (need().variant): the top of the
// screen (many-hud.ts), the hall (speedway.ts) and the end (many-end.ts) all read it here, so
// they say the same thing. The rules are the engine's.

// The rivals' colours, in lane order (yours is gold, PAINT.lanes[0]). None is the turf's green
// or the red of a crack, and none is ever the only sign: each goes with the rival's number.
import { phrase, placeNumber, sentence } from "../../game/translate.ts";
import { NUMERALS, apartNames } from "../../game/names.ts";
import { language } from "../../game/language.ts";
import { table } from "../../languages/index.ts";
export const RIVALS = [
  "#3b82f6",
  "#f08a24",
  "#8b5cf6",
  "#12a5a0",
  "#e64f9c",
  "#8a5a3c",
  "#64748b",
  "#7dd3fc",
  "#d8b4fe",
  "#fda4af",
  "#1e3a8a",
];
export const MINE = "#ffd23f";

export const lanesIn = (view: Record<string, any>) =>
  Object.keys(view?.lanes ?? {}).sort();

// The lanes in the view's order, yours first.
export function lanesOf(view: Record<string, any>) {
  const all = lanesIn(view);
  const me = view?.lane ?? "A";
  return [me, ...all.filter((L) => L !== me)];
}

// Whether a lane is still in.
export const isIn = (lane: Record<string, any>) =>
  !!lane && !lane.out && lane.time == null;

// How many lanes are still in.
export const stillIn = (view: Record<string, any>) =>
  Object.values(view?.lanes ?? {}).filter(isIn).length;

// A lane's colour, seen from `me`'s lane.
export function colourOf(
  view: Record<string, any>,
  L: any,
  me: any = view?.lane ?? "A",
) {
  if (L === me) return MINE;
  const i = lanesIn(view)
    .filter((X) => X !== me)
    .indexOf(L);
  // (for a watcher, who has no lane, the twelfth is the gold one)
  return RIVALS[Math.max(0, i)] ?? MINE;
}

// Two people with one name are told apart as the lobby does it (src/game/names.ts), in the
// order of their lanes: "Lucky Larch" and "Lucky Larch II". The engine's view, with the names
// as they are shown; done twice it changes nothing.
export function tellApart(view: Record<string, any>) {
  // (King Race between two says You and the other one)
  if (!view?.many && lanesIn(view).length < 3) return view;
  const people = lanesIn(view).filter(
    (L) => !view.lanes[L].cpu && view.lanes[L].name,
  );
  const names = apartNames(
    people.map((id) => ({ id, name: view.lanes[id].name })),
  );
  for (const L of people) view.lanes[L].name = names.get(L);
  return view;
}

// A rival in a letter or two, for a tile or a kubb: a computer's number ("4" for
// "Club Bot 4"; the first has none in its name and is 1), a person's initials, or with the
// numeral of a second with the name "L2".
export function tagOf(lane: Record<string, any>, L = "") {
  const name = String(lane?.name ?? "").trim();
  if (lane?.cpu) return /(\d+)$/.exec(name)?.[1] ?? "1";
  const nth = NUMERALS.indexOf(/ [IV]+$/.exec(name)?.[0] ?? "-");
  if (nth > 0) return `${[...name][0].toUpperCase()}${nth + 1}`;
  const letters = name
    .split(/\s+/)
    .map((w) => [...w][0] ?? "")
    .join("")
    .slice(0, 2);
  return letters.toUpperCase() || L;
}

// A rival's name short enough for a callout: "Bot 4", a person's whole name.
export const shortName = (lane: Record<string, any>, L = "") =>
  lane?.cpu
    ? sentence`Bot ${tagOf(lane, L)}`
    : (lane?.name ?? sentence`Lane ${L}`);

// A lane's kubbs down on the pitch it plays now (a clear sets up a fresh one: its splits run
// on across them, so King Race's progress is not this).
export const downNow = (lane: Record<string, any>) =>
  Math.max(0, Math.min(5, 5 - (lane?.left ?? 5)));

// The kubbs standing in a lane's field: { n, max }. One that lands on a full one cracks it.
export const fieldOf = (
  view: Record<string, any>,
  lane: Record<string, any>,
) => ({
  n: lane?.field?.length ?? 0,
  max: view?.many?.fieldMax ?? 5,
});

// Who sent the kubbs waiting for a lane, one a kubb, in the order they land.
export const waitingFrom = (lane: Record<string, any>) =>
  (lane?.waiting ?? []).flatMap((w: { at: number; from: string; n: number }) =>
    Array.from({ length: w.n }, () => w.from),
  );

// The kubbs sent to a lane at `t` (ms since GO): { due, air }. Those due land after its next
// baton, and a hit of its own blocks them; those still in the air it can do nothing about.
export function sentTo(lane: Record<string, any>, t = Infinity) {
  let due = 0;
  let air = 0;
  if (isIn(lane))
    for (const w of lane.waiting ?? [])
      if (w.at > t) air += w.n;
      else due += w.n;
  return { due, air };
}

// Whether the kubbs sent land by themselves, each when it is due (engine 4.2), not with
// their lane's next baton (4.1).
export const landsAlone = (view: Record<string, any>) =>
  view?.many?.landGap != null;

// What a lane's next baton brings if it blocks none of them: { lands, crack, wait, air }.
// `lands` stand in the field, `crack`: one more than it holds, `wait` are due and land with a
// later baton. (Nobody is cracked before the grace is over: a full field takes no more.)
// Where kubbs land by themselves: those that will stand before one cracks the field, and
// whether the very next does.
export function nextBaton(
  view: Record<string, any>,
  lane: Record<string, any>,
  t = Infinity,
) {
  const { due, air } = sentTo(lane, t);
  if (landsAlone(view)) {
    const next: Record<string, any>[] = isIn(lane) ? (lane.next ?? []) : [];
    const over = next.findIndex((k) => k.cracks);
    const f = fieldOf(view, lane);
    return {
      lands: Math.min(over < 0 ? next.length : over, Math.max(0, f.max - f.n)),
      crack: over === 0,
      wait: 0,
      air,
    };
  }
  const n = Math.min(due, view.many?.landMax ?? 2);
  const f = fieldOf(view, lane);
  const room = Math.max(0, f.max - f.n);
  const crack = n > room && t >= (view.many?.graceUntil ?? 0);
  return { lands: crack ? n : Math.min(n, room), crack, wait: due - n, air };
}

// Whether what lands with a lane's next baton is more than its field has room for.
export const crackComing = (
  view: Record<string, any>,
  lane: Record<string, any>,
  t = Infinity,
) => nextBaton(view, lane, t).crack;

// Your next baton in words, beside your field: the line, and a small one for the rest of
// what was sent. "" for the line: nothing is on its way.
export function comingWords(
  view: Record<string, any>,
  lane: Record<string, any>,
  t = Infinity,
) {
  if (landsAlone(view)) {
    const [k] = isIn(lane) ? (lane.next ?? []) : [];
    if (!k) return { line: "", more: "" };
    const s = Math.max(0, Math.ceil((k.at - t) / 1000));
    const rest = (lane.incoming ?? 1) - 1;
    return {
      line: k.cracks ? sentence`Crack in ${s}` : sentence`Kubb in ${s}`,
      more: rest > 0 ? sentence`${rest} more` : "",
    };
  }
  const { lands, crack, wait, air } = nextBaton(view, lane, t);
  const more = [
    ...(wait ? [sentence`${wait} wait`] : []),
    ...(air ? [sentence`${air} in air`] : []),
  ].join(", ");
  if (crack) return { line: phrase("Next throw: crack"), more };
  if (lands)
    return {
      line: sentence`Next throw: ${lands} land${lands > 1 ? "" : "s"}`,
      more,
    };
  return { line: air ? sentence`${air} in the air` : "", more: "" };
}

// What became of the kubbs sent to lane `me` with the baton it threw between two views, or
// null: `blocked` by what it knocked down, then in the order they came down `stood` (the
// lanes that sent those that stood before a crack), `cracked` (how many cracks) and `by` (who
// sent the kubb that did it). `kept`: the field's kubbs the baton left standing. Read from
// the two views, since the engine's events are the last action's alone.
export function landing(
  was: Record<string, any>,
  view: Record<string, any>,
  me: any = view?.lane ?? "A",
) {
  const a = was?.lanes?.[me];
  const b = view?.lanes?.[me];
  if (!was?.many || !view?.many || !a || !b) return null;
  if (b.batons !== a.batons + 1 || b.out === "early") return null;
  // (nothing lands with a baton where kubbs land by themselves: it only blocks)
  if (landsAlone(view))
    return {
      blocked: b.last?.blocked ?? 0,
      landed: 0,
      cracked: 0,
      kept: [],
      stood: [],
      by: null,
    };
  const { max } = fieldOf(view, b);
  const cleared = (b.clears ?? 0) > (a.clears ?? 0);
  const hit = new Set(b.last?.field ?? []);
  const kept = cleared
    ? []
    : (a.field ?? []).filter((k: Record<string, any>) => !hit.has(k.id));
  const from = Math.max(0, (a.cracks ?? 0) - (cleared ? 1 : 0));
  const cracked = Math.max(0, (b.cracks ?? 0) - from);
  const now = b.field?.length ?? 0;
  // (the last crack of all sweeps nothing: the field stands as it was)
  const swept = b.out ? cracked - 1 : cracked;
  const landed = swept * max + cracked + now - kept.length;
  // everything sent to it, in the order it comes: what was taken before, and now
  const list = (view.many.attacks ?? [])
    .filter(
      (x: { at: number; from: string; n: number; to: string }) => x.to === me,
    )
    .flatMap((x: { at: number; from: string; n: number; to: string }) =>
      Array.from({ length: x.n }, () => x.from),
    );
  const before = (was.many.attacks ?? [])
    .filter(
      (x: { at: number; from: string; n: number; to: string }) => x.to === me,
    )
    .reduce(
      (n: number, x: { at: number; from: string; n: number; to: string }) =>
        n + x.n,
      0,
    );
  const first = before - (a.incoming ?? 0);
  const took: any = b.out ? null : list.length - (b.incoming ?? 0) - first;
  const downed = cleared || (b.last?.took ?? 0) > 0;
  // (before the grace is over, one that finds the field full is gone: no crack, no block. So
  // there it is counted from what the baton knocked down)
  const lost =
    !cleared && now >= max && (b.last?.t ?? 0) < (view.many.graceUntil ?? 0);
  const blocks = lost
    ? Math.min(took, (b.last?.took ?? 0) * (view.many.pressure ?? 1))
    : took - landed;
  const blocked = took != null && downed ? Math.max(0, blocks) : 0;
  const own = list.slice(first + blocked);
  const room = max - kept.length;
  return {
    blocked,
    landed,
    cracked,
    kept,
    stood: own.slice(0, cracked ? room : landed),
    by: cracked ? (b.by ?? own[room] ?? null) : null,
  };
}

// A lane's place now, 1 the best; lanes level share it (the engine's, in or out).
export const placeNow = (view: Record<string, any>, L: any = view?.lane) =>
  view?.lanes?.[L]?.place ?? null;

// The place of a lane that is out: the engine's (4.0.8 `place`), else after every lane
// still in.
export const placeOut = (view: Record<string, any>, L: any = view?.lane) =>
  view?.lanes?.[L]?.place ?? stillIn(view) + 1;

// The rivals, the one in most trouble first: cracks, then how full it is with what is on its
// way; those out last, the latest first.
export function byTrouble(
  view: Record<string, any>,
  me: any = view?.lane ?? "A",
) {
  const of = (L: string) => view.lanes[L];
  const load = (L: string) => fieldOf(view, of(L)).n + (of(L).incoming ?? 0);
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
export function danger(
  view: Record<string, any>,
  L: any = view?.lane,
  t = Infinity,
) {
  const lane = view?.lanes?.[L];
  if (!isIn(lane)) return 0;
  if ((view.many?.cracksOut ?? 3) - (lane.cracks ?? 0) > 1) return 0;
  return crackComing(view, lane, t) ? 2 : 1;
}

// The two rivals on the pitches beside yours, [left, right]: the nearest lanes still in,
// counting round. `was` is the pair before: a rival stays where it is while it is in.
export function besides(
  view: Record<string, any>,
  me: any = view?.lane ?? "A",
  was: any[] = [],
) {
  const all = lanesIn(view);
  const at = all.indexOf(me);
  const n = all.length;
  const round = (step: number) =>
    Array.from(
      { length: n - 1 },
      (_, i) => all[(((at + step * (i + 1)) % n) + n) % n],
    );
  const live = (L: string) => isIn(view.lanes[L]);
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

// The last lane your kubbs went to, or null.
export function lastHit(view: Record<string, any>, L: string) {
  const list = (view?.many?.attacks ?? []).filter(
    (a: { at: number; from: string; n: number; to: string }) => a.from === L,
  );
  return list.at(-1) ?? null;
}

// Who sent the last kubb lane L took in (the order they reach it: by time, then by lane),
// which is the one that cracked it when it has just cracked. Or null.
export function lastFrom(view: Record<string, any>, L: string) {
  if (view?.lanes?.[L]?.by) return view.lanes[L].by;
  if (view?.lanes?.[L]?.landing?.from) return view.lanes[L].landing.from;
  const said = (view?.events ?? []).findLast(
    (e: Record<string, any>) => e.kind === "crack" && e.lane === L,
  );
  if (said?.by) return said.by;
  const list = (view?.many?.attacks ?? [])
    .filter((a: Record<string, any>) => a.to === L)
    .sort(
      (a: Record<string, any>, b: Record<string, any>) =>
        a.at - b.at || (a.from < b.from ? -1 : 1),
    )
    .flatMap((a: Record<string, any>) =>
      Array.from({ length: a.n }, () => a.from),
    );
  const taken = list.length - (view?.lanes?.[L]?.incoming ?? 0);
  return list[taken - 1] ?? null;
}

// Two kubbs and more with one baton.
export const multiWord = (n: number) =>
  n === 2
    ? phrase("Double!")
    : n === 3
      ? phrase("Triple!")
      : sentence`${n} with one baton!`;

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const FIELD_FIRST = "Field kubbs first";

// What happened between two views, as short callouts: [{ text, kind, rank }], what matters
// most first. rank 3 and up: yours to know at once; 2: worth a line; 1: only when nothing else is.
export function callouts(
  was: Record<string, any> | null,
  view: Record<string, any>,
  me: any = view?.lane ?? "A",
) {
  if (!was?.many || !view?.many) return [];
  // BACK in a replay: nothing new happened
  if (view.lanes[me]?.batons < was.lanes?.[me]?.batons) return [];
  const out: any[] = [];
  const add = (rank: number, kind: string, text: string) =>
    out.push({ rank, kind, text });
  const who = (L: string | undefined) => shortName(view.lanes[L!], L);
  const of = view.many.cracksOut ?? 3;
  const land = landing(was, view, me);
  const last = view.lanes[me]?.last;
  const took = last?.took ?? 0;
  const multi = took >= 2 && last.t !== was.lanes?.[me]?.last?.t;
  for (const L of lanesIn(view)) {
    const a = was.lanes?.[L] ?? {};
    const b = view.lanes[L];
    const cracked = (b.cracks ?? 0) > (a.cracks ?? 0);
    const by = cracked || (b.out && !a.out) ? lastFrom(view, L) : null;
    if (L === me) {
      if (b.out && !a.out) continue; // (the end says it)
      // one line for all your baton did, in the order it happened: a clear, or how many it
      // took; what that blocked; then a crack, and why
      const clear = (b.clears ?? 0) > (a.clears ?? 0);
      const did = [
        ...(clear ? [phrase("Cleared")] : []),
        ...(clear && a.cracks > b.cracks ? [phrase("crack healed")] : []),
        ...(multi && !clear && !cracked ? [multiWord(took)] : []),
        ...(land?.blocked ? [sentence`blocked ${land.blocked}`] : []),
      ];
      if (cracked || land?.cracked)
        out.push({
          rank: 4,
          kind: "bad",
          text: sentence`${did.length ? sentence`${upper(did.join(", "))}, then cracked` : phrase("Field full: cracked")} · ${of - b.cracks} left`,
          // (told as the field is seen to crack: race.ts CRACK_SHOW)
          crack: true,
        });
      else if (land?.blocked)
        add(
          3.5,
          clear ? "clear" : "block",
          multi && !clear
            ? sentence`${did[0]} Blocked ${land.blocked}`
            : sentence`${upper(did.join(", "))}!`,
        );
      else if (clear) add(3, "clear", upper(did.join(", ")));
      // a base kubb struck with the field still up was stood up again: say why
      if (b.last?.early?.length && b.last.t !== a.last?.t)
        add(2, "bad", phrase(FIELD_FIRST));
    } else if (b.out && !a.out) {
      const mine = b.out === "cracked" && !!me && by === me;
      add(
        mine ? 3 : 2,
        mine ? "good" : "out",
        mine ? sentence`You put ${who(L)} out` : sentence`${who(L)} is out`,
      );
    } else if (cracked && me && by === me)
      add(2, "good", sentence`You cracked ${who(L)}`);
    else if (cracked && by && !isIn(view.lanes[me]))
      // (for somebody watching: a player hears of their own alone)
      add(2, "out", sentence`${who(by)} cracked ${who(L)}`);
  }
  // one baton that took two or more of yours, unless what it did to a rival or your pitch is
  // the news (one line a baton, the weightier)
  if (land?.blocked) {
    const i = out.findIndex((c) => c.text === phrase(FIELD_FIRST));
    if (i >= 0) out.splice(i, 1);
  } else if (multi && !out.some((c) => c.rank >= 3 || c.kind === "good")) {
    const i = out.findIndex((c) => c.text === phrase(FIELD_FIRST));
    if (i >= 0) out.splice(i, 1);
    add(2.5, "multi", multiWord(took));
  }
  const had = was.many.attacks?.length ?? 0;
  if ((view.many.attacks?.length ?? 0) > had) {
    // (the list is in the order they land: what is new is what the old one has not)
    const key = (a: { at: number; from: string; n: number; to: string }) =>
      `${a.from}>${a.to}@${a.at}`;
    const seen = new Set((was.many.attacks ?? []).map(key));
    for (const a of view.many.attacks) {
      if (seen.has(key(a))) continue;
      if (a.from === me && !multi)
        add(1, "good", sentence`Sent ${a.n} to ${who(a.to)}`);
      else if (a.to === me && isIn(view.lanes[me]))
        add(2, "bad", sentence`${who(a.from)} sent you ${a.n}`);
    }
  }
  if (stillIn(view) === 2 && stillIn(was) > 2 && isIn(view.lanes[me])) {
    const last = lanesIn(view).find((L) => L !== me && isIn(view.lanes[L]));
    add(3, "clear", sentence`Only ${who(last)} left`);
  }
  return out.sort((a, b) => b.rank - a.rank);
}

// The callouts one at a time: each stays `hold` ms at least, the next by rank; one of yours to
// know at once (rank 3) waits only `cut` for a lesser one. What is not worth the wait is
// dropped: a line about two throws ago says nothing. `after`: ms until it may show.
export class Callouts {
  declare queue: any;
  declare now: any;
  declare most: any;
  declare staleMine: any;
  declare stale: any;
  declare cut: any;
  declare hold: any;
  declare stay: any;

  constructor(opts: any = {}) {
    Object.assign(
      this,
      {
        hold: 1300,
        stay: 2600,
        cut: 400,
        stale: 2500,
        staleMine: 4000,
        most: 3,
      },
      opts,
    );
    this.queue = [];
    this.now = null;
  }

  push(list: Record<string, any>[], t: number) {
    for (const c of list) this.queue.push({ ...c, t: t + (c.after ?? 0) });
    this.queue.sort(
      (a: { rank: number; t: number; text: string }, b: Record<string, any>) =>
        b.rank - a.rank || a.t - b.t,
    );
    this.queue.length = Math.min(this.queue.length, this.most);
  }

  // The callout to show at `t` (ms), or null.
  at(t: number) {
    const cur = this.now;
    const age = cur ? t - cur.shown : Infinity;
    this.queue = this.queue.filter(
      (c: Record<string, any>) =>
        t - c.t <= (c.rank >= 3 ? this.staleMine : this.stale),
    );
    const i = this.queue.findIndex((c: Record<string, any>) => c.t <= t);
    const next = this.queue[i];
    const wait =
      next?.rank >= 3 && next.rank > (cur?.rank ?? 0) ? this.cut : this.hold;
    if (next && age >= wait) {
      this.queue.splice(i, 1);
      this.now = { ...next, shown: t };
    } else if (age >= this.stay) this.now = null;
    return this.now;
  }
}

// The pressure in words: "x2", and in its last seconds when it next rises ("x3 in 9 s"),
// else "": a count that runs all the time is only one more number.
const PRESS_SOON = 10000;
export function pressureWords(many: Record<string, any> | null, now: number) {
  if (!many) return { now: "", next: "" };
  const p = many.pressure ?? 1;
  const next =
    many.pressureNext != null &&
    many.pressureNext > now &&
    many.pressureNext - now <= PRESS_SOON
      ? sentence`x${p + 1} in ${Math.ceil((many.pressureNext - now) / 1000)} s`
      : "";
  // ("x": the display face has no multiplication sign)
  return { now: `x${p}`, next };
}

// Some languages use a cardinal here (German, after Platz), and an ordinal on the live board.
export const finishPlace = (n: number) =>
  (table as Record<string, any>)[language.code].barePlace
    ? String(n)
    : ordinal(n);

export const ordinal = (n: number) =>
  placeNumber(
    n,
    n +
      (n % 10 === 1 && n % 100 !== 11
        ? "st"
        : n % 10 === 2 && n % 100 !== 12
          ? "nd"
          : n % 10 === 3 && n % 100 !== 13
            ? "rd"
            : "th"),
  );

// A lane in words for a screen reader.
export function manyLaneWords(
  label: string,
  lane: Record<string, any>,
  cracksOut = 3,
) {
  if (lane?.out) return sentence`${label}: out`;
  const inc = lane?.incoming ?? 0;
  const field = lane?.field?.length ?? 0;
  return [
    sentence`${label}: ${downNow(lane)} of 5 kubbs down`,
    ...(field ? [sentence`${field} in the field`] : []),
    sentence`${lane?.cracks ?? 0} of ${cracksOut} cracks`,
    ...(inc ? [sentence`${inc} coming`] : []),
  ].join(", ");
}
