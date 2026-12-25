// The end of a match on a shared pitch, signed in, in a real browser (docs/CLIENT.md
// "Badges", backend/api/API.md "Chips"): the end card's chips row shows what the match
// paid once the api has verified it, and its badge row the levels it earned, as after a
// match on this device. Playtest 2026-12-19: "After a multiplayer game on an online
// pitch the game doesn't display the chips and badges earned." Against the api and pitch
// server on this machine (tools/pitch-dev.mjs with badges and the verifier). Skipped
// with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS, played, signedOutAsk, sit } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.ts";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/pitch-end-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer({ badges: true, verifier: true });
  env = await serve({ build: true, api: rooms.httpUrl });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

const SOCIAL = "accounts,badges,chips,pitches";

// A test account's address (the reserved example domain; none written in this repo)
const testAddress = (local) => [local, "example.com"].join("@");

// Signed in through the local api (its mail kept in rooms.mails), with a profile
async function signIn(page, local, name) {
  await page.goto(`${env.base}/settings/?social=${SOCIAL}`);
  const headers = { origin: env.base };
  const email = testAddress(local);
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
    data: { name, king: "beach" },
  });
  assert.equal(c.status(), 200, await c.text());
}

async function waitFor(page, fn, arg, ms = 30000) {
  await page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
}

const shown = (test) => {
  const el = document.querySelector(`[data-test=${test}]`);
  return !!el && !el.hidden;
};

// One match against a friend on a new pitch, signed in as `local`: the friend (A, a guest
// in a browser of their own) gives up and B, this player and the host, wins. `reload`:
// the page is loaded again part way through (a phone's tab put back), and the end card
// still shows both rows.
async function playToEnd(local, { reload = false } = {}) {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  await ctx.addInitScript(() => {
    localStorage.setItem("kubb:howtoSeen", "true");
    // this test is about the badges at a match's end (tests/game/browser.mjs serve)
    localStorage.setItem("kubb:testMoment", '"on"');
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  await signIn(page, local, "Ada Birch");
  const code = makePitchCode();
  const url = `${env.base}/p/${code}?nohowto=1&social=${SOCIAL}&pitchserver=${encodeURIComponent(rooms.url)}`;
  await page.goto(url);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.waitForSelector("[data-test=lobby]");
  await waitFor(page, () => window.__kubb.pitch?.state().status === "open");
  await sit(page, "B");
  const friendCtx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(friendCtx);
  const friend = await friendCtx.newPage();
  await friend.goto(url);
  await friend.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await friend.waitForSelector("[data-test=lobby]");
  await waitFor(friend, () => window.__kubb.pitch?.state().status === "open");
  await sit(friend, "A");
  await waitFor(
    page,
    () => window.__kubb.pitch.room?.doc?.teams?.A?.length === 1,
  );
  await page.click("[data-test=lobby-start]");
  await waitFor(page, () => window.__kubb.pitch.state().mode === "match");
  await waitFor(friend, () => window.__kubb.game.mayAct());
  if (reload) {
    await page.goto(url);
    await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
    await waitFor(page, () => window.__kubb.pitch?.state().mode === "match");
    await waitFor(page, () => window.__kubb.game.need?.kind === "throw");
    // from here the badges are answered only once the api has counted this match: what
    // the player had before it must have been asked on the way back in, not at the end
    const badges = `${env.base}/api/account/badges`;
    await page.route(badges, async (route) => {
      for (let i = 0; i < 100; i++) {
        const mine = await (await page.request.get(badges)).json();
        if (mine.badges.some((b) => b.id === "winner" && b.count > 0)) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      await route.continue();
    });
  }
  await friend.evaluate(() => window.__kubb.game.resign("A"));
  await waitFor(page, () => !!document.querySelector("[data-test=winner]"));
  return { ctx, friendCtx, page };
}

// The chips row and the badge row on the end card, and the chips the api paid
async function endRows(page) {
  // the badges the match earned (its first win: Winner): the badge row
  await page.waitForFunction(shown, "end-badges", { timeout: 60000 });
  // the match paid once the api verified it: the chips row, what the api paid
  await page.waitForFunction(shown, "end-chips", { timeout: 60000 });
  const chips = await (
    await page.request.get(`${env.base}/api/account/chips`)
  ).json();
  const code = await page.evaluate(() => window.__kubb.pitch.code);
  const paid = chips.recent.find((p) => p.kind === "match");
  assert.ok(paid?.amount > 0, "the api paid the match");
  assert.deepEqual([paid.pitch, paid.n], [code, 1], "and says which");
  assert.match(
    await page.textContent("[data-test=end-chips-paid]"),
    new RegExp(`\\b${paid.amount}\\b`),
  );
  assert.match(await page.textContent("[data-test=end-badges]"), /Winner/);
}

browserTest(
  "signed in on a pitch: the end card shows the chips the match paid and the badges it earned",
  { timeout: 180000 },
  async () => {
    const { ctx, friendCtx, page } = await playToEnd("local-pitch-end");
    try {
      await endRows(page);
      assert.deepEqual(page.errors, []);
    } finally {
      await friendCtx.close();
      await ctx.close();
    }
  },
);

browserTest(
  "a page loaded again part way through: both rows still show",
  { timeout: 180000 },
  async () => {
    const { ctx, friendCtx, page } = await playToEnd("local-pitch-reload", {
      reload: true,
    });
    try {
      await endRows(page);
      assert.deepEqual(page.errors, []);
    } finally {
      await friendCtx.close();
      await ctx.close();
    }
  },
);
