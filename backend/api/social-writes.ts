// A deletion and a late game must serialize on the same item. Keep a one-way
// fingerprint outside the partition erased by DELETE. Only the closed flag
// survives deletion. An open write touches that key inside the same transaction.
import { createHash } from "node:crypto";
import type { AccountsStore, Row } from "./types.ts";
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const gate = (id: string) => ({
  pk: "acct#gate#" + digest(id),
  sk: "state",
});
export const openGate = (id: string) => ({
  ...gate(id),
  missing: ["closed"],
  set: { open: true },
});
export const closed = async (store: AccountsStore, id: string) =>
  !!(await store.get(gate(id).pk, "state"))?.closed;
export const closeGate = (store: AccountsStore, id: string) =>
  store.put({ ...gate(id), closed: true });

// A receipt and the changes it counts are one commit. A redelivered match
// can repair an interrupted operation without repeating an earlier one.
function marker(match: Row, part: string) {
  return {
    pk: match.pk,
    sk: match.sk + "#" + digest(part),
    exp: match.exp,
  };
}
export function once(
  store: AccountsStore,
  match: Row,
  part: string,
  writes: Row[],
  ids: any[] = [],
) {
  return store.atomic([
    { put: marker(match, part), absent: true },
    ...ids.map(openGate),
    ...writes,
  ]);
}
export const receipt = (code: string, made: number, n: number, at: number) => ({
  pk: "pitch#" + code,
  sk: "count#" + made + "#" + n,
  exp: Math.floor(at / 1000) + 366 * 86400,
});

// Where a pitch's row counts the games of one mode played on it: the rest of its `games`
// are Kubb's.
const COUNT = "games_";
export const countOf = (variant: string) => COUNT + variant;
// How many games of each mode were played on a pitch, the most first: { kubb: 12, speed: 5 }.
// One that has only ever been a mode's, from before they were counted, is all that mode's.
export function modesPlayed(row: Row) {
  const counts: Record<string, number> = {};
  let rest = row.games ?? 0;
  for (const [k, n] of Object.entries(row))
    if (k.startsWith(COUNT) && Number.isSafeInteger(n) && n > 0) {
      counts[k.slice(COUNT.length)] = n;
      rest -= n;
    }
  if (rest > 0) {
    const kind = row.variant && !row.picked ? row.variant : "kubb";
    counts[kind] = (counts[kind] ?? 0) + rest;
  }
  return Object.fromEntries(
    Object.entries(counts).sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
    ),
  );
}

// End times can arrive out of order. Compare the count observed before the
// write, so a delayed game can move first earlier but never last backwards.
export async function countGame(
  store: AccountsStore,
  match: Row,
  at: number,
  code: string,
  id: string | null = null,
  // a game mode's: counted by its mode on the pitch, and on the account's own list of
  // where it played modes, which nothing of Kubb's reads
  variant: string | null = null,
) {
  const pk = match.pk,
    sk = id ? "player#" + id : "place";
  for (let attempt = 0; attempt < 6; attempt++) {
    const prior = await store.get(pk, sk);
    if (!id && !prior) return;
    const first = Math.min(at, prior?.first ?? at);
    if (
      await once(
        store,
        match,
        sk,
        [
          {
            pk,
            sk,
            add: {
              games: 1,
              ...(variant && !id ? { [countOf(variant)]: 1 } : {}),
            },
            set: {
              last: Math.max(at, prior?.last ?? 0),
              ...(id ? { first } : {}),
            },
            ...(!prior
              ? { absent: true }
              : prior.games === undefined
                ? { present: true, missing: ["games"] }
                : { equals: { games: prior.games } }),
          },
          ...(id
            ? [
                {
                  pk: "acct#" + id,
                  sk: (variant ? "mode-played#" : "played#") + code,
                  set: { at: first },
                },
              ]
            : []),
        ],
        id ? [id] : [],
      )
    )
      return;
    if (
      (await store.get(pk, marker(match, sk).sk)) ||
      (id && (await closed(store, id)))
    )
      return;
  }
  throw new Error("game count changed during keep");
}
