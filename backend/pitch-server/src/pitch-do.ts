// PitchDO: one Durable Object per pitch, named by its code. It owns the sockets, the
// SQLite storage and the alarm, and drives the pure pitch core (../core.ts), carrying
// out every effect the core returns in the order given (PROTOCOL.md section 10).
//
// Nothing lives only in memory. After every wake (hibernation, eviction, a deploy) the
// constructor rebuilds the core's state from SQLite and the sockets' attachments with
// rebuildPitch, inside blockConcurrencyWhile, before any event is delivered.
//
// Commit order and output gates. A Durable Object holds back every outgoing message
// (WebSocket frames, fetch, RPC) sent while a storage write is still being made durable,
// and releases them once it is. Messages sent before the write was issued go at once.
// The core already orders the effects for its `commitOrder`, so applying them in order,
// synchronously, gives each order exactly:
//
//   relay-first: the `send` effects come before the `persist`. The frames
//     leave on ws.send() before the SQL write exists, so no gate holds them; the write
//     follows in the same synchronous turn. If the object dies between the two, the
//     action was shown and not kept: the next action's `seq` or the hash check catches
//     it and the clients resync (tests/pitch-server). (A write still in flight from an
//     earlier event can hold these frames too; the gate is per object, not per write.)
//   write-first (the default): the `persist` comes first. Every frame sent after it is held by the
//     output gate until SQLite has confirmed the write, so nobody sees an action that
//     could be lost.
//
// `push`, `listing` and `alarm` always come last, after the persist, so the AWS request
// and the lobby call are held until the change they report is durable.
import { DurableObject } from "cloudflare:workers";
import {
  PITCH_CODE,
  cleanRecord,
  memberKey,
  playerOn,
  rebuildPitch,
  step,
} from "../core.ts";
import { effectRunner } from "../effects.ts";
import { games } from "./engine.ts";
import { houseLevel, houseNext, playingNowOn } from "./house.ts";
import { allowed, placeHash } from "./http.ts";
import { caught, say, short } from "./log.ts";
import {
  PUSH,
  pushRequest,
  lastsUntilTaken,
  refusedForGood,
  retryAfterMs,
  retryDelay,
  sealPush,
} from "./push.ts";
import type {
  Fields,
  Persisted,
  DurableObjectState,
  Effect,
  EffectOf,
  Env,
  EnvName,
  PitchEvent,
  PitchState,
  Socket,
  Stored,
  Untimed,
  Waking,
} from "../types.ts";

