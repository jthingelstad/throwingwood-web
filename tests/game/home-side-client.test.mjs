// The game's home on a phone held sideways, and for a player who is not signed in.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, played, homeAnswer, VIEWPORTS } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/home-side-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ stage4: true });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

for (const [width, height] of [
  [667, 375],
  [932, 430],
])
  browserTest(
    `PLAY is in view in every mode at ${width} by ${height}`,
    async () => {
      const ctx = await site.browser.newContext({
        viewport: { width, height },
        hasTouch: true,
        isMobile: true,
        locale: "de-DE",
      });
      try {
        await played(ctx);
        const page = await ctx.newPage();
        await page.goto(`${site.base}/play/`);
        await page.waitForSelector("[data-test=modes-next]");
        const seen = new Set();
        for (let i = 0; i < 4; i++) {
          const at = await page.evaluate(() => {
            const go = document.querySelector(".lk-play-main .lk-big-go");
            const host = document.querySelector(".lk-play-host");
            return {
              name: document.querySelector(".lk-modes .lk-mode-name")
                .textContent,
              foot: go.getBoundingClientRect().bottom,
              room: host.getBoundingClientRect().bottom,
              over: host.scrollWidth - host.clientWidth,
            };
          });
          seen.add(at.name);
          assert.ok(at.foot <= at.room, JSON.stringify(at));
          assert.ok(at.over <= 0, JSON.stringify(at));
          await page.click("[data-test=modes-next]");
          await page.waitForTimeout(500);
        }
        assert.ok(seen.size > 2, [...seen].join());
      } finally {
        await ctx.close();
      }
    },
  );

browserTest("the arrow keys change the game mode, as it says", async () => {
  const ctx = await site.browser.newContext(VIEWPORTS.desktop);
  try {
    await played(ctx);
    const page = await ctx.newPage();
    await page.goto(`${site.base}/play/?nohowto=1`);
    const modes = page.locator("[data-test=modes]");
    await modes.focus();
    const name = page.locator("[data-test=mode-now] .lk-mode-name");
    const first = await name.textContent();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      (was) =>
        document.querySelector("[data-test=mode-now] .lk-mode-name")
          .textContent !== was,
      first,
    );
    assert.ok(await modes.evaluate((el) => el === document.activeElement));
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(
      (was) =>
        document.querySelector("[data-test=mode-now] .lk-mode-name")
          .textContent === was,
      first,
    );
  } finally {
    await ctx.close();
  }
});

browserTest(
  "the Backyard on Pitches plays the mode picked on PLAY, as its row says",
  async () => {
    const ctx = await site.browser.newContext(VIEWPORTS.desktop);
    try {
      await played(ctx);
      const page = await ctx.newPage();
      await page.goto(`${site.base}/play/?nohowto=1`);
      await page.waitForSelector("[data-test=modes-next]");
      const play = page.locator("[data-test=pick-backyard-play]");
      const kubb = await play.getAttribute("href");
      assert.doesNotMatch(kubb, /variant/);
      await page.click("[data-test=modes-next]");
      await page.waitForFunction(() =>
        /variant=baseball/.test(
          document.querySelector("[data-test=pick-backyard-play]").href,
        ),
      );
      assert.match(
        await page.textContent("[data-backyard-line]"),
        /^Ballpark · you vs Beginner Bot$/,
      );
      // pressed, not only read: the page points the link again as it is
      await page.click("[data-test=tab-pitches]");
      await play.click();
      await page.waitForURL(/solo=1&variant=baseball&play=1/);
      await page.goto(`${site.base}/play/?nohowto=1`);
      await page.click("[data-test=modes-prev]");
      await page.waitForFunction(
        () =>
          !/variant/.test(
            document.querySelector("[data-test=pick-backyard-play]").href,
          ),
      );
    } finally {
      await ctx.close();
    }
  },
);

browserTest("a guest's GAMES opens the mode's list of games", async () => {
  const ctx = await site.browser.newContext(VIEWPORTS.portrait);
  try {
    await played(ctx);
    const page = await ctx.newPage();
    await page.goto(`${site.base}/play/`);
    await page.click("[data-test=modes-next]");
    await page.waitForSelector("[data-test=tab-pitches]");
    // as the end card's GAMES comes to it: a page of its own
    // (nothing kept of which modes there are, and the answer is slow)
    await page.evaluate(() => localStorage.removeItem("kubb:publicModes"));
    await page.goto("about:blank");
    await page.route("**/api/modes", async (r) => {
      await new Promise((done) => setTimeout(done, 1500));
      await r.continue();
    });
    await homeAnswer(page, () => new Promise((done) => setTimeout(done, 1500)));
    await page.goto(`${site.base}/play/?social=accounts#mode-games`);
    await page.waitForSelector(".lk-shell[data-shown=games]", {
      timeout: 15000,
    });
  } finally {
    await ctx.close();
  }
});
