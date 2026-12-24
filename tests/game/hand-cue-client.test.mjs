// The hand's instructions ("Press POWER at the white stripes.") are never under another
// line or label, on a phone held either way.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, played } from "./browser.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/hand-cue-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let site;
before(async () => {
  if (available) site = await serve({ stage4: true });
});
after(async () => {
  if (site) await site.close();
});

// what covers the instruction, or is covered by it: every text on screen that meets it
const meets = () => {
  const cue = document.querySelector("[data-test=hand-cue]");
  const c = cue.getBoundingClientRect();
  if (!c.width) return "no instruction";
  const out = [];
  const walk = document.createTreeWalker(
    document.querySelector("#ui"),
    NodeFilter.SHOW_TEXT,
  );
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || cue.contains(el)) continue;
    if (
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue;
    if (el.closest("[aria-hidden=true], .sr-only")) continue;
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    const r = range.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) continue;
    if (
      r.left < c.right &&
      r.right > c.left &&
      r.top < c.bottom &&
      r.bottom > c.top
    )
      out.push(`${el.className}: ${walk.currentNode.data}`);
  }
  if (c.left < 0 || c.right > innerWidth) out.push("off the screen");
  return out;
};

for (const [what, viewport, variant, locale, who, line] of [
  ["Kubb sideways", [667, 375], null, "en-US"],
  ["Kubb sideways in Spanish", [667, 375], null, "es-ES"],
  ["Power sideways", [667, 375], "power", "en-US"],
  ["Baseball upright, on a shared pitch", [375, 667], "baseball", "en-US", 1],
  ["Kubb upright", [375, 667], null, "sv-SE"],
  ["Kubb at the advantage line", [375, 667], null, "sv-SE", 0, "FRAMFLYTTAD"],
])
  browserTest(
    `${what}: the instructions are clear of every label`,
    async () => {
      const ctx = await site.browser.newContext({
        viewport: { width: viewport[0], height: viewport[1] },
        hasTouch: true,
        isMobile: true,
        locale,
      });
      try {
        await played(ctx);
        await ctx.addInitScript(() => {
          localStorage.setItem("kubb:handTaught", "true");
          localStorage.setItem("kubb:throw4", JSON.stringify("easy"));
        });
        const page = await ctx.newPage();
        await page.goto(
          `${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1${variant ? `&variant=${variant}` : ""}`,
        );
        if (variant)
          await page.click("[data-test=setup-go]", { timeout: 30000 });
        await page.waitForFunction(
          () => {
            const g = window.__kubb?.game;
            return (
              g?.phase === "aim" &&
              g.mayAct() &&
              !g.modal &&
              !g.modeHost?.holding &&
              g.out?.dial?.timing
            );
          },
          null,
          { timeout: 40000 },
        );
        // the line a shared pitch has over it
        if (who)
          await page.evaluate(() => {
            window.__kubb.game.whoActs = () => ({
              text: "YOUR THROW",
              mine: true,
            });
          });
        // the advantage line's chip, in the player's language
        if (line) {
          await page.evaluate(() => {
            const { hud } = window.__kubb.game;
            const update = hud.update.bind(hud);
            hud.update = (st) =>
              update({
                ...st,
                aim: st.aim && { ...st.aim, advText: "ADVANTAGE LINE  3.2 M" },
              });
          });
          await page.waitForFunction(
            (line) =>
              document.querySelector(".hud.adv").textContent.startsWith(line),
            line,
          );
        }
        await page.waitForTimeout(300);
        for (const step of ["POWER", "RELEASE"]) {
          await page.evaluate(() => {
            const g = window.__kubb.game;
            const now = performance.now() / 1000;
            if (!g.timedSwing) g.throwButton(now);
            else g.throwButton(g.timedSwing.t0 + 100 / g.timedSwing.descent);
          });
          await page.waitForFunction(
            () => !document.querySelector("[data-test=hand-cue]").hidden,
          );
          assert.deepEqual(await page.evaluate(meets), [], step);
        }
      } finally {
        await ctx.close();
      }
    },
  );

