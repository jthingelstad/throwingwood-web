// The api function: what the pitch server pushes (each start, each action, the kept
// replay at the end) and the plain HTTPS calls that are not live play (report, game,
// replay, reel, share). The contract is backend/api/API.md; the design is
// docs/PITCH-SERVER.md. It knows no Kubb: the reel function checks shared matches, the
// clients check hashes.
//
// Everything runs over injected adapters, so the same code is the Lambda (handler.ts:
// DynamoDB, S3, Lambda, Secrets Manager) and the tests (memory-store.ts):
//
//   store       getState(code) -> state | null          the pitch's latest match
//               putState(code, state, prevRev) -> bool   false when the stored rev is not
//                                                        prevRev (0: none, or expired)
//               putFinal(code, { made, n, snap, exp }) -> bool    the final snapshot
//                           of match (made, n), one half of its replay; false when the
//                           replay holds this match or a later one, or this half is in
//               putKept(code, { made, n, v, data, hash, cpu, level, exp }) -> bool   the kept
//                           replay of match (made, n), `v` the time it ended, the other
//                           half; false the same way. Whichever half
//                           comes second makes the replay whole; until then the last
//                           match's replay is still the one served
//               getGames(code) -> [{ n, v, winner, turn, names }]   the pitch's
//                           finished matches, by n (push.ts gameLine)
//               getGame(code, n) -> the same, for match n (its own item, or the
//                           pitch's replay when that is match n)
//               getReplay(code) -> { v, made, n, data, sealed, cpu, level, exp } | null   only a
//                           replay with both halves (kept and its final snapshot)
//               getShare, keepShare, countShare              shared matches
//               countRecord(kind, day, { cap, bytesCap, bytes }, exp) -> bool   one more
//                           stored "game" or "report" on the UTC day's counter (count and
//                           bytes), false when a cap is reached
//               countErrors(day, { cap, bytesCap, bytes }, exp) -> bool   the same for
//                           the web game's error reports, on reports#<day> | errors
//   recordPush({ key, raw }) -> "kept" | "had"   the signed push as it came, gzipped, to
//                           the games bucket under `key`, only when nothing is there
//   keepReport({ t, report }), recordGame({ t, game })   as the rooms function kept them
//   keepError({ t, error }) -> key   an error report, as checked, as ASCII JSON,
//                           kept for good under errors/ (records.ts); null: logged only
//   backupReplay({ code, made, n, v, hash, data }) -> "kept" | "had"   a kept replay's
//                           backup in the games bucket, a year (records.ts)
//   checkShare(g, { vouched }) -> { ok, why?, document, replay }  the reel function's check
//                           (waited for; `vouched`: the signed-in sharer's card name);
//                           throws a ShareBusy when it could not be had in time
//   startVerify({ pitch, made, n })   asks this function (the push one) to verify a
//                           finished match's result, asynchronously (API.md "Verified
//                           results"); null: no verdicts are made
//   verifyMatch(data) -> { ok, why?, step? }   the reel function's check of a kept replay with
//                           its final snapshot (waited for); a ShareBusy when it could
//                           not be had in time
//               putChecked(code, { made, n, v, ok }) -> "listed" | "unlisted" | "gone"
//                           the verdict on the match's game item, the pitch's replay and
//                           its line in the list of games (store, above)
//   startDeviceCheck({ acct, record, beta, t, tries })   asks the push function to check
//                           a device match paid at once (API.md "Badges", "Paid at once,
//                           checked after"), asynchronously; null: matches are paid
//                           only once played again, in the request
//   readGame(key) -> text | null   a one-device match's recording, as recordGame kept
//                           it (recordGame answers its key), for its score sheet
//   eraseGames(keys) -> n   deletes those recordings (games/browser/ keys only) when
//                           their account is deleted; throws when any is left, so the
//                           deletion stops and can be retried (records.ts s3GameEraser)
//   renderSheet(input) -> { ok, name, text } | { ok: false, why }   the reel function's score
//                           sheet of a kept replay or a recording (waited for; API.md
//                           "A game's score sheet")
//   secret({ scope }) -> string | null   the signing key for this Worker (cached)
//   accounts (null: closed)   createAccounts's options (accounts.ts: its store, mail,
//                           Turnstile, newsletter and city search); the account routes
//                           answer 503 accounts-off without them (API.md "Accounts")
//   checkSections(game) -> the same answer, or null   the match checked in sections side by
//                       side (sections.ts, API.md "Checked in sections"); null: whole
//   badges (null: off)   { store (the accounts table), runBadges(job) } (badges.ts, API.md
//                           "Badges"): a verified pitch match's signed-in seats keep their
//                           facts and badges, and so does a signed-in player's `game`;
//                           the account routes answer account/badges and account/claim
//   watch (null: off)    the push function's Watch a pitch: { store (the accounts
//                           table, accounts-store.ts), apns (accounts-services.ts
//                           apnsSender, or null) } (API.md "Watch a pitch")
//   originKey (null: no gate)    { key(), key({ fresh: true }) }, the key
//                           CloudFront sends in ORIGIN_HEADER on what it forwards; given,
//                           every route but `push` refuses a request without it (API.md
//                           "The origin gate"). Off unless the function is configured so.
//
// handle({ method, path, query, headers, body }) -> { status, headers, body }
// `body` is the raw request body as a Buffer; headers are lower case.
//
// What it logs is API.md "Logs": a `request` line for every request (its route, status,
// time and, refused, the refusal's code), a `push` line for every push taken, an `error`
// line where something failed, and the `product` lines of product.ts, which never say
// who.

import {
  ApiError,
  LIMITS,
  ORIGIN_HEADER,
  PITCH_CODE,
  asciiJson,
  checkErrorReport,
  checkGame,
  checkReport,
  ERROR_KIND,
  checkShare as checkShareMessage,
  isObject,
  newPitchCode,
  originAllowed,
  originKeyMatches,
  shareHash,
  shareProblem,
  startsMode,
} from "./checks.ts";
import {
  accountRoute,
  createAccounts,
  hash,
  isBetaBuild,
  wideNetworkOf,
} from "./accounts.ts";
import { createWatch, variantAsked, variantShown } from "./social.ts";
import { CheckUnavailable, createBadges } from "./badges.ts";
import {
  OLD_RULES,
  createModeGames,
  homeSeats,
  homeStart,
} from "./mode-games.ts";
import { createModeChecks } from "./mode-checks.ts";
import { gameIds } from "./game-id.ts";
import { matchInfo, playerRemoved } from "./push.ts";
import { createPushReceiver } from "./push-receiver.ts";
import { homeLog, homePositions } from "./sections.ts";
import { engineOf, frontOf, gameFacts, productLine } from "./product.ts";
import { errorLine, logLine } from "../log.ts";
import { MODE_POLICY } from "../pitch-server/mode-policy.ts";
import { atLeast, majorMinor } from "../reels/tag.ts";
import { resultOfKept } from "./kept.ts";
import { deviceGameTarget, pitchGameTarget } from "./tags.ts";
import { replayOpen } from "../../src/replay/window.ts";
import type {
  AccountsStore,
  ApiReply,
  ApiRequest,
  DeviceGame,
  KeptMatch,
  Message,
  ModeGameRow,
  ModePolicy,
  PitchStore,
} from "./types.ts";

