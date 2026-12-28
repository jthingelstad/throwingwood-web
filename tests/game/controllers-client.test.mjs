// Exercise the actual GameLoop through a standard pad. A press survives
// until polled, then comes up on the next poll, including on slow CI.
import { test as nodeTest, before, after } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import {
  adoptFixture,
  open,
  serve,
  waitPhase,
  state,
  SOCIAL_OFF,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.ts";

function fakeController() {
  const pad = {
    index: 0,
    connected: true,
    id: "Xbox",
    mapping: "standard",
    buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
    axes: [0, 0, 0, 0],
    timestamp: 0,
  };
  let input = null;
  let due = null;
  window.pushPad = (control, stamp) => {
    input = { control, stamp, down: true };
  };
  // a press stamped `stamp()` (null: not known yet), seen by the first poll at least
  // 20 ms after it: however slow the machine is, nothing is drawn in between
  window.pushPadLate = (control, stamp) => {
    due = { control, stamp };
  };
  Object.defineProperty(navigator, "getGamepads", {
    value: () => {
      const at = input ? null : due?.stamp();
      if (at != null && performance.now() >= at + 20) {
        input = { control: due.control, stamp: at, down: true };
        due = null;
      }
      if (input) {
        const { control, stamp, down } = input;
        if (typeof control === "number") pad.buttons[control].pressed = down;
        else pad.axes = down ? control : [0, 0, 0, 0];
        pad.timestamp = down && stamp != null ? stamp : performance.now();
        if (down) input.down = false;
        else input = null;
      }
      return [pad];
    },
  });
  window.padIdle = () => !input && !due;
}

// The CI browser job installs Chromium and runs this file. The unit shards don't.
const available = existsSync(chromium.executablePath());
const test = available ? nodeTest : nodeTest.skip;
let env;
before(async () => {
  if (available) env = await serve();
});
after(async () => {
  await env?.close();
});

const pageAt = (path, prefs = {}) =>
  open(env, path, "desktop", {
    init: fakeController,
    prefs: { muted: true, throwsMade: 1, ...prefs },
    routes: {
      ...SOCIAL_OFF,
      "**/api/pitches/list**": (route) =>
        route.fulfill({
          json: { pitches: [], next: null, total: 0, fallback: [] },
        }),
    },
  });
const press = async (page, n, stamp) => {
  await page.evaluate(([n, t]) => window.pushPad(n, t), [n, stamp]);
  await page.waitForFunction(() => window.padIdle());
};
const focused = (page) =>
  page.evaluate(() => document.activeElement.dataset.test);
const until = async (page, name) => {
  for (let i = 0; i < 30; i++) {
    if ((await focused(page)) === name) return;
    await press(page, 5);
  }
  assert.fail(`could not reach ${name}, at ${await focused(page)}`);
};
const visible = (page, name) =>
  page.waitForSelector(`[data-test="${name}"]`, { timeout: 8000 });
const navigate = async (page) => {
  await Promise.all([
    page.waitForEvent("framenavigated", { timeout: 8000 }),
    page.evaluate(() => window.pushPad(0)),
  ]);
  await page.waitForSelector("body[data-ready]");
};

test("Practice: check offered once, aim, stand, plan, view, timed trigger and A, then skip", async (t) => {
  const page = await pageAt("/practice/");
  t.after(() => page.context().close());
  await waitPhase(page, "aim", 10000);
  await press(page, 0);
  await page.waitForSelector(".pad-check");
  await press(page, 0);
  await page.waitForSelector(".check-meter");
  await press(page, 1);
  assert.equal(await page.locator(".pad-check").count(), 0);
  await press(page, 5);
  assert.equal((await state(page)).marker.x, 1);
  await press(page, 4);
  assert.equal((await state(page)).marker.x, 0);
  const before = await state(page);
  await press(page, [1, 0, 0, 0]);
  assert.ok((await state(page)).marker.x > 0);
  const x = () => page.evaluate(() => window.__kubb.game.out.aim.thrower.x);
  const was = await x();
  await press(page, [0, 0, 1, 0]);
  assert.ok((await x()) > was);
  await press(page, 12);
  await press(page, 15);
  assert.notEqual((await state(page)).plan.release, before.plan.release);
  await press(page, 13);
  await press(page, 15);
  assert.notEqual((await state(page)).plan.tilt, before.plan.tilt);
  const view = () => page.evaluate(() => window.__kubb.game.pitchOn());
  const wide = await view();
  await press(page, 3);
  assert.equal(await view(), !wide);
  await page.keyboard.press("v");
  assert.equal(await view(), wide);
  assert.equal(await page.getAttribute("html", "data-input"), "keys");
  await page.mouse.move(80, 100);
  await page.mouse.move(85, 104);
  assert.equal(await page.getAttribute("html", "data-input"), null);
  await press(page, 7);
  await page.waitForFunction(
    () => window.__kubb.game.timedSwing?.phase === "descent",
  );
  await page.waitForTimeout(1000);
  await press(page, 0);
  await page.waitForFunction(
    () => window.__kubb.game.timedSwing?.phase === "swing",
  );
  await page.waitForTimeout(280);
  await press(page, 7);
  await waitPhase(page, "play", 5000);
  await press(page, 0);
  await waitPhase(page, "aim", 5000);
  assert.deepEqual(page.errors, []);
});

test("a saved correction applies to the two judged timestamps, even on a late frame", async (t) => {
  const lag = 80;
  const page = await pageAt("/practice/", {
    controllerLag: lag,
    throw: "hard",
  });
  t.after(() => page.context().close());
  await waitPhase(page, "aim", 10000);
  const throwAt = await page.evaluate(() => performance.now());
  await press(page, 0, throwAt);
  // both late presses are the page's own: a trip to this process and back can take
  // longer than the swing waits
  const power = await page.evaluate(
    ([throwAt, lag]) =>
      new Promise((done) => {
        const { game } = window.__kubb;
        const t0 = game.timedSwing.t0;
        window.pushPadLate(7, () => throwAt + 1000 + lag);
        const next = () => {
          const s = game.timedSwing;
          if (s?.phase !== "swing" || !window.padIdle())
            return requestAnimationFrame(next);
          window.pushPadLate(
            0,
            () => 1000 * (s.swingAt + (s.back + 60) / s.sweep) + lag,
          );
          done({ t0, swingAt: s.swingAt });
        };
        next();
      }),
    [throwAt, lag],
  );
  assert.ok(Math.abs(power.t0 * 1000 - throwAt) < 0.01);
  assert.ok(Math.abs(power.swingAt * 1000 - throwAt - 1000) < 0.01);
  await page.waitForFunction(() => window.__kubb.game.timedLast);
  const stop = await page.evaluate(() => window.__kubb.game.timedLast.stop);
  assert.ok(Math.abs(stop - 60) < 0.01);
  assert.deepEqual(page.errors, []);
});

test("Home: tabs, Settings and the Backyard through to a match and its menu", async (t) => {
  const page = await pageAt("/play/?nohowto=1");
  t.after(() => page.context().close());
  await visible(page, "look-backyard-play");
  await press(page, 5);
  await page.waitForURL(/#pitches$/, { timeout: 5000 });
  await press(page, 1);
  await visible(page, "look-backyard-play");
  await press(page, 9);
  await visible(page, "controller-check");
  await until(page, "controller-check");
  await press(page, 0);
  await page.waitForSelector(".pad-check .check-meter", { timeout: 5000 });
  await press(page, 1);
  assert.equal(await focused(page), "controller-check");
  await press(page, 1);
  await page.waitForSelector(".lk-settings", { state: "detached" });
  await press(page, 1);
  await page.waitForFunction(
    () => document.activeElement?.dataset.test === "look-backyard-play",
  );
  await press(page, [0, -1, 0, 0]);
  assert.equal(await focused(page), "look-backyard-change");
  await navigate(page);
  await visible(page, "start");
  await press(page, 0);
  await page.waitForSelector("[data-test=start]", { state: "detached" });
  await waitPhase(page, "aim", 10000);
  assert.equal(await page.evaluate(() => window.__kubb.game.mode), "match");
  await press(page, 9);
  await visible(page, "menu-back");
  await press(page, 13);
  assert.equal(await focused(page), "menu-settings");
  await press(page, 0);
  await visible(page, "controller-check");
  await press(page, 1);
  await visible(page, "menu-settings");
  await press(page, 1);
  assert.equal(await page.locator(".menu-scrim").count(), 0);
  await press(page, 1);
  await visible(page, "menu-back");
  assert.deepEqual(page.errors, []);
});

test("raising by hand: choose another lying kubb and one of its legal ends", async (t) => {
  const page = await pageAt("/p/abcdefgh?solo=1&play=1&nohowto=1", {
    solo: {
      scene: "day",
      computer: "beginner",
      opening: "246",
      raising: "hand",
      wind: "none",
    },
  });
  t.after(() => page.context().close());
  await waitPhase(page, "aim", 10000);
  await adoptFixture(
    page,
    readFileSync("tests/fixtures/snap-raise.json", "utf8"),
  );
  await waitPhase(page, "raise", 10000);
  const selected = () =>
    page.evaluate(() => window.__kubb.game.raiseNeed().kubb);
  const first = await selected();
  await until(page, "raise-pick");
  await press(page, 0);
  assert.notEqual(await selected(), first);
  const end = await page
    .locator(".raise-end:enabled")
    .first()
    .getAttribute("data-test");
  await until(page, end);
  await press(page, 0);
  await page.waitForFunction(
    () => window.__kubb.game.need.n > 1 || window.__kubb.game.phase === "lift",
  );
  assert.deepEqual(page.errors, []);
});

test("keyboard alone: page through Home and return from Settings", async (t) => {
  const page = await pageAt("/play/?nohowto=1");
  t.after(() => page.context().close());
  await visible(page, "look-backyard-play");
  await page.keyboard.press("PageDown");
  await page.waitForURL(/#pitches$/, { timeout: 5000 });
  await page.keyboard.press("PageUp");
  await visible(page, "look-backyard-play");
  await page.keyboard.press("Escape");
  await page.waitForURL(/#pitches$/, { timeout: 5000 });
  await page.keyboard.press("Escape");
  await visible(page, "look-backyard-play");
  for (let i = 0; i < 20 && (await focused(page)) !== "home-settings"; i++)
    await page.keyboard.press("Tab");
  assert.equal(await focused(page), "home-settings");
  await page.keyboard.press("Enter");
  await visible(page, "controller-check");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".lk-settings", { state: "detached" });
  assert.equal(await page.getAttribute("html", "data-input"), "keys");
  assert.deepEqual(page.errors, []);
});

test("local pitch: visit a seat, add a bot and start play without a pointer", async (t) => {
  const rooms = await startPitchServer();
  t.after(() => rooms.close());
  const page = await pageAt(
    `/p/${makePitchCode()}?pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}`,
  );
  t.after(() => page.context().close());
  await visible(page, "seat-open-A");
  await until(page, "seat-open-A");
  await press(page, 0);
  await until(page, "join-A");
  await press(page, 0);
  await visible(page, "lobby-you");
  await visible(page, "seat-open-B");
  await until(page, "seat-open-B");
  await press(page, 0);
  await visible(page, "add-bot");
  await press(page, 1);
  await page.waitForSelector(".lk-card", { state: "detached" });
  await until(page, "seat-open-B");
  await press(page, 0);
  await until(page, "add-computer-B-beginner");
  await press(page, 0);
  await visible(page, "seat-bot");
  await until(page, "lobby-start");
  await press(page, 0);
  await page.waitForSelector("[data-test=lobby]", {
    state: "detached",
    timeout: 8000,
  });
  await waitPhase(page, "aim", 10000);
  assert.deepEqual(page.errors, []);
});

test("4.1 controller, keyboard and mouse complete one guided hand without duplicate throws", async (t) => {
  const candidate = await serve({ stage4: true });
  t.after(() => candidate.close());
  // open() waits for a ready match. The guide precedes that signal.
  const ctx = await candidate.browser.newContext({
    viewport: { width: 1160, height: 740 },
  });
  await ctx.addInitScript(fakeController);
  await ctx.addInitScript(() => {
    localStorage.setItem("kubb:controllerLag", "0");
    localStorage.setItem("kubb:muted", "true");
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  for (const [url, handler] of Object.entries(SOCIAL_OFF))
    await p.route(url, handler);
  await p.goto(candidate.base + "/practice/");
  p.setDefaultTimeout(10000);
  await p.waitForFunction(
    () =>
      window.__kubb?.game?.lesson === "guided" &&
      window.__kubb.game.phase === "aim",
  );
  await press(p, 7);
  const cue = (word) =>
    p.waitForFunction(
      (text) =>
        document.querySelector("[data-test=hand-cue]")?.textContent === text,
      word,
    );
  await cue("Press POWER to start the forward swing.");
  await p.keyboard.press("Space");
  await cue("Press RELEASE to let go.");
  await p.mouse.click(580, 370);
  await p.waitForFunction(
    () => window.__kubb.game.play?.rec?.result?.down === 1,
  );
  await p.waitForFunction(
    () =>
      window.__kubb.game.lesson === "field" &&
      window.__kubb.game.phase === "aim",
  );
  assert.equal(
    await p.evaluate(() => window.__kubb.game.engine.version),
    "4.3.3",
  );
  assert.deepEqual(errors, []);
});

test("Power Kubb: X opens the moves, B and X close them, and A never throws under them", async (t) => {
  const page = await pageAt(
    "/p/k7m2qx4pz9ab?solo=1&variant=power&play=1&nohowto=1",
    { controllerOffered: true },
  );
  t.after(() => page.context().close());
  await page.waitForFunction(
    () => {
      const g = window.__kubb?.game;
      return g?.need?.variant && g.out?.aim != null && g.mayAct();
    },
    null,
    { timeout: 60000 },
  );
  const tray = page.locator("[data-test=power-tray]");
  await press(page, 2);
  await tray.waitFor();
  await press(page, 0);
  assert.equal(
    await page.evaluate(() => !!window.__kubb.game.timedSwing),
    false,
  );
  await press(page, 1);
  await tray.waitFor({ state: "detached" });
  await press(page, 2);
  await tray.waitFor();
  await press(page, 2);
  await tray.waitFor({ state: "detached" });
  await press(page, 0);
  await page.waitForFunction(() => window.__kubb.game.timedSwing);
  await press(page, 2);
  assert.equal(await tray.count(), 0, "the moves stay shut in a swing");
});
