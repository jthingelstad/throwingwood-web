// The game modes' matches (API.md "Modes"): what the push function writes on each
// player's account for one, kept apart from everything Kubb's calls, badges, chips and
// cards read. Nothing here knows which mode it is, or a mode's rules: the winner is the
// match's own (`save.game.winner` in its last snapshot).
//
//   acct#<id>  mode-game#<variant>#<started>#<code>#<made>#<n>
//                 one match the account has a seat in, from its start; `over` once it is
//                 whole. By the time it started, so a page is the newest first.
//   acct#<id>  mode-game#<variant>#<started>#home#<key>
//                 a match against the computer from one device (`home`: its key), written
//                 whole once it is over; `record` its recording in the games bucket
//   acct#<id>  mode-played#<code>   { at }   a pitch it has played on, for
//                 `account/pitches?variant=<id>`
//
// Every write is whole on its key, so a push sent again changes nothing. Once the match has
// been played again on its engine (core.ts verify), the row takes each seat's `facts`, as
// the mode's rules give them, with the `rev` and `engine` that did, and what it `paid`
// (mode-chips.ts); `asked` and `asks` say when its check was last asked for
// (mode-checks.ts); `checked` is false for one that did not play again the same. Then the
// account's mode badges are counted again (mode-badges.ts) and the row takes the ones this
// match brought, `badges`.
import { isObject } from "./checks.ts";
import { errorLine } from "../log.ts";
import { sidesIn, snapFacts } from "../pitch-server/variants.ts";
import { ACCT, LEVEL_IDS, pad, seatsByLane, seatsOfMatch } from "./game-log.ts";
import { playerRemoved } from "./push.ts";
import { createModeBadges, gameOfRow } from "./mode-badges.ts";
import { createModeChips, modePayment } from "./mode-chips.ts";
import { closed, countGame, openGate, receipt } from "./social-writes.ts";
import { isQuick, isRecord, listedMode, syncIndex } from "./social.ts";
import { playerTarget } from "./tags.ts";
import type {
  AccountsStore,
  Fields,
  HomeStart,
  KeptMatch,
  ModeGameRow,
  ModeMeta,
  ModePlayed,
  ModeSetup,
  Row,
  SeatResult,
  Sides,
} from "./types.ts";

// The `how` of a pitch's race that its check found too close to call (API.md "Modes")
const TOO_CLOSE = "too-close";
export const modeGamesOf = (variant: string) => `mode-game#${variant}#`;
const rowKey = ({
  variant,
  started,
  pitch,
  made,
  n,
}: {
  variant: string;
  started: number;
  pitch: string;
  made: number;
  n: number;
}) =>
  `${modeGamesOf(variant)}${pad(started, 13)}#${pitch}#${pad(made, 13)}#${pad(n, 4)}`;

// a mode of several games names one in its match's options
const GAME_ID = /^[a-z0-9-]{1,24}$/;
const gameOf = (meta: { setup?: ModeSetup }) =>
  GAME_ID.test(meta?.setup?.game ?? "") ? meta.setup!.game! : null;

// What was picked of the mode's options (Baseball Kubb's innings), from the match's own:
// plain values alone, never a list of players. The list shows only what its page's engine
// offers. { options } for a row, or nothing.
const OPTION_ID = /^[a-z][A-Za-z0-9]{0,23}$/;
const plain = (v: any) =>
  Number.isSafeInteger(v) ||
  typeof v === "boolean" ||
  (typeof v === "string" && GAME_ID.test(v));
const pickedOf = (meta: { setup?: ModeSetup }) => {
  const vo = meta?.setup?.variantOptions;
  const own = Object.entries((isObject(vo) ? vo : {}) as Fields)
    .filter(([k, v]) => k !== "game" && OPTION_ID.test(k) && plain(v))
    .slice(0, 8);
  return own.length ? { options: Object.fromEntries(own) } : {};
};

