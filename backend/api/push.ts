// What a pitch pushes to AWS, taken apart: the signature over the raw bytes, the
// envelope, and the pure rules that fold pushes into a pitch's state whatever order they
// arrive in. Pure: no AWS. The sender is backend/pitch-server (its PROTOCOL.md "On the
// wire to AWS"); the contract is backend/api/API.md "Pushes".
//
//   POST /push
//   x-pitch-signature: sha256=<hex HMAC-SHA256 of the raw body, keyed by the shared secret>
//   idempotency-key: <pitch>:<made>:<k>
//   { "v": 1, pitch, made, k, topic, sent, body }
//
// `made` is when the pitch object was made (epoch ms): a code wiped and used again starts
// its keys over, so (pitch, made, k) names one push for good. Pushes are retried until
// answered 2xx and are not ordered across keys.

import { createHmac, timingSafeEqual } from "node:crypto";
import { NAMES } from "../pitch-server/names.ts";
import { LANE, VARIANT_ID, sidesIn } from "../pitch-server/variants.ts";
import { keptEmotesOf, tallyOf } from "./emotes.ts";
import { ApiError, LIMITS, PITCH_CODE, asciiJson, isObject } from "./checks.ts";
import type { Fields, LoggedAction, Message } from "./types.ts";

// a mode, one of its games (kubb99) or a scene, as a pick names them
const PICKED = /^[a-z][a-z0-9-]{0,23}$/;

export const SIGNATURE = /^sha256=([0-9a-f]{64})$/;
const HEX64 = /^[0-9a-f]{64}$/;
// an account's id (accounts.ts): 12 random bytes, base64url
const ACCOUNT_ID = /^[A-Za-z0-9_-]{16}$/;

