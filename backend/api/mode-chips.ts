// Chips for the game modes (API.md "Modes", "Chips"): each mode pays by its own entry in
// mode-chips.json, into the account's one balance. Nothing here knows a mode's rules: the
// seat's facts are the mode's own, from the engine (its docs/MODES.md, `facts`).
//
//   acct#<id>  mode-chips#<variant>   { streak, n, ends, rev }   the mode's own day and run
//                 of wins. Kubb's are on the `chips` row, whose balance alone is shared.
//                 A game with an entry of its own (`games`) has `mode-chips#<variant>#<game>`.
//
//   first#game#<match>  paid         { at }   a match from Home has been paid for, to the
//                 first who sent it: written with its payment, and it names nobody.
//
// The match's row (mode-games.ts) keeps what it paid, in the same write as the balance,
// so a match is paid once and `account/chips`, which the apps read, never names one.
import { DEFAULT_ZONE, chipsWrite, dayEnds, matchChips } from "./chips.ts";
import { chipsStopped } from "./chips-stop.ts";
import { paidMark } from "./game-id.ts";
import { closed, openGate } from "./social-writes.ts";
import RULES from "./mode-chips.json" with { type: "json" };
import type { AccountsStore, Row, SeatFacts } from "./types.ts";

export const MODE_CHIPS = RULES;
const LEVELS = ["beginner", "club", "pro"];
const dayKey = (variant: string, game?: string | null) =>
  `mode-chips#${variant}${game ? `#${game}` : ""}` as const;

// Who a seat played, as a payment says it: a computer's level, or a person.
const opponentOf = (facts: Record<string, any>) =>
  LEVELS.includes(facts?.vsBot)
    ? facts.vsBot
    : facts?.vsBot
      ? "beginner"
      : "person";

// What a mode's match paid, as `account/chips` lists a payment (API.md "Chips",
// `payments`): Kubb's shape with the mode's `variant`, and its `game` where it has several.
export const modePayment = (row: Row) => ({
  at: row.at,
  kind: "match",
  variant: row.variant,
  ...(row.game ? { game: row.game } : {}),
  amount: row.paid,
  parts: row.parts,
  opponent: opponentOf(row.facts),
  won: row.facts?.result === "won",
  standing: null,
  ...(row.pitch ? { pitch: row.pitch, n: row.n } : {}),
});

// A seat's facts as matchChips reads them, or null for a seat nothing is paid for: no win
// or loss, nor a tie. `actions`: how long the match's log is. `left`: everyone else
// resigned. A race says so on their seats alone: its `how` is how it was decided.
export function payRecord(
  facts: Record<string, any>,
  actions: number,
  rules: {
    perDay: number;
    played: number;
    resign: { minActions: number };
    streak: { cap: number; capAtWin: boolean; step: number };
    win: { beginner: number; club: number; person: number; pro: number };
  },
  left = false,
) {
  // nobody lost a dead heat: it pays for playing, and the run of wins stays as it is
  if (facts?.result === "tied")
    return { result: "won", opponent: "person", earlyResign: true };
  if (facts?.result !== "won" && facts?.result !== "lost") return null;
  const won = facts.result === "won";
  return {
    result: facts.result,
    opponent: opponentOf(facts),
    resigned: facts.resigned === true,
    earlyResign:
      won &&
      (left || facts.how === "resigned") &&
      actions < rules.resign.minActions,
  };
}

// What a place in a race pays: `ahead` for each player finished ahead of, by the same
// opponent a win is paid by. The two level at the top of a dead heat are both second. A
// side that resigned, and a game over before anybody could have played it, get none.
export function placeChips(
  facts: Record<string, any>,
  actions: number,
  rules: Record<string, any>,
) {
  const { place, lanes, result } = facts ?? {};
  if (!rules.ahead || !Number.isInteger(place) || !Number.isInteger(lanes))
    return 0;
  if (facts.resigned === true || actions < rules.resign.minActions) return 0;
  const at = result === "tied" ? Math.max(2, place) : place;
  return Math.max(0, lanes - at) * (rules.ahead[opponentOf(facts)] ?? 0);
}

