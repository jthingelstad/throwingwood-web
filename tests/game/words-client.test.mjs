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
  const and = {
    sv: "OCH",
    de: "UND",
    es: "Y",
    da: "OG",
    fr: "ET",
    nl: "EN",
  };
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".js"))) {
    const text = fs.readFileSync(`${dir}/${f}`, "utf8");
    for (const [code, word] of Object.entries(and))
      if (text.includes(`" AND ":" ${word} "`)) files[code] = `/assets/${f}`;
  }
  assert.equal(new Set(Object.values(files)).size, 6, "a file a language");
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

// catalog-page.ts waits 1, 3 and 9 s between its tries; here the waits are short.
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
      (sel) => !/Couldn’t load/.test(document.querySelector(sel)?.textContent),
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

browserTest(
  "under the language, a wrong translation can be reported, and says which",
  async () => {
    const sent = [];
    const page = await open(
      env,
      `/settings/?api=${encodeURIComponent(`${env.base}/api/`)}`,
      "portrait",
      {
        context: { locale: "da-DK" },
        routes: {
          "**/api/report": (route) => {
            sent.push(route.request().postDataJSON().r);
            return route.fulfill({ json: { ok: true } });
          },
        },
      },
    );
    await heading(page, "Indstillinger");
    const link = page.locator("[data-test=translation-wrong]");
    await link.click();
    const card = page.locator("[data-test=report-card]");
    await card.waitFor();
    assert.equal(await page.locator(".report-kind").count(), 0);
    // Escape closes the card and leaves Settings where it is
    await page.keyboard.press("Escape");
    await card.waitFor({ state: "detached" });
    assert.match(page.url(), /\/settings\//);
    await link.click();
    await page.fill("[data-test=report-text]", "KAST lyder forkert");
    await page.click("[data-test=report-send]");
    await page.click("[data-test=report-done]");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].language, "da");
    assert.equal(sent[0].mode, "settings");
    assert.equal(sent[0].text, "KAST lyder forkert");
    // English is what the game is written in: nothing to report there
    await page.locator("[data-test=settings-language] [data-value=en]").click();
    await heading(page, "Settings");
    assert.equal(await link.count(), 0);
    // the same from Home's Settings
    await page.locator("[data-test=settings-language] [data-value=nl]").click();
    await heading(page, "Instellingen");
    await page.goto(
      `${env.base}${HOME}&api=${encodeURIComponent(`${env.base}/api/`)}`,
    );
    await page.click("[data-test=home-settings]");
    await link.click();
    await card.waitFor();
    await page.fill("[data-test=report-text]", "WORP");
    await page.click("[data-test=report-send]");
    await page.click("[data-test=report-done]");
    assert.equal(sent.at(-1).language, "nl");
    await page.context().close();
  },
);
