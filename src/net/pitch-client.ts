// The pitch client: one WebSocket to the pitch server (backend/pitch-server/PROTOCOL.md),
// with the members, the host, the lobby document, the match's head, the actions in
// flight, casts and reconnects handled here. No dependencies; runs in browsers and under
// Node 24+ (global WebSocket). docs/MULTIPLAYER.md says how the game uses it.
//
//   const pitch = connect({ url: config.pitchUrl, pitch: code, member: memberId() });
//   pitch.on("state", ({ doc, match }) => ...);   // joined (every connect) and resync
//   pitch.on("acts", (acts) => ...);              // actions others committed, in order
//   await pitch.ready;
//   await pitch.update((doc) => ({ ...doc, open: true }));   // compare-and-set, retried
//   pitch.act({ n, seq, a, h, snap, over });      // sent at once, resent after a drop
//
// What it promises the game:
// - Every action this client commits is sent once per connection, in order, until the
//   server answers `ok` (a duplicate after a reconnect is answered `ok` with `dup`), or
//   `refused` (someone else was first: the game resyncs). Nothing waits on `ok`.
// - Every action someone else committed reaches `acts` exactly once, in order: live as
//   they come, or after a reconnect as the server's resume (the actions after the last
//   one this client holds). When it cannot be had that way the server sends the whole
//   match instead (`state` with `match.full`), with the snapshot at the head.
// - A jump in the pitch sequence `s` (something missed) asks for the whole pitch again.
// - A dropped socket is tried again at once (a random wait under a third of a second,
//   so a deploy that drops every socket does not bring them all back in the same
//   instant), then with a growing wait up to 10 s, for as long as the page is open.
// - It speaks the protocol's revision 2 (PROTOCOL.md section 3a): the member's key the
//   pitch mints on the first join is kept per pitch (`pitchIdentity`) and shown on every
//   later join; a host's kick ends it ("kicked"); and the match's start and log, as the
//   pitch sends them after a full join or resync and as they are played here, are kept
//   in `log` for the engine's `rebuild`.
// - Revision 3 (PROTOCOL.md section 3b, 2.1, while socialOn("pitches")): `rev: 3` and
//   `card`, a function giving the signed-in player's card token or null, shown on every
//   join; `joined`'s `card` answer is `cardStatus` and a "card" event (`expired`: ask for
//   a new token and `rejoin()`). Members' views then carry the others' cards. A house
//   copy that would make this player wait answers `{ t: "house", go }` instead of
//   `joined` (PROTOCOL.md 4b "Nobody waits"): the client stops, `ready` rejects a
//   PitchError "house" with `go`, and a "house" event says where to go.
// - Emotes (PROTOCOL.md section 5 "emote", docs/EMOTES.md): `emotes`, a function saying
//   whether emotes are on, makes a revision 3 join say `"emotes": 1` and send the card
//   for a watcher too; `sendEmote(id)` sends one, and an "emote" event ({ from, id })
//   brings another member's. Refusals come as "error" with `re: "emote"`.

import type { Sides } from "../engine/answers.ts";
import type { Doc, Frame, Member, Options } from "./types.ts";
import { phrase } from "../game/translate.ts";
const BACKSLASH = String.fromCharCode(92);

/** Pitch codes: 12 characters, no 0, 1, i, l or o (the server takes 8 to 24 of these). */
export const CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const PITCH_CODE = /^[2-9a-hjkmnp-z]{8,24}$/;
const ID_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

export const pitchTune = {
  pingMs: 20000, // the literal "ping" keep-alive, this often while connected
  pongMs: 10000, // no "pong" (or anything) by then: the socket is dead, connect again
  firstRetryMs: 300, // after a drop: once at a random wait under this ...
  retryMs: 1000, // ... then this, doubled each time ...
  retryMaxMs: 10000, // ... up to this ...
  retryJitter: 0.25, // ... each with this much jitter either way (a quarter)
  answerMs: 10000, // a lobby write with no answer by then: connect again to find out
  // Our own actions go one at a time: each waits for the answer to the one before, so
  // none is sent on top of a predecessor the pitch may refuse (someone else committed
  // that seq first). A long backlog after a drop also stays under the server's burst of
  // 60 messages a connection, then 30 a second (PROTOCOL.md section 9).
  actWindow: 1, // sent and not answered at once, at most ...
  actBurst: 20, // ... and sent at once after a quiet spell, at most ...
  actRate: 15, // ... then this many a second
  hostLateMs: 10000, // so long after a change of host, the one before may still act as host
  rateRetryMs: 1000, // told "too many messages": what is out unanswered goes again
  logRetryMs: 5000, // a full resync whose log the pitch could not send: asked again
};

// A page in the background, whose timers a browser slows to one a minute after five: from
// here on it pings this often, and tells the pitch (PROTOCOL.md section 4 "Gone quiet").
// The web's alone, so not in the numbers the other clients keep to (tools/contract.mjs).
const hiddenTune = { hiddenPingMs: 60000, hiddenAfterMs: 240000 };

// The frames that move `s` on by one (PROTOCOL.md section 2).
const STAMPED = new Set([
  "member",
  "left",
  "host",
  "doc",
  "start",
  "act",
  "togo",
  "end",
]);
// A join refused for good: no point trying again.
const FINAL = new Set([
  "full",
  "no-pitch",
  "bad-member",
  "bad-role",
  "already-joined",
  "bad-message",
  "replaced",
  "bad-key",
  // this client speaks a revision the pitch no longer takes: a new page is needed
  "update",
  // 3.0: the pitch's record has faded (PROTOCOL.md 4d), with `pitch` { name, scene }
  "faded",
  // server 42: the account is in use on another device (PROTOCOL.md section 5
  // "release"); USE HERE, then join again
  "elsewhere",
  // server 50: a game mode's pitch this account may not join (section 4e), with `why`
  "variant",
]);
const CARD_ASKS = 3;
const LANE_TRIES = 30; // a race's action past the pitch's budget: sent again this often
/** The protocol revision this client speaks (PROTOCOL.md section 3a). */
export const REVISION = 2;
/** The revision that carries player cards (PROTOCOL.md section 3b). */
export const REVISION_CARDS = 3;

function randomString(length: number, alphabet: string) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export function makePitchCode(length = 12) {
  return randomString(length, CODE_ALPHABET);
}

/** This browser's member id, kept in localStorage so a refresh is the same member. */
export function memberId(
  storage: any = globalThis.localStorage,
  key = "kubb.member",
) {
  try {
    const kept = storage?.getItem(key);
    if (kept && /^[A-Za-z0-9_-]{8,40}$/.test(kept)) return kept;
  } catch {}
  const id = randomString(16, ID_ALPHABET);
  try {
    storage?.setItem(key, id);
  } catch {}
  return id;
}

/**
 * An observer's member id (docs/OBSERVER.md): its own, kept for the tab, never this
 * browser's player id. A player who opens WATCH on their own pitch must not take over
 * their playing connection: the server gives a join with a known id that member's place
 * (and refuses one with the other role).
 */
export function observerId(storage: any = globalThis.sessionStorage) {
  return memberId(storage, "kubb.observer");
}

const IDENTITY_PREFIX = "kubb.pitch.";
const IDENTITY_KEEP_MS = 7 * 24 * 3600 * 1000; // a pitch nobody is on is wiped in 30 days; past a week here a player comes back as someone new
const IDENTITY_MAX = 40;

/**
 * Who this browser is on one pitch (PROTOCOL.md section 3a): the member id and the
 * key the pitch minted for it, kept per pitch (a player's in localStorage, so every tab
 * is the same member; an observer's in sessionStorage, its tab's own). A pitch this
 * browser has not joined gets a member id of its own, never seen on another pitch,
 * when its code is 12 characters or more (made since revision 2, so never joined
 * under the device's id); a shorter code may be one this browser joined before
 * revision 2, under the device's id, and starts with that id so the same member comes
 * back. `fresh()` gives up the kept member for a new id (its key was refused).
 */
export function pitchIdentity(
  code: string,
  {
    role = "player",
    storage = role === "observer"
      ? globalThis.sessionStorage
      : globalThis.localStorage,
    now = () => Date.now(),
  }: { role?: string; storage?: any; now?: (...args: any[]) => any } = {},
) {
  const slot = IDENTITY_PREFIX + (role === "observer" ? "watch." : "") + code;
  let kept: any = null;
  try {
    const v = JSON.parse(storage?.getItem(slot) ?? "null");
    if (v && /^[A-Za-z0-9_-]{8,40}$/.test(v.member)) kept = v;
  } catch {}
  const device = () =>
    role === "observer" ? observerId(storage) : memberId(storage);
  const id = {
    member:
      kept?.member ??
      (code.length >= 12 ? randomString(16, ID_ALPHABET) : device()),
    key: typeof kept?.key === "string" ? kept.key : null,
    save(member: string, key: string) {
      id.member = member;
      id.key = key ?? null;
      try {
        storage?.setItem(
          slot,
          JSON.stringify({ member, key: key ?? null, at: now() }),
        );
        pruneIdentities(storage, now());
      } catch {}
    },
    fresh() {
      id.member = randomString(16, ID_ALPHABET);
      id.key = null;
      try {
        storage?.removeItem(slot);
      } catch {}
      return id.member;
    },
  };
  return id;
}

