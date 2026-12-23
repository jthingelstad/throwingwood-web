// Both end cards of Speed Kubb as the game's row comes in, on the modes' own page
// (/modes-dev/): held while it is checked, then nobody's or the winner's.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import fixtures from "../../src/modes/speed/fixtures.js";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/speed-too-close-card.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;
let site;
before(async () => {
  if (available) site = await serve();
});
after(() => site?.close());

const CLOSE = { won: null, how: "too-close", chips: 5 };
// (the race's row has this racer's own finish: the best is kept only from that run)
const WIN = fixtures.steps.find((s) => s.label === "I win").view.lanes.A;
const KING = { won: true, how: "king", chips: 20, time: WIN.time };

for (const [label, row, won, held, then] of [
  ["I win", CLOSE, false, "Checking the finish", "Too close to call"],
  ["I win", KING, true, "Checking the finish", "You win"],
  [
    "Second game: the last two together",
    CLOSE,
    false,
    "Checking the finish",
    "Too close to call",
  ],
])
  browserTest(`${label}: ${held}, then ${then}`, async () => {
    const step = fixtures.steps.findIndex((s) => s.label === label) + 1;
    assert.ok(step, label);
    const page = await site.browser.newPage({
      viewport: { width: 320, height: 568 },
    });
    await page.goto(`${site.base}/modes-dev/?mode=speed&step=1`);
    await page.waitForSelector("body[data-ready='1']");
    await page.evaluate((n) => {
      const el = document.createElement("div");
      el.row = new Promise((r) => (window.answer = r));
      window.__modes.game.modeHost.actions.paid = () => el;
      window.__modes.go(n - 1);
    }, step);
    const card = page.locator(".sp-end-in");
    await card.waitFor();
    const read = () =>
      card.evaluate((el) => ({
        title: el.querySelector(".sp-end-title").textContent,
        name: el.getAttribute("aria-label"),
        won: el.classList.contains("sp-won"),
        best: el.querySelector(".sp-end-best")?.textContent ?? "",
        places: [...el.querySelectorAll(".many-table tbody td:first-child")]
          .slice(0, 3)
          .map((td) => td.textContent),
        wide: el.scrollWidth <= innerWidth,
        kept: localStorage.getItem("tw.speed.best.kingrace"),
      }));
    const first = await read();
    assert.equal(first.title, held);
    assert.equal(first.name, held);
    assert.equal(first.won, false);
    assert.equal(first.best, "");
    await page.evaluate((r) => window.answer(r), row);
    await page.waitForFunction(
      (t) => document.querySelector(".sp-end-title").textContent === t,
      then,
    );
    const last = await read();
    assert.equal(last.name, then);
    assert.equal(last.won, won);
    assert.equal(last.wide, true);
    if (last.places.length) assert.deepEqual(last.places, ["–", "–", "3"]);
    else assert.equal(last.kept != null, won, "a best only of a race won");
    await page.close();
  });