browserTest(
  "a line that stays up as the phone turns is placed again",
  async () => {
    const ctx = await site.browser.newContext({
      viewport: { width: 667, height: 375 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      await played(ctx);
      await ctx.addInitScript(() =>
        localStorage.setItem("kubb:handTaught", "true"),
      );
      const page = await ctx.newPage();
      await page.goto(`${site.base}/practice/`);
      const cue = page.locator("[data-test=hand-cue]");
      await cue.waitFor({ timeout: 40000 });
      for (const [width, height] of [
        [667, 375],
        [375, 667],
        [667, 375],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction((w) => window.__kubb.game.L.W === w, width);
        await page.waitForTimeout(200);
        const was = await cue.evaluate((el) => el.style.top);
        assert.deepEqual(await page.evaluate(meets), [], `${width} ${was}`);
        // nothing left from the other way up
        assert.equal(was !== "", width === 667, was);
      }
    } finally {
      await ctx.close();
    }
  },
);

for (const [what, viewport] of [
  ["upright", [375, 667]],
  ["on a desktop", [1440, 900]],
])
  browserTest(
    `Baseball ${what}: the instruction is clear of the last throw's result and of an emote`,
    async () => {
      const ctx = await site.browser.newContext({
        viewport: { width: viewport[0], height: viewport[1] },
      });
      try {
        await played(ctx);
        await ctx.addInitScript(() =>
          localStorage.setItem("kubb:handTaught", "true"),
        );
        const page = await ctx.newPage();
        await page.goto(
          `${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1&variant=baseball`,
        );
        await page.click("[data-test=setup-go]", { timeout: 30000 });
        await page.waitForFunction(
          () => {
            const g = window.__kubb?.game;
            return g?.phase === "aim" && g.mayAct() && g.out?.dial?.timing;
          },
          null,
          { timeout: 40000 },
        );
        const cue = "[data-test=hand-cue]:not([hidden])";
        await page.evaluate(() => {
          const g = window.__kubb.game;
          // (the opening throw's card, which later turns do not have)
          for (const el of document.querySelectorAll(".cue-card")) el.remove();
          // the last throw's advice stands before the next press, with its result
          const advice = { hint: "left" };
          Object.defineProperty(g, "comparison", {
            get: () => advice,
            set: () => {},
          });
          g.drawHandContact = () => {};
          g.result = {
            flag: "MISS",
            verdicts: {
              power: "ON",
              release: "LATE",
              steady: "STEADY",
              side: "PULLED LEFT",
            },
            age: -1000,
          };
        });
        await page.waitForSelector(cue);
        await page.waitForSelector("[data-test=verdicts] .chip");
        const clear = () =>
          page.evaluate(() => {
            const box = (el) => el.getBoundingClientRect();
            const c = box(document.querySelector("[data-test=hand-cue]"));
            return [
              ...document.querySelectorAll(
                ".center .flag, .center .chip, .emote-place[data-place=far]",
              ),
            ]
              .map((el) => [el.className, box(el)])
              .filter(
                ([, r]) =>
                  r.width &&
                  r.left < c.right &&
                  r.right > c.left &&
                  r.top < c.bottom &&
                  r.bottom > c.top,
              )
              .map(([name]) => name);
          });
        assert.deepEqual(await clear(), []);
        if (viewport[0] > viewport[1]) {
          await page.evaluate(() => {
            window.__kubb.game.result = null;
            document.querySelector(".emote-place[data-place=far]").hidden =
              false;
          });
          assert.deepEqual(await clear(), []);
        }
      } finally {
        await ctx.close();
      }
    },
  );

browserTest(
  "Power sideways: the last throw's result has the place to itself",
  async () => {
    const ctx = await site.browser.newContext({
      viewport: { width: 667, height: 375 },
    });
    try {
      await played(ctx);
      const page = await ctx.newPage();
      await page.goto(
        `${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1&variant=power`,
      );
      await page.click("[data-test=setup-go]", { timeout: 30000 });
      await page.waitForFunction(
        () => window.__kubb?.game?.phase === "aim" && window.__kubb.game.need,
        null,
        { timeout: 40000 },
      );
      await page.evaluate(() => {
        window.__kubb.game.result = { flag: "IN FOR NOW", age: -1000 };
      });
      await page.waitForSelector("[data-test=flag]:not([hidden])");
      const seen = (sel) =>
        page.evaluate(
          (s) => getComputedStyle(document.querySelector(s)).visibility,
          sel,
        );
      // no icon of the next move over it
      assert.equal(await seen(".pw.low .pw-next"), "hidden");
      assert.equal(await seen("#ui > .center"), "visible");
      // and it gives way to the question of where a move goes
      await page.evaluate(() => {
        const pick = document.createElement("div");
        pick.className = "pw-pick";
        pick.innerHTML = '<div class="pw-ask"></div>';
        document.querySelector(".pw").append(pick);
      });
      assert.equal(await seen("#ui > .center"), "hidden");
    } finally {
      await ctx.close();
    }
  },
);

// Words over the pitch that met: a throw's distance and its chips on a phone held
// sideways, and King Race's KING! and your finish time.
const boxes = (page, sel) =>
  page.$$eval(sel, (els) =>
    els
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom, says: el.textContent };
      }),
  );
const over = (a, b) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

