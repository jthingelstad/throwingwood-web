// The game modes' badges (API.md "Mode badges"): a list of their own beside Kubb's
// (badges.ts), told only to an account that has a mode. Nothing here is on a card, in
// /badges.json, or counted for the king's band, chips, ranks, streaks or seasons.
//
// The badges are src/badges/mode-badges.json's, its counts too: a rule is what to look for
// in a game's kept facts, so nothing here knows a mode's rules. A fact the engine does not
// give yet counts nothing.
//
//   acct#<id>  mode-badge#<badge>   { id, count, level?, earned, changed, rev }
//
// A count is always worked out from the account's checked games as they are kept, never
// added to, so counting twice changes nothing and a game counts once however often it was
// sent. A level is never taken away.
import RULES from "../../src/badges/mode-badges.json" with { type: "json" };
import { MODES } from "../pitch-server/variants.ts";
import { checkedOnly } from "./badges.ts";
import { DEFAULT_ZONE, zoneOf } from "./chips.ts";
import { closed, openGate } from "./social-writes.ts";
import type {
  AccountsStore,
  BadgeRule,
  CountedGame,
  Fields,
  Levels,
  LoggedSeat,
  ModeBadge,
  ModeBadgeGroup,
  ModeGameRow,
  Row,
} from "./types.ts";

export const MODE_BADGES = RULES;
// The badges players have. The rest wait in the list: never counted for an account and
// never told, until they are marked `live` there.
export const liveBadges = (rules: {
  about: string;
  badges: ModeBadge[];
  groups: ModeBadgeGroup[];
  pays: boolean;
}) => {
  const badges = rules.badges.filter((b: ModeBadge) => b.live);
  return {
    ...rules,
    groups: rules.groups.filter((g: ModeBadgeGroup) =>
      badges.some((b: ModeBadge) => b.group === g.id),
    ),
    badges,
  };
};
const LEVELS = ["beginner", "club", "pro"];
const KUBB = "kubb";
const PREFIX = "mode-badge#";
const accountsOf = (seats: LoggedSeat[]) =>
  (seats ?? []).map((s: LoggedSeat) => s?.acct).filter(Boolean) as string[];

// ---------- the games ----------

// A mode's game as the badges read it, or null for one that counts for nothing: not
// finished, not checked, refused, of rules since changed, won by nobody, sent by a second
// account (all of them have no facts), or played against oneself.
export function gameOfRow(row: Row) {
  if (!row.over || row.checked !== true || row.old || !row.facts) return null;
  const own = accountsOf(row.seats?.[row.side]);
  const people = Object.keys(row.seats ?? {})
    .filter((side) => side !== row.side)
    .flatMap((side) => accountsOf(row.seats[side]));
  if (people.some((id: string) => own.includes(id))) return null;
  return {
    sk: row.sk,
    variant: row.variant,
    // (a row names no game when its pitch named none: the mode's first is played)
    game: row.game ?? (MODES as Fields)[row.variant]?.games?.[0] ?? null,
    at: row.at ?? row.started ?? 0,
    facts: row.facts,
    people,
  };
}

// Kubb's own checked matches, which count as one mode of the badges across them all.
function kubbGame(row: Row) {
  const rec = row.rec;
  if (!rec || rec.kid === true) return null;
  return {
    sk: row.sk,
    variant: KUBB,
    game: null,
    at: row.t ?? row.at ?? 0,
    facts: { ...rec, vsBot: rec.opponent === "person" ? null : rec.vsBot },
    people: rec.opponents ?? [],
  };
}

const gamesOf = (modeRows: ModeGameRow[], kubbRows: any[]): CountedGame[] =>
  (
    [
      ...modeRows.map(gameOfRow),
      ...checkedOnly(kubbRows)
        .filter((r) => r.sk.startsWith("match#"))
        .map(kubbGame),
    ].filter(Boolean) as CountedGame[]
  ).sort((x, y) => x.at - y.at || (x.sk < y.sk ? -1 : 1));

// ---------- the counts ----------

const plain = (v: boolean | number | string | undefined) => v ?? null;
function meets(value: boolean | number | string | undefined, want: any) {
  if (want === null || typeof want !== "object") return plain(value) === want;
  if ("not" in want && plain(value) === want.not) return false;
  if ("min" in want && !(Number.isFinite(value) && value >= want.min))
    return false;
  if ("max" in want && !(Number.isFinite(value) && value <= want.max))
    return false;
  return true;
}
const fits = (facts: Record<string, any>, where: any = {}) =>
  Object.entries(where).every(([k, want]) => meets(facts[k], want));

