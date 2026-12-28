// The api exchanges (contract/README.md "Api exchanges"): one request and the api's own
// answer for every route the api takes, recorded by running its handlers (core.ts
// createApi) in this process over the in-memory stores, with every outside service a
// stub. The Apple apps and Android vendor contract/api-exchanges.json and decode each
// answer with their own models, so a field renamed or dropped here fails their tests,
// and tests/contract/api-exchanges.test.mjs fails here when a handler's answer drifts
// from the file.
//
// One made-up world, played as one story in order (each step sets up the next): made-up
// players at @example.test, generated names, made-up pitch codes, a fixed clock moved on
// by hand, and every random draw from one seeded stream, so the file is the same bytes on
// every run and every machine.
//
//   import { API_ROUTES, recordExchanges } from "./api-exchanges.mjs"
//   node tools/contract.mjs write    writes the file with the words contract
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { ROUTES, createApi } from "../backend/api/core.ts";
import { memoryStore } from "../backend/api/memory-store.ts";
import { memoryAccountsStore } from "../backend/api/accounts-store.ts";
import { ACCOUNT_ROUTES } from "../backend/api/accounts.ts";
import { fakePlaces } from "../backend/api/accounts-services.ts";
import {
  makerCommitment,
  makerProof,
  socialRoute,
} from "../backend/api/social.ts";
import { seatCommitment, seatProof } from "../backend/api/badges.ts";
import { sign } from "../backend/api/push.ts";
import { grantModes } from "../backend/api/modes-flag.ts";
import { modePolicy } from "../backend/pitch-server/mode-policy.ts";
import { VARIANTS } from "../backend/pitch-server/variants.ts";
import { memoryRecords } from "../backend/api/records.ts";
import { NAMES } from "../backend/pitch-server/names.ts";

// ---------- the routes ----------

// The templates social.ts answers (socialRoute); a dynamic segment is `{code}` or
// `{tag}`. Each is held to socialRoute below, so a template that no longer resolves
// fails the import.
const SOCIAL_TEMPLATES = [
  ["GET", "/pitches/near"],
  ["POST", "/pitches"],
  ["GET", "/pitches/list"],
  ["GET", "/account/pitches"],
  ["GET", "/account/watch"],
  ["GET", "/account/games"],
  ["POST", "/account/games/match"],
  ["PUT", "/account/backyard"],
  ["PUT", "/account/device"],
  ["DELETE", "/account/device"],
  ["GET", "/account/device/web-key"],
  ["PUT", "/account/watch/{code}"],
  ["DELETE", "/account/watch/{code}"],
  ["GET", "/pitch/{code}/place"],
  ["PUT", "/pitch/{code}/place"],
  ["PUT", "/pitch/{code}/scene"],
  ["GET", "/pitch/{code}/players"],
  ["POST", "/pitch/{code}/open-again"],
  ["GET", "/pitch/{code}"],
  ["DELETE", "/pitch/{code}"],
  ["GET", "/tag/{tag}"],
];
const SAMPLE = { "{code}": "k7mpq2rstw", "{tag}": "K7QM3RXT" };
const filled = (template) =>
  template.replace(/\{code\}|\{tag\}/g, (m) => SAMPLE[m]);

function socialKeys() {
  const listed = new Map();
  for (const [method, template] of SOCIAL_TEMPLATES) {
    const route = socialRoute(filled(template));
    if (!route || !route.methods.includes(method))
      throw new Error(`${method} ${template} is not a route social.ts answers`);
    listed.set(template, [...(listed.get(template) ?? []), method]);
  }
  // and every method each of them takes is listed
  for (const [template, methods] of listed)
    for (const m of socialRoute(filled(template)).methods)
      if (!methods.includes(m))
        throw new Error(`${m} ${template} is missing from SOCIAL_TEMPLATES`);
  return SOCIAL_TEMPLATES.map(([method, template]) => `${method} ${template}`);
}

// Every route the api answers, "METHOD /path" below /api, sorted.
export const API_ROUTES = Object.freeze(
  [
    ...Object.entries(ROUTES).map(([path, method]) => `${method} ${path}`),
    ...Object.entries(ACCOUNT_ROUTES).flatMap(([path, methods]) =>
      methods.map((m) => `${m} ${path}`),
    ),
    ...socialKeys(),
  ].sort(),
);

// A request's route key: its method and its path below /api, a pitch code or tag
// written as its template.
export function routeKey(method, path) {
  const p = path.replace(/^\/api(?=\/)/, "");
  return `${method} ${p
    .replace(/^\/tag\/[^/]+$/, "/tag/{tag}")
    .replace(/^\/(account\/watch|pitch)\/[^/]+/, "/$1/{code}")}`;
}

// ---------- one seeded stream for every random draw ----------

// SHA-256 of a seed and a counter, as many blocks as are asked for: the same bytes on
// every machine.
function seeded(seed) {
  let n = 0;
  let pool = Buffer.alloc(0);
  const bytes = (k) => {
    while (pool.length < k) {
      const block = crypto
        .createHash("sha256")
        .update(`${seed}:${n++}`)
        .digest();
      pool = Buffer.concat([pool, block]);
    }
    const out = pool.subarray(0, k);
    pool = pool.subarray(k);
    return Buffer.from(out);
  };
  // a whole number in [0, max), from 6 bytes (max is far below 2^48)
  const below = (max) => bytes(6).readUIntBE(0, 6) % max;
  return {
    bytes,
    below,
    randomInt: (a, b) => (b === undefined ? below(a) : a + below(b - a)),
    float: () => bytes(6).readUIntBE(0, 6) / 2 ** 48,
    uuid: () => {
      const b = bytes(16);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = b.toString("hex");
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    },
  };
}

// Some modules draw from node:crypto (or Math.random) directly, with no option to give
// them a source: a pitch's code and PIN salt (social.ts), a tag (tags.ts), a page of
// the list (pitch-list.ts), a record's key (records.ts), a ttl's jitter
// (push-receiver.ts). While recording, node:crypto's randomInt, randomBytes and
// randomUUID and Math.random draw from the seeded stream (syncBuiltinESMExports carries
// the change to every module's named import), and are put back after.
async function withSeededCrypto(rng, run) {
  const kept = {
    randomInt: crypto.randomInt,
    randomBytes: crypto.randomBytes,
    randomUUID: crypto.randomUUID,
    random: Math.random,
  };
  crypto.randomInt = (a, b, cb) => {
    const v = rng.randomInt(a, typeof b === "number" ? b : undefined);
    const done = typeof b === "function" ? b : cb;
    if (done) return done(null, v);
    return v;
  };
  crypto.randomBytes = (k, cb) => {
    const v = rng.bytes(k);
    if (cb) return cb(null, v);
    return v;
  };
  crypto.randomUUID = () => rng.uuid();
  Math.random = () => rng.float();
  syncBuiltinESMExports();
  try {
    return await run();
  } finally {
    crypto.randomInt = kept.randomInt;
    crypto.randomBytes = kept.randomBytes;
    crypto.randomUUID = kept.randomUUID;
    Math.random = kept.random;
    syncBuiltinESMExports();
  }
}

// ---------- the world ----------

const T0 = Date.UTC(2026, 11, 20, 18, 0, 0);
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-push-key-not-a-secret";
const CARD_KEY = "test-card-key-not-a-secret";
const MINUTE = 60_000;
const DAY = 24 * 3600_000;
// a gift (API.md "Gifts"), due from a day after the story starts
const GIFT = Object.freeze({
  id: "welcome-2026",
  chips: 1000,
  title: "A gift for you",
  message: "Some chips to spend on an emote.",
  from: new Date(T0 + DAY / 2).toISOString(),
  until: new Date(T0 + 3 * DAY).toISOString(),
  who: "existing",
});
// the engine's jobs (badges.ts runBadges), faked: every match is a person on A1
// against a bot, won by A at the king
function runBadges(job) {
  if (job.facts) {
    const seat = (side, extra) => ({
      date: job.facts.date,
      season: "2026-12",
      where: job.facts.where,
      side,
      seat: 1,
      name: "Brave Birch",
      key: `member-${side}1`,
      bot: false,
      result: side === "A" ? "won" : "lost",
      how: "king",
      doubles: 1,
      throws: 10,
      field: 6,
      base: 1,
      triples: 0,
      king: side === "A",
      ...extra,
    });
    return {
      ok: true,
      engine: "3.3.0",
      match: {
        winner: "A",
        how: "king",
        turns: 9,
        people: { A: 1, B: 0 },
        score: { A: { base: 5, field: 4 }, B: { base: 2, field: 3 } },
      },
      seats: [seat("A"), seat("B", { bot: true, level: "club" })],
    };
  }
  return {
    ok: true,
    engine: "3.3.0",
    adornments: [10, 30, 60],
    counts: job.count.players.map((recs) => ({
      badges: [
        {
          id: "played",
          count: recs.length,
          level: recs.length >= 1 ? "beginner" : undefined,
        },
      ],
      levels: 0,
      adornment: 0,
    })),
  };
}