export function createModeChips({
  store,
  now = Date.now,
  rules = RULES,
}: {
  store: AccountsStore;
  now?: (...args: any[]) => any;
  rules?: any;
}) {
  const day = (row: Row | null, at: number) =>
    Number.isFinite(row?.ends) && at < row.ends
      ? { n: row.n ?? 0, ends: row.ends }
      : { n: 0, ends: null };
  const gamesOf = (variant: string) =>
    Object.hasOwn(rules, variant) ? (rules[variant].games ?? {}) : {};

  // One seat of a checked match: its facts, what it paid (0 for nothing) and the balance,
  // in one write. `row` is the match's on the account, finished and not yet checked.
  // Whether this call wrote it.
  // `more`: other fields the row takes with the verdict. `once`: the game's own ids, the
  // one it is marked by first (game-id.ts), paid for one time whoever sends it: a second
  // row for it, on any account, says it was played, pays nothing and has no facts.
  async function pay(
    id: string,
    row: Row,
    {
      facts,
      rev,
      engine,
      pays = true,
      left,
      more,
      once = null,
    }: {
      facts: Record<string, any>;
      rev: number;
      engine?: string;
      pays?: boolean;
      left?: boolean;
      more?: { how: string | null; winner: string | null };
      once?: string[] | null;
    },
  ) {
    const pk = `acct#${id}`;
    // the game's own entry, where it has one
    const game =
      row.game && Object.hasOwn(gamesOf(row.variant), row.game)
        ? row.game
        : null;
    const own = game
      ? gamesOf(row.variant)[game]
      : Object.hasOwn(rules, row.variant)
        ? rules[row.variant]
        : null;
    const dayAt = dayKey(row.variant, game);
    const rec =
      pays && own ? payRecord(facts, row.actions ?? 0, own, left) : null;
    const marks = (once ?? []).map(paidMark);
    const stopped = !!rec && (await chipsStopped(store, id));
    for (let attempt = 0; attempt < 6; attempt++) {
      // this row's own payment would have checked it in the same write
      const before =
        !!rec &&
        (
          await Promise.all(
            marks.map(({ pk, sk }: { pk: string; sk: string }) =>
              store.get(pk, sk),
            ),
          )
        ).some(Boolean);
      const kept: Record<string, any> = {
        ...more,
        checked: true,
        ...(before ? {} : { facts }),
        rev,
        engine,
      };
      const ops: any[] = [openGate(id)];
      if (rec && !before) {
        if (once) ops.push({ put: { ...marks[0], at: now() }, absent: true });
        const [had, mode] = await Promise.all([
          store.get(pk, "chips"),
          store.get(pk, dayAt),
        ]);
        const at = now();
        const today = day(mode, at);
        const got = matchChips(rec as SeatFacts, mode?.streak ?? 0, own);
        // kept as `standing`, the part every client already shows by that word
        const placed = placeChips(facts, row.actions ?? 0, own);
        got.parts.standing += placed;
        got.amount += placed;
        const paid =
          !stopped && today.n < (own.perDay ?? Infinity) ? got.amount : 0;
        ops.push({
          put: {
            pk,
            sk: dayAt,
            streak: got.streak,
            n: today.n + (paid ? 1 : 0),
            ends:
              today.ends ?? dayEnds(at, had?.tz ?? DEFAULT_ZONE, mode?.ends),
            rev: (mode?.rev ?? 0) + 1,
          },
          ...(mode ? { equals: { rev: mode.rev } } : { absent: true }),
        });
        if (paid) {
          const next = had ?? { balance: 0, streak: 0, n: 0, badges: [] };
          ops.push(
            chipsWrite(id, had, {
              ...next,
              balance: (next.balance ?? 0) + paid,
            }),
          );
        }
        Object.assign(kept, { paid, ...(paid ? { parts: got.parts } : {}) });
      } else kept.paid = 0;
      ops.push({
        pk,
        sk: row.sk,
        set: kept,
        equals: { over: true },
        missing: ["checked"],
      });
      if (await store.atomic(ops)) return true;
      const seen = await store.get(pk, row.sk);
      if (!seen || seen.checked !== undefined || (await closed(store, id)))
        return false;
    }
    throw new Error("chips changed during a mode match's payment");
  }

  // GET account/chips?variant=<id>: the one balance, and that mode's own day and run. A
  // game that pays by its own entry is counted in the day; the run is the mode's.
  async function mine(id: string, variant: string) {
    const games = Object.keys(gamesOf(variant));
    const [had, mode, ...own] = await Promise.all([
      store.get(`acct#${id}`, "chips"),
      store.get(`acct#${id}`, dayKey(variant)),
      ...games.map((g) => store.get(`acct#${id}`, dayKey(variant, g))),
    ]);
    const at = now();
    const days = [mode, ...own].map((row) => day(row, at));
    const limits = [
      rules[variant],
      ...Object.values<any>(gamesOf(variant)),
    ].map((r) => r?.perDay ?? null);
    const ends = days.flatMap((d) => (d.ends ? [d.ends] : []));
    return {
      variant,
      balance: had?.balance ?? 0,
      today: {
        paid: days.reduce((n, d) => n + d.n, 0),
        of: limits.includes(null)
          ? null
          : limits.reduce((n: number, x) => n + x, 0),
        until: ends.length ? Math.max(...ends) : null,
      },
      streak: mode?.streak ?? 0,
      zone: had?.tz ?? DEFAULT_ZONE,
    };
  }

  return { pay, mine };
}
