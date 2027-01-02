#!/usr/bin/env node
// The pitch server and the api function on this machine, for `npm run dev` and the tests,
// on 127.0.0.1 only. No Cloudflare and no AWS: the pitch core
// (backend/pitch-server/core.ts) runs in this process over the `ws` package, its effects
// carried out as the Durable Object does (as tests/pitch-server/harness.mjs does, without
// the storage: a pitch here never sleeps), and the api core (backend/api/core.ts) over
// its in-memory store (backend/api/memory-store.ts). Pushes go from one to the other in
// this process, signed with a made-up local key, so the api's pitch records, final
// snapshots and kept replays are made exactly as on AWS.
//
//   node tools/pitch-dev.mjs [--port 8797]              pitch server and api on one port
//   node tools/pitch-dev.mjs --api-only [--port 8798]   the api alone (beside `wrangler dev`)
//
// One port answers:
//   GET  /ws?pitch=<code>   the WebSocket (PROTOCOL.md); a literal "ping" is answered "pong"
//   GET  /open              the open games list, as the Worker's
//   GET  /health            "ok"
//   *    /api/<call>        the api (backend/api/API.md); /api/push takes signed pushes
//
// startPitchServer() for the tests: `url` (ws://...), `apiUrl` (http://.../api),
// `httpUrl`, `pitch(code)` (the core's state), `dropAll()` / `drop(code)` (every socket,
// or a pitch's, cut at once as a deploy or a network change would), `api` (its store and
// records), `verified()` (every verification asked so far, done) and `close()`.
//
// `reel` answers unavailable, as on AWS since highlight reels went (docs/CHECKS.md);
// `reelEngines` says which engines the stand-in's checks take. Shares are checked in this process by the
// reel function's own check when `shareChecker: true` (or from the command line), on
// this checkout's engines (`reelEngines` defaults to them then). A finished match's
// result is verified (API.md "Verified results") in this process, after the push that
// made it whole is answered, when `verifier: true` (or from the command line), by the
// reel function's own verification, or by `verifier(data)` a test passes; otherwise no
// result is verified and a finished match's link shows no winner. A game's score sheet
// (API.md "A game's score sheet") is made in this process by the reel function's own
// code when `sheetRenderer: true` (or from the command line), or by the
// `sheetRenderer(input)` a test passes; one-device recordings are read back from
// `records`.
//
// Accounts (API.md "Accounts") are open here on a memory table (`accounts: false` closes
// them, as production is without its table): no mail is sent, and each sign-in mail is
// kept in `mails` (the tests read the link and code there) and its code written to the
// log (the console, run from the command line). Turnstile passes any token but "fail", the newsletter is a list in memory
// (`newsletter`), the city search is a fixed list (accounts-services.ts FAKE_PLACES), and
// the cookie is `tw_session` without Secure (a __Host- cookie needs https). Watch a
// pitch's Apple pushes go nowhere: each is kept in `apnsSent` ({ token, sandbox, text,
// pitch }) and logged; a pitch made with `options.watchPush` sends its `lobby` pushes
// to this api at once (no gap between them here). Typed names (API.md "Typed names")
// follow /versions.json's social.typedNames, as the api's do, and are judged here with
// no network: every name is fine but one with "grumpy" in it (`localJudge`).
//
// Game modes (API.md "Modes"): a pitch's record is read from this api when a socket comes
// and nobody is on, as the Worker does, and handed to the core when it is a mode's or a
// Quick Pitch's (another Kubb pitch's is not). KUBB_DEV_MODES ("baseball,power"), or `modes`, flags
// every account here for them.
//
// Gifts (API.md "Gifts", "On this machine"): the config's gifts are chips.json's, or the
// file KUBB_DEV_GIFTS names (a list of gifts, or `{ "gifts": [...] }`), read again on
// every settle so it can change while this runs; `gifts` (a function or a list) for the
// tests. A gift in the file that does not pass is left out and said in the log.

import fs from "node:fs";
import { createECDH } from "node:crypto";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import {
  memberKey,
  rebuildPitch,
  step,
  PITCH_CODE,
} from "../backend/pitch-server/core.ts";
import { effectRunner } from "../backend/pitch-server/effects.ts";
import { report, listing, playing } from "../backend/pitch-server/src/lobby.ts";
import {
  houseLevel,
  houseList,
  houseNext,
  houseOn,
  playingNowOn,
} from "../backend/pitch-server/src/house.ts";
import { pushRequest, sealPush } from "../backend/pitch-server/src/push.ts";
import { corsHeaders } from "../backend/pitch-server/src/http.ts";
import { createApi } from "../backend/api/core.ts";

