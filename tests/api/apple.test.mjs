// All keys are generated for this process. No requests leave the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import {
  generateKeyPair,
  exportJWK,
  exportPKCS8,
  SignJWT,
  jwtVerify,
} from "jose";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import {
  appleProvider,
  APPLE_ISSUER,
} from "../../backend/api/apple-provider.mjs";
import { ACCOUNT_LIMITS } from "../../backend/api/accounts.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";

const origin = "https://play.throwingwood.com";
const relay = "private@privaterelay.appleid.com";
const regular = "return@example.test";
const native = "test.native",
  web = "test.web";
const signing = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");
const client = await generateKeyPair("ES256", { extractable: true });
const publicKey = {
  ...(await exportJWK(signing.publicKey)),
  kid: "one",
  alg: "RS256",
};
const config = {
  APPLE_APP_ID: native,
  APPLE_WEB_ID: web,
  APPLE_REDIRECT_URI: origin + "/signin/apple/",
  APPLE_TEAM_ID: "team",
  APPLE_KEY_ID: "test",
  APPLE_PRIVATE_KEY: await exportPKCS8(client.privateKey),
  APPLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
};
const flags = {
  appleWeb: true,
  appleSignIn: true,
  appleLink: true,
  appleCreate: true,
  accountRecovery: true,
};
const subject = "only-in-verified-token";
const refresh = "never-a-public-credential";

function setup(kind = "memory", limits = ACCOUNT_LIMITS) {
  let clock = Date.UTC(2026, 11, 20, 12);
  const now = () => clock;
  const time = () => Math.floor(clock / 1000);
  const mails = [],
    logs = [],
    remote = [],
    list = [];
  const fake = fakeDynamo();
  const store =
    kind === "memory"
      ? memoryAccountsStore({ now })
      : dynamoAccountsStore({ client: fake, table: "accounts", now });
  const items = () => JSON.stringify([...(store.items ?? fake.items).values()]);
  const settings = { ...flags };
  const tokens = new Map();
  const options = { unavailable: false };
  async function sign(claims, key = signing.privateKey) {
    return new SignJWT({ iss: APPLE_ISSUER, iat: time(), ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "one" })
      .sign(key);
  }
  const provider = appleProvider({
    now,
    keys: async () => config,
    fetch: async (url, opts) => {
      const u = new URL(url);
      assert.equal(u.origin, APPLE_ISSUER);
      remote.push(u.pathname);
      if (u.pathname === "/auth/keys")
        return Response.json({ keys: [publicKey] });
      const fields = Object.fromEntries(opts.body);
      const { payload } = await jwtVerify(
        fields.client_secret,
        client.publicKey,
        {
          issuer: "team",
          audience: APPLE_ISSUER,
          currentDate: new Date(now()),
        },
      );
      assert.equal(payload.sub, fields.client_id);
      assert.equal(opts.redirect, "error");
      if (options.unavailable) return new Response("", { status: 503 });
      if (u.pathname === "/auth/revoke") {
        assert.equal(fields.token, refresh);
        return new Response(null, { status: 200 });
      }
      assert.equal(u.pathname, "/auth/token");
      assert.equal(
        fields.redirect_uri,
        fields.client_id === web ? config.APPLE_REDIRECT_URI : undefined,
      );
      const token = tokens.get(fields.code);
      if (!token) return new Response("", { status: 400 });
      tokens.delete(fields.code);
      return Response.json({ id_token: token, refresh_token: refresh });
    },
  });
  const api = createApi({
    store: memoryStore({ now }),
    origins: [origin],
    now,
    log: (line) => logs.push(line),
    accounts: {
      store,
      names: NAMES,
      appleService: provider,
      identityFlags: settings,
      limits,
      sendMail: async (mail) => mails.push(mail),
      verifySteam: async (ticket) => {
        await options.onTicket?.();
        return ticket.startsWith("ff")
          ? "76561190000000002"
          : "76561190000000001";
      },
      newsletter: {
        subscribe: async (email) => {
          list.push(["on", email]);
          return { created: true };
        },
        unsubscribe: async (email) => list.push(["off", email]),
        remove: async (email) => list.push(["remove", email]),
      },
    },
  });
  async function call(path, body, cookie, app = false, method = "POST") {
    const res = await api.handle({
      path: "/api/account" + path,
      method,
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
        ...(app ? {} : { origin }),
      },
      query: new URLSearchParams(),
      body: Buffer.from(JSON.stringify(body ?? {})),
      ip: "10.0.0.1",
    });
    return {
      ...res,
      json: res.body ? JSON.parse(res.body) : {},
      cookie: res.headers["set-cookie"]?.split(";")[0],
    };
  }
  const me = (cookie) => call("", null, cookie, false, "GET");
  const remove = (cookie) => call("", null, cookie, false, "DELETE");
  async function emailLogin(email = regular, newsletter = false) {
    assert.equal((await call("/start", { email, newsletter })).status, 202);
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    return call("/verify", { token });
  }
  async function begin({ user, app = false } = {}) {
    const r = await call(
      "/apple/challenge",
      user
        ? { intent: "link", account: user.json.account.id }
        : { intent: "sign-in" },
      user?.cookie,
      app,
    );
    assert.equal(r.status, 200, r.body);
    assert.equal(r.json.audience, app ? native : web);
    return r.json;
  }
  async function request(flow, claims = {}, back = {}, key) {
    const identity = {
      aud: flow.audience,
      sub: subject,
      exp: time() + 300,
      nonce: flow.nonce,
      email: relay,
      email_verified: "true",
      ...claims,
    };
    const code = randomBytes(16).toString("hex");
    tokens.set(code, await sign({ ...identity, ...back }));
    return {
      state: flow.state,
      verifier: flow.verifier,
      identityToken: await sign(identity, key),
      code,
    };
  }
  async function verify(flow, claims = {}, user) {
    return call(
      "/apple/verify",
      await request(flow, claims),
      user?.cookie,
      flow.audience === native,
    );
  }
  async function create(claims = {}) {
    const flow = await begin();
    const result = await verify(flow, claims);
    assert.deepEqual(
      result.json,
      { unlinked: true, canCreate: true },
      result.body,
    );
    const made = await call("/apple/create", flow);
    assert.equal(made.status, 200, made.body);
    return made;
  }
  async function notify(
    type,
    extra = {},
    jti = randomBytes(16).toString("hex"),
  ) {
    const payload = await sign({
      aud: native,
      jti,
      events: {
        type,
        sub: subject,
        email: relay,
        event_time: time(),
        ...extra,
      },
    });
    return call("/apple/notify", { payload }, null, true);
  }
  return {
    store,
    provider,
    sign,
    settings,
    items,
    logs,
    remote,
    mails,
    list,
    options,
    call,
    me,
    remove,
    emailLogin,
    begin,
    request,
    verify,
    create,
    notify,
    time,
    advance: (seconds) => (clock += seconds * 1000),
  };
}

