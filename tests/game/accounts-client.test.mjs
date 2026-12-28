// Accounts in a real browser, against a fake api on this machine and a fake Turnstile
// (the page's requests to Cloudflare are answered here and never leave it): with the
// switch off (a /versions.json answered here with every social part false, SOCIAL_OFF
// in tests/game/browser.mjs, since the site's own has them on for everyone: Jamie,
// 2026-12-09) nothing about accounts shows; with it on
// (the local ?social=accounts),
// Pick a pitch's head signs in by email and code (SIGN IN where the face goes; Jamie,
// 2026-12-11), the sheet asks nothing about age (Jamie, 2026-12-11), SEND stays off
// until the address looks right,
// a first sign-in makes the player card (a name, one of the 28 avatars, a city from the
// search) on Your profile, a page of its own over the list, and SIGN OUT, DELETE
// ACCOUNT and the /signin/ link page do what they say.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";
import {
  serve,
  open,
  SOCIAL_OFF,
  VIEWPORTS,
  signedOutAsk,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/accounts-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const EMAIL = "player@example.com";
const TOKEN = "linktoken-abcdefghijklmnop";
const CITY = {
  name: "Saint Paul",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.1,
};

// The contract's routes (ACCOUNTS-CONTRACT), kept in memory: one account, a session
// cookie named as the local stand-in names it.
function fakeApi() {
  const state = { account: null, session: false, calls: [] };
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const url = new URL(req.url, "http://127.0.0.1");
    const key = `${req.method} ${url.pathname}`;
    state.calls.push({ key, body, cookie: req.headers.cookie ?? "" });
    const signedIn =
      state.session && /(^|; )tw_session=s1/.test(req.headers.cookie ?? "");
    const send = (status, data, headers = {}) => {
      res.writeHead(status, {
        "content-type": "application/json",
        ...headers,
      });
      res.end(data === undefined ? "" : JSON.stringify(data));
    };
    const cookie = {
      "set-cookie": "tw_session=s1; HttpOnly; Path=/; SameSite=Lax",
    };
    const gone = { "set-cookie": "tw_session=; Max-Age=0; Path=/" };
    switch (key) {
      case "POST /api/account/start":
        return send(202, { sent: true });
      case "GET /api/account/link":
        return url.searchParams.get("t") === TOKEN
          ? send(200, { email: EMAIL })
          : send(404, { error: "expired" });
      case "POST /api/account/verify":
        if (body.token !== TOKEN && body.code !== "123456")
          return send(400, { error: "bad-code" });
        state.account ??= {
          id: "a1",
          email: EMAIL,
          newsletter: false,
          card: null,
          created: "2026-12-08",
        };
        state.session = true;
        return send(200, { account: state.account }, cookie);
      case "GET /api/account":
        return signedIn
          ? send(200, { account: state.account })
          : send(401, { error: "signed-out" });
      case "PUT /api/account/language":
        if (!signedIn) return send(401, { error: "signed-out" });
        if (body.account !== state.account.id)
          return send(409, { error: "account-changed" });
        assert.equal(
          body.language,
          undefined,
          "a session reports only its device language",
        );
        state.account.deviceLanguage = body.deviceLanguage;
        return send(200, { account: state.account });
      case "PUT /api/account/card":
        if (!signedIn) return send(401, { error: "signed-out" });
        // the api's typed-name refusal (API.md "Typed names"), for one name
        if (body.name === "Grumpy Grandma")
          return send(400, {
            error: "bad-name",
            message: "That name is not family friendly.",
            why: "judged",
            suggestions: ["Happy Grandma", "Grandma Jo", "Sunny Gran"],
            picker: false,
          });
        state.account = { ...state.account, card: body };
        return send(200, { account: state.account });
      case "GET /api/places":
        return send(200, { places: [CITY] });
      case "PUT /api/account/newsletter":
        state.account = { ...state.account, newsletter: body.on };
        return send(200, { account: state.account });
      case "POST /api/account/signout":
        state.session = false;
        return send(204, undefined, gone);
      case "DELETE /api/account":
        state.account = null;
        state.session = false;
        return send(204, undefined, gone);
      default:
        return send(404, { error: "not-found" });
    }
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        state,
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((r) => server.close(r)),
      }),
    ),
  );
}

// Turnstile as the page sees it: the script defines window.turnstile, whose widget
// passes at once with Cloudflare's documented dummy token.
const FAKE_TURNSTILE = `window.turnstile = {
  render(el, o) { el.textContent = "check passed"; setTimeout(() => o.callback("XXXX.DUMMY.TOKEN.XXXX"), 50); return "w1"; },
  reset() {}, remove() {},
};`;
async function fakeCloudflare(page) {
  const asked = [];
  await page
    .context()
    .route("https://challenges.cloudflare.com/**", (route) => {
      asked.push(route.request().url());
      route.fulfill({
        status: 200,
        contentType: "text/javascript",
        body: FAKE_TURNSTILE,
      });
    });
  return asked;
}

let env, api;
before(async () => {
  if (!available) return;
  api = await fakeApi();
  env = await serve({ build: true, api: api.origin });
});
after(async () => {
  if (env) await env.close();
  if (api) await api.close();
});

