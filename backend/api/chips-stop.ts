// An account that earns no chips from matches or badge levels (API.md "Chips", "An account
// that earns none"): its row `acct#<id>` / `chips-stop`, `{ at, reason }`. A match then
// ends as it does past the day's paid matches, and a new badge level pays nothing. Only
// the operator's `./tw chips` writes it, for the owner; no call of the api does, and
// nothing sets it by itself. Deleting the account takes the row with the rest. Who has one
// is only in the table, never in this public repository.
import { openGate } from "./social-writes.ts";
import type { AccountsStore } from "./types.ts";

export const CHIPS_STOP_SK = "chips-stop";
const REASON_MAX = 200;

// The mark as it is kept, { at, reason }, or null
export async function readChipsStop(store: AccountsStore, id: string) {
  const row = await store.get(`acct#${id}`, CHIPS_STOP_SK);
  return row ? { at: row.at ?? null, reason: row.reason ?? null } : null;
}

// Whether a match or a badge level is to pay nothing. A mark that cannot be read pays as
// normal: a fault of ours never costs a player.
export async function chipsStopped(store: AccountsStore, id: string) {
  try {
    return (await readChipsStop(store, id)) !== null;
  } catch {
    return false;
  }
}

// The mark set, with why, or taken away (`reason` null). Asked for again it changes
// nothing: the first time and reason stand. Answers { ok, before, after } or
// { ok: false, why }.
export async function setChipsStop(
  store: AccountsStore,
  id: string,
  reason: string | null,
  { now = Date.now }: { now?: (...args: any[]) => any } = {},
) {
  const why = typeof reason === "string" ? reason.trim() : reason;
  if (why !== null && (!why || why.length > REASON_MAX))
    return {
      ok: false,
      why: `Give a reason of 1 to ${REASON_MAX} characters.`,
    };
  const key = { pk: `acct#${id}`, sk: CHIPS_STOP_SK };
  const before = await readChipsStop(store, id);
  if ((why === null) === (before === null))
    return { ok: true, before, after: before };
  const after = why === null ? null : { at: now(), reason: why };
  const op = after
    ? { put: { ...key, ...after }, absent: true }
    : { ...key, remove: true };
  if (!(await store.atomic([openGate(id), op])))
    return { ok: false, why: "Account unavailable or closing." };
  return { ok: true, before, after };
}
