// A brand-new player's Home (docs/MODES.md "Who may open one"): every mode is there, locked,
// and starts nothing by a tap, the keyboard or Home's address. A finished game opens them on
// the page as it stands. All on this machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/modes-locked-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;
const SHOTS = process.env.KUBB_SHOTS; // a folder for pictures of what it sees
const LINE = "Finish a game of Kubb to open this mode.";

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

const HOME = "/play/?social=accounts";
async function visit(t, viewport, path = HOME) {
  const ctx = await site.browser.newContext({
    ...viewport,
    reducedMotion: "reduce",
  });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  await page.goto(site.base + path);
  await page.waitForSelector("[data-test=modes]");
  return { ctx, page };
}
const get = (page, id) => page.locator(`[data-test=${id}]`);
const now = (page) => get(page, "mode-now").getAttribute("data-mode");
// what a mode's game would need: a link to it, or a page that is not Home
async function nothingStarted(page) {
  assert.equal(new URL(page.url()).pathname, "/play/");
  assert.equal(await page.locator("a[href*='variant=']").count(), 0);
}

for (const [size, viewport] of [
  ["phone", VIEWPORTS.portrait],
  ["desktop", VIEWPORTS.desktop],
])
  browserTest(
    `a new player's Home has every mode, locked, on a ${size}`,
    { timeout: 120000 },
    async (t) => {
      const { page } = await visit(t, viewport);
      const shot = (name) =>
        SHOTS
          ? page.screenshot({ path: `${SHOTS}/locked-${size}-${name}.png` })
          : null;
      assert.equal(await now(page), "kubb");
      assert.ok(await get(page, "look-backyard-play").isVisible());
      await page.waitForLoadState("networkidle");
      await shot("home");

      await get(page, "mode-now").click();
      const tiles = page.locator("[data-test=modes-all] [data-mode]");
      const ids = await tiles.evaluateAll((all) =>
        all.map((e) => [e.dataset.mode, e.getAttribute("aria-disabled")]),
      );
      assert.deepEqual(ids[0], ["kubb", null]);
      for (const id of ["baseball", "power", "speed"])
        assert.ok(
          ids.some(([i, off]) => i === id && off === "true"),
          id,
        );
      // every one of them is whole, in the smallest wide window too
      const { width, height } = page.viewportSize();
      for (const w of size === "desktop" ? [1100, width] : [width]) {
        await page.setViewportSize({ width: w, height });
        const boxes = await page
          .locator("[data-test=modes-all] .lk-mode-name")
          .evaluateAll((all) =>
            all.map((e) => {
              const r = e.getBoundingClientRect();
              return [r.left, r.right, r.top];
            }),
          );
        boxes.forEach(([left, right, top], i) => {
          const next = boxes[i + 1];
          assert.ok(left >= 0 && right <= w, `${w}: ${left} to ${right}`);
          if (next?.[2] === top) assert.ok(right <= next[0], `${w}: ${i}`);
        });
      }
      await shot("all");
      // the keyboard reaches a locked one, and Enter only says the line
      await page.locator("[data-mode=power][aria-disabled]").focus();
      await page.keyboard.press("Enter");
      const said = page.locator("[data-test=modes-all] [role=status]");
      assert.equal(await said.textContent(), LINE);
      await nothingStarted(page);
      await get(page, "modes-close").click();
      assert.equal(await now(page), "kubb");

      for (const [id] of ids.slice(1)) {
        await get(page, "modes").focus();
        await page.keyboard.press("ArrowRight");
        assert.equal(await now(page), id);
        assert.equal(await get(page, "mode-locked-line").textContent(), LINE);
        const card = get(page, "mode-locked");
        assert.equal(await card.locator("a, button").count(), 0);
        await nothingStarted(page);
        const label = await get(page, "modes").getAttribute("aria-label");
        assert.ok(label.includes(LINE), "a screen reader hears why");
        const [a, b] = [await card.boundingBox(), page.viewportSize()];
        assert.ok(a.y + a.height <= b.height, "the card is in view");
        await shot(id);
      }
      // only looked at: Home comes back to Kubb
      await page.reload();
      await page.waitForSelector("[data-test=modes]");
      assert.equal(await now(page), "kubb");
    },
  );

browserTest(
  "Home's address cannot open a locked mode, and a finished game opens them with no reload",
  { timeout: 120000 },
  async (t) => {
    const { ctx, page } = await visit(
      t,
      VIEWPORTS.portrait,
      `${HOME}&variant=power&play=1#mode-games`,
    );
    assert.equal(await now(page), "kubb");
    assert.equal(await get(page, "mode-games").count(), 0);
    await nothingStarted(page);
    await get(page, "modes-next").click();
    const id = await now(page);
    await get(page, "mode-locked").waitFor();
    await page.evaluate(() => (window.same = true));

    // throws alone do not; a finished match does, here in another tab
    const other = await ctx.newPage();
    await other.goto(site.base + HOME);
    const progress = (value) =>
      other.evaluate(
        (v) => localStorage.setItem("kubb:handProgress", JSON.stringify(v)),
        value,
      );
    await progress({ throws: 9 });
    await page.waitForTimeout(300);
    assert.equal(await get(page, "mode-locked").count(), 1);
    await progress({ throws: 9, finished: true });
    await get(page, "mode-play").waitFor();
    assert.equal(
      await now(page),
      id,
      "the one looked at is the one that opens",
    );
    assert.equal(await get(page, "mode-locked").count(), 0);
    assert.equal(await page.evaluate(() => window.same), true, "no reload");
    await get(page, "mode-now").click();
    assert.equal(
      await page.locator("[data-test=modes-all] [aria-disabled]").count(),
      0,
    );
  },
);

browserTest(
  "a paused mode stays hidden from a new player, and a link opens a locked one",
  { timeout: 120000 },
  async (t) => {
    const ctx = await site.browser.newContext({ ...VIEWPORTS.portrait });
    t.after(() => ctx.close());
    const page = await ctx.newPage();
    await page.route("**/api/modes", (r) =>
      r.fulfill({
        json: {
          engine: "4.1",
          public: ["baseball", "speed", "power"],
          beta: [],
          disabled: ["power"],
        },
      }),
    );
    await page.goto(site.base + HOME);
    await page.waitForFunction(
      () => !!localStorage.getItem("kubb:publicModes"),
    );
    await page.reload();
    await get(page, "mode-now").click();
    const tiles = page.locator("[data-test=modes-all] [data-mode]");
    const ids = await tiles.evaluateAll((all) =>
      all.map((e) => e.dataset.mode),
    );
    assert.ok(ids.includes("baseball") && !ids.includes("power"), ids.join());
    await page.goto(
      `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=baseball&play=1&nohowto=1`,
    );
    await page.waitForSelector("[data-test=setup-go]", { timeout: 60000 });
  },
);