// The local api's typed-name judge (typed-names.ts's judge contract): never Haiku.
async function localJudge(kind, list, suggest) {
  return {
    verdicts: list.map((n) =>
      /grumpy/i.test(n)
        ? { ok: false, reason: "local: grumpy" }
        : { ok: true, reason: "local" },
    ),
    suggestions: suggest ? ["Happy Grandma", "Grandma Jo", "Sunny Gran"] : [],
  };
}
import { memoryStore } from "../backend/api/memory-store.ts";
import { memoryRecords } from "../backend/api/records.ts";
import { memoryAccountsStore } from "../backend/api/accounts-store.ts";
import {
  MODE_POLICY,
  modePolicy,
} from "../backend/pitch-server/mode-policy.ts";
import { MODES_SK } from "../backend/api/modes-flag.ts";
import { ENGINES_SK } from "../backend/api/engines-flag.ts";
import { experimentalEngines } from "./lua-bundle.mjs";
import { giftsProblems } from "../backend/api/gifts.ts";
import { fakePlaces } from "../backend/api/accounts-services.ts";
import { NAMES } from "../backend/pitch-server/names.ts";
import { servedGames } from "./pitch-games.mjs";
import { SOCIAL } from "../src/site/versions.ts";

// Not a secret: the key this machine's pitch server and api sign and check pushes with.
export const LOCAL_PUSH_KEY = "local-dev-pushes-only";
// Not a secret either: the key this machine's api signs player cards with and its pitch
// server checks them with (PROTOCOL.md section 3b, API.md "The card token").
export const LOCAL_CARD_KEY = "local-dev-cards-only";
export const DEV_ORIGINS = ["http://localhost", "http://127.0.0.1"];

// The idle alarm is 30 days away. Node reduces a delay above 2^31-1 ms
// to 1 ms, so wait in chunks and keep only the current timer cancellable.
export function setPitchAlarm(p, at, tick) {
  clearTimeout(p.timer);
  p.timer = null;
  if (at == null) return;
  const max = 2 ** 31 - 1;
  function schedule() {
    const delay = Math.min(max, Math.max(0, at - Date.now()));
    p.timer = setTimeout(() => {
      // Even a short timer can fire just before the wall-clock deadline.
      // The core only emits a new alarm when the deadline changes.
      if (Date.now() < at) schedule();
      else tick();
    }, delay);
  }
  schedule();
}

