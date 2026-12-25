// The picture behind the home (docs/MODES.md "Home", src/ui/look/scenery.ts) in a browser:
// what is fetched for whom, and that one mode's picture stays until the next one's is over
// it. Pitch server and api on this machine; `flags` are the modes every account has now.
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
    "# tests/game/modes-home-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const flags = ["baseball"];
let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: flags });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

// The home of a new account that has `modes`, with every picture it asked for.
async function home(t, modes, options = {}) {
  flags.splice(0, flags.length, ...modes);
  const ctx = await site.browser.newContext({
    ...VIEWPORTS.portrait,
    ...options,
  });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  const send = async (method, path, data) => {
    const r = await page.request[method](`${site.base}/api/account/${path}`, {
      data,
    });
    assert.ok(r.ok(), `${path} ${r.status()}`);
  };
  const email = `home${local.mails.length}@example.test`;
  await send("post", "start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await send("post", "verify", { email, code });
  await send("put", "card", { name: "Ada Birch", king: "snow", city: null });
  const asked = new Set();
  page.on("request", (r) => {
    if (r.url().includes("home-background")) asked.add(r.url());
  });
  await page.goto(`${site.base}/play/?social=accounts`);
  return { page, asked };
}
const layers = (page) => page.locator(".lk-scenery-layer");
const pictures = (page) =>
  page
    .locator(".lk-scenery img")
    .evaluateAll((all) => all.map((i) => i.getAttribute("src")));

browserTest(
  "an account with no modes has the Park, and none of the pictures",
  async (t) => {
    const { page, asked } = await home(t, []);
    await page.waitForSelector("[data-test=look-hello]");
    // the account is heard: its tabs are there
    await page.waitForSelector("[data-tab=you]");
    await page.waitForLoadState("networkidle");
    assert.equal(await layers(page).count(), 0);
    assert.equal(await page.locator("[data-test=modes]").count(), 0);
    assert.deepEqual([...asked], []);
  },
);

browserTest(
  "an account with one mode fetches its picture and Kubb's, and there is always one shown",
  async (t) => {
    const { page, asked } = await home(t, ["baseball"]);
    await page.waitForSelector(".lk-scenery img");
    await page.waitForLoadState("networkidle");
    assert.equal(asked.size, 2);
    const [kubb] = await pictures(page);
    // every number of layers there is, from here on, and how solid the lowest one is
    await page.evaluate(() => {
      window.seen = [];
      const look = () => {
        const all = [...document.querySelectorAll(".lk-scenery-layer")];
        window.seen.push([
          all.length,
          all.length ? Number(getComputedStyle(all[0]).opacity) : 0,
        ]);
        requestAnimationFrame(look);
      };
      look();
    });
    // three at once: the last one picked is where it ends
    for (let i = 0; i < 3; i++) await page.click("[data-test=modes-next]");
    await page.waitForFunction(
      (kubb) => {
        const all = [...document.querySelectorAll(".lk-scenery img")];
        return all.length === 1 && all[0].getAttribute("src") !== kubb;
      },
      kubb,
      { timeout: 10000 },
    );
    assert.equal(
      await page.locator("[data-test=mode-now]").getAttribute("data-mode"),
      "baseball",
    );
    const seen = await page.evaluate(() => window.seen);
    assert.ok(
      seen.every(([n, solid]) => (n === 1 || n === 2) && solid === 1),
      "the picture under the fade stays whole",
    );
    assert.equal(asked.size, 2);
    // another tab hides it
    await page.click("[data-tab=you]");
    assert.equal(await page.locator(".lk-scenery").isVisible(), false);
  },
);

browserTest("with reduced motion the next picture does not fade", async (t) => {
  const { page } = await home(t, ["power"], { reducedMotion: "reduce" });
  await page.waitForSelector(".lk-scenery img");
  await page.waitForLoadState("networkidle");
  await page.click("[data-test=modes-next]");
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelector(".lk-scenery").getAnimations({ subtree: true })
          .length,
    ),
    0,
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".lk-scenery-layer").length === 1,
  );
});

browserTest(
  "a wide screen has the picked mode in the middle of its height, clear of everything round it",
  async (t) => {
    const { page } = await home(t, ["baseball", "speed"], {
      reducedMotion: "reduce",
    });
    await page.waitForSelector("[data-test=modes-next]");
    for (const [width, height, centred] of [
      [1440, 900, true],
      [2560, 1440, true],
      [1280, 720, false],
      [1100, 600, false],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForSelector(".lk-wide");
      for (let i = 0; i < 3; i++) {
        const at = await page.evaluate(() => {
          const box = (el) => {
            const r = el.getBoundingClientRect();
            return { l: r.left, r: r.right, t: r.top, b: r.bottom };
          };
          // (the greeting's box runs across the screen: its words)
          const words = document.createRange();
          words.selectNodeContents(
            document.querySelector("[data-test=look-hello]"),
          );
          const all = (sel) => [...document.querySelectorAll(sel)].map(box);
          return {
            whole: all(".lk-modes")[0],
            parts: all(
              ".lk-modes :is(.lk-mode-art, .lk-mode-name, .lk-mode-line, .lk-arrow)",
            ),
            round: [
              box(words),
              ...all(".lk-widebar"),
              ...all(".lk-play-main:not([hidden]) > *"),
            ],
          };
        });
        const middle = (at.whole.t + at.whole.b) / 2;
        const size = `${width}x${height}`;
        if (centred)
          assert.ok(Math.abs(middle - height / 2) <= 1, `${size}: ${middle}`);
        for (const p of at.parts)
          for (const o of at.round)
            assert.ok(
              p.r <= o.l || p.l >= o.r || p.b <= o.t || p.t >= o.b,
              `${size}: ${JSON.stringify(p)} on ${JSON.stringify(o)}`,
            );
        await page.click("[data-test=modes-next]");
      }
    }
  },
);

browserTest("Speed Kubb's card names both its games, over PLAY", async (t) => {
  const { page } = await home(t, ["speed"]);
  await page.click("[data-test=modes-next]");
  assert.match(
    await page.locator("[data-test=mode-card-line]").innerText(),
    /^King Race or Kubb 99/,
  );
  assert.equal(await page.locator("[data-test=mode-play]").innerText(), "PLAY");
});
