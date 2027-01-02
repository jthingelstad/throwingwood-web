// Accounts (backend/api/accounts.ts, API.md "Accounts"): every route over the memory
// table and over the DynamoDB table on a fake, with the mail, Turnstile, the newsletter
// and the city search as fakes, so nothing here sends or calls out. Also the abuse
// cases: limits, wrong codes, links used twice, typed cities, cookies from elsewhere, and
// that no log line says who.
import { WORDS } from "../../backend/api/words/index.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.ts";
import { memoryStore } from "../../backend/api/memory-store.ts";
import {
  ACCOUNT_LIMITS,
  createAccounts,
  ACTIVE_HEADER,
  AVATARS,
  deviceMark,
  KINGS,
  cityOf,
  emailOf,
  networkOf,
  signinMail,
} from "../../backend/api/accounts.ts";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.ts";
import {
  FAKE_PLACES,
  buttondownList,
  fakePlaces,
  openMeteoPlaces,
  turnstileVerifier,
} from "../../backend/api/accounts-services.ts";
import {
  accountsFromEnv,
  fromEvent,
  toResult,
  viewerIp,
} from "../../backend/api/handler.ts";
import { MAIL_COLOURS, MAIL_LOGO } from "../../backend/api/signin-mail.ts";
import { NAMES } from "../../backend/pitch-server/names.ts";
import {
  grantModes,
  listModes,
  readModes,
  revokeModes,
  setModes,
} from "../../backend/api/modes-flag.ts";
import { listEngines, setEngines } from "../../backend/api/engines-flag.ts";
import { CARD, readCard } from "../../backend/pitch-server/card.ts";
import { Harness } from "../pitch-server/harness.mjs";
import { OPEN_MODES } from "../open-modes.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 8, 12, 0, 0);
const CARD_KEY = "test-card-key-not-a-secret";
const ORIGIN = "https://play.throwingwood.com";
const EMAIL = "player@example.com";
const NAME = "Brave Birch";
const CITY = {
  name: "Minneapolis",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.3,
};

function setup({
  kind = "memory",
  identityFlags,
  verifySteam,
  turnstileMode = "enforce",
  turnstile,
  places = fakePlaces(),
  newsletterFails = false,
  mailFails = false,
  limits = ACCOUNT_LIMITS,
  // addresses already on the list (signed up on the website's own form)
  listed = [],
  cardKey = async () => CARD_KEY,
  release = null,
} = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const list = { calls: [], on: new Set(listed) };
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fake, table: "accounts", now })
      : memoryAccountsStore({ now });
  const api = createApi({
    policy: OPEN_MODES,
    store: memoryStore({ now }),
    origins: [ORIGIN],
    now,
    log: (line) => lines.push(line),
    accounts: {
      store,
      identityFlags,
      sendMail: async (m) => {
        if (mailFails) throw new Error("SES said no");
        mails.push(m);
      },
      turnstile:
        turnstile ?? (async (token) => (token === "good" ? "pass" : "fail")),
      turnstileMode,
      newsletter: {
        async subscribe(e) {
          list.calls.push(["subscribe", e]);
          if (newsletterFails) throw new Error("Buttondown said no");
          // made, or one that was there already (subscribed again)
          const created = !list.on.has(e);
          list.on.add(e);
          return { created };
        },
        async unsubscribe(e) {
          list.calls.push(["unsubscribe", e]);
          if (newsletterFails) throw new Error("Buttondown said no");
          list.on.delete(e);
        },
        async remove(e) {
          list.calls.push(["remove", e]);
          list.on.delete(e);
        },
      },
      places,
      names: NAMES,
      cookie: { name: "__Host-tw_session", secure: true },
      signinOrigin: ORIGIN,
      cardKey,
      release,
      limits,
      verifySteam,
    },
  });
  let ipSeq = 0;
  async function call(
    method,
    path,
    { body, cookie, ip, query = "", app = false, headers = {} } = {},
  ) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query),
      headers: {
        // a browser sends Origin; the apps send none
        ...(app ? {} : { origin: ORIGIN }),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(typeof body === "string" ? body : JSON.stringify(body)),
      ip: ip ?? `10.0.${++ipSeq % 250}.7`,
    });
    return {
      ...res,
      json: res.body ? JSON.parse(res.body) : null,
      cookie: res.headers["set-cookie"] ?? null,
    };
  }
  const start = (body = {}, opts) =>
    call("POST", "/account/start", {
      body: {
        email: EMAIL,
        turnstile: "good",
        newsletter: false,
        ...body,
      },
      ...opts,
    });
  const lastMail = () => {
    const m = mails.at(-1);
    return {
      ...m,
      token: /#t=([A-Za-z0-9_-]+)/.exec(m.text)[1],
      code: /code: (\d{3}) (\d{3})/.exec(m.text).slice(1).join(""),
    };
  };
  const cookieOf = (res) => res.cookie.split(";")[0];
  async function signIn(email = EMAIL, extra = {}) {
    assert.equal((await start({ email, ...extra })).status, 202);
    const res = await call("POST", "/account/verify", {
      body: { token: lastMail().token },
    });
    assert.equal(res.status, 200);
    return { res, cookie: cookieOf(res) };
  }
  return {
    api,
    now,
    call,
    start,
    signIn,
    lastMail,
    cookieOf,
    mails,
    lines,
    list,
    store,
    fake,
    advance: (ms) => (t += ms),
  };
}

const product = (lines, action) =>
  lines.filter((l) => l.event === "product" && l.action === action);

import { steamVerifier } from "../../backend/api/steam.ts";

test("Valve verifier binds the server App ID, identity and authenticated player, never the shared copy owner", async () => {
  const verify = steamVerifier({
    keys: async () => ({ STEAM_APP_ID: "42", STEAM_PUBLISHER_KEY: "test" }),
    fetch: async (url, opts) => {
      assert.equal(url.hostname, "partner.steam-api.com");
      assert.equal(url.searchParams.get("appid"), "42");
      assert.equal(url.searchParams.get("identity"), "throwingwood");
      assert.equal(opts.redirect, "error");
      return Response.json({
        response: {
          params: {
            result: "OK",
            steamid: "76561190000000001",
            ownersteamid: "76561190000000002",
          },
        },
      });
    },
  });
  assert.equal(await verify("ab".repeat(32)), "76561190000000001");
  await assert.rejects(
    steamVerifier({ keys: async () => null })("ab".repeat(32)),
  );
});

