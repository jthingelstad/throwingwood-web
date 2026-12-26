// What a player sees when something goes wrong round a game: an error in the middle of
// one, a mode whose code does not come the first time, a game open in two tabs, a race
// that ends while it is held, and a game resigned before its opening throw.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/mode-errors-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: ["baseball", "power", "speed"] });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  await site?.close();
  await local?.close();
});

let who = 0;
async function player(options = {}) {
  const ctx = await site.browser.newContext({
    viewport: { width: 390, height: 844 },
    ...options,
  });
  const page = await ctx.newPage();
  const email = `errors${++who}@example.test`;
  const post = (path, data) =>
    page.request.post(`${site.base}/api/account/${path}`, { data });
  await post("start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await post("verify", { email, code });
  await page.request.put(`${site.base}/api/account/card`, {
    data: { name: "Ada Birch", king: "snow", city: null },
  });
  return { ctx, page };
}
const link = (query) =>
  `${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1&social=accounts${query}`;
const playing = (page) =>
  page.waitForFunction(
    () => window.__kubb?.game?.mode === "match" && window.__kubb.game.out?.aim,
    null,
    { timeout: 60000 },
  );

browserTest(
  "an error in the middle of a game says so, and HOME leaves it",
  async () => {
    const { ctx, page } = await player();
    await page.goto(link(""));
    await playing(page);
    await page.evaluate(() => {
      window.__kubb.game.hud.update = () => {
        throw new Error("broken on purpose");
      };
    });
    const card = page.locator("[data-test=error]");
    await card.waitFor({ timeout: 10000 });
    assert.equal(await card.locator("h2").textContent(), "The game stopped");
    assert.equal(await card.locator("button").count(), 2);
    await card.locator("[data-test=error-home]").click();
    await page.waitForURL((u) => !u.pathname.startsWith("/p/"));
    await ctx.close();
  },
);

browserTest(
  "a mode whose code does not come the first time is there soon after",
  async () => {
    // the mode's own code: each language's file has its words too
    const file = readdirSync(`${site.root}/assets`).find((f) => {
      if (!f.endsWith(".js")) return false;
      const code = readFileSync(`${site.root}/assets/${f}`, "utf8");
      return code.includes("How Power Kubb plays") && code.includes("pw-next");
    });
    const { ctx, page } = await player({ serviceWorkers: "block" });
    let refused = 0;
    await page.route(`**/assets/${file}*`, (route) =>
      refused++ ? route.continue() : route.abort(),
    );
    await page.goto(`${site.base}/play/?social=accounts`);
    await page.locator("[data-test=mode-now]").click({ timeout: 60000 });
    await page
      .locator("[data-test=modes-all] [data-mode=power]")
      .waitFor({ timeout: 15000 });
    assert.ok(refused > 1, "refused once, then asked for again");
    await ctx.close();
  },
);

browserTest(
  "a second tab leaves the first one's game alone, and has it once that closes",
  async () => {
    const { ctx, page } = await player();
    await page.goto(link("&variant=power"));
    await playing(page);
    const slot = (p) =>
      p.evaluate(() => JSON.parse(localStorage["kubb:mode:power:game"]).id);
    // (kept once the page holds the game's lock)
    await page.waitForFunction(() => localStorage["kubb:mode:power:game"]);
    const id = await slot(page);
    const second = await ctx.newPage();
    await second.goto(link("&variant=power"));
    const card = second.locator("[data-test=mode-elsewhere]");
    await card.waitFor({ timeout: 60000 });
    assert.equal(await slot(second), id);
    await page.close();
    await card.locator("button", { hasText: "TRY AGAIN" }).click();
    await second.locator("[data-test=mode-resume] button").first().click();
    await playing(second);
    assert.equal(await slot(second), id);
    await ctx.close();
  },
);

browserTest(
  "a race that ends while it is held shows its end alone",
  async () => {
    const { ctx, page } = await player();
    await page.goto(link("&variant=speed&game=many"));
    await page.waitForFunction(
      () => window.__kubb?.game?.racing && window.__kubb.game.raceNow() > 200,
      null,
      { timeout: 60000 },
    );
    const paused = page.locator("[data-test=speed-paused]");
    for (const hidden of [true, false])
      await page.evaluate((h) => {
        Object.defineProperty(document, "hidden", {
          value: h,
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await paused.waitFor();
    // (as a throw in the air then would end it)
    await page.evaluate(() => window.__kubb.game.resign("A"));
    await page.locator(".sp-end-title").waitFor({ timeout: 15000 });
    await paused.waitFor({ state: "hidden", timeout: 5000 });
    await ctx.close();
  },
);

browserTest(
  "Baseball resigned before the opening throw ends at once",
  async () => {
    const { ctx, page } = await player();
    await page.goto(link("&variant=baseball"));
    await page.locator("[data-test=setup-go]").click();
    await playing(page);
    assert.equal(
      await page.evaluate(() => window.__kubb.game.need.kind),
      "togo",
    );
    await page.keyboard.press("Escape");
    await page.locator("[data-test=menu-resign]").click();
    await page.locator("[data-test=resign-yes]").click();
    await page.waitForFunction(
      () => window.__kubb.game.need.kind === "over",
      null,
      { timeout: 10000 },
    );
    await ctx.close();
  },
);