// Kept identities older than a week go, and the oldest past IDENTITY_MAX.
function pruneIdentities(storage: Record<string, any>, t: number) {
  const all: any[] = [];
  for (let i = 0; i < (storage?.length ?? 0); i++) {
    const k = storage.key(i);
    if (!k?.startsWith(IDENTITY_PREFIX)) continue;
    let at = 0;
    try {
      at = JSON.parse(storage.getItem(k))?.at ?? 0;
    } catch {}
    all.push([k, at]);
  }
  all.sort((a, b) => b[1] - a[1]);
  all.forEach(([k, at], i) => {
    if (i >= IDENTITY_MAX || t - at > IDENTITY_KEEP_MS) storage.removeItem(k);
  });
}

// JSON with everything above "~" escaped: its length is its size in bytes.
export function asciiJson(value: any) {
  return JSON.stringify(value).replace(
    /[^\x00-\x7e]/g,
    (c) => BACKSLASH + "u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

export class PitchError extends Error {
  declare code: any;

  constructor(code: string, message?: string, extra: any = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

// The socket's address for a pitch: the server's origin and /ws?pitch=<code>.
export function socketUrl(url: string, pitch: string) {
  return `${String(url).replace(/\/+$/, "")}/ws?pitch=${encodeURIComponent(pitch)}`;
}

/** Connect to a pitch. Returns at once; `ready` resolves with the first `joined`. */
export function connect(options: Options) {
  const p = new PitchClient(options);
  p.open();
  return p;
}

export class PitchClient {
  declare identity: any;
  declare key: any;
  declare rev: number;
  declare card: any;
  declare variant: any;
  declare renewCard: any;
  declare knowsLanes: boolean;
  declare cardAsks: number;
  declare cardStatus: any;
  declare emotes: any;
  declare pin: any;
  declare pinOn: any;
  declare pinJoins: number;
  declare renewed: boolean;
  declare kicked: boolean;
  declare log: any;
  declare logPages: any;
  declare tune: any;
  declare me: any;
  declare status: any;
  declare you: any;
  declare host: any;
  declare members: any;
  declare doc: any;
  declare v: any;
  declare by: any;
  declare s: any;
  declare limits: any;
  declare match: any;
  declare at: any;
  declare pending: any;
  declare unsent: any;
  declare left: any;
  declare writes: Map<any, any>;
  declare listeners: Map<any, any>;
  declare ws: any;
  declare joined: boolean;
  declare ever: boolean;
  declare hostSeen: any;
  declare hostAt: any;
  declare waitState: boolean;
  declare stateOwed: boolean;
  declare attempt: number;
  declare joinedAt: number; // when this connection joined
  declare retryTimer: any;
  declare pingTimer: any;
  declare lastHeard: any;
  declare pingAt: any;
  declare pinged: any;
  declare pingEvery: number;
  declare hiddenAt: any;
  declare seq: number;
  declare ready: Promise<any>;
  declare readyResolve: any;
  declare readyReject: any;
  declare onOnline: any;
  declare onVisible: any;
  declare now: any;
  declare WebSocket: any;
  declare url: any;
  declare pitch: any;
  declare skew: number;
  declare mono: any;
  declare member: any;
  declare role: any;
  declare logTimer: any;
  declare actTimer: any;
  declare rateTimer: any;
  declare made: any;
  declare claim: any;
  declare elsewhere: boolean;
  declare actBucket: any;

  // url: the server's origin (wss://...); pitch: the code; member: the member id;
  // role: "player" or "observer"; me: the member's own fields (name, level, engines);
  // WebSocket: the constructor (tests); tune: pitchTune overrides; now: the clock.
  constructor({
    url,
    pitch,
    member,
    role = "player",
    me = {},
    WebSocket = globalThis.WebSocket,
    tune = {},
    now = () => Date.now(),
    // ms on a clock that is never set, for the server's (serverNow)
    mono = () => performance.now(),
    // who this browser is on this pitch (pitchIdentity), or a key given with `member`
    identity = null,
    key = null,
    // the revision to speak (REVISION, or REVISION_CARDS while socialOn("pitches")) and,
    // at revision 3, () => the card token or null
    rev = REVISION,
    card = null,
    // the PIN to send on the first join (3.0: the maker's own, PROTOCOL.md 4d)
    pin = null,
    // the game mode the pitch plays (PROTOCOL.md section 4e), and () => a promise of a new
    // card, asked for when the pitch wants one before it lets this page in
    variant = null,
    renew = null,
    // this page can play a race in its lanes' own order (PROTOCOL.md "A race's own
    // order"): said on a mode's join, so the host knows whether all here can
    lanes = false,
    // emotes (3.0, PROTOCOL.md section 5 "emote"): () => whether this page shows them;
    // at revision 3 a join then says `emotes: 1`, and a watcher's carries its card too
    emotes = null,
    // this player's actions not answered yet, kept on the device (src/net/unsent.ts), or
    // null: in memory only
    unsent = null,
  }: {
    url?: any;
    pitch?: any;
    member?: any;
    role?: string;
    me?: any;
    WebSocket?: any;
    tune?: any;
    now?: (...args: any[]) => any;
    mono?: (...args: any[]) => any;
    identity?: any;
    key?: any;
    rev?: number;
    card?: any;
    pin?: any;
    variant?: any;
    renew?: any;
    lanes?: boolean;
    emotes?: any;
    unsent?: any;
  }) {
    if (!PITCH_CODE.test(pitch ?? ""))
      throw new PitchError("bad-pitch", "That isn't a pitch code.");
    if (identity) {
      member = identity.member;
      key = identity.key;
    }
    Object.assign(this, { url, pitch, member, role, WebSocket, now, mono });
    this.identity = identity;
    this.key = key;
    this.rev = rev === REVISION_CARDS ? REVISION_CARDS : REVISION;
    this.card = typeof card === "function" ? card : null;
    this.variant = variant;
    this.renewCard = renew;
    this.knowsLanes = lanes === true;
    this.cardAsks = 0; // joins refused for want of a card, since the last one taken
    this.cardStatus = null; // joined's `card`: { taken, why?, message? }, or null
    this.emotes = typeof emotes === "function" ? emotes : () => false;
    // the PIN this player typed, in memory only (PROTOCOL.md 4c)
    this.pin = typeof pin === "string" && pin ? pin : null;
    this.pinOn = false; // the pitch has a PIN
    this.pinJoins = 0; // joins with a PIN on this socket
    this.renewed = false; // a refused key has been given up for a new member id once
    this.kicked = false; // the host took this member off the pitch
    // The running match's start and log, for the engine's rebuild: { n, start: { snap,
    // h0, meta, at, hosts }, acts: [{ seq, id, m, a, h, ts, over? }] }, or null while
    // this client does not hold it whole.
    this.log = null;
    this.logPages = null; // pages of a log on their way
    this.tune = { ...pitchTune, ...hiddenTune, ...tune };
    this.me = { ...me };
    this.status = "connecting"; // connecting | open | reconnecting | closed | replaced
    this.you = member;
    this.host = null;
    this.members = [];
    this.doc = null;
    this.v = 0;
    this.by = null;
    this.s = 0;
    this.limits = null;
    this.match = null; // the head as last heard: { n, seq, h, over, h0?, meta?, at? }
    this.at = { n: null, seq: 0 }; // the last action this client holds that the server has
    this.pending = []; // our own actions not answered yet, in order
    this.unsent = unsent;
    // what a page before this one left unanswered in the running match, for the game to
    // play again and commit (takeUnsent): { n, list: [{ seq, a, h }] }
    this.left = null;
    this.writes = new Map<any, any>(); // id -> { resolve, reject, timer } for set and start
    this.listeners = new Map<any, any>();
    this.ws = null;
    this.joined = false; // this connection has had its `joined`
    this.ever = false; // any connection has
    this.hostSeen = null; // the host last told of, and since when (hostsNow)
    this.hostAt = 0;
    this.waitState = false; // a resync on its way: stamped frames wait for it
    // the whole pitch was asked for and has not come: a connection lost before it does
    // joins again for all of it, never for what came after the last action (this side
    // may stand on one of its own that the pitch refused)
    this.stateOwed = false;
    this.attempt = 0;
    this.retryTimer = null;
    this.pingTimer = null;
    this.lastHeard = 0;
    this.pingAt = 0; // the ping not answered yet, and the last one sent
    this.pinged = 0;
    this.pingEvery = this.tune.pingMs; // what the pitch was told (`pings`)
    this.hiddenAt = globalThis.document?.hidden ? now() : null;
    this.seq = 0; // ids for writes
    this.ready = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    this.ready.catch(() => {}); // a refusal is also an event; nobody need await it
    this.onOnline = () => {
      if (this.status === "reconnecting") this.retryNow();
    };
    this.onVisible = () => {
      this.hiddenAt = globalThis.document?.hidden ? this.now() : null;
      if (this.hiddenAt !== null) return;
      if (this.status === "reconnecting") this.retryNow();
      else if (this.status === "open") {
        this.ping(true);
        // its answer has the server's clock, which this one may have stood still for
        this.sendRaw({ t: "ping" });
      }
    };
  }

  // ---------- events ----------

  on(name: string, fn: (...args: any[]) => any) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(fn);
    return () => this.listeners.get(name)?.delete(fn);
  }

  emit(name: string, value: any) {
    for (const fn of this.listeners.get(name) ?? []) {
      try {
        fn(value);
      } catch (err) {
        console.error(err);
      }
    }
  }

  setStatus(s: string) {
    if (this.status === s) return;
    this.status = s;
    this.emit("status", s);
  }

  isHost() {
    return !!this.you && this.host === this.you;
  }

  // ---------- the socket ----------

  open() {
    globalThis.addEventListener?.("online", this.onOnline);
    globalThis.document?.addEventListener?.("visibilitychange", this.onVisible);
    this.dial();
    this.pingTimer = setInterval(() => this.ping(), this.tune.pingMs / 2);
  }

  dial() {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.status === "closed" || this.status === "replaced") return;
    let ws;
    try {
      ws = new this.WebSocket(socketUrl(this.url, this.pitch));
    } catch {
      this.dropped(null);
      return;
    }
    this.ws = ws;
    this.joined = false;
    this.pinJoins = 0;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.lastHeard = this.now();
      this.sendRaw(this.joinMessage());
    };
    ws.onmessage = (e: Record<string, any>) => {
      if (this.ws !== ws) return;
      this.lastHeard = this.now();
      this.pingAt = 0;
      const text = typeof e.data === "string" ? e.data : "";
      if (text === "pong") return;
      let m;
      try {
        m = JSON.parse(text);
      } catch {
        return;
      }
      if (m && typeof m === "object") {
        // the server's clock, from its stamps, against one here that only runs on: no
        // stamp is later than its arrival, so the largest gap is the nearest. The
        // device's own clock may be set at any time, by the network or by hand. One that
        // stood while the device slept makes the next gap larger, which is then the one.
        if (Number.isFinite(m.ts))
          this.skew = Math.max(this.skew ?? -Infinity, m.ts - this.mono());
        this.frame(m);
      }
    };
    ws.onclose = (e: Record<string, any>) => {
      if (this.ws !== ws) return;
      this.dropped(e?.code ?? null);
    };
    ws.onerror = () => {
      // a close follows
    };
  }

  joinMessage() {
    const m: Record<string, any> = {
      t: "join",
      member: this.member,
      role: this.role,
      me: this.me,
      create: this.role === "player",
      // the app this is, for the pitch's counts of which apps a match is played and
      // watched on (PROTOCOL.md section 5 "join", `c`; server 39)
      c: "web",
    };
    m.rev = this.rev;
    if (this.rev >= REVISION_CARDS && this.role === "player") m.matchPay = 1;
    const emotes = this.rev >= REVISION_CARDS && this.emotesOn();
    // a watcher's card only with emotes: a signed-in watcher sends them (the pitch
    // reads a card on any role's join and gives a watcher no seat for it)
    if (
      this.rev >= REVISION_CARDS &&
      (this.role === "player" || emotes || this.variant)
    ) {
      let token: any = null;
      try {
        token = this.card?.() ?? null;
      } catch {}
      if (typeof token === "string" && token) m.card = token;
    }
    if (emotes) m.emotes = 1;
    // it can follow the others to another pitch (PROTOCOL.md section 5 "move")
    if (this.rev >= REVISION_CARDS) m.moves = 1;
    if (this.variant) m.variant = this.variant;
    if (this.variant && this.knowsLanes) m.lanes = 1;
    // a ping this often, whatever is heard (section 4 "Gone quiet")
    m.pings = Math.round(this.pingEvery / 1000);
    if (this.key) m.key = this.key;
    // the PIN this player typed (PROTOCOL.md 4c): carried on every join until joined
    if (this.rev >= REVISION_CARDS && this.pin) m.pin = this.pin;
    if (this.ever) m.v = this.v;
    if (this.at.n != null && !this.stateOwed) {
      m.n = this.at.n;
      m.seq = this.at.seq;
    }
    return m;
  }

  sendRaw(msg: string | Record<string, any>) {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  // A message for the pitch, only once joined on this connection.
  send(msg: Frame) {
    return this.joined && this.sendRaw(msg);
  }

  dropped(code: number | null) {
    // One that joins and is dropped at once, again and again, waits longer each time: only
    // a connection that held for as long as the longest wait starts the waits anew.
    if (this.joined && this.now() - this.joinedAt >= this.tune.retryMaxMs)
      this.attempt = 0;
    this.ws = null;
    this.joined = false;
    this.waitState = false;
    this.failWrites("uncertain", phrase("Connection dropped."));
    if (code === 4001) return this.replaced();
    if (this.status === "closed" || this.status === "replaced") return;
    this.setStatus(this.ever ? "reconnecting" : "connecting");
    const t = this.tune;
    const wait =
      this.attempt === 0
        ? Math.random() * t.firstRetryMs
        : Math.min(t.retryMaxMs, t.retryMs * 2 ** (this.attempt - 1)) *
          (1 - t.retryJitter + Math.random() * 2 * t.retryJitter);
    this.attempt++;
    this.retryTimer = setTimeout(() => this.dial(), wait);
  }

  retryNow() {
    if (!this.retryTimer) return;
    clearTimeout(this.retryTimer);
    this.dial();
  }

  // The keep-alive: the literal "ping", answered "pong" without waking the pitch, on time
  // whatever comes in (the pitch closes a connection it has not heard from). Silence
  // past pongMs after one means a dead socket (a phone that slept, a network that
  // changed): it is closed and dialled again.
  ping(now = false) {
    if (this.status !== "open" || !this.ws) return;
    const t = this.now();
    // the device's clock was set back: counted from here, or no ping would go for as long
    if (t < this.pinged) this.pinged = 0;
    if (this.pingAt && t < this.pingAt) this.pingAt = t;
    if (this.pingAt && t - this.pingAt > this.tune.pongMs) {
      const ws = this.ws;
      try {
        ws.close();
      } catch {}
      if (this.ws === ws) this.dropped(null);
      return;
    }
    if (this.pingAt) return;
    const long =
      this.hiddenAt !== null && t - this.hiddenAt >= this.tune.hiddenAfterMs;
    const every = long ? this.tune.hiddenPingMs : this.tune.pingMs;
    if (this.joined && every !== this.pingEvery) {
      // told first, so no slower ping is taken for silence; and the literal one with it,
      // the only one the pitch still knows of once it has slept
      if (
        this.sendRaw({ t: "ping", every: Math.round(every / 1000) }) &&
        this.sendRaw("ping")
      ) {
        this.pingEvery = every;
        this.pingAt = this.pinged = t;
      }
      return;
    }
    // on time whatever is heard: the pitch counts on it (a little early, as the timer
    // looks twice in each)
    if (now || t - this.pinged >= this.tune.pingMs * 0.9) {
      if (this.sendRaw("ping")) this.pingAt = this.pinged = t;
    }
  }

  replaced(kicked = false) {
    if (kicked) this.kicked = true;
    this.stop();
    this.setStatus("replaced");
    this.emit(
      "error",
      this.kicked
        ? {
            code: "kicked",
            message: phrase("The host took you off this pitch."),
          }
        : { code: "replaced", message: phrase("Open somewhere else.") },
    );
    // refused before any join (kicked, coming back): `ready` says so too
    if (!this.ever)
      this.readyReject(
        new PitchError(
          "replaced",
          this.kicked
            ? phrase("Taken off this pitch.")
            : phrase("Open somewhere else."),
          { kicked: this.kicked },
        ),
      );
  }

  stop() {
    clearTimeout(this.retryTimer);
    clearTimeout(this.logTimer);
    clearTimeout(this.actTimer);
    clearTimeout(this.rateTimer);
    this.actTimer = this.rateTimer = null;
    clearInterval(this.pingTimer);
    this.retryTimer = null;
    globalThis.removeEventListener?.("online", this.onOnline);
    globalThis.document?.removeEventListener?.(
      "visibilitychange",
      this.onVisible,
    );
    this.failWrites("closed", phrase("The connection is closed."));
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {}
  }

  /** Off the pitch for good (the member is forgotten), then closed. */
  leave() {
    // Actions nobody answered yet: the pitch may have dropped them for their rate, and
    // its word of that may still be on its way. The connection stays, with this screen
    // already gone, until each is answered; what is not by then goes once more.
    const again = new Map<string, Record<string, any>>(
      this.pending
        .filter((p: Record<string, any>) => !p.held && !p.whole)
        .map((p: Record<string, any>) => [p.id, p] as const),
    );
    const ws = this.ws;
    if (this.joined && again.size && ws) {
      // one waiting for the answer to the one before it has no later turn: they go now,
      // in order (told of the rate, they wait with the rest)
      if (!this.rateTimer)
        for (const p of again.values()) if (!p.sent) this.sendRaw(p.msg);
      this.ws = null; // `close` stops everything but the connection
      this.close();
      const go = () => {
        clearTimeout(timer);
        ws.onmessage = null;
        try {
          for (const p of again.values()) ws.send(JSON.stringify(p.msg));
          ws.send(JSON.stringify({ t: "leave" }));
          ws.close();
        } catch {}
      };
      const timer = setTimeout(go, this.tune.rateRetryMs);
      ws.onmessage = (e: Record<string, any>) => {
        let m: any = null;
        try {
          m = JSON.parse(e.data);
        } catch {} // a pong
        // behind one that was dropped: they go again together, in order
        if (m?.t === "refused" && m.why === "seq") return;
        if (m?.id && again.delete(m.id) && !again.size) go();
      };
      return;
    }
    this.sendRaw({ t: "leave" });
    this.close();
  }

  /** Closed without leaving: the member stays, marked away. */
  close() {
    if (this.status === "closed") return;
    this.stop();
    this.setStatus("closed");
  }

  // ---------- frames from the pitch ----------

  frame(m: Record<string, any>) {
    switch (m.t) {
      case "joined":
        return this.onJoined(m);
      case "state":
        return this.onState(m);
      case "ok":
        return this.onOk(m);
      case "no":
        return this.onNo(m);
      case "refused":
        return this.onRefused(m);
      case "cast":
        return this.emit("cast", { from: m.m, d: m.d, ts: m.ts, s: m.s });
      // an emote from another member (3.0, PROTOCOL.md section 5 "emote"): unstamped,
      // and only to a join that said `emotes: 1`
      case "emote":
        if (!this.joined || typeof m.id !== "string" || typeof m.m !== "string")
          return;
        return this.emit("emote", { from: m.m, id: m.id });
      // the host took everyone to another pitch, or everyone but this one (`to` null)
      case "move":
        if (!this.joined || (m.to !== null && !PITCH_CODE.test(m.to ?? "")))
          return;
        return this.emit("move", {
          from: m.m,
          to: m.to,
          variant: typeof m.variant === "string" ? m.variant : null,
          game: typeof m.game === "string" ? m.game : null,
        });
      // the pitch's PIN set or cleared (PROTOCOL.md 4c): unstamped
      // (every one is passed on, with who set it: a new PIN in place of an old one says
      // true again)
      case "pin":
        this.pinOn = m.pin === true;
        return this.emit("pin", { on: this.pinOn, by: m.by ?? null });
      case "error":
        return this.onError(m);
      case "log":
        return this.onLog(m);
      case "house":
        return this.onHouse(m);
      case "bye":
      case "pong":
        return;
    }
    if (!STAMPED.has(m.t) || !this.joined) return;
    if (this.waitState) return; // the state on its way covers it
    if (!this.stamp(m.s)) return;
    switch (m.t) {
      case "member":
        this.upsert(m.member);
        this.host = m.host ?? null;
        this.logHost();
        this.emit("members", { members: this.members, host: this.host });
        if (m.member?.id === this.you) this.emit("me", m.member);
        return;
      case "left":
        this.members = this.members.filter(
          (x: Record<string, any>) => x.id !== m.id,
        );
        this.host = m.host ?? null;
        this.logHost();
        this.emit("members", { members: this.members, host: this.host });
        this.emit("left", { id: m.id });
        return;
      case "host":
        this.host = m.host ?? null;
        this.logHost();
        this.emit("members", { members: this.members, host: this.host });
        return;
      case "doc":
        this.doc = m.doc ?? null;
        this.v = m.v;
        this.by = m.by ?? null;
        this.emit("doc", {
          doc: this.doc,
          v: this.v,
          by: this.by,
          mine: false,
        });
        return;
      case "start":
        this.doc = m.doc ?? null;
        this.v = m.v;
        this.by = m.by ?? null;
        this.match = {
          n: m.n,
          seq: 0,
          h: m.h,
          over: false,
          h0: m.h,
          meta: m.meta ?? null,
          at: m.ts ?? null,
          ...playedBy(m),
        };
        this.at = { n: m.n, seq: 0 };
        this.pending = [];
        this.left = null;
        this.keepUnsent();
        this.newLog(m.n, m.snap, m.h, m.meta, m.ts, m.m);
        this.emit("start", {
          doc: this.doc,
          v: this.v,
          by: this.by,
          n: m.n,
          h: m.h,
          snap: m.snap,
          meta: m.meta ?? null,
          from: m.m,
          ...(this.match.lanes ? { lanes: this.match.lanes } : {}),
          ...(this.match.served ? { served: true } : {}),
        });
        return;
      case "act":
        this.dropHeld(m.id);
        return this.remoteActs([m]);
      // a throw to go with both sides at once: its count, and the sides whose baton is in
      case "togo":
        if (this.match?.n !== m.n) return;
        this.match.togo = togoOf(m);
        this.emit("togo", this.match.togo);
        return;
      // a race in its lanes' own order is over, as a racer's page found it
      case "end":
        return this.ended(m);
    }
  }

  // `s` of a stamped frame: true when it is the next, false when it is old (seen in a
  // state already) or a jump (then the whole pitch is asked for).
  // The server's clock now (ms), as its stamps tell it (a race's GO, docs/MODES.md).
  serverNow() {
    return Number.isFinite(this.skew) ? this.mono() + this.skew : Date.now();
  }

  // When match `n` started on the server's clock, or null: until the pitch has answered a
  // start made here, what this client holds is still the match before it.
  startedAt(n: number) {
    if (this.at.n !== n) return null;
    const at =
      (this.log?.n === n ? this.log.start?.at : null) ?? this.match?.at;
    return Number.isFinite(at) ? at : null;
  }

  stamp(s: number) {
    if (!Number.isSafeInteger(s)) return true;
    if (s === this.s + 1) {
      this.s = s;
      return true;
    }
    if (s <= this.s) return false;
    this.resync();
    return false;
  }

  upsert(view: Member) {
    if (!view?.id) return;
    const i = this.members.findIndex(
      (x: Record<string, any>) => x.id === view.id,
    );
    const list = [...this.members];
    if (i >= 0) list[i] = view;
    else list.push(view);
    list.sort((a, b) => (a.joined ?? 0) - (b.joined ?? 0));
    this.members = list;
  }

  onJoined(m: Record<string, any>) {
    const first = !this.ever;
    this.joined = true;
    this.ever = true;
    this.joinedAt = this.now();
    this.you = m.you ?? this.member;
    // a game mode's pitch gives an account its own seat back on any device (section 4e):
    // this page is that member from here on
    if (this.variant) this.member = this.you;
    this.cardAsks = 0;
    this.made = Number.isSafeInteger(m.made) && m.made > 0 ? m.made : null;
    // the member's key, kept for every later join
    this.key = typeof m.key === "string" ? m.key : null;
    this.identity?.save(this.member, this.key);
    this.role = m.role ?? this.role;
    // revision 3: whether the card was taken (PROTOCOL.md 3b)
    this.cardStatus =
      m.card && typeof m.card === "object" ? { ...m.card } : null;
    if (this.cardStatus) this.emit("card", this.cardStatus);
    this.limits = m.limits ?? this.limits;
    this.setStatus("open");
    // what was not answered before the drop goes again, in order and a window at a
    // time (flushActs): an action the pitch already holds is answered `ok` with `dup`
    for (const p of this.pending) p.sent = false;
    if (first) this.takeUnsent(m.match);
    this.whole(m);
    this.keepUnsent();
    if (first) this.readyResolve(this);
    this.flushActs();
  }

  // ---------- actions kept on the device (src/net/unsent.ts) ----------

  // The device's copy of what is not answered. The snapshot is left out (large, and made
  // again); what is for a whole race is made again too.
  keepUnsent() {
    if (!this.unsent) return;
    const list = this.pending
      .filter((p: Record<string, any>) => !p.whole)
      .map(
        ({
          id,
          seq,
          lane,
          k,
          h,
          race,
          unplayed,
          msg,
        }: {
          id?: any;
          race?: any;
          unplayed?: any;
          h?: any;
          seq?: any;
          lane?: any;
          k?: any;
          msg?: any;
        }) => ({
          id,
          ...(lane ? { lane, k } : { seq, h: h ?? msg.h }),
          ...(race ? { race } : {}),
          ...(unplayed ? { unplayed } : {}),
          a: msg.a,
        }),
      );
    // what the page before this one left stays until the game has looked at it
    if (!list.length && this.left) return;
    this.unsent.put(this.you, this.pending[0]?.n ?? null, list);
  }

  // The first join of this page: what the page before it left unanswered, where the match
  // `mt` stands exactly as it did then: the same one, not over, with nothing taken since
  // but the first of these (in a race's lanes, nothing in that lane): one can reach the
  // pitch as the page goes, its answer unheard. Anything else is dropped: the pitch has
  // it, or the match has gone on. A lane's go as they are, under their own ids, and so do a
  // race's on a match the pitch plays and a baton to go it has not said is in; the others
  // are the game's to play again first (`left`, Pitch.takeLeft).
  takeUnsent(mt: Record<string, any> | null) {
    const v = this.unsent?.read();
    this.unsent?.prune();
    if (!v || !mt || mt.over || v.n !== mt.n || v.member !== this.you) return;
    const next: Record<string, any> = {};
    const list: any[] = [];
    let { seq } = mt;
    // the last one the pitch may have of these is this one only where the hashes agree
    const last = v.list.find(
      (x: Record<string, any>) => x && !x.lane && x.seq === seq,
    );
    const had = !!last?.h && last.h === mt.h;
    for (const x of v.list) {
      if (!x?.a || typeof x.id !== "string") return;
      if (x.race || x.unplayed) {
        const fits = x.race
          ? mt.lanes
          : !mt.lanes && mt.togo && x.seq === mt.seq + 1;
        if (!mt.served || !fits) continue;
        const { id, a, h } = x;
        const race = !!x.race;
        this.pending.push({
          id,
          n: mt.n,
          seq: x.seq,
          msg: {
            t: "act",
            id,
            n: mt.n,
            ...(race ? {} : { seq: x.seq }),
            a,
            c: "web",
          },
          sent: false,
          served: true,
          race,
          h,
          over: false,
          anywhere: true,
          again: true, // the page before this one made it: the pitch may have it
          ...(x.unplayed ? { unplayed: true } : {}),
        });
      } else if (x.lane && mt.lanes) {
        const k = (next[x.lane] ??= mt.k?.[x.lane] ?? 0) + 1;
        if (x.k !== k) continue;
        next[x.lane] = k;
        const { id, lane, a } = x;
        const msg = { t: "act", id, n: mt.n, lane, k, a, c: "web" };
        this.pending.push({ id, n: mt.n, lane, k, msg, sent: false });
      } else if (!x.lane && !mt.lanes) {
        if (had && x.seq <= mt.seq) continue;
        if (x.seq !== seq + 1) return;
        seq = x.seq;
        list.push({ seq, a: x.a, h: x.h });
      }
    }
    if (list.length) this.left = { n: mt.n, list };
  }

  /** What the page before this one left for match `n`, once. */
  leftFor(n: number) {
    const { left } = this;
    this.left = null;
    return left?.n === n ? left.list : [];
  }

  // A house copy that would make this player wait (PROTOCOL.md 4b "Nobody waits"):
  // nothing was joined; the page opens `go`, the next copy, with the same name.
  onHouse(m: Record<string, any>) {
    if (this.joined || typeof m.go !== "string" || !PITCH_CODE.test(m.go))
      return;
    const err = new PitchError("house", "Another copy of this house pitch.", {
      go: m.go,
      why: m.why ?? null,
    });
    this.stop();
    this.setStatus("closed");
    if (!this.ever) this.readyReject(err);
    this.emit("house", { go: m.go, why: m.why ?? null });
  }

  /** Join again on a new socket (a card renewed): the member and its state stay. */
  rejoin() {
    if (this.status === "closed" || this.status === "replaced") return;
    const ws = this.ws;
    this.ws = null;
    this.joined = false;
    this.waitState = false;
    this.failWrites("uncertain", phrase("Connection dropped."));
    try {
      ws?.close();
    } catch {}
    this.dial();
  }

  onState(m: Record<string, any>) {
    this.waitState = false;
    this.whole(m);
    // whatever is still unanswered goes again, as after a join: its answer may be what
    // was lost, and the next one waits for it (told of the rate, rateLimited does it)
    if (this.rateTimer) return;
    for (const p of this.pending) if (!p.held) p.sent = false;
    this.flushActs();
  }

  // Whether the pitch has a PIN (a revision 3 `joined`, `state` or `pin` frame)
  setPinOn(on: boolean, by: any = null) {
    if (on === this.pinOn) return;
    this.pinOn = on;
    this.emit("pin", { on, by });
  }

  /** Join again with the PIN typed (after a `pin-ask`). A few joins on one socket are
   *  `rate`, so past three the socket is dropped and dialled again, with the PIN. */
  joinWithPin(pin: string) {
    this.pin = pin;
    if (this.joined) return;
    if (++this.pinJoins > 3 || !this.sendRaw(this.joinMessage())) {
      try {
        this.ws?.close();
      } catch {}
    }
  }

  /** The host's PIN: four digits, or null to clear it (PROTOCOL.md 4c). */
  setPin(pin: string | null) {
    return this.send({ t: "pin", pin });
  }

  // joined and state: everything at once.
  whole(m: Record<string, any>) {
    if (this.rev >= REVISION_CARDS) this.setPinOn(m.pin === true);
    this.s = m.s ?? this.s;
    this.host = m.host ?? null;
    this.hostSeen = this.host;
    this.hostAt = this.now();
    this.members = [...(m.members ?? [])];
    if ("doc" in m) {
      this.doc = m.doc ?? null;
      this.v = m.v ?? 0;
      this.by = m.by ?? null;
    }
    const mt = m.match ?? null;
    // when this member may end a mode's match for the side it waits on (section 4e), ms on
    // the pitch's clock, or null; gone with the next action (claimAt)
    this.claim = Number.isFinite(mt?.claim)
      ? { n: mt.n, seq: mt.seq, at: mt.claim }
      : null;
    let match: any = null;
    let resumed: any[] = [];
    clearTimeout(this.logTimer);
    this.logPages = null;
    if (mt && mt.full === false) {
      // resuming: the actions after ours; our own unanswered ones among them are taken
      const acts: any[] = [];
      if (this.log?.n !== mt.n) this.log = null;
      // (before an answer among them lets ours for the whole race go)
      const ours = new Set(this.pending.map((p: Record<string, any>) => p.id));
      // ours went in after somebody else's: what is played here is not the match (the live
      // answer says so to Pitch.onOk), so the whole of it is asked for
      let misplaced = false;
      if (
        this.match?.lanes &&
        (mt.acts ?? []).some((a: Record<string, any>) => !ours.has(a.id))
      )
        this.dropWhole();
      for (const a of mt.acts ?? []) {
        // in order into the log: our own as each is acknowledged, the others here
        const own = this.pending.find(
          (p: Record<string, any>) => p.id === a.id,
        );
        if (!this.dropHeld(a.id) && this.ack(a.id, a.n, a.seq, a.ts, a.h)) {
          if (own.served && !own.race && own.seq !== a.seq) misplaced = true;
          continue;
        }
        // a missed action: the host as of its frame is not known here (host frames
        // are not replayed), so `hosts`, every host of the match, stands for it
        const x = actOf(a, null, Array.isArray(mt.hosts) ? mt.hosts : null);
        this.logAct(x);
        acts.push(x);
      }
      if (acts.length) this.at = { n: mt.n, seq: acts.at(-1).seq };
      this.match = {
        ...(this.match?.n === mt.n ? this.match : {}),
        n: mt.n,
        seq: mt.seq,
        h: mt.h,
        over: !!mt.over,
        ...(mt.served ? { served: true } : {}),
        togo: togoOf(mt.togo),
      };
      match = {
        full: false,
        n: mt.n,
        seq: mt.seq,
        h: mt.h,
        over: !!mt.over,
        ...(mt.served ? { served: true } : {}),
      };
      if (misplaced) this.stateOwed = true;
      else resumed = acts;
      // every host of the match, as the pitch says (one may have changed while away)
      if (this.log?.n === mt.n && Array.isArray(mt.hosts))
        this.log.start.hosts = [...mt.hosts];
    } else if (mt) {
      this.stateOwed = false;
      this.match = {
        n: mt.n,
        seq: mt.seq,
        h: mt.h,
        over: !!mt.over,
        h0: mt.h0,
        meta: mt.meta ?? null,
        at: mt.at ?? null,
        ...playedBy(mt),
        togo: togoOf(mt.togo),
      };
      this.at = { n: mt.n, seq: mt.seq };
      // an action of ours the head may already hold: sent again, it is answered dup
      // (one for a whole race was made on a head that may have moved: made again)
      this.pending = this.pending.filter(
        (p: Record<string, any>) => p.n === mt.n && !(mt.lanes && p.whole),
      );
      // revision 2: the log follows in `log` pages; null means the pitch could not
      // send it now (its budget): asked again in a while
      this.log = null;
      // (a match the pitch plays has no log to send: its snapshot is the match)
      if (mt.served) this.logPages = null;
      else if (Number.isSafeInteger(mt.log) && mt.log > 0)
        this.logPages = { n: mt.n, of: mt.log, pages: [] };
      else if (mt.log === null && !mt.over)
        this.logTimer = setTimeout(() => this.resync(), this.tune.logRetryMs);
      match = {
        full: true,
        n: mt.n,
        seq: mt.seq,
        h: mt.h,
        over: !!mt.over,
        h0: mt.h0,
        meta: mt.meta ?? null,
        at: mt.at ?? null,
        snap: mt.snap,
        ...(this.match.lanes ? { lanes: this.match.lanes } : {}),
        ...(this.match.served ? { served: true } : {}),
      };
    } else {
      this.stateOwed = false;
      this.match = null;
      this.at = { n: null, seq: 0 };
      this.pending = [];
      this.log = null;
    }
    this.emit("members", { members: this.members, host: this.host });
    this.emit("state", { doc: this.doc, v: this.v, match });
    // a resume's actions (others' only) come after it, as live ones do
    // (none on top of an own action the pitch gave the place of to another's)
    if (resumed.length && !(this.overtaken(resumed) && this.stateOwed))
      this.emit("acts", resumed);
    // (asked for between the join and its answer)
    if (this.stateOwed) this.resync();
  }

  remoteActs(frames: Record<string, any>[]) {
    if (this.match?.lanes) this.dropWhole();
    const acts: any[] = [];
    for (const f of frames) {
      // the host as of this frame: host frames come in the same order (`s`), so this is
      // who was host when the pitch relayed it (engine 1.5's applyFrom `ctx.host`)
      const a = actOf(f, this.hostsNow());
      if (this.match && this.match.n === a.n && a.seq > this.match.seq) {
        this.match.seq = a.seq;
        this.match.h = a.h;
        if (a.over) this.match.over = true;
      }
      this.laneCount(a);
      if (this.at.n === a.n && a.seq > this.at.seq)
        this.at = { n: a.n, seq: a.seq };
      this.logAct(a);
      acts.push(a);
    }
    if (!acts.length || (this.overtaken(acts) && this.stateOwed)) return;
    this.emit("acts", acts);
  }

  // Others' actions `acts` hold the place of one of ours not answered yet: the pitch
  // refuses ours, whether its answer has come or is still on its way (or ours was never
  // sent, made while the line was down and played for us meanwhile). Told now, as the
  // refusal is (`seq`): what follows does not go on from ours. Returns whether so.
  // (not one the pitch takes wherever it comes: a served race's, a resignation, a baton
  // to go)
  overtaken(acts: Record<string, any>[]) {
    const { n, seq } = acts.at(-1)!;
    const i = this.pending.findIndex(
      (p: Record<string, any>) => p.n === n && !p.anywhere && p.seq <= seq,
    );
    if (i < 0) return false;
    const [p] = this.pending.splice(i);
    this.keepUnsent();
    this.emit("refused", {
      id: p.id,
      n: p.n,
      seq: p.seq,
      why: "seq",
      head: null,
    });
    return true;
  }

  // ---------- the log (revision 2) ----------

  // A match begun: its log starts empty, with its first snapshot and its host.
  newLog(
    n: number,
    snap: string,
    h0: string,
    meta: Record<string, any>,
    at: number,
    host: string,
  ) {
    this.log = {
      n,
      start: {
        snap: snap ?? null,
        h0,
        meta: meta ?? null,
        at: at ?? null,
        hosts: host ? [host] : [],
      },
      acts: [],
    };
  }

  // One action of the match, in order; one out of order (a gap) leaves the log unheld
  // until the next full resync brings it whole.
  logAct(a: Record<string, any>) {
    const L = this.log;
    if (!L || L.n !== a.n) return;
    const last = L.acts.at(-1)?.seq ?? 0;
    if (a.seq <= last) return;
    if (a.seq !== last + 1) {
      this.log = null;
      return;
    }
    const e: Record<string, any> = {
      seq: a.seq,
      id: a.id,
      m: a.from,
      a: a.a,
      h: a.h,
      ts: a.ts,
    };
    if (a.over) e.over = true;
    if (a.lane) Object.assign(e, { lane: a.lane, k: a.k });
    L.acts.push(e);
  }

  // Who hosts, for an act relayed now: the host as of its frame, and for a moment after
  // the host changed (or this side joined) every host of the match, as the log's rebuild
  // has it. A stand-in's throw made just before the host came back reaches the pitch just
  // after, and the pitch keeps it: refused here, this page would be out of step for good.
  hostsNow() {
    const L = this.log;
    if (!L || L.n !== this.match?.n) return this.host;
    if (this.now() - this.hostAt > this.tune.hostLateMs) return this.host;
    const others = L.start.hosts.filter((x: string) => x !== this.host);
    return others.length ? [this.host, ...others].filter(Boolean) : this.host;
  }

  // Every member who has been host during the match (the engine's rebuild takes the
  // computer's actions from any of them).
  logHost() {
    if (this.host !== this.hostSeen) this.hostAt = this.now();
    this.hostSeen = this.host;
    const L = this.log;
    if (!L || !this.host || this.match?.over) return;
    if (!L.start.hosts.includes(this.host)) L.start.hosts.push(this.host);
  }

  onLog(m: Record<string, any>) {
    const P = this.logPages;
    if (!P || m.n !== P.n || m.i !== P.pages.length) return;
    P.pages.push(m);
    if (P.pages.length < P.of) return;
    this.logPages = null;
    const first = P.pages[0];
    this.log = {
      n: P.n,
      start: { ...first.start, hosts: [...(first.start?.hosts ?? [])] },
      acts: P.pages.flatMap((p: Record<string, any>) => p.acts ?? []),
    };
    this.logHost();
    this.emit("log", this.log);
  }

  // One of ours not played here until the pitch says so (a baton of a throw to go with both
  // sides at once), come back as the match's: from now it is as any other's.
  dropHeld(id: string) {
    const i = this.pending.findIndex(
      (p: Record<string, any>) => p.id === id && p.unplayed,
    );
    if (i < 0) return false;
    this.pending.splice(i, 1);
    this.keepUnsent();
    return true;
  }

  // One of our pending actions answered (ok, or seen in a resume): true when it was ours.
  // `ts`: the pitch's stamp of it, kept for a race's lane (its log is what the page has).
  // `h`: the hash after it, as the pitch says (a match it plays itself), else ours.
  ack(id: string, n: number, seq: number, ts: any = null, h: any = null) {
    const i = this.pending.findIndex((p: Record<string, any>) => p.id === id);
    if (i < 0) return false;
    const [p] = this.pending.splice(i, 1);
    this.keepUnsent();
    if (!p.lane) this.flushActs();
    // a served race: the action itself comes too, with its lane (remoteActs)
    if (p.race) return true;
    const hash = p.served ? h : p.msg.h;
    const over = !!(p.over ?? p.msg.over);
    this.logAct({
      id,
      from: this.you,
      n,
      seq,
      a: p.msg.a,
      h: hash,
      over,
      ts: p.lane ? ts : null,
      ...(p.lane ? { lane: p.lane, k: p.k } : {}),
    });
    this.laneCount(p);
    if (this.at.n === n && seq > this.at.seq) this.at = { n, seq };
    if (this.match && this.match.n === n && seq > this.match.seq) {
      this.match.seq = seq;
      this.match.h = hash;
      if (over) this.match.over = true;
    }
    // (what is for the whole race goes as the next after this one: once it is counted)
    if (p.lane) this.flushActs();
    return true;
  }

  onOk(m: Record<string, any>) {
    if (m.re === "act") {
      if (!m.dup) this.stampOwn(m.s);
      const p = this.pending.find((x: Record<string, any>) => x.id === m.id);
      // held until the other side's is in: it comes back as an act
      if (m.held) {
        if (p) p.held = true;
        return this.flushActs();
      }
      if (p?.unplayed) {
        // the last one in: the match's now, and played here as the others are
        this.dropHeld(m.id);
        const { n, seq, h, ts } = m;
        if (seq > this.at.seq)
          this.remoteActs([
            { id: m.id, m: this.you, n, seq, a: p.msg.a, h, ts, over: m.over },
          ]);
        return;
      }
      const mine = this.ack(m.id, m.n, m.seq, m.ts, m.h);
      if (mine)
        this.emit("ok", {
          id: m.id,
          n: m.n,
          seq: m.seq,
          dup: !!m.dup,
          // a match the pitch plays: the place and the hash this page gave it beside
          // the pitch's own
          ...(p?.served ? { served: true, was: p.seq, own: p.h, h: m.h } : {}),
          ...(p?.again ? { again: true } : {}),
        });
      return;
    }
    this.stampOwn(m.s);
    if (m.re === "end") return this.ended(m);
    const w = this.writes.get(m.id);
    if (!w) return;
    this.writes.delete(m.id);
    clearTimeout(w.timer);
    this.v = m.v ?? this.v;
    this.doc = w.doc;
    this.by = this.you;
    if (m.re === "start") {
      const s = w.start;
      this.match = {
        n: s.n,
        seq: 0,
        h: s.h,
        over: false,
        h0: s.h,
        meta: s.meta ?? null,
        at: m.ts ?? null,
        ...playedBy(m),
      };
      this.at = { n: s.n, seq: 0 };
      this.newLog(s.n, s.snap, s.h, s.meta, m.ts, this.you);
    }
    this.emit("doc", { doc: this.doc, v: this.v, by: this.by, mine: true });
    w.resolve({
      doc: this.doc,
      v: this.v,
      ...(m.re === "start" && this.match.lanes
        ? { lanes: this.match.lanes }
        : {}),
      ...(m.re === "start" && m.served ? { served: true } : {}),
    });
  }

  // Our own write's `s`: the next one, or already past it in a state.
  stampOwn(s: number) {
    if (!Number.isSafeInteger(s) || this.waitState) return;
    if (s === this.s + 1) this.s = s;
    else if (s > this.s + 1) this.resync();
  }

  // A write that crossed another's: the document it lost to. Usually that one came as its
  // own `doc` just before and is told only once: a host that has since begun the next
  // match on it (its `start` still on the wire) would take it for the pitch back in the
  // lobby.
  onNo(m: Record<string, any>) {
    const w = this.writes.get(m.id);
    const known = this.doc != null && m.v === this.v;
    if (!known) {
      this.doc = m.doc ?? null;
      this.v = m.v ?? this.v;
      this.by = m.by ?? null;
      this.emit("doc", { doc: this.doc, v: this.v, by: this.by, mine: false });
    }
    if (!w) return;
    this.writes.delete(m.id);
    clearTimeout(w.timer);
    w.resolve(null);
  }

  onRefused(m: Record<string, any>) {
    const i = this.pending.findIndex((p: Record<string, any>) => p.id === m.id);
    if (i < 0) return;
    const p = this.pending[i];
    if (p.lane && this.laneAgain(p, m)) return;
    // this one and every later one of ours: each follows the refused one (in a race's
    // lanes each is judged alone, until the race is over)
    // (one the pitch takes wherever it comes has nothing after it that follows)
    this.pending.splice(
      i,
      p.race || (p.lane && m.why !== "over") ? 1 : Infinity,
    );
    this.keepUnsent();
    this.flushActs();
    this.emit("refused", {
      id: m.id,
      n: m.n,
      seq: m.seq,
      why: m.why,
      head: m.head ?? null,
      a: p.msg?.a ?? null, // what it was
      ...(p.lane ? { lane: p.lane, k: p.k } : {}),
      ...(p.whole ? { whole: p.whole } : {}),
      ...(p.served
        ? {
            because: m.because ?? null,
            lane: m.lane ?? null,
            state: m.state ?? null,
          }
        : {}),
    });
  }

  // ---------- a race in its lanes' own order (PROTOCOL.md "A race's own order") ----------

  // The last count the pitch has of a lane, moved on by an action it took.
  laneCount({ n, lane, k }: { n?: any; lane?: any; k?: any }) {
    const c = this.match?.n === n ? this.match.lanes : null;
    if (c && lane && k > (c[lane] ?? 0)) c[lane] = k;
  }

  // A lane's action refused and not lost: past the pitch's budget (`full`), or its count
  // ahead of the lane's because one of ours before it was dropped, unsaid, for its rate.
  // All go again in order a little later. Whether so.
  laneAgain(p: Record<string, any>, { why, head }: { why?: any; head?: any }) {
    if (head?.k && this.match?.n === head.n && this.match.lanes)
      this.match.lanes = laneCounts(this.match.lanes, head.k);
    const before = this.pending.some(
      (q: Record<string, any>) => q.lane === p.lane && q.k < p.k,
    );
    if (why !== "full" && !(why === "lane" && before)) return false;
    p.tries = (p.tries ?? 0) + 1;
    if (p.tries > LANE_TRIES) return false;
    this.rateLimited();
    return true;
  }

  /** A lane's next action, `k` its count in that lane from 1: the pitch gives it its
   * place (`seq`, in the answer) whatever the other lanes sent meanwhile. */
  actLane({
    n,
    lane,
    k,
    a,
    c = "web",
  }: {
    n?: any;
    lane?: any;
    k?: any;
    a?: any;
    c?: string;
  }) {
    const id = this.nextId("a");
    const msg = { t: "act", id, n, lane, k, a, c };
    this.pending.push({ id, n, lane, k, msg, sent: false });
    this.keepUnsent();
    this.flushActs();
    return id;
  }

  /** An action for the whole race (the host's close): sent once every action of ours is
   * answered, as the next after what this page then holds. */
  actWhole({
    n,
    a,
    h,
    snap,
    over = true,
    c = "web",
  }: {
    n?: any;
    a?: any;
    h?: any;
    snap?: any;
    over?: boolean;
    c?: string;
  }) {
    const id = this.nextId("a");
    const msg: Record<string, any> = {
      t: "act",
      id,
      n,
      seq: null,
      a,
      h,
      snap,
      c,
    };
    if (over) msg.over = true;
    this.pending.push({ id, n, msg, whole: "act", sent: false });
    this.flushActs();
    return id;
  }

  /** The race is over with every action in, as this page has it: its end. */
  endRace({ n, h, snap }: { n?: any; h?: any; snap?: any }) {
    const id = this.nextId("e");
    const msg = { t: "end", id, n, seq: null, h, snap };
    this.pending.push({ id, n, msg, whole: "end", sent: false });
    this.flushActs();
    return id;
  }

  /** Take back what of ours for the whole race the pitch has not answered: another
   * lane's action came in under it. */
  dropWhole() {
    this.pending = this.pending.filter((p: Record<string, any>) => !p.whole);
  }

  // The pitch has the race's end: ours taken, or another racer's first.
  ended(m: Record<string, any>) {
    if (m.id != null)
      this.pending = this.pending.filter(
        (p: Record<string, any>) => p.id !== m.id,
      );
    if (this.match?.n !== m.n) return;
    this.pending = this.pending.filter(
      (p: Record<string, any>) => p.whole !== "end",
    );
    this.match.over = true;
    if (m.h != null) this.match.h = m.h;
    this.emit("end", { n: m.n, seq: m.seq, h: m.h ?? null });
  }

  onError(m: Record<string, any>) {
    if (m.code === "replaced") return this.replaced(m.why === "kicked");
    // another device of the account became the one in use (server 42, PROTOCOL.md
    // section 5 "release"): a joined player stops here for good, as a replaced one
    // does; a watcher watches on as a guest
    if (m.code === "elsewhere" && this.joined) {
      if (this.role !== "player") return;
      this.elsewhere = true;
      this.stop();
      this.setStatus("replaced");
      this.emit("error", { code: "elsewhere", message: m.message ?? "" });
      return;
    }
    // a pitch with a PIN (PROTOCOL.md 4c): no member made; the page asks for it and
    // joins again with joinWithPin. why: needed, wrong, or wait (retry ms)
    if (m.code === "pin" && !this.joined) {
      this.emit("pin-ask", {
        why: ["needed", "wrong", "wait"].includes(m.why) ? m.why : "needed",
        retry: Number.isFinite(m.retry) ? m.retry : null,
        pitch: m.pitch && typeof m.pitch === "object" ? m.pitch : null,
      });
      return;
    }
    // revision 2: the member id this browser kept is someone else's on this pitch now
    // (the pitch was wiped and made again, or another took the id first): once, a new
    // member id of its own, joined on the same socket
    if (m.code === "bad-key" && !this.joined && !this.renewed) {
      this.renewed = true;
      this.member = this.you = this.identity
        ? this.identity.fresh()
        : randomString(16, ID_ALPHABET);
      this.key = null;
      this.sendRaw(this.joinMessage());
      return;
    }
    // a mode's pitch wants a card, or a newer one (section 4e): asked for, then joined
    // again, a few times at most
    if (
      !this.joined &&
      m.code === "variant" &&
      (m.why === "card" || m.why === "expired") &&
      this.renewCard &&
      this.cardAsks < CARD_ASKS
    ) {
      const wait = this.cardAsks++ * 2000;
      Promise.resolve(this.renewCard())
        .catch(() => null)
        .then(() => setTimeout(() => this.rejoin(), wait));
      return;
    }
    if (!this.joined && FINAL.has(m.code)) {
      const err = new PitchError(
        m.code,
        m.message || phrase("Refused."),
        m.code === "faded" && m.pitch && typeof m.pitch === "object"
          ? {
              pitch: {
                name: typeof m.pitch.name === "string" ? m.pitch.name : null,
                scene: typeof m.pitch.scene === "string" ? m.pitch.scene : null,
              },
            }
          : m.code === "variant"
            ? { why: m.why ?? null, variant: m.variant ?? null }
            : m.code === "update"
              ? { why: m.why ?? null }
              : {},
      );
      this.stop();
      this.setStatus("closed");
      if (!this.ever) this.readyReject(err);
      this.emit("failed", err);
      return;
    }
    const w = m.id != null ? this.writes.get(m.id) : null;
    if (w && (m.re === "set" || m.re === "start")) {
      this.writes.delete(m.id);
      clearTimeout(w.timer);
      w.reject(new PitchError(m.code, m.message || phrase("Refused.")));
    }
    // (said once for all it drops in a row: an action made after this word may be dropped
    // with nothing more said, so what is out a moment later goes again whatever is out now)
    if (m.code === "rate" && m.re == null) this.rateLimited();
    this.emit("error", { code: m.code, message: m.message, re: m.re });
  }

  failWrites(code: string, message: string) {
    for (const [, w] of this.writes) {
      clearTimeout(w.timer);
      w.reject(new PitchError(code, message));
    }
    this.writes.clear();
  }

  // ---------- writing ----------

  nextId(prefix: string) {
    this.seq++;
    return `${prefix}${this.seq}${randomString(6, CODE_ALPHABET)}`;
  }

  // A compare-and-set lobby write (or a start) and its answer: { doc, v } (taken), null
  // (the pitch moved on: `no`), or a PitchError (refused, or `uncertain` when the
  // connection dropped first: the state after the reconnect says what happened).
  write(msg: Frame, doc: Doc, start: any = null) {
    return new Promise((resolve, reject) => {
      if (!this.send(msg)) {
        reject(new PitchError("closed", "Not connected to the pitch."));
        return;
      }
      const timer = setTimeout(() => {
        if (!this.writes.has(msg.id)) return;
        this.writes.delete(msg.id);
        reject(
          new PitchError("uncertain", "The pitch didn't answer. Try again."),
        );
        // the socket may be dead: connect again to find out
        const ws = this.ws;
        try {
          ws?.close();
        } catch {}
        if (ws && this.ws === ws) this.dropped(null);
      }, this.tune.answerMs);
      this.writes.set(msg.id, { resolve, reject, timer, doc, start });
    });
  }

  /**
   * The lobby document through fn, compare-and-set, tried again on the newer document
   * when someone else wrote first. fn(doc) returns the new document, or null/undefined
   * to write nothing. Resolves { doc, v }, or null when fn wrote nothing.
   */
  async update(
    fn: (...args: any[]) => any,
    { tries = 5 }: { tries?: number } = {},
  ) {
    for (let i = 0; i < tries; i++) {
      const next = fn(this.doc);
      if (next == null) return null;
      const r = await this.write(
        { t: "set", id: this.nextId("w"), base: this.v, doc: next },
        next,
      );
      if (r) return r;
    }
    throw new PitchError("busy", "That didn't work. Try again.");
  }

  /**
   * Start match n (the host): the lobby document as it is with the match begun, the
   * hash and snapshot at its start and `meta`, what a replay needs besides the log.
   * `lanes`: a race's lanes, each with its member (null: the computer's). The answer has
   * `lanes` when the race is played in each lane's own order.
   * Resolves { doc, v }, or null when the document moved first (`no`).
   */
  start({
    doc,
    n,
    h,
    snap,
    meta,
    lanes = null,
  }: {
    doc?: any;
    n?: any;
    h?: any;
    snap?: any;
    meta?: any;
    lanes?: any;
  }) {
    const msg = {
      t: "start",
      id: this.nextId("s"),
      base: this.v,
      doc,
      n,
      h,
      snap,
      meta,
      ...(lanes ? { lanes } : {}),
    };
    return this.write(msg, doc, { n, h, meta, snap });
  }

  /**
   * Take a member off the pitch for good (the host, revision 2): it is closed and
   * refused whenever it joins again. Not answered; everyone gets `left` with `kicked`.
   */
  kick(member: string) {
    if (!this.isHost() || member === this.you) return false;
    return this.send({ t: "kick", member });
  }

  /**
   * Commit one action, the next after the head this client holds. Sent at once (and
   * again after every reconnect until answered); returns its id. Nothing waits for the
   * answer: `ok` and `refused` are events.
   */
  // `claim`: it ends the match for a side that has not thrown for a week (section 4e).
  // `unplayed`: not played here until the pitch says so (dropHeld).
  act({
    n,
    seq,
    a,
    h,
    snap,
    over = false,
    claim = false,
    unplayed = false,
    c = "web",
  }: {
    n?: any;
    seq?: any;
    a?: any;
    h?: any;
    snap?: any;
    over?: boolean;
    claim?: boolean;
    unplayed?: boolean;
    c?: string;
  }) {
    const id = this.nextId("a");
    // a match the pitch plays: the action alone, as the pitch makes the match's state
    // (PROTOCOL.md 5c). A race's has no place of its own to ask for.
    const served = this.match?.n === n && !!this.match.served;
    const race = served && !!this.match.race;
    const msg: Record<string, any> = served
      ? { t: "act", id, n, ...(race ? {} : { seq }), a, c }
      : { t: "act", id, n, seq, a, h, snap, c };
    if (over && !served) msg.over = true;
    if (claim) msg.claim = true;
    this.pending.push({
      id,
      n,
      seq,
      msg,
      sent: false,
      ...(served
        ? { served, race, h, over, anywhere: race || takenAnywhere(a) }
        : {}),
      ...(unplayed ? { unplayed } : {}),
    });
    this.keepUnsent();
    this.flushActs();
    return id;
  }

  // Our pending actions not yet sent on this connection go, in order, while fewer than
  // actWindow (one) is out unanswered and at most actRate a second after a burst of
  // actBurst; each answer lets the next go. A throw's one action never waits; play
  // here goes on either way.
  flushActs() {
    if (!this.joined) return;
    const T = this.tune;
    const t = this.now();
    const b = this.actBucket ?? { tokens: T.actBurst, at: t };
    // (a device's clock set back is no time gone by, never a debt)
    const gone = Math.max(0, t - b.at);
    b.tokens = Math.min(T.actBurst, b.tokens + (gone * T.actRate) / 1000);
    b.at = t;
    this.actBucket = b;
    let out = this.pending.filter(
      (p: Record<string, any>) => p.sent && !p.held,
    ).length;
    for (const p of this.pending) {
      // (a race's lanes: nothing of another's can come before the next of one's own)
      if (!p.lane && !p.race && out >= T.actWindow) break;
      if (p.sent) continue;
      if (b.tokens < 1) {
        if (!this.actTimer)
          this.actTimer = setTimeout(() => {
            this.actTimer = null;
            this.flushActs();
          }, 1000 / T.actRate);
        break;
      }
      b.tokens--;
      if (p.whole) p.msg.seq = this.at.seq + 1 - (p.whole === "end" ? 1 : 0);
      p.sent = true;
      out++;
      this.sendRaw(p.msg);
    }
  }

  // The server dropped messages for their rate: which is not said, so every action out
  // unanswered goes again a little later (one the pitch holds is answered dup), and so
  // does a request for the whole pitch.
  rateLimited() {
    if (this.rateTimer) return;
    this.rateTimer = setTimeout(() => {
      this.rateTimer = null;
      for (const p of this.pending) p.sent = false;
      this.flushActs();
      if (this.stateOwed) {
        this.waitState = false;
        this.resync();
      }
    }, this.tune.rateRetryMs);
  }

  /** When this member may end the running match for the side it waits on, or null. */
  claimAt() {
    const c = this.claim;
    const m = this.match;
    if (!c || !m || m.over || this.pending.length) return null;
    return m.n === c.n && m.seq === c.seq ? c.at : null;
  }

  /** The member's own fields, merged (a null value removes one). */
  setMe(patch: Record<string, any>) {
    for (const [k, v] of Object.entries(patch ?? {})) {
      if (v === null) delete this.me[k];
      else this.me[k] = v;
    }
    return this.send({ t: "me", me: patch });
  }

  /** The open games list: { seats, state }, or null to take it off. The host only. */
  setOpen(info: Record<string, any>) {
    return this.send({
      t: "open",
      open: info ? { seats: info.seats, state: info.state } : null,
    });
  }

  emotesOn() {
    try {
      return this.emotes() === true;
    } catch {
      return false;
    }
  }

  /** One emote to everyone else on the pitch (3.0, PROTOCOL.md section 5 "emote"). */
  sendEmote(id: string) {
    if (this.rev < REVISION_CARDS || !this.emotesOn()) return false;
    if (typeof id !== "string" || !id) return false;
    return this.send({ t: "emote", id });
  }

  /** Aim to the other players; `all` reaches observers unthinned. A player only: the
   * watchers' shouts went with the Holler (docs/EMOTES.md "No more Holler"). */
  cast(d: Record<string, any>, all = false) {
    if (this.role !== "player") return false;
    return this.send(all ? { t: "cast", d, all: true } : { t: "cast", d });
  }

  /** The whole pitch again (a hash that disagrees, a refusal, a jump in `s`). */
  resync() {
    this.stateOwed = true;
    if (this.waitState) return;
    if (this.send({ t: "resync" })) this.waitState = true;
  }
}

// An act frame as the game takes it: `from` the member the pitch says sent it, `host`
// the host as of the frame (null for one replayed in a resume, with `hosts` instead).
function actOf(f: Record<string, any>, host: any = null, hosts: any = null) {
  return {
    id: f.id,
    from: f.m ?? null,
    host,
    hosts,
    n: f.n,
    seq: f.seq,
    a: f.a,
    h: f.h,
    over: !!f.over,
    ts: f.ts ?? null,
    ...(f.lane ? { lane: f.lane, k: f.k } : {}),
    ...(f.srv ? { srv: true } : {}),
    // a race the pitch plays: the lane as it is after it (engine docs/SESSION.md "A race
    // on a server"), passed on as it came
    ...Object.fromEntries(
      SERVED_LANE.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]),
    ),
  };
}

