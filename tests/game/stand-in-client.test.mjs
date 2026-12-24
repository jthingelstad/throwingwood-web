// Shared Kubb in the 4.0 client with the other player gone: the one left throws for them.
// The page and pitch server are this machine's.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { makePitchCode } from "../../src/net/pitch-client.js";
import { serve, VIEWPORTS, played, sit } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/stand-in-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

// three presses that throw (tests/game/staged-hand-client.test.mjs)
const STROKE = JSON.parse(
  fs.readFileSync("tests/fixtures/baseball-hand.json", "utf8"),
).strokes[0];

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ stage4: true, verifier: true });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function join(code, options) {
  const ctx = await site.browser.newContext(options);
  await played(ctx);
  await ctx.addInitScript(() =>
    localStorage.setItem("kubb:throw4", JSON.stringify("easy")),
  );
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${site.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(local.url)}`,
  );
  await page.waitForFunction(
    () => window.__kubb?.pitch?.room?.status === "open",
  );
  return page;
}

const throwing = (page) =>
  page.waitForFunction(
    () => {
      const g = window.__kubb.game;
      return g.phase === "aim" && g.mayAct() && !g.modal;
    },
    null,
    { timeout: 30000 },
  );

browserTest(
  "a player gone in the middle of a swing: the one left throws for them",
  async () => {
    const code = makePitchCode();
    const host = await join(code, VIEWPORTS.desktop);
    const guest = await join(code, VIEWPORTS.portrait);
    try {
      await sit(host, "A");
      await sit(guest, "B");
      await host.waitForFunction(
        () => window.__kubb.pitch.room.doc.teams.B.length === 1,
      );
      await host.click("[data-test=lobby-start]");
      await throwing(host);
      // the guest has the dial of the one throwing, part way through a swing
      await host.keyboard.press("Space");
      await guest.waitForFunction(() => window.__kubb.game.remote);
      await host.context().close();
      await throwing(guest);
      await guest.waitForTimeout(500);
      const { pressesMs, lagMs } = STROKE;
      const taken = await guest.evaluate(
        ([presses, lag]) =>
          presses.map((ms) =>
            window.__kubb.game.throwButton(ms / 1000, lag / 1000),
          ),
        [pressesMs, lagMs],
      );
      assert.deepEqual(taken, [true, true, true], "THROW, POWER, RELEASE");
      await guest.waitForFunction(
        () => window.__kubb.pitch.state().docSeq > 0,
        null,
        { timeout: 20000 },
      );
      // a resignation waits for its own side's turn (the engine's rule): the one left
      // throws the rest of the turn, and the match ends
      const need = () => guest.evaluate(() => window.__kubb.game.need);
      await guest.evaluate(() => window.__kubb.game.resign("B"));
      for (let i = 0; i < 12 && (await need()).kind !== "over"; i++) {
        await guest.waitForFunction(
          () => {
            const g = window.__kubb.game;
            return (
              g.need.kind === "over" ||
              (g.phase === "aim" &&
                g.mayAct() &&
                !g.modal &&
                g.out?.dial?.timing)
            );
          },
          null,
          { timeout: 30000 },
        );
        await guest.evaluate(
          ([presses, lag, at]) =>
            presses.forEach((ms) =>
              window.__kubb.game.throwButton(at + ms / 1000, lag / 1000),
            ),
          [pressesMs, lagMs, 100 * (i + 1)],
        );
      }
      assert.equal(
        (await need()).result?.winner ?? (await need()).winner?.winner,
        "A",
      );
      assert.deepEqual(guest.errors, []);
    } finally {
      await host
        .context()
        .close()
        .catch(() => {});
      await guest.context().close();
    }
  },
);
