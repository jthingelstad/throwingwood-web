// King Race against the computer on a phone. The hand names each press, and the
// clock stops while the player is away. Pitch server and api on this machine.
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
    "# tests/game/speed-race-phone.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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
async function racing(width, height, game = "kingrace") {
  const ctx = await site.browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const email = `phone-racer${++who}@example.test`;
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
    `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=speed&game=${game}&play=1&nohowto=1&social=accounts`,
  );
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

for (const [width, height] of [
  [320, 568],
  [430, 932],
])
  browserTest(
    `the race hand shows each step in place at ${width} px`,
    async (t) => {
      const { ctx, page } = await racing(width, height);
      t.after(() => ctx.close());
      const hint = page.locator("[data-test=look-hint][data-hand]");
      await hint.waitFor();
      // A tap briefly scales the button. Compare its layout before transforms.
      const layout = () =>
        hint.evaluate((el) => [
          el.offsetLeft,
          el.offsetTop,
          el.offsetWidth,
          el.offsetHeight,
        ]);
      const place = await layout();
      const box = await hint.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      assert.ok(box.y >= 0 && box.y + box.height <= height);
      assert.equal(await hint.textContent(), "THROW");
      await hint.tap();
      await page.locator("[data-test=look-hint][data-hand=power]").waitFor();
      assert.equal(await hint.textContent(), "POWER");
      assert.deepEqual(await layout(), place);
      await page.evaluate(() => {
        const g = window.__kubb.game;
        const t = g.out.dial.timing;
        g.throwButton(g.timedSwing.t0 + t.back / t.descent);
      });
      await page.locator("[data-test=look-hint][data-hand=release]").waitFor();
      assert.equal(await hint.textContent(), "RELEASE");
      assert.deepEqual(await layout(), place);
      assert.equal(
        await page.locator("[data-test=look-steps]").isVisible(),
        false,
      );
    },
  );

browserTest(
  "a race against the computer stands still while the page is away, and goes on when told",
  async () => {
    const { ctx, page } = await racing(375, 667);
    const away = (on) =>
      page.evaluate((on) => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => on,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, on);
    const state = () =>
      page.evaluate(() => {
        const g = window.__kubb.game;
        const v = g.engine.need()?.variant;
        const other = Object.keys(v.lanes).find((L) => L !== v.lane);
        return {
          now: g.raceNow(),
          theirs: v.lanes[other].batons ?? 0,
          paused: !document.querySelector("[data-test=speed-paused]").hidden,
        };
      });
    await away(true);
    const held = await state();
    assert.equal(held.paused, true, "Paused shows");
    await page.waitForTimeout(4000);
    await away(false);
    const after = await state();
    assert.equal(after.now, held.now, "the clock stood still");
    assert.equal(after.theirs, held.theirs, "the computer threw nothing");
    assert.equal(after.paused, true, "still paused until told");
    // a press of THROW is not a swing while paused
    assert.equal(
      await page.evaluate(() =>
        window.__kubb.game.throwButton(performance.now() / 1000),
      ),
      false,
    );
    await page.getByRole("button", { name: "Go on" }).tap();
    await page.waitForFunction(
      (t) => window.__kubb.game.raceNow() > t + 500,
      held.now,
    );
    assert.equal((await state()).paused, false);
    await ctx.close();
  },
);

browserTest(
  "the second game stands still while the page is away too",
  async () => {
    const { ctx, page } = await racing(390, 844, "many");
    const away = (on) =>
      page.evaluate((on) => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => on,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, on);
    const state = () =>
      page.evaluate(() => ({
        many: !!window.__kubb.game.engine.need()?.variant?.many,
        now: window.__kubb.game.raceNow(),
        paused: !document.querySelector("[data-test=speed-paused]").hidden,
      }));
    await away(true);
    const held = await state();
    assert.equal(held.many, true, "the second game");
    assert.equal(held.paused, true, "Paused shows");
    await page.waitForTimeout(2000);
    await away(false);
    assert.equal((await state()).now, held.now, "the clock stood still");
    await page.getByRole("button", { name: "Go on" }).tap();
    await page.waitForFunction(
      (t) => window.__kubb.game.raceNow() > t + 500,
      held.now,
    );
    await ctx.close();
  },
);

for (const [w, h] of [
  [568, 320],
  [640, 400],
  [844, 390],
])
  browserTest(
    `held sideways at ${w}×${h}, the clock and the names are clear of MENU`,
    async () => {
      const { ctx, page } = await racing(w, h);
      const { menu, parts, W } = await page.evaluate(() => {
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return [r.left, r.top, r.right, r.bottom].map(Math.round);
        };
        return {
          W: innerWidth,
          menu: box(document.querySelector(".menu-btn")),
          parts: [...document.querySelectorAll(".sp-time, .sp-who, .sp-track")]
            .filter((el) => el.getClientRects().length)
            .map(box),
        };
      });
      assert.ok(parts.length >= 5, `${parts.length} parts`);
      for (const a of parts) {
        assert.ok(
          a[0] >= menu[2] - 1 ||
            a[2] <= menu[0] + 1 ||
            a[1] >= menu[3] ||
            a[3] <= menu[1],
          `${a} over MENU ${menu}`,
        );
        assert.ok(a[0] >= 0 && a[2] <= W, `${a} on the screen`);
      }
      // a notch at each end moves them right and the throw's dial left: room for both
      if (w > 800)
        assert.ok(Math.max(...parts.map((a) => a[2])) <= W * 0.6, `${parts}`);
      await ctx.close();
    },
  );

