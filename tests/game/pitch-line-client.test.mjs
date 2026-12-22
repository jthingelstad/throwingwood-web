// What stands over the pitch in a shared match, in real browsers: the line that says who is
// away, and the faces of who watches, clear of the header, the throw's steps, the watch
// view's button and each other, on a phone upright and on its side and on a wide screen
// (src/ui/watchers-row.js, .net in src/styles/game/). Skipped with a notice when
// Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS, played, signedOutAsk, sit } from "./browser.mjs";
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
    "# tests/game/pitch-line-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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
  if (name) {
    await page.waitForSelector("[data-test=lobby]");
    await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
  }
  await waitFor(page, () => window.__kubb.pitch?.state().status === "open");
  return page;
}

const waitFor = (page, fn, arg, ms = 20000) =>
  page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

const inMatch = (n) => {
  const s = window.__kubb.pitch.state();
  return s.mode === "match" && s.local.n === n;
};

// The pairs of these that cover each other now, by their boxes.
const covered = () => {
  const boxes = [
    [".hud-rail"],
    [".tray"],
    [".net"],
    [".watchers-row"],
    ...[1, 2, 3].map((k) => [`.look-steps:not([hidden]) > :nth-child(${k})`]),
  ].flatMap(([sel]) => {
    const e = document.querySelector(`#ui ${sel}`);
    const b = e && !e.hidden ? e.getBoundingClientRect() : null;
    return b?.height ? [[sel, b]] : [];
  });
  const hit = [];
  boxes.forEach(([a, x], i) => {
    for (const [b, y] of boxes.slice(i + 1))
      if (
        x.left < y.right - 1 &&
        y.left < x.right - 1 &&
        x.top < y.bottom - 1 &&
        y.top < x.bottom - 1
      )
        hit.push(`${a} over ${b}`);
  });
  return { seen: boxes.map(([sel]) => sel), hit };
};

browserTest(
  "the line of who is away and the faces of who watches cover nothing, whatever the screen",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel");
    const guest = await join(code, "Gentle Ginkgo");
    const pages = [host, guest];
    try {
      await sit(host, "A");
      await sit(guest, "B");
      await waitFor(
        host,
        () => window.__kubb.pitch.room.doc?.teams?.B?.length === 1,
      );
      await host.click("[data-test=lobby-start]");
      for (const p of pages) await waitFor(p, inMatch, 1);
      const watcher = await join(code, null, "&observe=1");
      pages.push(watcher);
      await waitFor(watcher, inMatch, 1);
      await waitFor(host, () => window.__kubb.game.need?.kind === "throw");
      const side = await host.evaluate(() => window.__kubb.game.need.side);
      const thrower = side === "A" ? host : guest;
      for (const p of [thrower, watcher]) {
        // the line stays while the screen changes
        await p.evaluate(() => {
          const pitch = window.__kubb.pitch;
          pitch.awayLine = () => "GENTLE GINKGO IS AWAY. YOU THROW FOR THEM.";
          pitch.renderNet();
        });
        for (const [width, height] of [
          [390, 700],
          [320, 568],
          [740, 360],
          [600, 600],
          [900, 700],
          [1280, 800],
        ]) {
          await p.setViewportSize({ width, height });
          await waitFor(
            p,
            ([w, h]) =>
              window.__kubb.game.W === w &&
              window.__kubb.game.H === h &&
              !document.querySelector(".watchers-row").hidden,
            [width, height],
          );
          await p.waitForTimeout(300);
          const { seen, hit } = await p.evaluate(covered);
          const at = `${p === watcher ? "the watcher" : "the thrower"} at ${width}x${height}`;
          assert.ok(seen.includes(".net"), `${at}: the line shows`);
          assert.ok(seen.includes(".watchers-row"), `${at}: the faces show`);
          if (p === thrower && height > width)
            assert.equal(seen.length, 6, `${at}: the steps show`);
          assert.deepEqual(hit, [], at);
        }
      }
      for (const p of pages) assert.deepEqual(p.errors, []);
    } finally {
      for (const p of pages) await p.context().close();
    }
  },
);
