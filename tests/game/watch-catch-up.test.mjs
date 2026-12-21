// A watcher behind the players catches up (docs/OBSERVER.md; playtest 2026-12-19:
// "When observing their game I ended up multiple turns behind their play... I was on
// turn 12 and the players were on turn 14"). Players skip a throw's playback, the rest
// after it and the raises; a watcher with actions waiting behind the one in flight skips
// them too (Game.catchingUp), and takes the next without waiting for its aim to play out
// (src/net/pitch.js drain), so it stays within the throw in flight. Here an observer is
// held while a player and the computer make several actions, then let go: it is live
// again within moments, not after the rest and the raises of every action it missed.
// The pitch server and the api (tools/pitch-dev.mjs) and the preview on free 127.0.0.1
// ports. Skipped with a notice when Playwright's Chromium is missing.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  sweep,
  swing,
  VIEWPORTS,
  played,
  signedOutAsk,
  sit,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.js";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/watch-catch-up.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer();
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

async function join(code, name, query = "") {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  await ctx.addInitScript(
    (n) => localStorage.setItem("kubb:name", JSON.stringify(n)),
    name,
  );
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}${query}`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await waitFor(page, () => window.__kubb.pitch?.state().status === "open");
  return page;
}

const pst = (page) => page.evaluate(() => window.__kubb.pitch.state());

async function waitFor(page, fn, arg, ms = 30000) {
  await page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
}

// The player as players play: every playback skipped, then a throw when it is theirs.
async function playerSkips(page) {
  await page.evaluate(() => {
    const g = window.__kubb.game;
    if (g.phase === "play") g.skip();
    if (g.phase === "raise" && g.mayAct())
      document.querySelector("[data-test=raise-auto]")?.click();
    if (g.phase === "punish" && g.mayAct()) g.punish();
  });
}

async function throwIfMine(page) {
  const mine = await page.evaluate(() => {
    const g = window.__kubb.game;
    return (
      g.phase === "aim" && g.need?.kind === "throw" && g.mayAct() && !g.modal
    );
  });
  if (!mine) return false;
  const p = await page.evaluate(() => window.__kubb.game.out.aim.plan);
  await swing(
    page,
    sweep({
      back: (p.powerLo + p.powerHi) / 2,
      stop: p.release,
      backDps: 900,
      flickDps: 3600,
    }),
  );
  return true;
}

browserTest(
  "a watcher held back while the players move on is live again within moments",
  { timeout: 180000 },
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel");
    await host.waitForSelector("[data-test=lobby]");
    await sit(host, "A");
    await waitFor(host, () => window.__kubb.pitch.state().side === "A");
    await host.click("[data-test=lobby-start]");
    await waitFor(host, () => window.__kubb.pitch.state().mode === "match");
    const obs = await join(code, "Lively Linden", "&observe=1");
    await waitFor(obs, () => window.__kubb.pitch.state().mode === "match");
    await waitFor(obs, () => {
      const s = window.__kubb.pitch.state();
      return s.local.seq === s.docSeq;
    });

    // the watcher holds what comes in (as a slow device, or one looking away, would)
    const from = (await pst(obs)).local.seq;
    await obs.evaluate(() => {
      const p = window.__kubb.pitch;
      p.heldDrain = p.drain;
      p.drain = () => {};
    });
    // the players move on: the host's throws and the computer's turn, every
    // playback skipped
    const want = from + 8;
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      const s = await pst(obs);
      if (s.queued >= want - from) break;
      await playerSkips(host);
      await throwIfMine(host);
      await host.waitForTimeout(60);
    }
    const held = (await pst(obs)).queued;
    assert.ok(held >= 8, `actions held for the watcher (${held})`);

    // let go: the watcher plays what it missed. Behind, it skips each throw and the rest
    // after it, and plays at full length only what is left when it has caught up. Each
    // playback's end says whether it was skipped and how long it rested, so the test
    // holds what it does, not how fast this machine computes the throws
    await obs.evaluate(() => {
      const g = window.__kubb.game;
      window.__ends = [];
      const end = g.endPlayback.bind(g);
      g.endPlayback = (...a) => {
        const p = g.play;
        window.__ends.push({
          skipped: !!p?.skipped,
          local: !!p?.local,
          behind: g.catchingUp(),
        });
        return end(...a);
      };
    });
    await obs.evaluate(() => {
      const p = window.__kubb.pitch;
      p.drain = p.heldDrain;
      p.drain();
    });
    await waitFor(
      obs,
      () => window.__kubb.pitch.state().queued === 0,
      null,
      held * 2000,
    );
    // every throw played while more waited behind it was skipped
    const ends = await obs.evaluate(() => window.__ends);
    assert.ok(
      ends.some((e) => e.behind && e.skipped),
      "a held throw was skipped while more waited",
    );
    const shown = ends.filter((e) => e.behind && !e.skipped);
    assert.deepEqual(
      shown,
      [],
      `throws shown in full while behind: ${shown.length}`,
    );
    assert.deepEqual(obs.errors, []);
    assert.deepEqual(host.errors, []);
    await obs.context().close();
    await host.context().close();
  },
);
