// The game modes on a phone, where it differs from a desktop browser: what iPhone Safari
// does that Chromium does not is stood in for here (docs/MODES.md). The picker keeps a
// slanted swipe from the page's scroll; a button the page gives no colour is blue there;
// SHARE goes to the phone's own share sheet. Pitch server and api on this machine
// (tools/pitch-dev.mjs), every account flagged for the modes.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { makePitch, play, serve, VIEWPORTS } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/modes-phone-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const MODES = ["baseball", "power", "speed"];
let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: MODES });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

// iPhone Safari's own colour for a button's words. In a layer, so any colour the page
// gives, however weak its selector, wins, as it does over the browser's own.
const BLUE = "rgb(1, 2, 253)";
const blueButtons = (page) =>
  page.evaluate(
    (blue) =>
      [...document.querySelectorAll("button")]
        .filter((b) => b.innerText.trim() && getComputedStyle(b).color === blue)
        .map((b) => `${b.className} ${b.innerText.trim()}`),
    BLUE,
  );

async function player(name, email) {
  const ctx = await site.browser.newContext({ ...VIEWPORTS.portrait });
  await ctx.addInitScript((blue) => {
    window.shared = [];
    navigator.share = async (what) => void window.shared.push(what);
    addEventListener("DOMContentLoaded", () => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`@layer browser { button { color: ${blue}; } }`);
      document.adoptedStyleSheets = [sheet];
    });
  }, BLUE);
  const page = await ctx.newPage();
  const send = async (method, path, data) => {
    const r = await page.request[method](`${site.base}/api/account/${path}`, {
      data,
    });
    assert.ok(r.ok(), `${path} ${r.status()}`);
  };
  await send("post", "start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await send("post", "verify", { email, code });
  await send("put", "card", { name, king: "snow", city: null });
  return { ctx, page };
}

const q = () =>
  `nohowto=1&social=accounts&pitchserver=${encodeURIComponent(local.url)}`;

browserTest(
  "the picker takes a slanted swipe, and leaves a scroll",
  async (t) => {
    const { ctx, page } = await player("Ada Birch", "ada@example.test");
    t.after(() => ctx.close());
    await page.goto(`${site.base}/play/?social=accounts`);
    await page.waitForSelector("[data-test=mode-now]");
    // a finger down in the middle, then moved: does the page still get to scroll?
    const taken = (dx, dy) =>
      page.evaluate(
        ([dx, dy]) => {
          const el = document.querySelector("[data-test=mode-now]");
          const at = { clientX: 200, clientY: 200, bubbles: true };
          el.dispatchEvent(new PointerEvent("pointerdown", at));
          const touch = new Touch({
            identifier: 1,
            target: el,
            clientX: 200 + dx,
            clientY: 200 + dy,
          });
          const e = new TouchEvent("touchmove", {
            touches: [touch],
            bubbles: true,
            cancelable: true,
          });
          el.dispatchEvent(e);
          el.dispatchEvent(new PointerEvent("pointercancel", at));
          return e.defaultPrevented;
        },
        [dx, dy],
      );
    assert.equal(await taken(20, 9), true, "sideways, slanted: the picker's");
    assert.equal(await taken(-20, -9), true);
    assert.equal(await taken(6, 20), false, "up or down: the page's");
    assert.equal(await taken(2, 0), false, "not moved yet");
    assert.deepEqual(await blueButtons(page), []);
  },
);

browserTest(
  "SHARE sends the mode's own words, and its sheet stays for the next friend",
  async (t) => {
    const a = await player("Ada Birch", "ada2@example.test");
    const b = await player("Bo Ash", "bo2@example.test");
    t.after(() => a.ctx.close());
    t.after(() => b.ctx.close());
    await a.page.goto(`${site.base}/p/?make=1&variant=power&${q()}`);
    await makePitch(a.page);
    const share = async () => {
      await a.page.click("[data-test=lobby-menu]", { timeout: 30000 });
      await a.page.click("[data-test=share]");
    };
    await share();
    const words = (await a.page.innerText("[data-test=share-message]")).split(
      "\n",
    )[0];
    await a.page.click("[data-test=share-send]");
    const [sent] = await a.page.evaluate(() => window.shared);
    assert.equal(sent.text, words, "what is sent is what is shown");
    assert.match(sent.text, /Power Kubb/);
    assert.match(sent.url, /variant=power/);

    // open again, and still open when the friend arrives
    await share();
    await a.page.waitForSelector("[data-test=share-pitch]");
    assert.deepEqual(await blueButtons(a.page), []);
    const code = await a.page.evaluate(() => window.__kubb.pitch.code);
    await b.page.goto(`${site.base}/p/${code}?variant=power&${q()}`);
    // a browser nobody has thrown in asks first, by the profile's name
    await b.page.click("[data-test=welcome-join]", { timeout: 30000 });
    // more may be on their way (a pitch has twelve places): the sheet is the host's to close
    await b.page.waitForSelector("[data-test=lobby]");
    assert.equal(await a.page.locator("[data-test=share-pitch]").count(), 1);
    await a.page.keyboard.press("Escape");
    await a.page.waitForSelector("[data-test=share-pitch]", {
      state: "detached",
    });
    await play(a.page);
    for (const { page } of [a, b])
      await page.waitForFunction(
        () => window.__kubb?.pitch?.mode === "match",
        null,
        { timeout: 30000 },
      );
    assert.equal(
      await a.page.evaluate(() => document.querySelectorAll("[inert]").length),
      0,
      "nothing is left out of reach",
    );
  },
);

for (const mode of MODES)
  browserTest(
    `no button in ${mode} is left to the browser's blue`,
    async (t) => {
      const { ctx, page } = await player("Cy Elm", `cy-${mode}@example.test`);
      t.after(() => ctx.close());
      await page.goto(
        `${site.base}/p/k7m2qx4p?solo=1&variant=${mode}&game=kingrace&play=1&${q()}`,
      );
      await page.waitForFunction(
        () =>
          window.__kubb?.game?.need?.variant || window.__kubb?.game?.modeHost,
        null,
        { timeout: 30000 },
      );
      await page.waitForTimeout(1500);
      assert.deepEqual(await blueButtons(page), []);
    },
  );

browserTest(
  "Kubb's winner card has room for SOMETHING ELSE beside LOBBY",
  async (t) => {
    const { ctx, page } = await player("Di Oak", "di@example.test");
    t.after(() => ctx.close());
    await page.goto(`${site.base}/p/k7m2qx4p?solo=1&play=1&${q()}`);
    await page.waitForFunction(() => window.__kubb?.cards, null, {
      timeout: 30000,
    });
    // the card alone, as the pitch asks for it (src/net/pitch-end.ts)
    const over = (replay, lead) =>
      page.evaluate(
        ([replay, lead]) => {
          const none = () => {};
          window.__kubb.cards.end({
            need: { kind: "over", winner: { winner: "A" }, teams: {} },
            me: "A",
            sides: { A: [], B: [] },
            share: none,
            replay: replay ? none : null,
            lead,
            again: { run: none },
            extra: [
              ["LOBBY", none, "winner-lobby"],
              ["SOMETHING ELSE", none, "winner-other"],
            ],
            home: none,
          });
          return [...document.querySelectorAll(".end-pair .btn")]
            .filter((b) => b.scrollWidth > b.clientWidth)
            .map((b) => b.innerText);
        },
        [replay, lead],
      );
    assert.deepEqual(await over(true, "again"), [], "four buttons");
    assert.deepEqual(await over(true, "replay"), [], "three");
  },
);