const count = (page, t) => page.locator(`[data-test=${t}]`).count();

// Your profile: the You tab (your face in the bar) opens it
async function openProfile(page) {
  await page.click("[data-test=home-account-card]");
  await page.waitForSelector(
    "[data-test=profile-page] [data-test=account-card]",
  );
}

// the account's actions are Settings' (web 3.1.2): the gear opens it
async function openAccountSettings(page) {
  await page.click("[data-test=home-settings]");
  await page.waitForSelector(
    "[data-test=settings-over] [data-test=account-email]",
  );
}

browserTest("accounts off: Settings shows nothing about them", async () => {
  const page = await open(env, "/settings/", "desktop", { routes: SOCIAL_OFF });
  await page.waitForSelector("[data-test=settings]");
  assert.equal(await count(page, "account"), 0);
  assert.ok(!api.state.calls.length, "the api was not asked");
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

browserTest(
  "the head's SIGN IN: by code, no age box, the newsletter unticked, the first card on the profile page, sign out, delete",
  async () => {
    const ctx = await env.browser.newContext({
      viewport: { width: 1280, height: 768 },
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    const cloudflare = await fakeCloudflare(page);
    await page.goto(`${env.base}/play/?social=accounts&nohowto=1`);
    await page.waitForSelector("body[data-ready='1']");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(cloudflare.length, 0, "Turnstile waits for the sheet");

    await page.click("[data-test=home-signin]");
    await page.waitForSelector("[data-test=signin-sheet]");
    await page.waitForFunction(() =>
      document
        .querySelector("[data-test=signin-turnstile]")
        ?.textContent.includes("check passed"),
    );
    assert.equal(cloudflare.length, 1);
    assert.match(cloudflare[0], /turnstile\/v0\/api\.js\?render=explicit/);
    const send = page.locator("[data-test=signin-send]");
    assert.equal(await send.isDisabled(), true);
    // no age box and no words about age; the newsletter box starts unticked
    assert.equal(await page.locator("[data-test=signin-13]").count(), 0);
    assert.doesNotMatch(
      await page.textContent("[data-test=signin-sheet]"),
      /13|older|\bage\b/i,
    );
    assert.equal(await page.isChecked("[data-test=signin-newsletter]"), false);
    await page.fill("[data-test=signin-email]", EMAIL);
    await page.waitForTimeout(100);
    assert.equal(await send.isDisabled(), false);
    await page.fill("[data-test=signin-email]", "not an address");
    assert.equal(await send.isDisabled(), true);
    await page.fill("[data-test=signin-email]", EMAIL);
    await send.click();

    await page.waitForSelector("[data-test=signin-code]");
    // ready to type: the boxes have the focus the email field had
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.test),
      "signin-code",
    );
    const start = api.state.calls.find(
      (c) => c.key === "POST /api/account/start",
    );
    assert.deepEqual(start.body, {
      intent: "existing",
      email: EMAIL,
      turnstile: "XXXX.DUMMY.TOKEN.XXXX",
      newsletter: false,
      language: "en",
    });
    // how long the code works sits under the boxes, with SEND A NEW ONE (SignIn board)
    assert.match(
      await page.textContent("[data-test=signin-works]"),
      /15 minutes\. Send a new one$/,
    );
    const verify = page.locator("[data-test=signin-verify]");
    await page.fill("[data-test=signin-code]", "12345");
    assert.equal(await verify.isDisabled(), true);
    // the sixth digit submits by itself
    await page.fill("[data-test=signin-code]", "000000");
    await page.waitForFunction(() =>
      /didn't work/.test(
        document.querySelector("[data-test=signin-status]")?.textContent ?? "",
      ),
    );
    // a wrong code: the one line in ink, the boxes empty, SEND A NEW CODE under it
    assert.equal(await page.inputValue("[data-test=signin-code]"), "");
    assert.equal(
      await page.textContent("[data-test=signin-again]"),
      "Send a new code",
    );
    await page.fill("[data-test=signin-code]", "123 456");

    // a first sign-in: the card (the SignIn board's step 3) over the profile page, the
    // name a field to type ("Your real name or a nickname"), no picker
    await page.waitForSelector("[data-test=card-editor]");
    assert.equal(await count(page, "profile-page"), 1);
    assert.equal(await page.locator("[data-test=card-name-text]").count(), 0);
    assert.equal(await page.inputValue("[data-test=card-name-typed]"), "");
    assert.equal(
      await page.locator("[data-test=card-editor] .tile").count(),
      28,
      "every avatar",
    );
    const save = page.locator("[data-test=card-save]");
    assert.equal(await save.isDisabled(), true);
    // pictures alone, each with its name for a screen reader
    assert.equal(
      await page
        .getByRole("radio", { name: "Mars kubb" })
        .getAttribute("data-value"),
      "mars-kubb",
    );
    await page.click("[data-test=king-tile-mars-kubb]");
    // the city is optional (2.1.2): an avatar is enough to save
    assert.equal(await save.isDisabled(), false, "an avatar is enough");
    assert.equal(await page.isHidden("[data-test=card-city-remove]"), true);
    await page.fill("[data-test=card-city-search]", "Sai");
    await page.click("[data-test=card-place-0]");
    assert.equal(
      await page.textContent("[data-test=card-city]"),
      "Saint Paul, Minnesota, United States",
    );
    // REMOVE takes it off again, and back on
    await page.click("[data-test=card-city-remove]");
    assert.equal(await page.isHidden("[data-test=card-city]"), true);
    assert.equal(await save.isDisabled(), false);
    await page.fill("[data-test=card-city-search]", "Sai");
    await page.click("[data-test=card-place-0]");
    // the name, typed
    const shuffled = "Marta Lund";
    await page.fill("[data-test=card-name-typed]", shuffled);
    await save.click();
    await page.waitForSelector("[data-test=account-card-name]");
    assert.deepEqual(api.state.account.card, {
      name: shuffled,
      king: "mars-kubb",
      city: CITY,
    });
    assert.match(
      await page.textContent("[data-test=account-card]"),
      /Mars kubb · Saint Paul/,
    );
    // a typed name is the profile's alone: the device keeps its generated name, the
    // guest's (docs/CLIENT.md "Your name, signed in")
    assert.notEqual(
      await page.evaluate(() => JSON.parse(localStorage.getItem("kubb:name"))),
      shuffled,
    );
    await openAccountSettings(page);
    assert.match(
      await page.textContent("[data-test=account-email]"),
      /player@/,
    );

    assert.equal(
      await page.textContent("[data-test=account-methods] .lk-set-value"),
      "Email",
    );

    // the newsletter (its row opens a card of the choices), then signed in still after
    // a reload
    await page.click("[data-test=account-newsletter]");
    await page.click('[data-test=account-newsletter-pick] [data-value="on"]');
    await page.waitForFunction(
      () =>
        document.querySelector("[data-test=account-newsletter-value]")
          ?.textContent === "On",
    );
    assert.equal(api.state.account.newsletter, true);
    // a card kept as a scene's id (made before the 28) shows picked as that scene's king
    api.state.account.linked = ["apple", "steam"];
    api.state.account.card.king = "night";
    await page.reload();
    await openProfile(page);
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    assert.equal(
      await page.getAttribute(
        "[data-test=king-tile-night-king]",
        "aria-checked",
      ),
      "true",
    );
    await page.reload();
    await openProfile(page);

    // EDIT: the city taken off (optional, 2.1.2); the profile's line is the
    // avatar alone (the Camping king, set above), with no city
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    await page.click("[data-test=card-city-remove]");
    await page.click("[data-test=card-save]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=card-editor]"),
    );
    assert.equal(api.state.account.card.city, null);
    assert.equal(
      await page.textContent("[data-test=account-card-line]"),
      "Camping king",
    );
    assert.doesNotMatch(
      await page.textContent("[data-test=account-card]"),
      /Saint Paul/,
    );

    // what the profile opens over itself (the card editor) closes by its own buttons
    // and leaves the profile; so does a confirm over Settings; then PLAY closes the
    // profile, and Pitches works again
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    await page.click("[data-test=card-back]");
    assert.equal(await count(page, "card-editor"), 0, "card-editor closed");
    assert.equal(await count(page, "profile-page"), 1, "the profile stays");
    await openAccountSettings(page);
    assert.equal(
      await page.textContent("[data-test=account-methods] .lk-set-value"),
      "Email, Apple, Steam",
    );
    await page.click("[data-test=account-delete]");
    await page.waitForSelector("[data-test=delete-confirm]");
    await page.click("[data-test=delete-no]");
    assert.equal(await count(page, "delete-confirm"), 0, "the confirm closed");
    assert.equal(await count(page, "settings-over"), 1, "Settings stays");
    await page.click("[data-test=settings-back]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=settings-over]"),
    );
    assert.equal(await count(page, "profile-page"), 1, "back on the profile");
    await page.click("[data-test=tab-play]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=profile-page]"),
    );
    await page.click("[data-test=tab-pitches]");
    assert.equal(
      await page.evaluate(() => document.querySelector(".pick")?.inert),
      false,
      "the list works again",
    );
    await openProfile(page);
    assert.ok(api.state.account, "nothing deleted");

    // signing out (in Settings) closes the profile page; SIGN IN in the head
    await openAccountSettings(page);
    await page.click("[data-test=account-signout]");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(await count(page, "profile-page"), 0);
    assert.equal(api.state.session, false);

    // sign in again; SIGN OUT EVERYWHERE asks first, as DELETE ACCOUNT does
    api.state.session = true;
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    await openAccountSettings(page);
    await page.click("[data-test=account-signout-all]");
    await page.waitForSelector("[data-test=signout-all-confirm]");
    await page.click("[data-test=signout-all-no]");
    assert.equal(await count(page, "signout-all-confirm"), 0);
    assert.equal(api.state.session, true, "STAY SIGNED IN stays");
    await page.click("[data-test=account-signout-all]");
    await page.click("[data-test=signout-all-yes]");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(api.state.session, false);

    // sign in again, then delete
    api.state.session = true;
    await page
      .context()
      .addCookies([{ name: "tw_session", value: "s1", url: env.base }]);
    await page.reload();
    await openAccountSettings(page);
    await page.click("[data-test=account-delete]");
    await page.waitForSelector("[data-test=delete-confirm]");
    await page.click("[data-test=delete-no]");
    assert.equal(await count(page, "delete-confirm"), 0);
    assert.ok(api.state.account, "KEEP IT keeps it");
    await page.click("[data-test=account-delete]");
    await page.click("[data-test=delete-yes]");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(api.state.account, null);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  },
);

