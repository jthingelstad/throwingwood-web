// The api store in memory, for the tests and a local server: the same rules as
// dynamo-store.ts (backend/api/core.ts lists the methods), the same conditions, no AWS.
// `items` is the table, keyed "<pk>|<sk>", values as DynamoDB would hold them (snapshots
// and replays as text rather than gzipped).

import { gameKey, gameLine, halfKey, positionKey, withSnap } from "./push.ts";
import type { Caps, GameLine, Sides } from "./types.ts";

function replayOf(r: Record<string, any> | null) {
  if (!r || !r.v || !r.s || !r.z) return null;
  return {
    v: r.v,
    made: r.made,
    n: r.n,
    sealed: !!r.sealed,
    data: withSnap(r.z, r.s),
    cpu: r.cpu ?? null,
    level: r.level ?? null,
    checked: r.checked ?? null,
    accounts: r.accounts ?? null,
    badge: r.badge ?? null,
    // the emotes kept with the match, as served (API.md "Emotes"), or null
    emotes: r.emotes ?? null,
    exp: r.exp,
    // a game mode's match and when it started (API.md "Modes")
    ...(r.variant ? { variant: r.variant, started: r.started ?? null } : {}),
  };
}

export function memoryStore({
  now = Date.now,
}: { now?: (...args: any[]) => any } = {}) {
  const items = new Map<any, any>();
  const seconds = () => Math.floor(now() / 1000);
  const live = (x: Record<string, any> | undefined) =>
    x && x.exp > seconds() ? x : null;
  const get = (pk: string, sk: string) =>
    live(items.get(`${pk}|${sk}`)) ?? null;
  const put = (pk: string, sk: string, item: Record<string, any>) =>
    items.set(`${pk}|${sk}`, { ...item });
  const del = (pk: string, sk: string) => items.delete(`${pk}|${sk}`);
  const writes = { state: 0, replay: 0 };

  // the half item of match (made, n), one a match (push.ts halfKey): fields set
  // on it when `ok(item)`, or a fresh item when there is none; nothing when the replay
  // already holds this match or a later one. Then the replay made whole from it when
  // both halves are in (never over a later match, a sealed pitch or the same replay kept
  // later), and the half item dropped.
  function half(
    code: string,
    { made, n }: { made: number; n: number },
    fields: Record<string, any>,
    ok: (...args: any[]) => any,
  ) {
    const pk = `pitch#${code}`;
    const sk = halfKey({ made, n });
    // whole already: its own game item, the replay being this very match, or a
    // sealed pitch (a later match's replay does not cover it: dynamo-store.ts covered)
    const own = get(pk, gameKey(n));
    const covering = get(pk, "replay");
    if (
      (own && own.made >= made) ||
      (covering &&
        (covering.sealed || (covering.made === made && covering.n === n)))
    )
      return false;
    const had = get(pk, sk);
    let wrote = false;
    if (had) {
      if (ok(had)) {
        put(pk, sk, { ...had, ...fields });
        wrote = true;
      }
    } else {
      put(pk, sk, { made, n, ...fields });
      wrote = true;
    }
    if (wrote) writes.replay++;
    const h = get(pk, sk);
    if (h && h.v && h.z && h.s) {
      const r = get(pk, "replay");
      if (
        !r ||
        (!r.sealed &&
          (r.made < made ||
            (r.made === made && (r.n < n || (r.n === n && r.v < h.v)))))
      )
        put(pk, "replay", { ...h });
      const g = get(pk, gameKey(n));
      if (!g || g.made <= made) put(pk, gameKey(n), { ...h });
      const had = get(pk, "games");
      if (!had || had.made <= made) {
        const keep = had && had.made === made ? had.list : [];
        const line = gameLine({ n, v: h.v, snap: h.s, variant: h.variant });
        const list = [...keep.filter((x: GameLine) => x.n !== n), line].sort(
          (a, b) => a.n - b.n,
        );
        put(pk, "games", {
          made,
          list,
          c: (had?.c ?? 0) + 1,
          exp: Math.max(h.exp, had?.exp ?? 0),
        });
      }
      del(pk, sk);
    }
    return wrote;
  }

  return {
    items,
    writes,
    async putOpen(
      code: string,
      {
        made,
        host,
        maker = null,
        variant = null,
        exp,
      }: {
        made: number;
        host: string | null;
        maker?: string | null;
        variant?: any;
        exp: number;
      },
    ) {
      const had = get(`pitch#${code}`, "open");
      if (had && had.made >= made) return false;
      put(`pitch#${code}`, "open", {
        made,
        host,
        ...(maker ? { maker } : {}),
        ...(variant ? { variant } : {}),
        exp,
      });
      return true;
    },
    async getOpen(code: string) {
      const o = get(`pitch#${code}`, "open");
      return o ? { ...o } : null;
    },
    async getState(code: string) {
      const s = get(`pitch#${code}`, "state");
      return s ? { ...s } : null;
    },
    async putState(code: string, state: Record<string, any>, prevRev: number) {
      const had = get(`pitch#${code}`, "state");
      if ((had?.rev ?? 0) !== prevRev) return false;
      put(`pitch#${code}`, "state", state);
      writes.state++;
      return true;
    },
    async putPosition(
      code: string,
      {
        made,
        n,
        seq,
        snap,
        exp,
      }: { made: number; n: number; seq: number; snap: string; exp: number },
    ) {
      put(`pitch#${code}`, positionKey({ made, n, seq }), { snap, exp });
    },
    async getPositions(
      code: string,
      { made, n, seqs }: { made: number; n: number; seqs: number[] },
    ) {
      return seqs.flatMap((seq: number) => {
        const x = get(`pitch#${code}`, positionKey({ made, n, seq }));
        return x ? [[seq, x.snap]] : [];
      });
    },
    async putFinal(
      code: string,
      {
        made,
        n,
        snap,
        exp,
      }: { made: number; n: number; snap: string; exp: number },
    ) {
      return half(
        code,
        { made, n },
        { s: snap, exp },
        (had: Record<string, any>) => !had.s,
      );
    },
    async putKept(
      code: string,
      {
        made,
        n,
        v,
        data,
        hash = null,
        cpu,
        level,
        accounts = null,
        badge = null,
        emotes = null,
        social = false,
        variant = null,
        started = null,
        exp,
      }: {
        made: number;
        n: number;
        v: number;
        data: string;
        hash?: string | null;
        cpu: string | null;
        level: string | null;
        accounts?: Sides<(string | null)[]> | null;
        badge?: {
          beta?: Sides<boolean[]>;
          host?: string;
          seats?: Sides<(string | null)[]>;
          series?: { games: Record<string, any>[]; of: number };
        } | null;
        emotes?: string | null;
        social?: boolean;
        variant?: string | null;
        started?: number | null;
        exp: number;
      },
    ) {
      return half(
        code,
        { made, n },
        {
          v,
          z: data,
          hash,
          cpu,
          level,
          ...(accounts ? { accounts } : {}),
          ...(badge ? { badge } : {}),
          ...(emotes ? { emotes } : {}),
          ...(social ? { social: true } : {}),
          ...(variant ? { variant, started } : {}),
          exp,
        },
        (had: Record<string, any>) => !(had.v >= v),
      );
    },
    // Only resume a duplicate that used transactional social writes. Older
    // keeps have no receipts and must never be counted again.
    async resumeSocial(
      code: string,
      {
        made,
        n,
        v,
        hash,
      }: { made: number; n: number; v: number; hash: string },
    ) {
      const pk = `pitch#${code}`;
      const row =
        (await get(pk, halfKey({ made, n }))) ?? (await get(pk, gameKey(n)));
      return (
        row?.social === true &&
        row.made === made &&
        row.v === v &&
        row.hash === hash
      );
    },
    async getReplay(code: string) {
      return replayOf(get(`pitch#${code}`, "replay"));
    },
    async getGames(code: string) {
      return get(`pitch#${code}`, "games")?.list ?? [];
    },
    async getGame(code: string, n: number) {
      const game = replayOf(get(`pitch#${code}`, gameKey(n)));
      if (game) return game;
      const last = replayOf(get(`pitch#${code}`, "replay"));
      return last?.n === n ? last : null;
    },
    // a verified result's verdict (dynamo-store.ts putChecked): on match (made, n)'s own
    // game item and the pitch's replay while they hold that very match (`v`), and on its
    // line in the pitch's list of games. "listed" when the line took it, "unlisted" when
    // the list of this `made` has no line for it yet, "gone" when the list is a later
    // pitch's or there is none
    // `old`: the mode's rules changed since (mode-games.ts OLD_RULES), so the match is
    // marked and asked about no more, and its line keeps the result it had
    async putChecked(
      code: string,
      {
        made,
        n,
        v,
        ok,
        old = false,
      }: { made: number; n: number; v: number; ok: boolean; old?: boolean },
    ) {
      const pk = `pitch#${code}`;
      const checked = { v, ok, ...(old ? { old: true } : {}) };
      for (const sk of [gameKey(n), "replay"]) {
        const it = get(pk, sk);
        if (it && it.made === made && it.n === n && it.v === v)
          put(pk, sk, { ...it, checked });
      }
      if (old) return "listed";
      const games = get(pk, "games");
      if (!games || games.made !== made) return "gone";
      const line = games.list.find((x: GameLine) => x.n === n && x.v === v);
      if (!line) return "unlisted";
      put(pk, "games", {
        ...games,
        list: games.list.map((x: GameLine) =>
          x === line ? { ...x, checked: ok } : x,
        ),
        c: (games.c ?? 0) + 1,
      });
      return "listed";
    },

    async getShare(hash: string) {
      const s = get(`share#${hash}`, "share");
      return s ? { code: s.code, exp: s.exp } : null;
    },
    async keepShare(
      hash: string,
      code: string,
      {
        state,
        replay,
      }: {
        state: Record<string, any>;
        replay: {
          cpu?: string | null;
          data: string;
          exp: number;
          hash?: string | null;
          level?: string | null;
          made: number;
          n: number;
          snap: string;
          v: number;
        };
      },
      { stale = null }: { stale?: any } = {},
    ) {
      const pk = `pitch#${code}`;
      const key = get(`share#${hash}`, "share");
      if (get(pk, "state") || get(pk, "replay")) return false;
      if (key && key.code !== stale) return false;
      put(pk, "state", state);
      put(pk, "replay", {
        made: replay.made,
        n: replay.n,
        v: replay.v,
        z: replay.data,
        s: replay.snap,
        hash: replay.hash ?? null,
        cpu: replay.cpu,
        level: replay.level,
        sealed: true,
        exp: replay.exp,
      });
      put(`share#${hash}`, "share", { code, exp: state.exp });
      return true;
    },
    async countShare(day: string, cap: number, exp: number) {
      return count(`shares#${day}`, cap, exp);
    },
    async countPushes(day: string, caps: Caps, exp: number) {
      return countBytes(`games#${day}|pushes`, caps, exp);
    },
    async countErrors(day: string, caps: Caps, exp: number) {
      return countBytes(`reports#${day}|errors`, caps, exp);
    },
    async countGameShare(day: string, who: string, caps: Caps, exp: number) {
      return countBytes(`games#${day}|share#${who}`, caps, exp);
    },
    async returnGameShare(day: string, who: string, bytes: number) {
      const row = items.get(`games#${day}|share#${who}`);
      if (row)
        items.set(`games#${day}|share#${who}`, {
          ...row,
          n: row.n - 1,
          b: row.b - bytes,
        });
    },
    async countRecord(kind: string, day: string, caps: Caps, exp: number) {
      return countBytes(`${kind}s#${day}|count`, caps, exp);
    },
  };

  function countBytes(
    k: string,
    {
      cap,
      bytesCap,
      bytes,
    }: { cap: number | null; bytesCap: number | null; bytes: number },
    exp: number,
  ) {
    const had = items.get(k);
    const n = had?.n ?? 0;
    const b = had?.b ?? 0;
    if (bytesCap != null && bytes > bytesCap) return false;
    if (had && cap != null && n >= cap) return false;
    if (had && bytesCap != null && b > bytesCap - bytes) return false;
    items.set(k, { n: n + 1, b: b + bytes, exp });
    return true;
  }

  function count(pk: string, cap: number, exp: number) {
    const had = items.get(`${pk}|count`);
    if ((had?.n ?? 0) >= cap) return false;
    items.set(`${pk}|count`, { n: (had?.n ?? 0) + 1, exp });
    return true;
  }
}
