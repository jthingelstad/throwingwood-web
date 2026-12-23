// Send feedback in a game mode's match (MENU, FEEDBACK; docs/CLIENT.md "Reports"), on a
// phone: the card is over the mode's own parts, a race stands still under it, and what the
// api keeps names the mode. Pitch server and api on this machine (tools/pitch-dev.mjs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/mode-feedback-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    stage4: true,
    modes: ["baseball", "power", "speed"],
  });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  await site?.close();
  await local?.close();
});

for (const [variant, game, words] of [
  ["baseball", null, "Feedback"],
  ["power", null, "Synpunkter"],
  ["speed", "kingrace", "Feedback"],
  ["speed", "many", "Comentarios"],
])
  browserTest(`${game ?? variant}: feedback names the mode`, async () => {
    const locale = { Synpunkter: "sv-SE", Comentarios: "es-MX" }[words];
    const ctx = await site.browser.newContext({
      ...VIEWPORTS.portrait,
      ...(locale ? { locale } : {}),
    });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      const send = async (method, path, data) => {
        const r = await page.request[method](
          `${site.base}/api/account/${path}`,
          { data },
        );
        assert.ok(r.ok(), `${path} ${r.status()}`);
      };
      const email = `feedback-${game ?? variant}@example.test`;
      await send("post", "start", { email, turnstile: "good" });
      const code = /code: (\d{3} \d{3})/
        .exec(local.mails.at(-1).text)[1]
        .replace(" ", "");
      await send("post", "verify", { email, code });
      await send("put", "card", {
        name: "Ada Birch",
        king: "snow",
        city: null,
      });
      await page.goto(
        `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=${variant}${game ? `&game=${game}` : ""}&play=1&nohowto=1&social=accounts`,
      );
      if (!game) await page.click("[data-test=setup-go]");
      await page.waitForFunction(
        () => {
          const g = window.__kubb?.game;
          return (
            g?.mode === "match" &&
            g.need &&
            g.trail &&
            (!g.racing || g.raceNow() > 300)
          );
        },
        null,
        { timeout: 60000 },
      );
      await page.click("[data-test=menu]");
      const row = page.locator("[data-test=report]");
      assert.equal(await row.textContent(), words);
      await row.click();
      await page.check("[data-test=report-kind-feedback]");
      await page.fill("[data-test=report-text]", "More of this, please.");
      // a race against the computers stands still under the card, as under the menu
      const now = () => page.evaluate(() => window.__kubb.game.raceNow?.());
      if (game) {
        const at = await now();
        await page.waitForTimeout(250);
        assert.equal(await now(), at);
      }
      // a real press: nothing of the mode's lies over the card
      await page.click("[data-test=report-send]");
      await page.waitForSelector("[data-test=report-done]");
      const kept = [...local.api.records.kept]
        .filter(([key]) => key.startsWith("reports/"))
        .map(([, text]) => JSON.parse(String(text)).report)
        .at(-1);
      assert.deepEqual(
        [kept.kind, kept.mode, kept.variant, kept.game ?? null, kept.text],
        ["feedback", "solo", variant, game, "More of this, please."],
      );
      assert.match(kept.engine, /^4\.1\./);
      await page.click("[data-test=report-done]");
      assert.equal(await page.locator("[data-test=report-card]").count(), 0);
      if (game) {
        const at = await now();
        await page.waitForTimeout(250);
        assert.ok((await now()) > at, "the race goes on");
      }
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });
