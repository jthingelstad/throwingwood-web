// A device that played the released 3.2 and 3.3 opens 4.0. tests/fixtures/saved-*.json is
// what those builds (web 3.2.17 and 3.2.80) themselves left in localStorage after a few
// throws of a match on the Beach, with every setting moved off its first value.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { serve, signedOutAsk, VIEWPORTS } from "./browser.mjs";

const available = existsSync(chromium.executablePath());
const browserTest = available ? test : test.skip;
let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    stage4: true,
    publicModes: ["baseball", "power", "speed"],
  });
  site = await serve({ stage4: true, api: local.httpUrl, togo: true });
});
after(async () => {
  await site?.close();
  await local?.close();
});

const NEW_IN_4 = ["throw4", "playedMatch", "handProgress", "handTaught"];

for (const minor of ["3.2", "3.3"])
  browserTest(`what ${minor} kept is all there in 4.0`, async (t) => {
    const { saved } = JSON.parse(
      readFileSync(
        new URL(`../fixtures/saved-${minor}.json`, import.meta.url),
        "utf8",
      ),
    );
    const ctx = await site.browser.newContext(VIEWPORTS.portrait);
    t.after(() => ctx.close());
    // once: what 4.0 writes itself is never put back
    await ctx.addInitScript((saved) => {
      if (localStorage.getItem("kubb:soloMatch") !== null) return;
      for (const [k, v] of Object.entries(saved))
        localStorage.setItem(`kubb:${k}`, JSON.stringify(v));
    }, saved);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && !signedOutAsk(m)) errors.push(m.text());
    });
    const kept = () =>
      page.evaluate(() =>
        Object.fromEntries(
          Object.entries(localStorage)
            .filter(([k]) => k.startsWith("kubb:"))
            .map(([k, v]) => [k.slice(5), JSON.parse(v)]),
        ),
      );
    const holds = async (at) => {
      const now = await kept();
      for (const [k, v] of Object.entries(saved))
        if (k !== "soloMatch") assert.deepEqual(now[k], v, `${k}, ${at}`);
      return now;
    };

    // home: a player who has played is shown the modes, not the first launch
    await page.goto(`${site.base}/play/`);
    await page.waitForSelector("[data-test=modes-next]");
    const home = await holds("home");
    for (const k of NEW_IN_4) assert.ok(!(k in home), `${k} is not made up`);

    // Settings shows what was picked
    await page.goto(`${site.base}/settings/`);
    await page.waitForSelector("[data-test=settings]");
    const name = await page.innerText("[data-test=settings-name-text]");
    assert.equal(name.toLowerCase(), saved.name.toLowerCase());
    const picked = await page.$$eval(
      "[data-test=settings] :is([aria-pressed=true], [aria-checked=true])",
      (els) => els.map((el) => el.dataset.value ?? el.textContent.trim()),
    );
    for (const v of ["off", "hard", "left"])
      assert.ok(picked.includes(v), `${v} in ${picked}`);

    // the match is offered, and goes on where it stopped, on the engine it began on
    await page.goto(`${site.base}/p/k7m2qx4pz9ab?solo=1&nohowto=1`);
    await page.click("[data-test=resume-go]");
    await page.waitForFunction(() => window.__kubb?.game.mode === "match");
    const at = await page.evaluate(() => {
      const { game } = window.__kubb;
      return {
        actions: game.trail.actions,
        scene: game.viewData?.scene,
        hand: !!game.hand4,
      };
    });
    assert.deepEqual(at.actions, saved.soloMatch.actions);
    assert.equal(at.scene, "beach");
    assert.equal(at.hand, false, "the throw it began with");

    // drawn as the hand, on every step (Jamie, 2026-12-26), and thrown by its own engine
    // (the kubbs are stood up and the bot's turn is over first)
    await page.waitForFunction(
      () => {
        document.querySelector("[data-test=raise-auto-all]")?.click();
        document
          .querySelector("[data-test=skip], [data-test=cpu-skip]")
          ?.click();
        const { game } = window.__kubb;
        return game.phase === "aim" && game.mayAct() && !game.modal;
      },
      null,
      { polling: 200, timeout: 30000 },
    );
    const pressed = () =>
      page.evaluate(() => {
        const { game } = window.__kubb;
        const n = performance.now() / 1000;
        game.throwButton(n);
        return new Promise((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              done({
                shown: game.meterShown?.hand === true && !game.meterShown.hud,
                step: document.querySelector("[data-hand]")?.dataset.hand,
              }),
            ),
          ),
        );
      });
    assert.deepEqual(await pressed(), { shown: true, step: "power" });
    await page.waitForTimeout(600);
    assert.deepEqual(await pressed(), { shown: true, step: "release" });
    const after = await holds("resumed");
    assert.equal(after.soloMatch.id, saved.soloMatch.id);
    assert.equal(after.soloMatch.engine, minor);
    assert.deepEqual(errors, []);
  });