test("disabled operations do not contact Apple, even with a configured client", async () => {
  const s = setup();
  for (const key of Object.keys(flags)) s.settings[key] = false;
  for (const path of [
    "/apple/challenge",
    "/recovery/start",
    "/disconnect",
    "/disconnect/check",
  ])
    assert.equal((await s.call(path, { intent: "sign-in" })).status, 503);
  assert.deepEqual(s.remote, []);
  const missing = appleProvider({ keys: async () => null });
  await assert.rejects(missing.client("web"), { status: 503 });
});

test("native Apple sign-in works while the web is closed, including mid-flow shutdown", async () => {
  const s = setup();
  const started = await s.begin();
  const player = await s.emailLogin();
  s.settings.appleWeb = false;
  for (const body of [
    { intent: "sign-in" },
    { intent: "link", account: player.json.account.id },
  ]) {
    const r = await s.call(
      "/apple/challenge",
      body,
      body.account && player.cookie,
    );
    assert.equal(r.status, 503);
  }
  assert.equal((await s.verify(started)).status, 503);
  assert.equal((await s.call("/apple/cancel", started)).status, 200);
  assert.deepEqual(s.remote, []);
  const nativeLink = await s.begin({ app: true, user: player });
  assert.equal((await s.verify(nativeLink, {}, player)).json.confirm, true);
  const linked = await s.call(
    "/apple/link",
    { ...nativeLink, account: player.json.account.id },
    player.cookie,
    true,
  );
  assert.equal(linked.status, 200, linked.body);
  const signedIn = await s.verify(await s.begin({ app: true }));
  assert.equal(signedIn.json.account.id, player.json.account.id);
  assert.equal((await s.notify("consent-revoked")).status, 204);
  assert.equal((await s.me(signedIn.cookie)).status, 401);
  assert.equal((await s.me(player.cookie)).status, 200);
});

test("both identity tokens must be signed for this issuer, audience, nonce and subject", async () => {
  const s = setup();
  const cases = [
    [{ iss: "https://other.example" }],
    [{ aud: native }],
    [{ nonce: "different" }],
    [{ exp: s.time() }],
    [{ iat: s.time() + 90 }],
    [{ sub: "" }],
    [{}, {}, other.privateKey],
    [{}, { aud: native }],
    [{}, { nonce: "wrong" }],
    [{}, { sub: "changed" }],
  ];
  for (const bad of cases) {
    const flow = await s.begin();
    const msg = await s.request(flow, ...bad);
    assert.equal((await s.call("/apple/verify", msg)).status, 401);
    assert.equal((await s.call("/apple/verify", msg)).status, 404);
  }
  const flow = await s.begin();
  const msg = await s.request(flow);
  assert.equal(
    (await s.call("/apple/verify", { ...msg, verifier: "a".repeat(43) }))
      .status,
    404,
  );
  assert.equal((await s.call("/apple/verify", msg, null, true)).status, 404);
  s.options.unavailable = true;
  assert.equal((await s.call("/apple/verify", msg)).status, 503);
  assert.ok(!JSON.stringify(s.logs).includes(msg.code));
  assert.ok(!JSON.stringify(s.logs).includes(msg.identityToken));
});