// Apple's service (apple-provider.ts), a stub: no keys, no network. A flow's identity
// token says who the stub verifies ("apple-<who>"); sealing is plain base64url JSON.
function appleStub(now) {
  const enc = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const dec = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
  return {
    async client(platform) {
      return platform === "web"
        ? {
            audience: "com.example.throwingwood.web",
            redirectUri: "https://play.throwingwood.com/signin/apple/",
          }
        : { audience: "com.example.throwingwood" };
    },
    async seal(value, purpose) {
      return enc({ purpose, value });
    },
    async open(value, purpose) {
      const v = dec(value);
      if (v.purpose !== purpose) throw new Error("wrong purpose");
      return v.value;
    },
    async exchange(_flow, { identityToken }) {
      const who = String(identityToken).replace(/^apple-/, "");
      const t = Math.floor(now() / 1000);
      return {
        issuer: "https://appleid.apple.com",
        subject: `subject-${who}`,
        verifiedAt: t,
        issuedAt: t,
        verifiedEmail: `${who}@example.test`,
        credential: enc({ refresh: `refresh-${who}` }),
      };
    },
    async revoke() {},
    async notification(payload) {
      const p = dec(payload);
      return { ...p, at: Math.floor(now() / 1000) };
    },
  };
}

// The request headers an exchange shows: the ones that change the answer.
const SHOWN_REQUEST =
  /^(origin|content-type|cookie|authorization|x-tw-.*|x-throwing-wood-.*|x-pitch-.*|idempotency-key)$/;

function world(rng) {
  let t = T0;
  const now = () => t;
  const mails = [];
  const verifies = [];
  const pitches = memoryStore({ now });
  const store = memoryAccountsStore({ now });
  const records = memoryRecords();
  const reportsKept = [];
  const api = createApi({
    // every mode open, so a pause (mode-policy.ts) leaves the recorded exchanges alone
    policy: modePolicy({ publicModes: VARIANTS }),
    store: pitches,
    origins: [ORIGIN],
    now,
    log: () => {},
    secret: async () => SECRET,
    pick: (n) => rng.below(n),
    build: async () => ({
      commit: "0123456789abcdef0123456789abcdef01234567",
      bundle: "made-up-bundle",
    }),
    recordPush: records.recordPush,
    keepReport: async (entry) => reportsKept.push(entry),
    keepError: records.keepError,
    recordGame: records.recordGame,
    readGame: records.readGame,
    backupReplay: records.backupReplay,
    startVerify: async (job) => verifies.push(job),
    verifyMatch: async () => ({ ok: true }),
    checkShare: async (g) => ({
      ok: true,
      engine: g.engine,
      document: "{}",
      replay: JSON.stringify({
        v: 1,
        engine: g.engine,
        setup: {},
        cpu: "B",
        h0: "0",
        log: g.log.map((e, i) => ({ a: e.a, h: String(i + 1) })),
        snap: JSON.stringify({
          save: { game: { winner: g.end.winner, turn: 3 } },
        }),
        hash: String(g.log.length),
      }),
    }),
    renderSheet: async () => ({
      ok: true,
      engine: "3.3.0",
      name: "brave-birch-vs-computer.txt",
      text: "Brave Birch v Computer (Club)\n1. A throws: 1 kubb\n",
    }),
    reelEngines: ["3.3", "3.2"],
    accounts: {
      store,
      sendMail: async (m) => mails.push(m),
      turnstile: async (token) => (token === "good" ? "pass" : "fail"),
      turnstileMode: "enforce",
      newsletter: {
        subscribe: async () => ({ created: true }),
        unsubscribe: async () => {},
        remove: async () => {},
      },
      places: fakePlaces(),
      names: NAMES,
      cookie: { name: "__Host-tw_session", secure: true },
      signinOrigin: ORIGIN,
      cardKey: async () => CARD_KEY,
      // a made-up Steam id for each made-up player: the ticket's first two letters
      verifySteam: async (ticket) =>
        ({ aa: "76561190000000001", bb: "76561190000000002" })[
          ticket.slice(0, 2)
        ] ?? "76561190000000003",
      appleService: appleStub(now),
      identityFlags: {
        appleWeb: true,
        appleSignIn: true,
        appleLink: true,
        appleCreate: true,
        accountRecovery: true,
        steamPair: true,
      },
      webPushKey: async () =>
        "BMadeUpWebPushPublicKeyForTheContractOnly0123456789abcdefghijklmnopqrstuvwxyzABCDEFG",
      emotes: { chipsOn: () => true },
      random: (n) => rng.bytes(n),
      code6: () => String(rng.below(1_000_000)).padStart(6, "0"),
    },
    badges: {
      store,
      runBadges: async (job) => runBadges(job),
      gifts: () => [GIFT],
    },
    watch: { store, apns: null },
  });
  let ip = 0;
  const exchanges = [];
  const ids = new Set();
  // One call, recorded: `expect` is the status the story needs (a different one stops
  // the recording, with the answer, so a broken step is never written down).
  async function ex(
    id,
    about,
    { method, path, query, headers = {}, body, raw, origin = true, cookie },
    expect,
  ) {
    if (ids.has(id)) throw new Error(`exchange id ${id} is used twice`);
    ids.add(id);
    const route = routeKey(method, path);
    if (!API_ROUTES.includes(route))
      throw new Error(`${id}: ${route} is not one of API_ROUTES`);
    const text =
      raw !== undefined
        ? raw
        : body === undefined
          ? ""
          : typeof body === "string"
            ? body
            : JSON.stringify(body);
    const sent = {
      ...(origin ? { origin: ORIGIN } : {}),
      ...(text ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    };
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query ?? {}),
      headers: sent,
      body: Buffer.from(text),
      ip: `10.${(ip >> 8) & 255}.${ip++ & 255}.7`,
    });
    if (res.status !== expect)
      throw new Error(
        `${id}: ${method} ${path} answered ${res.status}, not ${expect}: ${res.body}`,
      );
    const type = res.headers["content-type"];
    let parsed;
    if (res.body) {
      try {
        parsed = JSON.parse(res.body);
      } catch {
        parsed = res.body;
      }
    }
    const shownHeaders = Object.fromEntries(
      Object.entries(sent).filter(([k]) => SHOWN_REQUEST.test(k)),
    );
    let reqBody;
    if (text) {
      try {
        reqBody = JSON.parse(text);
      } catch {
        reqBody = text;
      }
    }
    const resHeaders = {
      ...(res.headers["set-cookie"]
        ? { "set-cookie": res.headers["set-cookie"] }
        : {}),
      ...(res.headers["retry-after"]
        ? { "retry-after": res.headers["retry-after"] }
        : {}),
      ...(res.headers.location ? { location: res.headers.location } : {}),
      ...(type && type !== "application/json" ? { "content-type": type } : {}),
    };
    exchanges.push({
      id,
      route,
      about,
      request: {
        method,
        path: `/api${path}`,
        ...(query && Object.keys(query).length ? { query } : {}),
        headers: shownHeaders,
        ...(reqBody !== undefined ? { body: reqBody } : {}),
      },
      response: {
        status: res.status,
        headers: resHeaders,
        ...(parsed !== undefined ? { body: parsed } : {}),
      },
    });
    return {
      status: res.status,
      json: typeof parsed === "object" ? parsed : null,
      cookie: res.headers["set-cookie"]?.split(";")[0] ?? null,
    };
  }
  // a signed push from the pitch server (PROTOCOL.md, API.md "push")
  function push(
    id,
    about,
    { pitch, made, topic, k, body, secret = SECRET },
    expect = 200,
  ) {
    const raw = JSON.stringify({
      v: 1,
      pitch,
      made,
      k,
      topic,
      sent: t,
      body: { pitch, ...body },
    });
    return ex(
      id,
      about,
      {
        method: "POST",
        path: "/push",
        raw,
        origin: false,
        headers: {
          "x-pitch-scope": "production",
          "x-pitch-signature": sign(Buffer.from(raw), secret),
          "idempotency-key": `${pitch}:${made}:${k}`,
        },
      },
      expect,
    );
  }
  const lastMail = () => {
    const m = mails.at(-1);
    return {
      token: /#t=([A-Za-z0-9_-]+)/.exec(m.text)[1],
      code: /code: (\d{3}) (\d{3})/.exec(m.text).slice(1).join(""),
      text: m.text,
    };
  };
  // the recovery code in the last mail (account-recovery.ts)
  const lastRecoveryCode = () =>
    /recovery code is (\d{6})/.exec(mails.at(-1).text)[1];
  // the verifications the pushes asked for, run as the push function would
  const verifyAll = async () => {
    while (verifies.length) await api.verify(verifies.shift());
  };
  return {
    api,
    ex,
    push,
    lastMail,
    lastRecoveryCode,
    verifyAll,
    rng,
    store,
    pitches,
    exchanges,
    advance: (ms) => (t += ms),
    now,
  };
}

