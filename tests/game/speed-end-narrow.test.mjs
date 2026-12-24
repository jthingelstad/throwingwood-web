// King Race's end page on narrow phones: Rematch and Home stay on the screen, and the
// splits fit beside the names (the end page from the development page's "I win" view).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";

let available = true;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/speed-end-narrow.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );

let env;
before(async () => {
  if (available) env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

for (const [w, h] of [
  [280, 653],
  [320, 568],
  [375, 667],
  [568, 320], // (on its side: the splits beside the time)
])
  test(
    `the end page fits a ${w}×${h} phone`,
    { skip: !available, timeout: 120000 },
    async () => {
      const ctx = await env.browser.newContext({
        viewport: { width: w, height: h },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(`${env.base}/modes-dev/?mode=speed&step=9`);
      await page.waitForSelector(".sp-end-go button", { timeout: 60000 });
      await page.waitForTimeout(800); // (the page's way in)
      const got = await page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const wrap = document.querySelector(".sp-splits-wrap");
        return {
          W: innerWidth,
          buttons: [...document.querySelectorAll(".sp-end-go button")].map(
            (b) => [box(b).left, box(b).right],
          ),
          table: box(document.querySelector(".sp-splits")).width,
          wrap: wrap.clientWidth,
          cells: [...document.querySelectorAll(".sp-splits tr")]
            .map((r) =>
              [...r.children]
                .map(
                  (c) =>
                    `${c.textContent}:${Math.round(c.getBoundingClientRect().width)}`,
                )
                .join(" "),
            )
            .join(" | "),
        };
      });
      assert.ok(got.buttons.length >= 2, "Rematch and Home");
      for (const [l, r] of got.buttons)
        assert.ok(l >= 0 && r <= got.W, `a button off the screen: ${l}..${r}`);
      assert.ok(
        got.table <= got.wrap + 1,
        `splits ${got.table} px in ${got.wrap}: ${got.cells}`,
      );
      assert.deepEqual(errors, []);
      await ctx.close();
    },
  );

// "<the longest name a player may type> wins" (the development page's last step)
for (const w of [280, 320])
  test(
    `a 24-letter winner's name stays on a ${w} px phone`,
    { skip: !available, timeout: 120000 },
    async () => {
      const ctx = await env.browser.newContext({
        viewport: { width: w, height: 640 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const page = await ctx.newPage();
      await page.goto(`${env.base}/modes-dev/?mode=speed&step=13`);
      await page.waitForSelector(".sp-end-title", { timeout: 60000 });
      await page.waitForTimeout(800);
      const got = await page.evaluate(() => {
        const el = document.querySelector(".sp-end-title");
        const rg = document.createRange();
        rg.selectNodeContents(el);
        const r = rg.getBoundingClientRect();
        return {
          text: el.textContent,
          left: r.left,
          right: r.right,
          W: innerWidth,
        };
      });
      assert.match(got.text, /Bartholomew Ravenscrofts wins/);
      assert.ok(
        got.left >= 0 && got.right <= got.W,
        `${got.text}: ${Math.round(got.left)}..${Math.round(got.right)} on ${got.W}`,
      );
      await ctx.close();
    },
  );

// How it plays on a phone held sideways (874×338, an iPhone 18 Pro's Safari): taller than
// the screen, it scrolls, and Got it can be reached and closes it
test(
  "How it plays closes on a phone held sideways",
  { skip: !available, timeout: 120000 },
  async () => {
    const ctx = await env.browser.newContext({
      viewport: { width: 874, height: 338 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await page.goto(`${env.base}/modes-dev/?mode=speed&step=3`);
    await page.getByRole("button", { name: "rules" }).click({ timeout: 60000 });
    const card = page.locator("[data-test=speed-how]");
    await card.waitFor();
    // the card's top, its heading, is on the screen, not cut off above it
    const top = await page.evaluate(
      () =>
        document
          .querySelector("[data-test=speed-how] h1")
          .getBoundingClientRect().top,
    );
    assert.ok(top >= 0, `the heading starts at ${Math.round(top)}`);
    await page.getByRole("button", { name: "Got it" }).tap({ timeout: 5000 });
    await card.waitFor({ state: "detached", timeout: 5000 });
    await ctx.close();
  },
);

// GAMES on the end card, where the other modes' end cards have it, beside Home
test(
  "the end card has GAMES beside Home",
  { skip: !available, timeout: 120000 },
  async () => {
    const ctx = await env.browser.newContext({
      viewport: { width: 375, height: 667 },
    });
    const page = await ctx.newPage();
    await page.goto(`${env.base}/modes-dev/?mode=speed&step=9`);
    const games = page.locator("[data-test=end-games]");
    await games.waitFor({ timeout: 60000 });
    assert.equal((await games.innerText()).trim(), "Games");
    const order = await page.$$eval(".sp-end-go button", (bs) =>
      bs.map((b) => b.innerText.trim()),
    );
    assert.equal(
      order.indexOf("Games"),
      order.indexOf("Home") + 1,
      order.join(", "),
    );
    await ctx.close();
  },
);

// A screen reader hears each lane in words, not only the clock
test(
  "a screen reader hears each lane: whose, kubbs down, batons",
  { skip: !available, timeout: 120000 },
  async () => {
    const ctx = await env.browser.newContext({
      viewport: { width: 375, height: 667 },
    });
    const page = await ctx.newPage();
    await page.goto(`${env.base}/modes-dev/?mode=speed&step=5`);
    await page.waitForSelector("[data-test=speed-lane-me]", { timeout: 60000 });
    const said = await page.locator("[data-test=speed-hud]").ariaSnapshot();
    assert.match(said, /You: \d of 5 kubbs down, \d+ batons?/, said);
    assert.match(said, /: \d of 5 kubbs down, \d+ batons?/g);
    assert.equal((said.match(/of 5 kubbs down/g) ?? []).length, 2, said);
    await ctx.close();
  },
);