browserTest(
  "/signin/#t=: shows the address, then SIGN IN uses the link",
  async () => {
    api.state.account = {
      id: "a1",
      email: EMAIL,
      newsletter: false,
      card: { name: "Bold Birch", king: "day", city: CITY },
      created: "2026-12-08",
    };
    api.state.session = false;
    const page = await open(env, `/signin/?social=accounts#t=${TOKEN}`);
    await page.waitForFunction(() =>
      /Sign in as player@example\.com\?/.test(
        document.querySelector("[data-test=signin-page-lead]")?.textContent ??
          "",
      ),
    );
    // the token has left the address bar
    assert.equal(new URL(page.url()).hash, "");
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith("/signin")),
      page.click("[data-test=signin-page-go]"),
    ]);
    assert.ok(
      api.state.calls.some(
        (c) => c.key === "POST /api/account/verify" && c.body.token === TOKEN,
      ),
    );
    assert.equal(api.state.session, true);
    await page.context().close();

    // with accounts off the page asks the api nothing
    const before = api.state.calls.length;
    const off = await open(env, `/signin/#t=${TOKEN}`, "desktop", {
      routes: SOCIAL_OFF,
    });
    assert.match(
      await off.textContent("[data-test=signin-page-lead]"),
      /isn't open yet/,
    );
    assert.equal(api.state.calls.length, before);
    await off.context().close();
  },
);

