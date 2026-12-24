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

browserTest(
  "a new player finds the running game a friend's link began, from Home",
  async () => {
    const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
    const host = await player("Hazelrun", true);
    const guest = await player("Larchrun", true, { fresh: true });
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
      await guest.goto(`${site.base}/play/?social=accounts`);
      await guest.waitForSelector("[data-test=modes]", { timeout: 15000 });
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  },
);
