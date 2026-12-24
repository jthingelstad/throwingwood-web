// A friend's link to a mode's game, opened by somebody with an account and no profile yet.
// The page, api and pitch server are this machine's.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS, played } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/friend-link-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ stage4: true, verifier: true });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function player(name, card, { fresh = false } = {}) {
  const ctx = await site.browser.newContext(VIEWPORTS.portrait);
  if (!fresh) await played(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  const send = async (method, path, data) => {
    const r = await page.request[method](`${site.base}/api/${path}`, { data });
    assert.ok(r.ok(), `${path} ${r.status()}`);
    return r.json();
  };
  const email = `${name}@example.test`;
  await send("post", "account/start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await send("post", "account/verify", { email, code });
  if (card)
    await send("put", "account/card", { name, king: "snow", city: null });
  return page;
}

const joined = (page) =>
  page.waitForFunction(
    () => window.__kubb?.pitch?.room?.status === "open",
    null,
    { timeout: 30000 },
  );

for (const variant of ["baseball", "power"])
  browserTest(
    `${variant}: a new player opens a friend's link, makes a profile and is in the game`,
    async () => {
      const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
      const host = await player(`Hazel${variant}`, true);
      const guest = await player(`Larch${variant}`, false);
      try {
        await host.goto(
          `${site.base}/p/k7m2qx4pz9ab?variant=${variant}&make=1${more}`,
        );
        await joined(host);
        const code = await host.evaluate(() => window.__kubb.pitch.code);
        await guest.goto(`${site.base}/p/${code}?variant=${variant}${more}`);
        await guest.click("[data-test=mode-no-card] button >> nth=0");
        await guest.fill(
          "[data-test=card-editor] input >> nth=0",
          "Lucky Larch",
        );
        // SAVE waits for a king, and says so
        assert.match(
          await guest.locator("[data-test=card-status]").innerText(),
          /Pick a king/,
        );
        // (the row of kings opens part way along: the first one may be off its edge)
        await guest
          .locator("[data-test=card-king] button")
          .first()
          .evaluate((b) => b.click());
        await guest.click("[data-test=card-save]");
        await joined(guest);
        await host.waitForFunction(
          () => window.__kubb.pitch.room.members.length === 2,
        );
        assert.deepEqual([...host.errors, ...guest.errors], []);
      } finally {
        await host.context().close();
        await guest.context().close();
      }
    },
  );

browserTest(
  "a friend signed out reads who asks, and to which game",
  async () => {
    const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
    const host = await player("Hazelgrove", true);
    const ctx = await site.browser.newContext(VIEWPORTS.portrait);
    try {
      await host.goto(
        `${site.base}/p/k7m2qx4pz9ab?variant=power&make=1${more}`,
      );
      await joined(host);
      const code = await host.evaluate(() => window.__kubb.pitch.code);
      const guest = await ctx.newPage();
      await guest.goto(`${site.base}/p/${code}?variant=power${more}`);
      const card = guest.locator("[data-test=mode-signed-out]");
      await card.waitFor({ timeout: 20000 });
      assert.match(
        await card.innerText(),
        /\w+ invites you to Power Kubb\. You need a free account/,
      );
    } finally {
      await ctx.close();
      await host.context().close();
    }
  },
);

browserTest("a link that lost its mode still opens the game", async () => {
  const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
  const host = await player("Hazelnut", true);
  const guest = await player("Larchwood", true);
  try {
    await host.goto(
      `${site.base}/p/k7m2qx4pz9ab?variant=baseball&make=1${more}`,
    );
    await joined(host);
    const code = await host.evaluate(() => window.__kubb.pitch.code);
    await guest.goto(`${site.base}/p/${code}?1${more}`);
    await guest.waitForURL(/variant=baseball/, { timeout: 30000 });
  } finally {
    await host.context().close();
    await guest.context().close();
  }
});

for (const variant of ["baseball", "power", "speed"])
  browserTest(
    `${variant}: a new player finds a friend's running game again from Home, after a reload and on a second device`,
    async () => {
      const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
      const host = await player(`Hazelrun${variant}`, true);
      const guest = await player(`Larchrun${variant}`, true, { fresh: true });
      const second = await site.browser.newContext(VIEWPORTS.portrait);
      try {
        await host.goto(
          `${site.base}/p/k7m2qx4pz9ab?variant=${variant}&make=1${more}`,
        );
        await joined(host);
        const code = await host.evaluate(() => window.__kubb.pitch.code);
        await guest.goto(`${site.base}/p/${code}?variant=${variant}${more}`);
        await joined(guest);
        await guest.waitForFunction(
          () => window.__kubb.pitch.state().mode === "match",
          null,
          { timeout: 30000 },
        );

        // from Home to the game's row, and by it into the same match
        const wayBack = async (page) => {
          // (a reload keeps the Games tab, with the modes behind it)
          await page.waitForSelector("[data-test=modes]", {
            state: "attached",
            timeout: 15000,
          });
          for (let i = 0; i < 4; i++) {
            const now = await page.evaluate(() =>
              JSON.parse(localStorage.getItem("kubb:mode") ?? "null"),
            );
            if (now === variant) break;
            await page.click("[data-test=modes-next]");
          }
          await page.click("[data-test=tab-games]");
          const row = page.locator(`[data-test=mode-game][href*="${code}"]`);
          await row.waitFor({ timeout: 15000 });
          return row;
        };
        await guest.goto(`${site.base}/play/?social=accounts`);
        await wayBack(guest);
        await guest.reload();
        await wayBack(guest);

        // the same account on a device that has never played
        await second.addCookies(await guest.context().cookies());
        const other = await second.newPage();
        await other.goto(`${site.base}/play/?social=accounts`);
        const row = await wayBack(other);
        const href = await row.getAttribute("href");
        await other.goto(
          `${new URL(href, site.base)}${href.includes("?") ? "" : "?1"}${more}`,
        );
        await other.waitForFunction(
          () => window.__kubb?.pitch?.state?.().mode === "match",
          null,
          { timeout: 30000 },
        );
        assert.equal(
          await other.evaluate(() => !!window.__kubb.pitch.state().playing),
          true,
          "in their own seat",
        );
      } finally {
        await second.close();
        await host.context().close();
        await guest.context().close();
      }
    },
  );

browserTest(
  "a shared game under way can be finished after its mode is paused, from Home",
  async () => {
    const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
    const host = await player("Hazelstop", true);
    const guest = await player("Larchstop", true);
    try {
      await host.goto(
        `${site.base}/p/k7m2qx4pz9ab?variant=power&make=1${more}`,
      );
      await joined(host);
      const code = await host.evaluate(() => window.__kubb.pitch.code);
      await guest.goto(`${site.base}/p/${code}?variant=power${more}`);
      await joined(guest);
      await guest.waitForFunction(
        () => window.__kubb.pitch.state().mode === "match",
        null,
        { timeout: 20000 },
      );
      // paused: Power, with this game; and Baseball, with none
      await guest.route("**/api/modes", (r) =>
        r.fulfill({
          json: {
            engine: "4.1",
            public: ["speed"],
            beta: [],
            disabled: ["baseball", "power"],
          },
        }),
      );
      await guest.goto(`${site.base}/play/?social=accounts`);
      await guest.click("[data-test=mode-now]");
      const modes = guest.locator("[data-test=modes-all] [data-mode]");
      await guest
        .locator("[data-test=modes-all] [data-mode=power]")
        .waitFor({ timeout: 15000 });
      assert.ok(
        !(
          await modes.evaluateAll((l) => l.map((b) => b.dataset.mode))
        ).includes("baseball"),
      );
      await guest.click("[data-test=modes-all] [data-mode=power]");
      assert.equal(await guest.locator("[data-test=mode-friend]").count(), 0);
      const play = guest.locator("[data-test=mode-play]");
      assert.match(await play.getAttribute("href"), new RegExp(`/p/${code}`));
      await guest.goto(
        new URL(await play.getAttribute("href"), site.base).href +
          more.replace("&social=accounts", ""),
      );
      await joined(guest);
      await guest.waitForFunction(
        () => window.__kubb.pitch.state().mode === "match",
        null,
        { timeout: 20000 },
      );
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  },
);