for (const kind of ["memory", "dynamo"]) {
  test(
    kind +
      " Steam adds a second sign-in to the same email account, never replaces or creates one",
    async () => {
      const s = setup({
        kind,
        verifySteam: async (ticket) =>
          ticket.startsWith("ff")
            ? null
            : ticket.startsWith("bb")
              ? "76561190000000002"
              : "76561190000000001",
      });
      let serial = 0;
      const fresh = (first = "aa") =>
        first.repeat(16) + (++serial).toString(16).padStart(2, "0");
      const login = (ticket = fresh()) =>
        s.call("POST", "/account/steam", { app: true, body: { ticket } });
      const link = (user, ticket = fresh()) =>
        s.call("POST", "/account/steam/link", {
          app: true,
          cookie: user.cookie,
          body: { ticket, account: user.res.json.account.id },
        });
      assert.equal((await login()).json.error, "steam-unlinked");
      assert.equal((await login(fresh("ff"))).json.error, "invalid-ticket");
      const a = await s.signIn(),
        b = await s.signIn("second@example.com");
      const ticket = fresh();
      assert.equal((await link(a, ticket)).status, 200);
      assert.equal((await login(ticket.toUpperCase())).status, 401);
      assert.equal((await link(b)).status, 409);
      assert.equal((await link(a, fresh("bb"))).status, 409);
      const via = await login();
      assert.deepEqual(via.json, {
        account: { ...a.res.json.account, linked: ["steam"] },
        made: false,
      });
      const cookie = s.cookieOf(via);
      assert.equal(
        (await s.call("GET", "/account", { cookie })).json.account.id,
        a.res.json.account.id,
      );
      assert.equal((await link({ cookie, res: via })).status, 403);
      const exported = await s.call("GET", "/account/export", { cookie });
      assert.equal(exported.json.steamLinked, true);
      assert.ok(!exported.body.includes("7656119"));
      assert.equal(
        (
          await s.call("POST", "/account/signout", {
            cookie: a.cookie,
            body: { everywhere: true },
          })
        ).status,
        204,
      );
      assert.equal((await s.call("GET", "/account", { cookie })).status, 401);
      const again = await s.signIn();
      assert.equal(again.res.json.account.id, a.res.json.account.id);
      assert.equal(
        (await s.call("DELETE", "/account", { cookie: again.cookie })).status,
        204,
      );
      assert.equal((await login()).json.error, "steam-unlinked");
      assert.equal((await link(b)).status, 200);
      s.advance(601000);
      assert.equal((await link(b)).status, 403);
    },
  );
}

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: sign up by link, the account, the cookie`, async () => {
    const s = setup({ kind });
    const res = await s.start({ newsletter: true });
    assert.equal(res.status, 202);
    assert.deepEqual(res.json, { sent: true });
    assert.equal(s.mails.length, 1);
    const m = s.lastMail();
    assert.equal(m.to, EMAIL);
    assert.match(m.text, new RegExp(`${ORIGIN}/signin/#t=`));
    assert.match(m.html, /Sign in to Throwing Wood/);
    // the newsletter waits for the link
    assert.deepEqual(s.list.calls, []);

    const shown = await s.call("GET", "/account/link", {
      query: `t=${m.token}`,
    });
    assert.equal(shown.status, 200);
    assert.deepEqual(shown.json, { email: EMAIL });

    const v = await s.call("POST", "/account/verify", {
      body: { token: m.token },
    });
    assert.equal(v.status, 200);
    assert.deepEqual(Object.keys(v.json).sort(), ["account", "made"]);
    assert.equal(v.json.made, true, "the first sign-in made the account");
    const a = v.json.account;
    assert.match(a.id, /^[A-Za-z0-9_-]{16}$/);
    assert.equal(a.email, EMAIL);
    assert.equal(a.newsletter, true);
    assert.equal(a.card, null);
    assert.equal(a.created, T0);
    assert.deepEqual(Object.keys(a).sort(), [
      "card",
      "created",
      "email",
      "id",
      "newsletter",
      "tag",
    ]);
    assert.match(a.tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/, "its tag, at its making");
    assert.deepEqual(s.list.calls, [["subscribe", EMAIL]]);
    const parts = v.cookie.split("; ");
    assert.match(
      parts[0],
      /^__Host-tw_session=[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/,
    );
    for (const p of ["Path=/", "HttpOnly", "SameSite=Lax", "Secure"])
      assert.ok(parts.includes(p), p);
    assert.ok(parts.includes(`Max-Age=${ACCOUNT_LIMITS.sessionMax}`));

    const me = await s.call("GET", "/account", { cookie: s.cookieOf(v) });
    assert.equal(me.status, 200);
    // `here` (API.md "The device in use"): no other device holds the account
    assert.deepEqual(me.json, { account: v.json.account, here: true });

    // the link is good once
    const again = await s.call("POST", "/account/verify", {
      body: { token: m.token },
    });
    assert.equal(again.status, 404);
    assert.equal(again.json.error, "expired");
    assert.equal(
      (await s.call("GET", "/account/link", { query: `t=${m.token}` })).status,
      404,
    );
    assert.deepEqual(
      product(s.lines, "account-verify").map(({ event, ...l }) => l),
      [
        { action: "account-verify", via: "link", outcome: "ok", created: true },
        { action: "account-verify", via: "link", outcome: "expired" },
      ],
    );
  });

  test(`${kind}: signing in again finds the same account`, async () => {
    const s = setup({ kind });
    const first = await s.signIn();
    const second = await s.signIn(" Player@Example.COM ");
    assert.equal(second.res.json.account.id, first.res.json.account.id);
    assert.notEqual(second.cookie, first.cookie);
    // both work: signed in on any number of devices (Jamie, 2026-12-19)
    const status = async (cookie) =>
      (await s.call("GET", "/account", { cookie })).status;
    assert.equal(await status(second.cookie), 200);
    assert.equal(await status(first.cookie), 200);
    assert.equal(product(s.lines, "account-verify")[1].created, false);
  });

  test(`${kind}: the code, wrong codes and the fifth`, async () => {
    const s = setup({ kind });
    await s.start();
    const { code } = s.lastMail();
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 4; i++) {
      const r = await s.call("POST", "/account/verify", {
        body: { email: EMAIL, code: wrong },
      });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, "bad-code");
    }
    const ok = await s.call("POST", "/account/verify", {
      body: { email: EMAIL.toUpperCase(), code },
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.cookie);

    // five wrong kill the login: the right code and the link then fail
    await s.start();
    const m = s.lastMail();
    const wrong2 = m.code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++)
      assert.equal(
        (
          await s.call("POST", "/account/verify", {
            body: { email: EMAIL, code: wrong2 },
          })
        ).json.error,
        "bad-code",
      );
    const late = await s.call("POST", "/account/verify", {
      body: { email: EMAIL, code: m.code },
    });
    assert.equal(late.status, 404);
    assert.equal(late.json.error, "expired");
    assert.equal(
      (await s.call("POST", "/account/verify", { body: { token: m.token } }))
        .json.error,
      "expired",
    );
    assert.ok(
      product(s.lines, "account-verify").some((l) => l.outcome === "killed"),
    );
    // a malformed code is a wrong code, and spends no try
    assert.equal(
      (
        await s.call("POST", "/account/verify", {
          body: { email: EMAIL, code: "12345" },
        })
      ).json.error,
      "bad-code",
    );
  });

  test(`${kind}: codes sent at the same time share the five tries, and the fifth may be right`, async () => {
    const s = setup({ kind });
    const post = (code) =>
      s.call("POST", "/account/verify", { body: { email: EMAIL, code } });
    const others = (code, n) =>
      Array.from({ length: n + 1 }, (_, i) => String(i).padStart(6, "0"))
        .filter((c) => c !== code)
        .slice(0, n);
    await s.start();
    let { code } = s.lastMail();
    // only five are looked at; the right one behind them is not
    const all = await Promise.all([...others(code, 12), code].map(post));
    const said = all.map((r) => r.json.error);
    assert.equal(said.filter((e) => e === "bad-code").length, 5);
    assert.equal(said.filter((e) => e === "expired").length, 8);
    assert.ok(all.every((r) => !r.cookie));

    await s.start();
    ({ code } = s.lastMail());
    for (const c of others(code, 4))
      assert.equal((await post(c)).json.error, "bad-code");
    const fifth = await post(code);
    assert.equal(fifth.status, 200);
    assert.ok(fifth.cookie);
  });

  test(`${kind}: links and codes last 15 minutes, and a new one replaces the last`, async () => {
    const s = setup({ kind });
    await s.start();
    const first = s.lastMail();
    await s.start();
    const second = s.lastMail();
    assert.equal(
      (
        await s.call("POST", "/account/verify", {
          body: { token: first.token },
        })
      ).status,
      404,
    );
    if (first.code !== second.code)
      assert.equal(
        (
          await s.call("POST", "/account/verify", {
            body: { email: EMAIL, code: first.code },
          })
        ).json.error,
        "bad-code",
      );
    s.advance(15 * 60 * 1000 + 1000);
    assert.equal(
      (await s.call("GET", "/account/link", { query: `t=${second.token}` }))
        .json.error,
      "expired",
    );
    assert.equal(
      (
        await s.call("POST", "/account/verify", {
          body: { email: EMAIL, code: second.code },
        })
      ).json.error,
      "expired",
    );
  });

  test(`${kind}: sessions, 14 days from last use and 90 at most`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    const DAY = 24 * 3600 * 1000;
    // used every 10 days: alive until day 90
    for (let d = 10; d < 90; d += 10) {
      s.advance(10 * DAY);
      assert.equal(
        (await s.call("GET", "/account", { cookie })).status,
        200,
        d,
      );
    }
    s.advance(10 * DAY); // day 90
    const gone = await s.call("GET", "/account", { cookie });
    assert.equal(gone.status, 401);
    assert.equal(gone.json.error, "signed-out");
    assert.match(gone.cookie, /Max-Age=0/);

    const idle = await s.signIn();
    s.advance(14 * DAY + 1000);
    assert.equal(
      (await s.call("GET", "/account", { cookie: idle.cookie })).status,
      401,
    );
  });

  test(`${kind}: a refusal clears only a cookie its own request carried`, async () => {
    const s = setup({ kind });
    // sent before a sign-in and answered after it: its answer must leave the new cookie
    const none = await s.call("GET", "/account");
    assert.equal(none.status, 401);
    assert.equal(none.cookie, null);
    const other = await s.call("GET", "/account", {
      cookie: "theme=dark; x__Host-tw_session=1",
    });
    assert.equal(other.status, 401);
    assert.equal(other.cookie, null);
    // one that is no session of ours, or not a session at all, is cleared as before
    for (const value of ["AAAAAAAAAAAAAAAA." + "a".repeat(43), "junk", ""]) {
      const bad = await s.call("GET", "/account", {
        cookie: `theme=dark; __Host-tw_session=${value}`,
      });
      assert.equal(bad.status, 401);
      assert.match(bad.cookie, /^__Host-tw_session=; .*Max-Age=0/, value);
    }
  });

  test(`${kind}: explicit language follows the account, Automatic follows each device`, async () => {
    const s = setup({ kind, identityFlags: { accountRecovery: true } });
    const a = await s.signIn(),
      b = await s.signIn();
    const { id: account } = a.res.json.account;
    const put = (change, cookie = a.cookie) =>
      s.call("PUT", "/account/language", {
        cookie,
        body: { account, ...change },
      });
    const read = async (cookie) =>
      (await s.call("GET", "/account", { cookie })).json.account;
    assert.equal((await read(b.cookie)).language, undefined);
    assert.equal((await put({ language: "en" }, null)).status, 401);
    for (const change of [
      {},
      { language: "sv-SE" },
      { deviceLanguage: "es-MX" },
      { language: "fi" },
      { language: 1 },
      { language: "automatic" },
      { language: [] },
      { language: "sv", deviceLanguage: null },
      { deviceLanguage: "EN" },
      { deviceLanguage: "de", account: null },
      { language: "sv", name: "xyz" },
    ])
      assert.equal((await put(change)).status, 400);
    assert.equal(
      (await put({ account: "aDifferentPlayer", language: "sv" })).json.error,
      "account-changed",
    );
    assert.deepEqual(await read(a.cookie), await read(b.cookie));
    const chosen = await put({ language: "sv", deviceLanguage: "de" });
    assert.equal(chosen.status, 200);
    assert.equal(chosen.json.account.language, "sv");
    assert.equal((await read(b.cookie)).language, "sv");
    const report = await put({ deviceLanguage: "en" }, b.cookie);
    assert.equal(report.json.account.language, "sv");
    assert.equal(report.json.account.deviceLanguage, "en");
    const card = { name: NAME, king: "mars", city: CITY };
    const legacy = await s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: card,
    });
    assert.equal(legacy.json.account.language, "sv");
    assert.deepEqual(legacy.json.account.card, card);
    const me = await s.call("GET", "/account/export", { cookie: a.cookie });
    assert.equal(me.json.account.language, "sv");
    assert.equal(me.json.account.deviceLanguage, "en");
    await s.start();
    assert.match(s.mails.at(-1).subject, /Logga in/);
    assert.match(s.mails.at(-1).html, /<html lang="sv"/);
    const token = /#t=([A-Za-z0-9_-]+)/.exec(s.mails.at(-1).text)[1];
    const session = await s.call("POST", "/account/verify", {
      body: { token },
    });
    assert.equal(session.json.account.language, "sv");
    const reset = await put({ language: null, deviceLanguage: "de" }, b.cookie);
    assert.equal(Object.hasOwn(reset.json.account, "language"), false);
    assert.equal((await read(a.cookie)).language, undefined);
    const recovery = await s.call("POST", "/account/recovery/start", {
      cookie: a.cookie,
      body: { account, email: "safety@example.test" },
    });
    assert.equal(recovery.status, 202);
    assert.match(s.mails.at(-1).subject, /Wiederherstellungscode/);
    assert.match(s.mails.at(-1).text, /\b[0-9]{6}\b/);
    await s.start();
    assert.match(s.mails.at(-1).subject, /anmelden/);
    assert.match(s.mails.at(-1).text, /\b[0-9]{3} [0-9]{3}\b/);
    assert.match(s.mails.at(-1).html, /<html lang="de"/);
    await put({ language: "en" });
    const clear = await put({ language: null });
    assert.equal(clear.status, 200);
    assert.equal(clear.json.account.deviceLanguage, "de");
    assert.equal(clear.json.account.language, undefined);
    const automatic = await s.call("GET", "/account/export", {
      cookie: b.cookie,
    });
    assert.equal(Object.hasOwn(automatic.json.account, "language"), false);
    assert.equal(automatic.json.account.deviceLanguage, "de");

    // Delete with both values present, then check the other session as well.
    const restored = await put({ language: "sv" });
    assert.equal(restored.json.account.language, "sv");
    assert.equal(restored.json.account.deviceLanguage, "de");
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: a.cookie })).status,
      204,
    );
    assert.equal(await s.store.get(`acct#${account}`, "language"), null);
    assert.equal(
      (await s.call("GET", "/account/export", { cookie: b.cookie })).status,
      401,
    );
  });

  test(`${kind}: a sign-in mail to an unknown address is in the asking screen's language`, async () => {
    const s = setup({ kind });
    const lang = () => /<html lang="(..)"/.exec(s.mails.at(-1).html)[1];
    for (const [language, sent] of [
      ["sv", "sv"],
      ["de", "de"],
      ["es", "es"],
      ["en", "en"],
      [undefined, "en"], // a client from before
      ["fi", "en"],
      ["sv-SE", "en"],
      [7, "en"],
      [["sv"], "en"],
    ]) {
      s.tick?.(3600_000);
      const res = await s.start({
        email: `new-${s.mails.length}@example.test`,
        language,
      });
      assert.deepEqual([res.status, res.json], [202, { sent: true }]);
      assert.equal(lang(), sent, String(language));
    }
    // it is not kept, and what the player chose or their device last said comes first
    const { res, cookie } = await s.signIn(EMAIL, {});
    const { id: account } = res.json.account;
    assert.equal(res.json.account.deviceLanguage, undefined);
    await s.start({ language: "es" });
    assert.equal(lang(), "es");
    assert.equal(await s.store.get(`acct#${account}`, "language"), null);
    await s.call("PUT", "/account/language", {
      cookie,
      body: { account, deviceLanguage: "de" },
    });
    await s.start({ language: "es" });
    assert.equal(lang(), "de");
  });

  test(`${kind}: Spanish sign-in and recovery use the choice and then the device hint`, async () => {
    const s = setup({ kind, identityFlags: { accountRecovery: true } });
    const { res, cookie } = await s.signIn();
    const { id: account } = res.json.account;
    const set = (language, deviceLanguage) =>
      s.call("PUT", "/account/language", {
        cookie,
        body: { account, language, deviceLanguage },
      });
    assert.equal((await set("es", "en")).status, 200);
    assert.deepEqual((await s.start()).json, { sent: true });
    const mail = s.mails.at(-1);
    assert.equal(mail.subject, "Iniciar sesión en Throwing Wood");
    assert.match(mail.text, /^¡Hej!/);
    assert.match(mail.text, /una sola vez.+15 minutos/);
    assert.match(mail.html, /<html lang="es"/);
    assert.match(mail.html, />Iniciar sesión<\/a>/);
    const [, first, last] = /código: (\d{3}) (\d{3})/.exec(mail.text);
    assert.ok(mail.html.includes(`Tu código es ${first} ${last}.`));
    const verified = await s.call("POST", "/account/verify", {
      body: { email: EMAIL, code: first + last },
    });
    assert.equal(verified.json.account.language, "es");
    assert.equal(verified.json.account.deviceLanguage, "en");

    const automatic = await set(null, "es");
    assert.equal(automatic.json.account.language, undefined);
    const exported = await s.call("GET", "/account/export", { cookie });
    assert.equal(exported.json.account.deviceLanguage, "es");
    const recovery = await s.call("POST", "/account/recovery/start", {
      cookie,
      body: { account, email: "safety@example.test" },
    });
    assert.equal(recovery.status, 202);
    const codeMail = s.mails.at(-1);
    assert.equal(
      codeMail.subject,
      "Tu código de recuperación de Throwing Wood",
    );
    assert.match(
      codeMail.text,
      /es \d{6}\..+solo en Ajustes\. No lo compartas/,
    );
    assert.ok(codeMail.html.includes(codeMail.text));
    assert.doesNotMatch(codeMail.text, /https?:/);
  });

  test(`${kind}: every mail is sent in every language the game offers`, async () => {
    const seen = { signin: new Set(), recovery: new Set() };
    // chosen in Settings, or only what the device said
    for (const field of ["language", "deviceLanguage"])
      for (const language of Object.keys(WORDS)) {
        const s = setup({ kind, identityFlags: { accountRecovery: true } });
        const { res, cookie } = await s.signIn();
        const { id: account } = res.json.account;
        const set = await s.call("PUT", "/account/language", {
          cookie,
          body: { account, [field]: language },
        });
        assert.equal(set.status, 200, language);
        const mailed = (kindOf) => {
          const mail = s.mails.at(-1);
          for (const text of [mail.subject, mail.text, mail.html]) {
            assert.ok(text, `${language} ${kindOf}`);
            assert.doesNotMatch(text, /undefined|null|NaN|\[object|\$\{/);
          }
          assert.match(mail.text, /\d{3} ?\d{3}/, language);
          seen[kindOf].add(mail.subject + mail.text.replace(/\d|#t=\S+/g, ""));
          return mail;
        };
        assert.equal((await s.start()).status, 202, language);
        assert.ok(mailed("signin").html.includes(`<html lang="${language}"`));
        const recovery = await s.call("POST", "/account/recovery/start", {
          cookie,
          body: { account, email: "safety@example.test" },
        });
        assert.equal(recovery.status, 202, language);
        mailed("recovery");
      }
    // each in its own words: a language missing here would fall back to English
    assert.equal(seen.signin.size, Object.keys(WORDS).length);
    assert.equal(seen.recovery.size, Object.keys(WORDS).length);
  });

  test(`${kind}: the card: a generated name, a king, a city from the search`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    const put = (body) => s.call("PUT", "/account/card", { cookie, body });
    const good = { name: NAME, king: "mars", city: CITY };
    assert.ok(NAMES.valid("player", NAME));
    const ok = await put(good);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json.account.card, good);

    for (const [body, error] of [
      [{ ...good, name: "Jamie" }, "bad-name"],
      [{ ...good, name: "Player 1" }, "bad-name"],
      [{ ...good, name: `${NAME} ` }, "bad-name"],
      [{ ...good, name: 7 }, "bad-name"],
      [{ ...good, king: "kid" }, "bad-king"],
      [{ ...good, king: "minnesota" }, "bad-king"],
      [{ ...good, city: { ...CITY, name: "My House" } }, "bad-city"],
      [{ ...good, city: { ...CITY, region: "Anything typed" } }, "bad-city"],
      [{ ...good, city: { ...CITY, lat: 46 } }, "bad-city"],
      [{ ...good, city: { ...CITY, lat: 200 } }, "bad-city"],
      [{ ...good, city: "Minneapolis" }, "bad-city"],
    ]) {
      const r = await put(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.error, error, JSON.stringify(body));
    }
    // unrounded coordinates from a client are rounded and still match
    const fine = await put({
      ...good,
      king: "day",
      city: { ...CITY, lat: 44.97997, lon: -93.26384 },
    });
    assert.equal(fine.status, 200);
    assert.deepEqual(fine.json.account.card.city, CITY);
    assert.equal(fine.json.account.card.king, "day");
    // signed out: no card
    assert.equal(
      (await s.call("PUT", "/account/card", { body: good })).status,
      401,
    );
  });

  test(`${kind}: newsletter on and off, and a list that will not answer`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    const set = (on) =>
      s.call("PUT", "/account/newsletter", { cookie, body: { on } });
    assert.equal((await set(true)).json.account.newsletter, true);
    assert.equal((await set(false)).json.account.newsletter, false);
    assert.deepEqual(s.list.calls, [
      ["subscribe", EMAIL],
      ["unsubscribe", EMAIL],
    ]);
    // the same again calls nobody
    await set(false);
    assert.equal(s.list.calls.length, 2);
    assert.equal((await set("yes")).json.error, "bad-message");

    const down = setup({ kind, newsletterFails: true });
    const signed = await down.signIn(EMAIL, { newsletter: true });
    // the sign-in still works; the box is not on
    assert.equal(signed.res.json.account.newsletter, false);
    const r = await down.call("PUT", "/account/newsletter", {
      cookie: signed.cookie,
      body: { on: true },
    });
    assert.equal(r.status, 503);
    assert.equal(
      (await down.call("GET", "/account", { cookie: signed.cookie })).json
        .account.newsletter,
      false,
    );
  });

  test(`${kind}: an account deleted while a change is being saved is signed out, not a failure`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    // gone once the list has been told, before the answer is read back
    const { get } = s.store;
    s.store.get = (pk, sk, ...rest) =>
      s.list.calls.length && sk === "email"
        ? Promise.resolve(null)
        : get.call(s.store, pk, sk, ...rest);
    const r = await s.call("PUT", "/account/newsletter", {
      cookie,
      body: { on: true },
    });
    assert.equal(s.list.calls.length, 1);
    assert.equal(r.status, 401);
    assert.equal(r.json.error, "signed-out");
  });

  test(`${kind}: signed in on every device; sign out, and sign out everywhere`, async () => {
    const s = setup({ kind });
    const status = async (x, app = false) =>
      (await s.call("GET", "/account", { cookie: x.cookie, app })).status;
    const a = await s.signIn();
    const b = await s.signIn();
    // signing in on another device signs nobody out (Jamie, 2026-12-19, replacing D2)
    assert.equal(await status(a), 200);
    assert.equal(await status(b), 200);
    const out = await s.call("POST", "/account/signout", {
      cookie: b.cookie,
      body: {},
    });
    assert.equal(out.status, 204);
    assert.match(out.cookie, /^__Host-tw_session=; .*Max-Age=0/);
    assert.equal(await status(b), 401);
    assert.equal(await status(a), 200, "signing out one leaves the others");
    const c = await s.signIn();
    await s.call("POST", "/account/signout", {
      cookie: c.cookie,
      body: { everywhere: true },
    });
    assert.equal(await status(c), 401);
    assert.equal(await status(a), 401, "everywhere ends every session");
    // a sign-in after it is a new generation's, and works
    const d = await s.signIn();
    assert.equal(await status(d), 200);
    // signed out already, or no body: still 204
    assert.equal((await s.call("POST", "/account/signout")).status, 204);
  });

  test(`${kind}: simultaneous sign-ins both work`, async () => {
    const s = setup({ kind });
    await s.signIn();
    const entered = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const atomic = s.store.atomic.bind(s.store);
    let pause = true;
    s.store.atomic = async (ops) => {
      const result = await atomic(ops);
      if (pause && ops.some((op) => op.put?.sk.startsWith("session#"))) {
        pause = false;
        entered.resolve();
        await resume.promise;
      }
      return result;
    };
    const first = s.signIn();
    await entered.promise;
    const second = await s.signIn();
    resume.resolve();
    const statuses = await Promise.all(
      [await first, second].map(
        async ({ cookie }) =>
          (await s.call("GET", "/account", { cookie })).status,
      ),
    );
    assert.deepEqual(statuses, [200, 200]);
  });

  test(`${kind}: a session from before stays signed in until signed out everywhere`, async () => {
    const s = setup({ kind });
    const a = await s.signIn();
    const pk = `acct#${a.res.json.account.id}`;
    // a primary session as the rule of 2026-12-10 made it: slotted, named by the
    // `active` row's primary
    const sk = (await s.store.query(pk, "session#"))[0].sk;
    const row = await s.store.get(pk, sk);
    delete row.multi;
    delete row.gen;
    row.slotted = true;
    await s.store.put(row);
    await s.store.edit(pk, "active", { set: { primary: sk } });
    assert.equal((await s.call("GET", "/account", a)).status, 200);
    // a new sign-in leaves it
    const b = await s.signIn();
    assert.equal((await s.call("GET", "/account", a)).status, 200);
    await s.call("POST", "/account/signout", {
      cookie: b.cookie,
      body: { everywhere: true },
    });
    assert.equal((await s.call("GET", "/account", a)).status, 401);
  });

  test(`${kind}: only one phone can confirm a waiting TV`, async () => {
    const s = setup({ kind });
    const phones = [await s.signIn(), await s.signIn("other@example.test")];
    const { code, poll } = (await s.call("POST", "/account/tv", { app: true }))
      .json;
    const get = s.store.get;
    const both = Promise.withResolvers();
    let reads = 0;
    s.store.get = async (pk, sk) => {
      const row = await get(pk, sk);
      if (sk === "pair") {
        if (++reads === 2) both.resolve();
        await both.promise;
      }
      return row;
    };
    const answers = await Promise.all(
      phones.map(({ cookie }) =>
        s.call("POST", "/account/tv/confirm", { cookie, body: { code } }),
      ),
    );
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 404]);
    const winner = phones[answers.findIndex((r) => r.status === 200)];
    const tv = await s.call("POST", "/account/tv/poll", {
      app: true,
      body: { code, poll },
    });
    assert.equal(tv.json.account.id, winner.res.json.account.id);
  });

  test(`${kind}: a refresh racing SIGN OUT EVERYWHERE does not bring the session back`, async () => {
    const s = setup({ kind });
    const a = await s.signIn();
    // The same session is active in two concurrent requests.
    const b = a;
    s.advance((ACCOUNT_LIMITS.sessionTouch + 1) * 1000);
    const get = s.store.get;
    let race = true;
    s.store.get = async (pk, sk) => {
      const row = await get(pk, sk);
      if (race && sk.startsWith("session#")) {
        race = false;
        // between a's read and its refresh, b signs out everywhere
        const out = await s.call("POST", "/account/signout", {
          cookie: b.cookie,
          body: { everywhere: true },
        });
        assert.equal(out.status, 204);
      }
      return row;
    };
    const late = await s.call("GET", "/account", { cookie: a.cookie });
    s.store.get = get;
    assert.equal(late.status, 401);
    assert.equal(late.json.error, "signed-out");
    assert.match(late.cookie, /^__Host-tw_session=; .*Max-Age=0/);
    assert.equal(
      (await s.call("GET", "/account", { cookie: a.cookie })).status,
      401,
    );
    const id = (await s.signIn()).res.json.account.id;
    const rows = s.fake
      ? [...s.fake.items.values()]
      : [...s.store.items.values()];
    assert.equal(
      rows.filter((r) => r.pk === `acct#${id}` && r.sk.startsWith("session#"))
        .length,
      1,
      "only the new sign-in's session",
    );
  });

  test(`${kind}: an address already on the list stays on it when the account goes`, async () => {
    // signed up with the box ticked
    const s = setup({ kind, listed: [EMAIL] });
    const one = await s.signIn(EMAIL, { newsletter: true });
    assert.equal(one.res.json.account.newsletter, true);
    await s.call("DELETE", "/account", { cookie: one.cookie });
    assert.deepEqual(s.list.calls, [["subscribe", EMAIL]]);
    assert.ok(s.list.on.has(EMAIL));

    // NEWSLETTER on later
    const t = setup({ kind, listed: [EMAIL] });
    const two = await t.signIn();
    const on = await t.call("PUT", "/account/newsletter", {
      cookie: two.cookie,
      body: { on: true },
    });
    assert.equal(on.json.account.newsletter, true);
    await t.call("DELETE", "/account", { cookie: two.cookie });
    assert.deepEqual(t.list.calls, [["subscribe", EMAIL]]);
    assert.ok(t.list.on.has(EMAIL));

    // one this account put there stays its own through off and on again
    const u = setup({ kind });
    const three = await u.signIn();
    for (const v of [true, false, true])
      await u.call("PUT", "/account/newsletter", {
        cookie: three.cookie,
        body: { on: v },
      });
    await u.call("DELETE", "/account", { cookie: three.cookie });
    assert.deepEqual(u.list.calls.at(-1), ["remove", EMAIL]);
  });

  test(`${kind}: download my data`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "snow", city: CITY },
    });
    const r = await s.call("GET", "/account/export", { cookie });
    assert.equal(r.status, 200);
    assert.match(r.headers["content-disposition"], /attachment/);
    assert.equal(r.json.account.email, EMAIL);
    assert.equal(r.json.account.card.king, "snow");
    assert.equal(r.json.sessions.length, 1);
    assert.deepEqual(Object.keys(r.json.sessions[0]).sort(), [
      "made",
      "until",
      "used",
    ]);
    assert.doesNotMatch(r.body, /[0-9a-f]{64}/); // no hash of anything
    assert.equal((await s.call("GET", "/account/export")).status, 401);
  });

  test(`${kind}: delete the account: every row, the session, the list`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn(EMAIL, { newsletter: true });
    const id = res.json.account.id;
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "bw", city: CITY },
    });
    await s.start(); // a login in flight goes too
    const del = await s.call("DELETE", "/account", { cookie });
    assert.equal(del.status, 204);
    assert.match(del.cookie, /Max-Age=0/);
    assert.deepEqual(s.list.calls.at(-1), ["remove", EMAIL]);
    assert.equal((await s.call("GET", "/account", { cookie })).status, 401);
    const rows = s.fake
      ? [...s.fake.items.values()]
      : [...s.store.items.values()];
    const gates = rows.filter((r) => r.pk.startsWith("acct#gate#"));
    assert.equal(gates.length, 1);
    assert.match(gates[0].pk, /^acct#gate#[a-f0-9]{64}$/);
    assert.deepEqual(gates[0], { pk: gates[0].pk, sk: "state", closed: true });
    assert.deepEqual(
      rows.filter(
        (r) =>
          !r.pk.startsWith("limit#") &&
          !r.pk.startsWith("tag#") &&
          !gates.includes(r),
      ),
      [],
      "only counters, the deletion marker and the retired tag are left",
    );
    // the account's tag stays drawn, so it is never used again, naming nobody
    const retired = rows.filter((r) => r.pk.startsWith("tag#"));
    assert.equal(retired.length, 1);
    assert.deepEqual(Object.keys(retired[0]).sort(), [
      "gone",
      "kind",
      "pk",
      "sk",
    ]);
    assert.ok(!JSON.stringify(rows).includes(id));
    assert.equal(product(s.lines, "account-delete").length, 1);
    // signing in again makes a new account
    const again = await s.signIn();
    assert.notEqual(again.res.json.account.id, id);

    // an address this account never put on the list is not taken off it
    const t = setup({ kind });
    const other = await t.signIn();
    await t.call("DELETE", "/account", { cookie: other.cookie });
    assert.deepEqual(t.list.calls, []);
  });
}

