// A player's Backyard (Jamie, 2026-12-27; API.md "Backyards"): the lasting pitch every
// player has, named after them. A friend who comes to play comes to it. It is made the
// first time a client that knows Backyards asks for the player's own, once they have a
// player card, and never fades. It is on the list of pitches while its player is in the
// game, unless they hide it.
//
//   acct#<id> / backyard      { code, name, at }: which pitch it is, and the name it has
//   pitch#<code> / place      as any pitch's, with `backyard: true` and `seen`, when its
//                             player was last in the game. Hidden is `mode: "invite"`
//   pitch#<code> / watcher#   its player's, so they are told when somebody comes
//   list#open / pitch#<code>  while it is listed, with an `exp`: it goes by itself
//
// It has no `made#` row: it is not one of the pitches the player made.
import { openGate } from "./social-writes.ts";
import type { AccountsStore, PlaceRow } from "./types.ts";

export const BACKYARD_LIMITS = Object.freeze({
  // on the list this long after its player was last in the game. A client in front asks
  // for Home or the list more often than this
  openMs: 10 * 60 * 1000,
  touchMs: 2 * 60 * 1000, // `seen` is written again after this
});

export const BACKYARD_SK = "backyard";

// Whether a Backyard's player is in the game, so that it is open to anyone.
export const backyardOpen = (
  row: { backyard?: boolean; mode?: string; seen?: number | null },
  now: number,
  openMs = BACKYARD_LIMITS.openMs,
) =>
  row.backyard === true &&
  row.mode === "open" &&
  Number.isSafeInteger(row.seen) &&
  now < row.seen! + openMs;

// Whether a pitch is a Backyard its player hides, asked by anyone but them: it is on none
// of their lists and tells them nothing, though they played there or follow it. A link
// still opens it.
export const hiddenFrom = (
  place: Record<string, any> | null,
  id: string | null,
) => place?.backyard === true && place.mode === "invite" && place.maker !== id;

export function createBackyards({
  store,
  now,
  scene,
  freshCode,
  tagged,
  indexed,
  did,
  limits = BACKYARD_LIMITS,
}: {
  store: AccountsStore;
  now: () => number;
  scene: string; // what a new pitch opens on
  freshCode: () => Promise<string>;
  // gives the pitch its tag and answers it
  tagged: (code: string, row: PlaceRow) => Promise<string | null>;
  // its row on the list brought in line
  indexed: (code: string, row: PlaceRow) => Promise<unknown>;
  did: (name: string, facts: Record<string, any>) => void;
  limits?: typeof BACKYARD_LIMITS;
}) {
  type Yard = { code: string; row: PlaceRow };

  async function read(id: string): Promise<(Yard & { name: string }) | null> {
    const kept = await store.get(`acct#${id}`, BACKYARD_SK);
    if (!kept) return null;
    const row = (await store.get(
      `pitch#${kept.code}`,
      "place",
    )) as PlaceRow | null;
    return row ? { code: kept.code, row, name: kept.name } : null;
  }

  async function make(id: string, name: string): Promise<Yard | null> {
    const code = await freshCode();
    const at = now();
    const row = {
      pk: `pitch#${code}`,
      sk: "place",
      backyard: true,
      name,
      scene,
      mode: "open",
      listed: false,
      town: null,
      point: null,
      area: null,
      made: at,
      games: 0,
      regulars: 0,
      last: null,
      changed: at,
      maker: id,
    } as PlaceRow;
    const done = await store.atomic([
      openGate(id),
      {
        put: { pk: `acct#${id}`, sk: BACKYARD_SK, code, name, at },
        absent: true,
      },
      { put: row, absent: true },
      { put: { pk: `pitch#${code}`, sk: `watcher#${id}`, at } },
    ]);
    // another of the player's devices made it at the same moment, or the account closed
    if (!done) return read(id);
    const tag = await tagged(code, row);
    if (tag) row.tag = tag;
    did("backyard-make", {});
    return { code, row };
  }

  // The player's Backyard under the name on their card now, made when there is none.
  async function of(id: string, name: string): Promise<Yard | null> {
    const had = await read(id);
    if (!had) return make(id, name);
    if (had.name === name && had.row.name === name) return had;
    const done = await store.atomic([
      openGate(id),
      { pk: `acct#${id}`, sk: BACKYARD_SK, present: true, set: { name } },
      {
        pk: `pitch#${had.code}`,
        sk: "place",
        equals: { maker: id },
        set: { name, changed: now() },
      },
    ]);
    if (!done) return had;
    const row = { ...had.row, name };
    await indexed(had.code, row);
    return { code: had.code, row };
  }

  // The player is in the game: their Backyard is open, or stays hidden.
  async function here(id: string, name: string): Promise<Yard | null> {
    const yard = await of(id, name);
    const t = now();
    if (!yard || yard.row.mode !== "open") return yard;
    if (t < (yard.row.seen ?? -Infinity) + limits.touchMs) return yard;
    const done = await store.edit(
      `pitch#${yard.code}`,
      "place",
      { set: { seen: t } },
      { equals: { maker: id, mode: "open" } },
    );
    if (!done) return yard;
    const row = { ...yard.row, seen: t };
    await indexed(yard.code, row);
    return { code: yard.code, row };
  }

  // The player signed out: off the list at once.
  async function left(id: string) {
    const kept = await store.get(`acct#${id}`, BACKYARD_SK);
    if (!kept) return;
    await store.edit(
      `pitch#${kept.code}`,
      "place",
      { unset: ["seen"] },
      { equals: { maker: id } },
    );
    await store.del("list#open", `pitch#${kept.code}`);
  }

  // Hidden: on no list, and only who has its link comes. Shown again: open once more.
  async function hide(id: string, name: string, hidden: boolean) {
    const yard = await of(id, name);
    if (!yard) return null;
    const t = now();
    const done = await store.edit(
      `pitch#${yard.code}`,
      "place",
      hidden
        ? { set: { mode: "invite", changed: t }, unset: ["seen"] }
        : { set: { mode: "open", changed: t, seen: t } },
      { equals: { maker: id } },
    );
    if (!done) return yard;
    const row = { ...yard.row, mode: hidden ? "invite" : "open" };
    if (hidden) delete row.seen;
    else row.seen = t;
    await indexed(yard.code, row);
    did("backyard-hide", { hidden });
    return { code: yard.code, row };
  }

  // The account goes: the pitch keeps its games for those who played there, and no name.
  async function remove(id: string, code: string) {
    await store.edit(
      `pitch#${code}`,
      "place",
      {
        set: { name: null, mode: "invite", unlisted: true, faded: now() },
        unset: ["maker", "seen"],
      },
      { equals: { maker: id } },
    );
    await store.del(`pitch#${code}`, `watcher#${id}`);
    await store.del("list#open", `pitch#${code}`);
  }

  return { here, hide, left, of, read, remove };
}
