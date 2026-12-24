// A signed-in player whose account the page cannot read, in a real browser against the api
// run on this machine: what they finish is kept on the device and goes to their account the
// next time it answers (src/net/solo-recording.js, src/modes/solo.js).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/unsure-owner-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ stage4: true, badges: true });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

const inApi = (url) => new URL(url).pathname.startsWith("/api/");
const pending = (page) =>
  page.evaluate(() =>
    Object.values(JSON.parse(localStorage.getItem("kubb:soloPending")) ?? {}),
  );

// Somebody signed in on this device, and each game the page posts: [its owner, the answer].
async function player(t, name, email) {
  const ctx = await site.browser.newContext(VIEWPORTS.portrait);
  t.after(() => ctx.close());
  await ctx.addInitScript(() => {
    localStorage.setItem("kubb:testMoment", '"on"');
    localStorage.setItem("kubb:throwsMade", "5");
    localStorage.setItem("kubb:handTaught", "true");
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const send = async (method, path, data) => {
    const r = await page.request[method](site.base + "/api/account/" + path, {
      data,
    });
    assert.ok(r.ok(), path + " " + r.status());
  };
  await send("post", "start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await send("post", "verify", { email, code });
  await send("put", "card", { name, king: "snow", city: null });
  const games = [];
  page.on("response", async (r) => {
    if (new URL(r.url()).pathname !== "/api/game") return;
    const { forAccount } = JSON.parse(r.request().postData());
    games.push([!!forAccount, r.status()]);
  });
  return { ctx, page, errors, games };
}
const resign = async (page) => {
  for (const part of ["menu", "menu-resign", "resign-yes"])
    await page.click(`[data-test=${part}]`);
  await page.waitForFunction(() => window.__kubb.game.need?.kind === "over");
};
const playing = (page) =>
  page.waitForFunction(
    () => {
      const g = window.__kubb?.game;
      return g?.mode === "match" && g.phase === "aim" && g.mayAct();
    },
    null,
    { timeout: 30000 },
  );
const until = async (what, test) => {
  for (let i = 0; i < 100; i++) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(what);
};

browserTest(
  "Kubb finished while the account cannot be read is kept, over another such visit, and goes to the account",
  async (t) => {
    const { ctx, page, errors, games } = await player(
      t,
      "Ada Birch",
      "ada@example.test",
    );
    const url =
      "/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1&social=accounts,badges";
    await ctx.route(inApi, (r) => r.abort());
    await page.goto(site.base + url);
    await playing(page);
    await resign(page);
    await until("held", async () => (await pending(page))[0]?.unsure);
    await page.goto(site.base + "/play/?social=accounts,badges");
    await page.waitForTimeout(1500);
    assert.deepEqual(
      (await pending(page)).map((p) => [p.unsure, p.tries]),
      [[true, 0]],
    );
    assert.deepEqual(games, []);
    await ctx.unroute(inApi);
    await page.goto(site.base + "/play/?social=accounts,badges");
    await until("sent", () => games.length > 0);
    await until("settled", async () => !(await pending(page)).length);
    assert.deepEqual(games, [[true, 200]]);
    assert.deepEqual(errors, []);
  },
);

browserTest(
  "Power begun and reloaded before the account answers is the account's when it ends",
  async (t) => {
    const { ctx, page, errors, games } = await player(
      t,
      "Bo Ash",
      "bo@example.test",
    );
    const url =
      "/p/k7m2qx4pz9ab?solo=1&play=1&variant=power&nohowto=1&social=accounts";
    await ctx.route(inApi, (r) => r.abort());
    await page.goto(site.base + url);
    await page.click("[data-test=setup-go]");
    await playing(page);
    const save = () =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("kubb:mode:power:game")),
      );
    await until("kept", save);
    assert.equal((await save()).unsure, true);
    await ctx.unroute(inApi);
    await page.goto(site.base + url + "&resume=1");
    await playing(page);
    await resign(page);
    await until("sent", () => games.length > 0);
    assert.deepEqual(games, [[true, 200]]);
    assert.deepEqual(errors, []);
  },
);
