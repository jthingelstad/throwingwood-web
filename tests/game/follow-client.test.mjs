// Follow a pitch on the web, end to end on this machine (Jamie, 2026-12-19: "I could not
// see any way in the game to 'follow' a pitch and get a push notification when a player
// comes to the pitch"): a signed-in player's FOLLOW in a pitch's lobby follows it, asks
// the browser for notifications from the same tap and sends the subscription to the api;
// a player coming to that pitch later sends the api a `lobby` push naming them, and the
// api pushes the follower's browser (the local api's `webSent`: nothing leaves this
// machine). The browser's push service is a stand-in: Chromium's needs Google's.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createECDH, randomBytes } from "node:crypto";
import { chromium } from "playwright";
import { serve, VIEWPORTS, played } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { FAKE_PLACES } from "../../backend/api/accounts-services.mjs";
import { LOBBY_TEXT } from "../../src/ui/lobby-words.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/follow-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer({ options: { watchPush: true } });
  env = await serve({ build: true, api: rooms.httpUrl });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

const over = (social) =>
  `nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}${social ? `&social=${social}` : ""}`;
const testAddress = (local) => [local, "example.com"].join("@");
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/local-follow-test";

// A browser whose push service is a stand-in: Notification answers `permission`, and
// the service worker's pushManager subscribes to ENDPOINT with real-shaped keys. What
// the page asked is kept in window.__push.
async function newPage(name, { permission = "granted" } = {}) {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const keys = {
    p256dh: ua.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
  await ctx.addInitScript(
    ({ n, permission, endpoint, keys }) => {
      localStorage.setItem("kubb:name", JSON.stringify(n));
      localStorage.setItem("kubb:howtoSeen", "true");
      const asked = (window.__push = { permission: 0, subscribe: [] });
      class FakeNotification {
        static permission = "default";
        static async requestPermission() {
          asked.permission++;
          FakeNotification.permission = permission;
          return permission;
        }
      }
      window.Notification = FakeNotification;
      window.PushManager = function PushManager() {};
      let sub = null;
      const reg = {
        pushManager: {
          getSubscription: async () => sub,
          subscribe: async (o) => {
            asked.subscribe.push(o.applicationServerKey.length);
            sub = {
              endpoint,
              toJSON: () => ({ endpoint, keys }),
              unsubscribe: async () => ((sub = null), true),
            };
            return sub;
          },
        },
      };
      Object.defineProperty(navigator, "serviceWorker", {
        value: {
          getRegistration: async () => reg,
          ready: Promise.resolve(reg),
          register: async () => reg,
          addEventListener() {},
          controller: null,
        },
      });
    },
    { n: name, permission, endpoint: ENDPOINT, keys },
  );
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  return page;
}

async function signIn(page, email, name) {
  await page.goto(`${env.base}/settings/?${over("")}`);
  const headers = { origin: env.base };
  const start = await page.request.post(`${env.base}/api/account/start`, {
    headers,
    data: { email, turnstile: "pass", newsletter: false },
  });
  assert.equal(start.status(), 202, await start.text());
  const mail = rooms.mails.filter((m) => m.to === email).at(-1);
  const code = /code: (\d{3} \d{3})/.exec(mail.text)[1].replace(" ", "");
  const v = await page.request.post(`${env.base}/api/account/verify`, {
    headers,
    data: { email, code },
  });
  assert.equal(v.status(), 200, await v.text());
  const c = await page.request.put(`${env.base}/api/account/card`, {
    headers,
    data: { name, king: "beach", city: FAKE_PLACES[0] },
  });
  assert.equal(c.status(), 200, await c.text());
}

async function openPitch(page, code) {
  await page.goto(`${env.base}/p/${code}?${over("pitches,accounts")}`);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.waitForSelector("[data-test=lobby]");
}

const close = (...pages) =>
  Promise.all(
    pages.map((p) =>
      p
        .context()
        .close()
        .catch(() => {}),
    ),
  );

browserTest(
  "FOLLOW in a pitch's lobby: follows, turns on this browser's notifications, a player coming is pushed",
  async () => {
    const maker = await newPage("Mighty Maple");
    const follower = await newPage("Bold Birch");
    let arriver = null;
    try {
      await signIn(maker, testAddress("follow-maker"), "Mighty Maple");
      await signIn(follower, testAddress("follow-follower"), "Bold Birch");
      const made = await maker.request.post(`${env.base}/api/pitches`, {
        headers: { origin: env.base },
        data: { scene: "beach", mode: "open" },
      });
      assert.equal(made.status(), 201, await made.text());
      const { code, tag } = (await made.json()).pitch;

      await openPitch(follower, code);
      const btn = "[data-test=lobby-follow]";
      await follower.waitForSelector(btn, { timeout: 30000 });
      assert.equal((await follower.textContent(btn)).trim(), LOBBY_TEXT.follow);
      await follower.click(btn);
      await follower.waitForSelector(`${btn}[aria-pressed=true]`);
      assert.equal(
        (await follower.textContent(btn)).trim(),
        LOBBY_TEXT.following,
      );
      assert.equal(
        (await follower.textContent("[data-test=lobby-follow-said]")).trim(),
        LOBBY_TEXT.followOn,
      );
      const asked = await follower.evaluate(() => window.__push);
      assert.equal(asked.permission, 1);
      // subscribed with the api's key, the 65 bytes of a P-256 point
      assert.deepEqual(asked.subscribe, [65]);
      const watching = await (
        await follower.request.get(`${env.base}/api/account/watch`)
      ).json();
      assert.deepEqual(
        watching.watching.map((w) => w.code),
        [code],
      );

      // the maker never sees FOLLOW on their own pitch
      await openPitch(maker, code);
      await maker.waitForTimeout(500);
      assert.equal(await maker.$(btn), null);
      await maker.goto(`${env.base}/settings/?${over("")}`);

      // the follower leaves; a player comes, and the follower's browser is pushed
      await follower.goto(`${env.base}/settings/?${over("")}`);
      const before = rooms.webSent.length;
      arriver = await newPage("Brave Birch");
      await openPitch(arriver, code);
      await arriver.waitForFunction(
        () => window.__kubb.pitch?.state().status === "open",
      );
      const deadline = Date.now() + 10_000;
      while (rooms.webSent.length === before && Date.now() < deadline)
        await new Promise((r) => setTimeout(r, 100));
      const sent = rooms.webSent.slice(before);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].token, ENDPOINT);
      assert.equal(sent[0].pitch, code);
      assert.equal(sent[0].title, "Kubb: Throwing Wood");
      assert.equal(sent[0].text, `Brave Birch is on ${tag}. Tap to join.`);

      // UNFOLLOW: the lobby says so, and the account follows nothing
      await openPitch(follower, code);
      await follower.waitForSelector(`${btn}[aria-pressed=true]`, {
        timeout: 30000,
      });
      await follower.click(btn);
      await follower.waitForSelector(`${btn}[aria-pressed=false]`);
      assert.equal(
        (await follower.textContent("[data-test=lobby-follow-said]")).trim(),
        LOBBY_TEXT.unfollowed,
      );
      const after = await (
        await follower.request.get(`${env.base}/api/account/watch`)
      ).json();
      assert.deepEqual(after.watching, []);
      for (const p of [maker, follower, arriver])
        assert.deepEqual(p.errors, []);
    } finally {
      await close(maker, follower, ...(arriver ? [arriver] : []));
    }
  },
);

browserTest(
  "FOLLOW with notifications blocked still follows, and says how to turn them on",
  async () => {
    const maker = await newPage("Mighty Maple");
    const follower = await newPage("Bold Birch", { permission: "denied" });
    try {
      await signIn(maker, testAddress("follow-maker-2"), "Mighty Maple");
      await signIn(follower, testAddress("follow-denied"), "Bold Birch");
      const made = await maker.request.post(`${env.base}/api/pitches`, {
        headers: { origin: env.base },
        data: { scene: "beach", mode: "open" },
      });
      const { code } = (await made.json()).pitch;
      await openPitch(follower, code);
      const btn = "[data-test=lobby-follow]";
      await follower.waitForSelector(btn, { timeout: 30000 });
      await follower.click(btn);
      await follower.waitForSelector(`${btn}[aria-pressed=true]`);
      assert.equal(
        (await follower.textContent("[data-test=lobby-follow-said]")).trim(),
        LOBBY_TEXT.followDenied,
      );
      assert.deepEqual(
        (await follower.evaluate(() => window.__push)).subscribe,
        [],
      );
      assert.deepEqual(follower.errors, []);
    } finally {
      await close(maker, follower);
    }
  },
);
