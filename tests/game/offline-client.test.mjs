// The installed game plays offline (src/site/pwa.mjs, src/sw/service-worker.js,
// docs/CLIENT.md "Installed and offline"): once the launcher has been opened, the
// service worker has the game's pages, client, engine and sounds, so with the network
// gone practice, a match against the computer and watching it all start, a shared
// pitch says it needs the internet, and the launcher says what still works. A new
// build's worker replaces the older cache.
//
// The worker registers only on the game's host; here the `testSw` pref asks for it
// (public/js/pwa.js).
import { execFileSync } from "node:child_process";
import { test as nodeTest } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { played, serve, VIEWPORTS } from "./browser.mjs";

let available = false;
try {
  available = existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/offline-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const test = available ? nodeTest : nodeTest.skip;

const CODE = "abcdefghjkmn";

test("the installed game: offline play, the pitch's message, a new build's cache", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.phone });
    await ctx.addInitScript(() => {
      localStorage.setItem("kubb:testSw", '"on"');
      localStorage.setItem("kubb:throwsMade", "1");
      localStorage.setItem("kubb:howtoSeen", "true");
    });
    const page = await ctx.newPage();
    await page.goto(`${env.base}/play/`);
    // the worker installs (every page and file cached) and takes the page
    await page.waitForFunction(
      () => !!navigator.serviceWorker.controller,
      null,
      {
        timeout: 30000,
      },
    );
    // one build's cache, beside the emotes' lasting one (src/net/preload.js)
    const first = await page.evaluate(async () =>
      (await caches.keys()).filter((k) => k.startsWith("kubb-")),
    );
    assert.equal(first.length, 1);
    assert.match(first[0], /^kubb-[0-9a-f]{16}$/);
    const sw = await fs.readFile(`${env.root}/sw.js`, "utf8");
    const build = JSON.parse(sw.match(/const BUILD = (\{.*\});/)[1]);
    const cached = await page.evaluate(
      async (name) =>
        (await (await caches.open(name)).keys()).map(
          (r) => new URL(r.url).pathname,
        ),
      first[0],
    );
    for (const url of [...build.pages, ...build.files])
      assert.ok(cached.includes(url), `${url} is cached`);
    assert.equal(
      await page.locator("[data-test=pick-offline]").count(),
      0,
      "online, Pick a pitch says nothing of a signal",
    );

    // the network gone: the page is told, and the server stops answering
    await ctx.setOffline(true);
    const closed = new Promise((r) => env.server.close(r));
    env.server.closeAllConnections();
    await closed;

    // Pick a pitch from the cache: the list dims and says so, the Backyard still plays
    await page.goto(`${env.base}/play/#pitches`);
    await page
      .locator("[data-test=pick-offline]")
      .waitFor({ state: "visible" });
    assert.ok(await page.locator("[data-test=pick-backyard]").isVisible());

    for (const path of [
      "/practice/",
      `/p/${CODE}?solo=1`,
      `/p/${CODE}?watch=1`,
      // Your games' Backyard: the page picks the code
      "/p/?solo=1&play=1",
    ]) {
      await page.goto(`${env.base}${path}`);
      await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
      assert.equal(
        await page.locator("[data-test=error]").count(),
        0,
        `${path} plays offline`,
      );
    }

    await page.goto(`${env.base}/p/${CODE}`);
    await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
    const offline = page.locator("[data-test=offline]");
    await offline.waitFor({ state: "visible" });
    assert.match(await offline.innerText(), /needs the internet/);
    assert.equal(
      await offline.locator("a.btn.go").getAttribute("href"),
      `/p/${CODE}?solo=1`,
    );

    // its PRACTICE goes to the practice pitch, offline
    await offline.locator("a", { hasText: "PRACTICE" }).click();
    await page.waitForURL(/\/practice\/$/);
    await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });

    // a page the worker does not keep says it is offline
    const other = await ctx.newPage();
    const answer = await other.goto(`${env.base}/rules/`);
    assert.equal(answer.status(), 503);
    assert.match(await other.locator("h1").innerText(), /You are offline/);
    await ctx.close();
  } finally {
    await env.close();
  }
});

