// Each language's words are a file of their own (tools/words.mjs): a player reading
// English downloads none, and one reading Swedish has the page in Swedish from the start.
import assert from "node:assert/strict";
import fs from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { open, serve } from "./browser.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/words-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let env;
const files = {}; // each language's words' file
before(async () => {
  if (!available) return;
  env = await serve({ stage4: true });
  const dir = `${env.root}/assets`;
  const and = { sv: "OCH", de: "UND", es: "Y" };
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".js"))) {
    const text = fs.readFileSync(`${dir}/${f}`, "utf8");
    for (const [code, word] of Object.entries(and))
      if (text.includes(`" AND ":" ${word} "`)) files[code] = `/assets/${f}`;
  }
  assert.equal(new Set(Object.values(files)).size, 3, "a file a language");
});
after(() => env?.close());

const HOME = "/play/?nohowto=1";
const asked = async (page) =>
  (
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((r) => new URL(r.name).pathname),
    )
  ).filter((p) => Object.values(files).includes(p));
const PLAY = "[data-test=look-backyard-play]";

browserTest("English asks for no other language's words", async () => {
  const page = await open(env, HOME, "portrait");
  await page.waitForSelector(PLAY);
  assert.deepEqual(await asked(page), []);
  await page.context().close();
});

browserTest(
  "a Swedish phone opens in Swedish, never in English first",
  async () => {
    const page = await open(env, HOME, "portrait", {
      context: { locale: "sv-SE" },
      init: (sel) => {
        window.__first = null;
        new MutationObserver(() => {
          const b = document.querySelector(sel);
          if (b?.textContent.trim()) window.__first ??= b.textContent.trim();
        }).observe(document, { childList: true, subtree: true });
      },
      initArg: PLAY,
    });
    await page.waitForSelector(PLAY);
    assert.match(await page.evaluate(() => window.__first), /^SPELA/i);
    assert.equal(
      await page.evaluate(() => document.documentElement.lang),
      "sv",
    );
    assert.deepEqual(await asked(page), [files.sv]);
    await page.context().close();
  },
);

browserTest(
  "without its words the page opens in English, and changes when they come",
  async () => {
    let refused = 0;
    const page = await open(env, HOME, "portrait", {
      context: { locale: "sv-SE" },
      routes: {
        [`**${files.sv}`]: (route) =>
          refused++ < 1 ? route.abort() : route.continue(),
      },
    });
    await page.waitForFunction(
      (sel) => /^SPELA/i.test(document.querySelector(sel)?.textContent.trim()),
      PLAY,
      { timeout: 30000 },
    );
    assert.ok(refused >= 2);
    await page.context().close();
  },
);

// catalog-page.js waits 1, 3 and 9 s between its tries; here the waits are short.
const hurry = () => {
  const real = window.setTimeout;
  window.setTimeout = (fn, ms, ...rest) =>
    real(fn, [1000, 3000, 9000].includes(ms) ? 20 : ms, ...rest);
};
const NOTE = "[data-test=settings-language] [role=status]";
const heading = (page, words) =>
  page.waitForFunction(
    (words) =>
      document
        .querySelector("[data-test=settings] h1")
        ?.textContent.includes(words),
    words,
    { timeout: 10000 },
  );

browserTest(
  "a language that did not load says so, and picking it again tries again",
  async () => {
    let blocked = true;
    let asks = 0;
    const page = await open(env, "/settings/", "portrait", {
      init: hurry,
      routes: {
        [`**${files.sv}`]: (route) => {
          asks++;
          return blocked ? route.abort() : route.continue();
        },
      },
    });
    const swedish = page.locator(
      "[data-test=settings-language] [data-value=sv]",
    );
    await swedish.click();
    await page.waitForFunction(
      (sel) => /Couldn’t load/.test(document.querySelector(sel)?.textContent),
      NOTE,
    );
    assert.equal(asks, 4);
    await heading(page, "Settings");
    // refused again: it is asked for again, and says so again
    await swedish.click();
    await page.waitForFunction(
      (sel) => /Saved on/.test(document.querySelector(sel)?.textContent),
      NOTE,
    );
    await page.waitForFunction(
      (sel) => /Couldn’t load/.test(document.querySelector(sel)?.textContent),
      NOTE,
    );
    assert.equal(asks, 8);
    blocked = false;
    await swedish.click();
    await heading(page, "Inställningar");
    assert.doesNotMatch(await page.locator(NOTE).innerText(), /hämta/);
    await page.context().close();
  },
);

browserTest(
  "the network coming back brings the words that did not load",
  async () => {
    let blocked = true;
    let asks = 0;
    const page = await open(env, "/settings/", "portrait", {
      context: { locale: "sv-SE" },
      init: hurry,
      routes: {
        [`**${files.sv}`]: (route) => {
          asks++;
          return blocked ? route.abort() : route.continue();
        },
      },
    });
    await page.waitForFunction(
      (sel) => /Couldn’t load/.test(document.querySelector(sel)?.textContent),
      NOTE,
    );
    assert.equal(asks, 4);
    blocked = false;
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await heading(page, "Inställningar");
    await page.context().close();
  },
);

browserTest(
  "a language read before is there offline, and so are the others",
  async () => {
    const page = await open(env, HOME, "portrait", {
      context: { locale: "sv-SE" },
      init: () => localStorage.setItem("kubb:testSw", '"on"'),
    });
    await page.waitForFunction(
      () => !!navigator.serviceWorker.controller,
      null,
      { timeout: 30000 },
    );
    await page.context().setOffline(true);
    await page.goto(`${env.base}/settings/`);
    await heading(page, "Inställningar");
    await page.locator("[data-test=settings-language] [data-value=de]").click();
    await heading(page, "Einstellungen");
    await page.context().close();
  },
);
