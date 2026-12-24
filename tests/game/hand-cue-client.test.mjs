// The hand's instructions ("Press POWER at the white stripes.") are never under another
// line or label, on a phone held either way.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, played } from "./browser.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/hand-cue-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let site;
before(async () => {
  if (available) site = await serve({ stage4: true });
});
after(async () => {
  if (site) await site.close();
});

// what covers the instruction, or is covered by it: every text on screen that meets it
const meets = () => {
  const cue = document.querySelector("[data-test=hand-cue]");
  const c = cue.getBoundingClientRect();
  if (!c.width) return "no instruction";
  const out = [];
  const walk = document.createTreeWalker(
    document.querySelector("#ui"),
    NodeFilter.SHOW_TEXT,
  );
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || cue.contains(el)) continue;
    if (
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue;
    if (el.closest("[aria-hidden=true], .sr-only")) continue;
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    const r = range.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) continue;
    if (
      r.left < c.right &&
      r.right > c.left &&
      r.top < c.bottom &&
      r.bottom > c.top
    )
      out.push(`${el.className}: ${walk.currentNode.data}`);
  }
  if (c.left < 0 || c.right > innerWidth) out.push("off the screen");
  return out;
};

for (const [what, viewport, variant, locale, who] of [
  ["Kubb sideways", [667, 375], null, "en-US"],
  ["Kubb sideways in Spanish", [667, 375], null, "es-ES"],
  ["Power sideways", [667, 375], "power", "en-US"],
  ["Baseball upright, on a shared pitch", [375, 667], "baseball", "en-US", 1],
  ["Kubb upright", [375, 667], null, "sv-SE"],
])
  browserTest(
    `${what}: the instructions are clear of every label`,
    async () => {
      const ctx = await site.browser.newContext({
        viewport: { width: viewport[0], height: viewport[1] },
        hasTouch: true,
        isMobile: true,
        locale,
      });
      try {
        await played(ctx);
        await ctx.addInitScript(() => {
          localStorage.setItem("kubb:handTaught", "true");
          localStorage.setItem("kubb:throw4", JSON.stringify("easy"));
        });
        const page = await ctx.newPage();
        await page.goto(
          `${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1${variant ? `&variant=${variant}` : ""}`,
        );
        if (variant)
          await page.click("[data-test=setup-go]", { timeout: 30000 });
        await page.waitForFunction(
          () => {
            const g = window.__kubb?.game;
            return (
              g?.phase === "aim" &&
              g.mayAct() &&
              !g.modal &&
              !g.modeHost?.holding &&
              g.out?.dial?.timing
            );
          },
          null,
          { timeout: 40000 },
        );
        // the line a shared pitch has over it
        if (who)
          await page.evaluate(() => {
            window.__kubb.game.whoActs = () => ({
              text: "YOUR THROW",
              mine: true,
            });
          });
        await page.waitForTimeout(300);
        for (const step of ["POWER", "RELEASE"]) {
          await page.evaluate(() => {
            const g = window.__kubb.game;
            const now = performance.now() / 1000;
            if (!g.timedSwing) g.throwButton(now);
            else g.throwButton(g.timedSwing.t0 + 100 / g.timedSwing.descent);
          });
          await page.waitForFunction(
            () => !document.querySelector("[data-test=hand-cue]").hidden,
          );
          assert.deepEqual(await page.evaluate(meets), [], step);
        }
      } finally {
        await ctx.close();
      }
    },
  );

browserTest(
  "a line that stays up as the phone turns is placed again",
  async () => {
    const ctx = await site.browser.newContext({
      viewport: { width: 667, height: 375 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      await played(ctx);
      await ctx.addInitScript(() =>
        localStorage.setItem("kubb:handTaught", "true"),
      );
      const page = await ctx.newPage();
      await page.goto(`${site.base}/practice/`);
      const cue = page.locator("[data-test=hand-cue]");
      await cue.waitFor({ timeout: 40000 });
      for (const [width, height] of [
        [667, 375],
        [375, 667],
        [667, 375],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction((w) => window.__kubb.game.L.W === w, width);
        await page.waitForTimeout(200);
        const was = await cue.evaluate((el) => el.style.top);
        assert.deepEqual(await page.evaluate(meets), [], `${width} ${was}`);
        // nothing left from the other way up
        assert.equal(was !== "", width === 667, was);
      }
    } finally {
      await ctx.close();
    }
  },
);
