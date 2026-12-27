// The api with accounts and the push receiver on one table, for the tests of pitches and
// game modes: over the memory table or the DynamoDB table on a fake.
import assert from "node:assert/strict";
import { heldToRole } from "./push-role.mjs";
import { createApi } from "../../backend/api/core.ts";
import { memoryStore } from "../../backend/api/memory-store.ts";
import { memoryRecords } from "../../backend/api/records.ts";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.ts";
import { fakePlaces } from "../../backend/api/accounts-services.ts";
import { SOCIAL_LIMITS } from "../../backend/api/social.ts";
import { sign } from "../../backend/api/push.ts";
import { NAMES } from "../../backend/pitch-server/names.ts";
import { fakeDynamo } from "./fake-dynamo.mjs";
import { OPEN_MODES } from "../open-modes.mjs";

export const T0 = Date.UTC(2026, 11, 10, 18, 0, 0);
export const ORIGIN = "https://play.throwingwood.com";
export const SECRET = "test-push-key";
export const CARD_KEY = "test-card-key-not-a-secret";

export function setup({
  kind = "memory",
  policy = OPEN_MODES,
  socialLimits = SOCIAL_LIMITS,
  // typed names (backend/api/typed-names.ts) with a stand-in judge, or null: off
  typedNames = null,
  // each platform's push sender ({ ios, android, web }), or none
  senders = {},
  // the reel function's check of a kept match (api.verify is run by `s.verify`), or null
  verifyMatch = null,
  // the same in sections (backend/api/sections.ts), or null: whole alone
  checkSections = null,
  reelEngines = [],
  // badges' jobs, or null: badges and chips are not open
  runBadges = null,
} = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  // the pitch server's live read, as the test sets it
  let liveRows = null;
  const mails = [];
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fake, table: "accounts", now })
      : memoryAccountsStore({ now });
  const pitches = memoryStore({ now });
  const recorded = new Set(); // the pushes kept in the games bucket
  const jobs = []; // the checks asked for
  const records = memoryRecords(); // the matches sent from one device
  const deviceJobs = [];
  const options = {
    policy,
    recordPush: async ({ key }) => {
      const had = recorded.has(key);
      recorded.add(key);
      return had ? "had" : "kept";
    },
    store: pitches,
    ...(verifyMatch
      ? {
          verifyMatch,
          startVerify: async (job) => jobs.push(job),
          startDeviceCheck: async (job) => deviceJobs.push(job),
        }
      : {}),
    checkSections,
    recordGame: records.recordGame,
    readGame: records.readGame,
    eraseGames: records.eraseGames,
    reelEngines,
    badges: runBadges ? { store, runBadges } : null,
    origins: [ORIGIN],
    now,
    secret: async () => SECRET,
    log: (line) => lines.push(line),
    accounts: {
      store,
      sendMail: async (m) => mails.push(m),
      turnstile: async () => "pass",
      turnstileMode: "enforce",
      newsletter: null,
      places: fakePlaces(),
      names: NAMES,
      cookie: { name: "__Host-tw_session", secure: true },
      signinOrigin: ORIGIN,
      socialLimits,
      cardKey: async () => CARD_KEY,
      typedNames,
      live: async () =>
        liveRows ? new Map(liveRows.map((p) => [p.pitch, p])) : null,
    },
    watch: {
      store,
      apns: senders.ios ?? null,
      fcm: senders.android ?? null,
      web: senders.web ?? null,
      limits: socialLimits,
    },
  };
  const api = heldToRole(createApi(options), store);
  let ip = 0;
  async function call(
    method,
    path,
    // `through`: another api over the same tables (`s.under(policy)`)
    { body, cookie, from, query = "", headers, through = api } = {},
  ) {
    const res = await through.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query),
      headers: { origin: ORIGIN, ...headers, ...(cookie ? { cookie } : {}) },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(body)),
      ip: from ?? `10.1.${++ip % 250}.9`,
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  }
  async function signIn(email) {
    const s = await call("POST", "/account/start", {
      body: { email, turnstile: "ok", newsletter: false },
    });
    assert.equal(s.status, 202);
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await call("POST", "/account/verify", { body: { token } });
    assert.equal(res.status, 200);
    return {
      cookie: res.headers["set-cookie"].split(";")[0],
      id: res.json.account.id,
    };
  }
  async function push(topic, pitch, body, { k, made = T0 } = {}) {
    const raw = Buffer.from(
      JSON.stringify({
        v: 1,
        pitch,
        made,
        k,
        topic,
        sent: t,
        body: { pitch, ...body },
      }),
    );
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: {
        "x-pitch-scope": "production",
        "x-pitch-signature": sign(raw, SECRET),
        "idempotency-key": `${pitch}:${made}:${k}`,
      },
      body: raw,
    });
    return { ...res, json: JSON.parse(res.body) };
  }
  const make = (cookie, body) =>
    call("POST", "/pitches", {
      cookie,
      // a pitch made by 3.0 has no name unless its maker typed one
      // (a game mode's pitch: on the mode's first scene)
      body: {
        ...(body?.variant ? {} : { scene: "beach", mode: "invite" }),
        ...body,
      },
    });
  const record = (pitch) =>
    push("record", pitch, {}, { k: `record:${t}`, made: t });
  const keep = (pitch, n, accounts) =>
    push(
      "keep",
      pitch,
      {
        n,
        at: t,
        started: T0,
        meta: {},
        h0: "h",
        log: [{ a: { t: "x" }, h: "h1", ts: T0 }],
        ...(accounts ? { accounts } : {}),
      },
      { k: `keep:${n}` },
    );
  return {
    call,
    under: (policy) => createApi({ ...options, policy }),
    signIn,
    push,
    make,
    record,
    keep,
    store,
    pitches,
    lines,
    advance: (ms) => (t += ms),
    setLive: (rows) => (liveRows = rows),
    now,
    // the checks asked for so far, each once: their verdicts
    async verify() {
      const out = [];
      for (const job of jobs.splice(0))
        out.push((await api.verify(job)).verify);
      return out;
    },
    again: (job) => api.verify(job),
    records: records.kept,
    deviceJobs,
    // the same for the matches sent from one device
    async checkDevices() {
      const out = [];
      for (const job of deviceJobs.splice(0))
        out.push((await api.deviceCheck(job)).deviceCheck);
      return out;
    },
  };
}
