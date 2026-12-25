// LobbyDO: one object (named "open") holding the open games list. Pitches report their
// own entries over RPC (the core's `listing` effect); the Worker reads the list for
// GET /open. The rules are ./lobby.ts.
import { DurableObject } from "cloudflare:workers";
import { listing, live, playing, report } from "./lobby.ts";
import type { DurableObjectState, Env, LobbyRow, Report } from "../types.ts";

export class LobbyDO extends DurableObject {
  declare sql: any;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS open (pitch TEXT PRIMARY KEY, at INTEGER NOT NULL, seq INTEGER NOT NULL, exp INTEGER NOT NULL, entry TEXT)",
    );
  }

  purge(now: number) {
    this.sql.exec("DELETE FROM open WHERE exp <= ?", now);
  }

  rows() {
    return this.sql
      .exec("SELECT pitch, at, seq, exp, entry FROM open")
      .toArray()
      .map((r: any): LobbyRow => ({
        ...r,
        entry: r.entry ? JSON.parse(r.entry) : null,
      }));
  }

  // From a pitch: { pitch, entry | null, at, seq }. `now` is for the tests.
  report(msg: Report, now = Date.now()) {
    this.purge(now);
    const sql = this.sql;
    const store = {
      get(pitch: string) {
        const r = sql
          .exec("SELECT at, seq FROM open WHERE pitch = ?", pitch)
          .toArray()[0];
        return r ?? undefined;
      },
      set(pitch: string, row: LobbyRow) {
        sql.exec(
          "INSERT OR REPLACE INTO open (pitch, at, seq, exp, entry) VALUES (?, ?, ?, ?, ?)",
          pitch,
          row.at,
          row.seq,
          row.exp,
          row.entry ? JSON.stringify(row.entry) : null,
        );
      },
    };
    return report(store, msg, now);
  }

  list(now = Date.now()) {
    this.purge(now);
    return listing(this.rows(), now);
  }

  // GET /live (server 33): every pitch with someone on it, for the api (./lobby.ts live).
  live(now = Date.now()) {
    this.purge(now);
    return live(this.rows(), now);
  }

  // GET /open whole: `games` as list() gives it, and Playing now's sections that `opts`
  // asks for ({ houses: [{ level, pitches }] | null, playingNow }; ./lobby.ts playing).
  open(now = Date.now(), opts: Parameters<typeof playing>[2] = {}) {
    this.purge(now);
    const rows = this.rows();
    return { games: listing(rows, now), ...playing(rows, now, opts) };
  }
}
