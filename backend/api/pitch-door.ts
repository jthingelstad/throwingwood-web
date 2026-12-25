// Who may know who plays on a pitch, and follow it (API.md "Pitches with a PIN"). The
// PIN itself is only ever tried at the pitch server (PROTOCOL.md 4c); this reads what
// that server told the api: who it let in (the `lobby` push), who finished a match there
// (`player#`) and whom the host took off (the `removed` push).
//
//   acct#<id> / let-in#<code>  { at, exp }  seen on a pitch with a PIN, for a day
//   acct#<id> / watch#<code>   pin: true    followed by someone let in: lasting
//   acct#<id> / off#<code>     { at }       taken off the pitch by its host
//
// They sit with the account, so they go when it is deleted.
import { openGate } from "./social-writes.ts";
import type { AccountsStore, PlaceRow } from "./types.ts";

export const LET_IN_SECONDS = 24 * 3600;

export const hasPin = (row: PlaceRow | null) =>
  typeof row?.pinHash === "string" || typeof row?.pin === "string";

export const takenOff = async (
  store: AccountsStore,
  code: string,
  id: string,
) => Boolean(await store.get(`acct#${id}`, `off#${code}`));

// Whether an account (null: a guest) may know who plays on a pitch: anyone where there
// is no PIN, else its maker and whoever the pitch let in and the host did not take off.
export async function letIn(
  store: AccountsStore,
  code: string,
  row: PlaceRow | null,
  id: string | null,
) {
  if (!hasPin(row)) return true;
  if (!id) return false;
  if (row!.maker === id) return true;
  if (await takenOff(store, code, id)) return false;
  const acct = `acct#${id}`;
  return Boolean(
    (await store.get(`pitch#${code}`, `player#${id}`)) ||
    (await store.get(acct, `watch#${code}`))?.pin === true ||
    (await store.get(acct, `let-in#${code}`)),
  );
}

// The signed-in players a pitch with a PIN has on it now: a follow made before this rule
// is marked as let in, anyone else is remembered for a day.
export async function rememberLetIn(
  store: AccountsStore,
  code: string,
  accounts: string[],
  at: number,
) {
  const exp = Math.floor(at / 1000) + LET_IN_SECONDS;
  for (const id of accounts) {
    const pk = `acct#${id}`;
    const sk = `watch#${code}`;
    const follows = await store.edit(
      pk,
      sk,
      { set: { pin: true } },
      { equals: { sk } },
    );
    if (!follows)
      await store.put(
        { pk, sk: `let-in#${code}`, at, exp },
        { guard: openGate(id) },
      );
  }
}

// The host took an account off: its follow goes, and it cannot follow again. Writing it
// again changes nothing, so a push sent twice is harmless.
export const takeOff = (
  store: AccountsStore,
  code: string,
  id: string,
  at: number,
) =>
  store.atomic([
    openGate(id),
    { put: { pk: `acct#${id}`, sk: `off#${code}`, at } },
    { pk: `acct#${id}`, sk: `let-in#${code}`, remove: true },
    { pk: `acct#${id}`, sk: `watch#${code}`, remove: true },
    { pk: `pitch#${code}`, sk: `watcher#${id}`, remove: true },
  ]);
