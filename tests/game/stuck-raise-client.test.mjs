// A kubb that cannot be raised (kubb-engine 3.3.4 and 3.2.2). On the releases before, a
// kubb thrown beside a baseline kubb could be left with neither end in bounds, and the
// match stood still: nobody had a raise to make, and a resignation waited for a turn that
// never came. In a real browser, on each engine the site carries: a match kept on the
// device already stopped that way ends from MENU's RESIGN, also when the resignation was
// made before the page had the fix; and the throw that did it plays on.
// tests/fixtures/stuck-raise.json: two made-up games, their throws from a program, kept as
// the page keeps a match, on engines 3.3.3 and 3.2.1: { engine, stuck: the save, stopped,
// pending: the same with the resignation held, before: the match before its last throw,
// throw: that throw }.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, waitPhase } from "./browser.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/stuck-raise-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const GAMES = JSON.parse(
  fs.readFileSync(new URL("../fixtures/stuck-raise.json", import.meta.url)),
);

let env;
before(async () => {
  if (!available) return;
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

// (the record's POST has no api in this test server: its 404 is not the page's)
const pageErrors = (page) =>
  page.errors.filter((e) => !/Failed to load resource/.test(e));

// The kept match offered and taken up.
async function resume(save) {
  const page = await open(env, "/p/abcdefgh?solo=1&nohowto=1", "desktop", {
    prefs: { soloMatch: save },
  });
  await page.click("[data-test=resume-go]");
  await page.waitForFunction(() => window.__kubb.game.mode === "match");
  return page;
}

const now = (page) =>
  page.evaluate(() => {
    const g = window.__kubb.game;
    return {
      kind: g.need?.kind,
      choices: g.need?.choices?.length,
      winner: g.need?.winner?.winner,
      mm: g.engine.version.split(".").slice(0, 2).join("."),
    };
  });

const isOver = (page) =>
  page.waitForFunction(() => window.__kubb.game.need?.kind === "over", null, {
    timeout: 10000,
  });

for (const g of GAMES) {
  browserTest(
    `engine ${g.engine}: RESIGN in the menu ends a kept match whose kubb cannot be raised`,
    async () => {
      const page = await resume(g.stuck);
      try {
        await waitPhase(page, "raise");
        assert.deepEqual(await now(page), {
          kind: "raise",
          choices: 0,
          winner: undefined,
          mm: g.engine,
        });
        await page.click("[data-test=menu]");
        await page.click("[data-test=menu-resign]");
        await page.click("[data-test=resign-yes]");
        await isOver(page);
        assert.equal((await now(page)).winner, "B");
        assert.deepEqual(pageErrors(page), []);
      } finally {
        await page.context().close();
      }
    },
  );

  browserTest(
    `engine ${g.engine}: a resignation already held in such a match ends it when it is opened`,
    async () => {
      const { action, hash, snap } = g.pending;
      const page = await resume({
        ...g.stuck,
        actions: [...g.stuck.actions, action],
        hashes: [...g.stuck.hashes, hash],
        snap,
      });
      try {
        await isOver(page);
        assert.equal((await now(page)).winner, "B");
        assert.deepEqual(pageErrors(page), []);
      } finally {
        await page.context().close();
      }
    },
  );

  browserTest(
    `engine ${g.engine}: the throw that stopped it leaves a kubb to raise, and the match goes on`,
    async () => {
      const n = g.before.n;
      const page = await resume({
        ...g.stuck,
        actions: g.stuck.actions.slice(0, n),
        hashes: g.stuck.hashes.slice(0, n),
        snap: g.before.snap,
      });
      try {
        // the computer's throw to make, given the recorded one before it aims its own
        await page.waitForFunction(
          (a) => {
            const { game } = window.__kubb;
            if (game.need?.kind !== "throw" || game.engine.job) return false;
            game.applyOwn(a);
            return true;
          },
          g.throw,
          { polling: 5, timeout: 10000 },
        );
        await waitPhase(page, "raise");
        assert.equal(
          await page.evaluate(() => window.__kubb.game.trail.actions.length),
          n + 1,
        );
        assert.ok((await now(page)).choices > 0, "an end to raise it on");
        await page.click("[data-test=raise-auto]");
        await page.waitForFunction(
          () => window.__kubb.game.need?.kind === "throw",
          null,
          { timeout: 10000 },
        );
        assert.deepEqual(pageErrors(page), []);
      } finally {
        await page.context().close();
      }
    },
  );
}