test("start: what it refuses, and the same answer for every address", async () => {
  const s = setup();
  const cases = [
    [{ email: "not an address" }, "bad-email"],
    [{ email: "a@b" }, "bad-email"],
    [{ email: "a@b.com, c@d.com" }, "bad-email"],
    [{ email: "a@b.com\r\nBcc: c@d.com" }, "bad-email"],
    [{ email: `${"a".repeat(250)}@b.com` }, "bad-email"],
    [{ email: 7 }, "bad-email"],
    [{ turnstile: "bad" }, "turnstile"],
    [{ turnstile: "" }, "turnstile"],
    [{ turnstile: undefined }, "turnstile"],
  ];
  for (const [body, error] of cases) {
    const r = await s.start(body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.error, error, JSON.stringify(body));
  }
  assert.equal(s.mails.length, 0);
  // an address with an account and one without are answered alike
  await s.signIn("known@example.com");
  const known = await s.start({ email: "known@example.com" });
  const unknown = await s.start({ email: "new@example.com" });
  assert.equal(known.status, unknown.status);
  assert.equal(known.body, unknown.body);
  assert.equal(
    (await s.call("POST", "/account/start", { body: "[]" })).json.error,
    "bad-message",
  );
  assert.equal(
    (await s.call("POST", "/account/start", { body: "{" })).json.error,
    "bad-message",
  );
  const big = await s.call("POST", "/account/start", {
    body: { email: EMAIL, pad: "x".repeat(5000) },
  });
  assert.equal(big.status, 413);
});