const inGroup = (group: ModeBadgeGroup, game: CountedGame) =>
  !group.variant ||
  (group.variant === game.variant && (group.game ?? game.game) === game.game);

// One badge's count as the games go by: a function that takes the next game and answers
// the count so far, null for a `best` with none yet.
function counter(
  { count: rule }: { count: BadgeRule },
  dayOf: (...args: any[]) => any,
) {
  let n = 0;
  if (rule.how === "games")
    return (g: CountedGame) => (n += Number(fits(g.facts, rule.where)));
  if (rule.how === "sum")
    return (g: CountedGame) => {
      const v = g.facts[rule.field!];
      if (fits(g.facts, rule.where) && Number.isFinite(v) && v > 0) n += v;
      return n;
    };
  if (rule.how === "best") {
    let best: any = null;
    return (g: CountedGame) => {
      const v = g.facts[rule.field!];
      if (fits(g.facts, rule.where) && Number.isFinite(v) && v > 0)
        best = best === null ? v : Math.min(best, v);
      return best;
    };
  }
  const seen = new Map<any, any>(); // what is different, by what it has to share
  const add = (same: string, what: string) => {
    const set = seen.get(same) ?? new Set();
    seen.set(same, set.add(what));
    n = Math.max(n, set.size);
  };
  if (rule.how === "different")
    return (g: CountedGame) => {
      for (const [k, v] of Object.entries(g.facts))
        if (k.startsWith(rule.prefix!) && v > 0) add("", k);
      return n;
    };
  if (rule.how === "modes")
    return (g: CountedGame) => {
      if (fits(g.facts, rule.where))
        for (const same of rule.same === "person"
          ? g.people
          : [rule.same === "day" ? dayOf(g.at) : ""])
          add(same, g.variant);
      return n;
    };
  throw new Error(`mode badges: no way to count "${rule.how}"`);
}

// The level a count reaches, 0 to 3. A `best` counts down.
export function rankAt(badge: ModeBadge, count: number | null) {
  if (count === null) return 0;
  const reached = (l: string) =>
    badge.count.how === "best"
      ? count <= badge.levels[l]
      : count >= badge.levels[l];
  return LEVELS.filter(reached).length;
}
const rankOf = (level: string | null | undefined) => LEVELS.indexOf(level!) + 1;

// Every badge over the games, oldest first: { id: { count, rank, earned, by } }: when
// (seconds) the game that reached each level was played, and that game's row key.
export function countModeBadges(
  games: CountedGame[],
  { zone, rules = RULES }: { zone?: string; rules?: any } = {},
) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: zoneOf(zone) ?? DEFAULT_ZONE,
  });
  const dayOf = (at: number) => day.format(new Date(at));
  const groups = new Map(rules.groups.map((g: ModeBadgeGroup) => [g.id, g]));
  const out: Record<string, any> = {};
  for (const badge of rules.badges) {
    const next = counter(badge, dayOf);
    const group = groups.get(badge.group);
    const got: {
      count: any;
      rank: number;
      earned: Levels;
      by: Record<string, string>;
    } = { count: null, rank: 0, earned: {}, by: {} };
    for (const game of games) {
      if (!inGroup(group as ModeBadgeGroup, game)) continue;
      got.count = next(game);
      const rank = rankAt(badge, got.count);
      for (; got.rank < rank; got.rank++) {
        const level = LEVELS[got.rank];
        got.earned[level] = Math.floor(game.at / 1000);
        got.by[level] = game.sk;
      }
    }
    out[badge.id] = got;
  }
  return out;
}

// ---------- the account's ----------