browserTest(
  "typed names (3.0): the profile types a name, the api's refusal gives chips, the device keeps its own",
  async () => {
    // a first sign-in, so the profile opens
    api.state.account = null;
    api.state.session = false;
    const ctx = await env.browser.newContext({
      viewport: { width: 1280, height: 768 },
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await fakeCloudflare(page);
    await page.goto(`${env.base}/play/?social=accounts,typedNames&nohowto=1`);
    await page.waitForSelector("body[data-ready='1']");
    await page.click("[data-test=home-signin]");
    await page.waitForFunction(() =>
      document
        .querySelector("[data-test=signin-turnstile]")
        ?.textContent.includes("check passed"),
    );
    await page.fill("[data-test=signin-email]", EMAIL);
    await page.click("[data-test=signin-send]");
    await page.fill("[data-test=signin-code]", "123456");
    await page.waitForSelector("[data-test=card-editor]");
    if (await page.isVisible("[data-test=card-save]:disabled"))
      await page.click("[data-test=king-tile-mars-kubb]");

    // typed names on: the box alone, no picker and no swap (the SignIn board)
    assert.equal(await page.isVisible("[data-test=card-name-typed]"), true);
    assert.equal(await count(page, "card-name-swap"), 0);
    assert.equal(await count(page, "card-name-text"), 0);
    // the engine's shape check, as it is typed
    await page.fill("[data-test=card-name-typed]", "Ab");
    assert.equal(
      await page.textContent("[data-test=card-name-typed-said]"),
      "That name is too short.",
    );
    // the api's refusal: its words and three chips
    await page.fill("[data-test=card-name-typed]", "Grumpy Grandma");
    await page.click("[data-test=card-save]");
    await page.waitForSelector("[data-test=card-name-typed-chip]");
    assert.equal(
      await page.textContent("[data-test=card-name-typed-said]"),
      "Pick another name. That one isn't kind.",
    );
    assert.equal(await count(page, "card-name-typed-chip"), 3);
    await page.click("[data-test=card-name-typed-chip] >> nth=1");
    assert.equal(
      await page.inputValue("[data-test=card-name-typed]"),
      "Grandma Jo",
    );
    await page.click("[data-test=card-save]");
    await page.waitForSelector("[data-test=account-card]");
    assert.equal(api.state.account.card.name, "Grandma Jo");
    // the device's name stays a generated one
    const device = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("kubb:name")),
    );
    assert.ok(device && device !== "Grandma Jo", device);
    // EDIT opens a typed name on the box
    await page.click("[data-test=account-card-edit]");
    await page.waitForSelector("[data-test=card-editor]");
    assert.equal(
      await page.inputValue("[data-test=card-name-typed]"),
      "Grandma Jo",
    );
    await page.click("[data-test=card-save]");
    await page.waitForFunction(
      () => !document.querySelector("[data-test=card-editor]"),
    );

    // Settings is this device's alone (Jamie, 2026-12-11: "your profile and the game
    // settings should be two diff things"): signed in, no name picker and no profile
    await page.goto(`${env.base}/settings/?social=accounts,typedNames`);
    await page.waitForSelector("[data-test=settings-heading]");
    const title = () => page.textContent("[data-test=settings-title]");
    assert.equal(await title(), "Settings");
    assert.equal(await count(page, "settings-name-row"), 0, "no name picker");
    assert.equal(await count(page, "account"), 0, "no profile");

    // the Backyard: your seat is the profile's name, no picker; the match is played
    // under it
    await page.goto(
      `${env.base}/p/abcdefgh?solo=1&nohowto=1&social=accounts,typedNames`,
    );
    await page.waitForFunction(
      () =>
        document.querySelector("[data-test=by-you-name]")?.textContent ===
        "Grandma Jo",
    );
    assert.equal(await page.locator("[data-test=solo-name]").count(), 0);
    await page.click("[data-test=start]");
    await page.waitForFunction(() => !!window.__kubb?.game?.trail?.start);
    assert.equal(
      await page.evaluate(
        () => JSON.parse(window.__kubb.game.trail.start).opts.teams.A.name,
      ),
      "Grandma Jo",
    );

    // signed out (in Settings over the game): Settings has the device's own name to pick
    await page.goto(`${env.base}/play/?social=accounts,typedNames&nohowto=1`);
    await openAccountSettings(page);
    await page.click("[data-test=account-signout]");
    await page.waitForSelector("[data-test=home-signin]");
    await page.goto(`${env.base}/settings/?social=accounts,typedNames`);
    await page.waitForSelector("[data-test=settings-name-text]");
    assert.equal(await title(), "Settings");
    assert.equal(
      await page.textContent("[data-test=settings-name-text]"),
      device,
    );
    assert.deepEqual(page.errors, []);
    await ctx.close();
  },
);

