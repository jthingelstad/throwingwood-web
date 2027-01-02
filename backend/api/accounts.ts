import { rewardRoutes } from "./account-rewards.ts";
// Accounts (Throwing Wood 2.1, the social release; Jamie, 2026-12-08): an email address
// that no other player sees, and a player card (a generated name, one of the nine scene
// kings, a city) that the players on a pitch with you will see. Optional: every mode
// works without one. Signing in is a link or a six-digit code by mail, both good for 15
// minutes; a session is a cookie, 14 days from last use and 90 at most. The contract is
// backend/api/API.md "Accounts"; the rows are "The accounts table".
//
// Everything outside runs through what createAccounts is given, so the tests and the
// local stand-in never send mail or call out:
//
//   store            accounts-store.ts (memory or DynamoDB)
//   sendMail({ to, subject, text, html })                    the sign-in mail (SES)
//   turnstile(token, ip) -> "pass" | "fail"                  Cloudflare's check; throws
//                                                            when it could not be asked
//   turnstileMode    "observe" (log the answer, refuse nothing) or "enforce"
//   newsletter       { subscribe(email) -> { created }, unsubscribe(email), remove(email) }
//                    (Buttondown; `created` false when the address was on the list already)
//   places(q, count) -> [{ name, region, country, lat, lon }] (Open-Meteo's geocoding)
//   names            backend/pitch-server/names.ts's check over the engine's words
//   cookie           { name, secure }: "__Host-tw_session" and Secure on https, the
//                    stand-in's "tw_session" without Secure on http://127.0.0.1
//   signinOrigin     where the mailed link points: https://play.throwingwood.com
//   cardKey() -> string | null   the key player cards are signed with (the pitches
//                    stack's throwing-wood/card-key, cached), or null: no cards made
//   pitches          the pitches table's store (core.ts's), for a pitch's `open` item
//                    (its maker's commitment) and state (its level); social.ts
//   badges           badges.ts's createBadges, or null: account/badges and
//                    account/claim answer 503 badges-off, and cards carry no badges
//
// Codes, tokens and addresses are kept only as hashes where they are keys; nothing here
// logs an address, a token, a code or an account id. The `product` lines it writes
// (account-start, account-verify, account-delete) carry only how it went.

import { accountRecovery } from "./account-recovery.ts";
import { steamPairing, clearReservations } from "./steam-pair.ts";
import { appleFlow } from "./apple-flow.ts";
import { appleLifecycle } from "./apple-lifecycle.ts";
import { errorLine } from "../log.ts";
import { closed, closeGate, openGate } from "./social-writes.ts";
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { ApiError, PITCH_CODE, asciiJson, isObject } from "./checks.ts";
import { CARD, CARD_CHANNELS, signCard } from "../pitch-server/card.ts";
import {
  MODES_SK,
  TURN_NOTICES_SK,
  modesIndex,
  mayKeepHome,
  effectiveModes,
  modesEnded,
  modesOfRow,
} from "./modes-flag.ts";
import { ENGINES_SK, enginesIndex, enginesOf } from "./engines-flag.ts";
import { SOCIAL_LIMITS, createSocial, socialRoute } from "./social.ts";
import { signinMail } from "./signin-mail.ts";
import {
  privateLanguages,
  saveLanguage,
  noticeLanguage,
} from "./account-language.ts";
import {
  TAG_ALPHABET,
  TAG_LENGTH,
  createTags,
  newTag,
  playerTarget,
} from "./tags.ts";
import { TYPED_LIMITS, createTypedNames } from "./typed-names.ts";
import { createSheets } from "./sheets.ts";
import { isRecording } from "./records.ts";
import { createEmotes, withCardBits } from "./emotes.ts";
import type {
  AccountsStore,
  ActiveRow,
  ApiReply,
  ApiRequest,
  Headed,
  HomeStart,
  LoginRow,
  Message,
  ModePolicy,
  PitchStore,
  Provider,
  Row,
  SignInProof,
  Verified,
} from "./types.ts";

// The sign-in mail (signin-mail.ts), exported here as before.
export { signinMail };

// The build channel a request's app says it is (API.md "Badges", the Tester badge, and
// "Chips", the beta bonus): `x-throwing-wood-channel`, one the api knows
// ("testflight"), or null. A browser (it sends Origin) is never a test build. A claim,
// not a proof.
export function buildChannel(req: Headed) {
  const channel = req?.headers?.["x-throwing-wood-channel"];
  if (typeof channel !== "string") return null;
  if (typeof req.headers?.origin === "string" && req.headers.origin !== "")
    return null;
  const said = channel.trim().toLowerCase();
  return CARD_CHANNELS.includes(said) ? said : null;
}
export const isBetaBuild = (req: Headed) =>
  ["testflight", "play-beta"].includes(buildChannel(req) ?? "");

export const ACCOUNT_LIMITS = Object.freeze({
  bodyBytes: 4 * 1024, // a whole request body to an account route
  loginTtl: 15 * 60, // seconds a sign-in link and its code are good for
  codeTries: 5, // wrong codes that end a login
  sessionIdle: 14 * 24 * 3600, // a session lasts this long from its last use
  sessionMax: 90 * 24 * 3600, // and never longer than this from its making
  sessionTouch: 3600, // its last use is written at most this often
  linksPerAddressHour: 5, // sign-in mails to one address an hour
  linksPerNetworkHour: 20, // sign-in mails asked for from one network an hour
  linksPerNetworkDay: 200, // and from one wider network (wideNetworkOf) a UTC day
  mailsPerDay: 2000, // sign-in mails a UTC day, every address together
  newMailsPerDay: 1500, // of them, to addresses with no player: the rest is the players'
  verifiesPerNetworkHour: 60, // links and codes tried from one network an hour
  appleStartsPerNetworkHour: 600, // Apple challenges, and as many cancels, from one network an hour
  placesPerNetworkHour: 120, // city searches from one network an hour
  changesPerAccountHour: 60, // card and newsletter changes to one account an hour
  // a typed name for the card at most this often a day (API.md "Typed names")
  renamesPerAccountDay: TYPED_LIMITS.renamesPerAccountDay,
  cardTokensPerAccountHour: 120, // player cards made for one account an hour
  // signing in a TV (API.md "Signing in a TV")
  deviceTtl: 10 * 60, // seconds a TV's code is good for
  devicePollSeconds: 5, // how often the TV asks whether it was confirmed
  devicesPerNetworkHour: 10, // TV codes asked for from one network an hour
  deviceConfirmsPerAccountHour: 10, // TV codes one account confirms (or tries) an hour
  devicePollsPerNetworkHour: 1500, // TV asks from one network an hour (two TVs at 5 s)
  placesMax: 8, // cities a search answers
  sheetsPerAccountHour: 120, // score sheets one account reads an hour (account/sheet)
  homesPerAccountHour: 240, // account/home reads one account makes an hour
  newsPerAccountHour: 120, // account/news reads and seens one account makes an hour
  // One device in use at a time (API.md "The device in use"): the device that acted last
  // keeps the account this long after its last act on a pitch, then another device's
  // act takes it without asking (a card is renewed about hourly while on a pitch)
  useIdle: 75 * 60,
  usesPerAccountHour: 60, // USE HERE taps one account makes an hour
  usePitchesMax: 8, // pitches a release goes to when the account moves
});

// The header a client sends on its signed-in calls to say it knows the device in use
// (API.md "The device in use"): `x-throwing-wood-active: 1`. A client without it (the
// 3.2 apps) is let through and never takes the account or is refused.
export const ACTIVE_HEADER = "x-throwing-wood-active";

// A session's device mark (API.md "The device in use"): 16 hex characters of its key's
// hash, on its cards as `d`, so the pitch can tell the device that is no longer in use
// from the one that is. Never the session key, and nothing to sign in with.
export const deviceMark = (sk: string) => hash("device", sk).slice(0, 16);

// The nine scene kings: the engine's scene catalogue (core/scenes, its `id`s; held to
// the vendored engine by tests/api/accounts.test.mjs). day is Park, night Camping, neon
// Techno.
export const KINGS = Object.freeze([
  "day",
  "beach",
  "night",
  "tournament",
  "court",
  "snow",
  "bw",
  "neon",
  "mars",
]);

// The avatars a card may show (Throwing Wood 2.1.2; Jamie, 2026-12-09: any of the 28):
// engine renders shipped as static files, `<scene>-<piece>` with an optional `-b`, exactly
// public/art/manifest.json's `avatars[].id` (held to it by tests/api/accounts.test.mjs).
// Never free text, an upload or a URL.
export const AVATARS = Object.freeze(
  KINGS.flatMap((scene) => [
    `${scene}-king`,
    `${scene}-kubb`,
    ...(scene === "neon" ? ["neon-kubb-b"] : []),
    `${scene}-baton`,
  ]),
);
// A card's `king`: one of the 28 avatars, or, as a card saved before them still says, a
// scene id alone (its king: "mars" is "mars-king").
export const cardKing = (v: number | string | null | undefined) =>
  typeof v === "string" && (AVATARS.includes(v) || KINGS.includes(v));

// The routes, by path below /api, and the methods each takes.
export const ACCOUNT_ROUTES: Record<string, string[]> = Object.freeze({
  "/account/start": ["POST"],
  "/account/link": ["GET"],
  "/account/verify": ["POST"],
  "/account/create": ["POST"],
  "/account/recovery/start": ["POST"],
  "/account/recovery/verify": ["POST"],
  "/account/disconnect/check": ["POST"],
  "/account/disconnect": ["POST"],
  "/account/apple/challenge": ["POST"],
  "/account/apple/verify": ["POST"],
  "/account/apple/create": ["POST"],
  "/account/apple/link": ["POST"],
  "/account/apple/cancel": ["POST"],
  "/account/apple/notify": ["POST"],
  "/account/steam": ["POST"],
  "/account/steam/link": ["POST"],
  "/account/steam/pair/start": ["POST"],
  "/account/steam/pair/approve": ["POST"],
  "/account/steam/pair/poll": ["POST"],
  "/account/steam/pair/finish": ["POST"],
  "/account/steam/pair/cancel": ["POST"],
  "/account": ["GET", "DELETE"],
  "/account/home": ["GET"],
  "/account/card": ["PUT"],
  "/account/card-token": ["POST"],
  "/account/language": ["PUT"],
  "/account/newsletter": ["PUT"],
  "/account/turn-notices": ["PUT"],
  "/account/signout": ["POST"],
  "/account/tv": ["POST"],
  "/account/tv/confirm": ["POST"],
  "/account/tv/poll": ["POST"],
  "/account/export": ["GET"],
  "/account/badges": ["GET"],
  "/account/chips": ["GET"],
  "/account/chips/match": ["POST"],
  "/account/news": ["GET"],
  "/account/news/seen": ["POST"],
  "/account/emotes": ["GET"],
  "/account/emotes/buy": ["POST"],
  "/account/emotes/fav": ["PUT"],
  "/account/claim": ["POST"],
  "/account/use-here": ["POST"],
  "/account/sheet": ["GET"],
  "/places": ["GET"],
});

// Every account call (ACCOUNT_ROUTES, and social.ts's places, near me, watch list and
// devices): its name in the request log, never a pitch code, and the methods it takes;
// null when the path is none of them.
export function accountRoute(path: string) {
  if (Object.hasOwn(ACCOUNT_ROUTES, path))
    return { name: path.slice(1), methods: ACCOUNT_ROUTES[path] };
  return socialRoute(path);
}

const EMAIL_MAX = 254;
// one plain address: printable ASCII with no space, quote, comma, angle bracket or
// backslash (nothing that could read as a second address or a header), one @, a dot in
// the domain
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const CODE = /^[0-9]{6}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const ID = /^[A-Za-z0-9_-]{16}$/; // 12 random bytes, base64url