const SIDES = ["A", "B"];
const otherOf = (side: string | null) => (side === "A" ? "B" : "A");

// The sides the computer plays whole, by a match's own options.
const computerSides = (opts: ModeSetup) => {
  const cpu = [opts?.cpu ?? []].flat();
  return SIDES.filter((side) => {
    const players = opts?.teams?.[side]?.players;
    return (
      cpu.includes(side) ||
      (Array.isArray(players) &&
        players.length > 0 &&
        players.every((p) => p?.cpu === true))
    );
  });
};

// Check who may resign: whether a kept pitch match ended because a side with nobody on it
// resigned. It was played, and nobody won it (API.md "Chips").
export function nobodyWon(data: string) {
  try {
    const r = typeof data === "string" ? JSON.parse(data) : data;
    const { winner, how } = snapFacts(r.snap);
    return (
      how === "resigned" &&
      computerSides(r.setup ?? JSON.parse(r.start).opts).includes(
        otherOf(winner),
      )
    );
  } catch {
    return false;
  }
}

// A match with a lane for each player names them in its mode's own options, and with more
// than two of them those are its seats, not the two sides: `{ side, bots }`, the one
// person's lane and the computers' levels by lane. Null for more people than one, or none.
const LANES = "ABCDEFGHIJKLMNOP";
function lanesOf(players: { cpu?: boolean; level?: string; name: string }[]) {
  const people: any[] = [];
  const bots: Record<string, any> = {};
  players.forEach(
    (p: { cpu?: boolean; level?: string; name: string }, i: number) => {
      if (p?.cpu === true)
        bots[LANES[i]] = LEVEL_IDS.includes(p.level) ? p.level : "club";
      else people.push(LANES[i]);
    },
  );
  return people.length === 1 ? { side: people[0], bots } : null;
}

// What the row of a match from Home is read from: its start's own options. The mode, the
// person's side, the other (`bot`), `bots` when each computer has a lane of its own, and
// when it started by the device's clock (which orders the list and names the row, so a
// match sent twice is one). Null for anything but one side of people against one the
// computer plays, or one person's lane among the computer's.
export function homeStart(start: string) {
  let opts: any = null;
  try {
    opts = JSON.parse(start)?.opts;
  } catch {}
  if (!isObject(opts) || typeof opts.variant !== "string") return null;
  const players = opts.variantOptions?.players;
  let seated: any;
  if (Array.isArray(players) && players.length > 2) {
    seated = players.length <= LANES.length ? lanesOf(players) : null;
    if (!seated) return null;
    seated.bot = otherOf(seated.side);
  } else {
    const sides = computerSides(opts);
    if (sides.length !== 1) return null;
    seated = { bot: sides[0], side: otherOf(sides[0]) };
  }
  const s = isObject(opts.start) ? opts.start : {};
  const at =
    Date.UTC(s.year, (s.month ?? 1) - 1, s.day ?? 1, s.hour ?? 0, s.min ?? 0) -
    (Number.isFinite(s.utcOffset) ? s.utcOffset : 0) * 60_000;
  return {
    variant: opts.variant,
    opts,
    ...seated,
    started: Number.isSafeInteger(at) && at > 0 ? at : 0,
  };
}

// Whether the match that was played had those same seats: the person against the computer,
// by the check's facts. Of two, only the person's has met the computer (`vsBot`). Of more,
// the computers have met each other, and the engine says which lanes it played (`cpu`). A
// mode may seat its players from other options than those `homeStart` reads.
export function homeSeats(
  {
    side,
    bot,
    bots,
  }: {
    side: string;
    bot: string;
    bots?: {
      A?: string;
      B: string;
      C?: string;
      D: string;
      E: string;
      F: string;
      G: string;
      H: string;
    };
  },
  seats: { [side: string]: SeatResult },
) {
  if (!isObject(seats)) return false;
  const met = (x: string) => typeof seats[x]?.vsBot === "string";
  const others = bots ? Object.keys(bots) : [bot];
  return (
    Object.keys(seats).length === others.length + 1 &&
    met(side) &&
    (bots
      ? seats[side].cpu !== true && others.every((x) => seats[x]?.cpu === true)
      : !met(bot))
  );
}

