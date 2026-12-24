// Real paired tabs and an eight-lane Kubb 99 game on the candidate build.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { saveOf } from "../../src/game/solo-save.js";
import words from "../../src/game/game-words.json" with { type: "json" };
import { serve, played, VIEWPORTS } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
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
async function player(t, options = VIEWPORTS.portrait) {
  const ctx = await site.browser.newContext(options);
  t.after(() => ctx.close());
  await played(ctx);
  const errors = [];
  ctx.on("weberror", (e) => {
    if (e.page()?.url().startsWith(site.base)) errors.push(e.error().message);
  });
  t.after(() => assert.deepEqual(errors, []));
  return ctx.newPage();
}
const link = (query) =>
  site.base + "/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1&social=accounts" + query;
const saved = (p, key) =>
  p.evaluate((key) => JSON.parse(localStorage.getItem("kubb:" + key)), key);
browserTest(
  "a second 4.1 Backyard tab cannot replace a game held by the first",
  async (t) => {
    const p = await player(t);
    const q = await p.context().newPage();
    await p.goto(link(""));
    await p.waitForFunction(() => !!localStorage.getItem("kubb:soloMatch"));
    const before = await saved(p, "soloMatch");
    await q.goto(link(""));
    await q.waitForSelector("[data-test=solo-elsewhere]");
    assert.deepEqual(await saved(q, "soloMatch"), before);
    await p.close();
    await q.locator("[data-test=solo-elsewhere] button").first().click();
    await q.click("[data-test=resume-go]");
    await q.waitForFunction(() => window.__kubb?.game.mode === "match");
    assert.equal((await saved(q, "soloMatch")).id, before.id);
  },
);

browserTest(
  "a setup left open across another tab's start never overwrites its save",
  async (t) => {
    const p = await player(t);
    const q = await p.context().newPage();
    for (const tab of [p, q]) {
      await tab.goto(link("&variant=baseball"));
      await tab.waitForSelector("[data-test=setup-go]");
    }
    await p.click("[data-test=setup-go]");
    await p.waitForFunction(
      () => !!localStorage.getItem("kubb:mode:baseball:game"),
    );
    const before = await saved(p, "mode:baseball:game");
    await p.close();
    await q.click("[data-test=setup-go]");
    await q.waitForSelector("[data-test=mode-elsewhere]");
    assert.deepEqual(await saved(q, "mode:baseball:game"), before);
    await q.locator("[data-test=mode-elsewhere] button").first().click();
    await q.locator("[data-test=mode-resume] button").first().click();
    await q.waitForFunction(() => window.__kubb?.game.mode === "match");
    assert.equal((await saved(q, "mode:baseball:game")).id, before.id);
  },
);

browserTest(
  "Kubb 99 runs its seven bots to final standings after elimination and shows the same result on reload",
  async (t) => {
    const p = await player(t, {
      viewport: { width: 320, height: 568 },
      locale: "de-DE",
      reducedMotion: "reduce",
    });
    await p.goto(link("&variant=speed&game=many"));
    await p.waitForFunction(
      () => window.__kubb?.game.racing && window.__kubb.game.raceNow() > 200,
    );
    await p.evaluate(() => window.__kubb.game.resign("A"));
    const table = p.locator("[data-test=many-places]");
    await table.waitFor();
    const standings = async () => {
      await p.waitForSelector("[data-test=many-final]", { timeout: 90000 });
      const rows = await table.locator("tbody tr").allTextContents();
      assert.equal(rows.length, 8);
      const { kind, first, leader } = await p.evaluate(() => {
        const n = window.__kubb.game.need;
        return {
          kind: n.kind,
          first: n.variant.order?.[0],
          leader: n.variant.winner,
        };
      });
      assert.equal(kind, "over");
      assert.equal(leader, first);
      return rows;
    };
    const final = await standings();
    assert.match(await p.locator(".sp-end-why").innerText(), /Platz 8 von 8/);
    assert.ok(final.at(-1).includes(words["race.Left"].de), final.at(-1));
    const rect = await p.locator(".sp-end-go .sp-rematch").boundingBox();
    assert.ok(rect?.y >= 0 && rect.y + rect.height <= 568);
    const done = await saved(p, "mode:speed:done");
    assert.equal(done.length, 1);
    assert.equal(await saved(p, "mode:speed:game"), null);
    await p.reload();
    assert.deepEqual(await standings(), final);
    assert.deepEqual(await saved(p, "mode:speed:done"), done);
    assert.equal(await saved(p, "mode:speed:game"), null);
    await p.click(".sp-end-go .sp-rematch");
    await p.waitForFunction(() => window.__kubb.game.need.kind !== "over");
    assert.equal(await p.evaluate(() => history.state?.raceResult), null);
  },
);

