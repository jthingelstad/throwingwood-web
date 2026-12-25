// Chips for the game modes (API.md "Modes", "Chips"): each mode pays by its own entry in
// mode-chips.json, into the account's one balance. Nothing here knows a mode's rules: the
// seat's facts are the mode's own, from the engine (its docs/MODES.md, `facts`).
//
//   acct#<id>  mode-chips#<variant>   { streak, n, ends, rev }   the mode's own day and run
//                 of wins. Kubb's are on the `chips` row, whose balance alone is shared.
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
const dayKey = (variant: string) => `mode-chips#${variant}`;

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
  const paysMore = (variant: string, n: number) =>
    n < (rules[variant].perDay ?? Infinity);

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
    const own = Object.hasOwn(rules, row.variant) ? rules[row.variant] : null;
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
          store.get(pk, dayKey(row.variant)),
        ]);
        const at = now();
        const today = day(mode, at);
        const got = matchChips(rec as SeatFacts, mode?.streak ?? 0, own);
        const paid =
          !stopped && paysMore(row.variant, today.n) ? got.amount : 0;
        ops.push({
          put: {
            pk,
            sk: dayKey(row.variant),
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

  // GET account/chips?variant=<id>: the one balance, and that mode's own day and run
  async function mine(id: string, variant: string) {
    const [had, mode] = await Promise.all([
      store.get(`acct#${id}`, "chips"),
      store.get(`acct#${id}`, dayKey(variant)),
    ]);
    const today = day(mode, now());
    return {
      variant,
      balance: had?.balance ?? 0,
      today: {
        paid: today.n,
        of: rules[variant]?.perDay ?? null,
        until: today.ends,
      },
      streak: mode?.streak ?? 0,
      zone: had?.tz ?? DEFAULT_ZONE,
    };
  }

  return { pay, mine };
}
