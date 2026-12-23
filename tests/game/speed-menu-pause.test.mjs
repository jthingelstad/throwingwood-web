// The menu and the sheets over a race against the computer: the race stands still, a
// throw in the air with it, and goes on from there.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/speed-menu-pause.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: ["speed"] });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

let who = 0;
async function racing(width, height, game = "kingrace", first = false) {
  const ctx = await site.browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const email = `menu-racer${++who}@example.test`;
  const post = async (path, data) => {
    const r = await page.request.post(`${site.base}/api/account/${path}`, {
      data,
    });
    assert.ok(r.ok(), `${path} ${r.status()}`);
  };
  await post("start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await post("verify", { email, code });
  await page.request.put(`${site.base}/api/account/card`, {
    data: { name: "Ada Birch", king: "snow", city: null },
  });
  await page.goto(
    `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=speed&game=${game}&play=1${first ? "" : "&nohowto=1"}&social=accounts`,
  );
  if (first) return { ctx, page };
  // past GO, this lane aiming
  await page.waitForFunction(
    () => {
      const g = window.__kubb?.game;
      return g?.racing && g.raceNow() > 300 && g.phase === "aim";
    },
    null,
    { timeout: 60000 },
  );
  return { ctx, page };
}

const state = (page) =>
  page.evaluate(() => {
    const g = window.__kubb.game;
    const v = g.engine.need()?.variant;
    const thrown = {};
    for (const [L, l] of Object.entries(v.lanes)) thrown[L] = l.batons ?? 0;
    return {
      now: g.raceNow(),
      phase: g.phase,
      flown: g.play?.t ?? null,
      me: v.lane,
      thrown,
      actions: g.trail.actions.length,
    };
  });
const frames = (page, n = 3) =>
  page.evaluate(async (n) => {
    while (n--) await new Promise(requestAnimationFrame);
  }, n);

// One timed throw, once this lane may aim: the power tap and the release in their
// windows' middles, as a person's taps. Resolves once the throw has been sent.
const throwOnce = (page, label = "") =>
  page.evaluate(async (label) => {
    const g = window.__kubb.game;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const until = async (t) => {
      while (performance.now() / 1000 < t - 0.004) await frame();
    };
    const end = performance.now() + 20000;
    while (performance.now() < end) {
      await frame();
      const v = g.need?.variant;
      const me = v?.lanes?.[v?.lane];
      const now = g.raceNow?.();
      const p = g.out?.aim?.plan;
      if (
        !(g.phase === "aim" && g.mayAct() && !g.timedSwing && me && p) ||
        !(now >= 0 && now >= me.known)
      )
        continue;
      if (!g.throwButton(performance.now() / 1000)) continue;
      const s = g.timedSwing;
      if (!s) continue;
      const at = s.t0 + (p.powerLo + p.powerHi) / 2 / s.descent;
      await until(at);
      if (g.timedSwing !== s) continue;
      g.timedSwing = null;
      g.timedPowerTap(s, at);
      if (g.timedSwing !== s) continue;
      const rel = s.swingAt + (p.release + s.back) / s.sweep;
      await until(rel);
      if (g.timedSwing !== s) continue;
      g.timedSwing = null;
      g.timedTap(s, rel);
      // until it is sent: a sliced throw goes once its job has completed
      for (
        let i = 0;
        i < 60 && (g.phase === "aim" || g.engine.job || g.raceSlicedActs);
        i++
      )
        await frame();
      return;
    }
    const v = g.need?.variant;
    throw new Error(
      label +
        " no throw in 20 s: " +
        JSON.stringify({
          phase: g.phase,
          may: g.mayAct(),
          need: g.need?.kind,
          lane: v?.lane,
          vphase: v?.phase,
          now: g.raceNow?.(),
          known: v?.lanes?.[v?.lane]?.known,
          plan: !!g.out?.aim?.plan,
          swing: !!g.timedSwing,
          modal: g.modal,
        }),
    );
  }, label);

for (const game of ["kingrace", "many"])
  browserTest(`the menu and How it plays hold the race (${game})`, async () => {
    const { ctx, page } = await racing(390, 844, game);
    await page.locator(".menu-btn").tap();
    await page.locator("[data-test=menu-card]").waitFor();
    await frames(page);
    const held = await state(page);
    await page.waitForTimeout(5000);
    assert.deepEqual(await state(page), held, "nothing moved under the menu");
    // on to the rules, from the menu: still held (but for the change of sheet itself)
    await page.locator("[data-test=menu-rules]").tap();
    await page.locator(".mode-how > *").first().waitFor();
    await frames(page);
    const rules = await state(page);
    assert.ok(rules.now - held.now < 150, `${rules.now - held.now} ms ran`);
    await page.waitForTimeout(3000);
    assert.deepEqual(await state(page), rules, "nor under the rules");
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      (t) => window.__kubb.game.raceNow() > t,
      held.now,
    );
    const back = await state(page);
    assert.ok(back.now - rules.now < 1000, `on from ${rules.now}: ${back.now}`);
    for (const L of Object.keys(back.thrown))
      assert.ok(back.thrown[L] - rules.thrown[L] <= 1, `no burst from ${L}`);
    await ctx.close();
  });