browserTest(
  "a preview King Race keeps its 4.0 result on reload and rematches on 4.1",
  async (t) => {
    const p = await player(t);
    const speed = link("&variant=speed");
    await p.goto(speed);
    await p.waitForSelector("[data-test=mode-pick]");
    const start = await p.evaluate(async () => {
      const old = await window.__kubb.engines.loadEngine("4.0");
      old.newMatch({
        seed: 7,
        first: "A",
        cpu: "B",
        variant: "speed",
        game: "kingrace",
      });
      return old.snapshot();
    });
    const trail = { kind: "match", start, now: start, actions: [], hashes: [] };
    const save = saveOf({ mode: "match", trail }, "4.0");
    await p.evaluate(
      (s) => localStorage.setItem("kubb:mode:speed:game", JSON.stringify(s)),
      {
        ...save,
        variant: "speed",
        level: "beginner",
        owner: null,
        rev: JSON.parse(start).opts.variantRev,
      },
    );
    await p.goto(speed + "&resume=1");
    const version = () => p.evaluate(() => window.__kubb.game.engine.version);
    await p.waitForFunction(
      () => window.__kubb?.game.racing && window.__kubb.game.raceNow() > 100,
    );
    assert.equal(await version(), "4.0.18");
    await p.evaluate(() => window.__kubb.game.resign("A"));
    const again = p.locator(".sp-end-go .sp-rematch");
    await again.waitFor();
    const done = await saved(p, "mode:speed:done");
    assert.equal(done.length, 1);
    await p.reload();
    await again.waitFor();
    assert.equal(await version(), "4.0.18");
    assert.deepEqual(await saved(p, "mode:speed:done"), done);
    assert.equal(await saved(p, "mode:speed:game"), null);
    await again.click();
    await p.waitForFunction(() => window.__kubb.game.need.kind !== "over");
    assert.equal(await version(), "4.1.1");
  },
);

// Codex on web #835: the slot's guard refused every other match while a newer version's
// was in it, right after the card had said that one could be played.
const newerSave = (engine) => ({
  ...JSON.parse(readFileSync("tests/fixtures/solo-save-4.1.json", "utf8")),
  engine,
});
const putOnce = (p, entries) =>
  p.addInitScript((entries) => {
    if (sessionStorage.getItem("qa-put")) return;
    sessionStorage.setItem("qa-put", "1");
    for (const [key, value] of Object.entries(entries))
      localStorage.setItem("kubb:" + key, JSON.stringify(value));
  }, entries);

// Storage with no room for a match under `key`; a short value ("null") still fits.
const noRoomFor = (p, key) =>
  p.addInitScript((full) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === full && value.length > 100)
        throw new DOMException("full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  }, "kubb:" + key);

browserTest(
  "a newer version's match lets another one start, and is set aside whole",
  async (t) => {
    const p = await player(t);
    const newer = newerSave("99.0");
    await putOnce(p, { soloMatch: newer });
    await p.goto(link(""));
    await p.click("[data-test=solo-newer] [data-default]");
    await p.waitForFunction(() => window.__kubb?.game.mode === "match");
    await p.waitForFunction(
      (id) => JSON.parse(localStorage.getItem("kubb:soloMatch"))?.id !== id,
      newer.id,
    );
    assert.equal(await p.locator("[data-test=solo-elsewhere]").count(), 0);
    assert.deepEqual(await saved(p, "soloMatchNewer"), newer);
  },
);

browserTest(
  "with no room to set a newer version's match aside, it stays and another one plays unkept",
  async (t) => {
    const p = await player(t);
    const newer = newerSave("99.0");
    await putOnce(p, { soloMatch: newer });
    await noRoomFor(p, "soloMatchNewer");
    await p.goto(link(""));
    await p.click("[data-test=solo-newer] [data-default]");
    await p.waitForFunction(() => window.__kubb?.game.mode === "match");
    await p.waitForTimeout(500);
    for (const card of ["solo-elsewhere", "kept-elsewhere"])
      assert.equal(await p.locator(`[data-test=${card}]`).count(), 0);
    assert.deepEqual(await saved(p, "soloMatch"), newer);
  },
);

browserTest(
  "a match an older page set aside is offered here, and goes on",
  async (t) => {
    const p = await player(t);
    const aside = newerSave("4.1");
    await putOnce(p, { soloMatchNewer: aside });
    await p.goto(link(""));
    await p.click("[data-test=resume-go]");
    await p.waitForFunction(() => window.__kubb?.game.mode === "match");
    assert.equal((await saved(p, "soloMatch")).id, aside.id);
    assert.equal(await saved(p, "soloMatchNewer"), null);
  },
);

for (const [does, button] of [
  ["goes on", "resume-go"],
  ["makes way for a new one", "resume-new"],
])
  browserTest(
    `a match set aside, with no room to bring it back, ${does}`,
    async (t) => {
      const p = await player(t);
      const aside = newerSave("4.1");
      await putOnce(p, { soloMatchNewer: aside });
      await noRoomFor(p, "soloMatch");
      await p.goto(link(""));
      await p.click(`[data-test=${button}]`);
      await p.waitForFunction(() => window.__kubb?.game.mode === "match");
      assert.equal(await p.locator("[data-test=solo-elsewhere]").count(), 0);
      const now = await p.evaluate(() => window.__kubb.game.trail.start);
      assert.equal(now === aside.start, button === "resume-go");
      assert.deepEqual(
        await saved(p, "soloMatchNewer"),
        button === "resume-go" ? aside : null,
      );
    },
  );

// The browser lets a lock go a moment after it is released: the new match asked for the
// slot too soon, and was told that another tab had it.
browserTest(
  "PLAY NOW, then NEW MATCH, lets a kept match go and starts another",
  async (t) => {
    const p = await player(t);
    const kept = newerSave("4.1");
    await putOnce(p, { soloMatch: kept });
    await p.goto(link(""));
    await p.click("[data-test=resume-new]");
    await p.waitForFunction(() => window.__kubb?.game.mode === "match", null, {
      timeout: 8000,
    });
    assert.equal(await p.locator("[data-test=solo-elsewhere]").count(), 0);
    await p.waitForFunction(
      (id) => {
        const s = JSON.parse(localStorage.getItem("kubb:soloMatch"));
        return s && s.id !== id;
      },
      kept.id,
      { timeout: 8000 },
    );
  },
);
