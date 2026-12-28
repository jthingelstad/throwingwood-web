// Every word before a match can be read in every scene. Techno and Night turn the page's
// ink pale (src/render/palette.ts `css`), so a card that keeps a white ground of its own
// shows pale words on white: the lobby's names nearly vanished that way until 4.0.
//
// KUBB_CONTRAST_SHOTS=<dir> also saves each screen.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { addBot, open, serve, signIn, sit } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.ts";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/scene-contrast-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer();
  env = await serve({ stage4: true, api: rooms.httpUrl });
});
after(async () => {
  await env?.close();
  await rooms?.close();
});

// The words under `sel` whose contrast with what is behind them is under 3 to 1 (WCAG's
// least, for large type). A word over a picture is left out: its ground is not a color.
const faint = (page, sel) =>
  page.evaluate((sel) => {
    const pen = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    const rgba = (color) => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top, under) =>
      [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
    const light = (c) => {
      const [r, g, b] = c.map((v) =>
        v / 255 <= 0.04045
          ? v / 255 / 12.92
          : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ground = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.backgroundImage !== "none") return null;
        const c = rgba(s.backgroundColor);
        if (c[3]) layers.push(c);
        if (c[3] > 0.99)
          return layers.reverse().reduce((under, top) => over(top, under));
      }
      return null; // on the pitch itself
    };
    const out = [];
    for (const root of document.querySelectorAll(sel)) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const text = walk.currentNode.data.trim();
        const el = walk.currentNode.parentElement;
        if (!text || !el.checkVisibility({ visibilityProperty: true }))
          continue;
        if (el.closest("[inert], :disabled, .sr-only, svg")) continue;
        const under = ground(el);
        if (!under) continue;
        const ink = over(rgba(getComputedStyle(el).color), under);
        const [a, b] = [light(ink), light(under)].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (b + 0.05);
        if (ratio < 3)
          out.push(
            `${ratio.toFixed(2)} "${text.slice(0, 40)}" (${el.closest("[class]")?.className})`,
          );
      }
    }
    return [...new Set(out)];
  }, sel);

const PITCH = () =>
  `/p/${makePitchCode()}?nohowto=1&social=accounts&pitchserver=${encodeURIComponent(rooms.url)}`;

for (const scene of ["day", "night", "neon", "bw"])
  browserTest(
    `the lobby and the Backyard can be read in ${scene}`,
    async () => {
      const found = [];
      const read = async (page, name, sel) => {
        await page.waitForSelector(sel);
        for (const line of await faint(page, sel))
          found.push(`${name}: ${line}`);
        if (process.env.KUBB_CONTRAST_SHOTS)
          await page.screenshot({
            path: `${process.env.KUBB_CONTRAST_SHOTS}/${scene}-${name}.png`,
          });
      };
      const LOBBY = "[data-test=lobby]";
      const page = await open(env, PITCH(), "portrait", {
        prefs: {
          throwsMade: 1,
          testMakePitch: "on",
          pitchOptions: { scene },
        },
      });
      await read(page, "make as a guest", "[data-test=make-pitch]");
      await signIn(page, env, rooms, `Reader ${scene}`);
      await page.goto(env.base + PITCH());
      await page.waitForSelector("[data-test=make-pitch-go]");
      await read(page, "make", "[data-test=make-pitch]");
      await page.click("[data-test=make-pitch-go]");
      await page.waitForFunction(
        () => window.__kubb?.pitch?.room?.status === "open",
      );
      await page.waitForSelector("[data-test=seat-open-A]");
      await sit(page, "A");
      await addBot(page, "B", "club");
      await read(page, "lobby", LOBBY);
      await page.click("[data-test=lobby-you]");
      await read(page, "you", ".lk-card");
      await page.keyboard.press("Escape");
      await page.click("[data-test=lobby-menu]");
      await read(page, "menu", "[data-test=lobby-menu-card]");
      await page.click("[data-test=lobby-options-open]");
      await read(page, "options", "[data-test=lobby-options-sheet]");
      await page.context().close();

      const solo = await open(
        env,
        `/p/abcdefgh?solo=1&nohowto=1&scene=${scene}`,
        "portrait",
        {
          prefs: { throwsMade: 1, howtoSeen: true },
        },
      );
      await read(solo, "backyard", "[data-test=options]");
      await solo.click("[data-test=by-options]");
      await read(solo, "backyard-options", "[data-test=by-options-sheet]");
      await solo.click("[data-test=by-options-sheet-close]");
      await solo.click("[data-test=by-add]");
      await read(solo, "backyard-add", ".scrim:last-of-type, .lk-card");
      await solo.context().close();
      assert.deepEqual(found, []);
    },
  );