browserTest(
  "an unfamiliar email offers a way back after the code and the mail link",
  async (t) => {
    const local = await startPitchServer({ badges: true });
    t.after(() => local.close());
    const site = await serve({ api: local.httpUrl });
    t.after(() => site.close());
    for (const via of ["code", "link"]) {
      const ctx = await site.browser.newContext(
        via === "link" ? VIEWPORTS.portrait : VIEWPORTS.desktop,
      );
      // The mail page goes home without a pitchserver query. Use this
      // test's pitch server for the home page's open-pitches count.
      await ctx.route("http://127.0.0.1:8797/open", (route) =>
        route.continue({ url: local.httpUrl + "/open" }),
      );
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() !== "error" || signedOutAsk(m)) return;
        if (
          m.location().url.endsWith("/api/account/verify") &&
          m.text().includes("409")
        )
          return;
        errors.push(m.location().url + " " + m.text());
      });
      await fakeCloudflare(page);
      const email = via === "code" ? EMAIL : "other@example.com";
      for (const back of [true, false]) {
        await page.goto(site.base + "/play/?social=accounts&nohowto=1");
        await page.click("[data-test=home-signin]");
        await page.fill("[data-test=signin-email]", email);
        await page.click("[data-test=signin-send]");
        await page.waitForSelector("[data-test=signin-code]");
        const mail = local.mails.at(-1);
        assert.equal(mail.to, email);
        if (via === "link") {
          const token = /#t=([A-Za-z0-9_-]+)/.exec(mail.text)[1];
          await page.goto(site.base + "/signin/?social=accounts#t=" + token);
          await page.click("[data-test=signin-page-go]");
        } else {
          const code = /code: (\d{3} \d{3})/.exec(mail.text)[1];
          await page.fill("[data-test=signin-code]", code);
        }
        const choice = page.locator("[data-test=new-player]");
        await choice.waitFor();
        assert.ok((await choice.textContent()).includes(email));
        assert.equal(
          (await ctx.cookies()).some((c) => c.name === "tw_session"),
          false,
        );
        if (back) {
          await page.click("[data-test=player-back]");
          if (via === "link")
            await page.waitForURL((u) => !u.pathname.startsWith("/signin/"));
          else await page.waitForSelector("[data-test=signin-email]");
          assert.equal(
            (await ctx.cookies()).some((c) => c.name === "tw_session"),
            false,
          );
        } else {
          await page.click("[data-test=player-create]");
          await page.waitForSelector("[data-test=card-editor]");
          const me = await page.request.get(site.base + "/api/account");
          assert.equal((await me.json()).account.email, email);
        }
      }
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  },
);

