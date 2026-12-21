// Which accounts may play the game modes (API.md "Modes"; Throwing Wood 4.0 preview). The
// list is the account's own row, `acct#<id>` / `modes`, `{ modes: [...], at }`, and one
// index row per flagged account, `modes` / `acct#<id>`, so the operator can list them
// without a scan. Only the operator's `./tw modes` writes either (the workstream's
// tools/services/support.mjs); no call of the api does. Deleting the account takes both
// rows with the rest.
//
// Which players hold a flag lives only in the table, never in this public repository.

import { openGate } from "./social-writes.mjs";
import { VARIANTS, variantsOf } from "../pitch-server/variants.mjs";

export const MODES_SK = "modes";
// `{ off: true }` on an account that wants no "your turn" notices; no row, they are on
export const TURN_NOTICES_SK = "turn-notices";
const MODES_PK = "modes";
export const modesIndex = (id) => ({ pk: MODES_PK, sk: `acct#${id}` });

// the modes an account row holds, checked against the known ones, or null
export const modesOfRow = (row) => variantsOf(row?.modes);

export async function readModes(store, id) {
  return modesOfRow(await store.get(`acct#${id}`, MODES_SK)) ?? [];
}

// Set an account's modes to `next` (a list of known ids; empty takes the flag away), in
// one write with its index row and the account's open gate (a closing account is left
// alone). Answers { ok, before, after } or { ok: false, why }.
export async function setModes(store, id, next, { now = Date.now } = {}) {
  if (!Array.isArray(next) || next.some((v) => !VARIANTS.includes(v)))
    return { ok: false, why: `Modes are ${VARIANTS.join(", ")}.` };
  const before = await readModes(store, id);
  const after = variantsOf(next) ?? [];
  const pk = `acct#${id}`;
  const ops = after.length
    ? [
        { put: { pk, sk: MODES_SK, modes: after, at: now() } },
        { put: { ...modesIndex(id), at: now() } },
      ]
    : [
        { pk, sk: MODES_SK, remove: true },
        { ...modesIndex(id), remove: true },
      ];
  if (!(await store.atomic([openGate(id), ...ops])))
    return { ok: false, why: "Account unavailable or closing." };
  return { ok: true, before, after };
}

export const grantModes = async (store, id, add, opts) =>
  setModes(store, id, [...(await readModes(store, id)), ...add], opts);

export const revokeModes = async (store, id, take, opts) =>
  setModes(
    store,
    id,
    take === null
      ? []
      : (await readModes(store, id)).filter((v) => !take.includes(v)),
    opts,
  );

// Every flagged account still there: [{ id, modes }]
export async function listModes(store) {
  const out = [];
  for (const row of await store.query(MODES_PK)) {
    const id = row.sk.slice("acct#".length);
    const modes = await readModes(store, id);
    if (modes.length) out.push({ id, modes });
  }
  return out;
}
