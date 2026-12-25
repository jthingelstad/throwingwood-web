// Which accounts may play the game modes (API.md "Modes"; Throwing Wood 4.0 preview). The
// list is the account's own row, `acct#<id>` / `modes`, `{ modes: [...], ended?, at }`
// (`ended`, when each mode it had was taken away: a match that began before may finish), and one
// index row per flagged account, `modes` / `acct#<id>`, so the operator can list them
// without a scan. Only the operator's `./tw modes` writes either (the workstream's
// tools/services/support.mjs); no call of the api does. Deleting the account takes both
// rows with the rest.
//
// Which players hold a flag lives only in the table, never in this public repository.

import { openGate } from "./social-writes.ts";
import { VARIANTS, variantsOf } from "../pitch-server/variants.ts";
import type { AccountsStore, ModePolicy, ModesRow } from "./types.ts";

export const MODES_SK = "modes";
// `{ off: true }` on an account that wants no "your turn" notices; no row, they are on
export const TURN_NOTICES_SK = "turn-notices";
const MODES_PK = "modes";
export const modesIndex = (id: string) => ({ pk: MODES_PK, sk: `acct#${id}` });

// the modes an account row holds, checked against the known ones, or null
type HeldModes = { ended?: any; modes?: any } | null;
export const modesOfRow = (row: HeldModes) => variantsOf(row?.modes);

export async function readModes(store: AccountsStore, id: string) {
  return modesOfRow(await store.get(`acct#${id}`, MODES_SK)) ?? [];
}

// When each mode an account row no longer holds was taken away, { <mode>: ms }
const endedOf = (row: HeldModes) =>
  Object.fromEntries(
    Object.entries(row?.ended ?? {}).filter(
      ([v, at]) =>
        VARIANTS.includes(v) &&
        Number.isFinite(at) &&
        !modesOfRow(row)?.includes(v),
    ),
  );
// A view for one request only. Never copy public access to the account or
// its index. A pause cannot extend a private grant that already expired.
export function effectiveModes(
  row: ModesRow | null,
  policy: ModePolicy | undefined,
) {
  if (!policy) return row;
  const allowed = new Set([...(modesOfRow(row) ?? []), ...policy.listed]);
  const ended = endedOf(row);
  for (const id of allowed) {
    if (policy.disabled[id]) {
      ended[id] = policy.disabled[id];
      allowed.delete(id);
    } else delete ended[id];
  }
  return { modes: [...allowed], ended };
}

// those modes, or null
export const modesEnded = (row: HeldModes) =>
  variantsOf(Object.keys(endedOf(row)));

// How long after a mode was taken away a match from Home that began before is still taken:
// a device sends it when it is next online.
export const ENDED_TAKES_MS = 7 * 24 * 3600 * 1000;

// Whether an account may play, or finish, a match of `variant`: it has the mode, or had it
// when the match began (`began()`, asked only then).
export async function mayFinish(
  store: AccountsStore,
  id: string,
  variant: string,
  began: (...args: any[]) => any,
  policy: ModePolicy,
) {
  const row = effectiveModes(await store.get(`acct#${id}`, MODES_SK), policy);
  if (modesOfRow(row)?.includes(variant)) return true;
  const at = endedOf(row)[variant];
  return at !== undefined && (await began()) < at;
}
// The same for a match from Home, which is sent whole when it is over.
export async function mayKeepHome(
  store: AccountsStore,
  id: string,
  variant: string,
  started: number,
  now: number,
  policy: ModePolicy,
) {
  const row = effectiveModes(await store.get(`acct#${id}`, MODES_SK), policy);
  if (modesOfRow(row)?.includes(variant)) return true;
  const at = endedOf(row)[variant];
  return started > 0 && started < at && now < at + ENDED_TAKES_MS;
}

// Set an account's modes to `next` (a list of known ids; empty takes the flag away), in
// one write with its index row and the account's open gate (a closing account is left
// alone). A mode taken away leaves the time in the row (`ended`), until it is given again. Answers { ok, before, after } or { ok: false, why }.
export async function setModes(
  store: AccountsStore,
  id: string,
  next: string[],
  { now = Date.now }: { now?: (...args: any[]) => any } = {},
) {
  if (!Array.isArray(next) || next.some((v) => !VARIANTS.includes(v)))
    return { ok: false, why: `Modes are ${VARIANTS.join(", ")}.` };
  const pk = `acct#${id}`;
  const row = await store.get(pk, MODES_SK);
  const before = modesOfRow(row) ?? [];
  const after = variantsOf(next) ?? [];
  const at = now();
  const ended = {
    ...endedOf(row),
    ...Object.fromEntries(before.map((v) => [v, at])),
  };
  for (const v of after) delete ended[v];
  const some = Object.keys(ended).length > 0;
  const ops: any[] = [
    after.length || some
      ? {
          put: {
            pk,
            sk: MODES_SK,
            modes: after,
            ...(some ? { ended } : {}),
            at,
          },
        }
      : { pk, sk: MODES_SK, remove: true },
    after.length
      ? { put: { ...modesIndex(id), at } }
      : { ...modesIndex(id), remove: true },
  ];
  if (!(await store.atomic([openGate(id), ...ops])))
    return { ok: false, why: "Account unavailable or closing." };
  return { ok: true, before, after };
}

export const grantModes = async (
  store: AccountsStore,
  id: string,
  add: string[],
  opts: { now: (...args: any[]) => any } | undefined,
) => setModes(store, id, [...(await readModes(store, id)), ...add], opts);

export const revokeModes = async (
  store: AccountsStore,
  id: string,
  take: string[] | null,
  opts: { now: (...args: any[]) => any },
) =>
  setModes(
    store,
    id,
    take === null
      ? []
      : (await readModes(store, id)).filter((v) => !take.includes(v)),
    opts,
  );

// Every flagged account still there: [{ id, modes }]
export async function listModes(store: AccountsStore) {
  const out: any[] = [];
  for (const row of await store.query(MODES_PK)) {
    const id = row.sk.slice("acct#".length);
    const modes = await readModes(store, id);
    if (modes.length) out.push({ id, modes });
  }
  return out;
}