// In place of a match's facts: its mode's rules have changed since it was played, so it can
// never be played again to be checked. Its row is settled: it keeps the result its
// players' devices gave, pays nothing, and is asked about no more.
export const OLD_RULES = Object.freeze({ old: true });
const settledOld = [
  { set: { checked: false, old: true, paid: 0 } },
  { equals: { over: true }, missing: ["checked"] },
];

// A race's facts with how many kubbs the nearest rival still in it had down (`rivalDown`),
// on the row of a racer who won by the king: a lane's own facts do not say. A rival who left
// or knocked the king down early was no longer racing.
export function withRival(
  facts: Record<string, any>,
  others: Record<string, any>[],
) {
  if (facts.result !== "won" || facts.finished !== true) return facts;
  const down = others
    .filter(
      (s: Record<string, any>) => s && !s.earlyKing && !s.left && !s.resigned,
    )
    .map(
      (s: {
        batons?: number;
        down?: number;
        finished?: boolean;
        how?: string;
        lanes?: number;
        resigned?: boolean;
        result?: string;
        runs?: number;
      }) => s.down,
    )
    .filter(Number.isFinite);
  return down.length ? { ...facts, rivalDown: Math.max(...down) } : facts;
}

// A game of more than two in which somebody else played too is one against people, whatever
// computers filled the other lanes: the engine names the best of those (`vsBot`).
export function withPeople(facts: Fields, others: any[]) {
  if (others.length < 2 || others.every((s) => s?.cpu === true)) return facts;
  const { vsBot: _bots, ...rest } = facts;
  return rest;
}

// A race of two that the other racer resigned says so on both rows (`rivalResigned`): the facts
// of the one who stayed do not, and a race's `how` is how it was decided. The badges for
// finishing games in different modes read it, and nothing else does.
export const withResigned = (
  facts: Record<string, any>,
  others: Record<string, any>[],
) =>
  facts.lanes === 2 && others.length === 1 && others[0]?.resigned === true
    ? { ...facts, rivalResigned: true }
    : facts;

