// Both players press PLAY AGAIN at the end of a match on a shared pitch, in real browsers:
// one press reaches the pitch first and the other is answered `no` (PROTOCOL.md `set`).
// Either way round, both are in the next match and it is the only one started. Skipped
// with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, VIEWPORTS, played, signedOutAsk, sit } from "./browser.mjs";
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
    "# tests/game/play-again-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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

async function join(code, name, back = null) {
  const ctx = back ?? (await env.browser.newContext(VIEWPORTS.desktop));
  if (!back) await played(ctx);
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
  if (!back) await page.waitForSelector("[data-test=lobby]");
  if (name)
    await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
  await waitFor(page, () => window.__kubb.pitch?.state().status === "open");
  return page;
}

const waitFor = (page, fn, arg, ms = 20000) =>
  page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

const inMatch = (n) => {
  const s = window.__kubb.pitch.state();
  return s.mode === "match" && s.local.n === n;
};

// This page's next lobby write waits (as if still on the wire) until `before` is the next
// thing it sends, just ahead of it, or until __letGo().
const holdWrite = (page, before = null) =>
  page.evaluate((before) => {
    const room = window.__kubb.pitch.room;
    const send = room.send.bind(room);
    let held = null;
    window.__letGo = () => {
      room.send = send;
      return held ? send(held) : false;
    };
    room.send = (m) => {
      if (m.t === "set" && !held) {
        held = m;
        window.__held = true;
        return true;
      }
      if (before && m.t === before) window.__letGo();
      return send(m);
    };
  }, before);

const again = (page) => page.click("[data-test=rematch]");

async function pair(run) {
  const code = makePitchCode();
  const host = await join(code, "Happy Hazel");
  let guest = await join(code, "Gentle Ginkgo");
  try {
    await sit(host, "A");
    await sit(guest, "B");
    await waitFor(
      host,
      () => window.__kubb.pitch.room.doc?.teams?.B?.length === 1,
    );
    await host.click("[data-test=lobby-start]");
    for (const p of [host, guest]) await waitFor(p, inMatch, 1);
    // whoever throws first gives up: the match is over at once
    await waitFor(host, () => window.__kubb.game.need?.kind === "throw");
    const side = await host.evaluate(() => window.__kubb.game.need.side);
    await (side === "A" ? host : guest).evaluate(
      (s) => window.__kubb.game.resign(s),
      side,
    );
    for (const p of [host, guest])
      await waitFor(p, () => !!document.querySelector("[data-test=rematch]"));
    guest = (await run(host, guest, code)) ?? guest;
    // what a late answer would undo, it undoes within a moment
    await host.waitForTimeout(1000);
    for (const p of [host, guest])
      assert.deepEqual(
        await p.evaluate(() => {
          const s = window.__kubb.pitch.state();
          return [s.mode, s.local.n];
        }),
        ["match", 2],
      );
    assert.deepEqual(host.errors, []);
    assert.deepEqual(guest.errors, []);
  } finally {
    await host.context().close();
    await guest.context().close();
  }
}

browserTest(
  "both press PLAY AGAIN, the guest's first: the host stays in the match it starts",
  () =>
    pair(async (host, guest) => {
      await holdWrite(host, "start");
      await again(host);
      await waitFor(host, () => window.__held === true);
      await again(guest);
      await waitFor(guest, inMatch, 2);
    }),
);

browserTest(
  "both press PLAY AGAIN, the guest's late: it does not end the match just started",
  () =>
    pair(async (host, guest) => {
      await holdWrite(guest);
      await again(guest);
      await waitFor(guest, () => window.__held === true);
      await again(host);
      for (const p of [host, guest]) await waitFor(p, inMatch, 2);
      await guest.evaluate(() => window.__letGo());
    }),
);

browserTest(
  "PLAY AGAIN with the other player gone waits for them, says who, and starts when they are back",
  () =>
    pair(async (host, guest, code) => {
      await guest.close();
      await waitFor(host, () =>
        window.__kubb.pitch.room.members.some((m) => !m.connected),
      );
      await again(host);
      await waitFor(host, () =>
        document
          .querySelector("[data-test=lobby]")
          ?.innerText.includes("Waiting for Gentle Ginkgo."),
      );
      // the match is not begun without them
      await host.waitForTimeout(1500);
      assert.equal(
        await host.evaluate(() => window.__kubb.pitch.state().mode),
        "lobby",
      );
      const back = await join(code, null, guest.context());
      for (const p of [host, back]) await waitFor(p, inMatch, 2);
      return back;
    }),
);
