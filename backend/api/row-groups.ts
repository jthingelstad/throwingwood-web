// Independent sort-key ranges, with bounded parallelism for loading related rows.

import type { AccountsStore } from "./types.ts";

export async function groups(
  store: AccountsStore,
  pk: string,
  ...prefixes: string[]
) {
  return (
    await Promise.all(prefixes.map((prefix) => store.query(pk, prefix)))
  ).flat();
}

export async function batches(
  rows: any[],
  load: (...args: any[]) => any,
  size = 12,
) {
  const out: any[] = [];
  for (let i = 0; i < rows.length; i += size)
    out.push(...(await Promise.all(rows.slice(i, i + size).map(load))));
  return out;
}
