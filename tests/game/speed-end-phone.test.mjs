// The end of a race on a phone with all a game can bring on it (chips and a badge's new
// level): the shade reaches the top of the screen, a card taller than the screen scrolls,
// and the badges' box reads right. The api is this machine's, its answer about the game
// filled in.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/speed-end-phone.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: ["speed"] });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  await site?.close();
  await local?.close();
});

let who = 0;
async function ended(width, height) {
  const ctx = await site.browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  const page = await ctx.newPage();
  const email = `end-phone${++who}@example.test`;
  const post = (path, data) =>
    page.request.post(`${site.base}/api/account/${path}`, { data });
  await post("start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await post("verify", { email, code });
  await page.request.put(`${site.base}/api/account/card`, {
    data: { name: "Ada Birch", king: "snow", city: null },
  });
  await page.goto(
    `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=speed&game=many&play=1&nohowto=1&social=accounts`,
  );
  await page.waitForFunction(
    () => window.__kubb?.game?.racing && window.__kubb.game.raceNow() > 300,
    null,
    { timeout: 60000 },
  );
  const { default: fixtures } =
    await import("../../src/modes/speed/fixtures.ts");
  const { view, need } = fixtures.steps.find(
    (s) => s.label === "Second game: the end",
  );
  await page.evaluate(
    ([v, n]) => {
      const { game } = window.__kubb;
      // what the api pays, as src/modes/paid.ts draws it
      const el = (tag, cls, ...kids) => {
        const e = document.createElement(tag);
        e.className = cls;
        e.append(...kids);
        return e;
      };
      const coin = el("span", "end-coin coin-blank");
      coin.style.cssText = "display:block;width:60px;height:60px";
      game.modeHost.actions.paid = () =>
        el(
          "div",
          "mode-paid",
          el("div", "end-chips", el("b", "end-chips-paid", "+5 chips")),
          el(
            "div",
            "end-badges",
            el(
              "p",
              "end-badges-head",
              el("span", "end-label", "New badge levels"),
              el("span", "end-count", "1"),
            ),
            el(
              "div",
              "end-badge-row",
              el(
                "span",
                "end-badge",
                coin,
                el("span", "end-badge-name", "Knockout"),
                el("span", "end-badge-level", "Beginner"),
              ),
            ),
          ),
        );
      game.phase = "over";
      game.need = { ...n, variant: v };
      game.modeHost.view = v;
      game.modeHost.showEnd();
    },
    [view, need],
  );
  await page.waitForSelector("[data-test=speed-end] h2");
  await page.waitForTimeout(1200);
  return { ctx, page };
}
const box = (page, sel) =>
  page.$eval(sel, (el) => {
    const r = el.getBoundingClientRect();
    return { l: r.left, r: r.right, t: r.top, b: r.bottom };
  });
// how much of the page behind shows at the top left, 0 to 1: a white layer put behind the
// card's, looked at
async function shadeAtTop(page) {
  await page.evaluate(() => {
    const white = document.createElement("div");
    white.style.cssText = "position:absolute;inset:0;background:#fff";
    document.querySelector(".mode-end").prepend(white);
  });
  const png = await page.screenshot({
    clip: { x: 2, y: 1, width: 4, height: 4 },
  });
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement("canvas");
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    return g.getImageData(1, 1, 1, 1).data[0] / 255;
  }, png.toString("base64"));
}

browserTest(
  "a card nearly as tall as the phone has its shade to the top",
  async () => {
    const { ctx, page } = await ended(393, 793);
    const card = await box(page, ".sp-end-in");
    assert.ok(card.t > 0 && card.t < 120, `card from ${card.t}`);
    // MENU still answers through the shade
    const over = await page.evaluate(() => {
      const r = document.querySelector(".menu-btn").getBoundingClientRect();
      return !!document
        .elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)
        ?.closest(".menu-btn");
    });
    assert.ok(over, "MENU can be tapped");
    const light = await shadeAtTop(page);
    assert.ok(light < 0.5, `${light} of the white shows`);
    await ctx.close();
  },
);

browserTest(
  "the badges' box: a gap before the count, one badge in the middle",
  async () => {
    const { ctx, page } = await ended(393, 793);
    const label = await box(page, ".end-label");
    const count = await box(page, ".end-count");
    assert.ok(count.l - label.r >= 6, `${count.l - label.r} px apart`);
    const badge = await box(page, ".end-badge");
    const all = await box(page, ".end-badges");
    assert.ok(
      Math.abs((badge.l + badge.r) / 2 - (all.l + all.r) / 2) <= 1,
      `badge ${badge.l} to ${badge.r} in ${all.l} to ${all.r}`,
    );
    await ctx.close();
  },
);

browserTest(
  "a card taller than the phone opens on who won, its buttons at the foot",
  async () => {
    for (const [width, height] of [
      [375, 600],
      [667, 375],
    ]) {
      const { ctx, page } = await ended(width, height);
      const at = `${width} x ${height}`;
      const tall = await page.$eval(
        "[data-test=speed-end]",
        (el) => el.scrollHeight > el.clientHeight,
      );
      assert.ok(tall, `${at}: the card scrolls`);
      const title = await box(page, ".sp-end-title");
      assert.ok(title.t >= 0, `${at}: the title at ${title.t}`);
      const inReach = async () => {
        const go = await box(page, "[data-test=speed-rematch]");
        assert.ok(go.t >= 0 && go.b <= height, `${at}: Rematch to ${go.b}`);
        const home = await box(page, ".sp-end-go > :last-child");
        assert.ok(home.r <= width - 8, `${at}: the last way on to ${home.r}`);
      };
      await inReach();
      await page.mouse.move(180, 200);
      await page.mouse.wheel(0, 3000);
      await page.waitForTimeout(500);
      await inReach();
      const badge = await box(page, ".end-badge-level");
      const foot = await box(page, ".sp-end-go");
      const clear = badge.r <= foot.l || badge.b <= foot.t + 14;
      assert.ok(clear, `${at}: the last badge can be read`);
      await ctx.close();
    }
  },
);
