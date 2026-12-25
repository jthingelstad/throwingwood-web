// What a person sees round a mode's game, in the real page: the card that picks a game, the
// menu, Power Kubb's list of moves, Kubb 99's block on a wide screen, the ends of a race and
// of Baseball Kubb, and the mode's card on the home.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/mode-screens-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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
async function player(width, height, locale = "en-US") {
  const phone = width < 900;
  const ctx = await site.browser.newContext({
    viewport: { width, height },
    locale,
    isMobile: phone,
    hasTouch: phone,
    serviceWorkers: "block",
  });
  const page = await ctx.newPage();
  const email = `screens${++who}@example.test`;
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
const open = (page, query) =>
  page.goto(
    `${site.base}/p/k7m2qx4pz9ab?solo=1&${query}&play=1&nohowto=1&social=accounts`,
  );
const aiming = (page) =>
  page.waitForFunction(
    () =>
      window.__kubb?.game?.need?.variant && window.__kubb.game.out?.aim != null,
    null,
    { timeout: 60000 },
  );
const box = (page, sel) =>
  page.$eval(sel, (el) => {
    const r = el.getBoundingClientRect();
    return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width };
  });

browserTest(
  "the card that picks a game: over the mode's own picture, a level in each game's box",
  { timeout: 120000 },
  async () => {
    const { ctx, page } = await player(390, 844);
    await open(page, "variant=speed");
    const rows = page.locator(".mode-games-row");
    await rows.first().waitFor({ timeout: 60000 });
    assert.equal(await rows.count(), 2);
    for (let i = 0; i < 2; i++)
      assert.equal(await rows.nth(i).locator(".mode-games-level").count(), 3);
    assert.match(
      await page.$eval(
        ".mode-games-scrim",
        (el) => getComputedStyle(el).backgroundImage,
      ),
      /url\(/,
    );
    // the first game plays at the level picked in its box
    await rows.first().locator("[data-level=pro]").tap();
    await rows.first().locator(".btn").tap();
    await aiming(page);
    assert.equal(
      await page.evaluate(() => window.__kubb.game.sideLook("B").name),
      "Pro Bot",
    );
    await ctx.close();
  },
);

browserTest(
  "Power Kubb: every move has its ground, and the menu names the engine that plays",
  { timeout: 120000 },
  async () => {
    const { ctx, page } = await player(390, 844);
    await open(page, "variant=power");
    await aiming(page);
    await page.locator("[data-test=power-meter]").tap();
    const row = page.locator(".pw-row[disabled]").first();
    await row.waitFor({ timeout: 10000 });
    const ground = await row.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    const alpha = /rgba\(.*,\s*([\d.]+)\)/.exec(ground)?.[1] ?? "1";
    assert.ok(Number(alpha) >= 0.9, ground);
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.querySelector(".menu-btn").click());
    const label = await page
      .locator("[data-test=menu-version-label]")
      .innerText();
    const plays = await page.evaluate(() => window.__kubb.game.engine.version);
    assert.ok(label.includes(plays), `${label}, played by ${plays}`);
    await ctx.close();
  },
);

browserTest(
  "Power Kubb in German on a phone: the list of moves ends inside the screen",
  { timeout: 120000 },
  async () => {
    const { ctx, page } = await player(390, 844, "de-DE");
    await open(page, "variant=power");
    await aiming(page);
    await page.locator("[data-test=power-meter]").tap();
    await page.locator(".pw-row").first().waitFor({ timeout: 10000 });
    assert.match(await page.locator(".pw-spend").textContent(), /schlie/i);
    // (past the rows' way in)
    await page.waitForTimeout(600);
    const tray = await box(page, "[data-test=power-tray]");
    assert.ok(tray.r <= 390, `the list ends at ${tray.r} px`);
    assert.ok(tray.w >= 250, `the list is ${tray.w} px wide`);
    await ctx.close();
  },
);

