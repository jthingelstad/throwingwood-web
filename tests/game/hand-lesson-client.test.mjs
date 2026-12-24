// A private mode and its real session in the local browser.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { message } from "../../src/game/messages.js";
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
    "# tests/game/hand-lesson-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const pictures = process.env.PICTURES;
const picture = async (page, name) => {
  if (!pictures) return;
  fs.mkdirSync(pictures, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${pictures}/${name}.png` });
};

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: ["baseball", "power", "speed"] });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function player(name, email, size = VIEWPORTS.portrait) {
  const ctx = await site.browser.newContext(size);
  const page = await ctx.newPage();
  await signIn(page, name, email);
  return { ctx, page };
}

async function signIn(page, name, email) {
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
}

const path = "/practice/?variant=baseball&social=accounts";
const solo = "/p/k7m2qx4pz9ab?solo=1&play=1&variant=baseball&social=accounts";
const button = "[data-test=look-hint]";
const skip = "[data-test=hand-skip]";
const tray = "[data-test=tray]";
const cue = "[data-test=hand-cue]";
const waitStage = (page, stage) =>
  page.waitForFunction(
    (stage) =>
      window.__kubb?.game.lesson === stage &&
      window.__kubb.game.phase === "aim",
    stage,
  );
const words = (page, text) =>
  page.waitForFunction(
    ([id, t]) => document.querySelector(id)?.textContent === t,
    [cue, text],
  );

browserTest(
  "touch: the guide waits for all three presses, then stands up the same field kubb",
  async (t) => {
    const { ctx, page } = await player("Mia", "mia@example.test");
    t.after(() => ctx.close());
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(site.base + solo);
    await waitStage(page, "guided");
    assert.equal(
      await page.evaluate(() => window.__kubb.game.out.dial.timing.stop),
      40,
    );
    const hint = page.locator(button);
    await hint.waitFor();
    const rect = await hint.boundingBox();
    await picture(page, "ready");
    assert.equal(
      await page.evaluate(() => window.__kubb.game.meterShown),
      null,
    );
    await hint.tap();
    await hint.tap();
    assert.equal(await hint.textContent(), "POWER");
    await words(page, "Press POWER to start the forward swing.");
    assert.deepEqual(await hint.boundingBox(), rect);
    await picture(page, "power");
    await page.touchscreen.tap(185, 420);
    await words(page, "Press RELEASE to let go.");
    assert.deepEqual(await hint.boundingBox(), rect);
    await picture(page, "gold");
    await hint.tap();
    await page.waitForFunction(
      () => window.__kubb.game.play?.rec?.result?.down === 1,
    );
    await page.waitForTimeout(320);
    await picture(page, "flight");
    await waitStage(page, "field");
    await picture(page, "field");
    const shot = await page.evaluate(() => {
      const g = window.__kubb.game;
      return [
        g.out.aim.marker.x,
        g.out.aim.marker.y,
        g.items[0].toppled,
        g.timedSwing,
        g.activeThrowLevel,
        g.out.dial.timing.stop,
      ];
    });
    assert.deepEqual(shot, [1, 4.25, false, null, "easy", 40]);
    await hint.tap();
    const live = await page.evaluate(() => {
      const g = window.__kubb.game;
      const t = g.out.dial.timing,
        s = g.timedSwing;
      const turn = s.t0 + t.back / t.descent;
      g.throwButton(turn);
      g.throwButton(turn + (t.back + t.stop) / t.sweep);
      return !s.guide && !!g.pendingHand;
    });
    assert.ok(live);
    await page.waitForSelector("[data-test=mode-setup]");
    await page.reload();
    await page.waitForSelector("[data-test=mode-setup]");
    assert.equal(await page.locator(skip).count(), 0);
    assert.deepEqual(errors, []);
  },
);

browserTest(
  "keyboard and mouse share the action, lock aim and release an 8 m throw",
  async (t) => {
    const { ctx, page } = await player(
      "Kim",
      "kim@example.test",
      VIEWPORTS.desktop,
    );
    t.after(() => ctx.close());
    await page.goto(site.base + path);
    await page.click(skip);
    await page.waitForSelector(tray);
    await page.waitForSelector(button);
    await picture(page, "base");
    await page.keyboard.down("Space");
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await page.keyboard.press("r");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      () => window.__kubb.game.timedSwing?.phase === "descent",
    );
    const aimed = await page.evaluate(
      () => window.__kubb.game.out.aim.marker.on,
    );
    assert.equal(aimed, "b5");
    await page.waitForTimeout(1150);
    await page.mouse.click(580, 370);
    await page.waitForFunction(
      () => window.__kubb.game.timedSwing?.phase === "swing",
    );
    await page.waitForTimeout(510);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.__kubb.game.phase === "play");
    await page.waitForFunction(() => window.__kubb.game.phase === "aim");
    assert.equal(
      await page.evaluate(
        () =>
          window.__kubb.game.trail.ops.filter((x) => x.type === "throw").length,
      ),
      1,
    );
    await picture(page, "miss");
    await page.goto(site.base + "/practice/?nohowto=1");
    await page.waitForSelector(tray);
    assert.deepEqual(
      await page.evaluate(() => {
        const g = window.__kubb.game;
        return [g.hand4, g.throwHand, g.throwLevel, g.out.dial.timing ?? null];
      }),
      [false, false, "standard", null],
    );
  },
);

browserTest("the lesson uses the same account door as its game", async (t) => {
  const ctx = await site.browser.newContext(VIEWPORTS.desktop);
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  const fetched = [];
  page.on("request", (r) => {
    if (r.url().includes("lua-sources-modes")) fetched.push(r.url());
  });
  await page.goto(site.base + path);
  await page.waitForSelector("[data-test=mode-signed-out]");
  assert.deepEqual(fetched, []);
  assert.equal(await page.locator(skip).count(), 0);
});

for (const [variant, pick, level] of [
  ["baseball", "", "easy"],
  ["power", "", "easy"],
  ["speed", "kingrace", "standard"],
  ["speed", "many", "standard"],
]) {
  browserTest("one timed hand plays " + (pick || variant), async (t) => {
    const { ctx, page } = await player(
      "Ada Birch",
      "ada-" + (pick || variant) + "@example.test",
    );
    t.after(() => ctx.close());
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      site.base + solo.replace("baseball", variant) + "&nohowto=1&game=" + pick,
    );
    if (variant === "baseball") await page.click("[data-test=setup-go]");
    await page.waitForFunction(() => {
      const g = window.__kubb?.game;
      return (
        g?.mode === "match" &&
        g.phase === "aim" &&
        g.mayAct() &&
        !g.modal &&
        !g.modeHost?.holding &&
        g.out?.dial?.timing &&
        (!g.racing || g.raceNow() > 0)
      );
    });
    await page.locator(button).waitFor();
    await page.locator(button).tap();
    await page.waitForFunction(
      () => window.__kubb.game.timedSwing?.phase === "descent",
    );
    await picture(page, pick || variant);
    const measured = await page.evaluate(() => {
      const g = window.__kubb.game;
      const t = g.out.dial.timing,
        s = g.timedSwing;
      const turn = s.t0 + t.back / t.descent;
      g.throwButton(turn);
      g.throwButton(turn + (t.back + t.stop) / t.sweep);
      return [g.hand4, g.activeThrowLevel, t.sweep, !!g.pendingHand];
    });
    assert.deepEqual(measured, [
      true,
      level,
      level === "easy" ? 240 : 400,
      true,
    ]);
    await page.waitForFunction(
      () =>
        window.__kubb.game.phase === "play" ||
        window.__kubb.game.trail.actions.some(
          (a) => a.type === "throw" || a.type === "togo",
        ),
    );
    assert.deepEqual(errors, []);
  });
}

browserTest(
  "compact practice keeps the swing clear and a fumble costs no throw",
  async (t) => {
    const { ctx, page } = await player("Bea Pine", "bea@example.test", {
      ...VIEWPORTS.portrait,
      viewport: { width: 320, height: 568 },
    });
    t.after(() => ctx.close());
    await page.goto(site.base + path);
    await page.tap(skip);
    await page.waitForSelector(tray);
    await page.tap(button);
    await words(page, "Press POWER at the white stripes.");
    assert.equal(await page.locator(tray).isVisible(), false);
    await picture(page, "small-swing");
    await words(page, "Missed POWER. Press at white.");
    await page.waitForSelector(tray);
    assert.deepEqual(
      await page.evaluate(() => {
        const g = window.__kubb.game;
        return [
          g.meterShown,
          g.timedSwing,
          g.trail.ops.length,
          g.out.aim.marker.on,
        ];
      }),
      [null, null, 0, "b5"],
    );
    await picture(page, "small-fumble");
  },
);

browserTest(
  "Baseball reference presses enter the real hand on the local pitch",
  async (t) => {
    const { ctx, page } = await player("Ash Pine", "ash-pine@example.test");
    t.after(() => ctx.close());
    const { strokes, reset } = JSON.parse(
      fs.readFileSync("tests/fixtures/baseball-hand.json", "utf8"),
    );
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(site.base + solo);
    await waitStage(page, "guided");
    // A translated cue can wrap. Exercise the real HUD dimensions without
    // switching the rest of the page into an incomplete locale.
    await page.locator(cue).waitFor();
    const long = message("timedHand.blocked", {}, "de-DE");
    assert.ok(
      await page.locator(cue).evaluate((el, text) => {
        const before = el.textContent;
        el.textContent = text;
        const rect = el.getBoundingClientRect();
        const fit =
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight &&
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight;
        el.textContent = before;
        return fit;
      }, long),
    );
    for (const stroke of strokes) {
      if (stroke.id === "early") {
        await waitStage(page, "field");
        assert.deepEqual(
          await page.evaluate(() => {
            const g = window.__kubb.game;
            const { x, y } = g.out.aim.marker;
            return { x, y, toppled: g.items[0].toppled };
          }),
          reset,
        );
      }
      if (stroke.id === "opening") {
        await page.click("[data-test=setup-go]");
        await page.waitForFunction(() => {
          const g = window.__kubb.game;
          return (
            g.mode === "match" &&
            g.phase === "aim" &&
            g.mayAct() &&
            !g.modal &&
            !g.modeHost?.holding &&
            g.out?.dial?.timing
          );
        });
      }
      const actual = await page.evaluate(({ pressesMs, lagMs }) => {
        const g = window.__kubb.game;
        const timing = g.out.dial.timing;
        const accepted = pressesMs.map((ms) =>
          g.throwButton(ms / 1000, lagMs / 1000),
        );
        return {
          timing,
          accepted,
          hand: g.pendingHand ?? null,
          letDown: g.timedLast?.letDown,
        };
      }, stroke);
      assert.deepEqual(
        actual,
        {
          timing: stroke.timing,
          accepted: [true, true, true],
          hand: stroke.hand,
          letDown: stroke.event === "letdown",
        },
        stroke.id,
      );
      if (actual.letDown) {
        await words(page, "Too soon. Wait for gold.");
        await page.waitForFunction(() => {
          const g = window.__kubb.game;
          return performance.now() - g.timedLast.at >= 500;
        });
      }
    }
    await page.waitForFunction(() =>
      window.__kubb.game.trail.actions.some((a) => a.type === "togo"),
    );
    assert.deepEqual(errors, []);
  },
);

browserTest(
  "Language follows the guest, the signed-in account and Automatic",
  async (t) => {
    const ctx = await site.browser.newContext({
      ...VIEWPORTS.portrait,
      viewport: { width: 320, height: 568 },
      locale: "de-AT",
    });
    t.after(() => ctx.close());

    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const row = page.locator("[data-test=settings-language]");
    const pick = async (value) => {
      await row.click();
      const option = page.locator(
        `[data-test=settings-language-pick] [data-value="${value}"]`,
      );
      await option.click();
      await page.waitForSelector("[data-test=settings-language]:enabled");
    };
    // a language's words are a file of their own, asked for when it is picked
    const speaks = (code) =>
      page.waitForFunction(
        (code) => document.documentElement.lang === code,
        code,
        { timeout: 10000 },
      );
    await page.goto(site.base + "/play/?social=accounts&nohowto=1");
    await page.waitForSelector("[data-test=home-signin]");
    assert.equal(await row.count(), 0);
    await page.click("[data-test=home-settings]");
    await row.waitFor();
    const title = page.locator(
      "[data-test=settings-over] .lk-page-head .lk-pop",
    );
    assert.match(await row.textContent(), /SpracheAutomatisch/);
    assert.equal(await title.textContent(), "Einstellungen");
    await pick("es");
    await speaks("es");
    assert.equal(await title.textContent(), "Ajustes");
    assert.equal(await page.getAttribute("html", "lang"), "es");
    assert.match(await row.textContent(), /IdiomaEspañol/);
    await pick("sv");
    await speaks("sv");
    assert.equal(await title.textContent(), "Inställningar");
    assert.equal(await page.getAttribute("html", "lang"), "sv");
    assert.equal(
      await page.getAttribute("[data-test=home-settings]", "aria-label"),
      "Inställningar",
    );
    assert.match(await row.textContent(), /SpråkSvenska/);
    assert.equal(
      await page.evaluate(() => localStorage.getItem("kubb:language")),
      '"sv"',
    );
    await page.reload();
    await page.click("[data-test=home-settings]");
    await row.waitFor();
    assert.match(await row.textContent(), /SpråkSvenska/);
    const accountUrl = site.base + "/api/account";
    const read = async () =>
      (await (await page.request.get(accountUrl)).json()).account;
    await signIn(page, "Blue Birch", "language@example.test");
    const { id } = await read();
    const initial = await page.request.put(accountUrl + "/language", {
      data: { account: id, language: "en", deviceLanguage: "de" },
    });
    assert.ok(initial.ok());
    const changes = [];
    page.on("request", (request) => {
      if (request.url() === accountUrl + "/language")
        changes.push(request.postDataJSON());
    });
    await page.goto(site.base + "/play/?social=accounts&nohowto=1");
    const settings = async () => {
      await page.waitForSelector("[data-test=home-account-card]");
      await page.click("[data-test=home-settings]");
      await row.waitFor();
    };
    await settings();
    assert.match(await row.textContent(), /LanguageEnglish/);
    await pick("auto");
    assert.match(await row.textContent(), /SpracheAutomatisch/);
    assert.deepEqual(changes, [
      { account: id, language: null, deviceLanguage: "de" },
    ]);
    assert.equal((await read()).language, undefined);
    await page.route("**/account/language", (route) => route.abort(), {
      times: 1,
    });
    await pick("sv");
    await page.waitForSelector("[data-test=language-error]");
    assert.match(await row.textContent(), /SpracheAutomatisch/);
    await pick("de");
    assert.equal((await read()).language, "de");
    await page.goto(site.base + solo);
    await waitStage(page, "guided");
    await words(page, "Drücke WERFEN. Achte auf die Spitze.");
    assert.equal(await page.textContent(button), "WERFEN");
    await page.goto(site.base + "/play/?social=accounts&nohowto=1");
    await settings();
    assert.equal(
      await page.evaluate(() => localStorage.getItem("kubb:language")),
      '"sv"',
    );
    await page.click("[data-test=account-signout]");
    await page.waitForSelector("[data-test=home-signin]");
    await page.goto(site.base + "/settings/?social=accounts");
    const bar = page.locator("[data-test=settings-language]");
    await bar.waitFor();
    assert.equal(
      await bar.locator('[aria-checked="true"]').textContent(),
      "Svenska",
    );
    assert.ok(
      await bar.evaluate((el) =>
        [...el.querySelectorAll("button")].every(
          (b) => b.scrollWidth <= b.clientWidth,
        ),
      ),
    );
    assert.equal(
      await page.textContent("[data-test=settings-title]"),
      "Inställningar",
    );
    await bar.locator('[data-value="de"]').click();
    await speaks("de");
    assert.equal(
      await page.textContent("[data-test=settings-title]"),
      "Einstellungen",
    );
    assert.equal(
      await page.getAttribute("[data-test=settings]", "aria-label"),
      "Einstellungen",
    );
    assert.equal(await page.getAttribute("html", "lang"), "de");
    assert.equal(
      await bar.locator('[aria-checked="true"]').textContent(),
      "Deutsch",
    );
    assert.deepEqual(errors, []);
  },
);