browserTest(
  "upright, both names stand on the lanes' own ground, and a word under them",
  async () => {
    const { ctx, page } = await racing(390, 844);
    for (const [width, height] of [
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      const [ground, word, ...names] = await page.evaluate(() => {
        const call = document.createElement("div");
        call.className = "sp-call sp-word sp-big";
        call.style.animation = "none";
        call.textContent = "King's open";
        document.querySelector(".sp-calls").append(call);
        const all = [
          document.querySelector(".sp-lanes"),
          call,
          ...document.querySelectorAll(".sp-who"),
        ].map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, end: r.bottom };
        });
        call.remove();
        return all;
      });
      assert.equal(names.length, 2);
      for (const n of names)
        assert.ok(
          n.left >= ground.left && n.right <= ground.right,
          `${width}: ${JSON.stringify([n, ground])}`,
        );
      assert.ok(word.top >= ground.end, `${width}: ${word.top} ${ground.end}`);
    }
    await ctx.close();
  },
);

browserTest(
  "the second game: nothing coming pulses with reduced motion, Games says how many it is against, and it goes on as itself",
  async () => {
    const { ctx, page } = await racing(390, 844, "many");
    await page.emulateMedia({ reducedMotion: "reduce" });
    const moving = await page.evaluate(() => {
      const slot = document.createElement("i");
      slot.className = "many-slot";
      slot.dataset.kubb = "coming";
      document.querySelector(".many").append(slot);
      const name = getComputedStyle(slot).animationName;
      slot.remove();
      return name;
    });
    assert.equal(moving, "none");
    await page.waitForFunction(() => localStorage["kubb:mode:speed:game"]);
    await page.goto(`${site.base}/play/?social=accounts`);
    await page.evaluate(() => localStorage.setItem("kubb:mode", '"speed"'));
    await page.reload();
    await page.locator("[data-tab=games]").click({ timeout: 60000 });
    const row = page.locator("[data-test=mode-game]").first();
    assert.equal(
      await row.locator("b").textContent(),
      "You vs 7 Beginner Bots",
    );
    await row.click();
    await page.waitForFunction(
      () => window.__kubb?.game?.racing && window.__kubb.game.need.variant.many,
      null,
      { timeout: 60000 },
    );
    // and its rematch is the same game
    await page.evaluate(() => window.__kubb.game.modeHost.actions.again());
    await page.waitForFunction(
      () =>
        window.__kubb.game.trail.actions.length === 0 &&
        window.__kubb.game.need.variant?.many,
      null,
      { timeout: 20000 },
    );
    await ctx.close();
  },
);

for (const [width, height] of [
  [375, 667],
  [667, 375],
])
  browserTest(
    `KING! stands clear of your finish time at ${width} px`,
    async (t) => {
      const { ctx, page } = await racing(width, height);
      t.after(() => ctx.close());
      const met = await page.evaluate(() => {
        // the two as a race's last throw shows them, without their animation
        const big = document.createElement("div");
        big.className = "sp-call sp-word sp-big sp-finish";
        big.innerHTML = "<span>Finish</span><span>43.24</span>";
        document.querySelector("[data-test=speed-calls]").append(big);
        const king = document.createElement("div");
        king.className = "king-word still";
        king.textContent = "KING!";
        document.querySelector("#ui").append(king);
        big.style.animation = "none";
        const [a, b] = [big, king].map((el) => el.getBoundingClientRect());
        return { finish: a.bottom, king: b.top, foot: b.bottom };
      });
      assert.ok(met.king >= met.finish - 2, JSON.stringify(met));
      assert.ok(met.foot < height, JSON.stringify(met));
    },
  );

// A press at the wrong moment lets the baton down, and the hand says which one. Each
// game's scoreboard is drawn over the page's own words, so they stand under it.
for (const game of ["kingrace", "many"])
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ])
    browserTest(
      `${game}: "Too soon" stands clear of the scoreboard at ${width} px`,
      async (t) => {
        const { ctx, page } = await racing(width, height, game);
        t.after(() => ctx.close());
        await page.waitForFunction(
          () => window.__kubb.game.out?.dial?.timing,
          null,
          { timeout: 20000 },
        );
        await page.evaluate(() => {
          const g = window.__kubb.game;
          const t = g.out.dial.timing;
          const at = performance.now() / 1000;
          const back = at + t.back / t.descent;
          for (const x of [at, back, back + 0.05]) g.throwButton(x, 0);
        });
        const cue = page.locator("[data-test=hand-cue]:not([hidden])");
        await cue.waitFor();
        assert.equal(await cue.textContent(), "Too soon. Wait for gold.");
        const over = await page.evaluate(() => {
          const c = document
            .querySelector("[data-test=hand-cue]")
            .getBoundingClientRect();
          return [
            ...document.querySelectorAll(
              ".sp-lanes, .many-tiles, .many-plate, .many-tip, .many-hit",
            ),
          ]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.width &&
                r.left < c.right &&
                r.right > c.left &&
                r.top < c.bottom &&
                r.bottom > c.top
              );
            })
            .map((el) => el.className);
        });
        assert.deepEqual(over, []);
      },
    );