// What the file says of itself.
const ABOUT =
  "Every route the Throwing Wood api answers (backend/api/API.md), each with at least one " +
  "request that succeeds and its main refusals, recorded by running the api's own handlers " +
  "(backend/api/core.ts) over in-memory stores and stubbed outside services, in one " +
  'made-up world with a fixed clock (tools/api-exchanges.mjs; contract/README.md "Api ' +
  'exchanges"). Each exchange stands alone: `request` is exactly what a client sends ' +
  "(method, path, query, the headers that matter, the body), cookies included as an earlier " +
  "step set them, and `response` is what the api answered (status, set-cookie and the like, " +
  "the body). A client sends nothing: for each exchange it decodes `response.body` with its " +
  "own model for `route` and checks `status`. Made by `node tools/contract.mjs write`; never " +
  "edited by hand.";

// ---------- the story ----------

const CITY = {
  name: "Minneapolis",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.3,
};

// a snapshot as the pitch server sends one (only its shape matters to the api)
const SNAP = (winner, turn) =>
  JSON.stringify({ opts: {}, save: { game: { winner, turn } } });
// the member key of a guest seated on B1 at the first match (API.md "Claiming a match")
const GUEST_KEY = "GuestMemberKey0123456789abcdefghij";
// the member key of the player who opened an older pitch (API.md "Pitch places")
const MAKER_KEY = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
// an older pitch, opened by a pitch server before 3.0 pitches had records
const OLD_PITCH = "k7mpq2rstw";
const POINT = { lat: 44.98, lon: -93.27 };
const TICKET = (who, n) => (who + String(n).padStart(2, "0")).repeat(16);

