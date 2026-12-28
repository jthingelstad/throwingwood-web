// Baseball's kubb left standing, placed by hand in the real page (src/game/placement.ts),
// and the red kubb that must fall first. The positions are the engine's own, from scripted
// games: side A with three kubbs to place, and side A at bat with a field kubb on the line.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS } from "./browser.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/baseball-place-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;
const snaps = JSON.parse(
  fs.readFileSync("tests/fixtures/baseball-place-4.1.json", "utf8"),
);
// (made on 4.1, whose Baseball 4.3 plays the same: read as this page's own)
for (const name of ["place", "first"])
  snaps[name] = snaps[name].replace('"match":"4.1"', '"match":"4.3"');

let site;
before(async () => {
  if (available) site = await serve({ stage4: true });
});
after(async () => {
  await site?.close();
});

async function open(t, options, snap) {
  const ctx = await site.browser.newContext(options);
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route("**/api/**", (r) =>
    r.fulfill({ status: 404, json: { error: "none" } }),
  );
  await page.goto(
    `${site.base}/p/k7m2qx4p?solo=1&variant=baseball&play=1&nohowto=1`,
  );
  await page.click("[data-test=setup-go]");
  await page.waitForFunction(() => window.__kubb?.game?.need);
  await page.evaluate((s) => window.__kubb.game.adopt(s), snap);
  return page;
}

const at = (page) => page.evaluate(() => window.__kubb.game.punishAt.x);
const place = (page) =>
  page.evaluate(() => window.__kubb.game.need?.variant?.place ?? null);

browserTest(
  "kubbs left standing are placed one by one, by a drag and by the arrows",
  async (t) => {
    const page = await open(t, VIEWPORTS.portrait, snaps.place);
    // the card between halves is read first
    assert.equal(await page.locator("[data-test=punish]").count(), 0);
    await page.click("[data-test=half-go]");
    const panel = page.locator("[data-test=punish]");
    await panel.waitFor();
    assert.match(await panel.innerText(), /3 KUBBS TO PLACE/);
    const first = await place(page);
    assert.equal(await at(page), first.at.x);

    // the arrows, a step at a time
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    assert.ok(Math.abs((await at(page)) - (first.at.x + 0.1)) < 1e-6);

    // a drag along the line, and one far past its end
    const { width, height } = VIEWPORTS.portrait.viewport;
    const y = height * 0.5;
    const drag = async (x) => {
      await page.mouse.move(width * 0.5, y);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.up();
      return at(page);
    };
    const free = (x, spans) =>
      spans.some((s) => x >= s.x0 - 1e-9 && x <= s.x1 + 1e-9);
    assert.ok(free(await drag(width * 0.6), first.free));
    const end = await drag(width - 2);
    assert.equal(end, Math.max(...first.free.map((s) => s.x1)));

    for (const left of [2, 1]) {
      const x = await at(page);
      await page.click("[data-test=place]");
      await page.waitForFunction(
        (n) => window.__kubb.game.need?.variant?.place?.left === n,
        left,
      );
      // where it stands now is taken
      assert.equal(free(x, (await place(page)).free), false);
    }
    assert.match(await panel.innerText(), /ONE KUBB TO PLACE/);
    await page.click("[data-test=place]");
    await page.waitForFunction(() => window.__kubb.game.phase === "aim");
    assert.equal(await panel.count(), 0);
  },
);

browserTest(
  "a field kubb on the baseline is red and said to come first",
  async (t) => {
    const page = await open(t, VIEWPORTS.portrait, snaps.first);
    const line = page.locator("[data-test=hit-first]");
    await line.waitFor();
    assert.equal(await line.innerText(), "Hit the red kubb first");
    const red = await page.evaluate(() => {
      const g = window.__kubb.game;
      return g.stage.look
        .pieces(g.items)
        .filter((i) => i.wood)
        .map((i) => i.id);
    });
    assert.deepEqual(
      red,
      await page.evaluate(() =>
        window.__kubb.game.need.variant.first.map((k) => k.id),
      ),
    );
  },
);
