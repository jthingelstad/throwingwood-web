// Training on the page (docs/TRAINING.md), on an engine that has it. The vendored 4.1.0
// has not, so this runs on a development build:
//   KUBB_STAGE_4=true npm run build
//   KUBB_DEVELOPMENT_ENGINE=<kubb-engine>/build/development \
//     node --test tests/game/training-client.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { startEnginePreview } from "../../tools/engine-preview.mjs";
import { open, state, VIEWPORTS } from "./browser.mjs";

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
  window.pushPad = (control, stamp) => {
    input = { control, stamp, down: true };
  };
  Object.defineProperty(navigator, "getGamepads", {
    value: () => {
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
  window.padIdle = () => !input;
}

const directory = process.env.KUBB_DEVELOPMENT_ENGINE;
const skip = { skip: !directory };
const pictures = process.env.PICTURES;
let env;
before(async () => {
  if (!directory) return;
  const site = await startEnginePreview(directory);
  env = { base: site.base, browser: await chromium.launch(), site };
});
after(async () => {
  await env?.browser.close();
  await env?.site.close();
});

const at = (id) => `[data-test=${id}]`;
const start = (kind, more = {}) =>
  open(env, "/practice/?training=1&test=1", kind, {
    ...more,
    prefs: { handTaught: true, throwsMade: 3 },
  });
const picture = async (page, name) => {
  if (!pictures) return;
  fs.mkdirSync(pictures, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${pictures}/${name}.png` });
};
const training = async (page) => (await state(page)).need.training;
// one baton at whatever the engine aims at
const throwOne = async (page) => {
  await page.waitForFunction(() => window.__kubb.game.phase === "aim");
  const n = (await training(page)).n;
  await page.locator(at("look-hint")).click();
  await page.waitForFunction(
    () => window.__kubb.game.timedSwing?.phase === "descent",
  );
  // POWER and RELEASE at their marks
  await page.evaluate(() => {
    const g = window.__kubb.game;
    const t = g.out.dial.timing;
    const turn = g.timedSwing.t0 + t.back / t.descent;
    g.throwButton(turn);
    g.throwButton(turn + (t.back + t.stop) / t.sweep);
  });
  await page.waitForFunction(
    (n) => (window.__kubb.game.need.training?.n ?? 0) > n,
    n,
    { timeout: 30000 },
  );
};

for (const kind of ["portrait", "landscape", "desktop"])
  test(
    `a call, its throw, the reason and both spots: ${kind}`,
    skip,
    async () => {
      assert.ok(VIEWPORTS[kind]);
      const page = await start(kind);
      await page.waitForSelector(at("training-picker"));
      await picture(page, `${kind}-1-picker`);
      await page.click(at("training-across"));
      await page.waitForSelector(at("training-call-behind"));
      await picture(page, `${kind}-2-call`);
      await page.click(at("training-call-behind"));
      await page.waitForSelector(at("training-bar"));
      await picture(page, `${kind}-3-throw`);
      await throwOne(page);
      await page.waitForSelector(at("training-end"));
      await picture(page, `${kind}-4-end`);
      const t = await training(page);
      assert.equal(t.call.right, false);
      assert.equal(
        await page.textContent(at("training-title")),
        t.king ? "The king fell" : "Not that spot",
      );
      assert.equal(
        await page.getAttribute(`${at("training-reason")} a`, "href"),
        t.reason.url,
      );
      // the way on is in sight without a scroll
      const next = await page.locator(at("training-next")).boundingBox();
      assert.ok(next.y + next.height <= VIEWPORTS[kind].viewport.height);
      await page.click(at("training-watch"));
      await page.waitForFunction(() => window.__kubb.game.phase === "play");
      await picture(page, `${kind}-5-watch`);
      await page.waitForSelector(at("training-end"), { timeout: 40000 });
      const seen = await training(page);
      assert.equal(
        seen.watch,
        "behind",
        "the best first, then the player's own",
      );
      assert.equal(seen.score, t.score, "a watched throw counts for nothing");
      assert.deepEqual(page.errors, []);
      await page.context().close();
    },
  );

test(
  "six batons end on a score, and the keys alone play a call",
  skip,
  async () => {
    const page = await start("desktop");
    await page.waitForSelector(at("training-picker"));
    await page.click(at("training-fortytwo"));
    for (let i = 0; i < 6; i++) {
      if ((await training(page)).phase === "over") break;
      await throwOne(page);
    }
    await page.waitForSelector(at("training-end"));
    await picture(page, "fortytwo-end");
    const t = await training(page);
    if (!t.king)
      assert.equal(
        await page.textContent(at("training-title")),
        `${t.score} of 5`,
      );
    // NEXT has the focus; from the last drill it is the first again
    await page.keyboard.press("Enter");
    await page.waitForSelector(at("training-call-half"));
    await page.focus(at("training-call-half"));
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => window.__kubb.game.need.training?.phase === "throw",
    );
    assert.equal((await training(page)).choice, "half");
    assert.deepEqual(page.errors, []);
    await page.context().close();
  },
);

test(
  "a controller picks a drill, answers the call and aims",
  skip,
  async () => {
    const page = await start("desktop", { init: fakeController });
    await page.waitForSelector(at("training-picker"));
    const press = async (n) => {
      await page.evaluate((n) => window.pushPad(n), n);
      await page.waitForFunction(() => window.padIdle());
      // the first press of a new controller offers its check: B leaves it
      if (await page.locator(".pad-check").count()) {
        await page.evaluate(() => window.pushPad(1));
        await page.waitForFunction(() => window.padIdle());
      }
    };
    const until = async (n, id) => {
      for (let i = 0; i < 12; i++) {
        if (
          (await page.evaluate(() => document.activeElement.dataset.test)) ===
          id
        )
          return;
        await press(n);
      }
      assert.fail(`no way to ${id}`);
    };
    await until(13, "training-across");
    await press(0);
    await page.waitForSelector(at("training-call-across"));
    await until(13, "training-call-across");
    await until(15, "training-call-half");
    await press(0);
    await page.waitForFunction(
      () => window.__kubb.game.need.training?.phase === "throw",
    );
    assert.equal((await training(page)).choice, "half");
    assert.deepEqual(page.errors, []);
    await page.context().close();
  },
);