browserTest(
  "private sign-in methods: copy, add a recovery address, return and disconnect",
  async (t) => {
    const local = await startPitchServer({
      badges: true,
      accountRecovery: true,
    });
    t.after(() => local.close());
    const site = await serve({ api: local.httpUrl });
    t.after(() => site.close());
    for (const size of ["portrait", "desktop"]) {
      const ctx = await site.browser.newContext({
        ...VIEWPORTS[size],
        permissions: ["clipboard-read", "clipboard-write"],
      });
      t.after(() => ctx.close());
      await ctx.route("http://127.0.0.1:8797/open", (route) =>
        route.continue({ url: local.httpUrl + "/open" }),
      );
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (err) => errors.push(err.message));
      page.on("console", (m) => {
        if (m.type() === "error" && !signedOutAsk(m))
          errors.push(m.location().url + " " + m.text());
      });
      const post = async (path, data) => {
        const r = await page.request.post(site.base + "/api/account/" + path, {
          data,
        });
        assert.ok(r.ok(), path + " " + r.status());
        return r.status() === 204 ? null : r.json();
      };
      const relay = size + "@privaterelay.appleid.com";
      const backup = size + "@example.test";
      async function signIn(email) {
        await post("start", { email, turnstile: "good" });
        const code = /code: (\d{3} \d{3})/
          .exec(local.mails.at(-1).text)[1]
          .replace(" ", "");
        return (await post("verify", { email, code })).account;
      }
      const { id, tag } = await signIn(relay);
      const card = await page.request.put(site.base + "/api/account/card", {
        data: { name: "Marta Lund", king: "mars-kubb", city: null },
      });
      assert.ok(card.ok());
      const store = local.api.accountStore;
      const identity = "simulated-" + size;
      await store.put({ pk: "acct#" + id, sk: "apple", identity });
      await store.put({ pk: "apple#" + identity, sk: "acct", id });
      const openMethods = async () => {
        await page.goto(
          site.base + "/play/?social=accounts,accountRecovery&nohowto=1",
        );
        await page.waitForSelector("[data-test=home-account-card]");
        await openAccountSettings(page);
        await page.click("[data-test=account-methods]");
        await page.waitForSelector("[data-test=account-recovery]");
      };
      await openMethods();
      const panel = page.locator("[data-test=account-recovery]");
      assert.ok((await panel.innerText()).includes(tag));
      await page.getByRole("button", { name: "Copy sign-in email" }).click();
      await page.getByText("Email copied.").waitFor();
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        relay,
      );
      await page.click("[data-test=manage-apple]");
      await page.getByText(/Add a recovery email and sign in/).waitFor();
      assert.equal(
        await page.locator("[data-test=recovery-confirm]").count(),
        0,
      );
      await page.click("[data-test=recovery-add]");
      const confirm = page.locator("[data-test=recovery-confirm]");
      assert.ok(await confirm.isDisabled());
      await page.fill("[data-test=recovery-email]", backup);
      await confirm.click();
      await page.waitForSelector("[data-test=recovery-code]");
      const mail = local.mails.at(-1);
      assert.equal(mail.to, backup);
      const code = /code is (\d{6})/.exec(mail.text)[1];
      await page.fill("[data-test=recovery-code]", code);
      await confirm.click();
      await page.getByText("Recovery email verified.").waitFor();
      assert.ok((await panel.innerText()).includes(backup));
      await page.click("[data-test=manage-apple]");
      await page.getByText(/Sign in with your recovery email first/).waitFor();
      assert.equal(await confirm.count(), 0);
      await post("signout", {});
      const back = await signIn(backup);
      assert.equal(back.id, id);
      assert.equal(back.tag, tag);
      await openMethods();
      await page.click("[data-test=manage-apple]");
      await confirm.waitFor();
      await page.click("[data-test=recovery-back]");
      await page.waitForSelector("[data-test=manage-apple]");
      assert.equal((await store.get("apple#" + identity, "acct")).id, id);
      await page.click("[data-test=manage-apple]");
      await confirm.click();
      await page.getByText("Apple disconnected.").waitFor();
      assert.equal(await page.locator("[data-test=manage-apple]").count(), 0);
      assert.equal(await store.get("apple#" + identity, "acct"), null);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  },
);