browserTest(
  "Kubb sideways: the distance is clear of the throw's chips",
  async () => {
    const ctx = await site.browser.newContext({
      viewport: { width: 667, height: 375 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      await played(ctx);
      const page = await ctx.newPage();
      await page.goto(`${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1`);
      await page.waitForFunction(() => window.__kubb?.game?.phase === "aim");
      await page.evaluate(() => {
        const { hud } = window.__kubb.game;
        const update = hud.update.bind(hud);
        const verdicts = {
          power: "ON POWER",
          release: "ON TIME",
          steady: "STEADY",
          side: "STRAIGHT",
        };
        hud.update = (st) =>
          update({ ...st, flag: "IN", restText: "2.0 M AWAY", verdicts });
      });
      await page.waitForFunction(
        () => document.querySelectorAll(".chip").length > 2,
      );
      await page.waitForTimeout(300);
      const [rest] = await boxes(page, "[data-test=rest]");
      const others = await boxes(page, ".center .chip, .center .flag");
      assert.ok(rest && others.length > 3, JSON.stringify(others));
      assert.deepEqual(
        others.filter((x) => over(rest, x)),
        [],
      );
      assert.ok(rest.bottom <= 375 && rest.right <= 667, JSON.stringify(rest));
    } finally {
      await ctx.close();
    }
  },
);

for (const locale of ["de-DE", "es-ES", "sv-SE"])
  browserTest(
    `Baseball in ${locale}: the opening throw's line is whole on a phone`,
    async () => {
      const ctx = await site.browser.newContext({
        viewport: { width: 375, height: 667 },
        locale,
      });
      try {
        await played(ctx);
        const page = await ctx.newPage();
        await page.goto(
          `${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1&variant=baseball`,
        );
        await page.click("[data-test=setup-go]", { timeout: 30000 });
        const pill = page.locator(".bb-pill", { hasText: /\S{4}/ });
        await pill.waitFor();
        await page.evaluate(() => document.fonts.ready);
        const [said, wide, room] = await pill.evaluate((el) => [
          el.textContent,
          el.scrollWidth,
          el.clientWidth,
        ]);
        assert.ok(said.length > 10 && wide <= room, `${said}: ${wide} ${room}`);
      } finally {
        await ctx.close();
      }
    },
  );

for (const [width, height] of [
  [320, 568],
  [375, 667],
])
  browserTest(
    `Kubb at ${width} px: the bot's emote is clear of the instruction and the king`,
    async () => {
      const ctx = await site.browser.newContext({
        viewport: { width, height },
        locale: "sv-SE",
      });
      try {
        await played(ctx);
        await ctx.addInitScript(() =>
          localStorage.setItem("kubb:handTaught", "true"),
        );
        const page = await ctx.newPage();
        await page.goto(`${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1`);
        await page.waitForFunction(
          () => {
            const g = window.__kubb?.game;
            return g?.phase === "aim" && g.mayAct() && g.out?.dial?.timing;
          },
          null,
          { timeout: 40000 },
        );
        await page.evaluate(() =>
          window.__kubb.game.throwButton(performance.now() / 1000),
        );
        await page.waitForSelector("[data-test=hand-cue]:not([hidden])");
        await page.evaluate(() => {
          const places =
            document.querySelector(".emote-places") ??
            document.querySelector("#ui").appendChild(
              Object.assign(document.createElement("div"), {
                className: "emote-places",
              }),
            );
          places.innerHTML = '<div class="emote-place" data-place="far"></div>';
        });
        await page.waitForTimeout(200);
        const [far] = await boxes(page, ".emote-place[data-place=far]");
        const [words] = await boxes(page, "[data-test=hand-cue]");
        assert.ok(!over(far, words), JSON.stringify([far, words]));
        // the king stands in the middle of the pitch; the picture is the middle half of
        // its box
        const right = far.right - (far.right - far.left) / 4;
        assert.ok(right < width / 2 - 15, JSON.stringify(far));
      } finally {
        await ctx.close();
      }
    },
  );

for (const [width, height] of [
  [390, 844],
  [360, 640],
])
  browserTest(
    `Kubb at ${width} x ${height}: while you aim, the bot's emote is clear of the kubb aimed at`,
    async () => {
      const ctx = await site.browser.newContext({
        viewport: { width, height },
      });
      try {
        await played(ctx);
        await ctx.addInitScript(() =>
          localStorage.setItem("kubb:handTaught", "true"),
        );
        const page = await ctx.newPage();
        await page.goto(`${site.base}/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1`);
        await page.waitForFunction(
          () => {
            const g = window.__kubb?.game;
            return g?.phase === "aim" && g.mayAct();
          },
          null,
          { timeout: 40000 },
        );
        await page.evaluate(() => {
          const places =
            document.querySelector(".emote-places") ??
            document.querySelector("#ui").appendChild(
              Object.assign(document.createElement("div"), {
                className: "emote-places",
              }),
            );
          places.innerHTML = '<div class="emote-place" data-place="far"></div>';
        });
        const [far] = await boxes(page, ".emote-place[data-place=far]");
        // the kubb aimed at stands in the middle; the bubble ends at 96 of its place's 164
        const right = far.left + ((far.right - far.left) * 96) / 164;
        assert.ok(far.left >= 0, JSON.stringify(far));
        assert.ok(right < width / 2 - 30, JSON.stringify(far));
      } finally {
        await ctx.close();
      }
    },
  );
