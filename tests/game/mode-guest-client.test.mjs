// A guest who finishes a game mode's match against the computer is asked to sign in on its
// end card, and the game goes to the account they sign in to, once (src/modes/paid.ts
// guestLine). The Locker then shows the mode's day beside Kubb's. All on this machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/mode-guest-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;
const SHOTS = process.env.KUBB_SHOTS; // a folder for pictures of what it sees

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    stage4: true,
    badges: true,
    modes: ["baseball", "power", "speed"],
  });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  await site?.close();
  await local?.close();
});

browserTest(
  "a guest's mode game goes with them when they sign in on its end card",
  { timeout: 180000 },
  async () => {
    const ctx = await site.browser.newContext({ ...VIEWPORTS.portrait });
    try {
      // (the badge calls are on, as for a player: tests/game/browser.mjs)
      await ctx.addInitScript(() =>
        localStorage.setItem("kubb:testMoment", '"on"'),
      );
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      const shot = (name) =>
        SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null;
      const social = "social=accounts,badges,chips";
      await page.goto(
        `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=power&play=1&nohowto=1&${social}`,
      );
      await page.click("[data-test=setup-go]", { timeout: 60000 });
      // (once it is kept on the device, the page holds the match's lock)
      await page.waitForFunction(
        () =>
          window.__kubb?.game?.out?.aim &&
          localStorage.getItem("kubb:mode:power:game"),
        null,
        { timeout: 60000 },
      );
      await page.evaluate(() => window.__kubb.game.resign("A"));
      const strip = page.locator("[data-test=power-end] [data-test=end-guest]");
      await strip.waitFor({ timeout: 30000 });
      assert.match(await strip.textContent(), /Sign in to keep this game/);
      await shot("guest-end");
      const mine = async () => {
        const r = await page.request.get(
          `${site.base}/api/account/games?variant=power`,
        );
        return r.ok() ? (await r.json()).games : r.status();
      };
      assert.equal(await mine(), 401);

      await page.click("[data-test=end-signin]");
      await page.waitForSelector("[data-test=signin-sheet]");
      const email = "guest-mode@example.test";
      await page.fill("[data-test=signin-email]", email);
      await page.click("[data-test=signin-send]");
      await page.waitForSelector("[data-test=signin-code]");
      const code = /code: (\d{3} \d{3})/
        .exec(local.mails.at(-1).text)[1]
        .replace(" ", "");
      await page.fill("[data-test=signin-code]", code);
      await page.click("[data-test=signin-verify]");
      // nobody has that address yet: a new player
      await page.getByText("CREATE PLAYER").click();
      await strip.waitFor({ state: "detached", timeout: 30000 });
      await page.waitForSelector("[data-test=power-end] [data-test=end-chips]");
      await shot("guest-kept");
      let games = [];
      for (let i = 0; i < 40 && !games.length; i++) {
        games = await mine();
        if (!games.length) await page.waitForTimeout(250);
      }
      assert.equal(games.length, 1);
      assert.deepEqual([games[0].won, games[0].how], [false, "resigned"]);
      // the Locker: the mode's day under Kubb's five
      await page.goto(`${site.base}/play/?nohowto=1&${social}#locker`);
      const day = page.locator("[data-test=chips-mode]");
      await day.first().waitFor({ timeout: 60000 });
      assert.deepEqual(
        await day.evaluateAll((els) => els.map((e) => e.dataset.mode)),
        ["baseball", "power", "speed"],
      );
      await day.first().scrollIntoViewIfNeeded();
      await shot("locker");
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  },
);