test("start: no age question; an over13 an older client sends is ignored", async () => {
  // Jamie, 2026-12-11: the 13+ box is gone. App Store 3.0.0 still sends over13: true.
  const s = setup();
  for (const over13 of [undefined, true, false, "true"])
    assert.equal((await s.start({ over13 })).status, 202, String(over13));
});

test("Turnstile in observe mode refuses nothing and says what it saw", async () => {
  const s = setup({
    turnstileMode: "observe",
    turnstile: async (t) => {
      if (t === "boom") throw new Error("network");
      return t === "good" ? "pass" : "fail";
    },
  });
  for (const turnstile of ["good", "bad", undefined, "boom"])
    assert.equal((await s.start({ turnstile })).status, 202);
  assert.deepEqual(
    product(s.lines, "account-start").map((l) => l.turnstile),
    ["pass", "fail", "missing", "error"],
  );
  // enforce: an error is a refusal
  const e = setup({
    turnstile: async () => {
      throw new Error("down");
    },
  });
  assert.equal((await e.start()).json.error, "turnstile");
});

test("Turnstile is the website's: an app's sign-in carries none and is never refused for it", async () => {
  const asked = [];
  const s = setup({
    turnstile: async (t) => {
      asked.push(t);
      return t === "good" ? "pass" : "fail";
    },
  });
  // enforce: a browser without a passing token is refused
  assert.equal(
    (await s.start({ turnstile: undefined })).json.error,
    "turnstile",
  );
  // an app (no Origin): no token, or a stray one, and the mail goes
  assert.equal(
    (await s.start({ turnstile: undefined }, { app: true })).status,
    202,
  );
  assert.equal(
    (await s.start({ turnstile: "bad" }, { app: true })).status,
    202,
  );
  assert.deepEqual(asked, [], "an app's token is never sent to Cloudflare");
  assert.deepEqual(
    product(s.lines, "account-start").map((l) => [l.turnstile, l.outcome]),
    [
      ["missing", "turnstile"],
      ["app", "sent"],
      ["app", "sent"],
    ],
  );
  // and an app's starts are held by the same limits
  for (let i = 2; i < ACCOUNT_LIMITS.linksPerAddressHour; i++)
    assert.equal((await s.start({}, { app: true })).status, 202);
  assert.equal((await s.start({}, { app: true })).status, 429);
});

test("limits: per address, per network, mail a day", async () => {
  const s = setup();
  for (let i = 0; i < ACCOUNT_LIMITS.linksPerAddressHour; i++)
    assert.equal((await s.start()).status, 202);
  const over = await s.start();
  assert.equal(over.status, 429);
  assert.equal(over.json.error, "slow-down");
  // another address goes on; the next hour the first does too
  assert.equal((await s.start({ email: "other@example.com" })).status, 202);
  s.advance(3600 * 1000);
  assert.equal((await s.start()).status, 202);

  const n = setup();
  const ip = "198.51.100.23";
  for (let i = 0; i < ACCOUNT_LIMITS.linksPerNetworkHour; i++)
    assert.equal(
      (await n.start({ email: `p${i}@example.com` }, { ip })).status,
      202,
    );
  // the same /24 is the same network
  assert.equal(
    (await n.start({ email: "late@example.com" }, { ip: "198.51.100.99" }))
      .status,
    429,
  );
  assert.equal(
    (await n.start({ email: "late@example.com" }, { ip: "198.51.101.99" }))
      .status,
    202,
  );

  const d = setup({ limits: { ...ACCOUNT_LIMITS, mailsPerDay: 3 } });
  for (let i = 0; i < 3; i++)
    assert.equal((await d.start({ email: `d${i}@example.com` })).status, 202);
  assert.equal((await d.start({ email: "d9@example.com" })).status, 429);
  assert.deepEqual(product(d.lines, "account-start").at(-1), {
    event: "product",
    action: "account-start",
    turnstile: "pass",
    outcome: "slow-down",
  });

  // codes tried from one network
  const v = setup({ limits: { ...ACCOUNT_LIMITS, verifiesPerNetworkHour: 3 } });
  await v.start();
  for (let i = 0; i < 3; i++)
    await v.call("POST", "/account/verify", {
      body: { email: EMAIL, code: "999999" },
      ip: "203.0.113.5",
    });
  assert.equal(
    (
      await v.call("POST", "/account/verify", {
        body: { email: EMAIL, code: "999999" },
        ip: "203.0.113.5",
      })
    ).json.error,
    "slow-down",
  );
});

test("a mail that cannot be sent is a 503, and the address is not said", async () => {
  const s = setup({ mailFails: true });
  const r = await s.start();
  assert.equal(r.status, 503);
  assert.equal(r.json.error, "unavailable");
});

test("places: rounded, at most eight, nothing for a short search", async () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    name: `Mintown ${i}`,
    region: "",
    country: "Nowhere",
    lat: 10 + i * 0.123,
    lon: -20.06,
  }));
  const s = setup({ places: fakePlaces([...FAKE_PLACES, ...many]) });
  const r = await s.call("GET", "/places", { query: "q=minn" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.places, [
    CITY,
    {
      name: "Minnetonka",
      region: "Minnesota",
      country: "United States",
      lat: 44.9,
      lon: -93.5,
    },
  ]);
  const lots = await s.call("GET", "/places", { query: "q=Mintown" });
  assert.equal(lots.json.places.length, 8);
  assert.equal(lots.json.places[1].lat, 10.1);
  for (const q of ["", "m", "x".repeat(61)])
    assert.deepEqual(
      (await s.call("GET", "/places", { query: `q=${q}` })).json,
      { places: [] },
    );
  const down = setup({
    places: async () => {
      throw new Error("down");
    },
  });
  assert.equal(
    (await down.call("GET", "/places", { query: "q=minn" })).status,
    503,
  );
});

test("closed without an accounts table; push-only and wrong methods", async () => {
  const quiet = () => {};
  const closed = createApi({
    store: memoryStore(),
    origins: [ORIGIN],
    log: quiet,
  });
  for (const [method, path] of [
    ["POST", "/api/account/start"],
    ["GET", "/api/account"],
    ["GET", "/api/places"],
    ["DELETE", "/api/account"],
  ]) {
    const r = await closed.handle({
      method,
      path,
      query: new URLSearchParams(),
      headers: {},
      body: Buffer.alloc(0),
    });
    assert.equal(r.status, 503, path);
    assert.equal(JSON.parse(r.body).error, "accounts-off");
  }
  const push = createApi({ store: memoryStore(), routes: "push", log: quiet });
  const r = await push.handle({
    method: "GET",
    path: "/api/account",
    query: new URLSearchParams(),
    headers: {},
    body: Buffer.alloc(0),
  });
  assert.equal(r.status, 404);

  const s = setup();
  assert.equal((await s.call("PATCH", "/account")).status, 405);
  assert.equal((await s.call("GET", "/account/start")).status, 405);
  const pre = await s.call("OPTIONS", "/account");
  assert.equal(pre.status, 204);
  assert.equal(
    pre.headers["access-control-allow-methods"],
    "GET, DELETE, OPTIONS",
  );
  // another site's origin is refused before anything is read
  const other = await s.api.handle({
    method: "GET",
    path: "/api/account",
    query: new URLSearchParams(),
    headers: { origin: "https://evil.example" },
    body: Buffer.alloc(0),
  });
  assert.equal(other.status, 403);
  assert.equal(accountsFromEnv({}), null);
  assert.equal(accountsFromEnv({ ACCOUNTS_TABLE: "t" }), null);
  const env = accountsFromEnv(
    {
      ACCOUNTS_TABLE: "t",
      MAIL_FROM: "Throwing Wood <x>",
      TURNSTILE_MODE: "on",
    },
    { client: {}, read: () => async () => null },
  );
  assert.equal(env.turnstileMode, "observe"); // anything but enforce observes
  assert.deepEqual(env.cookie, { name: "__Host-tw_session", secure: true });
  assert.equal(env.signinOrigin, "https://play.throwingwood.com");
});

test("a cookie that is not one of ours, or forged, is signed out", async () => {
  const s = setup();
  const { cookie } = await s.signIn();
  const [name, value] = cookie.split("=");
  const [id, token] = value.split(".");
  const flip = token.slice(0, -1) + (token.at(-1) === "A" ? "B" : "A");
  for (const c of [
    `${name}=${id}.${flip}`,
    `${name}=${"A".repeat(16)}.${token}`,
    `tw_session=${value}`,
    `${name}=${id}`,
    `${name}=garbage`,
  ])
    assert.equal(
      (await s.call("GET", "/account", { cookie: c })).status,
      401,
      c,
    );
  // among other cookies
  assert.equal(
    (await s.call("GET", "/account", { cookie: `a=b; ${cookie}; c=d` })).status,
    200,
  );
});

test("no log line says who: no address, token, code, id or network", async () => {
  const s = setup();
  const { cookie, res } = await s.signIn(EMAIL, { newsletter: true });
  const m = s.lastMail();
  await s.call("PUT", "/account/card", {
    cookie,
    body: { name: NAME, king: "neon", city: CITY },
  });
  await s.call("GET", "/places", { query: "q=Visby" });
  await s.call("POST", "/account/verify", {
    body: { email: EMAIL, code: "000000" },
  });
  await s.call("DELETE", "/account", { cookie });
  const all = JSON.stringify(s.lines);
  const value = cookie.split("=")[1];
  for (const secret of [
    EMAIL,
    "player@",
    m.token,
    m.code,
    res.json.account.id,
    value.split(".")[1],
    NAME,
    "Minneapolis",
    "10.0.",
  ])
    assert.ok(!all.includes(secret), secret);
  // the request lines name the routes
  assert.ok(
    s.lines.some(
      (l) =>
        l.event === "request" &&
        l.route === "account/card" &&
        l.method === "PUT",
    ),
  );
  assert.ok(
    s.lines.some(
      (l) =>
        l.event === "request" && l.route === "account" && l.method === "DELETE",
    ),
  );
});

test("nothing kept names an address, token or code in the clear but the account's own email row", async () => {
  const s = setup();
  await s.start();
  const m = s.lastMail();
  const before = JSON.stringify([...s.store.items.values()]);
  assert.ok(!before.includes(m.token));
  assert.ok(!before.includes(m.code));
  // the address is in the login (to make the account) and nowhere as a key
  assert.ok(![...s.store.items.values()].some((r) => r.pk.includes(EMAIL)));
  await s.call("POST", "/account/verify", { body: { token: m.token } });
  const rows = [...s.store.items.values()].filter((r) =>
    JSON.stringify(r).includes(EMAIL),
  );
  assert.deepEqual(
    rows.map((r) => r.sk),
    ["email"],
  );
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: verify says whether this sign-in made the account`, async () => {
    // for the clients' anonymous account_created count (docs/ANALYTICS.md): true once,
    // for the first sign-in of an address, false for every one after, by link or code
    const s = setup({ kind });
    const first = await s.signIn();
    assert.equal(first.res.json.made, true);
    const second = await s.signIn();
    assert.equal(second.res.json.made, false);
    assert.equal(second.res.json.account.id, first.res.json.account.id);
    // another address makes its own
    const other = await s.signIn("someone.else@example.org");
    assert.equal(other.res.json.made, true);
    // GET account answers the account and `here`, never `made`
    const me = await s.call("GET", "/account", { cookie: second.cookie });
    assert.deepEqual(Object.keys(me.json), ["account", "here"]);
  });

test("the nine kings are the engine's scenes", () => {
  const lua = fs.readFileSync("vendor/engine/core/scenes.lua", "utf8");
  const ids = [...lua.matchAll(/^\s*\{ id = "([a-z]+)", group = /gm)].map(
    (m) => m[1],
  );
  assert.deepEqual([...ids].sort(), [...KINGS].sort());
  assert.equal(KINGS.length, 9);
});

test("the 28 avatars are the art manifest's, exactly", () => {
  const manifest = JSON.parse(
    fs.readFileSync("public/art/manifest.json", "utf8"),
  );
  assert.deepEqual(
    [...AVATARS],
    manifest.avatars.map((a) => a.id),
  );
  assert.equal(AVATARS.length, 28);
  for (const id of AVATARS) assert.match(id, /^[a-z]+(-[a-z]+){1,2}$/);
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: the card's king: any of the 28 avatars, or a scene id as before; nothing else`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    const put = (king) =>
      s.call("PUT", "/account/card", {
        cookie,
        body: { name: NAME, king, city: CITY },
      });
    for (const king of AVATARS) {
      const r = await put(king);
      assert.equal(r.status, 200, king);
      assert.equal(r.json.account.card.king, king);
    }
    // a card saved before the avatars (a scene id alone) still saves
    for (const king of KINGS) assert.equal((await put(king)).status, 200, king);
    for (const king of [
      "neon-baton-b",
      "day-queen",
      "moon-king",
      "Day-King",
      "day-king ",
      "https://example.org/me.png",
      "data:image/png;base64,AAAA",
      "",
      null,
      7,
      undefined,
    ]) {
      const r = await put(king);
      assert.equal(r.status, 400, String(king));
      assert.equal(r.json.error, "bad-king", String(king));
    }
    // the token carries it, and the pitch takes it
    await put("neon-kubb-b");
    const ok = await s.call("POST", "/account/card-token", { cookie });
    assert.equal(readCard(ok.json.card, CARD_KEY, T0).card.king, "neon-kubb-b");
    const h = new Harness({ options: { cardKey: CARD_KEY }, now: T0 });
    const j = h.join("a", "anna", { rev: 3, card: ok.json.card });
    assert.deepEqual(j.card, { taken: true });
    assert.equal(j.members[0].card.king, "neon-kubb-b");
    assert.equal(j.members[0].id.length > 0 && typeof id, "string");
  });