export function createModeBadges({
  store,
  now = Date.now,
  rules = liveBadges(RULES),
}: {
  store: AccountsStore;
  now?: (...args: any[]) => any;
  rules?: any;
}) {
  // The account's badges counted again and kept. `game`, the row key of a game just
  // checked: answers the levels that game brought, [{ id, level }]. `write: false`
  // answers what would change and writes nothing; `facts`, by row key, are then counted
  // in place of the kept ones (tools/mode-badges-backfill.mjs). Another count at the same
  // moment may have read fewer games and written first: then it is all read and counted
  // again.
  async function settle(id: string, options: any = {}) {
    const changes: any[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const out = await countOnce(id, options);
      changes.push(...out.changes);
      if (!out.lost || (await closed(store, id)))
        return { brought: out.brought, changes };
    }
    throw new Error("mode badges changed while they were counted");
  }

  async function countOnce(
    id: string,
    {
      game = null,
      write = true,
      facts = {},
    }: {
      game?: string | null;
      write?: boolean;
      facts?: Record<string, any>;
    } = {},
  ) {
    const pk = `acct#${id}`;
    const [modeRows, kubbRows, had, chips] = await Promise.all([
      store.query(pk, "mode-game#"),
      store.query(pk, "match#"),
      store.query(pk, PREFIX),
      store.get(pk, "chips"),
    ]);
    const games = gamesOf(
      modeRows.map((r) => (facts[r.sk] ? { ...r, facts: facts[r.sk] } : r)),
      kubbRows,
    );
    const counts = countModeBadges(games, { zone: chips?.tz, rules });
    // a match whose own news is out: it says no more
    const settled = new Set(
      modeRows.filter((r) => r.badges !== undefined).map((r) => r.sk),
    );
    const brought: any[] = [];
    const changes: any[] = [];
    let lost = false;
    for (const { id: badge } of rules.badges) {
      const got = counts[badge];
      const row = had.find((r) => r.id === badge) ?? null;
      const before = rankOf(row?.level);
      const rank = Math.max(before, got.rank);
      const level = LEVELS[rank - 1] ?? null;
      // The highest level reached at this game's place in the history, however many games
      // were checked before this count. One kept already is this game's only when it came
      // with it: the badges may have been counted since its check, and a game checked late
      // takes nothing from the one that was told of the level first. A level new with this
      // count whose place is a game that has had its say is told on this one (`told`, so a
      // count made again says it again).
      const news: Record<string, any> = {};
      if (game)
        for (const l of LEVELS.slice(before, got.rank))
          if (got.by[l] !== game && settled.has(got.by[l])) news[l] = game;
      const told = { ...row?.told, ...news };
      const its = LEVELS.findLast(
        (l, i) =>
          game &&
          (told[l]
            ? told[l] === game
            : got.by[l] === game &&
              (i >= before || row!.earned[l] === got.earned[l])),
      );
      if (its) brought.push({ id: badge, level: its });
      if (row ? row.count === got.count && before === rank : !got.count)
        continue;
      changes.push({
        id: badge,
        count: [row?.count ?? null, got.count],
        level: [row?.level ?? null, level],
      });
      if (!write) continue;
      const kept = await store.atomic([
        openGate(id),
        {
          put: {
            pk,
            sk: `${PREFIX}${badge}`,
            id: badge,
            count: got.count,
            ...(level ? { level } : {}),
            earned: { ...got.earned, ...row?.earned },
            ...(Object.keys(told).length ? { told } : {}),
            changed: now(),
            rev: (row?.rev ?? 0) + 1,
          },
          ...(row ? { equals: { rev: row.rev } } : { absent: true }),
        },
      ]);
      // counted elsewhere at the same time, or the account is closing
      if (!kept) {
        changes.pop();
        lost = true;
      }
    }
    return { brought, changes, lost };
  }

  // GET account/badges?variant=: the list for an account's modes with its own counts.
  // The one place a client learns of these badges.
  async function mine(id: string, variants: string[]) {
    const rows = await store.query(`acct#${id}`, PREFIX);
    const groups = rules.groups.filter(
      (g: ModeBadgeGroup) => !g.variant || variants.includes(g.variant),
    );
    const badges = rules.badges
      .filter((b: ModeBadge) =>
        groups.some((g: ModeBadgeGroup) => g.id === b.group),
      )
      .map((b: ModeBadge) => {
        const row = rows.find((r) => r.id === b.id);
        return {
          id: b.id,
          group: b.group,
          name: b.name,
          words: b.words,
          levels: b.levels,
          // its levels go down: the fewest is the best
          ...(b.count.how === "best" ? { best: true, unit: b.unit } : {}),
          icon: `/art/modes/${b.id}-{level}-{size}.png`,
          count: row?.count ?? null,
          level: row?.level ?? null,
          earned: row?.earned ?? {},
        };
      });
    return {
      groups,
      badges,
      levels: badges.reduce(
        (n: number, b: Record<string, any>) => n + rankOf(b.level),
        0,
      ),
    };
  }

  // what account/export says: the badges begun, or null for none
  async function exportOf(id: string) {
    const rows = await store.query(`acct#${id}`, PREFIX);
    return rows.length
      ? rows.map((r) => ({
          id: r.id,
          count: r.count,
          level: r.level ?? null,
          earned: r.earned ?? {},
        }))
      : null;
  }

  return { settle, mine, exportOf };
}