for (const kind of ["memory", "dynamo"]) {
  test(
    kind +
      ": Apple confirmation is single-use and a native return uses the original ID",
    async () => {
      const s = setup(kind);
      const flow = await s.begin();
      const req = await s.request(flow);
      const answers = await Promise.all([
        s.call("/apple/verify", req),
        s.call("/apple/verify", req),
      ]);
      assert.deepEqual(answers.map((r) => r.status).sort(), [200, 404]);
      assert.equal(s.remote.filter((p) => p === "/auth/token").length, 1);
      for (const value of [
        subject,
        refresh,
        flow.verifier,
        flow.state,
        req.identityToken,
      ])
        assert.ok(!s.items().includes(value));
      const results = await Promise.all([
        s.call("/apple/create", flow),
        s.call("/apple/create", flow),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 404]);
      const made = results.find((r) => r.status === 200);
      const account = made.json.account;
      assert.ok(made.json.made && account.tag);
      assert.equal(account.email, relay);
      assert.deepEqual(account.linked, ["apple"]);
      assert.equal((await s.me(made.cookie)).json.account.id, account.id);
      for (const email of [undefined, regular]) {
        const nativeFlow = await s.begin({ app: true });
        const back = await s.verify(nativeFlow, { email });
        assert.deepEqual(back.json, { account, made: false });
        assert.equal((await s.verify(nativeFlow)).status, 404);
      }
      const exported = await s.call("/export", null, made.cookie, false, "GET");
      assert.ok(exported.json.appleLinked);
      for (const value of [
        subject,
        refresh,
        flow.nonce,
        req.code,
        flow.verifier,
        config.APPLE_TOKEN_KEY,
      ])
        assert.ok(
          !(exported.body + s.items() + JSON.stringify(s.logs)).includes(value),
        );
    },
  );

  test(
    kind +
      ": no implicit account on missing, unverified or already claimed mail",
    async () => {
      const s = setup(kind);
      for (const claims of [
        { email: undefined },
        { email_verified: "false" },
        { email_verified: false },
      ]) {
        const flow = await s.begin();
        assert.deepEqual((await s.verify(flow, claims)).json, {
          unlinked: true,
          canCreate: false,
        });
        assert.equal((await s.call("/apple/create", flow)).status, 503);
      }
      // offered while the address is free, then taken before Create is chosen
      const late = await s.begin();
      assert.deepEqual((await s.verify(late, { email: regular })).json, {
        unlinked: true,
        canCreate: true,
      });
      const user = await s.emailLogin(regular, true);
      const refused = await s.call("/apple/create", late);
      assert.equal(refused.status, 409);
      assert.equal(refused.json.error, "email-linked");
      // an address that already has a player is never offered Create
      const flow = await s.begin();
      assert.deepEqual((await s.verify(flow, { email: regular })).json, {
        unlinked: true,
        canCreate: false,
      });
      assert.equal((await s.call("/apple/create", flow)).status, 503);
      assert.equal(
        (await s.me(user.cookie)).json.account.id,
        user.json.account.id,
      );
      const link = await s.begin({ user });
      assert.equal((await s.verify(link, {}, user)).json.confirm, true);
      assert.equal(
        (await s.call("/apple/create", link, user.cookie)).status,
        503,
      );
      const confirm = { ...link, account: user.json.account.id };
      const different = await s.emailLogin();
      assert.equal(
        (await s.call("/apple/link", confirm, different.cookie)).status,
        409,
      );
      assert.equal(
        (await s.call("/apple/link", confirm, user.cookie)).status,
        200,
      );
      assert.equal(
        (await s.call("/apple/link", confirm, user.cookie)).status,
        404,
      );
      const back = await s.verify(await s.begin(), { email: undefined });
      assert.deepEqual(back.json.account, {
        ...user.json.account,
        linked: ["apple"],
      });
      assert.deepEqual(s.list, [["on", regular]]);
    },
  );

  test(
    kind + ": cancelled, stale, switched and signed-out approvals never finish",
    async () => {
      const s = setup(kind);
      const user = await s.emailLogin();
      const flow = await s.begin();
      assert.equal((await s.verify(flow, {}, user)).status, 409);
      assert.equal((await s.verify(flow)).status, 200);
      assert.equal(
        (await s.call("/apple/create", flow, user.cookie)).status,
        409,
      );
      assert.equal((await s.call("/apple/cancel", flow)).status, 200);
      assert.equal((await s.call("/apple/create", flow)).status, 404);
      const link = await s.begin({ user });
      assert.ok((await s.verify(link, {}, user)).json.confirm);
      await s.call("/signout", { everywhere: true }, user.cookie);
      assert.equal(
        (
          await s.call(
            "/apple/link",
            { ...link, account: user.json.account.id },
            user.cookie,
          )
        ).status,
        401,
      );
      const expired = await s.begin();
      s.advance(300);
      assert.equal((await s.verify(expired)).status, 404);
      const late = await s.begin();
      await s.verify(late);
      s.advance(300);
      assert.equal((await s.call("/apple/create", late)).status, 404);
    },
  );
}

async function addBackup(s, user, email = regular) {
  const body = { account: user.json.account.id, email };
  const sent = await s.call("/recovery/start", body, user.cookie);
  assert.equal(sent.status, 202, sent.body);
  const code = /code is (\d{6})/.exec(s.mails.at(-1).text)[1];
  return s.call("/recovery/verify", { ...body, code }, user.cookie);
}