test("small helpers: addresses, networks, cities, the mail", () => {
  assert.equal(emailOf("  A.B+c@Example.Org "), "a.b+c@example.org");
  assert.equal(emailOf("a b@example.org"), null);
  assert.equal(emailOf("<a@example.org>"), null);
  assert.equal(networkOf("198.51.100.23"), "198.51.100");
  assert.equal(networkOf("::ffff:198.51.100.23"), "198.51.100");
  assert.equal(networkOf("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2");
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0");
  assert.equal(networkOf(""), null);
  assert.equal(cityOf({ ...CITY, name: "" }), null);
  assert.equal(cityOf({ ...CITY, name: "A\nB" }), null);
  assert.deepEqual(cityOf({ ...CITY, lat: 44.96 }), CITY);
  const mail = signinMail({ link: "https://x/signin/#t=abc", code: "012345" });
  assert.match(mail.text, /012 345/);
  assert.match(mail.text, /15 minutes/);
  assert.doesNotMatch(mail.html, /<script|utm_/i);
});

test("the sign-in mail: the park, fetches only the site's logo, the code copies whole", () => {
  const link = "https://play.throwingwood.com/signin/#t=a&b<c";
  const mail = signinMail({ link, code: "012345" });
  assert.equal(mail.subject, "Sign in to Throwing Wood");
  // the plain text carries everything without the HTML
  assert.match(mail.text, /Sign in to Throwing Wood with this link:/);
  assert.ok(mail.text.includes(link));
  assert.match(mail.text, /Or type this code: 012 345\n/);
  assert.match(
    mail.text,
    /work once, for 15 minutes\. Asking again replaces them\./,
  );
  // the one thing fetched is the logo, the site's and the same for every mail: no web
  // font, other picture, stylesheet, script, frame or tracking
  const fetched = [
    ...mail.html.matchAll(/(?:src=|url\()["']?([^"')\s]+)/g),
  ].map((m) => m[1]);
  assert.deepEqual(fetched, [MAIL_LOGO]);
  assert.equal(MAIL_LOGO, "https://throwingwood.com/mail/logo.png");
  assert.equal(mail.html.match(/<img/g).length, 1);
  assert.doesNotMatch(mail.html, /<script|<link|<iframe|@import|utm_/i);
  // with pictures blocked, the logo's words stand in for it
  assert.match(
    mail.html,
    /<img [^>]*width="320" height="160" alt="Throwing Wood"/,
  );
  // the link escaped wherever it is written
  assert.ok(!mail.html.includes(link));
  assert.ok(mail.html.includes("#t=a&amp;b&lt;c"));
  // the code in two groups with nothing between them, so it copies as six digits
  assert.match(mail.html, /<span>012<\/span><span[^>]*>345<\/span>/);
  // and in the preview line
  assert.match(mail.html, /Your code is 012 345/);
  // the new look's colours: sky, grass, paper, ink, marigold; one SIGN IN; a dark palette
  for (const colour of ["#9ecdec", "#5fa43c", "#f7f0de", "#16130f", "#f2b705"])
    assert.ok(mail.html.includes(colour), colour);
  assert.equal(mail.html.match(/class="tw-button[" ]/g).length, 1);
  assert.match(mail.html, /<meta name="color-scheme" content="light dark">/);
  assert.match(mail.html, /@media \(prefers-color-scheme: dark\)/);
  assert.match(mail.html, /\[data-ogsc\]/);
  // every dark colour the mail names has its rule
  for (const [name, [light, dark]] of Object.entries(MAIL_COLOURS))
    if (light !== dark && mail.html.includes(`tw-bg-${name}`))
      assert.ok(
        mail.html.includes(`.tw-bg-${name} { background:${dark}`),
        name,
      );
  // one class attribute an element
  assert.doesNotMatch(mail.html, /<[^>]*\sclass="[^"]*"[^>]*\sclass="/);
  // no italics on sans-serif type
  assert.doesNotMatch(mail.html, /italic|<em>|<i>/i);
  assert.throws(() => signinMail({ link, code: "12345" }));
});

test("the sign-in mail's logo is in the site and small enough for a mail", () => {
  const png = fs.readFileSync(
    new URL("../../public/mail/logo.png", import.meta.url),
  );
  assert.ok(png.length < 80_000, `public/mail/logo.png is ${png.length} bytes`);
  // 640 by 320, drawn at 320 by 160
  assert.equal(png.readUInt32BE(16), 640);
  assert.equal(png.readUInt32BE(20), 320);
});

test("the function URL's cookies and the viewer's address", () => {
  const req = fromEvent({
    requestContext: { http: { method: "GET", sourceIp: "130.176.1.1" } },
    rawPath: "/api/account",
    headers: { "X-Forwarded-For": "6.6.6.6, 198.51.100.23, 130.176.1.1" },
    cookies: ["a=b", "__Host-tw_session=x.y"],
  });
  assert.equal(req.headers.cookie, "a=b; __Host-tw_session=x.y");
  // the viewer's own first entry is not believed
  assert.equal(req.ip, "198.51.100.23");
  assert.equal(
    viewerIp({ "cloudfront-viewer-address": "2001:db8::1:443" }),
    "2001:db8::1",
  );
  assert.equal(
    viewerIp({ "cloudfront-viewer-address": "198.51.100.9:5000" }),
    "198.51.100.9",
  );
  assert.equal(viewerIp({}, "192.0.2.1"), "192.0.2.1");
  const out = toResult({
    status: 200,
    headers: {
      "content-type": "application/json",
      "set-cookie": "k=v; Path=/",
    },
    body: "{}",
  });
  assert.deepEqual(out.cookies, ["k=v; Path=/"]);
  assert.equal(out.headers["set-cookie"], undefined);
  assert.equal(
    toResult({ status: 204, headers: {}, body: "" }).cookies,
    undefined,
  );
});

test("the outside services, over a fake fetch: Turnstile, Buttondown, Open-Meteo", async () => {
  const calls = [];
  const fetch =
    (answers) =>
    async (url, init = {}) => {
      calls.push({ url: String(url), init });
      const [status, body] = answers.shift();
      return { ok: status < 300, status, json: async () => body };
    };
  const keys = async () => ({
    TURNSTILE_SECRET_KEY: "ts-key",
    BUTTONDOWN_API_KEY: "bd-key",
  });

  const ts = turnstileVerifier({
    fetch: fetch([
      [200, { success: true }],
      [200, { success: false }],
      [500, {}],
    ]),
    keys,
  });
  assert.equal(await ts("tok", "198.51.100.1"), "pass");
  assert.equal(await ts("tok"), "fail");
  await assert.rejects(ts("tok"));
  assert.match(
    calls[0].url,
    /challenges\.cloudflare\.com\/turnstile\/v0\/siteverify$/,
  );
  assert.equal(calls[0].init.body.get("secret"), "ts-key");
  assert.equal(calls[0].init.body.get("remoteip"), "198.51.100.1");
  await assert.rejects(
    turnstileVerifier({ fetch, keys: async () => null })("tok"),
  );

  calls.length = 0;
  const bd = buttondownList({
    fetch: fetch([
      [201, {}],
      [400, {}],
      [200, {}],
      [200, {}],
      [404, {}],
      [500, {}],
    ]),
    keys,
  });
  assert.deepEqual(await bd.subscribe(EMAIL), { created: true });
  // already there: subscribed again, and not this call's
  assert.deepEqual(await bd.subscribe(EMAIL), { created: false });
  await bd.unsubscribe(EMAIL);
  await bd.remove(EMAIL); // gone already is fine
  await assert.rejects(bd.remove(EMAIL));
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Token bd-key");
  assert.deepEqual(JSON.parse(calls[0].init.body), { email_address: EMAIL });
  assert.equal(calls[2].init.method, "PATCH");
  assert.match(calls[2].url, /subscribers\/player%40example\.com$/);
  assert.deepEqual(JSON.parse(calls[3].init.body), { type: "unsubscribed" });
  assert.equal(calls[4].init.method, "DELETE");

  calls.length = 0;
  const geo = openMeteoPlaces({
    fetch: fetch([
      [
        200,
        {
          results: [
            {
              name: "Visby",
              admin1: "Gotland",
              country: "Sweden",
              latitude: 57.64,
              longitude: 18.29,
            },
          ],
        },
      ],
      [200, {}],
    ]),
  });
  assert.deepEqual(await geo("Vis", 8), [
    {
      name: "Visby",
      region: "Gotland",
      country: "Sweden",
      lat: 57.64,
      lon: 18.29,
    },
  ]);
  assert.deepEqual(await geo("Zzz"), []);
  const u = new URL(calls[0].url);
  assert.equal(u.host, "geocoding-api.open-meteo.com");
  assert.equal(u.searchParams.get("name"), "Vis");
  assert.equal(u.searchParams.get("count"), "8");
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: a card without a city: saved, signed, taken by the pitch, near me asks for a point`, async () => {
    // the city is optional (Throwing Wood 2.1.2, the profile's "city optional")
    const s = setup({ kind });
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    const put = (body) => s.call("PUT", "/account/card", { cookie, body });
    for (const city of [undefined, null, ""]) {
      const r = await put({ name: NAME, king: "snow", city });
      assert.equal(r.status, 200, String(city));
      assert.equal(r.json.account.card.city, null);
    }
    // a city given must still be the search's
    assert.equal(
      (await put({ name: NAME, king: "snow", city: { name: "My House" } })).json
        .error,
      "bad-city",
    );
    // the token carries neither country nor city, and the pitch takes it
    const ok = await s.call("POST", "/account/card-token", { cookie });
    assert.equal(ok.status, 200);
    const read = readCard(ok.json.card, CARD_KEY, T0);
    assert.deepEqual(read.card, {
      acct: id,
      name: NAME,
      king: "snow",
      country: null,
      city: null,
      iat: T0 / 1000,
      exp: T0 / 1000 + CARD.ttl,
      t: res.json.account.tag, // the player's tag (API.md "Tags")
      d: read.card.d, // the device (API.md "The device in use")
      u: 0, // the account's move number: nobody has held it yet (an app's call)
    });
    assert.match(read.card.d, /^[0-9a-f]{16}$/);
    const payload = JSON.parse(
      Buffer.from(ok.json.card.split(".")[1], "base64url").toString(),
    );
    assert.equal("country" in payload, false);
    assert.equal("city" in payload, false);
    const h = new Harness({
      options: { cardKey: CARD_KEY, cardCity: true },
      now: T0,
    });
    const j = h.join("a", "anna", { rev: 3, card: ok.json.card });
    assert.deepEqual(j.card, { taken: true });
    assert.deepEqual(j.members[0].card, {
      name: NAME,
      king: "snow",
      tag: res.json.account.tag,
      signedIn: true,
    });
    // pitches near me without a point: the signed-in card has no city to stand in
    const near = await s.call("GET", "/pitches/near", { cookie });
    assert.equal(near.json?.error, "bad-place");
    // and a city can be added again later
    const back = await put({ name: NAME, king: "snow", city: CITY });
    assert.deepEqual(back.json.account.card.city, CITY);
  });

for (const kind of ["memory", "dynamo"])
  test(`${kind}: game modes: the flag, the account's answer and the card`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "mars", city: CITY },
    });
    const account = () => s.call("GET", "/account", { cookie });
    const card = async () => {
      const r = await s.call("POST", "/account/card-token", { cookie });
      return readCard(r.json.card, CARD_KEY, T0).card;
    };
    // no flag: the answer and the card say nothing about modes
    const before = await account();
    const plain = await card();
    assert.equal("modes" in before.json.account, false);
    assert.equal("m" in plain, false);
    assert.deepEqual(await listModes(s.store), []);
    // and nobody sets one through the api
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "mars", city: CITY, modes: ["baseball"] },
    });
    assert.equal((await account()).body, before.body);

    // granted, in the list's own order, each once; an unknown mode is refused
    assert.equal((await setModes(s.store, id, ["cricket"])).ok, false);
    assert.deepEqual(await grantModes(s.store, id, ["power"], { now: s.now }), {
      ok: true,
      before: [],
      after: ["power"],
    });
    await grantModes(s.store, id, ["baseball", "power"], { now: s.now });
    assert.deepEqual((await account()).json.account.modes, [
      "baseball",
      "power",
    ]);
    assert.deepEqual((await card()).m, ["baseball", "power"]);
    assert.deepEqual(await listModes(s.store), [
      { id, modes: ["baseball", "power"] },
    ]);

    // one taken away, then all: the card is what it was, and the answer names only what
    // was taken away
    await revokeModes(s.store, id, ["baseball"], { now: s.now });
    assert.deepEqual(await readModes(s.store, id), ["power"]);
    await revokeModes(s.store, id, null, { now: s.now });
    const { modesEnded, turnNotices, ...rest } = (await account()).json.account;
    assert.deepEqual(rest, before.json.account);
    assert.deepEqual([modesEnded, turnNotices], [["baseball", "power"], true]);
    assert.deepEqual(await card(), plain);
    assert.deepEqual(await listModes(s.store), []);

    // given again it is no longer one taken away
    await grantModes(s.store, id, ["baseball"], { now: s.now });
    const again = (await account()).json.account;
    assert.deepEqual(
      [again.modes, again.modesEnded],
      [["baseball"], ["power"]],
    );

    // a deleted account leaves no flag and takes none
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 204);
    assert.deepEqual(await s.store.query("modes"), []);
    assert.equal((await grantModes(s.store, id, ["power"])).ok, false);
  });