// Six small records as JSON (pitch, doc, members, match, head, tally), the current
// match's action log and the emotes kept with it, and the outbox of pushes AWS has not
// confirmed, with their retry state.
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS records (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS acts (n INTEGER NOT NULL, seq INTEGER NOT NULL, rec TEXT NOT NULL, PRIMARY KEY (n, seq)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS emotes (n INTEGER NOT NULL, i INTEGER NOT NULL, rec TEXT NOT NULL, PRIMARY KEY (n, i)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS outbox (k TEXT PRIMARY KEY, topic TEXT NOT NULL, body TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0)",
];
const RECORDS: readonly (keyof Persisted)[] = [
  "pitch",
  "doc",
  "members",
  "match",
  "head",
  "tally",
];

// The core's limits the owner may set from the environment (README.md "Configuration"),
// each a positive integer; anything else keeps the core's default.
const LIMIT_VARS = {
  OBSERVERS_MAX: "observers",
  ACTS_MAX: "actsMax",
  ACTS_PER_MINUTE: "actsPerMinute",
  ACTS_BURST: "actsBurst",
  STARTS_PER_HOUR: "startsPerHour",
  STARTS_BURST: "startsBurst",
  PUSHES_PER_DAY: "pushesPerDay",
  PUSH_BYTES_PER_DAY: "pushBytesPerDay",
};

// The object's own limits, from the environment the same way.
export const OBJECT = Object.freeze({
  socketsMax: 64, // SOCKETS_MAX: open sockets on one pitch (36 members, and room)
  unjoinedMs: 5000, // a socket that has not joined in this long may make way for one
  listingGapMs: 1000, // LISTING_GAP_MS: reports to the lobby, at most one in this long
  watchGapMs: 60_000, // WATCH_GAP_MS: `lobby` pushes to the api, at most one in this long
  // The pitch's record (PROTOCOL.md "The pitch record"): read from the api when a
  // connection comes to a pitch no player is on, at most once in this long, and given
  // up after recordWaitMs. An unanswered first read is retried after a short pause.
  recordGapMs: 30_000,
  recordRetryMs: 3_000,
  recordWaitMs: 3000,
});

const positive = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
export const objectLimit = (env: Env, name: EnvName, fallback: number) =>
  positive(env?.[name]) ?? fallback;

// The owner's open calls, from the Worker's environment (README.md "Configuration").
export function pitchOptions(env: Env, code: string) {
  // the matches the server plays itself (docs/SERVER-GAMES.md)
  const o: Record<string, any> = { games };
  const wf = env.DEV_WRITE_FIRST_PREFIX;
  if (wf && code.startsWith(wf)) o.commitOrder = "write-first";
  else if (env.COMMIT_ORDER) o.commitOrder = env.COMMIT_ORDER;
  if (env.UNKNOWN_PITCH) o.unknownPitch = env.UNKNOWN_PITCH;
  // the key player cards are checked with (PROTOCOL.md section 3b): the pitches
  // stack's `throwing-wood/card-key`; unset, every card joins as a guest (`why: "off"`)
  if (typeof env.CARD_KEY === "string" && env.CARD_KEY)
    o.cardKey = env.CARD_KEY;
  // one of the house pitches, only while HOUSE_PITCHES is "on" (PROTOCOL.md "House
  // pitches"); and Playing now's games under way reported, only while PLAYING_NOW is
  // (any copy of one, with the copy a newcomer turned away from it tries next)
  o.house = houseLevel(env, code);
  o.houseNext = houseNext(env, code);
  o.playingNow = playingNowOn(env);
  // Watch a pitch's lobby pushes only when exactly "on" (PROTOCOL.md "Watch a pitch"),
  // or, locally, for a code starting with DEV_WATCH_PREFIX
  // a card's city in revision 3 member views only when exactly "on" (PROTOCOL.md 3b)
  o.cardCity = env.CARD_CITY === "on";
  // the PIN, only when exactly "on" (PROTOCOL.md section 4c)
  o.pin = env.PITCH_PIN === "on";
  const wa = env.DEV_WATCH_PREFIX;
  o.watchPush = env.WATCH_PUSH === "on" || Boolean(wa && code.startsWith(wa));
  const limits: Record<string, any> = {};
  for (const [v, k] of Object.entries(LIMIT_VARS)) {
    const n = positive(env[v as EnvName]);
    if (n !== null) limits[k] = n;
  }
  if (Object.keys(limits).length) o.limits = limits;
  return o;
}

// How near a served match's deadline is for a timer to ring for it, ms.
const SOON_MS = 6000;
// How long after its rows could not be read a pitch with nobody on is tried again, ms.
const REBUILD_AGAIN_MS = 30_000;
// How long after the alarm could not be set it is tried again, ms.
const ALARM_AGAIN_MS = 1000;

const ALPHA = "abcdefghijklmnopqrstuvwxyz0123456789";
const newConn = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (b) => ALPHA[b % 36],
  ).join("");

// A close code the runtime lets a server send back.
const replyCode = (code: number) =>
  Number.isInteger(code) &&
  ((code >= 3000 && code < 5000) ||
    (code >= 1000 && code < 1015 && ![1004, 1005, 1006].includes(code)))
    ? code
    : 1000;

export class PitchDO extends DurableObject {
  declare sql: DurableObjectState["storage"]["sql"];
  declare clock: () => number;
  declare state: PitchState | null;
  declare code: string | null;
  declare made: number | null;
  declare sockets: Map<string, Socket>;
  declare retry: Map<string, { tries: number; due: number }>;
  declare inflight: Set<string>;
  declare coreAlarm: number | null;
  declare alarmSet: number | null;
  declare listSeq: number;
  declare listPending: EffectOf<"listing"> | null;
  declare soon: ReturnType<typeof setTimeout> | null;
  declare soonAt: number | null;
  declare listTimer: ReturnType<typeof setTimeout> | null;
  declare listLast: number;
  declare listSent: number;
  declare lobbyPending: EffectOf<"lobby"> | null;
  declare lobbyTimer: ReturnType<typeof setTimeout> | null;
  declare lobbyLast: number;
  declare lobbySent: number;
  declare wiping: Promise<void> | null;
  declare recordTried: number;
  declare recordReading: Promise<void> | null;
  declare recordAgain: boolean;
  declare bornAt: number;
  declare woke: { stored: boolean; sockets: number };
  declare ctx: DurableObjectState;
  declare env: Env;
  declare runEffects: ReturnType<typeof effectRunner> | undefined;
  declare listDone: (() => void) | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.clock = () => Date.now(); // the tests move it to reach the idle wipe
    this.state = null; // the core's, opaque; null until the code is known
    this.code = null;
    this.made = null; // the pitch's `made`, to match push confirmations to this life
    this.sockets = new Map(); // conn -> WebSocket
    this.retry = new Map(); // push k -> { tries, due }: pushes that failed
    this.inflight = new Set(); // push k being sent now
    this.coreAlarm = null; // what the core asked for
    this.alarmSet = null; // what is scheduled
    this.soon = null; // the timer beside it (syncSoon)
    this.soonAt = null;
    this.listSeq = 0;
    this.listPending = null; // the newest listing waiting for its turn
    this.listTimer = null;
    this.listLast = -Infinity; // when the last report went
    this.listSent = 0; // reports sent (the tests)
    this.lobbyPending = null; // the newest `lobby` waiting for its turn
    this.lobbyTimer = null;
    this.lobbyLast = -Infinity; // when the last `lobby` push went
    this.lobbySent = 0; // `lobby` pushes sent (the tests)
    this.wiping = null;
    this.recordTried = -Infinity;
    this.recordReading = null; // when the record was last asked for
    this.recordAgain = false; // a player asked while a read was in flight
    this.bornAt = Date.now();
    this.woke = { stored: false, sockets: 0 };
    // A literal "ping" is answered "pong" by the runtime without waking the object.
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
    ctx.blockConcurrencyWhile(() => caught(env, "wake", {}, () => this.wake()));
  }

  schema() {
    for (const q of SCHEMA) this.sql.exec(q);
  }

  async wake() {
    this.schema();
    this.alarmSet = (await this.ctx.storage.getAlarm()) ?? null;
    const stored = this.readStored();
    const conns: any[] = [];
    let code = stored.pitch?.code ?? null;
    for (const ws of this.ctx.getWebSockets()) {
      const at = ws.deserializeAttachment();
      if (!at?.conn) continue;
      this.sockets.set(at.conn, ws);
      code ??= at.code ?? null;
      conns.push({
        conn: at.conn,
        member: at.member ?? null,
        role: at.role ?? null,
        rev: at.rev ?? 1,
        addr: at.addr ?? null,
        emotes: at.emotes === true,
        pings: at.pings ?? null,
        heard: this.pinged(ws) ?? at.at,
      });
    }
    this.woke = { stored: Boolean(stored.pitch), sockets: conns.length };
    // A pitch nobody has used and nobody is on: built on its first connection.
    if (code) this.build(code, stored, conns);
  }

  // When the runtime last answered this socket's `ping`, or null.
  pinged(ws: Socket) {
    return this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? null;
  }

  readStored() {
    const out: Record<string, any> = {};
    for (const r of this.sql.exec<Fields>("SELECT k, v FROM records"))
      out[r.k] = JSON.parse(r.v);
    if (!out.pitch) return {};
    out.acts = this.sql
      .exec<Fields>("SELECT rec FROM acts ORDER BY n, seq")
      .toArray()
      .map((r) => JSON.parse(r.rec));
    out.emotes = this.sql
      .exec<Fields>("SELECT rec FROM emotes ORDER BY n, i")
      .toArray()
      .map((r) => JSON.parse(r.rec));
    out.outbox = [];
    for (const r of this.sql.exec<Fields>(
      "SELECT k, topic, body, tries, due FROM outbox ORDER BY rowid",
    )) {
      out.outbox.push({ k: r.k, topic: r.topic, body: JSON.parse(r.body) });
      if (r.tries > 0 || r.due > 0)
        this.retry.set(r.k, { tries: r.tries, due: r.due });
    }
    return out;
  }

  build(code: string, stored: Stored, conns: Waking[]) {
    this.code = code;
    this.made = stored.pitch?.made ?? null;
    this.coreAlarm = stored.pitch?.alarmAt ?? null;
    const r = rebuildPitch({
      code,
      stored: stored.pitch ? stored : null,
      conns,
      now: this.clock(),
      options: pitchOptions(this.env, code),
      // The real alarm. It is the earlier of the core's and a push retry's, so when a
      // retry is pending the core sees a difference and asks again; syncAlarm then
      // finds nothing to change.
      alarm: this.alarmSet,
    });
    this.state = r.state;
    try {
      this.apply(r.effects);
    } catch (err) {
      // what fell due meanwhile was not kept: nobody may join a pitch that has it
      this.state = null;
      throw err;
    }
  }

  // ---------- events ----------
  //
  // Each entry the runtime calls writes an `exception` line for an error nothing else
  // caught, and throws it again (log.ts `caught`).

  // (`any`: the runtime's Request and Response are not the browser's, which
  // types/workers.d.ts keeps)
  fetch(request: any): any {
    return this.caught("fetch", () => this.onFetch(request));
  }

  webSocketMessage(ws: Socket, message: string | ArrayBuffer) {
    return this.caught("message", () => this.onMessage(ws, message));
  }

  webSocketClose(ws: Socket, code: number, reason: string) {
    return this.caught("close", () => this.onClose(ws, code, reason));
  }

  webSocketError(ws: Socket) {
    return this.caught("socket-error", () => this.gone(ws));
  }

  alarm() {
    return this.caught("alarm", () => this.onAlarm());
  }

  caught<T>(where: string, run: () => T | Promise<T>) {
    return caught(this.env, where, { pitch: this.code ?? null }, run);
  }

  async onFetch(request: Request) {
    if (this.wiping) await this.wiping;
    const url = new URL(request.url);
    const code = url.searchParams.get("pitch") ?? "";
    if (!PITCH_CODE.test(code))
      return new Response("bad pitch", { status: 400 });
    if (url.pathname === "/dev") return this.dev(request, url, code);
    // a device no longer in use (server 42, PROTOCOL.md section 5 "release"), from the
    // Worker once it checked the api's signature; a pitch nobody has used has no one to
    // tell
    if (url.pathname === "/release") {
      const r = await request.json().catch(() => null);
      if (this.state && r)
        this.handle({ type: "release", acct: r.acct, d: r.d, u: r.u });
      return new Response(null, { status: 204 });
    }
    if (!this.state) this.build(code, this.readStored(), []);
    // the place it comes from, as this pitch names it (never the address itself);
    // worked out before the room is counted, so nothing awaits between the count and
    // the accept (concurrent upgrades would otherwise all pass room())
    const addr = await placeHash(request, this.env.PUSH_SECRET, code);
    // counted before the record is read: an address over its new pitches is refused
    // without a read of the api for each code it tries
    const over = await this.makes(request);
    if (over) return over;
    await this.readRecord(code);
    // A successful null answer also stamps recordAt (a legacy pitch). Local
    // development without a record service and the three houses need no read.
    if (
      this.env.PUSH_URL &&
      !this.state!.opts.house &&
      this.state!.recordAt === null
    )
      return new Response("Pitch settings unavailable", {
        status: 503,
        headers: { "Retry-After": String(OBJECT.recordRetryMs / 1000) },
      });
    const refused = this.room();
    if (refused) return refused;
    const [client, server] = Object.values(new WebSocketPair());
    const conn = newConn();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      conn,
      member: null,
      role: null,
      code,
      at: this.clock(),
      addr,
    });
    this.sockets.set(conn, server);
    say(this.env, "join", { pitch: code, sockets: this.sockets.size });
    return new Response(null, { status: 101, webSocket: client });
  }

  // A connection to a pitch nobody has made yet may make it: at most PITCHES_LIMIT's
  // pitches a minute from one address (the Worker's rate limiting binding, keyed by
  // CF-Connecting-IP). No binding or no address (local, tests): let through. Refused
  // with 429 before the upgrade: the clients reconnect with backoff, as after a drop.
  // A pitch with no player connected counts the same way, so that a refusal here does
  // not tell a code nobody has used from a pitch nobody is playing (PROTOCOL.md "Who
  // may watch").
  async makes(request: Request) {
    if (this.made !== null && this.state && playerOn(this.state)) return null;
    if (!(await allowed(this.env.PITCHES_LIMIT, request))) {
      say(this.env, "refused", { status: 429, why: "pitches" });
      return new Response("too many new pitches", { status: 429 });
    }
    return null;
  }

  // The pitch's record, read from the api (a signed `record` push it answers: API.md
  // "Pushes") when a connection comes to a pitch no player is on, at most once in
  // recordGapMs, and handed to the core. No answer in recordWaitMs, or a refusal: the
  // pitch keeps a known answer. Without one the upgrade waits for a retry.
  // Every connection waits for a read in flight (two at once at an empty pitch must not
  // let the second join before a faded record or its PIN is known); a new read only
  // once the gap since the last has passed.
  // `asked` (a player's `record` frame, server 32: the owner changed the scene): read
  // even with players on and inside the gap (the core's budget bounds the asks); one
  // asked while a read is in flight reads again after it, as that read may have left
  // before the change.
  async readRecord(code: string, { asked = false }: { asked?: boolean } = {}) {
    if (this.recordReading) {
      if (asked) this.recordAgain = true;
      return this.recordReading;
    }
    if (!this.pushConfigured() || !this.state) return;
    if (this.state.opts.house) return;
    const now = this.clock();
    if (!asked) {
      const known = this.state.recordAt !== null;
      if (known && playerOn(this.state)) return;
      const last = Math.max(this.state.recordAt ?? -Infinity, this.recordTried);
      if (now - last < (known ? OBJECT.recordGapMs : OBJECT.recordRetryMs))
        return;
    }
    this.recordTried = now;
    this.recordReading = this.fetchRecord(code, now).finally(() => {
      this.recordReading = null;
      if (this.recordAgain) {
        this.recordAgain = false;
        this.readRecord(code, { asked: true });
      }
    });
    return this.recordReading;
  }

  async fetchRecord(code: string, now: number) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), OBJECT.recordWaitMs);
    let record;
    try {
      const req = await pushRequest({
        url: this.env.PUSH_URL!,
        secret: this.env.PUSH_SECRET!,
        pitch: code,
        made: this.made ?? now,
        k: `record:${now}`,
        topic: "record",
        body: { pitch: code },
        sent: now,
      });
      const res = await fetch(req.url, { ...req.init, signal: abort.signal });
      const json = res.ok ? await res.json() : null;
      const pitch = json?.pitch;
      if (
        json?.ok === true &&
        (pitch === null ||
          (typeof pitch?.fixed === "boolean" &&
            typeof pitch.faded === "boolean" &&
            typeof pitch.quick === "boolean" &&
            (pitch.pin === null || cleanRecord(pitch)?.pin)))
      )
        record = pitch;
      if (!res.ok) await res.body?.cancel();
      if (record === undefined)
        say(this.env, "record-failed", { pitch: code, status: res.status });
    } catch (err) {
      say(this.env, "record-failed", {
        pitch: code,
        status: 0,
        message: short(err),
      });
    } finally {
      clearTimeout(timer);
    }
    if (this.wiping) await this.wiping;
    if (record !== undefined && this.state)
      this.handle({ type: "record", record });
  }

  // Room for one more socket: at most SOCKETS_MAX, every member's and some to spare.
  // When full, the oldest socket that has not joined within unjoinedMs makes way;
  // without one, 503 before the upgrade (the clients reconnect with backoff).
  room() {
    const max = objectLimit(this.env, "SOCKETS_MAX", OBJECT.socketsMax);
    const all = this.ctx.getWebSockets();
    if (all.length < max) return null;
    const now = this.clock();
    let oldest: any = null;
    for (const ws of all) {
      const at = ws.deserializeAttachment();
      if (at?.member || now - (at?.at ?? 0) < OBJECT.unjoinedMs) continue;
      if (!oldest || (at?.at ?? 0) < oldest.at)
        oldest = { ws, at: at?.at ?? 0 };
    }
    if (oldest) {
      const at = oldest.ws.deserializeAttachment();
      if (at?.conn) this.sockets.delete(at.conn);
      try {
        oldest.ws.close(4002, "make way");
      } catch {}
      if (at?.conn && this.state) this.handle({ type: "close", conn: at.conn });
      return null;
    }
    say(this.env, "refused", { status: 503, why: "sockets" });
    return new Response("this pitch has too many connections", {
      status: 503,
    });
  }

  // No await on the way through unless a wipe is still being made: the relay path from
  // receive to send is synchronous.
  async onMessage(ws: Socket, message: string | ArrayBuffer) {
    if (this.wiping) await this.wiping;
    const at = ws.deserializeAttachment();
    if (!at?.conn || !this.state) return;
    if (!this.sockets.has(at.conn)) this.sockets.set(at.conn, ws);
    this.handle({
      type: "frame",
      conn: at.conn,
      text: message,
      addr: at.addr ?? null,
    });
  }

  async onClose(ws: Socket, code: number, reason: string) {
    // The runtime should answer a client's close itself; answer it in case it did not
    // (a second close() is ignored).
    try {
      ws.close(replyCode(code), String(reason ?? "").slice(0, 120));
    } catch {}
    await this.gone(ws);
  }

  async gone(ws: Socket) {
    if (this.wiping) await this.wiping;
    const at = ws.deserializeAttachment();
    if (!at?.conn) return;
    this.sockets.delete(at.conn);
    say(this.env, "leave", {
      pitch: this.code ?? at.code ?? null,
      sockets: this.sockets.size,
    });
    if (this.state) this.handle({ type: "close", conn: at.conn });
  }

  async onAlarm() {
    if (this.wiping) await this.wiping;
    this.alarmSet = null; // it fired
    if (!this.state && !this.rebuild())
      // (failing as well, the runtime tries this alarm again itself)
      await this.ctx.storage.setAlarm(this.clock() + REBUILD_AGAIN_MS);
    if (!this.state) return;
    // The alarm is shared by the core's deadlines and the push retries; a tick the core
    // did not need changes nothing.
    this.tick();
    if (this.wiping) return; // the tick wiped the pitch
    const now = this.clock();
    for (const r of this.sql
      .exec<Fields>(
        "SELECT k, topic, body FROM outbox WHERE due <= ? ORDER BY rowid",
        now,
      )
      .toArray())
      this.push({
        k: r.k,
        made: this.made,
        topic: r.topic,
        body: JSON.parse(r.body),
      });
    this.syncAlarm();
  }

  tick() {
    const heard: Record<string, any> = {};
    for (const [conn, ws] of this.sockets) {
      const at = this.pinged(ws);
      if (at !== null) heard[conn] = at;
    }
    this.handle({ type: "tick", heard });
  }

  handle(event: Untimed<PitchEvent>) {
    try {
      const r = step(this.state!, { ...event, now: this.clock() });
      this.apply(r.effects);
    } catch (err) {
      this.startOver();
      throw err;
    }
  }

  // An event that failed halfway, as when its write did: the state here has a throw the
  // storage does not, and would answer it `dup` when it came again. So the pitch is what
  // is stored, and every connection is closed: whoever was on joins again with the
  // actions nobody answered, and is told what they missed.
  startOver() {
    this.state = null;
    for (const ws of this.ctx.getWebSockets())
      try {
        ws.close(1012, "again");
      } catch {}
    this.sockets.clear();
    if (this.rebuild()) return;
    this.alarmSet = null;
    void this.caught("rebuild-alarm", () =>
      this.ctx.storage.setAlarm(this.clock() + REBUILD_AGAIN_MS),
    ).catch(() => {}); // logged; the next connection tries
  }

  // The pitch from its rows, with nobody on. When that fails too it stays null: the next
  // connection or alarm tries again, and an alarm that found it so sets another. False when
  // it failed.
  rebuild(): boolean {
    try {
      const stored = this.readStored();
      const code = stored.pitch?.code;
      if (!code) return true;
      this.build(code, stored, []);
      this.alarmSet = null; // whatever is set may be of the pitch that failed
      this.syncAlarm();
      return true;
    } catch (err) {
      this.state = null;
      say(this.env, "exception", {
        where: "rebuild",
        pitch: this.code,
        name: (err as Error)?.name,
        message: short(err),
      });
      return false;
    }
  }

  // ---------- effects ----------

  apply(effects: Effect[]) {
    this.runEffects ??= effectRunner({
      // sockets
      send: (e) => {
        const text = JSON.stringify(e.frame); // once, for every receiver
        for (const conn of e.to) {
          const ws = this.sockets.get(conn);
          if (!ws) continue;
          try {
            ws.send(text);
          } catch {
            // closing already; its close event follows
          }
        }
      },
      close: (e) => {
        const ws = this.sockets.get(e.conn);
        this.sockets.delete(e.conn);
        try {
          ws?.close(e.code, e.reason);
        } catch {}
      },
      attach: (e) => {
        const ws = this.sockets.get(e.conn);
        if (!ws) return;
        const at = ws.deserializeAttachment() ?? {};
        ws.serializeAttachment({
          ...at,
          conn: e.conn,
          member: e.member,
          role: e.role,
          rev: e.rev ?? 1,
          emotes: e.emotes === true,
          pings: e.pings ?? null,
        });
      },
      // storage
      persist: (e) => this.persist(e),
      wipe: () => this.wipe(),
      // the alarm
      alarm: (e) => {
        this.coreAlarm = e.at;
        this.syncAlarm();
      },
      // pushes and the lobby
      push: (e) => this.push(e),
      lobby: (e) => this.lobby(e),
      listing: (e) => this.listing(e),
      // a player asked (a `record` frame, server 32): read it now, while players are
      // on, and again after a read in flight
      "read-record": () => this.readRecord(this.code!, { asked: true }),
      // logs
      note: (e) => {
        const { kind: _k, what, ...fields } = e;
        say(this.env, what, { pitch: this.code, ...fields });
      },
    });
    this.runEffects(effects);
  }

  // One transaction. SQLite in a Durable Object is synchronous: the write is in place
  // when this returns, and the output gate holds what is sent after it until durable.
  persist(e: EffectOf<"persist">) {
    const sql = this.sql;
    this.ctx.storage.transactionSync(() => {
      for (const k of RECORDS)
        if (e[k] !== undefined)
          sql.exec(
            "INSERT OR REPLACE INTO records (k, v) VALUES (?, ?)",
            k,
            JSON.stringify(e[k]),
          );
      if (e.clearActs) {
        sql.exec("DELETE FROM acts");
        sql.exec("DELETE FROM emotes");
      }
      for (const a of e.acts ?? [])
        sql.exec(
          "INSERT OR REPLACE INTO acts (n, seq, rec) VALUES (?, ?, ?)",
          a.n,
          a.seq,
          JSON.stringify(a),
        );
      for (const x of e.emotes ?? [])
        sql.exec(
          "INSERT OR REPLACE INTO emotes (n, i, rec) VALUES (?, ?, ?)",
          x.n,
          x.i,
          JSON.stringify(x),
        );
      for (const o of e.outbox ?? [])
        sql.exec(
          "INSERT OR REPLACE INTO outbox (k, topic, body, tries, due) VALUES (?, ?, ?, 0, 0)",
          o.k,
          o.topic,
          JSON.stringify(o.body),
        );
      for (const k of e.unbox ?? [])
        sql.exec("DELETE FROM outbox WHERE k = ?", k);
    });
    // taken, given up, or pushed out of a full outbox: no retry of it is due
    for (const k of e.unbox ?? []) this.retry.delete(k);
    if (e.pitch) this.made = e.pitch.made;
  }

  pushConfigured() {
    return Boolean(this.env.PUSH_URL && this.env.PUSH_SECRET);
  }

  // Send one push, unless the receiver is not configured (it waits in the outbox, and
  // nothing else changes), it is on its way already, or its retry is not due yet.
  push(e: Omit<EffectOf<"push">, "kind">) {
    if (!this.pushConfigured()) return;
    if (this.inflight.has(e.k)) return;
    const r = this.retry.get(e.k);
    if (r && r.due > this.clock()) return this.syncAlarm();
    this.inflight.add(e.k);
    const p = this.attempt(e).finally(() => this.inflight.delete(e.k));
    this.ctx.waitUntil?.(p);
  }

  async attempt(e: Omit<EffectOf<"push">, "kind">) {
    let status = 0;
    let cause; // why there was no answer: a timeout, or the error the fetch threw
    let later: any = null; // a 429's retry-after
    // A timer of our own, cleared on the answer: AbortSignal.timeout's timer would run
    // on after the answer and keep the object awake (and in-flight) for its full span.
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), PUSH.timeoutMs);
    try {
      const req = await pushRequest({
        url: this.env.PUSH_URL!,
        secret: this.env.PUSH_SECRET!,
        pitch: this.code,
        made: e.made,
        k: e.k,
        topic: e.topic,
        // an `open`'s maker, by member id in the outbox, goes as its key's commitment
        body: await sealPush(e.topic, e.body, this.code!, (id) =>
          this.state ? memberKey(this.state, id) : null,
        ),
        sent: this.clock(),
      });
      const res = await fetch(req.url, {
        ...req.init,
        signal: abort.signal,
      });
      status = res.status;
      later = retryAfterMs(status, res.headers.get("retry-after"));
      await res.body?.cancel();
    } catch (err) {
      status = 0; // no answer
      cause = short(err);
    } finally {
      clearTimeout(timer);
    }
    // Answered: from here its retry time counts for the alarm again (syncAlarm below).
    this.inflight.delete(e.k);
    if (this.wiping) await this.wiping;
    // A push from an earlier life of this code (wiped since) confirms nothing now.
    if (!this.state || e.made !== this.made) return;
    if (status >= 200 && status < 300) {
      const failed = this.retry.get(e.k)?.tries ?? 0;
      if (failed > 0)
        say(this.env, "push-recovered", {
          pitch: this.code,
          k: e.k,
          topic: e.topic,
          tries: failed,
        });
      this.retry.delete(e.k);
      this.handle({ type: "pushed", k: e.k });
      this.syncAlarm();
      return;
    }
    const still = this.sql
      .exec<Fields>("SELECT 1 AS x FROM outbox WHERE k = ?", e.k)
      .toArray().length;
    if (!still) return;
    // told when to come back (the api's day's cap on a match's end): then, and it is
    // not a try, so the push outlasts the rest of the day
    if (later !== null) {
      const tries = this.retry.get(e.k)?.tries ?? 0;
      const due = this.clock() + later;
      this.retry.set(e.k, { tries, due });
      this.sql.exec(
        "UPDATE outbox SET tries = ?, due = ? WHERE k = ?",
        tries,
        due,
        e.k,
      );
      say(this.env, "push-failed", {
        pitch: this.code,
        k: e.k,
        topic: e.topic,
        status,
        tries,
        later: Math.round(later / 1000),
      });
      this.syncAlarm();
      return;
    }
    const tries = (this.retry.get(e.k)?.tries ?? 0) + 1;
    const max = objectLimit(this.env, "PUSH_TRIES_MAX", PUSH.triesMax);
    if (refusedForGood(status) || (tries >= max && !lastsUntilTaken(e.topic))) {
      // Given up: out of the outbox, so it no longer holds off the idle wipe. A push
      // refused for good would be refused every time; one that failed `max` times
      // has been tried for hours.
      say(this.env, "push-dropped", {
        pitch: this.code,
        k: e.k,
        topic: e.topic,
        status,
        tries,
        ...(cause ? { message: cause } : {}),
      });
      this.retry.delete(e.k);
      this.handle({ type: "dropped", k: e.k });
      this.syncAlarm();
      return;
    }
    const due = this.clock() + retryDelay(tries, Math.random, max);
    this.retry.set(e.k, { tries, due });
    this.sql.exec(
      "UPDATE outbox SET tries = ?, due = ? WHERE k = ?",
      tries,
      due,
      e.k,
    );
    // the first failure and every tenth after it: a receiver that is down is one line a
    // push, not one a try
    if (tries === 1 || tries % 10 === 0)
      say(this.env, "push-failed", {
        pitch: this.code,
        k: e.k,
        topic: e.topic,
        status, // 0: no answer in time
        tries,
        ...(cause ? { message: cause } : {}),
      });
    this.syncAlarm();
  }

  // One alarm for the core's deadline and the earliest push retry. A push on its way
  // is left out: its due time has passed, and an alarm set in the past fires at once,
  // again and again while a slow receiver answers. Its answer calls this again.
  syncAlarm() {
    let at = this.coreAlarm ?? null;
    if (this.pushConfigured())
      for (const [k, r] of this.retry)
        if (!this.inflight.has(k) && (at === null || r.due < at)) at = r.due;
    this.syncSoon();
    if (at === this.alarmSet) return;
    this.alarmSet = at;
    const p =
      at === null
        ? this.ctx.storage.deleteAlarm()
        : this.ctx.storage.setAlarm(at);
    p?.catch?.((err: unknown) => {
      say(this.env, "alarm-failed", { pitch: this.code, message: short(err) });
      if (this.alarmSet !== at) return; // another was asked for since
      this.alarmSet = null;
      setTimeout(() => {
        void this.caught("alarm-again", () => {
          if (!this.wiping && this.state) this.syncAlarm();
        });
      }, ALARM_AGAIN_MS);
    });
  }

  // A match the server plays has something due every second or so, and an alarm may ring
  // late: a timer rings for what is due within SOON_MS, on time, as long as the object is
  // awake (it is, while a timer is pending). The alarm stays set behind it, for an object
  // that was not. What the timer has done, the alarm finds done.
  syncSoon() {
    const at = this.coreAlarm;
    if (this.soonAt === at) return;
    if (this.soon) clearTimeout(this.soon);
    this.soon = null;
    this.soonAt = null;
    if (at === null || !this.state?.match?.served || this.state.match.over)
      return;
    const wait = at - this.clock();
    if (wait > SOON_MS) return;
    this.soonAt = at;
    this.soon = setTimeout(
      () => {
        this.soon = null;
        this.soonAt = null;
        void this.caught("timer", () => {
          if (this.wiping || !this.state) return;
          this.tick();
          // (one that rang a moment early finds the same deadline, not yet due)
          this.syncSoon();
        });
      },
      Math.max(1, wait),
    );
  }

  // A report to the lobby: at once, or, within listingGapMs of the last one, the newest
  // waiting report when the gap is over (members coming and going cannot make it more
  // than one a gap; the last word, a take-off included, always goes).
  listing(e: EffectOf<"listing">) {
    const gap = objectLimit(this.env, "LISTING_GAP_MS", OBJECT.listingGapMs);
    const wait = this.listLast + gap - Date.now();
    if (wait <= 0 && !this.listTimer) return this.report(e);
    this.listPending = e;
    if (this.listTimer) return;
    const p = new Promise<void>((resolve) => {
      this.listDone = resolve;
      this.listTimer = setTimeout(
        () => {
          this.listTimer = null;
          const next = this.listPending;
          this.listPending = null;
          if (next) this.report(next);
          resolve();
        },
        Math.max(0, wait),
      );
    });
    this.ctx.waitUntil?.(p);
  }

  report(e: Pick<EffectOf<"listing">, "pitch" | "entry">) {
    this.listLast = Date.now();
    this.listSent++;
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName("open"));
    const p = lobby
      .report({
        pitch: e.pitch,
        entry: e.entry,
        at: this.clock(),
        seq: this.listSeq++,
      })
      .catch((err: unknown) =>
        say(this.env, "listing-failed", {
          pitch: e.pitch,
          message: short(err),
        }),
      );
    this.ctx.waitUntil?.(p);
  }

  // People came to the lobby (Watch a pitch): one signed `lobby` push to the api at
  // once, or, within watchGapMs of the last, the newest waiting one when the gap is
  // over. Not in the outbox and never retried: a join an hour late is no news, and the
  // api's own limits (one push a watcher, a pitch, an hour) hold whatever comes.
  lobby(e: EffectOf<"lobby">) {
    if (!this.pushConfigured()) return;
    const gap = objectLimit(this.env, "WATCH_GAP_MS", OBJECT.watchGapMs);
    const wait = this.lobbyLast + gap - Date.now();
    if (wait <= 0 && !this.lobbyTimer) return this.sendLobby(e);
    this.lobbyPending = e;
    if (this.lobbyTimer) return;
    const p = new Promise((resolve) => {
      this.lobbyTimer = setTimeout(
        () => {
          this.lobbyTimer = null;
          const next = this.lobbyPending;
          this.lobbyPending = null;
          resolve(next ? this.sendLobby(next) : undefined);
        },
        Math.max(0, wait),
      );
    });
    this.ctx.waitUntil?.(p);
  }

  sendLobby(e: EffectOf<"lobby">) {
    if (!this.code || this.made === null) return;
    this.lobbyLast = Date.now();
    this.lobbySent++;
    const t = this.clock();
    const p = (async () => {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), PUSH.timeoutMs);
      try {
        const req = await pushRequest({
          url: this.env.PUSH_URL!,
          secret: this.env.PUSH_SECRET!,
          pitch: this.code,
          made: this.made,
          k: `lobby:${t}`,
          topic: "lobby",
          // the signed-in accounts on the pitch only when there are any (cards)
          body: {
            pitch: this.code,
            people: e.people,
            ...(e.accounts?.length ? { accounts: e.accounts } : {}),
            // the player who came, by the lobby's name for them (server 41)
            ...(e.who ? { who: e.who } : {}),
          },
          sent: t,
        });
        const res = await fetch(req.url, { ...req.init, signal: abort.signal });
        await res.body?.cancel();
        if (res.status < 200 || res.status >= 300)
          say(this.env, "lobby-failed", {
            pitch: this.code,
            status: res.status,
          });
      } catch (err) {
        say(this.env, "lobby-failed", {
          pitch: this.code,
          status: 0,
          message: short(err),
        });
      } finally {
        clearTimeout(timer);
      }
    })();
    this.ctx.waitUntil?.(p);
    return p;
  }

  // The pitch is new again: every row and the alarm go. The tables are made again once
  // deleteAll is done; events wait for it.
  wipe() {
    say(this.env, "wipe", { pitch: this.code });
    this.retry.clear();
    this.made = null;
    this.coreAlarm = null;
    this.alarmSet = null;
    this.wiping = this.ctx.storage.deleteAll().then(() => {
      this.schema();
      this.wiping = null;
    });
    this.ctx.waitUntil?.(this.wiping);
  }

  // ---------- dev only (the Worker answers 404 here without DEV_KEY) ----------

  async dev(request: Request, url: URL, code: string) {
    if (request.method === "POST" && url.searchParams.get("op") === "wipe") {
      for (const ws of this.ctx.getWebSockets())
        try {
          ws.close(4000, "reset");
        } catch {}
      this.sockets.clear();
      // a report still waiting its turn would list the pitch again after this one
      clearTimeout(this.listTimer!);
      this.listTimer = null;
      this.listPending = null;
      this.listDone?.();
      if (this.state) this.report({ pitch: code, entry: null });
      this.wipe();
      await this.wiping;
      this.state = null;
      this.code = null;
      return Response.json({ wiped: true });
    }
    const rec = (k: string) => {
      const r = this.sql
        .exec<Fields>("SELECT v FROM records WHERE k = ?", k)
        .toArray()[0];
      return r ? JSON.parse(r.v) : null;
    };
    const head = rec("head");
    const count = (t: string) =>
      this.sql.exec(`SELECT COUNT(*) AS n FROM ${t}`).toArray()[0].n;
    return Response.json({
      pitch: code,
      version: this.env.VERSION ?? "0",
      commitOrder: pitchOptions(this.env, code).commitOrder ?? "write-first",
      bornAt: this.bornAt,
      sinceWakeMs: Date.now() - this.bornAt,
      wokeFrom: this.woke,
      sockets: this.ctx.getWebSockets().length,
      s: rec("pitch")?.s ?? 0,
      head: head ? { n: head.n, seq: head.seq, over: head.over } : null,
      acts: count("acts"),
      outbox: count("outbox"),
      retrying: this.retry.size,
      alarm: this.alarmSet,
      dbBytes: this.sql.databaseSize,
    });
  }
}