for (const kind of ["memory", "dynamo"]) {
  test(
    kind +
      ": independent recovery preserves the ID and is required to disconnect a relay",
    async () => {
      const s = setup(kind);
      const user = await s.create();
      const account = user.json.account.id;
      const body = { account, method: "apple" };
      const preview = async (cookie) =>
        (await s.call("/disconnect/check", body, cookie)).json;
      const disconnect = (cookie) => s.call("/disconnect", body, cookie);
      assert.deepEqual(await preview(user.cookie), {
        ready: false,
        reason: "email-required",
      });
      assert.equal((await disconnect(user.cookie)).status, 403);
      const byRelay = await s.emailLogin(relay);
      assert.deepEqual(await preview(byRelay.cookie), {
        ready: false,
        reason: "independent-email",
      });
      assert.equal((await disconnect(byRelay.cookie)).status, 403);
      assert.equal(
        (
          await s.call(
            "/recovery/start",
            { account, email: relay },
            user.cookie,
          )
        ).status,
        400,
      );
      const backup = await addBackup(s, user);
      assert.equal(backup.status, 200, backup.body);
      assert.equal(backup.json.account.recoveryEmail, regular);
      const byEmail = await s.emailLogin(regular, true);
      assert.equal(byEmail.json.made, false);
      assert.equal(byEmail.json.account.id, account);
      assert.equal(byEmail.json.account.email, relay);
      assert.deepEqual(s.list, []);
      assert.deepEqual(await preview(byEmail.cookie), { ready: true });
      assert.equal((await s.me(user.cookie)).status, 200);
      assert.equal(s.remote.includes("/auth/revoke"), false);
      assert.equal((await disconnect(byRelay.cookie)).status, 403);
      s.options.unavailable = true;
      assert.equal((await disconnect(byEmail.cookie)).status, 503);
      assert.equal((await s.me(user.cookie)).status, 401);
      assert.equal((await s.me(byEmail.cookie)).status, 200);
      s.options.unavailable = false;
      const result = await disconnect(byEmail.cookie);
      assert.equal(result.status, 200, result.body);
      assert.equal(result.json.account.emailDisabled, true);
      assert.equal(result.json.account.linked, undefined);
      assert.equal((await s.me(user.cookie)).status, 401);
      assert.equal((await s.emailLogin(regular)).json.account.id, account);
      assert.equal(s.remote.filter((x) => x === "/auth/revoke").length, 2);
      assert.equal((await s.remove(byEmail.cookie)).status, 204);
      assert.equal((await s.emailLogin(regular)).json.made, true);
    },
  );
  test(
    kind +
      ": recovery is session-bound, throttled and cannot claim another player",
    async () => {
      const s = setup(kind);
      const user = await s.create();
      const second = await s.verify(await s.begin());
      const owner = await s.emailLogin();
      const body = { account: user.json.account.id, email: regular };
      assert.equal((await addBackup(s, user)).status, 409);
      assert.equal(
        (await s.emailLogin()).json.account.id,
        owner.json.account.id,
      );
      body.email = "another@example.test";
      await s.call("/recovery/start", body, user.cookie);
      const code = /code is (\d{6})/.exec(s.mails.at(-1).text)[1];
      assert.equal(
        (await s.call("/recovery/verify", { ...body, code }, second.cookie))
          .status,
        400,
      );
      for (let i = 0; i < 5; i++) {
        const wrong = code === "111111" ? "222222" : "111111";
        assert.equal(
          (
            await s.call(
              "/recovery/verify",
              { ...body, code: wrong },
              user.cookie,
            )
          ).status,
          400,
        );
      }
      assert.equal(
        (await s.call("/recovery/verify", { ...body, code }, user.cookie))
          .status,
        400,
      );
      s.advance(600);
      assert.equal(
        (await s.call("/recovery/start", body, user.cookie)).status,
        403,
      );
    },
  );

  test(
    kind + ": recovery codes share five tries, and the fifth may be right",
    async () => {
      const asked = async () => {
        const s = setup(kind);
        const user = await s.create();
        const body = { account: user.json.account.id, email: regular };
        await s.call("/recovery/start", body, user.cookie);
        const code = /code is (\d{6})/.exec(s.mails.at(-1).text)[1];
        return {
          code,
          wrong: code === "111111" ? "222222" : "111111",
          send: (c) =>
            s.call("/recovery/verify", { ...body, code: c }, user.cookie),
        };
      };
      const one = await asked();
      const all = await Promise.all(
        [...Array(8).fill(one.wrong), one.code].map(one.send),
      );
      assert.ok(all.every((r) => r.status === 400));

      const two = await asked();
      for (let i = 0; i < 4; i++)
        assert.equal((await two.send(two.wrong)).status, 400);
      const fifth = await two.send(two.code);
      assert.equal(fifth.status, 200, fifth.body);
      assert.equal(fifth.json.account.recoveryEmail, regular);
    },
  );

  test(
    kind +
      ": authenticated notifications pause relay mail and invalidate consent without deleting the player",
    async () => {
      const s = setup(kind);
      const user = await s.create();
      const id = user.json.account.id;
      await addBackup(s, user);
      const independent = await s.emailLogin();
      await s.call(
        "/newsletter",
        { on: true },
        independent.cookie,
        false,
        "PUT",
      );
      const untrusted = await s.sign({
        jti: "wrong",
        aud: web,
        events: { sub: subject, type: "account-deleted", event_time: s.time() },
      });
      assert.equal(
        (await s.call("/apple/notify", { payload: untrusted })).status,
        401,
      );
      assert.equal(
        (
          await s.call("/apple/notify", {
            payload: await s.sign(
              {
                aud: native,
                jti: "wrong",
                events: {
                  sub: subject,
                  type: "account-deleted",
                  event_time: s.time(),
                },
              },
              other.privateKey,
            ),
          })
        ).status,
        401,
      );
      s.advance(1);
      const when = s.time();
      for (let i = 0; i < 2; i++)
        assert.equal(
          (await s.notify("email-disabled", {}, "once")).status,
          204,
        );
      assert.deepEqual(s.list, [
        ["on", relay],
        ["off", relay],
      ]);
      const mails = s.mails.length;
      assert.equal((await s.call("/start", { email: relay })).status, 202);
      assert.equal(s.mails.length, mails);
      s.advance(1);
      assert.equal((await s.notify("email-enabled")).status, 204);
      await s.notify("email-disabled", { event_time: when });
      assert.equal((await s.emailLogin(relay)).json.account.id, id);
      assert.deepEqual(s.list.at(-1), ["on", relay]);
      const before = await s.begin();
      const pending = await s.request(before);
      s.advance(1);
      s.settings.appleSignIn = false;
      assert.equal((await s.notify("consent-revoked")).status, 204);
      assert.equal((await s.me(user.cookie)).status, 401);
      assert.equal((await s.me(independent.cookie)).status, 200);
      assert.ok(!s.items().includes("apple-credential#"));
      s.settings.appleSignIn = true;
      assert.equal((await s.call("/apple/verify", pending)).status, 401);
      s.advance(2);
      const back = await s.verify(await s.begin(), { email: undefined });
      assert.equal(back.json.account.id, id);
      assert.equal((await s.me(user.cookie)).status, 401);
      s.advance(1);
      assert.equal((await s.notify("account-deleted")).status, 204);
      assert.equal((await s.me(back.cookie)).status, 401);
      const remaining = (await s.me(independent.cookie)).json.account;
      assert.equal(remaining.id, id);
      assert.equal(remaining.linked, undefined);
      assert.ok(remaining.emailDisabled);
      assert.equal((await s.emailLogin()).json.account.id, id);
      const count = s.mails.length;
      await s.call("/start", { email: relay });
      assert.equal(s.mails.length, count);
      assert.equal((await s.remove(independent.cookie)).status, 204);
    },
  );

  test(
    kind +
      ": deletion retries a provider outage, stays closed, and tolerates missing credentials",
    async () => {
      const s = setup(kind);
      const user = await s.create();
      const id = user.json.account.id;
      await addBackup(s, user);
      s.options.unavailable = true;
      assert.equal((await s.remove(user.cookie)).status, 503);
      assert.equal((await s.me(user.cookie)).status, 401);
      s.options.unavailable = false;
      assert.equal((await s.verify(await s.begin())).status, 401);
      assert.equal((await s.remove(user.cookie)).status, 204);
      assert.equal((await s.emailLogin()).json.made, true);
      assert.ok(!s.items().includes(id));
      assert.equal(s.remote.filter((p) => p === "/auth/revoke").length, 2);
      s.advance(3);
      const next = await s.create();
      await s.store.del("apple-credential#" + next.json.account.id, "token");
      assert.equal((await s.remove(next.cookie)).status, 204);
      assert.equal(s.remote.filter((p) => p === "/auth/revoke").length, 2);
    },
  );
}