for (const kind of ["memory", "dynamo"])
  test(`${kind}: engines on trial: the operator gives them, the account says so`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    const account = async () =>
      (await s.call("GET", "/account", { cookie })).json.account;
    const before = await account();
    assert.equal("engines" in before, false);
    // nobody sets one through the api
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "mars", city: CITY, engines: ["4.4"] },
    });
    assert.equal("engines" in (await account()), false);

    for (const wrong of [["4.4.0"], ["four"], [4.4], "4.4"])
      assert.equal((await setEngines(s.store, id, wrong)).ok, false);
    assert.deepEqual(
      await setEngines(s.store, id, ["4.4", "4.10", "4.4"], { now: s.now }),
      { ok: true, before: [], after: ["4.10", "4.4"] },
    );
    assert.deepEqual((await account()).engines, ["4.10", "4.4"]);
    assert.deepEqual(await listEngines(s.store), [
      { id, engines: ["4.10", "4.4"] },
    ]);
    await setEngines(s.store, id, [], { now: s.now });
    assert.equal("engines" in (await account()), false);
    assert.deepEqual(await s.store.query("engines"), []);

    // a deleted account leaves none and takes none
    await setEngines(s.store, id, ["4.4"], { now: s.now });
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 204);
    assert.deepEqual(await s.store.query("engines"), []);
    assert.equal((await setEngines(s.store, id, ["4.4"])).ok, false);
  });

for (const kind of ["memory", "dynamo"])
  test(`${kind}: the card token: signed, an hour, what the pitch reads`, async () => {
    const s = setup({ kind });
    const token = (cookie) => s.call("POST", "/account/card-token", { cookie });
    assert.equal((await token()).status, 401);
    const { cookie, res } = await s.signIn();
    const id = res.json.account.id;
    // no card yet
    const none = await token(cookie);
    assert.equal(none.status, 409);
    assert.equal(none.json.error, "no-card");
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "mars", city: CITY },
    });
    const ok = await token(cookie);
    assert.equal(ok.status, 200);
    assert.deepEqual(Object.keys(ok.json).sort(), ["card", "expires"]);
    assert.equal(ok.json.expires, T0 + CARD.ttl * 1000);
    assert.match(ok.json.card, /^tw1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const read = readCard(ok.json.card, CARD_KEY, T0);
    assert.deepEqual(read.card, {
      acct: id,
      name: NAME,
      king: "mars",
      country: CITY.country,
      city: { name: CITY.name, region: CITY.region },
      iat: T0 / 1000,
      exp: T0 / 1000 + CARD.ttl,
      t: res.json.account.tag, // the player's tag (API.md "Tags")
      d: read.card.d, // the device (API.md "The device in use")
      u: 0, // the account's move number: nobody has held it yet (an app's call)
    });
    assert.match(read.card.d, /^[0-9a-f]{16}$/);
    assert.equal(
      readCard(ok.json.card, CARD_KEY, ok.json.expires).why,
      "expired",
    );
    assert.equal(readCard(ok.json.card, "another key", T0).why, "invalid");
    // the pitch takes it: its core, with the same key
    const h = new Harness({ options: { cardKey: CARD_KEY }, now: T0 });
    const j = h.join("a", "anna", { rev: 3, card: ok.json.card });
    assert.deepEqual(j.card, { taken: true });
    assert.deepEqual(j.members[0].card, {
      name: NAME,
      king: "mars",
      country: CITY.country,
      tag: res.json.account.tag,
      signedIn: true,
    });
    // GET is not the method
    assert.equal(
      (await s.call("GET", "/account/card-token", { cookie })).status,
      405,
    );
  });

test("the card token without a key is 503, and a key that fails to read too", async () => {
  for (const cardKey of [
    async () => null,
    async () => {
      throw new Error("Secrets Manager said no");
    },
  ]) {
    const s = setup({ cardKey });
    const { cookie } = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "mars", city: CITY },
    });
    const r = await s.call("POST", "/account/card-token", { cookie });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, "unavailable");
  }
});

test("accountsFromEnv reads the card key from CARD_KEY_ARN, else none", async () => {
  const env = { ACCOUNTS_TABLE: "accounts", MAIL_FROM: "x" };
  const none = accountsFromEnv(env, {
    client: {},
    read: () => async () => "k",
  });
  assert.equal(await none.cardKey(), null);
  const asked = [];
  const some = accountsFromEnv(
    { ...env, CARD_KEY_ARN: "arn:card" },
    {
      client: {},
      read: (id) => {
        asked.push(id);
        return async () => "the-card-key";
      },
    },
  );
  assert.equal(await some.cardKey(), "the-card-key");
  assert.ok(asked.includes("arn:card"));
});

// Signing in a TV (API.md "Signing in a TV"): a code on the TV, confirmed by a signed-in
// phone, then the TV's own session, once.
for (const kind of ["memory", "dynamo"])
  test(`${kind}: a TV signs in by a code a phone confirms`, async () => {
    const s = setup({ kind });
    const { cookie } = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "neon", city: CITY },
    });
    const tv = await s.call("POST", "/account/tv", { app: true });
    assert.equal(tv.status, 201);
    const { code, poll, expires, every } = tv.json;
    assert.match(code, /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
    assert.equal(expires, T0 + 10 * 60 * 1000);
    assert.equal(every, 5);
    // nothing kept holds the code or the secret
    const rows = JSON.stringify([...(s.store.items?.values() ?? [])]);
    assert.ok(!rows.includes(code) && !rows.includes(poll));
    // waiting, until the phone confirms
    const ask = (body) =>
      s.call("POST", "/account/tv/poll", { app: true, body });
    assert.deepEqual((await ask({ code, poll })).json, { waiting: true });
    // a wrong secret is no code at all
    assert.equal(
      (await ask({ code, poll: "A".repeat(43) })).json.error,
      "expired",
    );
    // signed out, the phone confirms nothing
    const out = await s.call("POST", "/account/tv/confirm", {
      body: { code },
    });
    assert.equal(out.status, 401);
    // the code as someone types it: lower case, a dash
    const yes = await s.call("POST", "/account/tv/confirm", {
      cookie,
      body: { code: `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}` },
    });
    assert.equal(yes.status, 200);
    assert.deepEqual(yes.json, { confirmed: true });
    // a second confirm (another account, or again) finds it taken
    const again = await s.call("POST", "/account/tv/confirm", {
      cookie,
      body: { code },
    });
    assert.equal(again.json.error, "expired");
    const got = await ask({ code, poll });
    assert.equal(got.status, 200);
    assert.equal(got.json.account.card.name, NAME);
    assert.equal(got.json.made, false);
    const tvCookie = s.cookieOf(got);
    assert.notEqual(tvCookie, cookie);
    // a TV's sign-in is apart from one sign-in at a time: the phone stays signed in
    assert.equal((await s.call("GET", "/account", { cookie })).status, 200);
    assert.equal(
      (await s.call("GET", "/account", { cookie: tvCookie, app: true })).json
        .account.id,
      got.json.account.id,
    );
    // once: the code is gone
    assert.equal((await ask({ code, poll })).json.error, "expired");
    // sign out everywhere ends the TV's too
    await s.call("POST", "/account/signout", {
      cookie,
      body: { everywhere: true },
    });
    assert.equal(
      (await s.call("GET", "/account", { cookie: tvCookie, app: true })).status,
      401,
    );
    assert.deepEqual(
      product(s.lines, "account-device").map((l) => [l.step, l.outcome]),
      [
        ["start", "ok"],
        ["confirm", "ok"],
        ["confirm", "expired"],
        ["signed-in", "ok"],
      ],
    );
  });

// Kubb: Pitchside's own session slot (API.md "The session"): a sign-in that says
// `app: "pitchside"` ends only an earlier Pitchside one, and leaves the others.
for (const kind of ["memory", "dynamo"])
  test(`${kind}: Pitchside signs in beside the phone, in its own slot`, async () => {
    // more sign-in mails to the one address than an hour allows
    const s = setup({
      kind,
      limits: { ...ACCOUNT_LIMITS, linksPerAddressHour: 20 },
    });
    // the app: no Origin, no Turnstile
    async function pitchside() {
      assert.equal((await s.start({}, { app: true })).status, 202);
      const res = await s.call("POST", "/account/verify", {
        app: true,
        body: { email: EMAIL, code: s.lastMail().code, app: "pitchside" },
      });
      assert.equal(res.status, 200, res.body);
      return s.cookieOf(res);
    }
    const ok = async (cookie) =>
      (await s.call("GET", "/account", { cookie, app: true })).status;
    const phone = (await s.signIn()).cookie;
    const ps = await pitchside();
    // a Pitchside sign-in leaves the phone's
    assert.equal(await ok(phone), 200);
    assert.equal(await ok(ps), 200);
    const row = await s.store.get(
      `acct#${(await s.call("GET", "/account", { cookie: ps })).json.account.id}`,
      "active",
    );
    // a phone's session is one of many (`multi`), and takes no slot
    assert.ok(row.pitchside && !row.primary);
    // a phone's sign-in leaves Pitchside's, and the earlier phone's (Jamie, 2026-12-19)
    const phone2 = (await s.signIn()).cookie;
    assert.equal(await ok(phone), 200);
    assert.equal(await ok(phone2), 200);
    assert.equal(await ok(ps), 200);
    // a second Pitchside sign-in ends only the first
    const ps2 = await pitchside();
    assert.equal(await ok(ps), 401);
    assert.equal(await ok(ps2), 200);
    assert.equal(await ok(phone2), 200);
    // the export lists the three live sessions
    const out = await s.call("GET", "/account/export", { cookie: phone2 });
    assert.equal(out.json.sessions.length, 3);
    // sign out everywhere, from the phone, ends Pitchside's too
    await s.call("POST", "/account/signout", {
      cookie: phone2,
      body: { everywhere: true },
    });
    assert.equal(await ok(ps2), 401);
    assert.equal(await ok(phone), 401);
    // neither the export nor the deletion is Pitchside's; the deletion ends it all
    const ps3 = await pitchside();
    const phone3 = (await s.signIn()).cookie;
    for (const [method, path] of [
      ["GET", "/account/export"],
      ["DELETE", "/account"],
    ]) {
      const no = await s.call(method, path, { cookie: ps3, app: true });
      assert.deepEqual([no.status, no.json.error], [403, "other-device"]);
      assert.equal(no.headers["set-cookie"], undefined);
    }
    assert.equal(await ok(ps3), 200);
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: phone3 })).status,
      204,
    );
    assert.equal(await ok(phone3), 401);
    assert.equal(await ok(ps3), 401);
  });

test("a verify with any other `app` is refused, and spends nothing", async () => {
  const s = setup();
  assert.equal((await s.start()).status, 202);
  const { token } = s.lastMail();
  for (const app of ["tv", "PITCHSIDE", true, 1, null]) {
    const res = await s.call("POST", "/account/verify", {
      body: { token, app },
    });
    assert.equal(res.status, 400, String(app));
    assert.equal(res.json.error, "bad-message");
  }
  // the link is still good
  const res = await s.call("POST", "/account/verify", { body: { token } });
  assert.equal(res.status, 200);
  // a normal sign-in's session has no slot of its own but the primary one
  const row = await s.store.get(`acct#${res.json.account.id}`, "active");
  assert.equal(row?.pitchside ?? null, null);
});