test("a worker refuses a game page from another build", async () => {
  const env = await serve();
  try {
    // a deploy half out: the new worker, an older practice page
    const page = `${env.root}/practice/index.html`;
    const html = await fs.readFile(page, "utf8");
    await fs.writeFile(
      page,
      html.replace(/main-[A-Za-z0-9]+\.js/, "main-OLDBUILD.js"),
    );
    const ctx = await env.browser.newContext({ ...VIEWPORTS.desktop });
    await ctx.addInitScript(() => localStorage.setItem("kubb:testSw", '"on"'));
    const tab = await ctx.newPage();
    await tab.goto(`${env.base}/play/`);
    const state = await tab.evaluate(async () => {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const worker = reg?.installing || reg?.waiting || reg?.active;
      if (!worker) return "none";
      if (worker.state === "redundant" || worker.state === "activated")
        return worker.state;
      return new Promise((resolve) =>
        worker.addEventListener("statechange", () => {
          if (["redundant", "activated"].includes(worker.state))
            resolve(worker.state);
        }),
      );
    });
    assert.equal(state, "redundant");
    assert.deepEqual(await tab.evaluate(() => caches.keys()), []);
    await ctx.close();
  } finally {
    await env.close();
  }
});

test("a worker refuses a file from another build", async () => {
  const env = await serve();
  try {
    // a deploy half out: CloudFront still has an older file without a hash in its
    // name (web 3.1.12 was the stylesheet, which has one now)
    const file = `${env.root}/js/start.js`;
    await fs.writeFile(
      file,
      (await fs.readFile(file, "utf8")) + "\n// older\n",
    );
    const ctx = await env.browser.newContext({ ...VIEWPORTS.desktop });
    await ctx.addInitScript(() => localStorage.setItem("kubb:testSw", '"on"'));
    const tab = await ctx.newPage();
    await tab.goto(`${env.base}/play/`);
    const state = await tab.evaluate(async () => {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const worker = reg?.installing || reg?.waiting || reg?.active;
      if (!worker) return "none";
      if (worker.state === "redundant" || worker.state === "activated")
        return worker.state;
      return new Promise((resolve) =>
        worker.addEventListener("statechange", () => {
          if (["redundant", "activated"].includes(worker.state))
            resolve(worker.state);
        }),
      );
    });
    assert.equal(state, "redundant");
    assert.deepEqual(await tab.evaluate(() => caches.keys()), []);
    await ctx.close();
  } finally {
    await env.close();
  }
});

test("a new build's worker takes over and the older cache goes", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.desktop });
    await ctx.addInitScript(() => localStorage.setItem("kubb:testSw", '"on"'));
    const page = await ctx.newPage();
    await page.goto(`${env.base}/play/`);
    await page.waitForFunction(
      () => !!navigator.serviceWorker.controller,
      null,
      {
        timeout: 30000,
      },
    );
    const [before] = await page.evaluate(async () =>
      (await caches.keys()).filter((k) => k.startsWith("kubb-")),
    );
    // an emote's still, kept in the lasting cache, which a deploy leaves alone
    const still = await page.evaluate(async () => {
      const cat = await (await fetch("/art/emotes/catalog.json")).json();
      const url = new URL(
        cat.emotes[0].still,
        location.origin + "/art/emotes/",
      );
      await fetch(url);
      return url.pathname;
    });
    // a deploy: the same files, a new worker
    const file = `${env.root}/sw.js`;
    const sw = await fs.readFile(file, "utf8");
    await fs.writeFile(
      file,
      sw.replace(/"version":"[0-9a-f]{16}"/, '"version":"0000000000000002"'),
    );
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg.update();
    });
    await page.waitForFunction(
      async () => {
        const keys = (await caches.keys()).filter((k) => k.startsWith("kubb-"));
        return keys.length === 1 && keys[0] === "kubb-0000000000000002";
      },
      null,
      { timeout: 30000, polling: 250 },
    );
    assert.notEqual(before, "kubb-0000000000000002");
    assert.ok(
      await page.evaluate(
        async (path) => !!(await (await caches.open("emotes-v1")).match(path)),
        still,
      ),
      "the emotes' art outlives the deploy",
    );
    await ctx.close();
  } finally {
    await env.close();
  }
});

