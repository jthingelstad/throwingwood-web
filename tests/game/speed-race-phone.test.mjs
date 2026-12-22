// King Race against the computer on a phone: under 400 px wide the throw's step chips
// give way to the race's strip, and a race held while the page is away (a call, another
// app) stands still until the player goes on. Pitch server and api on this machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/speed-race-phone.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: ["speed"] });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

let who = 0;
async function racing(width, height) {
  const ctx = await site.browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const email = `phone-racer${++who}@example.test`;
  const post = async (path, data) => {
    const r = await page.request.post(`${site.base}/api/account/${path}`, {
      data,
    });
    assert.ok(r.ok(), `${path} ${r.status()}`);
  };
  await post("start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await post("verify", { email, code });
  await page.request.put(`${site.base}/api/account/card`, {
    data: { name: "Ada Birch", king: "snow", city: null },
  });
  await page.goto(
    `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=speed&play=1&nohowto=1&social=accounts`,
  );
  // past GO, this lane aiming
  await page.waitForFunction(
    () => {
      const g = window.__kubb?.game;
      return g?.racing && g.raceNow() > 300 && g.phase === "aim";
    },
    null,
    { timeout: 60000 },
  );
  return { ctx, page };
}

const chipsShown = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("[data-test=look-steps]");
    return !!el && !el.hidden && getComputedStyle(el).display !== "none";
  });

browserTest(
  "in a race the step chips give way on a 320 px phone, not at 430",
  async () => {
    const small = await racing(320, 568);
    assert.equal(
      await chipsShown(small.page),
      false,
      "320: no chips in a race",
    );
    await small.ctx.close();
    const wide = await racing(430, 932);
    assert.equal(await chipsShown(wide.page), true, "430: the chips stay");
    await wide.ctx.close();
  },
);

browserTest(
  "a race against the computer stands still while the page is away, and goes on when told",
  async () => {
    const { ctx, page } = await racing(375, 667);
    const away = (on) =>
      page.evaluate((on) => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => on,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, on);
    const state = () =>
      page.evaluate(() => {
        const g = window.__kubb.game;
        const v = g.engine.need()?.variant;
        const other = Object.keys(v.lanes).find((L) => L !== v.lane);
        return {
          now: g.raceNow(),
          theirs: v.lanes[other].batons ?? 0,
          paused: !document.querySelector("[data-test=speed-paused]").hidden,
        };
      });
    await away(true);
    const held = await state();
    assert.equal(held.paused, true, "Paused shows");
    await page.waitForTimeout(4000);
    await away(false);
    const after = await state();
    assert.equal(after.now, held.now, "the clock stood still");
    assert.equal(after.theirs, held.theirs, "the computer threw nothing");
    assert.equal(after.paused, true, "still paused until told");
    // a press of THROW is not a swing while paused
    assert.equal(
      await page.evaluate(() =>
        window.__kubb.game.throwButton(performance.now() / 1000),
      ),
      false,
    );
    await page.getByRole("button", { name: "Go on" }).tap();
    await page.waitForFunction(
      (t) => window.__kubb.game.raceNow() > t + 500,
      held.now,
    );
    assert.equal((await state()).paused, false);
    await ctx.close();
  },
);

// The race's strip: upright, clear of the minimap with the clock still centred; held
// sideways, either side of MENU wherever a notch's inset puts it
const boxes = (page) =>
  page.evaluate(() => {
    const r = (s) => {
      const b = document.querySelector(s).getBoundingClientRect();
      return { l: b.left, r: b.right, t: b.top, b: b.bottom };
    };
    const m = window.__kubb.game.L.minimap;
    return {
      W: innerWidth,
      lanes: r(".sp-lanes"),
      time: r(".sp-time"),
      menu: r(".menu-btn"),
      map: { l: m.x, r: m.x + m.width, t: m.y, b: m.y + m.height },
    };
  });
const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;

for (const [w, h] of [
  [320, 568],
  [375, 667],
  [390, 844],
])
  browserTest(
    `the strip is clear of the minimap on a ${w}×${h} phone`,
    async () => {
      const { ctx, page } = await racing(w, h);
      const b = await boxes(page);
      assert.ok(apart(b.lanes, b.map), JSON.stringify(b));
      assert.ok(b.lanes.l >= 0, "on the screen");
      assert.ok(
        Math.abs((b.time.l + b.time.r) / 2 - b.W / 2) < 2,
        "the clock centred",
      );
      await ctx.close();
    },
  );

browserTest(
  "held sideways, the clock and the strip stand either side of MENU, wherever it is",
  async () => {
    const { ctx, page } = await racing(874, 338);
    for (const dx of [0, 44]) {
      // (a notch's inset moves MENU; the strip's grid follows what it measures)
      await page.addStyleTag({
        content: `.menu-btn { translate: ${dx}px 0; }`,
      });
      await page.evaluate(() => dispatchEvent(new Event("resize")));
      await page.waitForTimeout(100);
      const b = await boxes(page);
      assert.ok(
        b.time.r <= b.menu.l + 1,
        `clock before MENU (${dx}): ${JSON.stringify(b)}`,
      );
      assert.ok(
        b.lanes.l >= b.menu.r - 1,
        `lanes after MENU (${dx}): ${JSON.stringify(b)}`,
      );
    }
    await ctx.close();
  },
);