test("a TV's code lasts ten minutes, and the limits hold", async () => {
  const s = setup();
  const { cookie } = await s.signIn();
  const tv = await s.call("POST", "/account/tv", { app: true });
  s.advance(10 * 60 * 1000 + 1000);
  const late = await s.call("POST", "/account/tv/confirm", {
    cookie,
    body: { code: tv.json.code },
  });
  assert.equal(late.status, 404);
  assert.equal(late.json.error, "expired");
  // ten codes an hour from one network
  for (let i = 0; i < 10; i++)
    assert.equal(
      (await s.call("POST", "/account/tv", { app: true, ip: "10.9.9.9" }))
        .status,
      201,
    );
  assert.equal(
    (await s.call("POST", "/account/tv", { app: true, ip: "10.9.9.8" })).json
      .error,
    "slow-down",
  );
  // ten tries an hour for one account: guessing is no way in
  for (let i = 0; i < 9; i++)
    assert.equal(
      (
        await s.call("POST", "/account/tv/confirm", {
          cookie,
          body: { code: "ZZZZZZZZ" },
        })
      ).json.error,
      "expired",
    );
  assert.equal(
    (
      await s.call("POST", "/account/tv/confirm", {
        cookie,
        body: { code: "ZZZZZZZZ" },
      })
    ).json.error,
    "slow-down",
  );
  // not a code at all
  assert.equal(
    (
      await s.call("POST", "/account/tv/poll", {
        app: true,
        body: { code: "nope", poll: "x" },
      })
    ).json.error,
    "expired",
  );
});

for (const kind of ["memory", "dynamo"])
  test(`${kind}: an interrupted deletion can finish with its original session`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn(EMAIL);
    const atomic = s.store.atomic.bind(s.store);
    let failed = false;
    s.store.atomic = async (ops) => {
      if (
        !failed &&
        ops.some((op) => op.remove && op.pk.startsWith("email#"))
      ) {
        failed = true;
        throw Error("interrupted");
      }
      return atomic(ops);
    };
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 500);
    assert.ok(failed);
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 204);
    assert.deepEqual(await s.store.query("acct#" + res.json.account.id), []);
  });

for (const kind of ["memory", "dynamo"])
  test(`${kind}: a verified login after a lost deletion session starts fresh`, async () => {
    const s = setup({ kind });
    const { cookie, res } = await s.signIn(EMAIL);
    const atomic = s.store.atomic.bind(s.store);
    let failed = false;
    s.store.atomic = async (ops) => {
      if (
        !failed &&
        ops.some((op) => op.remove && op.pk.startsWith("email#"))
      ) {
        failed = true;
        throw Error("interrupted");
      }
      return atomic(ops);
    };
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 500);
    assert.ok(failed);
    assert.equal((await s.call("GET", "/account", { cookie })).status, 401);
    const fresh = await s.signIn(EMAIL);
    assert.equal(fresh.res.status, 200);
    assert.notEqual(fresh.res.json.account.id, res.json.account.id);
    assert.deepEqual(await s.store.query("acct#" + res.json.account.id), []);
  });

test("a signed-in call reads its session, its account and their flags in one round trip", async () => {
  const s = setup();
  const { cookie } = await s.signIn();
  // each read waits a tick; a read started after another has answered is a new round trip
  const get = s.store.get.bind(s.store);
  let answered = 0;
  const waves = new Set();
  s.store.get = async (pk, sk) => {
    waves.add(answered);
    await new Promise((r) => setTimeout(r, 1));
    const out = await get(pk, sk);
    answered++;
    return out;
  };
  const res = await s.call("GET", "/account", { cookie });
  s.store.get = get;
  assert.equal(res.status, 200);
  assert.equal(res.json.account.email, EMAIL);
  assert.equal(
    waves.size,
    1,
    "one round of reads (was four, one after another)",
  );
  // a session that is not this account's active one is still refused
  const other = await s.call("GET", "/account", {
    cookie: cookie.replace(
      /\.[^.]+$/,
      ".AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ),
  });
  assert.equal(other.status, 401);
});

// ---------- the device in use (API.md "The device in use"; Jamie, 2026-12-19) ----------

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: one device in use: the other's acts are refused, its reads are not, USE HERE takes it`, async () => {
    const released = [];
    const s = setup({ kind, release: async (r) => released.push(r) });
    const knows = { [ACTIVE_HEADER]: "1" };
    const a = await s.signIn();
    const b = await s.signIn();
    const id = a.res.json.account.id;
    for (const x of [a, b])
      await s.call("PUT", "/account/card", {
        cookie: x.cookie,
        body: { name: NAME, king: "snow", city: CITY },
      });
    const token = (x, body = {}) =>
      s.call("POST", "/account/card-token", {
        cookie: x.cookie,
        headers: knows,
        body,
      });
    const here = async (x) =>
      (await s.call("GET", "/account", { cookie: x.cookie, headers: knows }))
        .json.here;
    // the first act holds the account
    assert.equal((await token(a, { pitch: "k7mpq2rstw" })).status, 200);
    // a second tab on another pitch: both are told when the account moves (Codex on #556)
    assert.equal((await token(a, { pitch: "m3nq8rstwx" })).status, 200);
    assert.equal(await here(a), true);
    assert.equal(await here(b), false);
    // the other device: refused an act, never a read
    const refused = await token(b);
    assert.equal(refused.status, 409);
    assert.equal(refused.json.error, "active-elsewhere");
    assert.equal(refused.cookie, null, "still signed in");
    assert.equal(
      (await s.call("GET", "/account", { cookie: b.cookie })).status,
      200,
    );
    assert.equal(
      (await s.call("GET", "/account/export", { cookie: b.cookie })).status,
      200,
    );
    // a `pitch` that is not a code
    assert.equal((await token(a, { pitch: "NOPE" })).status, 400);
    // USE HERE: b holds it, and a's pitch is told
    const use = await s.call("POST", "/account/use-here", {
      cookie: b.cookie,
      headers: knows,
    });
    assert.equal(use.status, 200);
    assert.deepEqual(use.json, { here: true });
    const sk = (await s.store.query(`acct#${id}`, "session#")).map((r) => r.sk);
    assert.equal(released.length, 2);
    assert.deepEqual(released.map((r) => r.pitch).sort(), [
      "k7mpq2rstw",
      "m3nq8rstwx",
    ]);
    assert.equal(released[1].d, released[0].d);
    assert.equal(released[0].acct, id);
    assert.ok(sk.map(deviceMark).includes(released[0].d));
    assert.equal(
      readCard((await token(b)).json.card, CARD_KEY, T0).card.d !==
        released[0].d,
      true,
      "b's cards carry b's device",
    );
    assert.equal(await here(b), true);
    assert.equal((await token(a)).status, 409);
    // USE HERE again from a: back, and b had no pitch to tell
    await s.call("POST", "/account/use-here", {
      cookie: a.cookie,
      headers: knows,
    });
    assert.equal(released.length, 2);
    assert.equal((await token(a)).status, 200);
  });

  test(`${kind}: the device in use lets go when it is idle, signs out or ends`, async () => {
    const released = [];
    const s = setup({ kind, release: async (r) => released.push(r) });
    const knows = { [ACTIVE_HEADER]: "1" };
    const a = await s.signIn();
    const b = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: { name: NAME, king: "snow", city: CITY },
    });
    const token = (x, body = {}) =>
      s.call("POST", "/account/card-token", {
        cookie: x.cookie,
        headers: knows,
        body,
      });
    assert.equal((await token(a, { pitch: "k7mpq2rstw" })).status, 200);
    // a card renewed off a pitch is no act on one: it does not keep the account busy
    s.advance((ACCOUNT_LIMITS.useIdle - 60) * 1000);
    assert.equal((await token(a)).status, 200);
    assert.equal((await token(b)).status, 409);
    s.advance(61 * 1000);
    // idle past useIdle: b's act takes it without USE HERE, and a's pitch is told
    assert.equal((await token(b, { pitch: "m3nq8rstwx" })).status, 200);
    assert.equal(released.at(-1).pitch, "k7mpq2rstw");
    assert.equal((await token(a)).status, 409);
    // b signs out: a's next act takes it at once
    await s.call("POST", "/account/signout", { cookie: b.cookie, body: {} });
    assert.equal((await token(a)).status, 200);
    // a third device; the holder's session ends (deleted): taken at once
    const c = await s.signIn();
    const pk = `acct#${a.res.json.account.id}`;
    const holder = (await s.store.get(pk, "active")).use;
    await s.store.del(pk, holder);
    assert.equal((await token(c)).status, 200);
    // sign out everywhere forgets the device in use
    await s.call("POST", "/account/signout", {
      cookie: c.cookie,
      body: { everywhere: true },
    });
    assert.equal((await s.store.get(pk, "active")).use, undefined);
  });

  test(`${kind}: apps from before the rule, a TV and Pitchside are never refused and never hold it`, async () => {
    const s = setup({
      kind,
      limits: { ...ACCOUNT_LIMITS, linksPerAddressHour: 20 },
    });
    const knows = { [ACTIVE_HEADER]: "1" };
    const a = await s.signIn();
    const old = await s.signIn();
    await s.call("PUT", "/account/card", {
      cookie: a.cookie,
      body: { name: NAME, king: "snow", city: CITY },
    });
    assert.equal(
      (
        await s.call("POST", "/account/card-token", {
          cookie: a.cookie,
          headers: knows,
        })
      ).status,
      200,
    );
    // a 3.2 app (no header): its card is made, and a keeps the account
    const o = await s.call("POST", "/account/card-token", {
      cookie: old.cookie,
      app: true,
    });
    assert.equal(o.status, 200);
    assert.equal(
      (await s.call("GET", "/account", { cookie: a.cookie })).json.here,
      true,
    );
    // Pitchside's session, even saying it knows: apart
    assert.equal((await s.start({}, { app: true })).status, 202);
    const ps = await s.call("POST", "/account/verify", {
      app: true,
      body: { email: EMAIL, code: s.lastMail().code, app: "pitchside" },
    });
    const pc = s.cookieOf(ps);
    const p = await s.call("POST", "/account/card-token", {
      cookie: pc,
      app: true,
      headers: knows,
    });
    assert.equal(p.status, 200);
    assert.equal(
      (await s.call("GET", "/account", { cookie: pc, app: true })).json.here,
      true,
    );
    assert.equal(
      (await s.call("GET", "/account", { cookie: a.cookie })).json.here,
      true,
    );
  });
}

test("Steam link is explicit, gated and single-owner under concurrent email sessions", async () => {
  const make = () => setup({ verifySteam: async () => "76561190000000001" });
  const s = make();
  const a = await s.signIn(),
    b = await s.signIn("second@example.com");
  const bind = (who, ticket, account = who.res.json.account.id) =>
    s.call("POST", "/account/steam/link", {
      app: true,
      cookie: who.cookie,
      body: { ticket: ticket.repeat(32), account },
    });
  assert.equal((await bind(a, "a", b.res.json.account.id)).status, 403);
  const res = await Promise.all([bind(a, "b"), bind(b, "c")]);
  assert.deepEqual(res.map((x) => x.status).sort(), [200, 409]);
  const winner = res[0].status === 200 ? a : b;
  const ticket = "d".repeat(32);
  const login = await s.call("POST", "/account/steam", {
    app: true,
    body: { ticket },
  });
  assert.equal(login.json.account.id, winner.res.json.account.id);
  assert.equal(
    (await s.call("POST", "/account/steam", { body: { ticket } })).status,
    503,
  );
  assert.equal(
    (
      await setup().call("POST", "/account/steam", {
        app: true,
        body: { ticket },
      })
    ).status,
    503,
  );
  assert.ok(!JSON.stringify(s.lines).includes("7656119"));
});