test("same installed game discovers a new emote, sound and badge without a new worker", async () => {
  const env = await serve();
  try {
    const ctx = await env.browser.newContext();
    const page = await ctx.newPage();
    await page.goto(env.base + "/rules/");
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const keys = [
      "/art/emotes/catalog.json",
      "/art/emotes/sound-index.json",
      "/badges.json",
    ];
    const read = () =>
      page.evaluate(
        (paths) =>
          Promise.all(
            paths.map(async (p) =>
              (await fetch(p, { credentials: "omit" })).json(),
            ),
          ),
        keys,
      );
    const [cat, index, oldBadges] = await read();
    const files = [
      "/version.json",
      "/versions.json",
      "/revision.json",
      "/sw.js",
    ];
    const fingerprints = () =>
      Promise.all(files.map((path) => fs.readFile(env.root + path, "utf8")));
    const original = await fingerprints();
    const build = await page.evaluate(() => caches.keys());
    const id = "unreleased-local";
    const base = cat.emotes.find((e) => e.tier === "club");
    const n = Math.max(...cat.emotes.map((e) => e.n)) + 1;
    cat.emotes.push({ ...base, id, n, defaultAvailable: false });
    index.emotes[id] = index.emotes[base.id];
    cat.catalogRevision = index.catalogRevision = String(n).padStart(12, "0");
    const badge = "localOnly";
    assert.ok(!oldBadges.badges.some((b) => b.id === badge));
    const { mine, badges, level } = JSON.parse(
      execFileSync(process.execPath, ["tests/game/catalog-server.mjs"], {
        input: JSON.stringify({ catalog: cat, id, badge }),
        encoding: "utf8",
      }),
    );
    const icon = badges.badges
      .find((b) => b.id === badge)
      .icon.replace("{level}", level)
      .replace("{size}", "256");
    await fs.copyFile(
      env.root + "/art/badges/winner-beginner-256.png",
      env.root + icon,
    );
    await Promise.all(
      keys.map((k, i) =>
        fs.writeFile(env.root + k, JSON.stringify([cat, index, badges][i])),
      ),
    );
    await page.reload();
    const fresh = await read();
    assert.deepEqual(fresh, [cat, index, badges]);
    const { readCatalog, readSoundIndex, marketOrder, pickerPages } =
      await import("../../src/net/emotes.js");
    const { readBadgeList } = await import("../../src/net/badge-list.js");
    const catalog = readCatalog(fresh[0]);
    assert(marketOrder(catalog, {}).some((group) => group.ids.includes(id)));
    assert(pickerPages(catalog, mine)[0].includes(id));
    assert(readSoundIndex(fresh[1], catalog).has(id));
    assert.equal(readBadgeList(fresh[2]).badges.at(-1).id, "localOnly");
    assert.equal(
      await page.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image.naturalWidth;
      }, icon),
      256,
    );
    assert.deepEqual(await fingerprints(), original);
    assert.deepEqual(await page.evaluate(() => caches.keys()), build);
    for (const k of keys) await fs.writeFile(env.root + k, "{}");
    assert.deepEqual(await read(), fresh);
    await ctx.setOffline(true);
    assert.deepEqual(await read(), fresh);
  } finally {
    await env.close();
  }
});

test("an installed 4.x build has all mode modules, art and engines before the first offline pitch", async () => {
  const env = await serve({ stage4: true });
  try {
    const ctx = await env.browser.newContext({ ...VIEWPORTS.phone });
    await played(ctx);
    await ctx.addInitScript(() => {
      localStorage.setItem("kubb:testSw", '"on"');
    });
    const page = await ctx.newPage();
    await page.goto(env.base + "/play/");
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const sw = await fs.readFile(env.root + "/sw.js", "utf8");
    const build = JSON.parse(sw.match(/const BUILD = (\{.*\});/)[1]);
    // Never cache an account profile or a public availability response here.
    assert(!build.files.some((f) => f.startsWith("/api/")));
    assert.equal(
      build.files.filter((f) => f.includes("/lua-sources-")).length,
      4,
    );
    for (const name of ["art", "home-background"])
      assert.equal(
        build.files.filter(
          (f) => f.startsWith("/assets/" + name + "-") && f.endsWith(".svg"),
        ).length,
        3,
      );
    // The mode registry may itself be in a shared chunk. An import of
    // a development fixture is deliberately absent from the install.
    const entries = new Set();
    for (const path of build.files.filter(
      (f) => f.startsWith("/assets/") && f.endsWith(".js"),
    )) {
      const js = await fs.readFile(env.root + path, "utf8");
      for (const [, file] of js.matchAll(/import\("([^"]*chunk-[^"]+\.js)"\)/g))
        if (build.files.includes(file)) entries.add(file);
    }
    // three modes, and the words of three languages (tools/words.mjs)
    assert.equal(entries.size, 6);
    await ctx.setOffline(true);
    await page.goto(env.base + "/p/" + CODE + "?solo=1");
    await page.click("[data-test=hand-skip]");
    await page.waitForSelector("body[data-ready='1']");
    await page.evaluate(
      async (entries) => {
        for (const url of entries) await import(url);
      },
      [...entries],
    );
    await ctx.close();
  } finally {
    await env.close();
  }
});