browserTest(
  "Apple popup keeps the player and TV request, with explicit linking and creation",
  async (t) => {
    const exchanges = [];
    const appleService = {
      async client(platform) {
        assert.equal(platform, "web");
        return {
          audience: "test.web",
          redirectUri: "https://play.example.test/signin/apple/",
        };
      },
      async exchange(flow, msg) {
        assert.equal(msg.identityToken, flow.nonce);
        exchanges.push(msg.code);
        const now = Math.floor(Date.now() / 1000);
        return {
          issuer: "https://appleid.apple.com",
          subject: msg.code,
          verifiedEmail: msg.code + "@example.test",
          verifiedAt: now,
          issuedAt: now,
        };
      },
      seal: async (value) => JSON.stringify(value),
      open: async (value) => JSON.parse(value),
    };
    const local = await startPitchServer({
      badges: true,
      appleService,
      verifySteam: steamUser,
    });
    t.after(() => local.close());
    const site = await serve({ api: local.httpUrl });
    t.after(() => site.close());
    const flags =
      "?social=accounts,appleWeb,appleSignIn,appleCreate,appleLink&nohowto=1";
    for (const size of ["portrait", "desktop"]) {
      const ctx = await site.browser.newContext({ ...VIEWPORTS[size] });
      t.after(() => ctx.close());
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (err) => errors.push(err.message));
      page.on("console", (m) => {
        if (m.type() === "error" && !signedOutAsk(m)) errors.push(m.text());
      });
      await fakeCloudflare(page);
      await ctx.route("http://127.0.0.1:8797/open", (route) =>
        route.continue({ url: local.httpUrl + "/open" }),
      );
      // account recovery off, as when its switch is set back
      await ctx.route("**/versions.json", async (route) => {
        const response = await route.fetch();
        const file = await response.json();
        file.social.accountRecovery = false;
        await route.fulfill({ response, json: file });
      });
      await ctx.route("https://appleid.cdn-apple.com/**", (route) => {
        if (route.request().resourceType() === "image")
          return route.fulfill({
            contentType: "image/svg+xml",
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="260" height="44"><text x="130" y="28" fill="white" text-anchor="middle" font-family="sans-serif" font-size="18">Continue with Apple</text></svg>',
          });
        return route.fulfill({
          contentType: "text/javascript",
          body: `
        window.AppleID={auth:{
          init(config){window.popup=config;},
          async signIn(){
            const {state,nonce}=window.popup;
            if(window.mode==="blocked")throw {error:"popup_blocked"};
            if(window.mode==="cancel")throw {error:"user_cancelled_authorize"};
            return {authorization:{state:window.mode==="wrong"?"wrong":state,id_token:nonce,code:window.mode||"${size}"}};
          }
        }};`,
        });
      });
      const call = async (path, data, method = data ? "POST" : "GET") => {
        const r = await page.request.fetch(site.base + "/api/account" + path, {
          data,
          method,
        });
        assert.ok(r.ok(), path + " " + r.status());
        return r.status() === 204 ? null : r.json();
      };
      const click = (test) => page.click("[data-test=" + test + "]");
      const play = async () => {
        await page.goto(site.base + "/play/" + flags);
        await page.waitForSelector("body[data-ready='1']");
      };
      await play();
      await click("home-signin");
      const before = exchanges.length;
      for (const mode of ["blocked", "cancel", "wrong"]) {
        await page.evaluate((mode) => (window.mode = mode), mode);
        await click("apple-start");
        await click("apple-retry");
      }
      assert.equal(exchanges.length, before);
      await page.evaluate(() => (window.mode = null));
      await click("apple-start");
      await page.waitForSelector("[data-test=apple-create]");
      const config = await page.evaluate(() => window.popup);
      assert.equal(config.usePopup, true);
      assert.equal(config.scope, "email");
      assert.equal(config.clientId, "test.web");
      assert.ok(config.nonce && config.state && !config.verifier);
      await click("apple-existing");
      assert.ok(await page.isEnabled("[data-test=signin-email]"));
      await click("signin-back");
      const email = size + "-original@example.test";
      await call("/start", { email, turnstile: "good" });
      const code = /code: (\d{3} \d{3})/
        .exec(local.mails.at(-1).text)[1]
        .replace(" ", "");
      const {
        account: { id, tag },
      } = await call("/verify", { email, code });
      await call(
        "/card",
        { name: "Marta Lund", king: "mars-kubb", city: null },
        "PUT",
      );
      await play();
      await openAccountSettings(page);
      await click("account-methods");
      await click("link-apple");
      await click("apple-start");
      await page.waitForSelector("[data-test=apple-link]");
      assert.ok(
        (await page.textContent("[data-test=apple-access]")).includes(tag),
      );
      await click("apple-cancel");
      assert.equal((await call("")).account.linked, undefined);
      await click("apple-start");
      await click("apple-link");
      await page.getByText("Apple linked.").waitFor();
      assert.deepEqual((await call("")).account.linked, ["apple"]);
      // linking alone is open here, and what it links can be disconnected
      assert.equal(await count(page, "recovery-add"), 0);
      await click("manage-apple");
      await page.waitForSelector("[data-test=recovery-confirm]");
      await click("recovery-back");
      await page.keyboard.press("Escape");
      await click("account-signout");
      await page.waitForSelector("[data-test=home-signin]");
      await play();
      await click("home-signin");
      await click("apple-start");
      await page.waitForSelector("[data-test=home-account-card]");
      assert.equal((await call("")).account.id, id);
      assert.equal(await count(page, "card-editor"), 0);
      await openAccountSettings(page);
      await click("account-signout");
      await page.waitForSelector("[data-test=home-signin]");
      await page.goto(site.base + "/tv/" + flags + "#K7QM3RXT");
      await click("tv-page-signin");
      await click("apple-start");
      await page.waitForSelector("[data-test=tv-page-go]");
      assert.equal(
        await page.textContent("[data-test=tv-page-shown]"),
        "K7QM 3RXT",
      );
      assert.equal((await call("")).account.id, id);
      await call("/signout", {});
      const pc = await steamDesktop(local, size);
      await page.goto(
        site.base +
          "/steam/" +
          flags.replace("accounts,", "accounts,steamPair,") +
          "#" +
          pc.code,
      );
      const button = (name) =>
        page
          .getByRole("button", { name, exact: true })
          .click({ timeout: 5000 });
      await button("Continue");
      await button("Sign in");
      await click("apple-start");
      await button("Switch player");
      await click("apple-start");
      await button("Approve");
      await page
        .getByText("Approved on this device.")
        .waitFor({ timeout: 5000 });
      assert.deepEqual(await pc.check(), { name: "Marta Lund", tag });
      await button("Cancel request");
      await page.getByText(/Request cancelled/).waitFor({ timeout: 5000 });
      assert.deepEqual((await call("")).account.linked, ["apple"]);
      await call("/signout", {});
      await page.evaluate(() => localStorage.clear());
      await play();
      await click("home-signin");
      await page.evaluate((value) => (window.mode = value), size + "-new");
      await click("apple-start");
      await click("apple-create");
      await page.waitForSelector("[data-test=card-editor]");
      assert.notEqual((await call("")).account.id, id);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  },
);