// The reel function could not take a share's check in time: answered `why: "busy"`.
export class ShareBusy extends Error {
  name = "ShareBusy";
}

export const ROUTES = {
  "/push": "POST",
  "/report": "POST",
  "/game": "POST",
  "/replay": "GET",
  "/reel": "POST",
  "/share": "POST",
  "/health": "GET",
  "/modes": "GET",
};

// How many times a verification is asked while the reel function is busy (each waits
// LIMITS.verifyQueueMs for a place): about ten minutes in all (API.md "Verified results").
export const VERIFY_TRIES = 10;

// A line of a pitch's list of games as the replay answer gives it: the winner and the
// turn only once that game's result is verified (API.md "Verified results").
// A game mode's is as its match ended until a check refuses it: nothing is shown of it but
// to its own client, and its check may be waiting for the reel function to have its engine.
export const gameAnswer = ({
  checked,
  ...line
}: {
  checked?: boolean;
  [key: string]: any;
}) =>
  checked === true || (line.variant && checked !== false)
    ? line
    : { ...line, winner: null, turn: null };

export function createApi({
  store,
  routes = "all",
  recordPush = null,
  keepReport = null,
  keepError = null,
  recordGame = null,
  backupReplay = null,
  checkShare = null,
  startVerify = null,
  startDeviceCheck = null,
  verifyMatch = null,
  checkSections = null,
  readGame = null,
  eraseGames = null,
  renderSheet = null,
  reelEngines = [],
  secret = async () => null,
  origins = [],
  originKey = null,
  policy = MODE_POLICY,
  accounts = null,
  watch = null,
  badges = null,
  limits = LIMITS,
  now = Date.now,
  pick = undefined,
  log = logLine,
  // which build answers (build.ts): GET /health's { commit, bundle }
  build = async () => ({ commit: null, bundle: null }),
}: {
  store: PitchStore;
  routes?: string;
  recordPush?: ((...args: any[]) => any) | null;
  keepReport?: ((...args: any[]) => any) | null;
  keepError?: ((...args: any[]) => any) | null;
  recordGame?: ((...args: any[]) => any) | null;
  backupReplay?: ((...args: any[]) => any) | null;
  checkShare?: ((...args: any[]) => any) | null;
  startVerify?: ((...args: any[]) => any) | null;
  startDeviceCheck?: ((...args: any[]) => any) | null;
  verifyMatch?: ((...args: any[]) => any) | null;
  checkSections?: ((...args: any[]) => any) | null;
  readGame?: ((...args: any[]) => any) | null;
  eraseGames?: ((...args: any[]) => any) | null;
  renderSheet?: ((...args: any[]) => any) | null;
  reelEngines?: any[];
  secret?: (...args: any[]) => any;
  origins?: any[];
  originKey?: { key: (...args: any[]) => any } | null;
  policy?: ModePolicy;
  accounts?: Omit<
    Parameters<typeof createAccounts>[0],
    "policy" | "pitches"
  > | null;
  watch?: {
    apns: { send: (...args: any[]) => any } | null;
    fcm?: { send: (...args: any[]) => any } | null;
    limits?: Record<string, any>;
    now?: (...args: any[]) => any;
    store: AccountsStore;
    web?: {
      publicKey?: (...args: any[]) => any;
      send: (...args: any[]) => any;
    } | null;
  } | null;
  badges?: {
    gifts?: (...args: any[]) => any;
    runBadges: (...args: any[]) => any;
    store: AccountsStore;
  } | null;
  limits?: any;
  now?: (...args: any[]) => any;
  pick?: (...args: any[]) => any;
  log?: (...args: any[]) => any;
  build?: (...args: any[]) => any;
}) {
  if (!["all", "site", "push"].includes(routes))
    throw new Error("Unknown API routes");
  const allowed = Object.fromEntries(
    Object.entries(ROUTES).filter(
      ([path]) =>
        routes === "all" || (routes === "push") === (path === "/push"),
    ),
  );
  const expiry = (s: number) => Math.floor(now() / 1000) + s;
  // a product line: only what product.ts lets through
  const did = (action: string, fields: Record<string, any> | undefined) => {
    const line = productLine(action, fields);
    if (line) log(line);
  };
  const failed = (where: string, error: any) => log(errorLine(where, error));
  // badges (badges.ts): off unless the function is configured for them (BADGES=on)
  const badger = badges
    ? createBadges({
        store: badges.store,
        pitches: store,
        runBadges: badges.runBadges,
        checkSections,
        now,
        log,
        ...(badges.gifts ? { gifts: badges.gifts } : {}),
      })
    : null;
  // who asks for a game mode's matches to be checked (mode-checks.ts)
  const modeChecks = accounts
    ? createModeChecks({
        store: accounts.store,
        now,
        startDeviceCheck,
        startVerify,
        failed,
      })
    : null;
  // accounts: createAccounts's options (accounts.ts) less the log, or null: closed
  const accountRoutes = (policy: ModePolicy) =>
    accounts
      ? createAccounts({
          policy,
          now,
          log,
          did,
          pitches: store,
          badges: badger,
          modeChecks,
          sheets: { readGame, renderSheet, engines: reelEngines },
          eraseGames,
          ...accounts,
        })
      : null;
  // Both views use the same session, rate limits and account rows. Older
  // clients keep private grants alone, including a 4.0 preview in progress.
  const account = accountRoutes({ ...policy, listed: [] });
  const supported = policy.listed.length ? accountRoutes(policy) : account;
  // Watch a pitch's pushes and the places' counts (social.ts createWatch): the push
  // function's, from `watch` ({ store, apns }), or null: a `lobby` push is taken and
  // nothing is sent, a `keep` counts nothing
  const watcher = watch
    ? createWatch({ now, log, did, pitches: store, policy, ...watch })
    : null;
  // a game mode's matches from Home, kept on their player's account
  const modeGames = account
    ? createModeGames({ store: accounts!.store, tags: account.tags, now })
    : null;
  const receivePush = createPushReceiver({
    store,
    recordPush,
    backupReplay,
    startVerify,
    watch: watcher,
    secret,
    limits,
    now,
    expiry,
    log,
    did,
  });

  // ---------- reports and one-device matches ----------

  // One more stored `kind` ("game", "report") of `bytes` today, within the day's caps
  // (limits: gamesPerDay and gameBytesPerDay, reportsPerDay and reportBytesPerDay; none
  // set, nothing is counted). Over a cap: 429 too-many, which the clients already read
  // as "try again later". A counter that cannot be written lets the record in: a lost
  // record is worse than one over the count.
  async function withinDay(kind: string, bytes: number, t: number) {
    const cap = limits[`${kind}sPerDay`] ?? null;
    const bytesCap = limits[`${kind}BytesPerDay`] ?? null;
    if (cap == null && bytesCap == null) return;
    const day = new Date(t).toISOString().slice(0, 10);
    let counted = true;
    try {
      counted = await store.countRecord(
        kind,
        day,
        { cap, bytesCap, bytes },
        expiry(limits.countTtl),
      );
    } catch (error) {
      failed(`${kind} count`, error);
    }
    if (!counted)
      throw new ApiError(
        "too-many",
        "Enough of these have come in today. Try again tomorrow.",
      );
  }

  // An error report from the web game or an Apple app (kind "error"): checked, counted
  // on the day's caps (reports#<day> | errors), and written to the log as one
  // `client-error` line (API.md "Logs"), its `front` the client that sent it (web, ios,
  // tvos, visionos, android; unknown when it named none), then kept privately for good:
  // those fields, and version 2's context, crumbs and game, which the line only counts
  // (keepError; API.md "An error report"). A store that fails is
  // logged and the report still answers ok: its log line is written. Over a cap: 429
  // too-many, which the clients ignore.
  async function errorReport(req: ApiRequest, msg: Message) {
    const e = checkErrorReport(msg, req.body.length, limits);
    const t = now();
    const text = asciiJson(e);
    let counted = true;
    try {
      counted = await store.countErrors(
        new Date(t).toISOString().slice(0, 10),
        {
          cap: limits.errorsPerDay ?? null,
          bytesCap: limits.errorBytesPerDay ?? null,
          bytes: text.length,
        },
        expiry(limits.countTtl),
      );
    } catch (error) {
      failed("error count", error);
    }
    if (!counted)
      throw new ApiError(
        "too-many",
        "Enough of these have come in today. Try again tomorrow.",
      );
    const { kind, client, ...rest } = e;
    const fields: Record<string, any> = { ...rest, front: client ?? "unknown" };
    // the log line stays small (Grafana's): version 2's detail is kept, and the line
    // says only what of it came
    const { context, crumbs, game, ...line } = fields;
    if (context) line.screen = context.screen;
    if (crumbs) line.crumbs = crumbs.length;
    if (game) line.game = game.kind;
    log({ event: "client-error", ...line });
    if (keepError) {
      try {
        await keepError({ t, error: asciiJson(fields) });
      } catch (error) {
        failed("error keep", error);
      }
    }
    return json(200, { ok: true });
  }

  async function report(req: ApiRequest, msg: Message) {
    if (msg?.r?.kind === ERROR_KIND) return errorReport(req, msg);
    const r = checkReport(msg, req.body.length, limits);
    if (!keepReport)
      throw new ApiError("unavailable", "Reports are not kept here.");
    const t = now();
    const text = asciiJson(r);
    await withinDay("report", text.length, t);
    try {
      await keepReport({ t, report: text });
    } catch (error) {
      failed("report", error);
      throw new ApiError("failed", "The report could not be kept.");
    }
    did("report", {
      kind: r.kind,
      mode: r.mode,
      front: frontOf(r.client),
      engine: engineOf(r.engine),
    });
    return json(200, { ok: true });
  }

  // One more game of `bytes` today, within the shares of the day one account, one network
  // and all guests may use (API.md "Shares of the day's games"), then within the day's
  // caps. The narrowest first, so a game over its own share uses up nobody else's. A
  // network is kept only as a hash. A share that cannot be counted lets the game in, and
  // a game refused further on is given back to the shares that had counted it.
  async function gameWithinDay(
    req: ApiRequest,
    acct: string | null | undefined,
    bytes: number,
    t: number,
  ) {
    const day = new Date(t).toISOString().slice(0, 10);
    const net = wideNetworkOf(req.ip);
    const network = net ? hash("net", net) : null;
    const {
      account,
      guestNetwork,
      network: all,
      guests,
    } = limits.gameShares ?? {};
    const part = (cap: number | null, f: number | undefined) =>
      cap == null ? null : Math.ceil(cap * (f ?? 1));
    const held: any[] = [];
    const giveBack = async () => {
      for (const who of held)
        try {
          await store.returnGameShare(day, who, bytes);
        } catch (error) {
          failed("game share count", error);
        }
    };
    for (const [who, f] of [
      ...(acct
        ? [[`acct#${hash("acct", acct)}`, account]]
        : network
          ? [[`guest#${network}`, guestNetwork]]
          : []),
      ...(network ? [[`net#${network}`, all]] : []),
      ...(acct ? [] : [["guests", guests]]),
    ]) {
      const cap = part(limits.gamesPerDay, f);
      const bytesCap = part(limits.gameBytesPerDay, f);
      if (f == null || (cap == null && bytesCap == null)) continue;
      let counted = true;
      try {
        counted = await store.countGameShare(
          day,
          who,
          { cap, bytesCap, bytes },
          expiry(limits.countTtl),
        );
        if (counted) held.push(who);
      } catch (error) {
        failed("game share count", error);
      }
      if (!counted) {
        await giveBack();
        throw new ApiError(
          "too-many",
          "Enough of these have come in today. Try again tomorrow.",
        );
      }
    }
    try {
      await withinDay("game", bytes, t);
    } catch (error) {
      await giveBack();
      throw error;
    }
  }

  // One more match from Home by this account this hour: each may be played again to check
  // it (API.md "The day's caps"). A count that cannot be made lets it in.
  async function gameWithinHour(acct: string, t: number) {
    const cap = limits.accountGamesPerHour ?? null;
    if (cap == null || !accounts) return;
    const hour = Math.floor(t / 3600_000);
    let counted = true;
    try {
      counted = await accounts.store.count(
        `limit#home-games#${hash("acct", acct)}`,
        String(hour),
        cap,
        (hour + 2) * 3600,
      );
    } catch (error) {
      failed("account game count", error);
    }
    if (!counted)
      throw new ApiError(
        "too-many",
        "You have sent a lot of matches this hour. Try again later.",
      );
  }

  async function game(req: ApiRequest, msg: Message) {
    // the computer against itself: a page open since before 4.0 still sends these. Taken,
    // so it logs no failure, and not kept (Jamie, 2026-12-24)
    if (msg?.g?.mode === "watch" && !startsMode(msg.g.start))
      return json(200, { ok: true });
    const g = checkGame(msg, req.body.length, limits);
    if (startsMode(g.start)) return modeGame(req, msg, g);
    // A guest transfer may cross a sign-out or a change of cookie in another tab.
    // Resolve the session once. The supplied id only narrows who may keep the game.
    const transfer = msg.forAccount !== undefined;
    const owner = transfer ? await account?.sessionAccount(req) : null;
    if (transfer && (!owner || owner !== msg.forAccount))
      throw new ApiError("account-changed", "The signed-in player changed.");
    if (!recordGame)
      throw new ApiError("unavailable", "Matches are not kept here.");
    const t = now();
    const text = asciiJson(g);
    // whose share of the day it is: a session that cannot be read counts as a guest's
    let sender = owner;
    if (!transfer)
      try {
        sender = (await account?.sessionAccount(req)) ?? null;
      } catch (error) {
        failed("game session", error);
      }
    if (sender) await gameWithinHour(sender, t);
    await gameWithinDay(req, sender, text.length, t);
    let record: any = null;
    try {
      record = await recordGame({ t, game: text });
    } catch (error) {
      failed("game", error);
      throw new ApiError("failed", "The match could not be kept.");
    }
    did("game", gameFacts(g));
    // a signed-in player's match on one device earns badges (API.md "Badges"): only
    // with the session's cookie, never a Kid match; a failure is logged and the match
    // is kept all the same. A match the account keeps gets its tag (API.md "Tags").
    // A match that says how it ended (`final`) is paid at once and checked after, by
    // the push function; any other is played again here first ("Paid at once, checked
    // after").
    let tag: any = null;
    let logged: any = null;
    let reward: any = null;
    let played = false;
    if (badger && account) {
      try {
        const acct = sender ?? (await account.sessionAccount(req));
        if (acct) {
          // a match from a TestFlight build earns the beta bonus (API.md "Chips")
          const beta = isBetaBuild(req);
          const job = {
            acct,
            record: typeof record === "string" ? record : null,
            beta,
            t,
          };
          let kept: any = null;
          if (typeof g.final === "string" && job.record) {
            const t0 = now();
            try {
              kept = await badger.deviceFast({ acct, g, beta });
            } catch (error) {
              // the reel function busy, or failing: the long way, below
              failed("badges fast", error);
              kept = "failed";
            }
            log({
              event: "badges",
              kind: "device-fast",
              badges: kept,
              ms: Math.max(0, now() - t0),
            });
            // paid unchecked: the check is asked for now, or made here when it cannot be
            // once: a match sent again has its check already, or is having it
            if (kept === "kept") {
              if (await claimCheck(acct, g)) await askCheck(job, g);
            } else if (kept !== "played") kept = null;
          }
          if (kept === null) {
            kept = await badger.deviceGame({ acct, g, beta });
            log({ event: "badges", kind: "device", badges: kept });
          }
          // another account has been paid for this game: there is nothing to add
          played = kept === "played";
          if (kept === "kept") {
            const mk = await badger.deviceId(acct, g);
            tag = await account.tags.assign(deviceGameTarget(acct, mk));
            // the Backyard's game in the account's log (API.md "Your games")
            try {
              logged = await account.deviceLogged?.(
                acct,
                mk,
                gameFacts(g).level!,
                typeof record === "string" ? record : null,
              );
              if (transfer && logged)
                reward = await badger.chips.receipt(acct, logged.paid);
            } catch (error) {
              failed("games log", error);
            }
          }
        }
      } catch (error) {
        failed("badges", error);
      }
    }
    if (transfer && !logged && !played)
      throw new ApiError(
        "unavailable",
        "The game could not be added to Your games yet.",
      );
    return json(200, {
      ok: true,
      ...(tag ? { tag } : {}),
      ...(reward ? { reward } : {}),
    });
  }

  // ---------- a game mode's match from Home (API.md "Modes", "Games from Home") ----------

  // One against the computer, played on one device by an account that has the mode, or had
  // it when the match began: its
  // recording and its row on the account are kept, and the push function plays it again
  // and pays it. Sent again it is the same match (game-id.ts), and one
  // still waiting for its check is asked for again (mode-checks.ts). Nothing of Kubb's
  // is written.
  async function modeGame(req: ApiRequest, msg: Message, g: DeviceGame) {
    const acct = (await account?.sessionAccount(req)) ?? null;
    if (msg.forAccount !== undefined && (!acct || acct !== msg.forAccount))
      throw new ApiError("account-changed", "The signed-in player changed.");
    const from = homeStart(g.start);
    // (one that began before the mode was taken away is still taken)
    if (
      !acct ||
      !(await (
        atLeast(majorMinor(g.engine), policy.client.engine)
          ? supported
          : account
      )!.mayKeepHome(
        acct,
        from ?? {
          variant: JSON.parse(g.start)?.opts?.variant,
          started: 0,
        },
      ))
    )
      throw new ApiError(
        "variant",
        "Your account cannot play this game mode yet.",
      );
    if (!from || g.mode !== "solo")
      throw new ApiError(
        "bad-message",
        "A game mode's match sent here is one person against the computer.",
      );
    if (!recordGame || !startDeviceCheck)
      throw new ApiError("unavailable", "Matches are not kept here.");
    const t = now();
    const say = (kept: string) =>
      log({ event: "mode-game", variant: from.variant, kept });
    let { id, row } = await modeGames!.homeOf(acct, from, gameIds(g));
    if (!row) {
      const text = asciiJson(g);
      await gameWithinHour(acct, t);
      await gameWithinDay(req, acct, text.length, t);
      let record;
      try {
        record = await recordGame({ t, game: text });
        await modeGames!.homeKept(acct, from, id, {
          at: t,
          record,
          final: g.final!,
          actions: g.actions.length,
        });
      } catch (error) {
        failed("mode game", error);
        throw new ApiError("failed", "The match could not be kept.");
      }
      row = await modeGames!.home(acct, from, id);
      // sent twice at once, or the account is being deleted: no row names this recording
      if (row?.record !== record && eraseGames)
        await eraseGames([record]).catch((error: any) =>
          failed("mode game recording", error),
        );
      say("kept");
    } else say("had");
    if (row)
      try {
        await modeChecks!.ask(acct, row as ModeGameRow);
      } catch (error) {
        // the row is kept: the match sent again asks again
        failed("mode check ask", error);
        throw new ApiError("unavailable", "The match could not be checked.");
      }
    return json(200, { ok: true, id });
  }

  // The push function's job for one: { acct, record, variant, t, tries }. Played again
  // with every check a pitch's match has but the server's own record of it, then paid by
  // its mode's rules (mode-chips.ts). An engine or a revision that is not here gives no
  // verdict, and it is asked for again later (mode-checks.ts).
  async function modeHomeCheck(job: {
    acct: string;
    record: string;
    t: number;
    tries: number;
    variant: string;
  }) {
    const t0 = now();
    const tries = Number.isSafeInteger(job.tries) ? job.tries : 1;
    let g: any = null;
    const say = (check: string, fields: any = {}) => {
      log({
        event: "mode-check",
        ...(Number.isFinite(job.t) ? { ageMs: Math.max(0, t0 - job.t) } : {}),
        check,
        ...fields,
        variant: job.variant,
        engine: engineOf(g?.engine),
        actions: Array.isArray(g?.actions) ? g.actions.length : null,
        tries,
        ms: Math.max(0, now() - t0),
      });
      return { deviceCheck: check };
    };
    if (!verifyMatch || !watcher || !readGame) return say("unavailable");
    try {
      g = JSON.parse((await readGame(job.record)) ?? "null")?.game ?? null;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    const from = homeStart(g?.start);
    if (!from) return say("no-record");
    let out;
    const played = asciiJson({
      engine: g.engine,
      start: g.start,
      log: homeLog(g),
    });
    try {
      out =
        (await checkSections?.({
          replay: played,
          positions: homePositions(g),
          home: true,
        })) ?? (await verifyMatch(played, { home: true, spentMs: now() - t0 }));
    } catch (error) {
      if (!(error instanceof ShareBusy)) throw error;
      if (!startDeviceCheck || tries >= VERIFY_TRIES) return say("gave-up");
      await startDeviceCheck({ ...job, tries: tries + 1 });
      return say("busy");
    }
    // (`shape`: a check function from before matches from Home)
    const old = out?.why === "engine" && out.step === "old";
    if (!old && (out?.why === "engine" || out?.step === "shape"))
      return say("engine", { step: out.step });
    if (out?.ok === true && !homeSeats(from, out.mode?.seats))
      out = { ok: false, step: "seats" };
    const gave = await watcher.modeHomeChecked(
      job.acct,
      from,
      gameIds(g),
      old ? OLD_RULES : out?.ok === true ? out.mode : null,
    );
    if (!gave) return say("had");
    if (old) return say("old");
    return out?.ok === true
      ? say("ok")
      : say("refused", { step: out?.step ?? null });
  }

  // ---------- kept replays ----------

  const codeOf = (x: string) => {
    if (typeof x !== "string" || !PITCH_CODE.test(x))
      throw new ApiError("bad-pitch", "That is not a pitch code.");
    return x;
  };

  // `n`: one match's replay (a series' or a rematch's earlier game), else the last
  const gameOf = (x: string | null) => {
    if (x == null) return null;
    if (!/^[1-9][0-9]{0,3}$/.test(x))
      throw new ApiError("bad-message", "`n` must be a match number.");
    return Number(x);
  };

  async function replay(req: ApiRequest) {
    const code = codeOf(req.query.get("pitch"));
    const n = gameOf(req.query.get("n"));
    // a game mode's matches only when the request names the mode (API.md "Modes")
    const asked = variantAsked(req, { any: true });
    let item: any = null;
    let games: any[] = [];
    try {
      item = n ? await store.getGame(code, n) : await store.getReplay(code);
      games = await store.getGames(code);
      if (!variantShown(item, asked)) item = null;
      games = games.filter((line) => variantShown(line, asked));
    } catch (error) {
      failed("replay", error);
      throw new ApiError("unavailable", "The replay could not be read.");
    }
    // Past the replay window (src/replay/window.ts): the record answers with the
    // match's result and no replay (API.md "replay").
    const expired = !!item && !replayOpen(item.v, now());
    did("replay", { outcome: !item ? "none" : expired ? "expired" : "found" });
    // each game's tag (API.md "Tags"), for the games of the served match's pitch
    let tagged = new Map<any, any>();
    if (item && account?.tags)
      try {
        tagged = await account.tags.gameTags(code, item.made);
      } catch (error) {
        failed("replay tags", error);
      }
    const head = asciiJson({
      pitch: code,
      v: item?.v ?? 0,
      at: item?.v ?? null,
      sealed: !!item?.sealed,
      ...(item?.variant ? { variant: item.variant } : {}),
      // with tags open (the accounts table): the served match's and each game's
      ...(account?.tags ? { tag: (item && tagged.get(item.n)) ?? null } : {}),
      games: games.map((line) => ({
        ...gameAnswer(line),
        ...(account?.tags ? { tag: tagged.get(line.n) ?? null } : {}),
      })),
      ...(expired
        ? { expired: true, n: item.n ?? null, result: resultOfKept(item) }
        : {}),
    });
    // the emotes kept with the match (API.md "Emotes"), beside the replay and never in
    // it, when there are any: JSON the push receiver wrote, without who sent them
    const emotes =
      item && !expired && typeof item.emotes === "string"
        ? `,"emotes":${item.emotes}`
        : "";
    return raw(
      200,
      `${head.slice(0, -1)}${emotes},"replay":${item && !expired ? item.data : "null"}}`,
    );
  }

  // ---------- verified results (API.md "Verified results") ----------

  // One finished match's result checked once, on its own engine, by the reel function, and
  // the verdict kept on its records. Invoked asynchronously by the push that made the
  // match whole; a throw makes Lambda try again (twice), so only what may pass on a
  // second try throws: the reel function busy or failing, a store that cannot be written, a
  // list of games that has no line for the match yet.
  async function verify(
    job: { made: number; n: number; pitch: string; tries?: number } | null,
  ) {
    const t0 = now();
    const code =
      typeof job?.pitch === "string" && PITCH_CODE.test(job.pitch)
        ? job.pitch
        : null;
    const made = Number.isSafeInteger(job?.made) ? job.made : null;
    const n = Number.isSafeInteger(job?.n) && job.n >= 1 ? job.n : null;
    const say = (verdict: string, fields: any = {}) => {
      log({
        event: "verify",
        pitch: code,
        made,
        n,
        verify: verdict,
        ...fields,
        ms: Math.max(0, now() - t0),
      });
      return { verify: verdict };
    };
    if (!code || !made || !n) return say("bad-job");
    if (!verifyMatch) return say("unavailable");
    const item = await store.getGame(code, n);
    // not whole yet (its other half's push asks again), or a later pitch's match
    if (!item || item.made !== made) return say("not-whole");
    if (item.sealed) return say("sealed");
    let ok: any = null;
    let out: any = null;
    if (item.checked?.old && item.checked.v === item.v) return say("old");
    if (item.checked && item.checked.v === item.v)
      ok = item.checked.ok === true;
    let engine: any = null;
    try {
      engine = majorMinor(JSON.parse(item.data!)?.engine);
    } catch {
      engine = null;
    }
    // a player was taken off while it was played: it counts for nobody, and there is
    // nothing to play again
    if (ok === null && playerRemoved(item.data)) {
      if (item.variant) {
        if (!watcher) return say("engine", { engine });
        await watcher.modeChecked(code, item, null);
      }
      out = { ok: false, why: "removed" };
      ok = false;
    }
    if (ok === null) {
      // (a game mode's plays on the modes' engine, which only the reel function knows)
      if (!item.variant && (!engine || !reelEngines.includes(engine)))
        out = { ok: false, why: "engine", step: "engine" };
      else {
        const facts = item.variant ? null : (badger?.factsFor?.(item) ?? null);
        try {
          out = checkSections
            ? await checkSections({
                replay: item.data,
                positions: await pitchPositions(code, item),
                facts,
              })
            : null;
          out ??= await verifyMatch(item.data, {
            spentMs: now() - t0,
            facts,
            // the start's stamp, the pitch server's own (the replay's text is a device's)
            ...(item.variant ? { started: item.started ?? null } : {}),
          });
        } catch (error) {
          // the reel function's two places taken: asked again
          // later, a fresh invocation each time, VERIFY_TRIES in all
          const tries = Number.isSafeInteger(job!.tries) ? job!.tries : 1;
          if (
            !(error instanceof ShareBusy) ||
            !startVerify ||
            tries >= VERIFY_TRIES
          )
            throw error;
          await startVerify({ pitch: code, made, n, tries: tries + 1 });
          return say("busy", { tries, engine });
        }
      }
      // a game mode's match (API.md "Modes"): its seats' facts and chips before the
      // verdict is kept, each written once. One the function has no rules for (its
      // revision is gone, or not here yet) gets no verdict, so it can be asked again
      if (item.variant) {
        if (out?.why === "engine" && out.step === "old" && watcher) {
          await watcher.modeChecked(code, item, OLD_RULES);
          await store.putChecked(code, {
            made,
            n,
            v: item.v,
            ok: false,
            old: true,
          });
          return say("old", { engine });
        }
        if (out?.why === "engine" || !watcher) return say("engine", { engine });
        // the mode it plays as is the one its pitch keeps it as
        if (out?.ok === true && out.mode?.variant !== item.variant)
          out = { ok: false, why: "does-not-replay", step: "variant" };
        await watcher.modeChecked(
          code,
          item,
          out?.ok === true ? out.mode : null,
        );
      }
      ok = out?.ok === true;
    }
    const listed = await store.putChecked(code, { made, n, v: item.v, ok });
    if (listed === "unlisted")
      throw new Error("the match is not on its pitch's list of games yet");
    // a verified match's badges (API.md "Badges"): the reel function busy or failing throws,
    // and Lambda asks again; the verdict is kept by then, so it is not checked twice,
    // and the seats' facts are kept once
    if (ok && badger && !item.variant) {
      const kept = await badger.matchKept({
        code,
        item,
        verifiedFacts: out?.facts,
      });
      log({ event: "badges", kind: "pitch", badges: kept });
    }
    // who won, on the players' rows in their games log (API.md "Your games")
    if (ok && !item.variant && watcher?.verified)
      await watcher.verified({ code, item });
    return say(out ? (ok ? "ok" : (out?.why ?? "does-not-replay")) : "had", {
      ...(out && !ok && out.step ? { step: out.step } : {}),
      engine,
    });
  }

  // The positions kept while a pitch's match was played (push-receiver.ts): of a long one
  // every eighth action's, or every sixteenth's, so as not to read more than there is use
  // for. None when they cannot be read: the whole check needs none.
  async function pitchPositions(code: string, item: KeptMatch) {
    try {
      const actions = JSON.parse(item.data!).log.length;
      let every = limits.positionEvery;
      while (actions / every > limits.positionsMax) every *= 2;
      const seqs: any[] = [];
      for (let seq = every; seq < actions; seq += every) seqs.push(seq);
      return await store.getPositions(code, {
        made: item.made,
        n: item.n,
        seqs,
      });
    } catch (error) {
      failed("positions", error);
      return null;
    }
  }

  // ---------- a device match paid at once, checked after (API.md "Badges") ----------

  // The check of a match `game` paid at once, asked of the push function (an
  // asynchronous invoke). An ask that fails is no unchecked pay: the check is made here,
  // in the request, instead.
  // A claim that cannot be made asks all the same: no pay goes unchecked.
  async function claimCheck(acct: string, g: DeviceGame) {
    try {
      return await badger!.claimCheck(acct, g);
    } catch (error) {
      failed("device check claim", error);
      return true;
    }
  }

  async function askCheck(
    job: { acct: string; beta: boolean; record: string | null; t: number },
    g: DeviceGame,
  ) {
    try {
      if (!startDeviceCheck) throw new Error("no device checks here");
      await startDeviceCheck({ ...job, tries: 1 });
      return;
    } catch (error) {
      failed("device check ask", error);
    }
    await checkDevice(job, g, { tries: 1, inline: true });
  }

  // The push function's job { acct, record, beta, t, tries }: the recording read back from
  // the games bucket and checked (badges.deviceCheck). Every end is one `device-check`
  // line. A check that cannot run (the reel function busy, an engine it does not carry,
  // its error, the recording not there yet) is asked again in a fresh invocation, ten in
  // all, then given up with the pay as it was. Anything else throws, and Lambda tries the
  // invocation twice more.
  //
  // Only a refusal takes pay back, or a match the engine fails on while the checker is
  // shown to be well. A fault of ours fails every match, so after the tenth try three more
  // runs are asked for, one after another (`proof`): a match known to be good, this one
  // again, the good one again. Only good, failed, good takes the pay back; anything else
  // leaves it. (Thirteen runs in a chain at most: Lambda may stop a loop at sixteen.)
  async function deviceCheck(job: {
    acct: string;
    beta?: boolean;
    proof?: string;
    record: string;
    t: number;
    tries: number;
    variant?: string;
  }) {
    if (typeof job?.variant === "string") return modeHomeCheck(job as any);
    const tries = Number.isSafeInteger(job?.tries) ? job.tries : 1;
    return checkDevice(job, await homeGame(job?.record), { tries });
  }

  // A match from Home read back from the games bucket, or null.
  async function homeGame(record: string | null) {
    if (typeof record !== "string" || !record.startsWith("games/browser/"))
      return null;
    const text = readGame ? await readGame(record) : null;
    try {
      return (text && JSON.parse(text)?.game) || null;
    } catch {
      return null;
    }
  }

  // How the checker does with a match known to be good on this engine: "ok", or why that
  // is not shown.
  async function checkerNow(engine: string | null) {
    try {
      const good = await homeGame(engine && (await badger!.goodRecord(engine)));
      if (!good) return "none";
      return (await badger!.playsAgain(good)) ? "ok" : "failed";
    } catch (error) {
      failed("device check good", error);
      return error instanceof ShareBusy ? "busy" : "failed";
    }
  }

  async function checkDevice(
    job: {
      acct: string;
      beta?: boolean;
      proof?: string;
      record: string | null;
      t: number;
      tries?: number;
    },
    g: DeviceGame | null,
    { tries = 1, inline = false }: { tries?: number; inline?: boolean } = {},
  ) {
    const t0 = now();
    const say = (check: string, fields: any = {}) => {
      log({
        event: "device-check",
        ...(Number.isFinite(job?.t) ? { ageMs: Math.max(0, t0 - job.t) } : {}),
        check,
        ...fields,
        engine: engineOf(g?.engine),
        actions: Array.isArray(g?.actions) ? g.actions.length : null,
        tries,
        ...(inline ? { inline: true } : {}),
        ms: Math.max(0, now() - t0),
      });
      return { deviceCheck: check };
    };
    const acct = typeof job?.acct === "string" ? job.acct : null;
    if (!acct) return say("bad-job");
    // asked again later, a fresh invocation each time, VERIFY_TRIES in all; then, for the
    // engine's own error, the proof above; else given up, the pay as it was
    const again = async (why: string) => {
      const next =
        tries < VERIFY_TRIES
          ? { tries: tries + 1 }
          : why === "engine-error"
            ? { proof: job.proof === "again" ? "after" : "before" }
            : null;
      if (inline || !startDeviceCheck || !next) return say("gave-up", { why });
      await startDeviceCheck({ ...job, ...next });
      return say("busy", { why });
    };
    if (!badger) return say("gave-up", { why: "badges-off" });
    if (!g) return again("no-record");
    const engine = engineOf(g.engine);
    if (job.proof === "before" || job.proof === "after") {
      const why = "engine-error";
      const known = await checkerNow(engine);
      if (known !== "ok") return say("gave-up", { why, known });
      if (job.proof === "after")
        return say("gave-up", {
          why,
          known,
          ...(await badger.deviceUnread(acct, g)),
        });
      await startDeviceCheck!({ ...job, proof: "again" });
      return say("busy", { why, known });
    }
    let out;
    try {
      out = await badger.deviceCheck({
        acct,
        g,
        beta: job.beta === true,
        t: Number.isFinite(job.t) ? job.t : now(),
      });
    } catch (error) {
      if (error instanceof ShareBusy) return again("busy");
      if (error instanceof CheckUnavailable) return again(error.why);
      say("failed", { why: String(error?.message ?? error).slice(0, 120) });
      throw error;
    }
    if (out.check === "ok" && engine && typeof job.record === "string")
      try {
        await badger.rememberGood(engine, job.record);
      } catch (error) {
        failed("device check good", error);
      }
    return say(out.check, {
      ...(out.why ? { why: String(out.why).slice(0, 120) } : {}),
      ...(out.reversed !== undefined
        ? { reversed: out.reversed, amount: out.amount ?? 0 }
        : {}),
    });
  }

  // ---------- highlight reels, gone (API.md "reel") ----------

  // Highlight reels went in web 3.0.24 (the owner, 2026-12-14: "We are going to remove
  // reels entirely and just focus on replay on the web."). Apps in people's hands may
  // still ask: every well formed request is answered as a server with no renderer always
  // was, which each of them shows as a final "cannot be made right now", with no polling.
  // Nothing is read, written or started. The product line stays, so the dashboards show
  // how long older apps go on asking.
  async function reel(req: ApiRequest, msg: Message) {
    const code = codeOf(msg?.pitch);
    did("reel", { outcome: "none", why: "unavailable" });
    return json(200, { pitch: code, v: 0, reel: null, why: "unavailable" });
  }

  // ---------- sharing a match against the computer ----------

  // A shared match's pitch is all there: its sealed state and its replay.
  async function complete(code: string) {
    const [state, kept] = await Promise.all([
      store.getState(code),
      store.getReplay(code),
    ]);
    return !!state?.sealed && !!kept;
  }

  // A shared match's tag: the sealed pitch's one game's, given the first time it is
  // asked for. Null when tags are closed (no accounts table) or it could not be had.
  async function sharedTag(code: string) {
    if (!account?.tags) return null;
    try {
      const item = await store.getReplay(code);
      if (!item) return null;
      return await account.tags.assign(
        pitchGameTarget(code, item.made, item.n),
      );
    } catch (error) {
      failed("share tag", error);
      return null;
    }
  }

  async function share(req: ApiRequest, msg: Message) {
    const tags = {
      front: frontOf(msg?.g?.client),
      engine: engineOf(msg?.g?.engine),
    };
    // `again`: a match shared before, answered with the code it already has
    const answer = async (code: string | null, why?: string, again = false) => {
      did("share", {
        ...tags,
        outcome: code ? (again ? "again" : "shared") : "refused",
        why,
      });
      // the shared game's tag (API.md "Tags"): its link is /t/<tag>, which never
      // carries the code
      const tag = code ? await sharedTag(code) : null;
      return json(200, {
        code,
        v: code ? 1 : 0,
        ...(tag ? { tag } : {}),
        ...(why ? { why } : {}),
      });
    };
    const checked = checkShareMessage(msg, req.body.length, limits);
    if (checked.why) return answer(null, checked.why);
    const g = checked.g!;
    if (!checkShare || !reelEngines.length) return answer(null, "unavailable");
    const engine = majorMinor(g.engine);
    if (!engine || !reelEngines.includes(engine)) return answer(null, "engine");
    // what the reel function would refuse anyway, refused before the day's count is spent
    const junk = shareProblem(g);
    if (junk) return answer(null, junk);

    const hash = shareHash(g);
    let stale: any = null;
    try {
      const had = await store.getShare(hash);
      if (had && (await complete(had.code)))
        return answer(had.code, undefined, true);
      stale = had?.code ?? null;
    } catch (error) {
      failed("share read", error);
      throw new ApiError("failed", "The share could not be read.");
    }
    const t = now();
    const day = new Date(t).toISOString().slice(0, 10);
    let counted;
    try {
      counted = await store.countShare(
        day,
        limits.sharesPerDay,
        expiry(limits.countTtl),
      );
    } catch (error) {
      failed("share count", error);
      throw new ApiError("failed", "The share could not be counted.");
    }
    if (!counted) return answer(null, "busy");

    // the sharer's own card name when signed in (the session's cookie): the one typed
    // name the check may take (API.md "Sharing a match"; Jamie, 2026-12-10: only account
    // holders have typed names). A failure to read it is a guest's share.
    let vouched: any[] = [];
    if (account?.sessionCardName)
      try {
        const own = await account.sessionCardName(req);
        if (own) vouched = [own];
      } catch (error) {
        failed("share account", error);
      }
    let out;
    try {
      out = await checkShare(g, { vouched });
    } catch (error) {
      if (error instanceof ShareBusy || error?.name === "ShareBusy")
        return answer(null, "busy");
      failed("share check", error);
      throw new ApiError("failed", "The match could not be checked.");
    }
    if (!out?.ok) {
      const why = ["engine", "name", "does-not-replay", "too-long"].includes(
        out?.why,
      )
        ? out.why
        : "does-not-replay";
      return answer(null, why);
    }

    // Kept: the sealed state, its replay and the key, all three or none, a year on.
    let r;
    try {
      r = JSON.parse(out.replay);
    } catch {
      r = null;
    }
    if (!isObject(r) || typeof r.snap !== "string")
      throw new ApiError("failed", "The checked match has no replay.");
    const until = expiry(limits.keepTtl);
    const info = matchInfo(r);
    const n = Number.isSafeInteger(r.n) ? r.n : 1;
    const code = newPitchCode(pick);
    let kept;
    try {
      kept = await store.keepShare(
        hash,
        code,
        {
          state: {
            made: t,
            n,
            seq: Array.isArray(r.log) ? r.log.length : 0,
            over: true,
            snap: r.snap,
            hash: r.hash ?? null,
            ...info,
            sealed: true,
            rev: 1,
            exp: until,
          },
          replay: {
            made: t,
            n,
            v: t,
            data: out.replay,
            snap: r.snap,
            hash: r.hash ?? null,
            cpu: info.cpu,
            level: info.level,
            exp: until,
          },
        },
        { stale },
      );
    } catch (error) {
      failed("share write", error);
      throw new ApiError("failed", "The share could not be kept.");
    }
    if (!kept) {
      let won: any = null;
      try {
        won = await store.getShare(hash);
        if (won && !(await complete(won.code))) won = null;
      } catch {
        won = null;
      }
      if (!won) throw new ApiError("failed", "The share could not be kept.");
      return answer(won.code, undefined, true);
    }
    // the backup after the share is kept, under the code it was kept with; a backup that
    // fails is logged and the share still answers (it is kept, and a second try would
    // find it and back up nothing)
    if (backupReplay) {
      try {
        await backupReplay({
          code,
          made: t,
          n,
          v: t,
          hash: r.hash ?? null,
          data: out.replay,
        });
      } catch (error) {
        failed("share backup", error);
      }
    }
    return answer(code);
  }

  // ---------- HTTP ----------

  function cors(req: ApiRequest) {
    const origin = req.headers.origin;
    if (!origin) return {}; // the iPhone app and the pitch server send none
    if (!originAllowed(origin, origins))
      throw new ApiError("forbidden", "That origin may not call this.");
    return { "access-control-allow-origin": origin, vary: "origin" };
  }

  // The origin gate (API.md "The origin gate"): with a key configured, a request that
  // did not come through CloudFront, which adds the key as ORIGIN_HEADER, is refused.
  // A key that cannot be read refuses too: the gate is on, so nothing passes unchecked.
  async function gate(req: ApiRequest) {
    if (!originKey) return;
    const given = req.headers[ORIGIN_HEADER];
    const key = await originKey.key();
    if (originKeyMatches(given, key)) return;
    // the key may have been changed since it was read: once more, read afresh
    if (typeof given === "string" && given) {
      const again = await originKey.key({ fresh: true });
      if (again && again !== key && originKeyMatches(given, again)) return;
    }
    throw new ApiError("forbidden", "Call this through throwingwood.com.");
  }

  // Every request leaves one `request` line: which call, how it was answered, how long
  // it took and, refused, the refusal's code, and for an app's call whether it came with
  // the origin header (`edge`, its presence only, never its value). Never the path of a
  // call that is not one of ours, a query, a header or a body.
  async function handle(req: ApiRequest) {
    const t0 = now();
    const seen = { route: "other", code: null, edge: null };
    const res = await respond(req, seen);
    log({
      event: "request",
      route: seen.route,
      method: ["GET", "POST", "PUT", "DELETE", "OPTIONS"].includes(req.method)
        ? req.method
        : "other",
      status: res.status,
      ms: Math.max(0, now() - t0),
      ...(seen.code ? { code: seen.code } : {}),
      ...(seen.edge !== null ? { edge: seen.edge } : {}),
    });
    return res;
  }

  async function respond(
    req: ApiRequest,
    seen: { code: any; edge: any; route: string },
  ) {
    let extra: Record<string, any> = {};
    try {
      const path = String(req.path || "/")
        .replace(/^\/api(?=\/)/, "")
        .replace(/\/$/, "");
      // accounts (accounts.ts): the site's calls, several methods a path; closed
      // (503 accounts-off) while the function has no accounts table
      const own = routes !== "push" ? accountRoute(path) : null;
      if (own) {
        seen.route = own.name;
        seen.edge = typeof req.headers[ORIGIN_HEADER] === "string";
        await gate(req);
        extra = cors(req);
        const methods = own.methods;
        if (req.method === "OPTIONS")
          return {
            status: 204,
            headers: {
              ...extra,
              "access-control-allow-methods": `${methods.join(", ")}, OPTIONS`,
              "access-control-allow-headers":
                "content-type, x-throwing-wood-modes",
              "access-control-max-age": "86400",
            },
            body: "",
          };
        if (!methods.includes(req.method))
          throw new ApiError("method", `Use ${methods.join(" or ")} here.`);
        if (!account)
          throw new ApiError("accounts-off", "Accounts are not open yet.");
        const routes =
          req.headers["x-throwing-wood-modes"] === policy.client.engine
            ? supported
            : account;
        return withHeaders(await routes!.handle(req, path), extra);
      }
      const want = Object.hasOwn(allowed, path) && allowed[path];
      if (!want) throw new ApiError("not-found", "There is nothing here.");
      seen.route = path.slice(1);
      if (path !== "/push") {
        seen.edge = typeof req.headers[ORIGIN_HEADER] === "string";
        await gate(req);
        extra = cors(req);
      }
      if (req.method === "OPTIONS" && path !== "/push")
        return {
          status: 204,
          headers: {
            ...extra,
            "access-control-allow-methods": `${want}, OPTIONS`,
            "access-control-allow-headers": "content-type",
            "access-control-max-age": "86400",
          },
          body: "",
        };
      if (req.method !== want)
        throw new ApiError("method", `Use ${want} here.`);
      if (path === "/push") return json(200, await receivePush(req));
      if (path === "/replay") return withHeaders(await replay(req), extra);
      if (path === "/modes")
        return withHeaders(json(200, policy.client), extra);
      if (path === "/health")
        return withHeaders(json(200, { ok: true, ...(await build()) }), extra);
      if (req.body.length > limits.bodyBytes)
        throw new ApiError("too-big", "That request is too big.");
      let msg;
      try {
        msg = JSON.parse(req.body.toString("utf8"));
      } catch {
        throw new ApiError("bad-message", "Send JSON.");
      }
      if (!isObject(msg)) throw new ApiError("bad-message", "Send an object.");
      const route: Record<string, (...args: any[]) => any> = {
        "/report": report,
        "/game": game,
        "/reel": reel,
        "/share": share,
      };
      return withHeaders(await route[path](req, msg), extra);
    } catch (error) {
      seen.code = error instanceof ApiError ? error.code : "failed";
      if (error instanceof ApiError)
        return withHeaders(
          json(error.status, {
            ...error.body,
            error: error.code,
            message: error.message,
          }),
          {
            ...(error.code === "forbidden" ? {} : extra),
            ...error.headers,
          },
        );
      failed("unhandled", error);
      return withHeaders(
        json(500, { error: "failed", message: "Something went wrong." }),
        extra,
      );
    }
  }

  return { handle, verify, deviceCheck };
}

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const raw = (status: number, body: string) => ({
  status,
  headers: { ...HEADERS },
  body,
});
const json = (status: number, value: Record<string, any>) =>
  raw(status, asciiJson(value));
const withHeaders = (res: ApiReply, extra: Record<string, any>) => ({
  ...res,
  headers: { ...res.headers, ...extra },
});