// The count of a throw to go with both sides at once (PROTOCOL.md 5c), or null.
const togoOf = (t: Record<string, any> | null | undefined) =>
  t ? { round: t.round, at: t.at ?? null, held: t.held ?? [] } : null;

const SERVED_LANE = ["state", "last", "landing", "nextAt", "events"];

// Who plays the match, of a frame that says it: `served`, the pitch's own engine
// (PROTOCOL.md 5c), a `race` or not; else `lanes`, how many actions each of a race's
// lanes has (null for a match of turns).
function playedBy(m: Record<string, any>) {
  return m.served
    ? { served: true, race: !!m.lanes, lanes: null }
    : { lanes: laneCounts(m.lanes, m.k) };
}

// The actions a match the pitch plays takes at any place: made on the match as it stands.
const takenAnywhere = (a: Record<string, any>) =>
  a?.type === "resign" || String(a?.type).startsWith("togo");

// How many actions each of a race's lanes has, { A: 3, B: 2 }: `k` as the pitch counts
// them, else none yet; null for a match without lanes.
function laneCounts(lanes: Sides<number | string> | undefined, k: any = null) {
  if (!lanes || typeof lanes !== "object") return null;
  return Object.fromEntries(Object.keys(lanes).map((L) => [L, k?.[L] ?? 0]));
}