async function story(w) {
  const { ex, push } = w;
  const GET = (path, opts = {}) => ({ method: "GET", path, ...opts });
  const POST = (path, body, opts = {}) => ({
    method: "POST",
    path,
    body,
    ...opts,
  });
  const PUT = (path, body, opts = {}) => ({
    method: "PUT",
    path,
    body,
    ...opts,
  });
  const DELETE = (path, opts = {}) => ({ method: "DELETE", path, ...opts });

  // ---------- before anyone signs in ----------
  await ex(
    "modes",
    "Public availability for guests, without private account flags.",
    GET("/modes"),
    200,
  );
  await ex(
    "health",
    "The api answers, with the build it runs.",
    GET("/health"),
    200,
  );
  await ex(
    "places",
    "The city search a player card picks from.",
    GET("/places", { query: { q: "Minn" } }),
    200,
  );
  await ex(
    "account-signed-out",
    "Refused: no session cookie.",
    GET("/account"),
    401,
  );

  // ---------- Anna signs in on the website, by link ----------
  await ex(
    "account-start",
    "The website asks for a sign-in mail (its bot check passed), in the language of its screen.",
    POST("/account/start", {
      email: "anna@example.test",
      turnstile: "good",
      newsletter: false,
      language: "sv",
    }),
    202,
  );
  await ex(
    "account-start-bad-email",
    "Refused: not an email address.",
    POST("/account/start", {
      email: "anna",
      turnstile: "good",
      newsletter: false,
    }),
    400,
  );
  await ex(
    "account-start-turnstile",
    "Refused: the website's bot check did not pass.",
    POST("/account/start", {
      email: "anna@example.test",
      turnstile: "bad",
      newsletter: false,
    }),
    400,
  );
  // the last mail asked for is the one that counts
  await ex(
    "account-start-again",
    "A second ask replaces the first mail.",
    POST("/account/start", {
      email: "anna@example.test",
      turnstile: "good",
      newsletter: false,
    }),
    202,
  );
  const annaMail = w.lastMail();
  await ex(
    "account-link",
    "What a sign-in link is for, before it is used.",
    GET("/account/link", { query: { t: annaMail.token } }),
    200,
  );
  await ex(
    "account-link-expired",
    "Refused: a link that is not the address's latest.",
    GET("/account/link", { query: { t: "A".repeat(43) } }),
    404,
  );
  await ex(
    "account-verify-expired",
    "Refused: a link that is not the address's latest.",
    POST("/account/verify", { token: "A".repeat(43) }),
    404,
  );
  const anna = await ex(
    "account-verify-link",
    "The link signs in: a new account, and the session cookie.",
    POST("/account/verify", { token: annaMail.token }),
    200,
  );
  const annaId = anna.json.account.id;
  let annaCookie = anna.cookie;

  // ---------- Bruno, in the iPhone app, by code, as an existing player ----------
  await ex(
    "account-start-app",
    "The app asks for a sign-in mail for a returning player (no bot check, no Origin).",
    POST(
      "/account/start",
      { email: "bruno@example.test", newsletter: true, intent: "existing" },
      { origin: false },
    ),
    202,
  );
  const brunoMail = w.lastMail();
  await ex(
    "account-verify-bad-code",
    "Refused: the code is not the mail's.",
    POST(
      "/account/verify",
      {
        email: "bruno@example.test",
        code: brunoMail.code === "000000" ? "000001" : "000000",
        intent: "existing",
      },
      { origin: false },
    ),
    400,
  );
  const noPlayer = await ex(
    "account-verify-no-player",
    "The code is right but no player uses the address: a proof to make one.",
    POST(
      "/account/verify",
      { email: "bruno@example.test", code: brunoMail.code, intent: "existing" },
      { origin: false },
    ),
    409,
  );
  await ex(
    "account-create-expired",
    "Refused: a proof that is not the one the code gave.",
    POST(
      "/account/create",
      { email: "bruno@example.test", proof: "B".repeat(43) },
      { origin: false },
    ),
    404,
  );
  const bruno = await ex(
    "account-create",
    "The proof makes the account: the account and the session cookie.",
    POST(
      "/account/create",
      { email: "bruno@example.test", proof: noPlayer.json.proof },
      { origin: false },
    ),
    200,
  );
  const brunoId = bruno.json.account.id;
  const brunoCookie = bruno.cookie;

  // ---------- cards ----------
  await ex(
    "account",
    "The signed-in account, and whether this device is the one in use.",
    GET("/account", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-card-bad-king",
    "Refused: not one of the avatars.",
    PUT(
      "/account/card",
      { name: "Brave Birch", king: "nobody", city: CITY },
      { cookie: annaCookie },
    ),
    400,
  );
  await ex(
    "account-card-bad-city",
    "Refused: a city the search did not give.",
    PUT(
      "/account/card",
      {
        name: "Brave Birch",
        king: "day",
        city: { ...CITY, name: "Atlantis" },
      },
      { cookie: annaCookie },
    ),
    400,
  );
  await ex(
    "account-card",
    "Anna's player card: a name the game makes, a king, a city.",
    PUT(
      "/account/card",
      { name: "Brave Birch", king: "day", city: CITY },
      { cookie: annaCookie },
    ),
    200,
  );
  await ex(
    "account-card-token-no-card",
    "Refused: a player with no card yet.",
    POST("/account/card-token", undefined, {
      origin: false,
      cookie: brunoCookie,
    }),
    409,
  );
  await ex(
    "account-card-no-city",
    "Bruno's card, without a city.",
    PUT(
      "/account/card",
      { name: "Lucky Larch", king: "beach", city: null },
      { origin: false, cookie: brunoCookie },
    ),
    200,
  );
  await ex(
    "account-newsletter",
    "Anna takes the newsletter.",
    PUT("/account/newsletter", { on: true }, { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-newsletter-bad",
    "Refused: `on` is not true or false.",
    PUT("/account/newsletter", { on: "yes" }, { cookie: annaCookie }),
    400,
  );

  // ---------- pitches ----------
  const made = await ex(
    "pitches-make",
    "Anna makes an Open, nearby pitch with a PIN.",
    POST(
      "/pitches",
      { scene: "beach", mode: "nearby", point: POINT, pin: "2468" },
      { cookie: annaCookie },
    ),
    201,
  );
  const code = made.json.pitch.code;
  await ex(
    "pitches-make-invite",
    "Bruno makes an Invite only pitch.",
    POST(
      "/pitches",
      { scene: "day", mode: "invite" },
      { origin: false, cookie: brunoCookie },
    ),
    201,
  );
  const quick = await ex(
    "pitches-make-quick",
    "A Quick Pitch: nobody's, Invite only, no sign-in.",
    POST("/pitches", { scene: "day", quick: true }),
    201,
  );
  await ex(
    "pitches-make-signed-out",
    "Refused: a lasting pitch needs a signed-in maker.",
    POST("/pitches", { scene: "beach", mode: "open" }),
    401,
  );
  await ex(
    "pitches-make-bad-scene",
    "Refused: not a scene.",
    POST("/pitches", { scene: "moon", mode: "open" }, { cookie: annaCookie }),
    400,
  );
  await ex(
    "pitches-make-bad-point",
    "Refused: an Open, nearby pitch without its place.",
    POST(
      "/pitches",
      { scene: "beach", mode: "nearby" },
      { cookie: annaCookie },
    ),
    400,
  );
  await ex(
    "pitch",
    "A pitch as its owner sees it.",
    GET(`/pitch/${code}`, { cookie: annaCookie }),
    200,
  );
  await ex(
    "pitch-guest",
    "The same pitch as anyone else sees it.",
    GET(`/pitch/${code}`),
    200,
  );
  await ex(
    "pitch-bad-pitch",
    "Refused: not a pitch code.",
    GET("/pitch/not-a-code"),
    400,
  );
  await ex(
    "pitch-no-pitch",
    "Refused: a pitch code with no record.",
    GET("/pitch/zz9mpq2rst23"),
    404,
  );
  await ex(
    "pitch-scene",
    "The owner changes the pitch's scene.",
    PUT(`/pitch/${code}/scene`, { scene: "day" }, { cookie: annaCookie }),
    200,
  );
  await ex(
    "pitch-scene-not-owner",
    "Refused: only the owner changes the scene.",
    PUT(
      `/pitch/${code}/scene`,
      { scene: "beach" },
      { origin: false, cookie: brunoCookie },
    ),
    403,
  );
  await ex(
    "pitch-players-empty",
    "Who has played on a pitch: nobody yet.",
    GET(`/pitch/${code}/players`),
    200,
  );

  // an older pitch, opened by the pitch server, given its place by its maker
  await push(
    "push-open",
    "The pitch server says an older pitch was opened, with its maker's commitment.",
    {
      pitch: OLD_PITCH,
      made: w.now() - MINUTE,
      topic: "open",
      k: "open",
      body: {
        host: null,
        maker: makerCommitment(makerProof(OLD_PITCH, MAKER_KEY)),
      },
    },
  );
  await ex(
    "pitch-place-none",
    "Refused: an older pitch with no place yet.",
    GET(`/pitch/${OLD_PITCH}/place`),
    404,
  );
  await ex(
    "pitch-place-put-bad-proof",
    "Refused: a proof that is not the maker's.",
    PUT(
      `/pitch/${OLD_PITCH}/place`,
      {
        name: "Acorn Commons",
        scene: "beach",
        point: POINT,
        listed: false,
        proof: makerProof(OLD_PITCH, "Z".repeat(32)),
      },
      { cookie: annaCookie },
    ),
    403,
  );
  await ex(
    "pitch-place-put",
    "The older pitch's maker gives it a place.",
    PUT(
      `/pitch/${OLD_PITCH}/place`,
      {
        name: "Acorn Commons",
        scene: "beach",
        point: POINT,
        listed: true,
        proof: makerProof(OLD_PITCH, MAKER_KEY),
      },
      { cookie: annaCookie },
    ),
    200,
  );
  await ex(
    "pitch-place-put-fixed",
    "Refused: a 3.0 pitch's place is fixed when it is made.",
    PUT(
      `/pitch/${code}/place`,
      {
        name: "Acorn Commons",
        scene: "beach",
        point: POINT,
        listed: true,
        proof: makerProof(code, MAKER_KEY),
      },
      { cookie: annaCookie },
    ),
    409,
  );
  await ex(
    "pitch-place",
    "An older pitch's place.",
    GET(`/pitch/${OLD_PITCH}/place`),
    200,
  );
  await ex(
    "pitches-near",
    "Pitches near a point.",
    GET("/pitches/near", {
      query: { lat: "44.97", lon: "-93.26" },
      cookie: annaCookie,
    }),
    200,
  );
  await ex(
    "pitches-near-bad",
    "Refused: a point that is not one.",
    GET("/pitches/near", { query: { lat: "north", lon: "-93.26" } }),
    400,
  );
  await ex(
    "pitches-list",
    "The list of pitches, nearest first.",
    GET("/pitches/list", { query: { lat: "44.97", lon: "-93.26" } }),
    200,
  );
  await ex(
    "pitches-list-bad-cursor",
    "Refused: a cursor this call did not give.",
    GET("/pitches/list", { query: { cursor: "nonsense" } }),
    400,
  );

  // ---------- watching and devices ----------
  await ex(
    "account-watch-put-pin",
    "Refused: Anna's pitch has a PIN and Bruno has not been let in.",
    PUT(`/account/watch/${code}`, undefined, {
      origin: false,
      cookie: brunoCookie,
    }),
    403,
  );
  await push(
    "push-lobby",
    "The pitch server: Bruno joined Anna's pitch with its PIN.",
    {
      pitch: code,
      made: w.now() - MINUTE,
      topic: "lobby",
      k: "lobby:1",
      body: { people: 2, accounts: [annaId, brunoId] },
    },
  );
  await push(
    "push-removed",
    "The pitch server: the host took a player off (an account since deleted).",
    {
      pitch: code,
      made: w.now() - MINUTE,
      topic: "removed",
      k: "removed:1",
      body: { account: "A".repeat(16) },
    },
  );
  await ex(
    "account-watch-put",
    "Bruno watches Anna's pitch.",
    PUT(`/account/watch/${code}`, undefined, {
      origin: false,
      cookie: brunoCookie,
    }),
    200,
  );
  await ex(
    "account-watch-put-signed-out",
    "Refused: no session cookie.",
    PUT(`/account/watch/${code}`, undefined, { origin: false }),
    401,
  );
  await ex(
    "account-watch",
    "The pitches Bruno watches.",
    GET("/account/watch", { origin: false, cookie: brunoCookie }),
    200,
  );
  await ex(
    "account-device-put",
    "Bruno's iPhone takes notifications.",
    PUT(
      "/account/device",
      { token: "a".repeat(64), platform: "ios" },
      { origin: false, cookie: brunoCookie },
    ),
    204,
  );
  await ex(
    "account-device-put-bad-token",
    "Refused: not a device token.",
    PUT(
      "/account/device",
      { token: "xyz", platform: "ios" },
      { origin: false, cookie: brunoCookie },
    ),
    400,
  );
  await ex(
    "account-device-put-bad-platform",
    "Refused: not a platform the api sends to.",
    PUT(
      "/account/device",
      { token: "a".repeat(64), platform: "fax" },
      { origin: false, cookie: brunoCookie },
    ),
    400,
  );
  await ex(
    "account-device-web-key",
    "The Web Push public key a browser subscribes with.",
    GET("/account/device/web-key", { cookie: annaCookie }),
    200,
  );

  // ---------- a match on Anna's pitch ----------
  const pitchMade = w.now() - MINUTE;
  const seats = {
    A: [null],
    B: [seatCommitment(seatProof(code, 1, GUEST_KEY))],
  };
  await push("push-start", "The pitch server: match 1 started.", {
    pitch: code,
    made: pitchMade,
    topic: "start",
    k: "start:1",
    body: {
      n: 1,
      m: 1,
      ts: w.now(),
      v: 1,
      doc: {},
      meta: { v: 1, engine: "3.3", setup: {} },
      h0: "0",
      snap: SNAP(null, 1),
      accounts: { A: [annaId], B: [null] },
    },
  });
  w.advance(MINUTE);
  await push("push-act", "The pitch server: the last action, the match over.", {
    pitch: code,
    made: pitchMade,
    topic: "act",
    k: "act:1:1",
    body: {
      n: 1,
      id: "m-anna",
      seq: 1,
      m: 1,
      a: { type: "throw" },
      h: "1",
      s: 1,
      ts: w.now(),
      over: true,
      snap: SNAP("A", 9),
    },
  });
  await push(
    "push-keep",
    "The pitch server keeps match 1: its log, its seats' accounts and commitments.",
    {
      pitch: code,
      made: pitchMade,
      topic: "keep",
      k: "keep:1",
      body: {
        n: 1,
        at: w.now(),
        started: w.now() - MINUTE,
        meta: { v: 1, engine: "3.3", setup: {} },
        h0: "0",
        log: [{ a: { type: "throw" }, h: "1", ts: w.now() }],
        accounts: { A: [annaId], B: [null] },
        seats,
      },
    },
  );
  await push(
    "push-bad-signature",
    "Refused: a push not signed with the pitch server's key.",
    {
      pitch: code,
      made: pitchMade,
      topic: "keep",
      k: "keep:1",
      body: { n: 1, at: w.now(), meta: {}, h0: "0", log: [] },
      secret: "not-the-key",
    },
    401,
  );
  // the push function verifies the match (API.md "Verified results")
  await w.verifyAll();
  await ex(
    "replay",
    "A pitch's last match: its replay and the list of its games.",
    GET("/replay", { query: { pitch: code } }),
    200,
  );
  await ex(
    "replay-n",
    "One match of a pitch by its number.",
    GET("/replay", { query: { pitch: code, n: "1" } }),
    200,
  );
  await ex(
    "replay-none",
    "A pitch with no kept match: no replay.",
    GET("/replay", { query: { pitch: quick.json.pitch.code } }),
    200,
  );
  await ex(
    "replay-bad-pitch",
    "Refused: not a pitch code.",
    GET("/replay", { query: { pitch: "nope" } }),
    400,
  );
  await ex(
    "replay-bad-n",
    "Refused: not a match number.",
    GET("/replay", { query: { pitch: code, n: "first" } }),
    400,
  );
  await ex(
    "reel",
    "Highlight reels are gone: every well formed ask is answered unavailable.",
    POST("/reel", { pitch: code }, { origin: false }),
    200,
  );
  await ex(
    "reel-bad-pitch",
    "Refused: not a pitch code.",
    POST("/reel", { pitch: "nope" }, { origin: false }),
    400,
  );
  await ex(
    "pitch-players",
    "Who has played on the pitch.",
    GET(`/pitch/${code}/players`, { query: { sort: "last" } }),
    200,
  );
  await ex(
    "account-pitches",
    "The pitches Anna has played on and made.",
    GET("/account/pitches", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-games",
    "Anna's games.",
    GET("/account/games", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-games-bad-cursor",
    "Refused: a cursor this call did not give.",
    GET("/account/games", {
      cookie: annaCookie,
      query: { cursor: "nonsense" },
    }),
    400,
  );

  // ---------- Carla claims the guest seat she played ----------
  await ex(
    "account-start-carla",
    "Carla asks for a sign-in mail in the app.",
    POST(
      "/account/start",
      { email: "carla@example.test", newsletter: false },
      { origin: false },
    ),
    202,
  );
  const carla = await ex(
    "account-verify-code",
    "Carla signs in with the mail's code.",
    POST(
      "/account/verify",
      { email: "carla@example.test", code: w.lastMail().code },
      { origin: false },
    ),
    200,
  );
  const carlaCookie = carla.cookie;
  await ex(
    "account-claim-bad-proof",
    "Refused: a proof that is not a seat's.",
    POST(
      "/account/claim",
      { pitch: code, n: 1, proof: "abc" },
      { origin: false, cookie: carlaCookie },
    ),
    400,
  );
  await ex(
    "account-claim-signed-out",
    "Refused: no session cookie.",
    POST(
      "/account/claim",
      { pitch: code, n: 1, proof: seatProof(code, 1, GUEST_KEY) },
      { origin: false },
    ),
    401,
  );
  await ex(
    "account-claim",
    "Carla claims the guest seat she played, with its proof: claimed, its badges once the match is checked again.",
    POST(
      "/account/claim",
      { pitch: code, n: 1, proof: seatProof(code, 1, GUEST_KEY) },
      { origin: false, cookie: carlaCookie },
    ),
    202,
  );

  // ---------- a match on one device ----------
  const deviceGame = {
    mode: "solo",
    engine: "3.3.0",
    start: SNAP(null, 1),
    actions: [{ type: "throw" }],
    hashes: ["1"],
    options: {},
  };
  const game = await ex(
    "game",
    "Anna's match against the computer on one device: kept, with its tag.",
    POST("/game", { g: deviceGame }, { cookie: annaCookie }),
    200,
  );
  await ex(
    "game-guest",
    "A guest's match on one device: kept, no tag.",
    POST(
      "/game",
      { g: { ...deviceGame, start: SNAP(null, 2) } },
      { origin: false },
    ),
    200,
  );
  await ex(
    "game-bad-message",
    "Refused: not a mode recorded this way.",
    POST("/game", { g: { ...deviceGame, mode: "pitch" } }),
    400,
  );
  await ex(
    "game-not-json",
    "Refused: the body is not JSON.",
    POST("/game", "this is not json"),
    400,
  );
  const gameTag = game.json.tag;
  await ex(
    "account-sheet",
    "The score sheet of Anna's match on one device.",
    GET("/account/sheet", { cookie: annaCookie, query: { game: gameTag } }),
    200,
  );
  await ex(
    "account-sheet-bad",
    "Refused: no game named.",
    GET("/account/sheet", { cookie: annaCookie, query: { game: "" } }),
    400,
  );
  await ex(
    "account-sheet-no-game",
    "Refused: a game that is not one of the player's.",
    GET("/account/sheet", {
      cookie: brunoCookie,
      origin: false,
      query: { game: gameTag },
    }),
    404,
  );
  await ex(
    "tag-game",
    "A game by its tag.",
    GET(`/tag/${gameTag.slice(1)}`),
    200,
  );
  await ex(
    "tag-player",
    "A player by their tag.",
    GET(`/tag/${anna.json.account.tag.slice(1)}`),
    200,
  );
  await ex(
    "tag-pitch",
    "A pitch by its tag.",
    GET(`/tag/${made.json.pitch.tag.slice(1)}`),
    200,
  );
  await ex("tag-none", "Refused: a tag nobody has.", GET("/tag/ZZZZZZZZ"), 404);

  // ---------- sharing a match against the computer ----------
  const shared = {
    client: "ios-3.3.0",
    engine: "3.3.0",
    start: SNAP(null, 1),
    log: [{ a: { type: "throw" } }, { a: { type: "throw" } }],
    end: { winner: "A", throws: 2 },
  };
  await ex(
    "share",
    "A match against the computer shared: a code and its tag.",
    POST("/share", { g: shared }, { cookie: annaCookie }),
    200,
  );
  await ex(
    "share-again",
    "The same match shared again: the code it already has.",
    POST("/share", { g: shared }, { cookie: annaCookie }),
    200,
  );
  await ex(
    "share-does-not-replay",
    "Not shared: the end says more throws than the log has.",
    POST("/share", { g: { ...shared, end: { winner: "A", throws: 5 } } }),
    200,
  );
  await ex(
    "share-engine",
    "Not shared: an engine the api does not check.",
    POST("/share", { g: { ...shared, engine: "0.1.0" } }),
    200,
  );
  await ex(
    "share-bad-message",
    "Refused: no `end`.",
    POST("/share", { g: { ...shared, end: undefined } }),
    400,
  );

  // ---------- reports ----------
  await ex(
    "report-throw",
    "A player's report about a throw.",
    POST("/report", {
      r: {
        kind: "throw",
        mode: "solo",
        happened: "The baton went left.",
        should: "It should have gone straight.",
      },
    }),
    200,
  );
  await ex(
    "report-feedback",
    "Feedback from the app.",
    POST(
      "/report",
      { r: { kind: "feedback", mode: "solo", text: "More scenes, please." } },
      { origin: false },
    ),
    200,
  );
  await ex(
    "report-feedback-mode",
    "Feedback from a game mode's match: the mode, and which of its games.",
    POST(
      "/report",
      {
        r: {
          kind: "feedback",
          mode: "solo",
          variant: "speed",
          game: "kingrace",
          text: "One more race, please.",
        },
      },
      { origin: false },
    ),
    200,
  );
  await ex(
    "report-error",
    "An error report from the web game.",
    POST("/report", {
      r: { kind: "error", source: "error", message: "Something broke." },
    }),
    200,
  );
  await ex(
    "report-error-steam",
    "An error report from a Steam desktop build, as it sends one: client steam, the computer's own os.",
    POST(
      "/report",
      {
        r: {
          kind: "error",
          source: "error",
          message: "IllegalStateException: the board has no turn",
          stack: "com.throwingwood.app.Game.play(Game.kt:120)",
          version: "3.3.0",
          build: "12",
          engine: "3.3.0",
          client: "steam",
          mode: "solo",
          os: "windows",
        },
      },
      { origin: false },
    ),
    200,
  );
  await ex(
    "report-error-ipad",
    "An error report from the Apple app on an iPad: its client is the app (ios), its os the device (ipados; mac from the Mac app, tvos from an Apple TV).",
    POST(
      "/report",
      {
        r: {
          kind: "error",
          source: "error",
          message: "Fatal error: Index out of range",
          stack: "KubbRenderer/PitchView.swift:212",
          version: "3.3.0",
          build: "990",
          engine: "3.3.0",
          client: "ios",
          mode: "pitch",
          os: "ipados",
        },
      },
      { origin: false },
    ),
    200,
  );
  await ex(
    "report-error-steam-browser",
    "Refused: an app's error report carries no browser.",
    POST(
      "/report",
      {
        r: {
          kind: "error",
          source: "error",
          message: "IllegalStateException: the board has no turn",
          client: "steam",
          os: "steam",
          browser: "chrome",
        },
      },
      { origin: false },
    ),
    400,
  );
  await ex(
    "report-bad-message",
    "Refused: a report that says nothing.",
    POST("/report", {
      r: { kind: "throw", mode: "solo", happened: "", should: "" },
    }),
    400,
  );
  await ex(
    "report-bad-origin",
    "Refused: an origin that may not call the api.",
    POST(
      "/report",
      { r: { kind: "feedback", mode: "solo", text: "Hello." } },
      { origin: false, headers: { origin: "https://example.com" } },
    ),
    403,
  );

  // ---------- badges, chips, gifts and emotes ----------
  await ex(
    "account-badges",
    "Anna's badges.",
    GET("/account/badges", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-chips",
    "Anna's chips: the balance and the payments.",
    GET("/account/chips", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-chips-any",
    "Anna's chips with every game mode's beside them: `modes` and `payments`.",
    GET("/account/chips", {
      cookie: annaCookie,
      query: "variant=any",
      headers: { "x-throwing-wood-modes": "4.1" },
    }),
    200,
  );
  await ex(
    "account-chips-match",
    "What a pitch match paid Anna.",
    POST(
      "/account/chips/match",
      { forAccount: annaId, pitch: code, made: pitchMade, n: 1 },
      { cookie: annaCookie },
    ),
    200,
  );
  await ex(
    "account-chips-match-changed",
    "Refused: the signed-in player is not the one asked about.",
    POST(
      "/account/chips/match",
      { forAccount: brunoId, pitch: code, made: pitchMade, n: 1 },
      { cookie: annaCookie },
    ),
    409,
  );
  w.advance(DAY);
  await ex(
    "account-news",
    "Anna's news: a gift of chips, paid.",
    GET("/account/news", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-news-seen",
    "Anna has seen the gift.",
    POST(
      "/account/news/seen",
      { ids: ["welcome-2026"] },
      { cookie: annaCookie },
    ),
    200,
  );
  await ex(
    "account-news-seen-bad",
    "Refused: not a list of ids.",
    POST("/account/news/seen", { ids: "welcome-2026" }, { cookie: annaCookie }),
    400,
  );
  await ex(
    "account-emotes",
    "The emotes Anna owns and their prices.",
    GET("/account/emotes", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-emotes-buy",
    "Anna buys an emote with chips.",
    POST(
      "/account/emotes/buy",
      { id: "side-eye-king" },
      { cookie: annaCookie },
    ),
    200,
  );
  await ex(
    "account-emotes-buy-unknown",
    "Refused: not an emote.",
    POST(
      "/account/emotes/buy",
      { id: "no-such-emote" },
      { cookie: annaCookie },
    ),
    400,
  );
  await ex(
    "account-emotes-buy-too-poor",
    "Refused: not enough chips.",
    POST("/account/emotes/buy", { id: "timber" }, { cookie: annaCookie }),
    409,
  );
  await ex(
    "account-emotes-fav",
    "Anna's favorite emotes.",
    PUT(
      "/account/emotes/fav",
      { fav: ["side-eye-king", "crying-baton"] },
      { cookie: annaCookie },
    ),
    200,
  );
  await ex(
    "account-emotes-fav-not-owned",
    "Refused: an emote Anna does not own.",
    PUT("/account/emotes/fav", { fav: ["timber"] }, { cookie: annaCookie }),
    400,
  );
  await ex(
    "account-card-token",
    "Anna's signed player card for a pitch.",
    POST(
      "/account/card-token",
      { pitch: code },
      { cookie: annaCookie, headers: { "x-throwing-wood-active": "1" } },
    ),
    200,
  );
  await ex(
    "account-use-here",
    "This device becomes the one in use.",
    POST("/account/use-here", undefined, {
      cookie: annaCookie,
      headers: { "x-throwing-wood-active": "1" },
    }),
    200,
  );

  // ---------- a TV signs in with a code ----------
  const tv = await ex(
    "account-tv",
    "The Apple TV asks for a code to show.",
    POST("/account/tv", undefined, { origin: false }),
    201,
  );
  const tvAsk = { code: tv.json.code, poll: tv.json.poll };
  await ex(
    "account-tv-poll-waiting",
    "The TV polls: still waiting for a phone.",
    POST("/account/tv/poll", tvAsk, { origin: false }),
    200,
  );
  await ex(
    "account-tv-confirm-expired",
    "Refused: a code no TV is showing.",
    POST("/account/tv/confirm", { code: "ZZZZZZZZ" }, { cookie: annaCookie }),
    404,
  );
  await ex(
    "account-tv-confirm",
    "Anna's phone confirms the code her TV shows.",
    POST("/account/tv/confirm", { code: tvAsk.code }, { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-tv-poll",
    "The TV polls again: signed in, with its own session cookie.",
    POST("/account/tv/poll", tvAsk, { origin: false }),
    200,
  );
  await ex(
    "account-tv-poll-expired",
    "Refused: the code was used.",
    POST("/account/tv/poll", tvAsk, { origin: false }),
    404,
  );

  // ---------- Anna signs in again in the app, and links Steam ----------
  await ex(
    "account-start-existing",
    "Anna asks for a code in the app, as a returning player.",
    POST(
      "/account/start",
      { email: "anna@example.test", newsletter: false, intent: "existing" },
      { origin: false },
    ),
    202,
  );
  const annaApp = await ex(
    "account-verify-existing",
    "The code signs Anna in: a fresh proof of her address for linking.",
    POST(
      "/account/verify",
      {
        email: "anna@example.test",
        code: w.lastMail().code,
        intent: "existing",
      },
      { origin: false },
    ),
    200,
  );
  const annaAppCookie = annaApp.cookie;
  await ex(
    "account-steam-link-email-required",
    "Refused: the session's proof of the address is too old to link.",
    POST(
      "/account/steam/link",
      { ticket: TICKET("aa", 0), account: annaId },
      { origin: false, cookie: annaCookie },
    ),
    403,
  );
  await ex(
    "account-steam-link",
    "Anna links her Steam account from the desktop app.",
    POST(
      "/account/steam/link",
      { ticket: TICKET("aa", 1), account: annaId },
      { origin: false, cookie: annaAppCookie },
    ),
    200,
  );
  await ex(
    "account-steam",
    "Steam signs Anna in on the desktop.",
    POST("/account/steam", { ticket: TICKET("aa", 2) }, { origin: false }),
    200,
  );
  await ex(
    "account-steam-ticket-used",
    "Refused: a Steam ticket used before.",
    POST("/account/steam", { ticket: TICKET("aa", 2) }, { origin: false }),
    401,
  );
  await ex(
    "account-steam-unlinked",
    "Refused: a Steam account no player has linked.",
    POST("/account/steam", { ticket: TICKET("bb", 1) }, { origin: false }),
    409,
  );
  await ex(
    "account-steam-web",
    "Refused: Steam sign-in is the desktop app's, never a browser's.",
    POST("/account/steam", { ticket: TICKET("aa", 3) }),
    503,
  );

  // ---------- Bruno pairs his Steam account with his phone ----------
  const pair = await ex(
    "account-steam-pair-start",
    "The desktop app, with Bruno's Steam ticket, asks for a code to type on the phone.",
    POST(
      "/account/steam/pair/start",
      { ticket: TICKET("bb", 2) },
      { origin: false },
    ),
    201,
  );
  const pairAsk = { code: pair.json.code, poll: pair.json.poll };
  await ex(
    "account-steam-pair-start-linked",
    "Refused: that Steam account is linked already.",
    POST(
      "/account/steam/pair/start",
      { ticket: TICKET("aa", 4) },
      { origin: false },
    ),
    409,
  );
  await ex(
    "account-steam-pair-poll-waiting",
    "The desktop polls: no phone has approved yet.",
    POST("/account/steam/pair/poll", pairAsk, { origin: false }),
    200,
  );
  await ex(
    "account-start-bruno-again",
    "Bruno asks for a code to prove his address afresh.",
    POST(
      "/account/start",
      { email: "bruno@example.test", newsletter: false, intent: "existing" },
      { origin: false },
    ),
    202,
  );
  const brunoApp = await ex(
    "account-verify-bruno-again",
    "Bruno's code signs him in again.",
    POST(
      "/account/verify",
      {
        email: "bruno@example.test",
        code: w.lastMail().code,
        intent: "existing",
      },
      { origin: false },
    ),
    200,
  );
  const brunoAppCookie = brunoApp.cookie;
  await ex(
    "account-steam-pair-approve-expired",
    "Refused: a code no desktop asked for.",
    POST(
      "/account/steam/pair/approve",
      { account: brunoId, code: "STEAM-2222-2222" },
      { origin: false, cookie: brunoAppCookie },
    ),
    409,
  );
  await ex(
    "account-steam-pair-approve",
    "Bruno's phone approves the code the desktop shows.",
    POST(
      "/account/steam/pair/approve",
      { account: brunoId, code: pairAsk.code },
      { origin: false, cookie: brunoAppCookie },
    ),
    200,
  );
  const approved = await ex(
    "account-steam-pair-poll",
    "The desktop polls: approved, with the player's name and tag to confirm.",
    POST("/account/steam/pair/poll", pairAsk, { origin: false }),
    200,
  );
  await ex(
    "account-steam-pair-finish-wrong",
    "Refused: the desktop confirmed a different tag.",
    POST(
      "/account/steam/pair/finish",
      { ...pairAsk, confirm: "#ZZZZZZZZ", ticket: TICKET("bb", 3) },
      { origin: false },
    ),
    409,
  );
  await ex(
    "account-steam-pair-finish",
    "The desktop confirms the tag: Steam is linked to Bruno's account.",
    POST(
      "/account/steam/pair/finish",
      { ...pairAsk, confirm: approved.json.tag, ticket: TICKET("bb", 4) },
      { origin: false },
    ),
    200,
  );
  const other = await ex(
    "account-steam-pair-start-other",
    "Another desktop asks for a code.",
    POST(
      "/account/steam/pair/start",
      { ticket: TICKET("cc", 1) },
      { origin: false },
    ),
    201,
  );
  await ex(
    "account-steam-pair-cancel",
    "The desktop cancels its code.",
    POST(
      "/account/steam/pair/cancel",
      { code: other.json.code, poll: other.json.poll },
      { origin: false },
    ),
    200,
  );
  await ex(
    "account-steam-pair-cancel-expired",
    "Refused: the code was cancelled.",
    POST(
      "/account/steam/pair/cancel",
      { code: other.json.code, poll: other.json.poll },
      { origin: false },
    ),
    409,
  );

  // ---------- Sign in with Apple ----------
  const doraFlow = await ex(
    "account-apple-challenge",
    "The app starts Sign in with Apple: the state, verifier and nonce for Apple.",
    POST("/account/apple/challenge", { intent: "sign-in" }, { origin: false }),
    200,
  );
  const doraAsk = {
    state: doraFlow.json.state,
    verifier: doraFlow.json.verifier,
  };
  await ex(
    "account-apple-verify-expired",
    "Refused: a state the api did not give.",
    POST(
      "/account/apple/verify",
      {
        state: "S".repeat(43),
        verifier: "V".repeat(43),
        identityToken: "apple-dora",
        code: "apple-code",
      },
      { origin: false },
    ),
    404,
  );
  await ex(
    "account-apple-verify-unlinked",
    "Apple vouches for Dora, whom no player is: she may make one.",
    POST(
      "/account/apple/verify",
      { ...doraAsk, identityToken: "apple-dora", code: "apple-code-1" },
      { origin: false },
    ),
    200,
  );
  const dora = await ex(
    "account-apple-create",
    "Dora makes her account with Apple: the account and the session cookie.",
    POST("/account/apple/create", doraAsk, { origin: false }),
    200,
  );
  const doraId = dora.json.account.id;
  const again = await ex(
    "account-apple-challenge-again",
    "Dora signs in with Apple again, on another device.",
    POST("/account/apple/challenge", { intent: "sign-in" }, { origin: false }),
    200,
  );
  const doraApple = await ex(
    "account-apple-verify-signin",
    "Apple vouches for Dora, whose account it is linked to: signed in.",
    POST(
      "/account/apple/verify",
      {
        state: again.json.state,
        verifier: again.json.verifier,
        identityToken: "apple-dora",
        code: "apple-code-2",
      },
      { origin: false },
    ),
    200,
  );
  const doraCookie = doraApple.cookie;
  const link = await ex(
    "account-apple-challenge-link",
    "Anna starts linking Apple to her account.",
    POST(
      "/account/apple/challenge",
      { intent: "link", account: annaId },
      { origin: false, cookie: annaAppCookie },
    ),
    200,
  );
  const linkAsk = { state: link.json.state, verifier: link.json.verifier };
  await ex(
    "account-apple-verify-link",
    "Apple vouches for Anna: confirm the link.",
    POST(
      "/account/apple/verify",
      { ...linkAsk, identityToken: "apple-anna", code: "apple-code-3" },
      { origin: false, cookie: annaAppCookie },
    ),
    200,
  );
  await ex(
    "account-apple-link-changed",
    "Refused: the account named is not the signed-in one.",
    POST(
      "/account/apple/link",
      { ...linkAsk, account: brunoId },
      { origin: false, cookie: annaAppCookie },
    ),
    409,
  );
  await ex(
    "account-apple-link",
    "Apple is linked to Anna's account.",
    POST(
      "/account/apple/link",
      { ...linkAsk, account: annaId },
      { origin: false, cookie: annaAppCookie },
    ),
    200,
  );
  const dropped = await ex(
    "account-apple-challenge-cancelled",
    "A Sign in with Apple the player gives up.",
    POST("/account/apple/challenge", { intent: "sign-in" }, { origin: false }),
    200,
  );
  await ex(
    "account-apple-cancel",
    "The flow is thrown away.",
    POST(
      "/account/apple/cancel",
      { state: dropped.json.state, verifier: dropped.json.verifier },
      { origin: false },
    ),
    200,
  );
  await ex(
    "account-apple-notify",
    "Apple's server-to-server notice: Dora turned email forwarding off.",
    POST(
      "/account/apple/notify",
      {
        payload: Buffer.from(
          JSON.stringify({
            type: "email-disabled",
            subject: "subject-dora",
            jti: "notice-1",
            email: "dora@example.test",
          }),
        ).toString("base64url"),
      },
      { origin: false },
    ),
    204,
  );

  // ---------- recovery and disconnecting ----------
  await ex(
    "account-recovery-start",
    "Dora adds a recovery address: a code is mailed to it.",
    POST(
      "/account/recovery/start",
      { account: doraId, email: "dora.backup@example.test" },
      { origin: false, cookie: doraCookie },
    ),
    202,
  );
  const recovery = w.lastRecoveryCode();
  await ex(
    "account-recovery-verify-bad-code",
    "Refused: not the code that was mailed.",
    POST(
      "/account/recovery/verify",
      {
        account: doraId,
        email: "dora.backup@example.test",
        code: recovery === "000000" ? "000001" : "000000",
      },
      { origin: false, cookie: doraCookie },
    ),
    400,
  );
  await ex(
    "account-recovery-verify",
    "The code adds the recovery address to Dora's account.",
    POST(
      "/account/recovery/verify",
      { account: doraId, email: "dora.backup@example.test", code: recovery },
      { origin: false, cookie: doraCookie },
    ),
    200,
  );
  await ex(
    "account-recovery-start-signed-out",
    "Refused: no session cookie.",
    POST(
      "/account/recovery/start",
      { account: doraId, email: "dora.backup@example.test" },
      { origin: false },
    ),
    401,
  );
  await ex(
    "account-disconnect-check",
    "Can Anna disconnect Apple? Yes: she signs in by email too.",
    POST(
      "/account/disconnect/check",
      { account: annaId, method: "apple" },
      { origin: false, cookie: annaAppCookie },
    ),
    200,
  );
  await ex(
    "account-disconnect-check-not-ready",
    "Not yet: Dora's Apple session is no proof of an email address.",
    POST(
      "/account/disconnect/check",
      { account: doraId, method: "apple" },
      { origin: false, cookie: doraCookie },
    ),
    200,
  );
  await ex(
    "account-disconnect",
    "Anna disconnects Steam.",
    POST(
      "/account/disconnect",
      { account: annaId, method: "steam" },
      { origin: false, cookie: annaAppCookie },
    ),
    200,
  );
  await ex(
    "account-disconnect-none",
    "Refused: nothing of that kind is linked.",
    POST(
      "/account/disconnect",
      { account: annaId, method: "steam" },
      { origin: false, cookie: annaAppCookie },
    ),
    409,
  );

  // ---------- winding down ----------
  await ex(
    "account-watch-delete",
    "Bruno stops watching the pitch.",
    DELETE(`/account/watch/${code}`, { origin: false, cookie: brunoAppCookie }),
    204,
  );
  await ex(
    "account-watch-delete-bad-pitch",
    "Refused: not a pitch code.",
    DELETE("/account/watch/nope", { origin: false, cookie: brunoAppCookie }),
    400,
  );
  await ex(
    "account-device-delete",
    "Bruno's iPhone stops taking notifications.",
    {
      method: "DELETE",
      path: "/account/device",
      body: { token: "a".repeat(64), platform: "ios" },
      origin: false,
      cookie: brunoAppCookie,
    },
    204,
  );
  await ex(
    "pitch-open-again-not-faded",
    "Refused: the pitch has not faded.",
    POST(`/pitch/${code}/open-again`, {}, { cookie: annaCookie }),
    409,
  );
  await ex(
    "pitch-delete-not-owner",
    "Refused: only the owner pulls up stakes.",
    DELETE(`/pitch/${code}`, { origin: false, cookie: brunoAppCookie }),
    403,
  );
  await ex(
    "pitch-delete",
    "Anna pulls up stakes: the pitch fades.",
    DELETE(`/pitch/${code}`, { cookie: annaCookie }),
    204,
  );
  w.advance(DAY);
  await ex(
    "pitch-open-again-not-owner",
    "Refused: only the owner opens it again.",
    POST(
      `/pitch/${code}/open-again`,
      {},
      { origin: false, cookie: brunoAppCookie },
    ),
    403,
  );
  await ex(
    "pitch-open-again",
    "Anna opens the faded pitch again.",
    POST(`/pitch/${code}/open-again`, {}, { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-export",
    "Everything kept about Anna, as JSON.",
    GET("/account/export", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-signout-everywhere",
    "Bruno signs out everywhere: the cookie cleared.",
    POST(
      "/account/signout",
      { everywhere: true },
      { origin: false, cookie: brunoAppCookie },
    ),
    204,
  );
  await ex(
    "account-signed-out-after",
    "Refused: the session ended.",
    GET("/account", { origin: false, cookie: brunoCookie }),
    401,
  );
  await ex(
    "account-signout",
    "Anna signs out of the app.",
    POST("/account/signout", undefined, {
      origin: false,
      cookie: annaAppCookie,
    }),
    204,
  );
  await ex(
    "account-delete-signed-out",
    "Refused: no session cookie.",
    DELETE("/account"),
    401,
  );
  // a game mode's switch, for an account that has one
  await ex(
    "account-turn-notices-none",
    "Refused: her account has no game mode.",
    PUT("/account/turn-notices", { on: false }, { cookie: annaCookie }),
    404,
  );
  await grantModes(w.store, annaId, ["baseball"], { now: w.now });
  await ex(
    "account-home",
    "Everything Anna's Home shows, in one call. Her Backyard is open while she is in the game.",
    GET("/account/home", { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-home-signed-out",
    "Signed out, the game modes alone.",
    GET("/account/home"),
    200,
  );
  await ex(
    "account-backyard-hide",
    "Anna hides her Backyard: it is on no list, and only who has its link comes.",
    PUT("/account/backyard", { hidden: true }, { cookie: annaCookie }),
    200,
  );
  await ex(
    "account-games-match-none",
    "An end screen asks what one match paid. This one is not there yet.",
    POST(
      "/account/games/match",
      { variant: "baseball", pitch: "aaaaaaaa", n: 1 },
      { cookie: annaCookie },
    ),
    200,
  );
  await ex(
    "account-turn-notices",
    'Anna turns the "your turn" notices off.',
    PUT("/account/turn-notices", { on: false }, { cookie: annaCookie }),
    200,
  );
  for (const [id, note, body, status] of [
    [
      "set",
      "Anna chooses Swedish on a German device.",
      { language: "sv", deviceLanguage: "de" },
      200,
    ],
    [
      "device",
      "An English device reports its language without changing Swedish.",
      { deviceLanguage: "en" },
      200,
    ],
    [
      "automatic",
      "Anna returns to the language of each device.",
      { language: null, deviceLanguage: "de" },
      200,
    ],
    [
      "unsupported",
      "Refused: language choices are base codes.",
      { language: "de-AT" },
      400,
    ],
    [
      "changed",
      "Refused: this tab belongs to a different player.",
      { account: brunoId, language: "en" },
      409,
    ],
  ]) {
    await ex(
      "account-language-" + id,
      note,
      PUT(
        "/account/language",
        { account: annaId, ...body },
        { cookie: annaCookie },
      ),
      status,
    );
  }
  await ex(
    "account-delete",
    "Anna deletes her account: the cookie cleared.",
    DELETE("/account", { cookie: annaCookie }),
    204,
  );
}

export async function recordExchanges() {
  // the world is made inside, too: some modules take their source when they are made
  const rng = seeded("throwing-wood api exchanges");
  const w = await withSeededCrypto(rng, async () => {
    const w = world(rng);
    await story(w);
    return w;
  });
  return {
    schema: 1,
    about: ABOUT,
    routes: [...API_ROUTES],
    exchanges: w.exchanges,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = await recordExchanges();
  console.log(JSON.stringify(out, null, 2));
}
