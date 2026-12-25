// A resignation on a shared pitch waits for its side's turn (the engine's rule): both
// players are told so meanwhile. Pitch server on this machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { makePitchCode } from "../../src/net/pitch-client.ts";
import { serve, VIEWPORTS, played, sit } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = fs.existsSync(chromium.executablePath());
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ stage4: true, verifier: true });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function join(code, options) {
  const ctx = await site.browser.newContext(options);
  await played(ctx);
  const page = await ctx.newPage();
  await page.goto(
    `${site.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(local.url)}`,
  );
  await page.waitForFunction(
    () => window.__kubb?.pitch?.room?.status === "open",
  );
  return page;
}
const line = (page, words) =>
  page.waitForFunction(
    (w) => {
      const el = document.querySelector("[data-test=net]");
      return !el.hidden && el.textContent.endsWith(w);
    },
    words,
    { timeout: 15000 },
  );

browserTest(
  "both players are told that a resignation waits for its turn",
  async () => {
    const code = makePitchCode();
    const host = await join(code, VIEWPORTS.desktop);
    const guest = await join(code, VIEWPORTS.portrait);
    await sit(host, "A");
    await sit(guest, "B");
    await host.waitForFunction(
      () => window.__kubb.pitch.room.doc.teams.B.length === 1,
    );
    await host.click("[data-test=lobby-start]");
    await host.waitForFunction(() => window.__kubb.game.phase === "aim");
    await guest.waitForFunction(() => window.__kubb.game.mode === "match");
    await guest.evaluate(() => window.__kubb.game.resign("B"));
    await line(guest, "YOU RESIGNED. THE GAME ENDS ON YOUR TURN.");
    await line(host, "RESIGNED. THE GAME ENDS ON THEIR TURN.");
    // upright, a throw's verdict stands under the line
    const at = await guest.evaluate(async () => {
      document.documentElement.classList.add("center-placed");
      await new Promise((done) => setTimeout(done, 200));
      const top = (s) => document.querySelector(s).getBoundingClientRect();
      return { center: top(".center").top, line: top(".net").bottom };
    });
    assert.ok(at.center >= at.line, JSON.stringify(at));
    if (process.env.KUBB_SHOTS) {
      await host.waitForTimeout(6000);
      await host.screenshot({ path: `${process.env.KUBB_SHOTS}/rs-host.png` });
      await guest.screenshot({
        path: `${process.env.KUBB_SHOTS}/rs-guest.png`,
      });
    }
    await host.context().close();
    await guest.context().close();
  },
);