export function createModeGames({
  store,
  tags,
  now,
  log = () => {},
}: {
  store: AccountsStore;
  tags: {
    assign: (...args: any[]) => any;
    gameTags: (...args: any[]) => any;
    resolve: (...args: any[]) => any;
    retire: (...args: any[]) => any;
    tagFor: (...args: any[]) => any;
  };
  now: () => number;
  log?: (...args: any[]) => any;
}) {
  const chips = createModeChips({ store, now });
  const badges = createModeBadges({ store, now });

  // The badges a match just checked brought, on its row. Doing it again gives the same
  // answer, so a failure is tried again at once. If it still fails nobody's pay waits: the
  // match's end screen says nothing of badges, and the account's own counts come right with
  // the next match or when they are read.
  async function countBadges(id: string, sk: string, tries = 3) {
    try {
      const { brought } = await badges.settle(id, { game: sk });
      await store.edit(
        `acct#${id}`,
        sk,
        { set: { badges: brought } },
        { equals: { checked: true }, missing: ["badges"] },
      );
    } catch (error) {
      if (tries > 1) return countBadges(id, sk, tries - 1);
      log(errorLine("mode badges", error));
    }
  }

  // A row written where there is none, or, for the match's end, over an unfinished one
  // alone: what the check adds is never written over.
  async function writeRow(row: ModeGameRow, guard: Row) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const had = await store.get(row.pk, row.sk);
      if (had && (had.over || !row.over)) return;
      const when = had ? { equals: { over: false } } : { absent: true };
      if (await store.atomic([guard, { put: row, ...when }])) return;
      if (await closed(store, row.pk.slice("acct#".length))) return;
    }
    throw new Error("a mode match's row changed as it was written");
  }

  async function write(
    match: {
      made: number;
      n: number;
      pitch: string;
      started: number;
      variant: string;
    },
    meta: ModeMeta,
    accounts: Sides<any>,
    more: {
      actions?: number;
      at?: number;
      how?: string;
      over: boolean;
      winner?: string | null;
    },
  ) {
    // one of a game in lanes has a seat for each, A to L
    const seats = seatsByLane(meta, accounts) ?? seatsOfMatch(meta, accounts);
    const kept = {} as Sides<any[]>;
    const sideOf = new Map<any, any>();
    for (const side of Object.keys(seats)) {
      kept[side] = [];
      for (const seat of seats[side]) {
        if (!ACCT.test(seat.acct ?? "")) {
          kept[side].push(seat);
          continue;
        }
        const tag = (await tags.tagFor(playerTarget(seat.acct))) ?? null;
        kept[side].push({ acct: seat.acct, tag });
        if (!sideOf.has(seat.acct)) sideOf.set(seat.acct, side);
      }
    }
    const { variant, pitch, made, n, started } = match;
    const game = gameOf(meta);
    for (const [id, side] of sideOf) {
      const guard = openGate(id);
      const pk = `acct#${id}`;
      await writeRow(
        {
          pk,
          sk: rowKey(match),
          variant,
          ...(game ? { game } : {}),
          ...pickedOf(meta),
          pitch,
          made,
          n,
          started,
          side,
          seats: kept,
          ...more,
        },
        guard,
      );
      await store.put(
        { pk, sk: `mode-played#${pitch}`, at: started },
        { ifAbsent: true, guard },
      );
    }
  }

  // A mode's match started (its `start` push). One that comes after the match's end
  // leaves the finished row.
  const started = ({
    meta,
    accounts,
    ...match
  }: {
    meta: { engine: string; setup: ModeSetup };
    accounts: Sides<any>;
    [key: string]: any;
  }) => write(match as any, meta, accounts, { over: false });

  // A mode's match whole: its kept replay and its last snapshot are both in (`item`,
  // dynamo-store.ts getGame). The pitch's own count and time go on (its time is what
  // keeps it from fading), and who played is counted there as after a game of Kubb; a
  // Quick Pitch counts nobody.
  async function finished(pitch: string, item: KeptMatch) {
    let replay: any = null;
    try {
      replay = JSON.parse(item.data!);
    } catch {}
    const { variant, made, n, v: at } = item;
    const { winner, how } = snapFacts(replay?.snap);
    const match = receipt(pitch, made, n, at);
    await countGame(store, match, at, pitch, null, variant!);
    const place = await store.get(`pitch#${pitch}`, "place");
    if (isRecord(place) && !isQuick(place)) {
      const ids = new Set(
        sidesIn(item.accounts)
          .flatMap((side) => item.accounts?.[side] ?? [])
          .filter((id) => typeof id === "string" && ACCT.test(id)),
      );
      for (const id of ids) {
        await countGame(store, match, at, pitch, id, variant!);
        await store.countOnce(
          { pk: `pitch#${pitch}`, sk: `player#${id}`, flag: "counted" },
          { pk: `pitch#${pitch}`, sk: "place", field: "regulars" },
        );
      }
      // its row on the list of pitches, with the game counted
      const kept = await store.get(`pitch#${pitch}`, "place");
      if (listedMode(kept)) await syncIndex(store, pitch, kept, kept!.tag);
    }
    await write(
      { variant: variant!, pitch, made, n, started: item.started ?? at },
      isObject(replay) ? replay : {},
      item.accounts!,
      {
        over: true,
        at,
        winner,
        how,
        actions: Array.isArray(replay?.log) ? replay.log.length : 0,
      },
    );
  }

  // The match played again (backend/reels/verify.ts): `played` its facts, each side's
  // seat, or null when it did not come out the same. An account with seats on two
  // sides played itself, and is paid nothing. OLD_RULES in its place: settled, see below.
  async function checked(
    pitch: string,
    item: KeptMatch,
    played: ModePlayed | null,
  ) {
    const { variant, made, n, v: at } = item;
    const sk = rowKey({
      variant: variant!,
      pitch,
      made,
      n,
      started: item.started ?? at,
    });
    const sides = new Map<any, any>();
    for (const side of Object.keys(item.accounts ?? {}).sort())
      for (const id of item.accounts?.[side] ?? [])
        if (ACCT.test(id ?? ""))
          sides.set(id, [...(sides.get(id) ?? []), side]);
    for (const [id, on] of sides) {
      const row = await store.get(`acct#${id}`, sk);
      if (!row?.over || row.checked !== undefined) continue;
      // played, and nobody won it: no facts for anything to count, and no pay
      if (played && nobodyWon(item.data!)) {
        await store.edit(
          row.pk,
          sk,
          { set: { checked: true, paid: 0, winner: null, how: null } },
          { equals: { over: true }, missing: ["checked"] },
        );
        continue;
      }
      const others = Object.entries(played?.seats ?? {})
        .filter(([side]) => side !== row.side)
        .map(([, seat]) => seat);
      if (played?.old) await store.edit(row.pk, sk, ...settledOld);
      else if (played) {
        const facts = played.seats![row.side] ?? {};
        await chips.pay(id, row, {
          facts: withPeople(
            withResigned(withRival(facts, others), others),
            others,
          ),
          // the check says nobody won it, whatever its last snapshot had
          ...(facts.how === TOO_CLOSE
            ? { more: { winner: null, how: TOO_CLOSE } }
            : {}),
          left: others.length > 0 && others.every((s) => s?.resigned === true),
          rev: played.rev!,
          engine: played.engine,
          pays: new Set(on).size === 1,
        });
        await countBadges(id, sk);
      } else
        await store.edit(
          row.pk,
          sk,
          {
            set: {
              checked: false,
              paid: 0,
              // a player was taken off during it: nobody won it, whatever its end says
              ...(playerRemoved(item.data!) ? { winner: null, how: null } : {}),
            },
          },
          { equals: { over: true }, missing: ["checked"] },
        );
    }
  }

  // ---------- a match from Home (API.md "Modes", "Games from Home") ----------

  const homeKey = (
    acct: string,
    { variant, started }: { variant: string; started: number },
    key: string,
  ) => ({
    pk: `acct#${acct}`,
    sk: `${modeGamesOf(variant)}${pad(started, 13)}#home#${key}`,
  });

  // The account's row for it, or null.
  const home = (acct: string, from: HomeStart, key: string) => {
    const { pk, sk } = homeKey(acct, from, key);
    return store.get(pk, sk);
  };

  // The one of its ids (game-id.ts) the account's row for it has, and that row; the first,
  // and null, when it has none.
  async function homeOf(acct: string, from: HomeStart, ids: string[]) {
    for (const id of ids) {
      const row = await home(acct, from, id);
      if (row) return { id, row };
    }
    return { id: ids[0], row: null };
  }

  // Written once, unchecked: a match sent again finds its row. `final` is the device's
  // own last snapshot, whose winner the row shows until the check says.
  async function homeKept(
    acct: string,
    from: HomeStart,
    key: string,
    {
      at,
      record,
      final,
      actions,
    }: { at: number; record: string; final?: string; actions: number },
  ) {
    const { winner, how } = snapFacts(final);
    const seats = seatsOfMatch({ setup: from.opts!, cpu: from.bot }, {
      [from.side!]: [acct],
    } as any);
    const tag = (await tags.tagFor(playerTarget(acct))) ?? null;
    const game = gameOf({ setup: from.opts });
    await store.put(
      {
        ...homeKey(acct, from, key),
        variant: from.variant,
        ...(game ? { game } : {}),
        ...pickedOf({ setup: from.opts }),
        home: key,
        record,
        pitch: null,
        n: null,
        started: from.started,
        side: from.side,
        seats: {
          [from.side!]: [{ acct, tag }],
          // (every computer's lane is the other side of the list's line)
          [from.bot!]: from.bots
            ? Object.values(from.bots).map((level) => ({ bot: level }))
            : seats[from.bot!],
        },
        over: true,
        at,
        winner,
        how,
        actions,
      },
      { ifAbsent: true, guard: openGate(acct) },
    );
  }

  // The match played again: `played` its facts, or null when it did not. Whether this
  // call gave the verdict (false: it had one, or there is no such row).
  async function homeChecked(
    acct: string,
    from: HomeStart,
    ids: string[],
    played: ModePlayed | null,
  ) {
    const { row } = await homeOf(acct, from, ids);
    if (!row || row.checked !== undefined) return false;
    if (played?.old) return store.edit(row.pk, row.sk, ...settledOld);
    if (!played)
      return store.edit(
        row.pk,
        row.sk,
        { set: { checked: false, paid: 0, winner: null, how: null } },
        { equals: { over: true }, missing: ["checked"] },
      );
    const facts = played.seats![row.side] ?? {};
    const winner =
      facts.result === "won"
        ? row.side
        : facts.result === "lost"
          ? otherOf(row.side)
          : null;
    const gave = await chips.pay(acct, row, {
      facts,
      rev: played.rev!,
      engine: played.engine,
      more: { winner, how: facts.how ?? null },
      once: ids,
    });
    if (gave) await countBadges(acct, row.sk);
    return gave;
  }

  return { started, finished, checked, home, homeOf, homeKept, homeChecked };
}

// What an account's matches in these modes paid, the newest `limit` of each, newest first.
export async function modePayments(
  store: AccountsStore,
  id: string,
  variants: string[],
  limit: number,
) {
  const pages = await Promise.all(
    variants.map((v: string) =>
      store.page(`acct#${id}`, modeGamesOf(v), { limit }),
    ),
  );
  return pages
    .flat()
    .filter((row) => row.paid > 0)
    .map(modePayment)
    .sort((a, b) => b.at! - a.at!);
}

// One account's match as its Games screen lists it, or null for one that ended with no
// result: the pitch went on to another match, or nobody has thrown for `waitMs`.
// `state` is the pitch's latest match (getState), read only for one not over.
export function modeGameLine(
  row: ModeGameRow,
  state: Record<string, any> | null,
  now: number,
  waitMs: number,
) {
  let { over, at, winner = null, how = null, actions = 0 } = row;
  let turn: any = null;
  if (!over) {
    if (!state || state.made !== row.made || state.n !== row.n) return null;
    over = state.over === true;
    at = state.at ?? row.started;
    actions = state.seq;
    if (!over && now - at! > waitMs) return null;
    const facts = snapFacts(state.snap);
    if (over) ({ winner, how } = facts);
    else turn = facts.turn;
  }
  return {
    variant: row.variant,
    game: row.game ?? null,
    ...(row.options ? { options: row.options } : {}),
    n: row.n,
    started: row.started,
    at,
    over,
    side: row.side,
    turn,
    won: over && winner ? winner === row.side : null,
    how,
    actions,
    // a race's: this racer's own finish, ms, as the check played it
    ...(Number.isFinite(row.facts?.time) ? { time: row.facts.time } : {}),
    // what it paid this account, null until it has been checked
    chips: row.paid ?? null,
    // the badge levels it brought, null until they have been counted
    badges:
      row.badges ?? (row.checked !== undefined && !gameOfRow(row) ? [] : null),
    // (no verdict on one whose rules have changed since: it says `old`)
    checked: row.old ? null : (row.checked ?? null),
    ...(row.old ? { old: true } : {}),
    // a match from Home: the id its `game` answer gave
    id: row.home ?? null,
  };
}
