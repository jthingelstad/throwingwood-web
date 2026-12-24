// A mode's cards over the pitch (a question, the end, a race's pause) and the modes'
// picker on the home, worked by a controller and by the keyboard, and named for a screen
// reader. The pad is the page's own, pressed and let go between two polls.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/mode-cards-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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

const fakePad = () => {
  const pad = {
    index: 0,
    connected: true,
    id: "Xbox",
    mapping: "standard",
    buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
    axes: [0, 0, 0, 0],
    timestamp: 0,
  };
  let input = null;
  let on = false;
  window.pushPad = (control) => {
    on = true;
    input = { control, down: true };
  };
  window.padIdle = () => !input;
  Object.defineProperty(navigator, "getGamepads", {
    value: () => {
      if (input) {
        pad.buttons[input.control].pressed = input.down;
        pad.timestamp = performance.now();
        if (input.down) input.down = false;
        else input = null;
      }
      return on ? [pad] : [];
    },
  });
};
const A = 0;
const [LEFT, RIGHT] = [14, 15];

let who = 0;
async function player() {
  const ctx = await site.browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(fakePad);
  const email = `cards${++who}@example.test`;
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
  const press = async (n) => {
    await page.evaluate((b) => window.pushPad(b), n);
    await page.waitForFunction(() => window.padIdle());
  };
  return { ctx, page, errors, press };
}
async function play(page, variant) {
  await page.goto(
    `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=${variant}&play=1&nohowto=1&social=accounts`,
  );
  const go = page.locator("[data-test=setup-go]");
  const on = page.waitForFunction(
    () => window.__kubb?.game?.need?.variant && window.__kubb.game.out?.aim,
    null,
    { timeout: 60000 },
  );
  await Promise.race([on, go.waitFor({ timeout: 60000 }).catch(() => {})]);
  if (await go.isVisible()) await go.click();
  await on;
}
const at = (page) => page.evaluate(() => document.activeElement.dataset.test);

browserTest("a controller answers Baseball's lag", async () => {
  const { ctx, page, errors, press } = await player();
  await play(page, "baseball");
  const { default: fixtures } =
    await import("../../src/modes/baseball/fixtures.js");
  const { view, need } = fixtures.steps.find((s) => s.label === "Choose");
  await page.evaluate(
    ([v, n]) => {
      const { game } = window.__kubb;
      window.__said = [];
      game.modeHost.act = (a) => (window.__said.push(a), { ok: true });
      game.mayAct = () => true;
      game.phase = "wait";
      game.modeHost.parts.hud.update(v, { ...game.need, ...n });
    },
    [view, need],
  );
  await page.waitForSelector("[data-test=lag-choice]");
  assert.equal(
    await page.evaluate(() => {
      const bar = document.querySelector("#ui > .emote-bar");
      bar.hidden = false;
      return getComputedStyle(bar).display;
    }),
    "none",
    "no emote button beside the card",
  );
  assert.equal(await at(page), "bat-last");
  await press(LEFT);
  assert.equal(await at(page), "bat-first", "the other answer");
  await press(RIGHT);
  assert.equal(await at(page), "bat-last");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await at(page), "bat-first", "the arrow keys too");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.equal(await at(page), "bat-first", "Tab stays on the card");
  await press(A);
  assert.deepEqual(await page.evaluate(() => window.__said), [
    { act: "choose", bat: "first" },
  ]);
  // MENU is still Escape's, and stands over the card
  await page.keyboard.press("Escape");
  // (it takes the focus a moment after it shows)
  await page.waitForFunction(() =>
    document.querySelector(".menu-scrim")?.contains(document.activeElement),
  );
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const [variant, card, first] of [
  ["baseball", "[data-test=final]", "end-again"],
  ["power", "[data-test=power-end]", "end-again"],
  ["speed&game=kingrace", ".sp-end-in", "speed-rematch"],
  ["speed&game=many", ".sp-end-in", "speed-rematch"],
])
  browserTest(
    `the end of ${variant} is a named dialog a controller can work`,
    async () => {
      const { ctx, page, errors, press } = await player();
      await play(page, variant);
      await page.evaluate(() => {
        const { game } = window.__kubb;
        window.__went = [];
        for (const id of ["again", "home", "games"])
          game.modeHost.actions[id] = () => window.__went.push(id);
      });
      if (variant === "baseball") {
        // (its game opens on the lag, where a resignation waits for the baton: a fixture's)
        const { default: fixtures } =
          await import("../../src/modes/baseball/fixtures.js");
        const { view, need } = fixtures.steps.find((s) => s.label === "Final");
        await page.evaluate(
          ([v, n]) => {
            const { game } = window.__kubb;
            game.phase = "over";
            game.need = { ...n, variant: v };
            game.modeHost.view = v;
            game.modeHost.showEnd();
          },
          [view, need],
        );
      } else await page.evaluate(() => window.__kubb.game.resign("A"));
      await page.waitForSelector(card, { timeout: 30000 });
      // (the second race's end is drawn again once its result is in)
      const { role, name, title } = await page.$eval(card, (el) => ({
        role: el.getAttribute("role"),
        name: el.getAttribute("aria-label"),
        title: el.querySelector("h1, h2").textContent,
      }));
      assert.equal(role, "dialog");
      assert.equal(name, title);
      assert.equal(await at(page), first);
      const seen = new Set();
      for (let i = 0; i < 4; i++) {
        await press(5);
        seen.add(await at(page));
      }
      assert.deepEqual(
        [...seen].sort(),
        ["end-games", "end-home", first].sort(),
        "every way on, and nothing behind the card",
      );
      assert.deepEqual(errors, []);
      await ctx.close();
    },
  );

browserTest(
  "the modes' picker keeps the focus, and Escape closes it",
  async () => {
    const { ctx, page, errors } = await player();
    await page.goto(`${site.base}/play/?social=accounts`);
    await page.locator("[data-test=mode-now]").click({ timeout: 60000 });
    const picker = page.locator("[data-test=modes-all]");
    await picker.waitFor();
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press("Tab");
      assert.ok(
        await picker.evaluate((el) => el.contains(document.activeElement)),
        `Tab ${i + 1} left the picker`,
      );
    }
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "detached", timeout: 5000 });
    assert.deepEqual(errors, []);
    await ctx.close();
  },
);