// The signature check: HMAC-SHA256 of the exact bytes received, compared in constant time.
// `raw` is a Buffer; `header` the x-pitch-signature value. Never parses the body.
export function signatureValid(
  raw: Buffer,
  header: string | undefined,
  secret: string | null,
) {
  if (typeof secret !== "string" || !secret) return false;
  const m = SIGNATURE.exec(typeof header === "string" ? header.trim() : "");
  if (!m) return false;
  const want = createHmac("sha256", secret).update(raw).digest();
  const got = Buffer.from(m[1], "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

// The header a sender puts on `raw` (tests and tools; the pitch server has its own).
export const sign = (raw: Buffer, secret: string) =>
  `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

const bad: (message: any) => never = (message) => {
  throw new ApiError("bad-message", message);
};
const int = (x: number | string, lo = 0) => Number.isSafeInteger(x) && x >= lo;
const utf8 = (s: string) => Buffer.byteLength(s, "utf8");
const isHash = (h: string) =>
  (typeof h === "string" && h.length > 0 && h.length <= 128) ||
  (typeof h === "number" && Number.isFinite(h));

// A lobby push's `who`: a generated player name, or a typed one in the shape the api
// takes (letters, digits, spaces and a few marks; at most 32 characters). Else null.
const TYPED_WHO = /^[\p{L}\p{N}][\p{L}\p{N} '’.-]{0,31}$/u;
export function shownWho(who: string | undefined) {
  if (typeof who !== "string") return null;
  if (NAMES.passes("player", who)) return who;
  return TYPED_WHO.test(who) && !/\s{2}/.test(who) && who.trim() === who
    ? who
    : null;
}

// The envelope, checked against its own key and the idempotency-key header. Returns
// { pitch, made, k, topic, sent, body } with `body` checked for its topic. Throws a
// bad-message ApiError: a signed push this function cannot read is a bug in one of the
// two, and the pitch keeps retrying it until a fixed receiver takes it.
export function readPush(
  text: Buffer | string,
  idempotencyKey: string,
  limits: any = LIMITS,
) {
  let env;
  try {
    env = JSON.parse(text as string);
  } catch {
    bad("A push is JSON.");
  }
  if (!isObject(env) || env.v !== 1) bad("A push is { v: 1, ... }.");
  const { pitch, made, k, topic, body } = env;
  // when the pitch sent this attempt: only for the log's delay figures
  const sent = int(env.sent, 1) ? env.sent : null;
  // the retired dev Worker marked its pushes `dev: true`; the production Worker never
  // has, and no push is taken with the field now
  if (env.dev !== undefined) bad("A push has no `dev` field.");
  if (typeof pitch !== "string" || !PITCH_CODE.test(pitch))
    bad("`pitch` is not a pitch code.");
  if (!int(made, 1)) bad("`made` must be the pitch's epoch ms.");
  if (typeof k !== "string" || k.length > 64) bad("`k` must be the push key.");
  if (idempotencyKey !== `${pitch}:${made}:${k}`)
    bad("The idempotency-key header must be <pitch>:<made>:<k>.");
  if (!isObject(body) || body.pitch !== pitch)
    bad("`body` must be the push for this pitch.");
  // a game mode's pitch says so on every push (API.md "Modes"); Kubb's never does
  const { variant } = body;
  if (
    variant !== undefined &&
    (typeof variant !== "string" || !VARIANT_ID.test(variant))
  )
    bad("`body.variant` must be a game mode's id.");
  const named = variant ? { variant } : {};
  // the pitch was made: its host's name, for the link's preview before any match
  if (topic === "open") {
    if (k !== "open") bad("An open's key is open.");
    const host = body.host ?? null;
    if (host !== null && (typeof host !== "string" || host.length > 40))
      bad("`body.host` must be a name or null.");
    // the commitment of the member who made it (API.md "Pitch places"); absent from a
    // pitch server older than it
    const maker = body.maker ?? null;
    if (maker !== null && (typeof maker !== "string" || !HEX64.test(maker)))
      bad("`body.maker` must be a sha256, hex.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: { pitch, host, maker, ...named },
    };
  }
  // the pitch server reads a pitch's record when the pitch opens (API.md "Pushes",
  // Throwing Wood 3.0): nothing in the body but the code, and nothing kept
  if (topic === "record") {
    if (!/^record:\d{1,16}$/.test(k)) bad("A record's key is record:<time>.");
    return { pitch, made, k, topic, sent, body: { pitch } };
  }
  // people came to the pitch's lobby (API.md "Watch a pitch"): how many players are on
  // it, and, from the pitch servers that know them, the signed-in accounts among them
  if (topic === "lobby") {
    if (!/^lobby:\d{1,16}$/.test(k)) bad("A lobby's key is lobby:<time>.");
    if (!int(body.people, 1) || body.people > 64)
      bad("`body.people` must be how many players are on.");
    const accounts = body.accounts ?? [];
    if (
      !Array.isArray(accounts) ||
      accounts.length > 64 ||
      !accounts.every((a) => typeof a === "string" && ACCOUNT_ID.test(a))
    )
      bad("`body.accounts` must be a list of account ids.");
    // the player who came, as the lobby shows them (pitch server 41, 2026-12-19): a
    // name that is not one the api would show is left out, never refused, so the
    // push still goes with how many are on
    const who = shownWho(body.who);
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: { pitch, people: body.people, accounts, who },
    };
  }
  // the host took a signed-in player off the pitch (API.md "Pitches with a PIN")
  if (topic === "removed") {
    if (!/^removed:\d{1,16}$/.test(k))
      bad("A removal's key is removed:<time>.");
    if (typeof body.account !== "string" || !ACCOUNT_ID.test(body.account))
      bad("`body.account` must be an account id.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: { pitch, account: body.account },
    };
  }
  // emotes sent while no match ran, due before any `keep` carried them (API.md
  // "Emotes", PROTOCOL.md section 5 "emote"): checked, what does not pass left out
  if (topic === "tally") {
    if (!/^tally:\d{1,16}$/.test(k)) bad("A tally's key is tally:<time>.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: { pitch, tally: tallyOf(body.tally), ...named },
    };
  }
  // the host picked what the pitch plays (pitch server 77; API.md "What a pitch plays"):
  // a mode, one of its games and a scene, or Kubb and a scene
  if (topic === "game") {
    const { pick, at } = body;
    if (!int(at, 1) || k !== `game:${at}`) bad("A game's key is game:<time>.");
    if (!isObject(pick)) bad("`body.pick` must be what is played.");
    const id = (v: any) =>
      v === undefined || v === null
        ? null
        : typeof v === "string" && PICKED.test(v)
          ? v
          : bad("`body.pick` must name a mode, a game and a scene.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: {
        pitch,
        at,
        pick: {
          variant: id(pick.variant),
          game: id(pick.game),
          scene: id(pick.scene),
        },
        ...named,
      },
    };
  }
  if (!int(body.n, 1)) bad("`body.n` must be the match number.");
  // a mode's match waits on a player who is away (pitch server 52; API.md "Your turn")
  if (topic === "turn") {
    if (!variant) bad("Only a game mode's pitch says whose turn it is.");
    if (!int(body.seq, 0) || k !== `turn:${body.n}:${body.seq}`)
      bad("A turn's key is turn:<n>:<seq>.");
    if (body.side !== "A" && body.side !== "B")
      bad("`body.side` must be A or B.");
    if (!int(body.head, body.seq))
      bad("`body.head` must be the last action's.");
    const { n, seq, head, side } = body;
    const accounts = watchedOf(body.accounts, 12);
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: { pitch, n, seq, head, side, accounts, variant },
    };
  }
  if (topic === "start") {
    if (k !== `start:${body.n}`) bad("A start's key is start:<n>.");
    checkSnap(body.snap, limits);
    if (!isObject(body.meta ?? {})) bad("`meta` must be an object.");
    if (utf8(JSON.stringify(body.meta ?? {})) > limits.metaBytes)
      bad("`meta` is too big.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: {
        ...body,
        meta: body.meta ?? {},
        accounts: accountsOf(body.accounts, lanesOf(body)),
      },
    };
  }
  if (topic === "act") {
    if (!int(body.seq, 1)) bad("`body.seq` must be the action's sequence.");
    if (k !== `act:${body.n}:${body.seq}`)
      bad("An act's key is act:<n>:<seq>.");
    if (!isObject(body.a)) bad("`body.a` must be the action.");
    if (!isHash(body.h)) bad("`body.h` must be the hash after the action.");
    checkSnap(body.snap, limits);
    return { pitch, made, k, topic, sent, body };
  }
  if (topic === "keep") {
    if (k !== `keep:${body.n}`) bad("A keep's key is keep:<n>.");
    if (!int(body.at, 1)) bad("`body.at` must be when the match ended.");
    if (!isObject(body.meta ?? {})) bad("`meta` must be an object.");
    if (
      !Array.isArray(body.log) ||
      body.log.length > limits.logMax ||
      !body.log.every((e: LoggedAction) => isObject(e) && isObject(e.a))
    )
      bad("`log` must be a list of { a, h, ts }.");
    return {
      pitch,
      made,
      k,
      topic,
      sent,
      body: {
        ...body,
        meta: body.meta ?? {},
        accounts: accountsOf(body.accounts, lanesOf(body)),
        badge: badgeOf(body),
        watched: watchedOf(body.watched),
        // the emotes kept with the match and those sent between matches (API.md
        // "Emotes"): checked, what does not pass left out, never refused
        emotes: keptEmotesOf(body.emotes, undefined, lanesOf(body)),
        tally: tallyOf(body.tally),
      },
    };
  }
  bad(
    "`topic` must be start, act, keep, open, lobby, game, record, removed, tally or turn.",
  );
}

// Each seat's account, as the pitch names them in a `start` or `keep` (PROTOCOL.md
// section 3b): { A: [acct | null], B: [...] }, each side in the match header's order, an
// account a 16-character id. Null when there is none, or it is not that shape (the push
// is still taken: a match's record is worth more than its accounts).
const ACCOUNT = /^[A-Za-z0-9_-]{16}$/;
// Whether a push may name its seats by lane, A to H: a game mode's alone. A game of two
// has the two sides, and a Kubb match never more.
const lanesOf = (body: any) => typeof body.variant === "string";
const seatKeys = (x: any, lanes: boolean) =>
  Object.keys(x).every(
    (k) => k === "A" || k === "B" || (lanes && LANE.test(k)),
  );
export function accountsOf(x: any, lanes = false) {
  if (!isObject(x) || !seatKeys(x, lanes)) return null;
  const out: Record<string, any> = {};
  let any = false;
  for (const side of sidesIn(x)) {
    const list = x[side] ?? [];
    if (!Array.isArray(list) || list.length > 12) return null;
    for (const a of list) {
      if (a === null) continue;
      if (typeof a !== "string" || !ACCOUNT.test(a)) return null;
      any = true;
    }
    out[side] = [...list];
  }
  return any ? out : null;
}

// A keep's `watched` (pitch server 33; API.md "Your games"): the signed-in observers on
// the pitch as the match ended, at most `max` account ids, each once. Anything else, a
// longer list included, is none (the push is still taken).
export function watchedOf(list: any, max = 50) {
  if (!Array.isArray(list) || list.length > max) return [];
  if (!list.every((a) => typeof a === "string" && ACCOUNT.test(a))) return [];
  return [...new Set(list)];
}

// What a `keep` carries for badges (PROTOCOL.md "Pushes", API.md "Badges"): `host` the
// account of the member who started the match, `series` the pitch's best of as the match
// started ({ of, games: [{ n, win }] }, the games before it), `seats` each seat's key's
// commitment ({ A: [hex | null], B }, for claiming a match: API.md "Claiming a match"),
// `beta` each seat played from a TestFlight build ({ A: [bool], B }, pitch server 37).
// Each part that is not that shape is left out (the push is still taken); null when
// none is there.
export function badgeOf(body: Message) {
  const out: Record<string, any> = {};
  if (typeof body?.host === "string" && ACCOUNT.test(body.host))
    out.host = body.host;
  const sr = body?.series;
  if (
    isObject(sr) &&
    [3, 5, 7].includes(sr.of) &&
    Array.isArray(sr.games) &&
    sr.games.length <= 7 &&
    sr.games.every(
      (g: { n: number; win: string }) =>
        isObject(g) &&
        Number.isSafeInteger(g.n) &&
        (g.win === "A" || g.win === "B"),
    )
  )
    out.series = {
      of: sr.of,
      games: sr.games.map((g: { n: number; win: string }) => ({
        n: g.n,
        win: g.win,
      })),
    };
  const lanes = lanesOf(body ?? {});
  // each seat's list as it came, or null: one of another shape, or with nothing in it
  const listed = (x: any, ok: (v: any) => boolean) => {
    if (!isObject(x) || !seatKeys(x, lanes)) return null;
    const lists = sidesIn(x).map((side): [string, any[]] => [
      side,
      x[side] ?? [],
    ]);
    return lists.every(
      ([, list]) => Array.isArray(list) && list.length <= 12 && list.every(ok),
    ) && lists.some(([, list]) => list.some(Boolean))
      ? Object.fromEntries(lists.map(([side, list]) => [side, [...list]]))
      : null;
  };
  const seats = listed(
    body?.seats,
    (c) => c === null || (typeof c === "string" && HEX64.test(c)),
  );
  if (seats) out.seats = seats;
  // the seats played from a TestFlight build (pitch server 37; API.md "Chips", the beta
  // bonus): { A: [bool], B }, kept only with at least one true
  const beta = listed(body?.beta, (b) => typeof b === "boolean");
  if (beta) out.beta = beta;
  return Object.keys(out).length ? out : null;
}

function checkSnap(snap: string, limits: Record<string, any>) {
  if (typeof snap !== "string" || !snap) bad("`snap` must be the snapshot.");
  if (utf8(snap) > limits.snapBytes) bad("`snap` is too big.");
}

// ---------- what a match's start info says, for share previews ----------

const LEVELS = ["beginner", "club", "pro"];
const teamName = (s: string | undefined) =>
  typeof s === "string" && s.trim() ? s.trim().slice(0, 40) : null;

// From a match's `meta` (or a replay): the team names, the side the computer
// played alone ("A" or "B") and its level. Only what a pitch's link shows (backend/pages:
// "Club Bot"). The level as the engine resolves it (session.lua newMatch): the side's
// player's own, else the match's `computer` setting (a pitch's empty side carries no
// player level: the engine's lobby.matchOptions), else the engine's default, Club (a
// normalized setup leaves the default out).
const ENGINE_LEVEL = "club"; // the engine's autothrow.tune.level
export function matchInfo(meta: Record<string, any>) {
  const setup = isObject(meta?.setup) ? meta.setup : null;
  let cpu = meta?.cpu ?? null;
  if (Array.isArray(cpu)) cpu = cpu.length === 1 ? cpu[0] : null;
  if (cpu !== "A" && cpu !== "B") cpu = null;
  const level =
    cpu && setup
      ? (setup.teams?.[cpu]?.players?.[0]?.level ??
        setup.computer ??
        ENGINE_LEVEL)
      : null;
  const names = {
    A: teamName(setup?.teams?.A?.name),
    B: teamName(setup?.teams?.B?.name),
  };
  return {
    names: names.A || names.B ? names : null,
    cpu,
    level: LEVELS.includes(level) ? level : null,
  };
}

// ---------- a pitch's state: the latest match as far as the pushes go ----------
//
//   { made, n, seq, over, snap, hash, names, cpu, level, rev, exp, sealed? }
//
// Pushes are ordered by (made, n, seq), a start being seq 0. A later made or n starts
// the state over; within one match an act moves it on only when its seq is higher; a
// start that comes after the match's first act adds what only it knows (names, the
// computer) and moves nothing back. A sealed state (a shared match) is never replaced.
// Returns the new state without rev and exp, or null when the push changes nothing.

export function mergeState(
  old: Record<string, any> | null,
  push: Record<string, any>,
) {
  const { made, n } = push;
  const seq = push.topic === "start" ? 0 : push.seq;
  const info: Fields =
    push.topic === "start"
      ? matchInfo(push.meta)
      : { names: null, cpu: null, level: null };
  const fresh = () => ({
    made,
    n,
    seq,
    over: push.over === true,
    snap: push.snap,
    hash: push.hash ?? null,
    ...info,
    // a game mode's match, and when it was last played (API.md "Modes")
    ...(push.variant ? { variant: push.variant, at: push.at ?? null } : {}),
  });
  if (!old) return fresh();
  if (old.sealed) return null;
  if (made < old.made) return null;
  if (made > old.made) return fresh();
  if (n < old.n) return null;
  if (n > old.n) return fresh();
  const next: Fields = { ...old };
  let changed = false;
  if (push.topic === "start") {
    for (const key of ["names", "cpu", "level"])
      if (next[key] == null && info[key] != null) {
        next[key] = info[key];
        changed = true;
      }
  } else if (seq > old.seq) {
    Object.assign(next, {
      seq,
      over: old.over || push.over === true,
      snap: push.snap,
      hash: push.hash ?? null,
      ...(push.variant ? { variant: push.variant, at: push.at ?? null } : {}),
    });
    changed = true;
  }
  if (!changed) return null;
  delete next.rev;
  delete next.exp;
  return next;
}

// The push's part in mergeState: { topic, made, n, seq?, over?, snap, hash?, meta? }.
export function statePush({
  made,
  topic,
  body,
}: {
  made: number;
  topic: string;
  body: Message;
}) {
  const mode = body.variant ? { variant: body.variant, at: body.ts } : {};
  return topic === "start"
    ? {
        ...mode,
        topic,
        made,
        n: body.n,
        snap: body.snap,
        hash: body.h0,
        meta: body.meta,
      }
    : {
        ...mode,
        topic,
        made,
        n: body.n,
        seq: body.seq,
        over: body.over === true,
        snap: body.snap,
        hash: body.h,
      };
}

// ---------- the kept replay ----------

// The engine's replay of a finished match from a `keep` push: the start info as the host
// sent it (`v`, `setup`, `engine`, `players`, `cpu`: the client's to fill), then the
// match number, the first hash, the log and the final hash. The final snapshot is not in
// a keep: it comes with the action that ended the match and is put beside it
// (`snap`, read back by the replay endpoint). Returns { text, hash, info } or { why }
// when it is over the limit.
export function keptReplay(body: Message, limits: any = LIMITS) {
  const log = body.log.map((e: LoggedAction) => ({
    a: e.a,
    h: e.h ?? null,
    ts: e.ts ?? null,
    // who sent it (pitch server 65), for the check of the match
    ...(Number.isSafeInteger(e.by) ? { by: e.by } : {}),
  }));
  const last = log.length ? log[log.length - 1].h : body.h0;
  // (`removed` is the pitch server's to say, never the start info's)
  const { removed: _, ...meta } = body.meta ?? {};
  const replay = {
    ...meta,
    ...(body.removed === true ? { removed: true } : {}),
    n: body.n,
    h0: body.h0 ?? null,
    log,
    hash: last ?? null,
  };
  const text = asciiJson(replay);
  if (text.length > limits.replayBytes) return { why: "too-long" };
  return { text, hash: replay.hash, info: matchInfo(body.meta) };
}

// Whether the host took a player off during the match of a kept replay's text (pitch
// server 65): it counts for nobody (API.md "Verified results").
export function playerRemoved(text: string) {
  try {
    return JSON.parse(text)?.removed === true;
  } catch {
    return false;
  }
}

// The replay as served: the kept text with the final snapshot set on it (last, so it
// wins over any `snap` the text has). `text` is a JSON object's text, `snap` a string.
export function withSnap(text: string, snap: string) {
  const body = text.trim().slice(1, -1).trim();
  return `{${body ? `${body},` : ""}"snap":${asciiJson(snap)}}`;
}

// match n's own replay item (dynamo-store.ts), one a match number
export const gameKey = (n: number) => `game#${String(n).padStart(4, "0")}`;

// One finished match as a pitch's list of games shows it (`games` in the replay
// answer, API.md): its number, when it ended, the winning side, its turns and the
// sides' names, read from its final snapshot. Nothing else: no member ids.
export function gameLine({
  n,
  v,
  snap,
  variant = null,
}: {
  n: number;
  v: number;
  snap: string;
  variant?: string | null;
}) {
  let g: any = null;
  try {
    g = JSON.parse(snap)?.save?.game;
  } catch {}
  // a generated name, as the pitch's link shows it (backend/pages), else null
  const side = (k: string) => {
    const t = g?.teams?.[k];
    const players = Array.isArray(t?.players) ? t.players.length : 1;
    const s = typeof t?.name === "string" ? t.name.trim() : "";
    return s && NAMES.teamPasses(s, players) ? s : null;
  };
  return {
    n,
    v,
    winner: g?.winner === "A" || g?.winner === "B" ? g.winner : null,
    turn: Number.isInteger(g?.turn) ? g.turn : null,
    names: { A: side("A"), B: side("B") },
    ...(variant ? { variant } : {}),
  };
}

// The table key of a replay's half item: one a match, so a later match's pushes never drop one still being put
// together: half#<made, 13 digits>#<n, 4 digits>.
export const halfKey = ({ made, n }: { made: number; n: number }) =>
  `half#${String(made).padStart(13, "0")}#${String(n).padStart(4, "0")}`;

// The table key of a match's snapshot after its action `seq` (API.md "Checked in
// sections"): pos#<made, 13 digits>#<n, 4 digits>#<seq, 6 digits>.
export const positionKey = ({
  made,
  n,
  seq,
}: {
  made: number;
  n: number;
  seq: number;
}) =>
  `pos#${String(made).padStart(13, "0")}#${String(n).padStart(4, "0")}#${String(seq).padStart(6, "0")}`;

// The S3 key a recorded push is kept under, so a retried push lands on the same object:
//   games/pitch/<code>/<made, 13 digits>/<n, 4 digits>-<seq, 6 digits>.json.gz
// (a start is seq 0). "pitch" cannot be a pitch code (codes are 8 to 24 characters).
export function pushKey({
  pitch,
  made,
  topic,
  body,
}: {
  pitch: string;
  made: number;
  topic: string;
  body: Message;
}) {
  const seq = topic === "start" ? 0 : body.seq;
  return `games/pitch/${pitch}/${String(made).padStart(13, "0")}/${String(body.n).padStart(4, "0")}-${String(seq).padStart(6, "0")}.json.gz`;
}
