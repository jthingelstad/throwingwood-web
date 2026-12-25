// Who sends what in a running match (PROTOCOL.md section 5 "Who sent it"). The seats are
// the match header's as START wrote them, kept with the match: what the lobby document
// says afterwards moves nobody. Pure: no state of its own.
//
// The pitch does not know the game, so it settles here only what an action says of itself:
// whose resignation it is, and whose lane a race's action is in. The rest (whose throw it
// was) takes the engine: each action is kept with `by`, who sent it, and the check of the
// finished match applies the engine's own rule with it (backend/reels/senders.ts).

import type { Act, Doc, Fields, GameAction, Member, Seats } from "./types.ts";

const SEAT = /^[A-Z]$/;
const isObject = (x: unknown): x is Fields =>
  x !== null && typeof x === "object" && !Array.isArray(x);

// `by`, a sum of these: the sender sits on side A, on side B, has been the match's host,
// and side A's, side B's people were away when it was made. Never an id.
export const BY = Object.freeze({ A: 1, B: 2, HOST: 4, AWAY_A: 8, AWAY_B: 16 });

// The slack on "away", ms: a stand-in's action already on its way as the player came back,
// and the ones a page that lost its own connection sends as it comes back.
export const AWAY_SLACK_MS = 10_000;
const RESEND_MS = 30_000;

// The seats of a match header: { A: [member id, or null for a computer's], B: [...] }, a
// race's other lanes too. Null when it names no players that way.
export function seatsOf(players: unknown, isMember: (id: unknown) => boolean) {
  if (!isObject(players)) return null;
  const seats: Record<string, any> = {};
  for (const [side, list] of Object.entries(players))
    if (SEAT.test(side) && Array.isArray(list))
      seats[side] = list.map((p) =>
        p?.cpu !== true && isMember(p?.id) ? p.id : null,
      );
  return Object.keys(seats).length ? seats : null;
}

const sameList = (a: (string | null)[] = [], b: (string | null)[] = []) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

// Whether a lobby document keeps the running match's players: its header is gone (back to
// the lobby), or names the seats START did.
export function keepsSeats(
  seats: Seats | null,
  doc: Doc,
  isMember: (id: unknown) => boolean,
) {
  const match = doc?.match;
  if (!seats || match === null || match === undefined) return true;
  const now = seatsOf(match.players, isMember);
  if (!now) return false;
  return [...new Set([...Object.keys(seats), ...Object.keys(now)])].every(
    (side) => sameList(seats[side], now[side]),
  );
}

const isClose = (a: GameAction) => a.type === "variant" && a.act === "close";

// The lane a race's action is for, as the engine reads it; undefined for the close, which
// is the whole race's.
export const laneIn = (a: GameAction) =>
  isClose(a) ? undefined : a.type === "resign" ? a.side : a.lane;

// Whether `id` may send `a` by what it says of itself. A resignation is a person's of that
// side alone, never a stand-in's; one that names no side is the side throwing's, as the
// engine takes it. In a race (`race`) a person's lane is that person's alone.
export function maySend({
  seats,
  id,
  hosts,
  a,
  snap,
  race = false,
}: {
  seats: Seats | null;
  id: string;
  hosts: string[];
  a: GameAction;
  snap: string | null;
  race?: boolean;
}) {
  if (!seats) return true;
  if (a.type === "resign") {
    const side = a.side ?? (race ? null : throwing(snap));
    return Boolean(seats[side]?.includes(id));
  }
  if (!race) return true;
  if (isClose(a)) return hosts.includes(id);
  const owners = seats[a.lane];
  if (!owners) return true; // no lane of this race: the engine refuses it
  const people = owners.filter(Boolean);
  return people.length ? people.includes(id) : hosts.includes(id);
}

// The side throwing in a snapshot, or null.
function throwing(snap: string | null) {
  try {
    const side = JSON.parse(snap!)?.save?.game?.attacker;
    return side === "A" || side === "B" ? side : null;
  } catch {
    return null;
  }
}

// `by` for an action `id` sends now, or undefined when the match names no seats.
// `members`: the pitch's (`conn`, `since`: when it last came or went). `acts`: the log
// before it; `at`: when the match started.
export function byOf({
  seats,
  id,
  hosts,
  members,
  acts,
  at,
  now,
}: {
  seats: Seats | null;
  id: string;
  hosts: string[];
  members: Map<string, Pick<Member, "conn" | "since">>;
  acts: Act[];
  at: number;
  now: number;
}) {
  if (!seats) return undefined;
  // when the sender knew of the position this action goes on from
  const back = members.get(id)?.since ?? 0;
  const resent = now - back <= RESEND_MS;
  const last = resent ? acts.findLast((r) => r.ts <= back) : acts.at(-1);
  const known = Math.max(at, (last?.ts ?? at) - AWAY_SLACK_MS);
  const away = (side: string) => {
    const on = (seats[side] ?? [])
      .map((x) => (x ? members.get(x) : null))
      .filter((m) => m?.conn);
    // nobody of it is here, or was when the position came
    return !on.length || Math.min(...on.map((m) => m!.since)) > known;
  };
  return (
    (seats.A?.includes(id) ? BY.A : 0) +
    (seats.B?.includes(id) ? BY.B : 0) +
    (hosts.includes(id) ? BY.HOST : 0) +
    (away("A") ? BY.AWAY_A : 0) +
    (away("B") ? BY.AWAY_B : 0)
  );
}
