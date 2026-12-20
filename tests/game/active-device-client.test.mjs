// One device in use (Jamie, 2026-12-19; backend/api/API.md "The device in use"), in a
// real browser against the api and pitch server on this machine: a browser playing on a
// pitch is told when another device of the account presses USE HERE, stays signed in,
// shows "Playing on another device", and its own USE HERE brings it back to the pitch.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS, played, signedOutAsk } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";
import { ACTIVE_TEXT } from "../../src/ui/active-words.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/active-device-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer();
  env = await serve({ build: true, api: rooms.httpUrl });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

const SOCIAL = "accounts,pitches";
const testAddress = (local) => [local, "example.com"].join("@");

// a sign-in through the local api in this context (its mail kept in rooms.mails)
async function signIn(page, email, card = true) {
  await page.goto(`${env.base}/settings/?social=${SOCIAL}`);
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
  if (card) {
    const c = await page.request.put(`${env.base}/api/account/card`, {
      headers,
      data: { name: "Ada Birch", king: "beach" },
    });
    assert.equal(c.status(), 200, await c.text());
  }
}

async function device() {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  await ctx.addInitScript(() => localStorage.setItem("kubb:howtoSeen", "true"));
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m) && !/409/.test(m.text()))
      page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  return { ctx, page };
}

browserTest(
  "USE HERE on another device: this one is told, stays signed in, and takes it back",
  async () => {
    const email = testAddress("two-devices");
    const a = await device();
    const b = await device();
    await signIn(a.page, email);
    await signIn(b.page, email, false);
    const code = makePitchCode();
    const url = `${env.base}/p/${code}?nohowto=1&social=${SOCIAL}&pitchserver=${encodeURIComponent(rooms.url)}`;
    await a.page.goto(url);
    await a.page.waitForSelector("[data-test=lobby]", { timeout: 30000 });
    await a.page.waitForFunction(
      () => window.__kubb.pitch?.state().status === "open",
    );
    // the other device: refused an act, then USE HERE
    const knows = { origin: env.base, "x-throwing-wood-active": "1" };
    const refused = await b.page.request.post(
      `${env.base}/api/account/card-token`,
      { headers: knows, data: { pitch: code } },
    );
    assert.equal(refused.status(), 409);
    assert.equal((await refused.json()).error, "active-elsewhere");
    const use = await b.page.request.post(`${env.base}/api/account/use-here`, {
      headers: knows,
    });
    assert.equal(use.status(), 200);
    // this browser: told, with USE HERE, and still signed in
    await a.page.waitForSelector("[data-test=join-elsewhere]", {
      timeout: 10000,
    });
    assert.match(
      await a.page.textContent("[data-test=join-elsewhere]"),
      new RegExp(ACTIVE_TEXT.title),
    );
    const me = await a.page.request.get(`${env.base}/api/account`);
    assert.equal(me.status(), 200);
    assert.equal((await me.json()).here, false);
    // its USE HERE: back on the pitch, as a signed-in player
    await a.page.click(
      `[data-test=join-elsewhere] button:has-text("${ACTIVE_TEXT.useHere}")`,
    );
    await a.page.waitForSelector("[data-test=lobby]", { timeout: 30000 });
    await a.page.waitForFunction(
      () => window.__kubb.pitch?.state().status === "open",
    );
    assert.equal(
      (await (await a.page.request.get(`${env.base}/api/account`)).json()).here,
      true,
    );
    // and a fresh page on the other device, now not in use, says so before joining
    await b.page.goto(url);
    await b.page.waitForSelector("[data-test=join-elsewhere]", {
      timeout: 30000,
    });
    // a refusal slower than the card wait (Codex on #556): joined as a guest meanwhile,
    // then told, and the guest connection closed
    await b.page.route("**/api/account/card-token", async (route) => {
      await new Promise((done) => setTimeout(done, 4500));
      await route.continue();
    });
    await b.page.goto(url);
    await b.page.waitForFunction(
      () => window.__kubb?.pitch?.state().status === "open",
      null,
      { timeout: 30000 },
    );
    await b.page.waitForSelector("[data-test=join-elsewhere]", {
      timeout: 15000,
    });
    assert.equal(
      await b.page.evaluate(() => window.__kubb?.pitch?.state().status),
      "closed",
    );
    assert.deepEqual(a.page.errors, []);
    assert.deepEqual(b.page.errors, []);
    await a.ctx.close();
    await b.ctx.close();
  },
);