for (const kind of ["memory", "dynamo"]) {
  test(
    kind +
      ": an old Steam session cannot outlive disconnect or return when the same identity reconnects",
    async () => {
      const s = setup(kind);
      const owner = await s.emailLogin();
      const account = owner.json.account.id;
      const pk = "acct#" + account;
      const link = (ticket) =>
        s.call(
          "/steam/link",
          { account, ticket: ticket.repeat(32) },
          owner.cookie,
          true,
        );
      assert.equal((await link("aa")).status, 200);
      await s.store.edit(pk, "steam", { unset: ["epoch"] });
      const old = await s.call(
        "/steam",
        { ticket: "bb".repeat(32) },
        null,
        true,
      );
      const legacy = (await s.store.query(pk, "session#")).find(
        (r) => r.method === "steam",
      );
      await s.store.edit(pk, legacy.sk, {
        unset: ["providerIdentity", "providerEpoch"],
      });
      assert.equal((await s.me(old.cookie)).status, 200);
      const current = await s.call(
        "/steam",
        { ticket: "cc".repeat(32) },
        null,
        true,
      );
      assert.equal((await s.me(current.cookie)).status, 200);
      assert.equal(
        (
          await s.call(
            "/disconnect",
            { account, method: "steam" },
            owner.cookie,
          )
        ).status,
        200,
      );
      for (const session of [old, current])
        assert.equal((await s.me(session.cookie)).status, 401);
      assert.equal((await link("dd")).status, 200);
      for (const session of [old, current])
        assert.equal((await s.me(session.cookie)).status, 401);
      assert.equal((await s.me(owner.cookie)).status, 200);
      const exported = await s.call(
        "/export",
        null,
        owner.cookie,
        false,
        "GET",
      );
      assert.equal(exported.json.sessions.length, 1);
    },
  );

  test(
    kind +
      ": Apple, Steam and recovery email all return to one card after sign out everywhere",
    async () => {
      const s = setup(kind);
      const start = await s.create();
      const { id, tag } = start.json.account;
      const card = await s.call(
        "/card",
        { name: "Brave Birch", king: "mars-kubb", city: null },
        start.cookie,
        false,
        "PUT",
      );
      assert.equal(card.status, 200, card.body);
      assert.equal((await addBackup(s, start)).status, 200);
      const recovery = await s.emailLogin();
      const steam = async (x) =>
        s.call("/steam", { ticket: x.repeat(32) }, null, true);
      const link = await s.call(
        "/steam/link",
        { account: id, ticket: "aa".repeat(32) },
        recovery.cookie,
        true,
      );
      assert.equal(link.status, 200);
      const desktop = await steam("bb");
      assert.equal(
        (await s.call("/signout", { everywhere: true }, desktop.cookie)).status,
        204,
      );
      for (const { cookie } of [start, recovery, desktop])
        assert.equal((await s.me(cookie)).status, 401);
      const apple = await s.verify(await s.begin({ app: true }), {
        email: undefined,
      });
      const pc = await steam("cc");
      const email = await s.emailLogin();
      for (const session of [apple, pc, email]) {
        const player = session.json.account;
        assert.equal(session.status, 200);
        assert.equal(session.json.made, false);
        assert.equal(player.id, id);
        assert.equal(player.tag, tag);
        assert.equal(player.card.name, "Brave Birch");
        assert.deepEqual(player.linked, ["apple", "steam"]);
      }
      const fields = { account: id, method: "steam" };
      assert.deepEqual(
        (await s.call("/disconnect/check", fields, apple.cookie)).json,
        { ready: true },
      );
      assert.deepEqual(
        (await s.call("/disconnect/check", fields, pc.cookie)).json,
        { ready: false, reason: "email-required" },
      );
      assert.equal(
        (await s.call("/disconnect", fields, apple.cookie)).status,
        200,
      );
      assert.equal((await s.me(pc.cookie)).status, 401);
      for (const { cookie } of [apple, email])
        assert.equal((await s.me(cookie)).json.account.id, id);
    },
  );
}

