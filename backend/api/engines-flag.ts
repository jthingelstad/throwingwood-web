// Which engines on trial an account may play against bots (API.md "Engines on trial";
// docs/ENGINES.md "An engine on trial"). The list is the account's own row, `acct#<id>` /
// `engines`, `{ engines: ["4.4"], at }`, and one index row an account, `engines` /
// `acct#<id>`, so the operator can list them without a scan. Only the operator's
// `./tw engines` writes either (the workstream's tools/services/support.mjs); no call of
// the api does. Deleting the account takes both rows with the rest.
//
// Who was given one is in the table alone, never in this public repository.
import { compareMinor, majorMinor } from "../../src/engine/registry.ts";
import { openGate } from "./social-writes.ts";
import type { AccountsStore } from "./types.ts";

export const ENGINES_SK = "engines";
export const ENGINES_MAX = 8;
const ENGINES_PK = "engines";
export const enginesIndex = (id: string) => ({
  pk: ENGINES_PK,
  sk: `acct#${id}`,
});

const isMinor = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 8 && majorMinor(v) === v;

// A list of major.minors, newest first and each once, or null for none
export function enginesOf(list: unknown): string[] | null {
  if (!Array.isArray(list)) return null;
  const own = [...new Set(list.filter(isMinor))].sort(compareMinor).reverse();
  return own.length ? own : null;
}

export async function readEngines(store: AccountsStore, id: string) {
  return enginesOf((await store.get(`acct#${id}`, ENGINES_SK))?.engines) ?? [];
}

// Set an account's engines to `next` (empty takes them away), in one write with its index
// row and the account's open gate (a closing account is left alone).
// Answers { ok, before, after } or { ok: false, why }.
export async function setEngines(
  store: AccountsStore,
  id: string,
  next: string[],
  { now = Date.now }: { now?: () => number } = {},
) {
  if (!Array.isArray(next) || !next.every(isMinor) || next.length > ENGINES_MAX)
    return { ok: false, why: `Up to ${ENGINES_MAX} engines, each like 4.4.` };
  const pk = `acct#${id}`;
  const before = await readEngines(store, id);
  const after = enginesOf(next) ?? [];
  const at = now();
  const ops: any[] = after.length
    ? [
        { put: { pk, sk: ENGINES_SK, engines: after, at } },
        { put: { ...enginesIndex(id), at } },
      ]
    : [
        { pk, sk: ENGINES_SK, remove: true },
        { ...enginesIndex(id), remove: true },
      ];
  if (!(await store.atomic([openGate(id), ...ops])))
    return { ok: false, why: "Account unavailable or closing." };
  return { ok: true, before, after };
}

// Every account given one, still there: [{ id, engines }]
export async function listEngines(store: AccountsStore) {
  const out: { id: string; engines: string[] }[] = [];
  for (const row of await store.query(ENGINES_PK)) {
    const id = row.sk.slice("acct#".length);
    const engines = await readEngines(store, id);
    if (engines.length) out.push({ id, engines });
  }
  return out;
}