// Stand in for the signed-out Steam desktop. Only the short code crosses
// into the browser. Fresh tickets exercise the same API as the native client.
async function steamDesktop(local, size) {
  const ticket = () =>
    (size === "portrait" ? "aa" : "bb") +
    crypto.randomUUID().replaceAll("-", "");
  async function post(path, body) {
    const reply = await fetch(local.httpUrl + "/api/account/steam" + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.ok(reply.ok, path + " " + reply.status);
    return reply.json();
  }
  const { code, poll } = await post("/pair/start", { ticket: ticket() });
  return {
    code,
    check: () => post("/pair/poll", { code, poll }),
    finish: async (tag) => {
      await post("/pair/finish", {
        code,
        poll,
        confirm: tag,
        ticket: ticket(),
      });
      const reply = await post("", { ticket: ticket() });
      assert.equal(reply.account.tag, tag);
      assert.equal(reply.made, false);
      return reply.account;
    },
  };
}
const steamUser = async (ticket) =>
  ticket.startsWith("aa") ? "76561190000000001" : "76561190000000002";

browserTest(
  "Steam QR and manual entry keep the email player through two confirmations",
  async (t) => {
    const local = await startPitchServer({
      badges: true,
      verifySteam: steamUser,
    });
    t.after(() => local.close());
    const site = await serve({ api: local.httpUrl });
    t.after(() => site.close());
    for (const size of ["portrait", "desktop"]) {
      const ctx = await site.browser.newContext(VIEWPORTS[size]);
      t.after(() => ctx.close());
      const page = await ctx.newPage();
      page.setDefaultTimeout(5000);
      const errors = [],
        requests = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error" && !signedOutAsk(m)) errors.push(m.text());
      });
      page.on("request", (r) => requests.push(r.url()));
      await fakeCloudflare(page);
      const api = site.base + "/api/account";
      const post = async (path, data) => {
        const r = await page.request.post(api + path, { data });
        assert.ok(r.ok(), path + " " + r.status());
        return r.status() === 204 ? null : r.json();
      };
      const email = size + "-steam@example.test";
      const mailed = () =>
        /code: (\d{3} \d{3})/.exec(local.mails.at(-1).text)[1].replace(" ", "");
      await post("/start", { email, turnstile: "good" });
      const { account } = await post("/verify", { email, code: mailed() });
      assert.ok(
        (
          await page.request.put(api + "/card", {
            data: { name: "Marta Lund", king: "mars-kubb", city: null },
          })
        ).ok(),
      );
      await post("/signout", {});
      const pc = await steamDesktop(local, size);
      const url = site.base + "/steam/";
      const enabled = url + "?social=accounts,steamPair";
      const click = (name) =>
        page.getByRole("button", { name, exact: true }).click();
      const sheet = page.locator("[data-test=steam-page]");
      await page.goto(url + "#" + pc.code);
      await page.getByText("This sign-in option isn’t available.").waitFor();
      assert.equal(new URL(page.url()).hash, "");
      assert.ok(!(await sheet.textContent()).includes(pc.code));
      if (size === "portrait") await page.goto(enabled + "#" + pc.code);
      else {
        await page.goto(enabled);
        await page.getByLabel("Steam code").fill("K7QM3RXT");
        await click("Next");
        await page.getByText(/Use the Steam code/).waitFor();
        await page
          .getByLabel("Steam code")
          .fill(pc.code.toLowerCase().replaceAll("-", " "));
        await click("Next");
      }
      await page.getByText(pc.code).waitFor();
      assert.equal(new URL(page.url()).hash, "");
      assert.ok(!requests.some((u) => u.includes("/api/account")));
      await click("Continue");
      await click("Sign in");
      await page.fill("[data-test=signin-email]", email);
      await page.click("[data-test=signin-send]");
      await page.waitForSelector("[data-test=signin-code]");
      await page.fill("[data-test=signin-code]", mailed());
      await page.getByText("Marta Lund").waitFor();
      assert.ok((await sheet.textContent()).includes(account.tag));
      assert.ok(!(await sheet.textContent()).includes(email));
      assert.deepEqual(await pc.check(), { waiting: true });
      assert.ok(
        await page.getByRole("button", { name: "Switch player" }).isVisible(),
      );
      assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth));
      await click("Approve");
      await page.getByText("Approved on this device.").waitFor();
      const approval = await pc.check();
      assert.deepEqual(approval, { name: "Marta Lund", tag: account.tag });
      const me = async () =>
        (await (await page.request.get(api)).json()).account;
      assert.equal((await me()).linked, undefined);
      assert.equal((await pc.finish(approval.tag)).id, account.id);
      assert.equal((await me()).id, account.id);
      assert.deepEqual((await me()).linked, ["steam"]);
      assert.ok(requests.every((u) => !u.includes(pc.code)));
      assert.deepEqual(errors, []);
    }
  },
);