for (const kind of ["memory", "dynamo"]) {
  for (const via of ["link", "code"])
    test(`${kind}: existing by ${via} only creates after a separate, one-use choice`, async () => {
      const s = setup({ kind });
      const email = "relay@privaterelay.appleid.com";
      const started = await s.start({
        email,
        intent: "existing",
        newsletter: true,
      });
      assert.deepEqual(started.json, { sent: true });
      const { token, code } = s.lastMail();
      const body = via === "link" ? { token } : { email, code };
      const check = () => s.call("POST", "/account/verify", { body });
      const pending = await check();
      assert.equal(pending.status, 409);
      assert.equal(pending.json.error, "no-player");
      assert.equal(pending.cookie, null);
      const { proof } = pending.json;
      assert.match(proof, /^[A-Za-z0-9_-]{43}$/);
      assert.deepEqual(s.list.calls, []);
      assert.equal(product(s.lines, "account-verify").length, 0);
      assert.equal((await check()).json.error, "expired");
      assert.equal(
        (await s.call("GET", "/account/link", { query: "t=" + token })).status,
        404,
      );
      const create = (address = email, value = proof) =>
        s.call("POST", "/account/create", {
          body: { email: address, proof: value, newsletter: false },
        });
      assert.equal((await create(EMAIL)).json.error, "expired");
      assert.equal((await create(email, token)).json.error, "expired");
      const results = await Promise.all([create(), create()]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 404]);
      const made = results.find((r) => r.status === 200);
      assert.equal(made.json.made, true);
      assert.ok(made.cookie);
      assert.equal(made.json.account.email, email);
      assert.equal(made.json.account.newsletter, true);
      assert.deepEqual(s.list.calls, [["subscribe", email]]);
      assert.equal(
        product(s.lines, "account-verify").filter((l) => l.created).length,
        1,
      );
      assert.ok(!JSON.stringify(s.lines).includes(proof));
      assert.equal((await create()).json.error, "expired");
      await s.start({ email, intent: "existing" });
      const again = await s.call("POST", "/account/verify", {
        body: { email, code: s.lastMail().code, intent: "existing" },
      });
      assert.deepEqual(again.json, { account: made.json.account, made: false });
    });

  test(`${kind}: a pending creation expires, is replaced by a new mail and never signs into a competing account`, async () => {
    const s = setup({ kind });
    assert.equal((await s.start({ intent: "missing" })).status, 400);
    const ask = async () => {
      await s.start({ intent: "existing" });
      const response = await s.call("POST", "/account/verify", {
        body: { token: s.lastMail().token },
      });
      assert.equal(response.json.error, "no-player");
      return response.json.proof;
    };
    const create = (proof) =>
      s.call("POST", "/account/create", { body: { email: EMAIL, proof } });
    const first = await ask();
    s.advance(ACCOUNT_LIMITS.loginTtl * 1000);
    assert.equal((await create(first)).json.error, "expired");
    const second = await ask();
    await s.start();
    assert.equal((await create(second)).json.error, "expired");
    const body = { email: EMAIL, code: s.lastMail().code };
    assert.equal(
      (
        await s.call("POST", "/account/verify", {
          body: { ...body, intent: "existing" },
        })
      ).json.error,
      "expired",
    );
    const legacy = await s.call("POST", "/account/verify", { body });
    assert.equal(legacy.json.made, true);
    assert.equal((await create(second)).cookie, null);
    assert.equal(
      (await s.signIn()).res.json.account.id,
      legacy.json.account.id,
    );
  });

  test(`${kind}: a Steam player is found by the verified relay address without making a second player`, async () => {
    const s = setup({ kind, verifySteam: async () => "76561190000000001" });
    const email = "relay@privaterelay.appleid.com";
    const { cookie, res } = await s.signIn(email);
    const id = res.json.account.id;
    const linked = await s.call("POST", "/account/steam/link", {
      app: true,
      cookie,
      body: { account: id, ticket: "aa".repeat(32) },
    });
    assert.equal(linked.status, 200);
    await s.start({ intent: "existing" });
    const unknown = await s.call("POST", "/account/verify", {
      body: { token: s.lastMail().token, create: true },
    });
    assert.equal(unknown.json.error, "no-player");
    assert.equal(unknown.cookie, null);
    await s.start({ email, intent: "existing" });
    const back = await s.call("POST", "/account/verify", {
      body: { token: s.lastMail().token },
    });
    const steam = await s.call("POST", "/account/steam", {
      app: true,
      body: { ticket: "bb".repeat(32) },
    });
    for (const login of [back, steam]) {
      assert.equal(login.json.account.id, id);
      assert.equal(login.json.made, false);
    }
    assert.equal(
      product(s.lines, "account-verify").filter((l) => l.created).length,
      1,
    );
  });
}

test("waiting to create a player cannot extend fresh email proof for linking", async () => {
  const s = setup({ verifySteam: async () => "76561190000000001" });
  await s.start({ intent: "existing" });
  const { proof } = (
    await s.call("POST", "/account/verify", {
      body: { token: s.lastMail().token },
    })
  ).json;
  s.advance(600000);
  const made = await s.call("POST", "/account/create", {
    body: { email: EMAIL, proof },
  });
  assert.equal(made.status, 200);
  const link = await s.call("POST", "/account/steam/link", {
    app: true,
    cookie: s.cookieOf(made),
    body: { account: made.json.account.id, ticket: "aa".repeat(32) },
  });
  assert.equal(link.json.error, "email-required");
});

// Simulated outputs of a future server verifier. No HTTP route takes these.
function identityFixture(kind) {
  const s = setup({ kind, verifySteam: async () => "76561190000000001" });
  const settled = [];
  const { apple, linkProof, proofChecks } = createAccounts({
    store: s.store,
    now: s.now,
    names: NAMES,
    badges: { settle: async (id) => settled.push(id) },
  });
  const proof = (cookie, id, action = "apple-link") =>
    linkProof({ headers: { cookie } }, id, action);
  const verified = {
    issuer: "https://appleid.apple.com",
    subject: "simulated-apple-player",
    verifiedAt: s.now() / 1000,
    verifiedEmail: "relay@privaterelay.appleid.com",
  };
  return { ...s, apple, proof, proofChecks, verified, settled };
}

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: email, Apple and Steam reach the same player and delete together`, async () => {
    const s = identityFixture(kind);
    const { apple, verified } = s;
    const { res, cookie } = await s.signIn(EMAIL, { newsletter: true });
    const { id, tag } = res.json.account;
    const save = await s.call("PUT", "/account/card", {
      cookie,
      body: { name: NAME, king: "day", city: null },
    });
    assert.equal(save.status, 200);
    assert.equal(
      await apple.signIn({ ...verified, verifiedEmail: EMAIL }),
      null,
    );
    const authorization = await s.proof(cookie, id);
    const retries = await Promise.all([
      apple.link(authorization, verified),
      apple.link(authorization, verified),
    ]);
    assert.deepEqual(
      retries.map((r) => r.status),
      [200, 200],
    );
    await assert.rejects(
      apple.link(authorization, {
        ...verified,
        subject: "another-apple-player",
      }),
      { status: 409 },
    );
    const link = await s.call("POST", "/account/steam/link", {
      cookie,
      app: true,
      body: { ticket: "aa".repeat(32), account: id },
    });
    assert.equal(link.status, 200);
    const byApple = await apple.signIn({
      ...verified,
      verifiedEmail: undefined,
    });
    const bySteam = await s.call("POST", "/account/steam", {
      app: true,
      body: { ticket: "bb".repeat(32) },
    });
    const byEmail = await s.signIn();
    for (const login of [
      JSON.parse(byApple.body),
      bySteam.json,
      byEmail.res.json,
    ]) {
      assert.deepEqual(login, {
        account: { ...save.json.account, linked: ["apple", "steam"] },
        made: false,
      });
      assert.equal(login.account.tag, tag);
      assert.equal(login.account.email, EMAIL);
      assert.equal(login.account.newsletter, true);
    }
    assert.deepEqual(s.settled, []);
    assert.deepEqual(s.list.calls, [["subscribe", EMAIL]]);
    const data = await s.call("GET", "/account/export", { cookie });
    assert.equal(data.json.appleLinked, true);
    assert.equal(data.json.steamLinked, true);
    const rows = await s.store.query("acct#" + id);
    const digest = rows.find((r) => r.sk === "apple").identity;
    assert.deepEqual(
      rows
        .filter((r) => r.sk.startsWith("session#"))
        .map((r) => r.method)
        .sort(),
      ["apple", "email", "email", "steam"],
    );
    for (const value of [
      verified.subject,
      verified.verifiedEmail,
      digest,
      "76561190000000001",
    ])
      assert.ok(
        !(data.body + byApple.body + JSON.stringify(s.lines)).includes(value),
      );
    assert.ok(!JSON.stringify(rows).includes(verified.subject));
    await assert.rejects(s.proof(s.cookieOf(bySteam), id, "steam-approve"), {
      status: 403,
    });
    assert.equal((await s.call("DELETE", "/account", { cookie })).status, 204);
    assert.equal(await apple.signIn(verified), null);
    const gone = await s.call("POST", "/account/steam", {
      app: true,
      body: { ticket: "cc".repeat(32) },
    });
    assert.equal(gone.json.error, "steam-unlinked");
    await assert.rejects(apple.link(authorization, verified), { status: 409 });
    assert.equal(await apple.signIn(verified), null);
  });

  test(`${kind}: Apple creation reserves the email, player and both links exactly once`, async () => {
    const s = identityFixture(kind);
    const { apple, verified } = s;
    await assert.rejects(
      apple.create({ ...verified, verifiedEmail: undefined }),
      { status: 403 },
    );
    await assert.rejects(apple.create({ ...verified, issuer: "other" }), {
      status: 401,
    });
    await assert.rejects(apple.create({ ...verified, subject: "" }), {
      status: 401,
    });
    const attempts = await Promise.allSettled([
      apple.create(verified),
      apple.create({ ...verified, subject: "different" }),
    ]);
    assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
    assert.equal(
      attempts.find((a) => a.status === "rejected").reason.code,
      "email-linked",
    );
    const created = JSON.parse(
      attempts.find((a) => a.status === "fulfilled").value.body,
    );
    const { id, tag, email, card } = created.account;
    assert.equal(created.made, true);
    assert.ok(tag);
    assert.equal(email, verified.verifiedEmail);
    assert.equal(card, null);
    assert.deepEqual(created.account.linked, ["apple"]);
    assert.equal(created.account.newsletter, false);
    const loser =
      attempts[0].status === "fulfilled"
        ? { ...verified, subject: "different" }
        : verified;
    assert.equal(await apple.signIn(loser), null);
    const winner =
      loser === verified ? { ...verified, subject: "different" } : verified;
    await assert.rejects(apple.create({ ...winner, verifiedEmail: EMAIL }), {
      status: 409,
    });
    assert.equal((await s.signIn(EMAIL)).res.json.made, true);
    const back = await s.signIn(email);
    assert.deepEqual(back.res.json, { account: created.account, made: false });
    assert.deepEqual(s.settled, [id]);
    assert.deepEqual(s.list.calls, []);
  });

  test(`${kind}: two players compete for Apple, matching email does not grant access`, async () => {
    const s = identityFixture(kind);
    const { apple, verified } = s;
    const users = [
      await s.signIn(verified.verifiedEmail),
      await s.signIn(EMAIL),
    ];
    await assert.rejects(apple.create(verified), { status: 409 });
    assert.equal(await apple.signIn(verified), null);
    const attempts = await Promise.allSettled(
      users.map(async ({ cookie, res }) =>
        apple.link(await s.proof(cookie, res.json.account.id), verified),
      ),
    );
    assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
    assert.equal(
      attempts.find((a) => a.status === "rejected").reason.status,
      409,
    );
    const winner = attempts.findIndex((a) => a.status === "fulfilled");
    const back = await apple.signIn({
      ...verified,
      verifiedEmail: "changed@example.test",
    });
    assert.equal(
      JSON.parse(back.body).account.id,
      users[winner].res.json.account.id,
    );
    const other = await s.call("GET", "/account", {
      cookie: users[1 - winner].cookie,
    });
    assert.deepEqual(other.json.account, users[1 - winner].res.json.account);
  });

  test(`${kind}: only fresh proof for this action and session can authorize linking`, async () => {
    const s = identityFixture(kind);
    const { apple, verified } = s;
    const start = await apple.create(verified);
    const { id } = JSON.parse(start.body).account;
    const cookie = start.headers["set-cookie"].split(";")[0];
    await assert.rejects(s.proof(cookie, id, "steam-link"), { status: 403 });
    await assert.rejects(s.proof(cookie, id, "apple-link"), { status: 403 });
    await assert.rejects(s.proof(cookie, "other", "steam-approve"), {
      status: 403,
    });
    const auth = await s.proof(cookie, id, "steam-approve");
    const valid = () => s.store.atomic(s.proofChecks(auth, "steam-approve"));
    assert.equal(await valid(), true);
    assert.throws(() => s.proofChecks(auth, "steam-link"), { status: 403 });
    await assert.rejects(apple.link(auth, verified), { status: 403 });
    const binding = await s.store.take("acct#" + id, "apple");
    assert.equal(await valid(), false);
    // An unbound provider now invalidates its session altogether.
    await assert.rejects(s.proof(cookie, id, "steam-approve"), { status: 401 });
    await s.store.put(binding);
    const email = await s.signIn(verified.verifiedEmail);
    const emailProof = await s.proof(email.cookie, id);
    await s.call("POST", "/account/signout", { cookie: email.cookie });
    await assert.rejects(apple.link(emailProof, verified), { status: 409 });
    assert.equal(await valid(), true);
    s.advance(600_000);
    assert.throws(valid, { status: 403 });
    await assert.rejects(s.proof(cookie, id, "steam-approve"), { status: 403 });
    await assert.rejects(apple.signIn(verified), { status: 401 });
  });
}

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: TV, Pitchside and a revoked generation cannot add sign-in methods`, async () => {
    const s = identityFixture(kind);
    const { res, cookie } = await s.signIn();
    const { id } = res.json.account;
    await s.start({}, { app: true });
    const ps = await s.call("POST", "/account/verify", {
      app: true,
      body: { email: EMAIL, code: s.lastMail().code, app: "pitchside" },
    });
    const { code, poll } = (await s.call("POST", "/account/tv", { app: true }))
      .json;
    await s.call("POST", "/account/tv/confirm", { cookie, body: { code } });
    const tv = await s.call("POST", "/account/tv/poll", {
      app: true,
      body: { code, poll },
    });
    for (const secondary of [ps, tv]) {
      assert.equal(secondary.status, 200);
      await assert.rejects(
        s.proof(s.cookieOf(secondary), id, "steam-approve"),
        { status: 403 },
      );
    }
    const proof = await s.proof(cookie, id);
    // Sign-out everywhere invalidates the proof even if session cleanup fails.
    const remove = s.store.del;
    s.store.del = async (pk, sk) => {
      if (!sk.startsWith("session#")) return remove(pk, sk);
    };
    await s.call("POST", "/account/signout", {
      cookie,
      body: { everywhere: true },
    });
    assert.ok(await s.store.get("acct#" + id, proof.sk));
    await assert.rejects(s.apple.link(proof, s.verified), { status: 409 });
    assert.equal(await s.apple.signIn(s.verified), null);
    const attempt = await s.call("POST", "/account/apple", {
      body: s.verified,
    });
    assert.equal(attempt.status, 404);
    assert.equal(attempt.cookie, null);
  });
}
