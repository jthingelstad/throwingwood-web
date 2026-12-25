// A throw made while the line is down, on a page then closed: the page opened next gives it
// to the pitch (docs/MULTIPLAYER.md "An action made while the line is down"), in real
// browsers against the pitch server run on this machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  VIEWPORTS,
  played,
  sit,
  swing,
  sweep,
  signedOutAsk,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.ts";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/pitch-unsent-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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

const waitFor = (page, fn, arg, ms = 20000) =>
  page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
const isOpen = () => window.__kubb?.pitch?.state().status === "open";

async function open(ctx, code) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await waitFor(page, isOpen);
  return page;
}

async function match() {
  const code = makePitchCode();
  const people = [];
  for (const name of ["Happy Hazel", "Gentle Ginkgo"]) {
    const ctx = await env.browser.newContext(VIEWPORTS.desktop);
    await played(ctx);
    const page = await open(ctx, code);
    await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
    people.push({ ctx, page });
  }
  const [host, guest] = people;
  await sit(host.page, "A");
  await sit(guest.page, "B");
  await waitFor(
    host.page,
    () => window.__kubb.pitch.room.doc?.teams?.B?.length === 1,
  );
  await host.page.click("[data-test=lobby-start]");
  for (const { page } of people)
    await waitFor(page, () => window.__kubb.game.need?.kind === "throw");
  const side = await host.page.evaluate(() => window.__kubb.game.need.side);
  const [thrower, other] = side === "A" ? people : [guest, host];
  return { code, side, thrower, other };
}

// The thrower's line goes, one baton is thrown, and the page is closed.
async function throwAndGo({ thrower }) {
  const { page } = thrower;
  await waitFor(
    page,
    () => window.__kubb.game.phase === "aim" && !window.__kubb.game.modal,
  );
  await page.evaluate(() => {
    const { room } = window.__kubb.pitch;
    room.dial = () => {};
    room.ws.close();
  });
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
  await waitFor(page, () => window.__kubb.pitch.state().local.seq === 1);
  const hash = await page.evaluate(() => window.__kubb.pitch.head.h);
  await page.close();
  return hash;
}

browserTest(
  "a throw made with the line down, on a page then closed, is thrown for everyone on the return",
  async () => {
    const m = await match();
    try {
      const hash = await throwAndGo(m);
      assert.equal(rooms.pitch(m.code).match.seq, 0);
      const back = await open(m.thrower.ctx, m.code);
      for (const p of [back, m.other.page]) {
        // (none while the throw flies)
        await waitFor(p, () => {
          const s = window.__kubb.pitch.state();
          return s.local.seq === 1 && !s.queued && s.hash;
        });
        const s = await p.evaluate(() => window.__kubb.pitch.state());
        assert.equal(s.hash, hash, "the same throw");
        assert.equal(s.outOfStep, null);
        assert.deepEqual(p.errors, []);
      }
      assert.equal(
        await back.evaluate(
          () =>
            Object.keys(localStorage).filter((k) =>
              k.startsWith("kubb.unsent."),
            ).length,
        ),
        0,
      );
    } finally {
      await m.thrower.ctx.close();
      await m.other.ctx.close();
    }
  },
);

browserTest(
  "one the match has gone on from is not thrown: the other side resigned meanwhile",
  async () => {
    const m = await match();
    try {
      await throwAndGo(m);
      const their = m.side === "A" ? "B" : "A";
      await m.other.page.evaluate((s) => window.__kubb.game.resign(s), their);
      for (let i = 0; i < 100 && rooms.pitch(m.code).match.seq < 1; i++)
        await m.other.page.waitForTimeout(50);
      const seq = rooms.pitch(m.code).match.seq;
      assert.equal(seq, 1);
      const back = await open(m.thrower.ctx, m.code);
      await waitFor(
        back,
        () =>
          window.__kubb.pitch.state().mode === "match" &&
          !window.__kubb.pitch.state().rebuildWait,
      );
      await back.waitForTimeout(500);
      assert.equal(rooms.pitch(m.code).match.seq, seq);
      const s = await back.evaluate(() => window.__kubb.pitch.state());
      assert.equal(s.local.seq, seq);
      assert.equal(s.outOfStep, null);
      assert.deepEqual(back.errors, []);
    } finally {
      await m.thrower.ctx.close();
      await m.other.ctx.close();
    }
  },
);