async function disconnectApple(s, user) {
  const body = { account: user.json.account.id, method: "apple" };
  const r = await s.call("/disconnect", body, user.cookie);
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.account.linked, undefined);
}
async function linkApple(s, user, claims = {}) {
  const flow = await s.begin({ user });
  const asked = await s.verify(flow, claims, user);
  assert.equal(asked.json.confirm, true, asked.body);
  const body = { ...flow, account: user.json.account.id };
  const r = await s.call("/apple/link", body, user.cookie);
  assert.equal(r.status, 200, r.body);
}

for (const kind of ["memory", "dynamo"]) {
  // A sign-in mail to the relay goes out, or is dropped with the same answer.
  const mailed = async (s) => {
    const count = s.mails.length;
    assert.equal((await s.call("/start", { email: relay })).status, 202);
    return s.mails.length > count;
  };

  test(
    kind + ": linking Apple again lifts the hold our disconnect placed",
    async () => {
      const s = setup(kind);
      const made = await s.create();
      await addBackup(s, made);
      const user = await s.emailLogin();
      await disconnectApple(s, user);
      assert.equal(await mailed(s), false);
      s.advance(1);
      await linkApple(s, user);
      assert.equal(
        (await s.me(user.cookie)).json.account.emailDisabled,
        undefined,
      );
      const back = await s.emailLogin(relay);
      assert.equal(back.json.account.id, made.json.account.id);
    },
  );

  test(
    kind + ": disconnect, delete and return with Apple makes a new player",
    async () => {
      const s = setup(kind);
      const made = await s.create();
      await addBackup(s, made);
      const user = await s.emailLogin();
      await disconnectApple(s, user);
      assert.equal((await s.remove(user.cookie)).status, 204);
      assert.equal(await mailed(s), false);
      s.advance(1);
      const next = await s.create();
      assert.equal(next.json.made, true);
      assert.notEqual(next.json.account.id, made.json.account.id);
      assert.equal((await s.emailLogin(relay)).json.made, false);
    },
  );

  test(
    kind + ": only Apple's own notice lifts a hold Apple placed",
    async () => {
      // before the disconnect, which must not take the hold over, and after it
      for (const first of [true, false]) {
        const s = setup(kind);
        const made = await s.create();
        await addBackup(s, made);
        const user = await s.emailLogin();
        s.advance(1);
        if (first) await s.notify("email-disabled");
        await disconnectApple(s, user);
        s.advance(1);
        if (!first)
          assert.equal((await s.notify("email-disabled")).status, 204);
        s.advance(1);
        await linkApple(s, user);
        assert.equal(await mailed(s), false);
        assert.ok((await s.me(user.cookie)).json.account.emailDisabled);
        await disconnectApple(s, user);
        assert.equal((await s.remove(user.cookie)).status, 204);
        s.advance(1);
        // no offer to create a player that creation would then refuse
        const flow = await s.begin();
        assert.deepEqual((await s.verify(flow)).json, {
          unlinked: true,
          canCreate: false,
        });
        assert.equal((await s.notify("email-enabled")).status, 204);
        assert.equal((await s.create()).json.made, true);
        assert.equal(await mailed(s), true);
      }
    },
  );

  test(
    kind + ": Apple can be disconnected while linking or sign-in is open",
    async () => {
      for (const open of ["appleLink", "appleSignIn"]) {
        const s = setup(kind);
        const user = await s.emailLogin();
        await linkApple(s, user);
        for (const key of Object.keys(flags)) s.settings[key] = key === open;
        const account = user.json.account.id;
        const body = { account, method: "apple" };
        const check = (cookie) => s.call("/disconnect/check", body, cookie);
        assert.deepEqual((await check(user.cookie)).json, { ready: true });
        // the rest of recovery, and Steam's disconnect, keep their own switch
        for (const [path, msg] of [
          ["/disconnect", { account, method: "steam" }],
          ["/recovery/start", { account, email: "another@example.test" }],
        ])
          assert.equal((await s.call(path, msg, user.cookie)).status, 503);
        if (open === "appleSignIn") {
          const back = await s.verify(await s.begin({ app: true }));
          assert.equal(back.json.account.id, account);
          assert.deepEqual((await check(back.cookie)).json, {
            ready: false,
            reason: "email-required",
          });
          assert.equal(
            (await s.call("/disconnect", body, back.cookie)).status,
            403,
          );
        }
        await disconnectApple(s, user);
      }
      // a relay alone is still no independent way back
      const s = setup(kind);
      await s.create();
      s.settings.accountRecovery = false;
      const byRelay = await s.emailLogin(relay);
      const body = { account: byRelay.json.account.id, method: "apple" };
      const refused = await s.call("/disconnect", body, byRelay.cookie);
      assert.equal(refused.status, 403);
      assert.equal(refused.json.error, "independent-email");
    },
  );
}