// RESIGN asks first, in the menu's place: the race stands still under the question too, and
// goes on from there with KEEP PLAYING
browserTest("the question before RESIGN holds the race", async () => {
  const { ctx, page } = await racing(390, 844);
  await page.locator(".menu-btn").tap();
  await page.locator("[data-test=menu-resign]").waitFor();
  await frames(page);
  const held = await state(page);
  await page.locator("[data-test=menu-resign]").tap();
  await page.getByText("Resign this game?").waitFor();
  await page.waitForTimeout(2500);
  assert.deepEqual(await state(page), held, "nothing moved under the question");
  await page.locator("[data-test=resign-no]").tap();
  await page.waitForFunction((t) => window.__kubb.game.raceNow() > t, held.now);
  const back = await state(page);
  assert.ok(back.now - held.now < 1000, `on from ${held.now}: ${back.now}`);
  await ctx.close();
});

// The first hand lesson runs on a practice pitch before the race exists.
for (const game of ["kingrace", "many"])
  browserTest(
    `the first hand lesson precedes the race (${game})`,
    async (t) => {
      const { ctx, page } = await racing(390, 844, game, true);
      t.after(() => ctx.close());
      const skip = page.locator("[data-test=hand-skip]");
      await skip.waitFor();
      const before = () =>
        page.evaluate(() => {
          const g = window.__kubb.game;
          return [g.lesson, g.mode, g.raceNow()];
        });
      assert.deepEqual(await before(), ["guided", "practice", null]);
      await page.waitForTimeout(4000); // longer than the countdown
      assert.deepEqual(await before(), ["guided", "practice", null]);
      await skip.tap();
      await page.waitForFunction(() => {
        const g = window.__kubb.game;
        return g.racing && g.raceNow() != null;
      });
      const ready = await state(page);
      assert.ok(ready.now < 0, "a fresh countdown after the lesson");
      assert.ok(Object.values(ready.thrown).every((n) => n === 0));
      await page.waitForFunction(() => window.__kubb.game.raceNow() > 0);
      assert.equal(
        await page.evaluate(() => !!window.__kubb.game.need.variant.many),
        game === "many",
      );
    },
  );

browserTest(
  "a throw in the air hangs under the menu, then lands once",
  async () => {
    const { ctx, page } = await racing(390, 844);
    const before = await state(page);
    await throwOnce(page);
    await page.waitForFunction(() => {
      const g = window.__kubb.game;
      return g.phase === "play" && g.play?.t > 0.1;
    });
    await page.evaluate(() => document.querySelector(".menu-btn").click());
    await frames(page);
    // (the throw's own working out may still be ending)
    await page.waitForFunction(() => !window.__kubb.game.engine.job);
    await frames(page);
    const held = await state(page);
    assert.equal(held.phase, "play");
    await page.waitForTimeout(3000);
    assert.deepEqual(await state(page), held);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__kubb.game.phase === "aim", null, {
      timeout: 20000,
    });
    const after = await state(page);
    assert.equal(after.thrown[after.me], before.thrown[before.me] + 1);
    await ctx.close();
  },
);