browserTest(
  "Kubb 99 on a wide screen: the block over the middle of the pitch, MENU clear of it",
  { timeout: 120000 },
  async () => {
    const { ctx, page } = await player(1440, 900);
    await open(page, "variant=speed&game=many");
    await page.waitForFunction(
      () => window.__kubb?.game?.racing && window.__kubb.game.raceNow() > 300,
      null,
      { timeout: 60000 },
    );
    await page.waitForTimeout(1300);
    const plate = await box(page, "[data-test=many-mine]");
    const menu = await box(page, ".menu-btn");
    assert.ok(plate.w >= 400, `the plate is ${plate.w} px`);
    // (the pitch is drawn beside the throw's rail, 280 px)
    const off = (plate.l + plate.r) / 2 - (1440 - 280) / 2;
    assert.ok(Math.abs(off) <= 12, `${off} px off the middle`);
    assert.ok(plate.l - menu.r >= 40, `MENU ${plate.l - menu.r} px from it`);
    await ctx.close();
  },
);

browserTest(
  "Kubb 99 on a wide screen: a throw's result stands under the block and its callout",
  { timeout: 120000 },
  async () => {
    const { ctx, page } = await player(1440, 900);
    await open(page, "variant=speed&game=many");
    await page.waitForSelector(".many-plate", { timeout: 60000 });
    for (const [w, h] of [
      [1600, 1000],
      [1440, 900],
      [1280, 800],
      [1120, 745],
      [1024, 700],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(400);
      const hit = await box(page, "[data-test=many-hit]");
      const verdict = await page.evaluate(
        () => document.querySelector(".center").getBoundingClientRect().top,
      );
      assert.ok(verdict >= hit.b, `${w}x${h}: ${verdict}, under ${hit.b}`);
    }
    await ctx.close();
  },
);

browserTest(
  "a race's end on a phone: the shade over the whole screen, the table's names and batons on it",
  { timeout: 120000 },
  async () => {
    const { default: fixtures } =
      await import("../../src/modes/speed/fixtures.ts");
    const ctx = await site.browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    for (const label of ["They win, a long name", "Second game: the end"]) {
      const step = fixtures.steps.findIndex((s) => s.label === label) + 1;
      await page.goto(`${site.base}/modes-dev/?mode=speed&step=${step}`);
      await page.waitForSelector("[data-test=speed-end] h2", {
        timeout: 60000,
      });
      // (the shade is the screen's, not the card's: no edge of it over the pitch)
      const shade = await page.$eval("[data-test=speed-end]", (el) => {
        const r = el.getBoundingClientRect();
        return [getComputedStyle(el).backgroundImage, r.width, r.height];
      });
      assert.match(shade[0], /gradient/);
      assert.deepEqual(shade.slice(1), [390, 844]);
      assert.equal(
        (await page.locator("[data-test=speed-rematch]").innerText()).trim(),
        "PLAY AGAIN",
      );
      if (label === "Second game: the end") continue;
      const last = await box(
        page,
        ".sp-splits tbody tr:last-child td:last-child",
      );
      assert.ok(last.r <= 390, `the batons end at ${last.r}`);
      // "Beginner Bot", whole
      const cut = await page.evaluate(() => {
        const words = [...document.querySelectorAll(".sp-name-word")];
        words[0].textContent = "Beginner";
        words[1].textContent = "Bot";
        return words.some((w) => w.scrollWidth > w.clientWidth);
      });
      assert.equal(cut, false);
    }
    await ctx.close();
  },
);

browserTest(
  "a mode's new badge levels: more than a row of them take another",
  { timeout: 60000 },
  async () => {
    const ctx = await site.browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    await page.goto(`${site.base}/modes-dev/?mode=baseball&step=1`);
    await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
    const seen = await page.evaluate(() => {
      const row = document.createElement("div");
      row.className = "mode-paid";
      row.style.width = "340px";
      row.innerHTML = `<div class="end-badges"><div class="end-badge-row">${'<span class="end-badge"><span class="end-coin" style="display:block;width:60px;height:60px"></span><span class="end-badge-name">Leadoff</span></span>'.repeat(6)}</div></div>`;
      (document.querySelector("#ui") ?? document.body).append(row);
      const r = row.querySelector(".end-badge-row");
      const edge = r.getBoundingClientRect();
      const all = [...r.children].map((b) => b.getBoundingClientRect());
      return all.filter(
        (b) => b.left >= edge.left - 1 && b.right <= edge.right + 1,
      ).length;
    });
    assert.equal(seen, 6);
    await ctx.close();
  },
);

browserTest(
  "the home's card of a mode has a picture of its own place",
  { timeout: 60000 },
  async () => {
    const { ctx, page } = await player(390, 844);
    await page.goto(`${site.base}/play/?social=accounts`);
    await page.locator("[data-test=modes-next]").tap({ timeout: 30000 });
    const src = await page
      .locator(".lk-mode-place")
      .getAttribute("src", { timeout: 10000 });
    assert.doesNotMatch(src, /bots/);
    await ctx.close();
  },
);

browserTest(
  "Baseball Kubb's card between halves goes when THROW is clicked, and THROW then throws",
  { timeout: 120000 },
  async () => {
    const { ctx, page } = await player(1440, 900);
    await open(page, "variant=baseball");
    await page.locator("[data-test=setup-go]").click({ timeout: 60000 });
    await aiming(page);
    const { default: fixtures } =
      await import("../../src/modes/baseball/fixtures.ts");
    const { view } = fixtures.steps.find(
      (s) => s.label === "Middle, survivors",
    );
    await page.evaluate((v) => {
      const host = window.__kubb.game.modeHost;
      host.play(
        v.events.filter((e) => e.kind === "half"),
        v,
      );
    }, view);
    const card = page.locator("[data-test=half-over]");
    await card.waitFor();
    const hint = page.locator("[data-test=look-hint][data-hand=throw]");
    // (the card goes by itself in the end: the press must be what ends it)
    await page.evaluate(() => {
      const at = (window.__ended = {});
      addEventListener("pointerdown", (e) => (at.press = e.timeStamp), true);
      const gone = new MutationObserver(() => {
        if (!document.querySelector("[data-test=half-over]"))
          at.gone ??= performance.now();
      });
      gone.observe(document.body, { childList: true, subtree: true });
    });
    await hint.click();
    await card.waitFor({ state: "detached" });
    const { press, gone } = await page.evaluate(() => window.__ended);
    assert.ok(gone - press < 1000, `gone ${gone - press} ms after the press`);
    await page.waitForFunction(() => !window.__kubb.game.modeHost.holding);
    assert.equal(
      await page.evaluate(() => !!window.__kubb.game.timedSwing),
      false,
      "the press that ends the card starts no throw",
    );
    await hint.click();
    await page.waitForFunction(
      () => window.__kubb.game.timedSwing?.phase === "descent",
    );
    await ctx.close();
  },
);

browserTest(
  "Baseball Kubb's lag names the bot as the score does, and says what its winner chose",
  { timeout: 120000 },
  async () => {
    const { ctx, page } = await player(390, 844);
    await open(page, "variant=baseball");
    await page.locator("[data-test=setup-go]").tap({ timeout: 60000 });
    // Use the hand's two marks. Fixed half-second presses can let down
    // every time without ever sending a baton.
    await page.locator("[data-test=look-hint][data-hand=throw]").tap();
    await page.waitForFunction(
      () => window.__kubb.game.timedSwing?.phase === "descent",
    );
    await page.evaluate(() => {
      const g = window.__kubb.game;
      const t = g.out.dial.timing;
      const turn = g.timedSwing.t0 + t.back / t.descent;
      g.throwButton(turn);
      g.throwButton(turn + (t.back + t.stop) / t.sweep);
    });
    const measured = await page.waitForFunction(() => {
      const words = window.__kubb.game.result?.restText ?? "";
      return / m\b/.test(words) && words;
    });
    const words = await measured.jsonValue();
    assert.match(words, /Beginner Bot/, words);
    const flash = page.getByText(/won the lag and bats (first|last)/);
    const mine = page.locator("[data-test=bat-last]");
    await flash.or(mine).first().waitFor({ timeout: 30000 });
    if (await mine.isVisible()) await mine.tap();
    await flash.waitFor({ timeout: 15000 });
    await ctx.close();
  },
);