// A TV's code (API.md "Signing in a TV"): a tag's 8 characters, typed or scanned with
// spaces, dashes, a "#" or in lower case; null when it is not one.
export function deviceCode(text: string) {
  if (typeof text !== "string" || text.length > 20) return null;
  const c = text.replace(/[\s#-]/g, "").toUpperCase();
  return c.length === TAG_LENGTH &&
    [...c].every((ch) => TAG_ALPHABET.includes(ch))
    ? c
    : null;
}

export const hash = (kind: string, value: string) =>
  createHash("sha256").update(`${kind}:${value}`).digest("hex");

// Two hex hashes, compared in constant time.
export function sameHash(a: string, b: string) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length)
    return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// An address as it is kept and compared: trimmed, lower case. Null when it is not one.
export function emailOf(x: number | string | null | undefined) {
  if (typeof x !== "string") return null;
  const e = x.trim().toLowerCase();
  return e.length <= EMAIL_MAX && EMAIL.test(e) ? e : null;
}

// The network a request came from, for the per-network limits: an IPv4 address's /24,
// an IPv6 address's /64. Null when there is none.
export function networkOf(ip: string | null | undefined) {
  if (typeof ip !== "string" || !ip) return null;
  let a = ip.trim().replace(/^\[|\]$/g, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (mapped) a = mapped[1];
  if (/^\d+\.\d+\.\d+\.\d+$/.test(a)) return a.split(".").slice(0, 3).join(".");
  if (!a.includes(":")) return null;
  const [head, tail = ""] = a.split("::");
  const h = head ? head.split(":") : [];
  const t = a.includes("::") && tail ? tail.split(":") : [];
  const groups = a.includes("::")
    ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t]
    : h;
  return groups
    .slice(0, 4)
    .map((g) => g.toLowerCase().replace(/^0+(?=.)/, ""))
    .join(":");
}

// The wider network for what is counted over a day: an IPv6 address's /48, as one line
// may be given many /64s; an IPv4 address's /24 as above.
export function wideNetworkOf(ip: string | null | undefined) {
  const n = networkOf(ip);
  return n?.includes(":") ? n.split(":").slice(0, 3).join(":") : n;
}

// Coordinates to 0.1 degree (about 10 km): enough for "near me", not enough to find
// anyone.
export const round1 = (x: number) => Math.round(x * 10) / 10;

const text = (x: string | undefined, max: number, min = 0) =>
  typeof x === "string" &&
  [...x].length >= min &&
  [...x].length <= max &&
  !/[\u0000-\u001f\u007f]/.test(x);

// A city as the api answers it, or null when `c` is not one.
export function cityOf(c: any) {
  if (!isObject(c)) return null;
  const { name, region = "", country, lat, lon } = c;
  if (!text(name, 80, 1) || !text(region, 80) || !text(country, 60, 1))
    return null;
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  return { name, region, country, lat: round1(lat), lon: round1(lon) };
}

const sameCity = (
  a: {
    country: string;
    lat: number;
    lon: number;
    name: string;
    region: string;
  },
  b: {
    country: string;
    lat: number;
    lon: number;
    name: string;
    region: string;
  },
) =>
  a.name === b.name &&
  a.region === b.region &&
  a.country === b.country &&
  a.lat === b.lat &&
  a.lon === b.lon;

const fail: (code: any, message: any) => never = (code, message) => {
  throw new ApiError(code, message);
};

// The session slots (API.md "The session"), each one sign-in at a time: the phone's or
// browser's, the Apple TV's and Kubb: Pitchside's. A session row says which.
export const SLOTS = Object.freeze(["primary", "tv", "pitchside"]);
// the device in use on the account's `active` row (API.md "The device in use"): its
// session key, when it last acted on a pitch (seconds) and that pitch's code. Its move
// number, `useN`, stays.
const USE_FIELDS = ["use", "useAt", "usePitches"];
const PROVIDERS = ["apple", "steam"];
const slotOf = (row: Row) =>
  row.pitchside ? "pitchside" : row.tv ? "tv" : "primary";

export function createAccounts({
  policy,
  store,
  sendMail,
  turnstile = null,
  turnstileMode = "observe",
  verifySteam = null,
  appleService = null,
  identityFlags = {},
  newsletter = null,
  places,
  names,
  cookie = { name: "__Host-tw_session", secure: true },
  signinOrigin = "https://play.throwingwood.com",
  cardKey = async () => null,
  // who is on each pitch now (pitch-list.ts liveReader), or null: no live read
  live = null,
  // tells a pitch that a device is no longer in use (release.ts pitchReleaser):
  // async ({ pitch, acct, d, at }) -> void, never a failure; null: no pitch is told
  release = null,
  pitches = null!,
  badges = null,
  // asks again for the game modes' matches that wait for a check (mode-checks.ts), or null
  modeChecks = null,
  // typed names (typed-names.ts): { judge, on }, or null: only made names
  typedNames = null,
  // a game's score sheet (sheets.ts): { readGame, renderSheet, engines }; without
  // them a sheet that has to be made answers 503 unavailable
  sheets = null,
  // deletes a deleted account's one-device recordings from the games bucket
  // (records.ts s3GameEraser): async (keys) -> n, throwing when any is left; null: none
  // are kept here (the tests' memory records pass theirs)
  eraseGames = null,
  // emotes (emotes.ts, API.md "Emotes"): createEmotes's options (the tests' `chipsOn`);
  // emotes are open wherever chips are (badges with chips)
  emotes: emoteOptions = {},
  // Web Push's public key (webpush.ts), or null: GET account/device/web-key is 503
  webPushKey = async () => null,
  limits = ACCOUNT_LIMITS,
  socialLimits = SOCIAL_LIMITS,
  now = Date.now,
  random = (n) => randomBytes(n),
  code6 = () => String(randomInt(0, 1_000_000)).padStart(6, "0"),
  log = () => {},
  did = () => {},
}: {
  policy?: ModePolicy;
  store: AccountsStore;
  sendMail?: (...args: any[]) => any;
  turnstile?: ((...args: any[]) => any) | null;
  turnstileMode?: string;
  verifySteam?: ((...args: any[]) => any) | null;
  appleService?: {
    client: (...args: any[]) => any;
    exchange: (...args: any[]) => any;
    notification: (...args: any[]) => any;
    open: (...args: any[]) => any;
    revoke: (...args: any[]) => any;
    seal: (...args: any[]) => any;
  } | null;
  identityFlags?: {
    accountRecovery?: boolean;
    appleCreate?: boolean;
    appleLink?: boolean;
    appleSignIn?: boolean;
    appleWeb?: boolean;
    steamPair?: boolean;
  };
  newsletter?: {
    remove: (...args: any[]) => any;
    subscribe: (...args: any[]) => any;
    unsubscribe: (...args: any[]) => any;
  } | null;
  places?: (...args: any[]) => any;
  names: {
    hash: string;
    isDefault: (...args: any[]) => any;
    kinds: string[];
    passes: (...args: any[]) => any;
    rules: number;
    teamPasses: (...args: any[]) => any;
    valid: (...args: any[]) => any;
    version: number;
  };
  cookie?: { name: string; secure: boolean };
  signinOrigin?: string;
  cardKey?: (...args: any[]) => any;
  live?: ((...args: any[]) => any) | null;
  release?: ((...args: any[]) => any) | null;
  pitches: PitchStore;
  badges?: Record<string, any> | null;
  modeChecks?: {
    again: (...args: any[]) => any;
    ask: (...args: any[]) => any;
    look: (...args: any[]) => any;
  } | null;
  typedNames?: {
    judge: (...args: any[]) => any;
    on: (...args: any[]) => any;
  } | null;
  sheets?: {
    engines: string[];
    readGame: ((...args: any[]) => any) | null;
    renderSheet: ((...args: any[]) => any) | null;
  } | null;
  eraseGames?: ((...args: any[]) => any) | null;
  emotes?: { chipsOn?: (...args: any[]) => any; rules?: Record<string, any> };
  webPushKey?: (...args: any[]) => any;
  limits?: any;
  socialLimits?: Record<string, any>;
  now?: (...args: any[]) => any;
  random?: (...args: any[]) => any;
  code6?: (...args: any[]) => any;
  log?: (...args: any[]) => any;
  did?: (...args: any[]) => any;
}) {
  if (!["observe", "enforce"].includes(turnstileMode))
    throw new Error("TURNSTILE_MODE is observe or enforce");
  const seconds = () => Math.floor(now() / 1000);
  const lifecycle = appleLifecycle({
    store,
    service: appleService,
    seconds,
    hash,
    emailOf,
    newsletter,
    random,
  });
  const failed = (where: string, error: any) => log(errorLine(where, error));
  // tags (tags.ts, API.md "Tags"): an account's, a lasting pitch's, a kept game's
  const tags = createTags({ store, now });
  // emotes (emotes.ts, API.md "Emotes"): bought with chips, so only where chips are
  const emotes = badges?.chips
    ? createEmotes({ store, now, log, did, ...emoteOptions })
    : null;

  // ---------- limits ----------

  // One more on an hour's (or a day's) counter for `what` of `key` (a hash, never the
  // thing itself); over the cap: 429 slow-down. A counter that cannot be written lets
  // the request in: the other limits still hold.
  async function within(
    what: string,
    key: string | null,
    cap: number,
    span = 3600,
  ) {
    if (!(await counted(what, key, cap, span))) slowDown();
  }
  const slowDown = () =>
    fail("slow-down", "That is a lot of tries. Wait a while and try again.");
  // Whether a counter is at its cap already, without counting.
  async function spent(
    what: string,
    key: string | null,
    cap: number,
    span: number,
  ) {
    const window = Math.floor(seconds() / span);
    const row = await store.get(`limit#${what}#${key}`, String(window));
    return (row?.n ?? 0) >= cap;
  }
  // The same, answered: whether it is within the cap.
  async function counted(
    what: string,
    key: string | null,
    cap: number,
    span = 3600,
  ) {
    if (key == null) return true;
    const t = seconds();
    const window = Math.floor(t / span);
    let ok = true;
    try {
      ok = await store.count(
        `limit#${what}#${key}`,
        String(window),
        cap,
        (window + 1) * span + 3600,
      );
    } catch (error) {
      failed(`${what} limit`, error);
    }
    return ok;
  }
  const netKey = (req: ApiRequest) => {
    const n = networkOf(req.ip);
    return n ? hash("net", n) : null;
  };
  // A sign-in or recovery mail asked for: its network's hour and day, its address's hour.
  async function startWithin(req: ApiRequest, eh: string) {
    await within("start-net", netKey(req), limits.linksPerNetworkHour);
    const wide = wideNetworkOf(req.ip);
    await within(
      "start-net-day",
      wide ? hash("net", wide) : null,
      limits.linksPerNetworkDay,
      24 * 3600,
    );
    await within("start-email", eh, limits.linksPerAddressHour);
  }

  // ---------- sessions ----------

  function readCookie(req: ApiRequest) {
    const header = req.headers.cookie;
    if (typeof header !== "string") return null;
    for (const part of header.split(";")) {
      const at = part.indexOf("=");
      if (at < 0) continue;
      if (part.slice(0, at).trim() !== cookie.name) continue;
      const value = part.slice(at + 1).trim();
      const dot = value.indexOf(".");
      const id = value.slice(0, dot);
      const token = value.slice(dot + 1);
      if (dot > 0 && ID.test(id) && TOKEN.test(token)) return { id, token };
    }
    return null;
  }

  const cookieLine = (value: string, maxAge: number) =>
    [
      `${cookie.name}=${value}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${maxAge}`,
      ...(cookie.secure ? ["Secure"] : []),
    ].join("; ");
  const clearCookie = () => ({ "set-cookie": cookieLine("", 0) });
  // A refusal clears only a cookie its own request carried. One that carried none may be
  // answered after a sign-in made meanwhile, and clearing then would undo that sign-in.
  const clearCarried = (req: Headed) => {
    const header = req.headers.cookie;
    const carried =
      typeof header === "string" &&
      header
        .split(";")
        .some((part) => part.split("=", 1)[0].trim() === cookie.name);
    return carried ? clearCookie() : {};
  };

  // A phone's or browser's session from 2026-12-19 (`multi`) is one of many: it is valid
  // while the account's sign-out generation is the one it was made in (Jamie,
  // 2026-12-19: "I shouldn't get logged out of other devices"). A TV's and Pitchside's,
  // and a primary one from before, are valid until the first replacement of their class.
  // An unpublished new session is never valid, even if its write was interrupted.
  function activeSession(row: Row, active: ActiveRow | null | undefined) {
    if (row.multi) return (row.gen ?? 0) === (active?.gen ?? 0);
    const current = active?.[slotOf(row)];
    return current === undefined ? !row.slotted : current === row.sk;
  }

  // Disconnect and revocation rotate or retire the binding. An old cookie
  // never comes back to life, even if the same identity reconnects.
  function currentProvider(session: Row, link: Row | null | undefined) {
    if (!PROVIDERS.includes(session.method)) return true;
    if (!link || link.inactive || link.closing) return false;
    // Phase 1 Steam sessions and bindings have no epoch. A replacement
    // binding always has one, even for the very same Steam user.
    if (!session.providerIdentity)
      return session.method === "steam" && !link.epoch;
    return (
      link.identity === session.providerIdentity &&
      link.epoch === session.providerEpoch
    );
  }

  // The session a request carries, refreshed when its last use is an hour old, or null.
  // The refresh writes only over a row still there, so a session that SIGN OUT
  // EVERYWHERE, a sign-out or a deleted account took away between the read and the
  // write stays gone, and the request is signed out (Codex on #306).
  //
  // The session, the account's active sessions and its closed flag are read side by
  // side (one round trip, not three; web 3.1.7), and signedIn reads the account with
  // them: reads only, judged in the same order as before.
  async function sessionOf(
    req: ApiRequest,
    deleting = false,
    also: any = null,
  ) {
    const c = readCookie(req);
    if (!c) return null;
    const pk = `acct#${c.id}`;
    const sk = `session#${hash("session", c.token)}`;
    const [s, active, gone] = await Promise.all([
      store.get(pk, sk),
      store.get(pk, "active"),
      closed(store, c.id),
      also?.(c.id),
    ]);
    if (!s || !activeSession(s, active)) return null;
    if (!deleting && gone) return null;
    if (
      PROVIDERS.includes(s.method) &&
      !gone &&
      !currentProvider(s, await store.get(pk, s.method))
    )
      return null;
    const slot = slotOf(s);
    const t = seconds();
    if (t >= s.made + limits.sessionMax) return null;
    if (
      t - s.used >= limits.sessionTouch &&
      !(await store.put(
        {
          ...s,
          used: t,
          exp: Math.min(t + limits.sessionIdle, s.made + limits.sessionMax),
        },
        { ifPresent: true },
      ))
    )
      return null;
    return { id: c.id, sk, slot, active: active ?? null };
  }

  const kept = new WeakMap<ApiRequest, any>();
  async function signedIn(
    req: ApiRequest,
    deleting = false,
    includeLinks = false,
  ) {
    // the parts of one GET account/home share its session
    if (!deleting && kept.has(req)) return kept.get(req);
    let read: any = null;
    const s = await sessionOf(req, deleting, (id: string) => {
      read = accountOf(id, includeLinks);
      return read.catch(() => null);
    });
    if (!s)
      throw new ApiError(
        "signed-out",
        "Sign in first.",
        401,
        clearCarried(req),
      );
    const acct = await read;
    if (!acct)
      throw new ApiError(
        "signed-out",
        "Sign in first.",
        401,
        clearCarried(req),
      );
    if (!deleting)
      await Promise.all([noteChannel(req, s.id), noteZone(req, s.id)]);
    return { ...s, acct };
  }

  // What only the player's own phone or browser may ask for: a TV's session, confirmed by
  // a code, and Pitchside's are not enough (API.md "Download and delete").
  function ownDevice({ slot }: { slot: string }) {
    if (slot !== "primary")
      throw new ApiError(
        "other-device",
        "Do this on your phone or in your browser.",
        403,
      );
  }

  // The player's time zone (API.md "Chips"): every client sends its IANA zone as
  // `x-throwing-wood-tz` on its signed-in calls, sending a match included, so a day's
  // paid matches end at the player's own midnight. A failure is logged, never refused.
  async function noteZone(req: ApiRequest, id: string) {
    const zone = req.headers?.["x-throwing-wood-tz"];
    if (!badges?.chips || typeof zone !== "string") return;
    try {
      await badges.chips.noteZone(id, zone.trim());
    } catch (error) {
      failed("zone", error);
    }
  }

  // The app's build channel (API.md "Badges", the Tester badge): an app from TestFlight
  // sends `x-throwing-wood-channel: testflight` on its signed-in calls (sending a match included), kept once. A
  // browser (it sends Origin) is never a test build. A claim, not a proof.
  async function noteChannel(req: ApiRequest, id: string) {
    const channel = req.headers?.["x-throwing-wood-channel"];
    if (!badges || typeof channel !== "string") return;
    if (typeof req.headers?.origin === "string" && req.headers.origin !== "")
      return;
    try {
      await badges.noteChannel(id, channel.trim().toLowerCase());
    } catch (error) {
      failed("channel", error);
    }
  }

  // Signed in on any number of devices (Jamie, 2026-12-19, replacing "one sign-in at a
  // time" of 2026-12-10): a phone's or browser's sign-in ends no other session; one of
  // them is in use at a time ("The device in use", takeUse below). An Apple TV's (signed
  // in from a phone, `tv`) still ends only an earlier TV's, and Kubb: Pitchside's
  // (`pitchside`, a verify that says `app: "pitchside"`; Jamie, 2026-12-12) only an
  // earlier Pitchside sign-in.
  async function newSession(
    id: string,
    {
      tv = false,
      pitchside = false,
      emailProof = false,
      proofAt = null,
      provider = null,
      claim = null,
      gen = undefined,
      emailAddress = null,
    }: {
      tv?: boolean;
      pitchside?: boolean;
      emailProof?: boolean;
      proofAt?: number | null;
      provider?: Provider | null;
      claim?: Row | null;
      gen?: number;
      emailAddress?: string | null;
    } = {},
  ) {
    const token = random(32).toString("base64url");
    const t = seconds();
    const sk = `session#${hash("session", token)}`;
    const binding = provider
      ? await store.get("acct#" + id, provider.method)
      : null;
    if (
      provider &&
      (!binding ||
        binding.identity !== provider.identity ||
        binding.closing ||
        (binding.inactive && !provider.credential))
    )
      throw new ApiError("signed-out", "Sign in first.", 401);
    const row = {
      pk: `acct#${id}`,
      sk,
      ...(provider
        ? {
            providerIdentity: provider.identity,
            ...(binding!.epoch ? { providerEpoch: binding!.epoch } : {}),
          }
        : {}),
      ...(emailProof && emailAddress
        ? { emailAddress: hash("email", emailAddress) }
        : {}),
      made: t,
      used: t,
      exp: t + limits.sessionIdle,
      method: tv
        ? "tv"
        : pitchside
          ? "pitchside"
          : (provider?.method ?? "email"),
      ...(emailProof ? { emailProof: true, proofAt: proofAt ?? t } : {}),
      ...(provider?.method === "apple"
        ? { appleProof: provider.identity, proofAt }
        : {}),
      ...(tv ? { tv: true } : {}),
      ...(pitchside ? { pitchside: true } : {}),
    };
    const slot = tv ? "tv" : pitchside ? "pitchside" : "primary";
    const old = await store.get(row.pk, "active");
    // A phone's or browser's: one of many, of the account's sign-out generation, so
    // SIGN OUT EVERYWHERE (a new generation) ends it however many there are.
    if (slot === "primary") {
      if (
        !(await store.atomic([
          openGate(id),
          ...(claim ? [claim] : []),
          ...(provider
            ? [
                ...bindingChecks(id, { ...provider, epoch: binding!.epoch }),
                ...(await lifecycle.grant(id, provider)),
              ]
            : []),
          { put: { ...row, multi: true, gen: old?.gen ?? 0 } },
        ]))
      )
        throw new ApiError("signed-out", "Sign in first.", 401);
      return { "set-cookie": cookieLine(`${id}.${token}`, limits.sessionMax) };
    }
    // Publish the session and its slot together. Only the active slot can
    // authenticate. Cleanup removes the predecessor seen before publication.
    if (
      !(await store.atomic([
        openGate(id),
        { put: { ...row, slotted: true } },
        {
          pk: row.pk,
          sk: "active",
          set: { [slot]: sk },
          // only while the account's sign-out generation is still this one
          ...(gen === undefined
            ? {}
            : gen === 0 && old?.gen === undefined
              ? { missing: ["gen"] }
              : { equals: { gen } }),
        },
      ]))
    )
      throw new ApiError("signed-out", "Sign in first.", 401);
    if (old?.[slot]) {
      try {
        await store.del(row.pk, old[slot]);
      } catch (error) {
        failed("session cleanup", error); // already invalid, expires by TTL
      }
    }
    return { "set-cookie": cookieLine(`${id}.${token}`, limits.sessionMax) };
  }

  // ---------- the device in use (API.md "The device in use") ----------
  //
  // Jamie, 2026-12-19: "A player can be logged into any number of devices, however they
  // cannot be logged into two devices SIMULTANEOUSLY, with tvOS being an exception to
  // that." One phone's or browser's session holds the account (the `active` row's
  // `use`). Its acts (a card for a pitch, an emote bought) keep it; another device's act
  // takes it only when the holder has not acted on a pitch for `useIdle`, or has signed
  // out or ended, else `409 active-elsewhere`; USE HERE (`account/use-here`) takes it
  // whatever. Reads are never refused. The device that loses it is told on the pitch it
  // last asked a card for (`release`). A TV's and Pitchside's sessions are apart, and a
  // client that does not send ACTIVE_HEADER (the 3.2 apps) is let through as before.

  const knowsUse = (req: ApiRequest) => req.headers?.[ACTIVE_HEADER] === "1";
  const elsewhere: () => never = () => {
    throw new ApiError(
      "active-elsewhere",
      "You are playing on another device. Use this one to play here.",
    );
  };

  // whether the holder's session can still be used
  async function holderLive(pk: string, sk: string, active: ActiveRow) {
    const h = await store.get(pk, sk);
    return Boolean(
      h &&
      activeSession(h, active) &&
      seconds() < h.made + limits.sessionMax &&
      (!PROVIDERS.includes(h.method) ||
        currentProvider(h, await store.get(pk, h.method))),
    );
  }

  // `s` acts (on `pitch`, when it said where): it holds the account after, or this
  // throws `409 active-elsewhere`. `force`: USE HERE. `watch`: a card to watch with,
  // which is no act: refused only while another device is in use, and never takes it.
  // Answers the account's move number (`useN`, one more each time the account moves to
  // another device), which this device's cards carry as `u`: a pitch told of a move
  // refuses the earlier device's cards with a lower one.
  // the pitches the device in use took cards for, newest first, at most usePitchesMax
  function withPitch(list: string[], pitch: string) {
    const old = Array.isArray(list) ? list.filter((p) => p !== pitch) : [];
    return [pitch, ...old].slice(0, limits.usePitchesMax);
  }

  async function takeUse(
    req: ApiRequest,
    s: {
      acct: Record<string, any>;
      active: ActiveRow | null;
      id: string;
      sk: string;
      slot: string;
    },
    {
      pitch = null,
      force = false,
      watch = false,
    }: { pitch?: string | null; force?: boolean; watch?: boolean } = {},
    active: any = s.active,
    again = true,
  ) {
    const n = active?.useN ?? 0;
    if (s.slot !== "primary" || (!force && !knowsUse(req))) return n;
    const pk = `acct#${s.id}`;
    const holder = typeof active?.use === "string" ? active.use : null;
    const t = seconds();
    if (holder === s.sk) {
      if (!pitch || watch) return n;
      const kept = await store.edit(
        pk,
        "active",
        { set: { useAt: t, usePitches: withPitch(active?.usePitches, pitch) } },
        { equals: { use: s.sk } },
      );
      if (kept) return n;
      elsewhere(); // another device took it between the read and the write
    }
    if (
      holder &&
      !force &&
      t - (active?.useAt ?? 0) < limits.useIdle &&
      (await holderLive(pk, holder, active))
    )
      elsewhere();
    if (watch) return n;
    // the new holder: from now, so the device it took from waits useIdle too
    const r = await store.edit(
      pk,
      "active",
      {
        set: {
          use: s.sk,
          useAt: t,
          useN: n + 1,
          ...(pitch ? { usePitches: [pitch] } : {}),
        },
        ...(pitch ? {} : { unset: ["usePitches"] }),
      },
      holder ? { equals: { use: holder } } : { missing: ["use"] },
    );
    if (!r) {
      // another device moved it between the read and the write: USE HERE reads again
      if (force && again)
        return takeUse(
          req,
          s,
          { pitch, force, watch },
          await store.get(pk, "active"),
          false,
        );
      elsewhere();
    }
    const was = r.old;
    if (was?.use && was.use !== s.sk) {
      did("use-taken", { force });
      // every pitch it took a card for lately: a tab on each may still be playing
      const pitches = Array.isArray(was.usePitches) ? was.usePitches : [];
      if (release)
        await Promise.all(
          pitches
            .filter((p) => typeof p === "string" && PITCH_CODE.test(p))
            .map((p) =>
              release({
                pitch: p,
                acct: s.id,
                d: deviceMark(was.use!),
                u: n + 1,
              }),
            ),
        );
    }
    return n + 1;
  }

  // POST account/use-here: USE HERE. This device holds the account from now.
  async function useHere(req: ApiRequest) {
    const s = await signedIn(req);
    await within("use-here", hash("acct", s.id), limits.usesPerAccountHour);
    await takeUse(req, s, { force: true });
    return json(200, { here: true });
  }

  // whether this session may act now without USE HERE (the `here` of GET account)
  const isHere = (s: {
    acct: Record<string, any>;
    active: ActiveRow | null;
    id: string;
    sk: string;
    slot: string;
  }) =>
    s.slot !== "primary" ||
    typeof s.active?.use !== "string" ||
    s.active.use === s.sk;

  // ---------- the account ----------

  // The account as the api answers it, from its email and card rows, or null.
  async function accountOf(id: string, includeLinks = false) {
    const [mail, card, tagRow, flag, trial, recovery, languages, ...links] =
      await Promise.all([
        store.get(`acct#${id}`, "email"),
        store.get(`acct#${id}`, "card"),
        store.get(`acct#${id}`, "tag"),
        // the game modes it may play (API.md "Modes"), set only by `./tw modes`
        store.get(`acct#${id}`, MODES_SK),
        // the engines on trial it may play, set only by `./tw engines`
        store.get(`acct#${id}`, ENGINES_SK),
        includeLinks ? store.get("acct#" + id, "recovery") : null,
        includeLinks ? store.get("acct#" + id, "language") : null,
        ...(includeLinks
          ? PROVIDERS.map((method) => store.get(`acct#${id}`, method))
          : []),
      ]);
    if (!mail) return null;
    const linked = PROVIDERS.filter((_, i) => links[i]);
    const effective = effectiveModes(flag, policy);
    const modes = modesOfRow(effective);
    // and those it had, whose started matches may finish
    const ended = modesEnded(effective);
    const engines = enginesOf(trial?.engines);
    const quiet =
      (modes || ended) && (await store.get(`acct#${id}`, TURN_NOTICES_SK));
    return {
      id,
      // the account's tag (API.md "Tags"): null only for an account the backfill has
      // not reached yet
      tag: tagRow?.tag ?? null,
      email: mail.email,
      ...(linked.length ? { linked } : {}),
      ...(links[0]?.inactive || links[0]?.closing
        ? { appleInactive: true }
        : {}),
      ...(recovery ? { recoveryEmail: recovery.email } : {}),
      ...(includeLinks && (await lifecycle.held(mail.email))
        ? { emailDisabled: true }
        : {}),
      newsletter: mail.newsletter === true,
      ...privateLanguages(languages),
      card: card ? { name: card.name, king: card.king, city: card.city } : null,
      // absent for an account with none, so its answer is what it was before modes
      ...(modes ? { modes } : {}),
      ...(ended ? { modesEnded: ended } : {}),
      // absent for an account with none
      ...(engines ? { engines } : {}),
      ...(modes || ended ? { turnNotices: quiet?.off !== true } : {}),
      created: mail.created,
      // kept beside it, never answered
      _listed: mail.listed === true,
    };
  }
  const answer = ({
    _listed,
    ...account
  }: {
    _listed?: boolean;
    [key: string]: any;
  }) => ({ account });
  // The account as it is after a change, or signed out if it was deleted meanwhile.
  async function answerNow(id: string) {
    const acct = await accountOf(id, true);
    if (!acct) throw new ApiError("signed-out", "Sign in first.", 401);
    return json(200, answer(acct));
  }

  // Claim the address and the player together. A caller with a creation proof
  // must spend it in that same transaction, even if another client races it.
  async function makeAccount(
    email: string,
    claim: any[] = [],
    provider: any = null,
  ) {
    const id = random(12).toString("base64url");
    if (
      !(await store.atomic([
        ...claim,
        ...(provider
          ? [
              openGate(id),
              ...newBinding(id, provider),
              ...(await lifecycle.grant(id, provider)),
            ]
          : []),
        {
          put: { pk: "email#" + hash("email", email), sk: "acct", id },
          absent: true,
        },
        {
          put: {
            pk: "acct#" + id,
            sk: "email",
            email,
            newsletter: false,
            listed: false,
            created: now(),
          },
          absent: true,
        },
      ]))
    )
      return null;
    // its tag, at its making; one that fails is given by the backfill (API.md "Tags")
    try {
      await tags.assign(playerTarget(id));
    } catch (error) {
      failed("tag", error);
    }
    return id;
  }

  // `listed` marks an address this account put on the list, so deleting the account
  // takes it off; one that was there already (the website's own form) is not the
  // account's to remove (Codex on #306). Once set it stays through off and on again.
  async function setNewsletter(id: string, on: boolean, created = false) {
    const row = await store.get(`acct#${id}`, "email");
    if (!row) return;
    await store.put(
      {
        ...row,
        newsletter: on,
        ...(on && created ? { listed: true } : {}),
      },
      { guard: openGate(id), ifPresent: true },
    );
  }

  // A city the search gives (the same name, region, country and rounded point), so
  // nothing typed reaches another player. A search that does not answer is 503.
  async function searched(city: {
    country: string;
    lat: number;
    lon: number;
    name: string;
    region: string;
  }) {
    let found;
    try {
      found = (await places!(city.name, 20)).map(cityOf).filter(Boolean);
    } catch (error) {
      failed("places", error);
      throw new ApiError(
        "unavailable",
        "The city could not be checked. Try again later.",
      );
    }
    return found.some(
      (c: {
        country: string;
        lat: number;
        lon: number;
        name: string;
        region: string;
      }) => sameCity(c, city),
    );
  }

  // A name a person sent (API.md "Typed names"): a name the game makes (`made`) as it
  // is; a typed one, from a signed-in account, judged by typed-names.ts and kept in its
  // clean form. Refused: 400 bad-name with `why`, `suggestions` and `picker`.
  const typed = typedNames
    ? createTypedNames({ store, now, log, ...typedNames })
    : null;
  async function nameOf(
    kind: string,
    text: number | string,
    id: string,
    made: (...args: any[]) => any,
  ) {
    if (typeof text === "string" && made(text)) return text;
    if (!typed || typeof text !== "string" || id == null)
      fail("bad-name", "That is not a name the game makes.");
    const r = await typed.check(kind, text, {
      within: (what, cap, span) => within(what, hash("acct", id), cap, span),
    });
    if (r.ok) return r.text;
    throw new ApiError(
      "bad-name",
      r.message,
      400,
      {},
      { why: r.why, suggestions: r.suggestions, picker: r.picker },
    );
  }

  // pitch places, near me, the watch list and devices (social.ts)
  const social = createSocial({
    store,
    pitches,
    names,
    scenes: KINGS,
    limits: socialLimits,
    policy,
    webPushKey,
    ...(live ? { live } : {}),
    now,
    did,
    made: async (id) => {
      if (!badges) return;
      try {
        await badges.settle(id);
      } catch (error) {
        failed("badges settle", error);
      }
    },
    kit: {
      signedIn,
      within,
      netKey,
      searched,
      cityOf,
      hash,
      tags,
      failed,
      nameOf,
      modeChecks,
      changesPerHour: limits.changesPerAccountHour,
    },
  });

  // a game's score sheet (sheets.ts, API.md "A game's score sheet")
  const sheeter = createSheets({
    store,
    tags,
    pitches,
    readGame: sheets?.readGame ?? null,
    renderSheet: sheets?.renderSheet ?? null,
    engines: sheets?.engines ?? [],
    now,
    failed,
  });

  async function sheetRoute(req: ApiRequest) {
    const { id } = await signedIn(req);
    await within("sheet", hash("acct", id), limits.sheetsPerAccountHour);
    return json(200, await sheeter.sheet(id, req.query.get("game")));
  }

  // ---------- the routes ----------

  async function start(req: ApiRequest, msg: Message) {
    if (msg.intent !== undefined && msg.intent !== "existing")
      fail("bad-message", "Unknown sign-in intent.");
    const email = emailOf(msg.email);
    if (!email) fail("bad-email", "That is not an email address.");
    // No age question (Jamie, 2026-12-11: the 13+ box came only with kid mode, gone since
    // 12-09): an `over13` older clients still send (App Store 3.0.0) is ignored.
    // Turnstile first, so a bot's tries spend no one's limits. It is the website's alone
    // (Jamie, 2026-12-09: "We don't need bot check for iPhone sign in. Only web."): a
    // browser always sends Origin with a POST, the apps send none, so a request without
    // one is an app's, logged as `app` and never refused for want of a token. Its
    // limits below are its guard (API.md "Signing in").
    const fromBrowser =
      typeof req.headers?.origin === "string" && req.headers.origin !== "";
    let checked = fromBrowser ? "missing" : "app";
    if (
      fromBrowser &&
      typeof msg.turnstile === "string" &&
      msg.turnstile &&
      msg.turnstile.length <= 4096
    ) {
      try {
        checked = turnstile
          ? await turnstile(msg.turnstile, req.ip ?? null)
          : "error";
      } catch (error) {
        failed("turnstile", error);
        checked = "error";
      }
    }
    if (turnstileMode === "enforce" && fromBrowser && checked !== "pass") {
      did("account-start", { turnstile: checked, outcome: "turnstile" });
      fail("turnstile", "The check did not pass. Try again.");
    }
    const eh = hash("email", email);
    let quiet = false;
    try {
      await startWithin(req, eh);
      // Part of the day's mail is kept for addresses that have a player. Past the rest
      // an address with none is answered as always and gets no mail: another answer would
      // say who has a player.
      const player = await store.get("email#" + eh, "acct");
      quiet =
        !player &&
        !(await counted("mail-new", "day", limits.newMailsPerDay, 24 * 3600));
      if (!quiet) await within("mail", "day", limits.mailsPerDay, 24 * 3600);
      else if (await spent("mail", "day", limits.mailsPerDay, 24 * 3600))
        slowDown(); // nobody gets a mail now, so everyone is told
    } catch (error) {
      if (error instanceof ApiError)
        did("account-start", { turnstile: checked, outcome: error.code });
      throw error;
    }
    // before a new login takes the last one's place: a mail sent earlier still works
    if (quiet) {
      did("account-start", { turnstile: checked, outcome: "day-full" });
      return json(202, { sent: true });
    }
    if (await lifecycle.held(email)) return json(202, { sent: true });
    const token = random(32).toString("base64url");
    const code = code6();
    const th = hash("token", token);
    const exp = seconds() + limits.loginTtl;
    // one login an address at a time: a new one replaces the last, and the last link's
    // token row then points at a login that is not its own
    await store.put({
      pk: `login#${eh}`,
      sk: "link",
      email,
      th,
      ch: hash("code", `${th}:${code}`),
      ...(msg.intent === "existing" ? { intent: msg.intent } : {}),
      newsletter: msg.newsletter === true,
      tries: 0,
      exp,
    });
    await store.put({ pk: `login#${th}`, sk: "token", eh, exp });
    // Look up the recipient after the ordinary admission and rate checks.
    // Use the same two reads for an unknown address. The response never
    // indicates membership, the preference, or which language was sent.
    const owner = await store.get("email#" + eh, "acct");
    const language = await noticeLanguage(
      store,
      owner?.id ?? "-",
      msg.language,
    );
    const mail = signinMail({
      language,
      link: `${signinOrigin}/signin/#t=${token}`,
      code,
    });
    try {
      await sendMail!({ to: email, ...mail });
    } catch (error) {
      failed("signin mail", error);
      did("account-start", { turnstile: checked, outcome: "failed" });
      throw new ApiError(
        "unavailable",
        "The mail could not be sent. Try again later.",
      );
    }
    did("account-start", { turnstile: checked, outcome: "sent" });
    return json(202, { sent: true });
  }

  // The login a link's token belongs to, while it is the address's latest and alive.
  async function loginOfToken(token: string) {
    if (typeof token !== "string" || !TOKEN.test(token)) return null;
    const th = hash("token", token);
    const pointer = await store.get(`login#${th}`, "token");
    if (!pointer) return null;
    const login = await store.get(`login#${pointer.eh}`, "link");
    if (!login || !sameHash(login.th, th)) return null;
    return { login, eh: pointer.eh, th };
  }

  async function link(req: ApiRequest) {
    await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
    const found = await loginOfToken(req.query.get("t"));
    if (!found)
      fail("expired", "That sign-in link has expired. Ask for a new one.");
    return json(200, { email: found.login.email });
  }

  async function verify(req: ApiRequest, msg: Message) {
    // the app a session is for (API.md "The session"): none, or Kubb: Pitchside's own
    // slot. Checked before anything is tried or spent.
    if (msg.app !== undefined && msg.app !== "pitchside")
      fail("bad-message", '`app` is "pitchside" or left out.');
    await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
    const via = msg.token !== undefined ? "link" : "code";
    const said = (outcome: string, extra: any = {}) =>
      did("account-verify", { via, outcome, ...extra });
    let eh: string, login: LoginRow;
    if (via === "link") {
      const found = await loginOfToken(msg.token);
      if (!found) {
        said("expired");
        fail("expired", "That sign-in link has expired. Ask for a new one.");
      }
      ({ eh, login } = found);
    } else {
      const email = emailOf(msg.email);
      if (!email) fail("bad-email", "That is not an email address.");
      if (typeof msg.code !== "string" || !CODE.test(msg.code)) {
        said("bad-code");
        fail("bad-code", "That code is not right.");
      }
      eh = hash("email", email);
      login = (await store.get(`login#${eh}`, "link"))!;
      // the try is taken before the code is looked at, in one conditional write, so
      // codes sent at the same time share the five as codes sent in turn do
      const tries = login?.ch
        ? await store.addTry(`login#${eh}`, "link", limits.codeTries, login.th)
        : null;
      if (tries === null) {
        said("expired");
        fail("expired", "That code has expired. Ask for a new one.");
      }
      if (!sameHash(login.ch!, hash("code", `${login.th}:${msg.code}`))) {
        if (tries >= limits.codeTries) {
          // five wrong: the login is over, the link with it
          await store.atomic([
            {
              pk: login.pk,
              sk: "link",
              equals: { th: login.th },
              remove: true,
            },
            { pk: "login#" + login.th, sk: "token", remove: true },
          ]);
          said("killed");
        } else said("bad-code");
        fail("bad-code", "That code is not right.");
      }
    }
    // A new mail can replace this one while the code is being checked. Never
    // spend its proof or let a client turn an existing-player login into signup.
    const existing = login.intent === "existing";
    if (msg.intent !== undefined && (msg.intent !== "existing" || !existing))
      fail("expired", "Request a new sign-in code.");
    if (await lifecycle.held(login.email!))
      fail("expired", "Request a new sign-in code.");
    const had = await store.get("email#" + eh, "acct");
    const proof = existing && !had ? random(32).toString("base64url") : null;
    const guard = {
      equals: { th: login.th },
      // a code's own try is counted already, and may be the last one
      ...(via === "link" ? { below: { tries: limits.codeTries } } : {}),
    };
    if (
      login.exp <= seconds() ||
      !(await store.atomic([
        proof
          ? {
              put: {
                pk: login.pk,
                sk: "link",
                th: hash("create", proof),
                createVia: via,
                proofAt: seconds(),
                newsletter: login.newsletter,
                exp: login.exp,
              },
              ...guard,
            }
          : { pk: login.pk, sk: "link", remove: true, ...guard },
        { pk: "login#" + login.th, sk: "token", remove: true },
      ]))
    ) {
      said("expired");
      fail("expired", "That sign-in has been used. Ask for a new one.");
    }
    if (proof)
      throw new ApiError(
        "no-player",
        "No player uses this address.",
        409,
        {},
        { proof },
      );

    if (had) {
      if (!(await closed(store, had.id)))
        return emailSession(had.id, false, login, via, msg.app);
      // A lost cookie must not prevent finishing an interrupted deletion.
      const old = await accountOf(had.id, true);
      if (
        !old ||
        (old.email !== login.email && old.recoveryEmail !== login.email)
      )
        throw new Error("account changed during sign-in");
      await finishRemoval(had.id, old);
      if (existing) fail("expired", "Request a new sign-in code.");
    }
    // Only clients without an intent retain first-sign-in creation.
    const id = await makeAccount(login.email!);
    if (id) return emailSession(id, true, login, via, msg.app);
    const winner = await store.get("email#" + eh, "acct");
    if (!winner || (await closed(store, winner.id)))
      fail("expired", "Request a new sign-in code.");
    return emailSession(winner.id, false, login, via, msg.app);
  }

  async function createPlayer(req: ApiRequest, msg: Message) {
    await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
    const email = emailOf(msg.email);
    if (!email || typeof msg.proof !== "string" || !TOKEN.test(msg.proof))
      fail("expired", "Request a new sign-in code.");
    const pk = "login#" + hash("email", email);
    if (await lifecycle.held(email))
      fail("expired", "Request a new sign-in code.");
    const pending = await store.get(pk, "link");
    const th = hash("create", msg.proof);
    if (!pending?.createVia || !sameHash(pending.th, th))
      fail("expired", "Request a new sign-in code.");
    const id = await makeAccount(email, [
      { pk, sk: "link", equals: { th }, remove: true },
    ]);
    if (!id) fail("expired", "Request a new sign-in code.");
    return emailSession(
      id,
      true,
      { email, newsletter: pending.newsletter, proofAt: pending.proofAt },
      pending.createVia,
    );
  }

  async function emailSession(
    id: string,
    made: boolean,
    taken: Pick<LoginRow, "email" | "newsletter" | "proofAt">,
    via: string,
    app?: string,
  ) {
    let acct = await accountOf(id, true);
    if (!acct) throw new ApiError("signed-out", "Sign in first.", 401);
    // the newsletter only now, so nobody can sign up an address that is not theirs
    if (
      taken.email === acct.email &&
      taken.newsletter === true &&
      !acct.newsletter &&
      newsletter
    ) {
      try {
        const sub = await newsletter.subscribe(taken.email);
        await setNewsletter(id, true, sub?.created === true);
        acct = await accountOf(id, true);
      } catch (error) {
        failed("newsletter", error);
      }
    }
    const result = await signInPlayer(acct, made, {
      pitchside: app === "pitchside",
      emailProof: !app,
      emailAddress: taken.email,
      proofAt: taken.proofAt,
    });
    did("account-verify", { via, outcome: "ok", created: made });
    return result;
  }

  async function signInPlayer(
    acct: Record<string, any> | null,
    made: boolean,
    options: {
      claim?: Row | null;
      emailAddress?: string;
      emailProof?: boolean;
      pitchside?: boolean;
      proofAt?: number;
      provider?: Provider;
    },
  ) {
    if (!acct) throw new ApiError("signed-out", "Sign in first.", 401);
    const { id } = acct;
    // a new account may take a place in a first-N line (API.md "Badges")
    if (made && badges) {
      try {
        await badges.settle(id);
      } catch (error) {
        failed("badges settle", error);
      }
    }
    const headers = await newSession(id, options);
    // `made`: this sign-in made the account (its first), for the clients' anonymous
    // account_created count; a key the 2.0 apps never read
    return withHeaders(json(200, { ...answer(acct), made }), headers);
  }

  // Both directions always change together. Check both again in the same
  // transaction that grants a session, uses Apple proof, or retries a link.
  function newBinding(
    id: string,
    { method, identity }: { method: string; identity: string },
  ) {
    return [
      {
        put: {
          pk: "acct#" + id,
          sk: method,
          identity,
          epoch: random(16).toString("base64url"),
        },
        absent: true,
      },
      { put: { pk: method + "#" + identity, sk: "acct", id }, absent: true },
    ];
  }
  function bindingChecks(
    id: string,
    {
      method,
      identity,
      epoch,
      credential,
    }: {
      method: string;
      identity: string;
      epoch?: string;
      credential?: string;
    },
  ) {
    return [
      {
        pk: "acct#" + id,
        sk: method,
        equals: { identity, ...(epoch ? { epoch } : {}) },
        missing: ["closing", ...(!credential ? ["inactive"] : [])],
        set: { identity },
        ...(credential ? { unset: ["inactive"] } : {}),
      },
      { pk: method + "#" + identity, sk: "acct", equals: { id }, set: { id } },
    ];
  }

  // A server-side authorization belongs to this action on this player and
  // session. Never accept a proof object from a request body.
  const acceptsApple = (action: string) =>
    ["steam-approve", "steam-disconnect", "recovery"].includes(action);
  const fresh = (at: number | undefined) =>
    Number.isInteger(at) && at <= seconds() && seconds() - at < 600;
  function requireProof(): never {
    throw new ApiError(
      "email-required",
      "Sign in by email again before linking.",
      403,
    );
  }

  async function linkProof(req: ApiRequest, account: string, action: string) {
    const { id, sk, slot, active } = await signedIn(req);
    if (
      account !== id ||
      slot !== "primary" ||
      ![
        "apple-link",
        "steam-link",
        "steam-approve",
        "recovery",
        "apple-disconnect",
        "steam-disconnect",
      ].includes(action)
    )
      requireProof();
    const row = await store.get("acct#" + id, sk);
    const proofAt = row?.proofAt ?? row?.made;
    if (!row?.multi || !fresh(proofAt)) requireProof();
    const proof = {
      id,
      sk,
      action,
      gen: active?.gen ?? 0,
      proofAt,
      legacy: row.proofAt === undefined,
      ...(row.emailAddress ? { emailAddress: row.emailAddress } : {}),
    };
    // Older email sessions predate the method field.
    if (row.emailProof && (!row.method || row.method === "email")) return proof;
    if (
      acceptsApple(action) &&
      row.method === "apple" &&
      row.appleProof &&
      (await store.get("acct#" + id, "apple"))?.identity === row.appleProof
    )
      return { ...proof, appleProof: row.appleProof, epoch: row.providerEpoch };
    requireProof();
  }

  function proofChecks(proof: SignInProof, action: string) {
    const { id, sk, gen, proofAt, appleProof } = proof;
    if (
      proof.action !== action ||
      !fresh(proofAt) ||
      (appleProof && !acceptsApple(action))
    )
      requireProof();
    const pk = "acct#" + id;
    return [
      openGate(id),
      {
        pk,
        sk,
        live: true,
        equals: {
          multi: true,
          gen,
          ...(appleProof ? { appleProof } : { emailProof: true }),
          [proof.legacy ? "made" : "proofAt"]: proofAt,
        },
        set: { linked: true },
      },
      {
        pk,
        sk: "active",
        // The first generation starts absent and may be written as zero
        // by a concurrent link. Sign out everywhere only increments it.
        ...(gen === 0 ? { below: { gen: 1 } } : { equals: { gen } }),
        set: { gen },
      },
      ...(appleProof
        ? bindingChecks(id, {
            method: "apple",
            identity: appleProof,
            epoch: proof.epoch,
          })
        : []),
    ];
  }

  async function bind(proof: SignInProof, provider: Provider) {
    const { id } = proof;
    const { method } = provider;
    const action = method + "-link";
    // If the first call committed but its answer was lost, a retry can
    // succeed only for that exact pair with a still-valid authorization.
    if (
      !(await store.atomic([
        ...proofChecks(proof, action),
        ...(await lifecycle.grant(id, provider)),
        ...newBinding(id, provider),
        ...(method === "steam" ? clearReservations(id, provider.identity) : []),
      ])) &&
      !(await store.atomic([
        ...proofChecks(proof, action),
        ...(await lifecycle.grant(id, provider)),
        ...bindingChecks(id, provider),
      ]))
    )
      throw new ApiError(
        method + "-linked",
        "One of these accounts is already linked.",
        409,
      );
    return json(200, { linked: true });
  }

  // Internal only. These inputs are the result of server verification, never
  // HTTP parameters. No route accepts them. A returning subject needs no email.
  function appleIdentity({
    issuer,
    subject,
    verifiedAt,
    credential,
    issuedAt,
    verifiedEmail,
  }: Verified) {
    if (
      issuer !== "https://appleid.apple.com" ||
      typeof subject !== "string" ||
      !subject.trim() ||
      !fresh(verifiedAt)
    )
      throw new ApiError("apple-proof", "Verify with Apple again.", 401);
    return {
      method: "apple",
      identity: hash("apple", JSON.stringify([issuer, subject])),
      ...(credential
        ? { credential, issuedAt, email: emailOf(verifiedEmail) }
        : {}),
    };
  }

  const apple = {
    async signIn(verified: Verified, claim = null) {
      const provider = appleIdentity(verified);
      const linked = await store.get("apple#" + provider.identity, "acct");
      if (!linked) return null;
      return signInPlayer(await accountOf(linked.id, true), false, {
        claim,
        provider,
        proofAt: verified.verifiedAt,
      });
    },
    // Asked before Create is offered. An email that already has a player signs
    // in by email instead. makeAccount refuses it again, atomically.
    async canCreate({ verifiedEmail }: { verifiedEmail: string | null }) {
      const email = emailOf(verifiedEmail);
      return (
        !!email &&
        !(await lifecycle.heldByApple(email)) &&
        !(await store.get("email#" + hash("email", email), "acct"))
      );
    },
    async create(verified: Verified) {
      const provider = appleIdentity(verified);
      const email = emailOf(verified.verifiedEmail);
      if (!email || (await lifecycle.heldByApple(email))) requireProof();
      const id = await makeAccount(email, [], provider);
      if (!id)
        throw new ApiError(
          "email-linked",
          "Verify the existing player first.",
          409,
        );
      return signInPlayer(await accountOf(id, true), true, {
        provider,
        proofAt: verified.verifiedAt,
      });
    },
    async link(proof: SignInProof, verified: Verified) {
      return bind(proof, appleIdentity(verified));
    },
  };

  const handleRecovery = accountRecovery({
    store,
    flags: identityFlags,
    lifecycle,
    linkProof,
    proofChecks,
    accountOf,
    answer,
    json,
    within,
    startWithin,
    netKey,
    limits,
    hash,
    sameHash,
    emailOf,
    code6,
    random,
    seconds,
    sendMail,
  });
  const handleApple = appleFlow({
    service: appleService,
    flags: identityFlags,
    store,
    apple,
    random,
    seconds,
    hash,
    sessionOf,
    linkProof,
    json,
  });

  // A Steam identity is an additional way into an existing email account.
  // Linking and sign-in are distinct, with no implicit account creation or merge.
  async function steamTicket(req: ApiRequest, msg: Message, linking = false) {
    if (!verifySteam || req.headers?.origin)
      fail("unavailable", "Steam sign-in is unavailable.");
    if (
      typeof msg.ticket !== "string" ||
      !/^(?:[a-f0-9]{2}){16,2000}$/i.test(msg.ticket)
    )
      fail("bad-message", "Expected a Steam ticket.");
    await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
    const owner = linking
      ? await linkProof(req, msg.account, "steam-link")
      : null;
    if (!owner && (await sessionOf(req))) {
      throw new ApiError(
        "account-changed",
        "Sign out before changing accounts.",
        409,
      );
    }
    const ticket = msg.ticket.toLowerCase();
    let player;
    try {
      player = await verifySteam(ticket);
    } catch {
      fail("unavailable", "Steam sign-in is unavailable.");
    }
    if (
      !player ||
      !(await store.put(
        {
          pk: "steam-ticket#" + hash("ticket", ticket),
          sk: "used",
          exp: seconds() + 86400,
        },
        { ifAbsent: true },
      ))
    )
      throw new ApiError(
        "invalid-ticket",
        "Request a fresh Steam ticket.",
        401,
      );
    const identity = hash("steam", player);
    return { owner, provider: { method: "steam", identity } };
  }

  const handlePair = steamPairing({
    store,
    tags,
    flags: identityFlags,
    steamTicket,
    linkProof,
    proofChecks,
    newBinding,
    signedIn,
    within,
    netKey,
    seconds,
    random,
    hash,
    sameHash,
    json,
    did,
  });

  async function steam(req: ApiRequest, msg: Message, linking: boolean) {
    const { owner, provider } = await steamTicket(req, msg, linking);
    const { identity } = provider;
    if (owner) return bind(owner, provider);
    const linked = await store.get("steam#" + identity, "acct");
    const acct = linked && (await accountOf(linked.id, true));
    if (!acct)
      throw new ApiError(
        "steam-unlinked",
        "Sign in by email and link Steam first.",
        409,
      );
    return signInPlayer(acct, false, { provider });
  }

  // ---------- signing in a TV (API.md "Signing in a TV") ----------

  // The TV asks for a code (no session: a TV has no keyboard for mail). It shows the code
  // and a QR code of play.throwingwood.com/tv/#<code>; a signed-in phone confirms it; the
  // TV, polling with the secret only it holds, then takes a session of its own.
  async function deviceStart(req: ApiRequest) {
    await within("device-net", netKey(req), limits.devicesPerNetworkHour);
    const code = newTag().slice(1);
    const poll = random(32).toString("base64url");
    const exp = seconds() + limits.deviceTtl;
    await store.put({
      pk: `device#${hash("device", code)}`,
      sk: "pair",
      ph: hash("poll", poll),
      exp,
    });
    did("account-device", { step: "start", outcome: "ok" });
    return json(201, {
      code,
      poll,
      expires: exp * 1000,
      every: limits.devicePollSeconds,
    });
  }

  // The phone, signed in, confirms the code its TV shows: the TV is then signed in as
  // this account. Only a code still waiting; one account tries at most ten an hour.
  async function deviceConfirm(req: ApiRequest, msg: Message) {
    const { id, active } = await signedIn(req);
    await within(
      "device-confirm",
      hash("acct", id),
      limits.deviceConfirmsPerAccountHour,
    );
    const code = deviceCode(msg.code);
    const pk = code ? `device#${hash("device", code)}` : null;
    const pair = pk ? await store.get(pk, "pair") : null;
    if (!pair || pair.acct) {
      did("account-device", { step: "confirm", outcome: "expired" });
      fail("expired", "That TV code has run out. Start again on the TV.");
    }
    if (
      !(await store.edit(
        pk!,
        "pair",
        // the sign-out generation it was confirmed in: signing out everywhere ends it
        { set: { acct: id, gen: active?.gen ?? 0 } },
        {
          ifPresent: true,
          equals: { ph: pair.ph },
          missing: ["acct"],
        },
      ))
    ) {
      did("account-device", { step: "confirm", outcome: "expired" });
      fail("expired", "That TV code has run out. Start again on the TV.");
    }
    did("account-device", { step: "confirm", outcome: "ok" });
    return json(200, { confirmed: true });
  }

  // The TV asks, with its code and secret: still waiting, or (once) its session.
  async function devicePoll(req: ApiRequest, msg: Message) {
    await within("device-poll", netKey(req), limits.devicePollsPerNetworkHour);
    const code = deviceCode(msg.code);
    const poll =
      typeof msg.poll === "string" && TOKEN.test(msg.poll) ? msg.poll : null;
    const pk = code && poll ? `device#${hash("device", code)}` : null;
    const pair = pk ? await store.get(pk, "pair") : null;
    if (!pair || !sameHash(pair.ph, hash("poll", poll!)))
      fail("expired", "That TV code has run out. Start again on the TV.");
    if (!pair.acct) return json(200, { waiting: true });
    // once: of two polls at the same moment, one signs in
    const taken = await store.take(pk!, "pair");
    if (!taken?.acct || !sameHash(taken.ph, pair.ph))
      fail("expired", "That TV code has run out. Start again on the TV.");
    const acct = await accountOf(taken.acct, true);
    if (!acct)
      fail("expired", "That TV code has run out. Start again on the TV.");
    let headers;
    try {
      headers = await newSession(taken.acct, { tv: true, gen: taken.gen });
    } catch (error) {
      // signed out everywhere, or the account closed, since the phone confirmed it
      if (!(error instanceof ApiError)) throw error;
      did("account-device", { step: "poll", outcome: "expired" });
      fail("expired", "That TV code has run out. Start again on the TV.");
    }
    did("account-device", { step: "signed-in", outcome: "ok" });
    return withHeaders(json(200, { ...answer(acct), made: false }), headers);
  }

  async function get(req: ApiRequest) {
    const s = await signedIn(req, false, true);
    const { id, acct } = s;
    // `here` (API.md "The device in use"): false while another device holds the account
    const out = { ...answer(acct), here: isHere(s) };
    // the player's three most used emotes, for their own profile (API.md "Emotes")
    if (emotes) out.account.emotes = await emotes.top(`acct#${id}`);
    return json(200, out);
  }

  // GET account/home (API.md "Home in one call"): what a client's Home shows, each part
  // exactly what its own call answers, or null when that part could not be read. Signed
  // out, the game modes alone. It says the player is in the game, which opens their
  // Backyard.
  async function homeRoute(req: ApiRequest) {
    let s: any;
    try {
      s = await signedIn(req, false, true);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "signed-out")
        throw error;
      return withHeaders(
        json(200, { account: null, modes: policy?.client ?? null }),
        error.headers,
      );
    }
    await within("home", hash("acct", s.id), limits.homesPerAccountHour);
    const modes: string[] = [
      ...(s.acct.modes ?? []),
      ...(s.acct.modesEnded ?? []),
    ];
    // the request its own call would have been, on this one's session
    const as = (query: Record<string, string> = {}) => {
      const one = { ...req, query: new URLSearchParams(query) };
      kept.set(one, s);
      return one;
    };
    const any = { variant: "any" };
    const part = async (name: string, read: () => Promise<any>) => {
      try {
        const got = await read();
        return typeof got?.body === "string" ? JSON.parse(got.body) : got;
      } catch (error) {
        if (!(error instanceof ApiError)) failed(`home ${name}`, error);
        return null;
      }
    };
    const [me, backyard, chips, kubbBadges, modeBadgeList, pitchList, games] =
      await Promise.all([
        part("account", () => get(as())),
        part("backyard", () => social.homeYard(s)),
        part("chips", () => chipsRoute(as(any))),
        part("badges", () => badgesRoute(as())),
        s.acct.modes ? part("mode badges", () => badgesRoute(as(any))) : null,
        part("pitches", () => social.handle(as(any), "/account/pitches", null)),
        part("games", () => social.homeGames(s.id, modes)),
      ]);
    return json(200, {
      ...(me ?? { ...answer(s.acct), here: isHere(s) }),
      modes: policy?.client ?? null,
      backyard,
      chips,
      badges: kubbBadges,
      modeBadges: modeBadgeList,
      pitches: pitchList?.pitches ?? null,
      games,
    });
  }

  async function card(req: ApiRequest, msg: Message) {
    const { id, acct } = await signedIn(req);
    await within("change", hash("acct", id), limits.changesPerAccountHour);
    if (!cardKing(msg.king))
      fail("bad-king", "That is not one of the avatars.");
    // the city is optional (Throwing Wood 2.1.2, the profile's "city optional"): left
    // out, null or "" saves a card without one, and so without a country or a point
    const none = msg.city === undefined || msg.city === null || msg.city === "";
    const city = none ? null : cityOf(msg.city);
    if (!none && !city) fail("bad-city", "Pick a city from the search.");
    if (city && !(await searched(city)))
      fail("bad-city", "Pick a city from the search.");
    // the name last, once the rest is fine: a typed one may ask Claude Haiku
    const made = (t: string) => names.valid("player", t);
    const name = await nameOf("player", msg.name, id, made);
    // a typed name that is new to the card counts against the day's renames
    if (!made(name) && acct.card?.name !== name)
      await within(
        "rename",
        hash("acct", id),
        limits.renamesPerAccountDay,
        24 * 3600,
      );
    if (
      !(await store.put(
        {
          pk: `acct#${id}`,
          sk: "card",
          name,
          king: msg.king,
          city,
          country: city ? city.country : null,
          point: city ? [city.lat, city.lon] : null,
          changed: now(),
        },
        { guard: openGate(id) },
      ))
    )
      throw new ApiError("signed-out", "Sign in first.", 401);
    await social.renamed(id, name);
    return answerNow(id);
  }

  // A player card for the pitch (PROTOCOL.md section 3b, API.md "The card token"): the
  // account's card signed with the key the pitch server shares, good for CARD.ttl. The
  // pitch shows its name, king and country; the account id in it reaches only the pitch.
  async function cardToken(req: ApiRequest, msg: Message) {
    const s = await signedIn(req);
    const { id, acct } = s;
    if (!acct.card) fail("no-card", "Make your player card first.");
    // the pitch the card is for (API.md "The device in use"), when the client says
    if (msg.pitch !== undefined && !PITCH_CODE.test(msg.pitch))
      fail("bad-message", "`pitch` is a pitch code.");
    if (msg.watch !== undefined && typeof msg.watch !== "boolean")
      fail("bad-message", "`watch` is true or false.");
    await within(
      "card-token",
      hash("acct", id),
      limits.cardTokensPerAccountHour,
    );
    let key: any = null;
    try {
      key = await cardKey();
    } catch (error) {
      failed("card key", error);
    }
    if (!key)
      throw new ApiError(
        "unavailable",
        "Player cards cannot be made now. Try again later.",
      );
    const useN = await takeUse(req, s, {
      pitch: msg.pitch ?? null,
      watch: msg.watch === true,
    });
    const iat = seconds();
    const exp = iat + CARD.ttl;
    const { name, king, city } = acct.card;
    // the king's adornment and the badges' counts (API.md "Badges"), for the others on
    // the pitch to tell what is new for this player at a match's end
    let shown: any = null;
    if (badges) {
      try {
        shown = await badges.cardBadges(id);
      } catch (error) {
        failed("card badges", error);
      }
    }
    // the pitches the player plays on most, by name (social.ts playedMost): a card
    // that cannot read them goes without
    let pitchNames: any[] = [];
    try {
      pitchNames = await social.playedMost(id);
    } catch (error) {
      failed("card pitches", error);
    }
    // the emotes the player owns (API.md "Emotes"), the free eight included: a card
    // that cannot read them goes with the free eight
    let owned: any = null;
    if (emotes) {
      try {
        owned = await emotes.cardBits(id);
      } catch (error) {
        failed("card emotes", error);
        owned = emotes.freeBits;
      }
    }
    const signed = signCard(
      {
        acct: id,
        name,
        king,
        // a card without a city carries neither country nor city
        ...(city
          ? {
              country: city.country,
              city: { name: city.name, region: city.region },
            }
          : {}),
        ...(shown ? { adorn: shown.adorn, b: shown.b } : {}),
        ...(pitchNames.length ? { p: pitchNames } : {}),
        // the player's tag (API.md "Tags")
        ...(acct.tag ? { t: acct.tag } : {}),
        ...(owned ? { e: owned } : {}),
        // the build the card is made for (card.ts `ch`): the pitch says which seats
        // played from TestFlight in its keep push, for the beta bonus (API.md "Chips")
        ...(buildChannel(req) ? { ch: buildChannel(req) } : {}),
        // the device (API.md "The device in use"): a TV's and Pitchside's cards too
        d: deviceMark(s.sk),
        u: useN,
        // the game modes the account may play (API.md "Modes"), for a pitch server from
        // before 71; none since reads it
        ...(acct.modes ? { m: acct.modes } : {}),
        iat,
        exp,
      },
      key,
      (k, text) => createHmac("sha256", k).update(text).digest(),
    );
    // signCard keeps only the fields it knows: `e` is added after it
    const card = owned ? withCardBits(signed, owned, key) : signed;
    return json(200, { card, expires: exp * 1000 });
  }

  async function placesRoute(req: ApiRequest) {
    await within("places-net", netKey(req), limits.placesPerNetworkHour);
    const q = (req.query.get("q") ?? "").trim();
    if (!text(q, 60, 2)) return json(200, { places: [] });
    let found;
    try {
      found = await places!(q, limits.placesMax);
    } catch (error) {
      failed("places", error);
      throw new ApiError(
        "unavailable",
        "The search could not be made. Try again later.",
      );
    }
    const out: any[] = [];
    for (const c of found.map(cityOf).filter(Boolean))
      if (!out.some((x) => sameCity(x, c))) out.push(c);
    return json(200, { places: out.slice(0, limits.placesMax) });
  }

  // "Your turn" notices on or off (API.md "Your turn"), for an account with a game mode
  async function setTurnNotices(req: ApiRequest, msg: Message) {
    const { id, acct } = await signedIn(req);
    if (!acct.modes && !acct.modesEnded)
      fail("not-found", "There is nothing here.");
    if (typeof msg.on !== "boolean")
      fail("bad-message", "`on` must be true or false.");
    await within("change", hash("acct", id), limits.changesPerAccountHour);
    const row = { pk: `acct#${id}`, sk: TURN_NOTICES_SK };
    const kept = msg.on
      ? await store.atomic([openGate(id), { ...row, remove: true }])
      : await store.put({ ...row, off: true }, { guard: openGate(id) });
    if (!kept) fail("unavailable", "Try again later.");
    return answerNow(id);
  }

  async function setLanguage(req: ApiRequest, msg: Message) {
    const { id } = await signedIn(req);
    await within("language", hash("acct", id), limits.changesPerAccountHour);
    await saveLanguage(store, id, msg);
    const acct = await accountOf(id, true);
    if (!acct) fail("signed-out", "Sign in first.");
    return json(200, answer(acct));
  }

  async function setNews(req: ApiRequest, msg: Message) {
    const { id, acct } = await signedIn(req);
    if (typeof msg.on !== "boolean")
      fail("bad-message", "`on` must be true or false.");
    await within("change", hash("acct", id), limits.changesPerAccountHour);
    if (msg.on && (await lifecycle.held(acct.email)))
      fail("unavailable", "Email forwarding is off.");
    if (msg.on !== acct.newsletter) {
      if (!newsletter)
        throw new ApiError(
          "unavailable",
          "The newsletter cannot be changed now.",
        );
      let created = false;
      try {
        if (msg.on)
          created = (await newsletter.subscribe(acct.email))?.created === true;
        else await newsletter.unsubscribe(acct.email);
      } catch (error) {
        failed("newsletter", error);
        throw new ApiError(
          "unavailable",
          "The newsletter cannot be changed now. Try again later.",
        );
      }
      await setNewsletter(id, msg.on, created);
    }
    return answerNow(id);
  }

  // Signing out everywhere ends every session in one write: the three slots cleared, the
  // device in use forgotten and a new sign-out generation, which no session made before
  // it has. The rows go after, by TTL if a delete fails. Signing out this one session
  // lets the account go to another device at once if this one was in use.
  async function signout(req: ApiRequest, msg: Message) {
    const s = await sessionOf(req);
    if (s) {
      const pk = `acct#${s.id}`;
      await social.left(s.id).catch((e: any) => failed("backyard", e));
      if (msg.everywhere === true) {
        await store.tally(
          pk,
          "active",
          {
            add: { gen: 1 },
            set: Object.fromEntries(SLOTS.map((slot) => [slot, null])),
          },
          {},
        );
        await store.edit(pk, "active", { unset: USE_FIELDS });
        for (const row of await store.query(pk, "session#"))
          try {
            await store.del(pk, row.sk);
          } catch (error) {
            failed("session cleanup", error); // already invalid, expires by TTL
          }
        await social.forgetDevices(s.id);
      } else {
        await store.del(pk, s.sk);
        if (s.active?.use === s.sk)
          await store.edit(
            pk,
            "active",
            { unset: USE_FIELDS },
            { equals: { use: s.sk } },
          );
      }
    }
    return withHeaders(empty(204), clearCookie());
  }

  async function exportRoute(req: ApiRequest) {
    const s = await signedIn(req, false, true);
    ownDevice(s);
    const { id, acct } = s;
    const rows = await store.query(`acct#${id}`);
    const active = rows.find((r) => r.sk === "active");
    const sessions = rows
      .filter(
        (r) =>
          r.sk.startsWith("session#") &&
          activeSession(r, active) &&
          currentProvider(
            r,
            rows.find((b) => b.sk === r.method),
          ),
      )
      .map((r) => ({
        made: r.made * 1000,
        used: r.used * 1000,
        until: r.exp! * 1000,
      }));
    const res = json(200, {
      exported: now(),
      ...answer(acct),
      sessions,
      ...(rows.some((r) => r.sk === "apple") ? { appleLinked: true } : {}),
      ...(rows.some((r) => r.sk === "steam") ? { steamLinked: true } : {}),
      ...(await social.exportOf(id, rows)),
      // the facts kept from each match, and the badges (API.md "Badges")
      matches: await Promise.all(
        rows
          .filter((r) => r.sk.startsWith("match#"))
          // the other players' accounts as a count: their ids are not this account's;
          // the game's tag where it has one (API.md "Tags")
          .map(async (r) => ({
            ...r.rec,
            opponents: r.rec?.opponents?.length ?? 0,
            tag: await matchTag(r.sk, rows),
          })),
      ),
      ...(badges ? { badges: await badges.mine(id) } : {}),
      // only for an account that has begun one (API.md "Mode badges")
      ...(rows.some((r) => r.sk.startsWith("mode-badge#"))
        ? { modeBadges: await modeBadges.exportOf(id) }
        : {}),
      // the balance and every payment (API.md "Chips")
      ...(badges?.chips ? { chips: await badges.chips.exportOf(id) } : {}),
      // the gifts received, and the account's own not yet paid (API.md "Gifts")
      ...(badges?.gifts ? { gifts: await badges.gifts.exportOf(id) } : {}),
      // the emotes owned, the favorites and the counts (API.md "Emotes")
      ...(emotes ? { emotes: await emotes.exportOf(id) } : {}),
    });
    return withHeaders(res, {
      "content-disposition":
        'attachment; filename="throwing-wood-account.json"',
    });
  }

  // A kept match's tag, from its row's key: a match on one device (`match#device#<mk>`,
  // its tag on the account's `gtag#<mk>`) or a game on a pitch
  // (`match#<code>#<made>#<n>`, its tag on the pitch). Null when it has none.
  async function matchTag(sk: string, rows: Row[]) {
    const device = /^match#device#(.+)$/.exec(sk);
    if (device)
      return rows.find((r: Row) => r.sk === `gtag#${device[1]}`)?.tag ?? null;
    const m = /^match#([^#]+)#([0-9]+)#([0-9]+)$/.exec(sk);
    if (!m) return null;
    try {
      return (
        (await store.get(`pitch#${m[1]}`, `gtag#${m[2]}#${m[3]}`))?.tag ?? null
      );
    } catch (error) {
      failed("tag", error);
      return null;
    }
  }

  async function remove(req: ApiRequest) {
    const s = await signedIn(req, true);
    ownDevice(s);
    const { id, acct, sk } = s;
    await closeGate(store, id);
    await finishRemoval(id, acct, sk);
    return withHeaders(empty(204), clearCookie());
  }

  async function finishRemoval(
    id: string,
    acct: Record<string, any>,
    sessionKey: string | null = null,
  ) {
    const eh = hash("email", acct.email);
    const rows = await store.query(`acct#${id}`);
    // Its one-device recordings first, named by the `record` of its `device` log rows
    // and of its game modes' matches from Home
    // (API.md "The newsletter, your data, leaving"): before any row goes, so a
    // recording that could not be deleted stops the deletion with every row (and
    // so every recording's key) still there, and the retry (the same session, or
    // the next verified sign-in) asks again. A key already gone deletes as nothing.
    const recordings = rows
      .filter((row) => /^(log|mode-game)#/.test(row.sk))
      .filter((row) => isRecording(row.record))
      .map((row) => row.record);
    if (recordings.length && eraseGames) {
      try {
        await eraseGames(recordings);
      } catch (error) {
        failed("account recordings", error);
        throw error;
      }
    }
    const appleLink = rows.find((row) => row.sk === "apple");
    if (appleLink) await lifecycle.revoke(id, appleLink.identity);
    // the rows elsewhere that name it first: watchers, devices, places, regulars
    await social.removeAccount(id, rows);
    // its tags stay drawn, naming nobody (API.md "Tags")
    for (const row of rows)
      if ((row.sk === "tag" || row.sk.startsWith("gtag#")) && row.tag)
        await tags.retire(row.tag, row.sk === "tag" ? "player" : "game");
    // A concurrent retry may have removed the pair already. Never remove a
    // mapping that a subsequent owner has just established.
    for (const { sk: method, identity } of rows.filter((row) =>
      PROVIDERS.includes(row.sk),
    )) {
      const removals = bindingChecks(id, { method, identity }).map(
        ({
          pk,
          sk,
          equals,
        }: {
          pk: string;
          sk: string;
          equals: { id?: string; identity?: string };
        }) => ({
          pk,
          sk,
          equals,
          remove: true,
        }),
      );
      if (method === "apple")
        removals.push(...(lifecycle.retire(id, identity) as any[]));
      if (
        !(await store.atomic(removals)) &&
        (await store.get("acct#" + id, method))
      )
        throw new Error("Could not remove " + method + " link");
    }
    // Leave authentication intact for a retry until cleanup is complete.
    const backup = rows.find((row) => row.sk === "recovery")?.email;
    const addresses = [eh, ...(backup ? [hash("email", backup)] : [])];
    const last = [
      "email",
      "active",
      ...(backup ? ["recovery"] : []),
      ...(sessionKey ? [sessionKey] : []),
    ];
    const remaining = rows.filter(
      (row) => !PROVIDERS.includes(row.sk) && !last.includes(row.sk),
    );
    for (let i = 0; i < remaining.length; i += 50) {
      await store.atomic(
        remaining
          .slice(i, i + 50)
          .map(({ pk, sk }: { pk: string; sk: string }) => ({
            pk,
            sk,
            remove: true,
          })),
      );
    }
    for (const address of addresses) {
      const login = await store.get(`login#${address}`, "link");
      if (login) {
        await store.atomic([
          {
            pk: `login#${address}`,
            sk: "link",
            remove: true,
            equals: { th: login.th },
          },
          { pk: `login#${login.th}`, sk: "token", remove: true },
        ]);
      }
    }
    if (
      !(await store.atomic([
        ...last.map((sk) => ({ pk: `acct#${id}`, sk, remove: true })),
        // whatever this read of its rows saw: a retry may find the flag's row gone
        { ...modesIndex(id), remove: true },
        { ...enginesIndex(id), remove: true },
        ...addresses.map((address) => ({
          pk: "email#" + address,
          sk: "acct",
          equals: { id },
          remove: true,
        })),
      ]))
    )
      throw new Error("account changed during removal");
    // off the list only when this account put the address on it: one that signed up
    // on the website's own form stays
    if (acct._listed && newsletter) {
      try {
        await newsletter.remove(acct.email);
      } catch (error) {
        failed("newsletter", error);
      }
    }
    did("account-delete", {});
  }

  const {
    modeBadges,
    badgesRoute,
    chipsRoute,
    matchPaymentRoute,
    newsRoute,
    seenRoute,
    emotesRoute,
    buyRoute,
    favRoute,
    claimRoute,
  } = rewardRoutes({
    modeChecks,
    badges,
    emotes,
    social,
    signedIn,
    takeUse,
    failed,
    store,
    now,
    within,
    limits,
    hash,
    isBetaBuild,
    json,
  });

  // The account a request's session is for, or null (signed out, or a session that
  // ended): the `game` call's, which earns a signed-in player badges and never refuses
  // a match for want of a session.
  async function sessionAccount(req: ApiRequest) {
    const s = await sessionOf(req);
    if (!s) return null;
    if (!(await accountOf(s.id))) return null;
    // before the match it sends is kept, so a TestFlight build's first call counts
    // (Codex on #381), and its chips fall in the player's own day
    await noteChannel(req, s.id);
    await noteZone(req, s.id);
    return s.id;
  }

  // The signed-in account's card name, or null (signed out, a session that ended, no
  // card): what a share vouches for (API.md "Sharing a match"), so a typed name goes on
  // a shared match only as its own account's, never on the client's word.
  async function sessionCardName(req: ApiRequest) {
    const s = await sessionOf(req);
    if (!s) return null;
    const acct = await accountOf(s.id);
    const n = acct?.card?.name;
    return typeof n === "string" && n ? n : null;
  }

  // ---------- HTTP ----------

  // `path` below /api, one of ACCOUNT_ROUTES with a method it takes. `body` already
  // checked to be at most `limits.bodyBytes`.
  async function handle(req: ApiRequest, path: string) {
    if (req.method === "GET") {
      if (path === "/account/link") return link(req);
      if (path === "/account") return get(req);
      if (path === "/account/home") return homeRoute(req);
      if (path === "/account/export") return exportRoute(req);
      if (path === "/account/badges") return badgesRoute(req);
      if (path === "/account/chips") return chipsRoute(req);
      if (path === "/account/news") return newsRoute(req);
      if (path === "/account/emotes") return emotesRoute(req);
      if (path === "/account/sheet") return sheetRoute(req);
      if (path === "/places") return placesRoute(req);
    }
    if (req.method === "DELETE" && path === "/account") return remove(req);
    const own = Object.hasOwn(ACCOUNT_ROUTES, path);
    if (!own && req.method === "GET") return social.handle(req, path, null);
    if (req.body.length > limits.bodyBytes)
      fail("too-big", "That request is too big.");
    let msg: Record<string, any> = {};
    if (req.body.length) {
      try {
        msg = JSON.parse(req.body.toString("utf8"));
      } catch {
        fail("bad-message", "Send JSON.");
      }
    }
    if (!isObject(msg)) fail("bad-message", "Send an object.");
    if (!own) return social.handle(req, path, msg);
    if (
      path.startsWith("/account/recovery/") ||
      path.startsWith("/account/disconnect")
    )
      return handleRecovery(req, path, msg);
    if (path.startsWith("/account/steam/pair/"))
      return handlePair(req, path.split("/").at(-1)!, msg);
    if (path === "/account/apple/notify") {
      await lifecycle.notify(msg.payload);
      return empty(204);
    }
    if (path.startsWith("/account/apple/")) {
      // The apps ask for a challenge whenever the sign-in card opens. It and
      // its cancel prove nothing, so neither spends the tries that the email
      // codes share, and a used-up challenge limit never stops a cancel.
      const step = path.split("/").at(-1)!;
      if (step === "challenge" || step === "cancel")
        await within(
          "apple-" + step,
          netKey(req),
          limits.appleStartsPerNetworkHour,
        );
      else
        await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
      return handleApple(req, step, msg);
    }
    switch (path) {
      case "/account/chips/match":
        return matchPaymentRoute(req, msg);
      case "/account/start":
        return start(req, msg);
      case "/account/steam":
      case "/account/steam/link":
        return steam(req, msg, path.endsWith("/link"));
      case "/account/create":
        return createPlayer(req, msg);
      case "/account/verify":
        return verify(req, msg);
      case "/account/card":
        return card(req, msg);
      case "/account/card-token":
        return cardToken(req, msg);
      case "/account/use-here":
        return useHere(req);
      case "/account/language":
        return setLanguage(req, msg);
      case "/account/newsletter":
        return setNews(req, msg);
      case "/account/turn-notices":
        return setTurnNotices(req, msg);
      case "/account/signout":
        return signout(req, msg);
      case "/account/tv":
        return deviceStart(req);
      case "/account/tv/confirm":
        return deviceConfirm(req, msg);
      case "/account/tv/poll":
        return devicePoll(req, msg);
      case "/account/claim":
        return claimRoute(req, msg);
      case "/account/emotes/buy":
        return buyRoute(req, msg);
      case "/account/emotes/fav":
        return favRoute(req, msg);
      case "/account/news/seen":
        return seenRoute(req, msg);
    }
    fail("not-found", "There is nothing here.");
  }

  // a signed-in match on one device in the account's games log (core.ts game), with
  // where its recording is kept in the games bucket (`record`, for its score sheet)
  const deviceLogged = (
    acct: string,
    mk: string,
    level: string,
    record: any = null,
  ) => social.deviceLogged(acct, mk, level, record);

  return {
    handle,
    mayKeepHome: (id: string, from: HomeStart) =>
      mayKeepHome(store, id, from.variant, from.started, now(), policy!),
    sessionAccount,
    sessionCardName,
    tags,
    deviceLogged,
    apple,
    linkProof,
    proofChecks,
  };
}

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const json = (status: number, value: Record<string, any>) => ({
  status,
  headers: { ...HEADERS },
  body: asciiJson(value),
});
const empty = (status: number) => ({
  status,
  headers: { "cache-control": "no-store" },
  body: "",
});
const withHeaders = (res: ApiReply, extra: Record<string, any>) => ({
  ...res,
  headers: { ...res.headers, ...extra },
});
