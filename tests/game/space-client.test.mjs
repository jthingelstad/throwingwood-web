// Space throws while the button over the pitch says so: a control that only has the focus
// from a click, or from a menu that closed, does not keep it. One reached with Tab does.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, played } from "./browser.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/space-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let site;
before(async () => {
  if (available) site = await serve({ stage4: true });
});
after(async () => {
  if (site) await site.close();
});

async function match() {
  const ctx = await site.browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await played(ctx);
  await ctx.addInitScript(() => {
    localStorage.setItem("kubb:handTaught", "true");
    localStorage.setItem("kubb:throw4", JSON.stringify("easy"));
  });
  const page = await ctx.newPage();
  await page.goto(`${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1`);
  await page.waitForFunction(
    () => {
      const g = window.__kubb?.game;
      return (
        g?.phase === "aim" && g.mayAct() && !g.modal && g.out?.dial?.timing
      );
    },
    null,
    { timeout: 40000 },
  );
  return { ctx, page };
}

const swinging = (page) => page.evaluate(() => !!window.__kubb.game.timedSwing);
const menuUp = (page) => page.locator(".menu-scrim").count();

browserTest("Space throws after the menu was opened and closed", async () => {
  const { ctx, page } = await match();
  try {
    await page.click(".menu-btn");
    await page.waitForSelector(".menu-scrim");
    await page.keyboard.press("Escape");
    await page.waitForSelector(".menu-scrim", { state: "detached" });
    await page.keyboard.press("Space");
    assert.equal(await swinging(page), true);
    assert.equal(await menuUp(page), 0);
  } finally {
    await ctx.close();
  }
});

browserTest("Space throws after ARC was clicked", async () => {
  const { ctx, page } = await match();
  try {
    await page.click("[data-test=arc-plate]");
    await page.keyboard.press("Space");
    assert.equal(await swinging(page), true);
  } finally {
    await ctx.close();
  }
});

browserTest("Space presses the control a player reached with Tab", async () => {
  const { ctx, page } = await match();
  try {
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press("Tab");
      if (
        await page.evaluate(() => document.activeElement.matches(".menu-btn"))
      )
        break;
    }
    await page.keyboard.press("Space");
    await page.waitForSelector(".menu-scrim");
    assert.equal(await swinging(page), false);
  } finally {
    await ctx.close();
  }
});
