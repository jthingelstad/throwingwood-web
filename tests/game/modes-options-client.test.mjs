// What a player picks before a mode's game (src/modes/options.ts), in the real page:
// Baseball Kubb's innings on the card before a game, on a pitch while the host waits, through to the
// scoreboard both players see. Pitch server and api on this machine (tools/pitch-dev.mjs).
//
// PICTURES=<folder> keeps a picture of each place at each size.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  makePitch,
  modeGames,
  play as start,
  serve,
  VIEWPORTS,
  played,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/modes-options-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const SMALL = {
  ...VIEWPORTS.portrait,
  viewport: { width: 320, height: 568 },
};
const WIDE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const pictures = process.env.PICTURES;
const picture = async (page, name) => {
  if (!pictures) return;
  fs.mkdirSync(pictures, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${pictures}/${name}.png` });
};

let local, site;
let gifts = []; // what the api gives now
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    modes: ["baseball"],
    badges: true,
    gifts: () => gifts,
  });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function player(name, email, size = VIEWPORTS.portrait) {
  const ctx = await site.browser.newContext(size);
  await played(ctx);
  const page = await ctx.newPage();
  const send = async (method, path, data) => {
    const r = await page.request[method](`${site.base}/api/account/${path}`, {
      data,
    });
    assert.ok(r.ok(), `${path} ${r.status()}`);
  };
  await send("post", "start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await send("post", "verify", { email, code });
  await send("put", "card", { name, king: "snow", city: null });
  return { ctx, page };
}
const q = () =>
  `nohowto=1&social=accounts&pitchserver=${encodeURIComponent(local.url)}`;
const home = async (page) => {
  await page.goto(`${site.base}/play/?social=accounts`);
  await page.waitForSelector("[data-test=mode-now]");
  while (!(await page.$("[data-test=mode-card]")))
    await page.click("[data-test=modes-next]");
};
const pressed = (page) =>
  page.$$eval("[data-option=innings] [aria-pressed=true]", (all) =>
    all.map((b) => b.dataset.value),
  );
// whole on the screen, with nothing (the tab bar) over its corners
const inView = (page, selector) =>
  page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    return [r.top + 6, r.bottom - 6].every((y) =>
      [r.left + 12, r.right - 12].every((x) =>
        el.contains(document.elementFromPoint(x, y)),
      ),
    );
  });
const innings = (page) =>
  page.evaluate(() => window.__kubb.game.need?.variant?.innings);
const columns = (page) =>
  page.$$eval(".bb-hud .bb-line thead th", (all) =>
    all.map((x) => x.textContent),
  );
const clipped = (page) =>
  page.$$eval(".bb-hud .bb-line :is(td, thead th:not(.bb-name))", (all) =>
    all.filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent),
  );
const NINE = ["Player", ..."123456789".split(""), ...["R", "K", "LS"]];

const setup = "[data-test=mode-setup]";
const play = async (page) => {
  const href = await page.getAttribute("[data-test=mode-play]", "href");
  await page.goto(`${site.base}${href}&${q()}`);
  await page.waitForSelector(setup, { timeout: 30000 });
};

browserTest(
  "PLAY BALL sets the game up, on the last choice, and HOME starts nothing",
  async (t) => {
    for (const [name, size] of [
      ["phone-320", SMALL],
      ["phone-390", VIEWPORTS.portrait],
      ["wide", WIDE],
    ]) {
      const { ctx, page } = await player("Ada Birch", `${name}@a.test`, size);
      t.after(() => ctx.close());
      await home(page);
      assert.equal(await page.$("[data-option]"), null, "none on the home");
      await picture(page, `home-${name}`);
      await play(page);
      assert.deepEqual(await pressed(page), ["6"], "six until it is picked");
      await page.click("[data-option=innings] [data-value='9']");
      assert.deepEqual(await pressed(page), ["9"]);
      for (const part of ["[data-option=innings]", "[data-test=setup-go]"])
        assert.ok(await inView(page, part), `${part} ${name}`);
      await picture(page, `choice-setup-${name}`);
      await page.click("[data-test=setup-back]");
      await page.waitForURL((u) => !u.pathname.startsWith("/p/"));
      await home(page);
      await modeGames(page);
      await page.waitForSelector("[data-test=mode-games]", { timeout: 30000 });
      assert.equal(await page.$("[data-test=mode-game]"), null, "no game");
      await home(page);
      await page.click("[data-test=mode-how]");
      assert.match(
        await page.innerText("[data-test=mode-how] .bb-rules"),
        /Nine innings[\s\S]*Tied after nine/,
      );
      // whose game it is stands on the about page, not here (Jamie, 2026-12-23)
      assert.doesNotMatch(
        await page.innerText("[data-test=mode-how]:has(.bb-rules)"),
        /Terveer/,
      );
      await picture(page, `how-nine-${name}`);
      await page.keyboard.press("Escape");
      await play(page);
      assert.deepEqual(await pressed(page), ["9"], "kept on the device");
      await page.click("[data-test=setup-go]");
      await page.waitForSelector(".bb-hud .bb-line", { timeout: 30000 });
      assert.equal(await innings(page), 9);
      assert.deepEqual(await columns(page), NINE);
      assert.deepEqual(await clipped(page), []);
      await picture(page, `lag-nine-${name}`);
      // gone on with, it asks nothing
      await page.goto(`${page.url()}&resume=1`);
      await page.waitForSelector(".bb-hud .bb-line", { timeout: 30000 });
      assert.equal(await innings(page), 9);
      assert.equal(await page.$(setup), null);
    }
  },
);

browserTest(
  "a gift that comes while a mode's rules are open waits until they close",
  async (t) => {
    const { ctx, page } = await player("Ada Birch", "gift@a.test");
    t.after(() => ctx.close());
    t.after(() => (gifts = []));
    await page.clock.install();
    const news = () =>
      page.waitForResponse((r) => r.url().endsWith("/api/account/home"));
    const first = news();
    await home(page);
    await first;
    await page.click("[data-test=mode-how]");
    await page.waitForSelector("[data-test=mode-how] .bb-rules");
    gifts = [
      {
        id: "test-mode-gift",
        chips: 100,
        title: "Thank you",
        message: "For playing.",
        from: new Date(Date.now() - 86_400_000).toISOString(),
        until: new Date(Date.now() + 86_400_000).toISOString(),
        who: "all",
      },
    ];
    const again = news();
    await page.clock.fastForward("06:00");
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    assert.deepEqual(
      (await (await again).json()).chips.news.map((n) => n.id),
      ["test-mode-gift"],
    );
    await page.waitForTimeout(1500);
    assert.equal(await page.locator("[data-test=gift-card]").count(), 0);
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-test=gift-card]");
    await page.click("[data-test=gift-later]");
  },
);

browserTest(
  "the host picks on the pitch, and the friend's game has it",
  async (t) => {
    const a = await player("Ada Birch", "host@a.test", SMALL);
    const b = await player("Bo Ash", "friend@a.test");
    t.after(() => a.ctx.close());
    t.after(() => b.ctx.close());
    await home(a.page);
    await play(a.page);
    await a.page.click("[data-option=innings] [data-value='7']");
    await a.page.goto(`${site.base}/p/?make=1&variant=baseball&${q()}`);
    await makePitch(a.page);
    const row = "[data-test=lobby-opt-innings]";
    await a.page.click("[data-test=lobby-menu]", { timeout: 30000 });
    await a.page.click("[data-test=lobby-options-open]");
    const nine = `${row} [data-value='9']`;
    await a.page.waitForSelector(nine, { timeout: 30000 });
    await a.page.waitForFunction(
      (row) =>
        document.querySelector(`${row} [aria-checked=true]`)?.dataset.value ===
        "7",
      row,
    );
    await a.page.click(nine);
    await a.page.waitForFunction(
      () => window.__kubb.pitch.room.doc.variantOptions?.innings === 9,
    );
    await a.page.waitForSelector(`${nine}[aria-checked=true]`);
    await picture(a.page, "choice-lobby-phone-320");
    await a.page.click("[data-test=lobby-options-done]");
    const code = await a.page.evaluate(() => window.__kubb.pitch.code);
    await b.page.goto(`${site.base}/p/${code}?variant=baseball&${q()}`);
    await start(a.page);
    for (const { page } of [a, b]) {
      await page.waitForFunction(
        () => window.__kubb?.pitch?.mode === "match",
        null,
        { timeout: 30000 },
      );
      await page.waitForSelector(".bb-hud .bb-line");
      assert.equal(await innings(page), 9);
      assert.match(await page.innerText(".bb-foot"), /9 innings/);
    }
    // the last choice is the next game's too, and the list says which game it is
    await home(a.page);
    await modeGames(a.page);
    await a.page.waitForSelector("[data-test=mode-game]", { timeout: 30000 });
    assert.match(await a.page.innerText("[data-test=mode-game]"), /9 innings/);
    await picture(a.page, "games-phone-320");
    await home(a.page);
    await play(a.page);
    assert.deepEqual(await pressed(a.page), ["9"]);
  },
);
