// What stands under the header stays clear of it: the computer's speed and skip on a
// phone on its side, and King Race's tally on its own ground at every size. Pitch
// server and api on this machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, played } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
const browserTest = available ? test : test.skip;
const SHOTS = process.env.KUBB_SHOTS;

let site;
before(async () => {
  if (available) site = await serve({ stage4: true });
});
after(async () => {
  if (site) await site.close();
});

async function open(width, height, more, hasTouch = true) {
  const ctx = await site.browser.newContext({
    viewport: { width, height },
    hasTouch,
    isMobile: hasTouch,
  });
  await played(ctx);
  await ctx.addInitScript(() =>
    localStorage.setItem("kubb:throw4", JSON.stringify("easy")),
  );
  const page = await ctx.newPage();
  await page.goto(`${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1${more}`);
  // Power asks once how to play
  if (more.includes("power"))
    await page.getByRole("button", { name: "PLAY", exact: true }).click();
  await page.waitForFunction(
    () =>
      window.__kubb?.game?.phase === "aim" ||
      !!window.__kubb?.game?.modeHost?.view,
    null,
    {
      timeout: 60000,
    },
  );
  return page;
}
const shot = (page, name) =>
  SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

browserTest(
  "the computer's speed and skip stand clear of the header on a phone on its side",
  async () => {
    const page = await open(667, 375, "");
    const at = await page.evaluate(() => {
      const box = (s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      };
      document.querySelector(".cpu-bar").hidden = false;
      return { bar: box(".cpu-bar"), head: box(".hud-rail") };
    });
    await shot(page, "cpu-bar-667");
    assert.ok(at.bar.top >= at.head.bottom, JSON.stringify(at));
    assert.ok(at.bar.bottom <= 375);
    await page.context().close();
  },
);

browserTest("King Race's tally has its own ground and fits", async () => {
  for (const [w, h, touch] of [
    [320, 568, true],
    [375, 667, true],
    [667, 375, true],
    [1280, 800, false],
  ]) {
    const page = await open(w, h, "&variant=speed&game=kingrace", touch);
    const at = await page.evaluate(() => {
      const el = document.querySelector(".sp-lanes");
      const r = el.getBoundingClientRect();
      const meets = [".menu-btn", ".sp-time"].filter((s) => {
        const o = document.querySelector(s)?.getBoundingClientRect();
        return (
          o?.width &&
          o.left < r.right &&
          r.left < o.right &&
          o.top < r.bottom &&
          r.top < o.bottom
        );
      });
      return {
        left: r.left,
        right: r.right,
        ground: getComputedStyle(el).backgroundColor,
        meets,
      };
    });
    await shot(page, `race-${w}`);
    assert.notEqual(at.ground, "rgba(0, 0, 0, 0)", `${w}`);
    assert.ok(at.left >= 0 && at.right <= w, `${w}: ${JSON.stringify(at)}`);
    assert.deepEqual(at.meets, [], `${w}`);
    await page.context().close();
  }
});

browserTest(
  "Power's end on a phone keeps PLAY AGAIN on the screen",
  async () => {
    const page = await open(375, 667, "&variant=power");
    const { default: fixtures } =
      await import("../../src/modes/power/fixtures.ts");
    const { view, need } = fixtures.steps.find((s) => s.label === "Over");
    await page.evaluate(
      ([view, need]) => {
        const { game } = window.__kubb;
        // chips and badges, as tall as they come
        game.modeHost.actions.paid = () => {
          const e = document.createElement("div");
          e.style.height = "240px";
          return e;
        };
        game.phase = "over";
        game.need = { ...need, variant: view };
        game.modeHost.view = view;
        game.modeHost.showEnd();
      },
      [view, need],
    );
    const at = await page.$eval("[data-test=end-again]", (el) => {
      const r = el.getBoundingClientRect();
      const page = document.querySelector(".pw-sheet");
      return { bottom: r.bottom, long: page.scrollHeight > page.clientHeight };
    });
    await shot(page, "power-end-375");
    assert.ok(at.long, "the card is longer than the screen");
    assert.ok(at.bottom <= 667, JSON.stringify(at));
    await page.context().close();
  },
);
