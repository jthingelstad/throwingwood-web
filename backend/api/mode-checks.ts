// Asking for a game mode's match to be checked, on its row (API.md "Modes", "Asked again").
// A finished match with no verdict is asked for again: when it is sent again, and when its
// account next reads its games or its chips. Each ask is claimed on the row first, so of two
// at once one goes, and each waits longer than the last.
//
//   asked, asks   when it was last asked for, and how many times
import { createHash } from "node:crypto";
import { modeGamesOf } from "./mode-games.ts";
import type { AccountsStore, ModeGameRow, Row } from "./types.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const MODE_CHECKS = {
  firstMs: 10 * MINUTE, // a check takes this long to be given up on
  mostMs: 24 * HOUR,
  perRead: 5, // asked for by one read
  perHour: 20, // and by one account's reads in an hour
  look: 20, // the newest matches of a mode a read of the chips looks through
};

// How long after the last of `asks` the next may go: ten minutes, an hour, two, four, a day
// at most.
export const waitAfter = (asks: number) =>
  asks < 2
    ? MODE_CHECKS.firstMs
    : Math.min(MODE_CHECKS.mostMs, HOUR * 2 ** (asks - 2));

// A pitch's match was asked for once as it ended, by the push that made it whole.
const firstAsks = (row: Row) => (row.home ? 0 : 1);
const waiting = (row: ModeGameRow) =>
  row?.over === true && row.checked === undefined;
const dueAt = (row: Row) =>
  row.asked === undefined
    ? row.at + MODE_CHECKS.firstMs
    : row.asked + waitAfter(row.asks ?? 1);

// startDeviceCheck, startVerify: who checks a match from Home and a pitch's (core.ts);
// without the one a match needs, it is not asked for.
export function createModeChecks({
  store,
  now,
  startDeviceCheck = null,
  startVerify = null,
  failed = () => {},
}: {
  store: AccountsStore;
  now: () => number;
  startDeviceCheck?: ((...args: any[]) => any) | null;
  startVerify?: ((...args: any[]) => any) | null;
  failed?: (...args: any[]) => any;
}) {
  const starterOf = (row: ModeGameRow) =>
    row.home ? startDeviceCheck : startVerify;
  const start = (acct: string, row: Row) =>
    row.home
      ? startDeviceCheck!({
          acct,
          record: row.record,
          variant: row.variant,
          t: row.at,
          tries: 1,
        })
      : startVerify!({ pitch: row.pitch, made: row.made, n: row.n });

  // One match asked for now, unless it was too short a time ago: whether it was. An ask
  // that could not be made throws, and leaves the row free to be asked for again.
  async function ask(acct: string, row: ModeGameRow) {
    if (!waiting(row) || !starterOf(row)) return false;
    if (row.asked !== undefined && now() < dueAt(row)) return false;
    const asked = now();
    const claimed = await store.edit(
      `acct#${acct}`,
      row.sk,
      { set: { asked, asks: (row.asks ?? firstAsks(row)) + 1 } },
      {
        equals: {
          over: true,
          ...(row.asked === undefined ? {} : { asked: row.asked }),
        },
        missing: ["checked", ...(row.asked === undefined ? ["asked"] : [])],
      },
    );
    if (!claimed) return false;
    try {
      await start(acct, row);
      return true;
    } catch (error) {
      await store
        .edit(
          `acct#${acct}`,
          row.sk,
          { unset: ["asked"] },
          { equals: { over: true, asked } },
        )
        .catch((e) => failed("mode check ask", e));
      throw error;
    }
  }

  // The ones of these rows whose turn it is, a few at a time. A read waits for the asks and
  // never fails for them.
  async function again(acct: string, rows: ModeGameRow[]) {
    try {
      const due = rows
        .filter(
          (r: ModeGameRow) => waiting(r) && starterOf(r) && now() >= dueAt(r),
        )
        .slice(0, MODE_CHECKS.perRead);
      if (!due.length) return;
      const who = createHash("sha256").update(`acct:${acct}`).digest("hex");
      const hour = Math.floor(now() / HOUR);
      for (const row of due) {
        const room = await store.count(
          `limit#mode-check#${who}`,
          String(hour),
          MODE_CHECKS.perHour,
          ((hour + 1) * HOUR) / 1000 + 3600,
        );
        if (!room) return;
        await ask(acct, row);
      }
    } catch (error) {
      failed("mode check ask", error);
    }
  }

  // The same for the newest matches of these modes.
  async function look(acct: string, variants: string[]) {
    try {
      const pages = await Promise.all(
        variants.map((v: string) =>
          store.page(`acct#${acct}`, modeGamesOf(v), {
            limit: MODE_CHECKS.look,
          }),
        ),
      );
      await again(acct, pages.flat() as ModeGameRow[]);
    } catch (error) {
      failed("mode check ask", error);
    }
  }

  return { ask, again, look };
}