export async function startPitchServer({
  port = 0,
  host = "127.0.0.1",
  pitches = true,
  options = {},
  origins = DEV_ORIGINS,
  shareChecker = false,
  verifier = false,
  stage4 = process.env.KUBB_STAGE_4 === "true",
  reelEngines = [],
  sheetRenderer = false,
  accounts = true,
  accountRecovery = false,
  // Tests may supply a simulated provider. Never construct a live client here.
  appleService = null,
  verifySteam = null,
  // badges (API.md "Badges") on the accounts' memory table, their jobs run in this
  // process (tools/reels-dev.mjs devBadgesRunner): off unless asked, as `npm run dev`
  // does, so a test not about badges is answered 503 as before
  badges = false,
  // gifts (API.md "Gifts"): a list or () -> list in place of chips.json's; null is the
  // file KUBB_DEV_GIFTS names, else chips.json's own. None unless asked: chips.json's
  // begin and end on real dates, and from then on every test that signs in had the
  // Christmas gift's card over the page a moment after it loaded
  gifts = [],
  // game modes every account here plays: a list, by default KUBB_DEV_MODES's
  modes = (process.env.KUBB_DEV_MODES ?? "").split(",").filter(Boolean),
  // the public modes, as MODE_POLICY has them unless KUBB_DEV_PUBLIC_MODES names some
  publicModes = process.env.KUBB_DEV_PUBLIC_MODES?.split(",").filter(Boolean) ??
    MODE_POLICY.listed,
  disabledModes = (process.env.KUBB_DEV_DISABLED_MODES ?? "")
    .split(",")
    .filter(Boolean),
  signinOrigin = null,
  // the Worker's switches for the 2.1 parts (PROTOCOL.md 4b and section 5 "open"):
  // { HOUSE_PITCHES: "on", PLAYING_NOW: "on", HOUSE_COPIES, HOUSE_CODES_LOCAL }
  env = {},
  log = () => {},
} = {}) {
  // the matches it plays itself, as the Worker does (docs/SERVER-GAMES.md)
  const games = servedGames();
  const store = memoryStore();
  const records = memoryRecords();
  let checkShare = null;
  if (shareChecker === true) {
    const { devShareChecker, devReelEngines } = await import("./reels-dev.mjs");
    checkShare = devShareChecker({ log, stage4 });
    // the engines the check plays, as REEL_ENGINES on AWS: without them the api
    // answers every share `unavailable` (QA play-through 2026-12-02, npm run dev)
    if (!reelEngines.length)
      reelEngines = devReelEngines(undefined, { stage4 });
  } else if (typeof shareChecker === "function") checkShare = shareChecker;
  let verifyMatch = null;
  if (verifier === true) {
    const { devVerifier, devReelEngines } = await import("./reels-dev.mjs");
    verifyMatch = devVerifier({ log, stage4 });
    if (!reelEngines.length)
      reelEngines = devReelEngines(undefined, { stage4 });
  } else if (typeof verifier === "function") verifyMatch = verifier;
  let renderSheet = null;
  if (sheetRenderer === true) {
    const { devSheetRenderer, devReelEngines } =
      await import("./reels-dev.mjs");
    renderSheet = devSheetRenderer({ log, stage4 });
    if (!reelEngines.length)
      reelEngines = devReelEngines(undefined, { stage4 });
  } else if (typeof sheetRenderer === "function") renderSheet = sheetRenderer;
  // Lambda's asynchronous invoke: after the push is answered, one at a time, tried
  // twice more when it throws
  let verifying = Promise.resolve();
  const startVerify = verifyMatch
    ? async (job) => {
        verifying = verifying.then(async () => {
          await new Promise((r) => setTimeout(r, 0));
          for (let i = 0; i < 3; i++) {
            try {
              await api.verify(job);
              return;
            } catch (error) {
              log("verify failed", String(error?.message || error));
            }
          }
        });
      }
    : null;
  // accounts on a memory table, nothing sent anywhere
  const mails = [];
  const newsletter = new Set();
  const accountStore = memoryAccountsStore();
  // every account here has those modes, and with KUBB_DEV_ENGINES=1 each engine on trial
  const given = {
    ...(modes.length ? { [MODES_SK]: { modes } } : {}),
    ...(process.env.KUBB_DEV_ENGINES === "1"
      ? { [ENGINES_SK]: { engines: experimentalEngines().map((e) => e.mm) } }
      : {}),
  };
  if (Object.keys(given).length) {
    const get = accountStore.get;
    accountStore.get = async (pk, sk) =>
      (await get(pk, sk)) ??
      (given[sk] && pk.startsWith("acct#") ? { pk, sk, ...given[sk] } : null);
  }
  const apnsSent = [];
  // Follow a pitch's browser pushes (webpush.ts) go nowhere either: each is kept in
  // `webSent` ({ token, keys, title, text, pitch }). The key a browser subscribes with is
  // a local pair made here, so a page can subscribe (a test's stand-in PushManager).
  const webSent = [];
  const localVapid = createECDH("prime256v1");
  localVapid.generateKeys();
  const webPushKey = async () =>
    localVapid.getPublicKey().toString("base64url");
  const accountOptions = accounts
    ? {
        store: accountStore,
        appleService,
        verifySteam,
        identityFlags: {
          steamPair: !!verifySteam,
          accountRecovery,
          appleWeb: !!appleService,
          appleSignIn: !!appleService,
          appleLink: !!appleService,
          appleCreate: !!appleService,
        },
        sendMail: async (mail) => {
          mails.push(mail);
          const code = /code: (\d{3} \d{3})/.exec(mail.text)?.[1];
          if (code) log(`sign-in code for the local api: ${code}`);
        },
        turnstile: async (token) => (token === "fail" ? "fail" : "pass"),
        turnstileMode: "enforce",
        newsletter: {
          subscribe: async (e) => {
            const created = !newsletter.has(e);
            newsletter.add(e);
            return { created };
          },
          unsubscribe: async (e) => void newsletter.delete(e),
          remove: async (e) => void newsletter.delete(e),
        },
        places: fakePlaces(),
        names: NAMES,
        typedNames: {
          judge: localJudge,
          on: () => SOCIAL.typedNames === true,
        },
        cookie: { name: "tw_session", secure: false },
        cardKey: async () => LOCAL_CARD_KEY,
        webPushKey,
        // a device no longer in use (API.md "The device in use"): told to its pitch here
        // at once, as the Worker's POST /release tells the Durable Object
        release: async ({ pitch, acct, d, u }) => {
          const p = live.get(pitch);
          if (p) event(p, { type: "release", acct, d, u });
        },
        // the mailed link opens the page (the preview), not this api
        signinOrigin: signinOrigin ?? "http://127.0.0.1:4322",
      }
    : null;
  if (!gifts && process.env.KUBB_DEV_GIFTS)
    gifts = giftsFile(process.env.KUBB_DEV_GIFTS, log);
  let badgeOptions = null;
  if (badges && accounts) {
    const { devBadgesRunner } = await import("./reels-dev.mjs");
    badgeOptions = {
      store: accountStore,
      runBadges: devBadgesRunner({ log, stage4 }),
      ...(gifts
        ? { gifts: typeof gifts === "function" ? gifts : () => gifts }
        : {}),
    };
  }
  // a device match paid at once, checked after (backend/api/API.md "Badges"): the push
  // function's asynchronous check, here after the game is answered, one at a time,
  // tried twice more when it throws, as Lambda does
  let checking = Promise.resolve();
  const startDeviceCheck = badgeOptions
    ? async (job) => {
        checking = checking.then(async () => {
          await new Promise((r) => setTimeout(r, 0));
          for (let i = 0; i < 3; i++) {
            try {
              await api.deviceCheck(job);
              return;
            } catch (error) {
              log("device check failed", String(error?.message || error));
            }
          }
        });
      }
    : null;
  const policy = modePolicy({
    publicModes,
    disabled: Object.fromEntries(disabledModes.map((id) => [id, Date.now()])),
  });
  const api = createApi({
    policy,
    accounts: accountOptions,
    badges: badgeOptions,
    watch: accounts
      ? {
          store: accountStore,
          apns: {
            send: async (m) => {
              apnsSent.push(m);
              log(`a Watch a pitch push: ${m.text}`);
              return { ok: true, gone: false, status: 200, reason: null };
            },
          },
          web: {
            send: async (m) => {
              webSent.push(m);
              log(`a Follow a pitch browser push: ${m.text}`);
              return { ok: true };
            },
          },
        }
      : null,
    store,
    recordPush: records.recordPush,
    keepReport: records.keepReport,
    keepError: records.keepError,
    recordGame: records.recordGame,
    readGame: records.readGame,
    renderSheet,
    checkShare,
    startVerify,
    startDeviceCheck,
    verifyMatch,
    reelEngines,
    secret: async () => LOCAL_PUSH_KEY,
    origins,
    log,
  });

  const lobby = new Map(); // the open games list: pitch code -> row (lobby.ts)
  const live = new Map(); // pitch code -> { state, sockets: Map(conn -> ws), timer }
  let connSeq = 0;
  let listSeq = 0;

  async function apiHandle(req, body) {
    const url = new URL(req.url, "http://127.0.0.1");
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k] = v;
    return api.handle({
      method: req.method,
      path: url.pathname,
      query: url.searchParams,
      headers,
      body,
      ip: req.socket.remoteAddress ?? null,
    });
  }

  // ---------- one pitch ----------

  function pitchOf(code) {
    let p = live.get(code);
    if (!p) {
      const r = rebuildPitch({
        code,
        stored: null,
        conns: [],
        now: Date.now(),
        options: {
          cardKey: LOCAL_CARD_KEY,
          disabledModes: policy.client.disabled,
          house: houseLevel(env, code),
          houseNext: houseNext(env, code),
          playingNow: playingNowOn(env),
          games,
          pin: true,
          ...options,
        },
      });
      p = { code, state: r.state, sockets: new Map(), timer: null };
      live.set(code, p);
      apply(p, r.effects);
    }
    return p;
  }

  function event(p, e) {
    const r = step(p.state, { ...e, now: Date.now() });
    apply(p, r.effects);
  }

  // Each pitch's runner, its ports bound to that pitch (backend/pitch-server/effects.ts).
  function apply(p, effects) {
    p.run ??= effectRunner({
      send: (e) => {
        const text = JSON.stringify(e.frame);
        for (const to of e.to) {
          const ws = p.sockets.get(to);
          if (ws && ws.readyState === 1) ws.send(text);
        }
      },
      close: (e) => {
        const ws = p.sockets.get(e.conn);
        p.sockets.delete(e.conn);
        try {
          ws?.close(e.code ?? 1000, String(e.reason ?? "").slice(0, 120));
        } catch {}
      },
      // nothing sleeps here, so nothing need be kept
      attach: () => {},
      persist: () => {},
      wipe: () => {
        clearTimeout(p.timer);
        if (p.sockets.size === 0) live.delete(p.code);
      },
      alarm: (e) =>
        setPitchAlarm(p, e.at, () => {
          const heard = {};
          for (const [conn, ws] of p.sockets)
            if (ws.pinged) heard[conn] = ws.pinged;
          event(p, { type: "tick", heard });
        }),
      push: (e) => deliver(p, e),
      lobby: (e) =>
        deliver(p, {
          k: `lobby:${Date.now()}`,
          made: p.state.made,
          topic: "lobby",
          body: {
            pitch: p.code,
            people: e.people,
            ...(e.accounts?.length ? { accounts: e.accounts } : {}),
            ...(e.who ? { who: e.who } : {}),
          },
          lobby: true,
        }),
      listing: (e) =>
        report(
          lobby,
          { pitch: p.code, entry: e.entry, at: Date.now(), seq: ++listSeq },
          Date.now(),
        ),
      // this stand-in reads no pitch record (the Durable Object does)
      "read-record": () => {},
      // the Worker logs these diagnostics. No remote logger here.
      note: () => {},
    });
    p.run(effects);
  }

  // A push to the api, signed as the Worker signs it, then confirmed to the core.
  async function deliver(p, e) {
    const req = await pushRequest({
      url: "/api/push",
      secret: LOCAL_PUSH_KEY,
      pitch: p.code,
      made: e.made,
      k: e.k,
      topic: e.topic,
      body: await sealPush(e.topic, e.body, p.code, (id) =>
        memberKey(p.state, id),
      ),
      sent: Date.now(),
    });
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: req.init.headers,
      body: Buffer.from(req.init.body),
    });
    if (e.lobby) {
      if (res.status >= 300) log("lobby push refused", res.status, res.body);
      return;
    }
    if (res.status >= 200 && res.status < 300 && live.get(p.code) === p)
      event(p, { type: "pushed", k: e.k });
    else if (res.status >= 300) log("push refused", res.status, res.body);
  }

  // A pitch's record, asked of the api as the Worker asks (pitch-do.ts readRecord),
  // for a game mode's pitch, a Quick Pitch and a Backyard: the tests of Kubb's lasting pitches here
  // have no record.
  async function readRecord(code) {
    if (live.get(code)?.sockets.size) return;
    const now = Date.now();
    const req = await pushRequest({
      url: "/api/push",
      secret: LOCAL_PUSH_KEY,
      pitch: code,
      made: now,
      k: `record:${now}`,
      topic: "record",
      body: { pitch: code },
      sent: now,
    });
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: req.init.headers,
      body: Buffer.from(req.init.body),
    });
    const record = res.status === 200 ? JSON.parse(res.body).pitch : null;
    if (record) event(pitchOf(code), { type: "record", record });
  }

  // ---------- the server ----------

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const origin = req.headers.origin ?? null;
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end("ok");
    }
    if (url.pathname === "/open" && pitches) {
      const h = corsHeaders(origin, origins);
      if (req.method === "OPTIONS") {
        res.writeHead(204, h);
        return res.end();
      }
      const now = Date.now();
      res.writeHead(200, {
        ...h,
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      return res.end(
        JSON.stringify({
          now,
          games: listing([...lobby.values()], now),
          ...playing([...lobby.values()], now, {
            houses: houseOn(env) ? houseList(env) : null,
            playingNow: playingNowOn(env),
          }),
        }),
      );
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const out = await apiHandle(req, Buffer.concat(chunks));
      res.writeHead(out.status, out.headers ?? {});
      return res.end(out.body ?? "");
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", async (req, socket, head) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const code = url.searchParams.get("pitch") ?? "";
    const origin = req.headers.origin;
    const originOk =
      origin == null ||
      origins.some((o) => {
        try {
          const a = new URL(o);
          const b = new URL(origin);
          return (
            a.protocol === b.protocol &&
            a.hostname === b.hostname &&
            (a.port === "" || a.port === b.port)
          );
        } catch {
          return false;
        }
      });
    if (
      !pitches ||
      url.pathname !== "/ws" ||
      !PITCH_CODE.test(code) ||
      !originOk
    ) {
      socket.write("HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    await readRecord(code);
    wss.handleUpgrade(req, socket, head, (ws) => {
      const p = pitchOf(code);
      const conn = `c${++connSeq}`;
      p.sockets.set(conn, ws);
      ws.on("message", (data, isBinary) => {
        const text = isBinary ? null : data.toString("utf8");
        if (text === "ping") {
          ws.send("pong");
          ws.pinged = Date.now();
          return;
        }
        if (live.get(code) !== p) return;
        event(p, { type: "frame", conn, text: text ?? data });
      });
      ws.on("close", () => {
        if (!p.sockets.has(conn)) return;
        p.sockets.delete(conn);
        if (live.get(code) === p) event(p, { type: "close", conn });
      });
      ws.on("error", () => {});
    });
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  const at = `${host}:${server.address().port}`;

  return {
    url: `ws://${at}`,
    httpUrl: `http://${at}`,
    apiUrl: `http://${at}/api`,
    port: server.address().port,
    api: { store, accountStore, records, handle: api.handle },
    /** The sign-in mails the api would have sent: { to, subject, text, html }. */
    mails,
    /** The Watch a pitch pushes the api would have sent to Apple. */
    apnsSent,
    webSent,
    /** The addresses on the newsletter in memory. */
    newsletter,
    lobby,
    /** Every verification asked so far, done (`verifier`). */
    verified: () => verifying,
    /** The core's state of a pitch (read only), or null. */
    pitch(code) {
      return live.get(code)?.state ?? null;
    },
    /** Cut every socket at once (a deploy, a network change): no close frame. */
    dropAll() {
      for (const p of live.values())
        for (const ws of p.sockets.values()) ws.terminate();
    },
    drop(code) {
      for (const ws of live.get(code)?.sockets.values() ?? []) ws.terminate();
    },
    async close() {
      for (const p of live.values()) {
        clearTimeout(p.timer);
        for (const ws of p.sockets.values()) ws.terminate();
      }
      live.clear();
      wss.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

// The gifts in a file, read on each call: a list, or { gifts: [...] }. A file that cannot
// be read is no gifts; a gift that does not pass is left out (createGifts does that)
// and its problems logged once for each version of the file.
export function giftsFile(file, log = () => {}) {
  let said = null;
  return () => {
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (error) {
      if (said !== error.message) log(`gifts file: ${error.message}`);
      said = error.message;
      return [];
    }
    let list;
    try {
      const data = JSON.parse(text);
      list = Array.isArray(data) ? data : (data?.gifts ?? []);
    } catch (error) {
      if (said !== text) log(`gifts file: ${error.message}`);
      said = text;
      return [];
    }
    if (said !== text) {
      const problems = giftsProblems(list);
      log(
        problems.length
          ? `gifts file: ${problems.join("; ")}`
          : `gifts file: ${list.length} gift(s)`,
      );
      said = text;
    }
    return list;
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const apiOnly = args.includes("--api-only");
  const i = args.indexOf("--port");
  const port = Number(i >= 0 ? args[i + 1] : apiOnly ? 8798 : 8797);
  const s = await startPitchServer({
    port,
    pitches: !apiOnly,
    shareChecker: true,
    verifier: true,
    sheetRenderer: true,
    badges: true,
    gifts: null, // the site's own, or KUBB_DEV_GIFTS's
    log: (...a) => console.log(new Date().toISOString(), ...a),
  });
  console.log(
    apiOnly
      ? `api on ${s.apiUrl} (pushes to ${s.apiUrl}/push)`
      : `pitch server on ${s.url}, api on ${s.apiUrl}`,
  );
  const stop = () => s.close().then(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