test("opening the sign-in card never spends the network's sign-in tries", async () => {
  const s = setup("memory", {
    ...ACCOUNT_LIMITS,
    verifiesPerNetworkHour: 2,
    appleStartsPerNetworkHour: 4,
  });
  const flows = [];
  for (let i = 0; i < 4; i++) flows.push(await s.begin());
  const more = await s.call("/apple/challenge", { intent: "sign-in" });
  assert.equal(more.status, 429);
  // every challenge can still be disposed of, and email still signs in
  for (const flow of flows.slice(1))
    assert.equal((await s.call("/apple/cancel", flow)).status, 200);
  assert.equal((await s.emailLogin()).status, 200);
  // verify, create and link keep the tighter limit they share with email codes
  assert.equal((await s.verify(flows[0])).json.unlinked, true);
  assert.equal((await s.call("/apple/create", flows[0])).status, 429);
  assert.equal((await s.call("/apple/link", flows[0])).status, 429);
});

// Steam pair requests share the real Apple and email session proof here.
function pairing(kind) {
  const s = setup(kind);
  s.settings.steamPair = true;
  let n = 0;
  const ticket = (other = false) =>
    (other ? "ff" : "aa") + (++n).toString(16).padStart(62, "0");
  const pc = (op, body) => s.call("/steam/pair/" + op, body, null, true);
  const start = async (other = false) => {
    const r = await pc("start", { ticket: ticket(other) });
    assert.equal(r.status, 201, r.body);
    assert.equal(r.json.expires, (s.time() + 600) * 1000);
    assert.equal(r.json.every, 5);
    const { code, poll } = r.json;
    assert.match(code, /^STEAM-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(poll.length, 43);
    assert.ok(!s.items().includes(code) && !s.items().includes(poll));
    return { code, poll };
  };
  const phone = (pair, user, step = "approve") =>
    s.call(
      "/steam/pair/" + step,
      { code: pair.code, account: user.json.account.id },
      user.cookie,
    );
  const finish = (pair, user, token = ticket()) =>
    pc("finish", { ...pair, confirm: user.json.account.tag, ticket: token });
  const login = (token = ticket()) =>
    s.call("/steam", { ticket: token }, null, true);
  return { ...s, pc, ticket, start, phone, finish, login };
}

for (const kind of ["memory", "dynamo"]) {
  test(
    kind + ": two phones race, one player wins, a lost finish can be recovered",
    async () => {
      const s = pairing(kind);
      const users = [await s.emailLogin(), await s.create()];
      const pair = await s.start();
      assert.deepEqual((await s.pc("poll", pair)).json, { waiting: true });
      const race = await Promise.all(users.map((u) => s.phone(pair, u)));
      assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
      const i = race.findIndex((r) => r.status === 200);
      const winner = users[i],
        loser = users[1 - i];
      assert.equal((await s.phone(pair, loser, "cancel")).status, 409);
      assert.equal((await s.login()).json.error, "steam-unlinked");
      const poll = await s.pc("poll", pair);
      assert.equal(poll.cookie, undefined);
      assert.equal(poll.headers["cache-control"], "no-store");
      assert.deepEqual(poll.json, { name: null, tag: winner.json.account.tag });
      assert.equal((await s.finish(pair, loser)).status, 409);
      assert.equal(
        (await s.finish(pair, winner, "aa" + "1".padStart(62, "0"))).json.error,
        "invalid-ticket",
      );
      const last = s.ticket();
      const finished = await s.finish(pair, winner, last);
      assert.deepEqual(finished.json, { linked: true });
      assert.equal(finished.cookie, undefined);
      assert.equal((await s.finish(pair, winner)).status, 409);
      assert.equal((await s.login(last)).status, 401);
      assert.equal((await s.pc("cancel", pair)).status, 409);
      assert.equal((await s.pc("poll", pair)).status, 409);
      assert.equal(
        (await s.pc("start", { ticket: s.ticket() })).json.error,
        "steam-linked",
      );
      const recovered = await s.login();
      assert.equal(recovered.json.account.id, winner.json.account.id);
      assert.equal(recovered.json.made, false);
      assert.equal((await s.me(winner.cookie)).status, 200);
      assert.deepEqual(
        (await s.me(loser.cookie)).json.account.linked,
        loser.json.account.linked,
      );
      const logs = JSON.stringify(s.logs);
      for (const value of [
        pair.code,
        pair.poll,
        winner.json.account.id,
        winner.cookie,
        regular,
        relay,
        last,
        "76561190000000001",
      ])
        assert.ok(!logs.includes(value));
    },
  );

  test(
    kind +
      ": a different Steam user ends the request, Apple and email still reach the same player",
    async () => {
      const s = pairing(kind);
      const user = await s.create();
      assert.equal((await addBackup(s, user)).status, 200);
      const first = await s.start();
      assert.equal((await s.phone(first, user)).status, 200);
      assert.equal(
        (await s.finish(first, user, s.ticket(true))).json.error,
        "account-changed",
      );
      assert.equal((await s.finish(first, user)).status, 409);
      assert.equal((await s.login()).json.error, "steam-unlinked");
      const second = await s.start();
      assert.equal((await s.phone(second, user)).status, 200);
      assert.equal((await s.finish(second, user)).status, 200);
      for (const reply of [
        await s.login(),
        await s.emailLogin(),
        await s.verify(await s.begin({ app: true }), { email: undefined }),
      ]) {
        assert.equal(reply.json.account.id, user.json.account.id);
        assert.deepEqual(reply.json.account.linked, ["apple", "steam"]);
      }
    },
  );

  test(
    kind +
      ": refuse previews, TV codes, wrong secrets, stale evidence and replacement",
    async () => {
      const s = pairing(kind);
      const user = await s.emailLogin();
      const pair = await s.start();
      const tv = (await s.call("/tv", {}, null, true)).json;
      assert.equal(
        (await s.call("/tv/confirm", { code: pair.code }, user.cookie)).status,
        404,
      );
      assert.equal((await s.phone(tv, user)).status, 409);
      assert.equal(
        (await s.call("/steam/pair/approve", pair, user.cookie, false, "GET"))
          .status,
        405,
      );
      assert.equal(
        (await s.call("/steam/pair/start", { ticket: s.ticket() })).status,
        503,
      );
      assert.equal((await s.call("/steam/pair/poll", pair)).status, 409);
      for (const step of ["poll", "cancel", "finish"])
        assert.equal(
          (await s.pc(step, { ...pair, poll: tv.poll })).status,
          409,
        );
      assert.equal((await s.phone(pair, user)).status, 200);
      const next = await s.start();
      assert.equal((await s.finish(pair, user)).status, 409);
      assert.equal((await s.pc("cancel", pair)).status, 409);
      assert.equal((await s.phone(next, user)).status, 200);
      const other = await s.start(true);
      assert.equal((await s.phone(other, user)).status, 200);
      assert.equal((await s.finish(next, user)).status, 409);
      assert.equal((await s.pc("cancel", other)).status, 200);
      assert.equal((await s.finish(other, user, s.ticket(true))).status, 409);
      s.advance(599);
      const fresh = await s.start();
      assert.equal(
        (await s.phone(fresh, user)).json.expires,
        (s.time() + 1) * 1000,
      );
      s.advance(1);
      assert.equal((await s.finish(fresh, user)).status, 409);
      assert.equal((await s.phone(fresh, user)).status, 403);
      assert.equal((await s.login()).json.error, "steam-unlinked");
    },
  );

  for (const change of [
    "sign out",
    "everywhere",
    "delete",
    "phone cancel",
    "desktop cancel",
    "expire",
    "revoke",
    "direct link",
  ]) {
    test(
      kind + ": " + change + " while Valve checks the finish ticket",
      async () => {
        const s = pairing(kind);
        const user =
          change === "revoke" ? await s.create() : await s.emailLogin();
        const pair = await s.start();
        assert.equal((await s.phone(pair, user)).status, 200);
        let changed;
        s.options.onTicket = async () => {
          s.options.onTicket = null;
          if (change === "expire") {
            s.advance(600);
            changed = true;
            return;
          }
          const res =
            change === "revoke"
              ? await s.notify("consent-revoked")
              : change === "delete"
                ? await s.remove(user.cookie)
                : change === "phone cancel"
                  ? await s.phone(pair, user, "cancel")
                  : change === "desktop cancel"
                    ? await s.pc("cancel", pair)
                    : change === "direct link"
                      ? await s.call(
                          "/steam/link",
                          {
                            ticket: s.ticket(true),
                            account: user.json.account.id,
                          },
                          user.cookie,
                          true,
                        )
                      : await s.call(
                          "/signout",
                          { everywhere: change === "everywhere" },
                          user.cookie,
                        );
          changed = [200, 204].includes(res.status);
        };
        const result = await s.finish(pair, user);
        assert.equal(changed, true);
        assert.ok([403, 409].includes(result.status), result.body);
        assert.equal((await s.pc("poll", pair)).status, 409);
        assert.equal((await s.login()).json.error, "steam-unlinked");
        if (change === "delete")
          assert.ok(!s.items().includes(user.json.account.id));
      },
    );
  }
}

test("the Steam pairing switch and limits apply before contacting Valve", async () => {
  const s = pairing("memory");
  let asked = 0;
  s.options.onTicket = async () => {
    asked++;
  };
  s.settings.steamPair = false;
  for (const step of ["start", "poll", "approve", "finish", "cancel"])
    assert.equal((await s.pc(step, { ticket: s.ticket() })).status, 503);
  assert.equal(asked, 0);
  s.settings.steamPair = true;
  for (let i = 0; i < 10; i++) await s.start();
  assert.equal((await s.pc("start", { ticket: s.ticket() })).status, 429);
  assert.equal(asked, 10);
});
