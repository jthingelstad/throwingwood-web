// The second game of Speed Kubb on a phone and wide: its block at the top (your place, the
// rivals, your field) stands clear of MENU, the minimap, the meter and
// the throw's buttons at its fullest, and How it plays has its own rules. Pitch server and api on
// this machine; the views laid over the game are the module's fixtures' shape.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import fixtures from "../../src/modes/speed/fixtures.ts";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/speed-many-phone.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: ["speed"] });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});
const viewOf = (words) =>
  fixtures.steps.find((s) => s.label === `Second game: ${words}`).view;

let who = 0;
async function open(
  width,
  height,
  { large = false, game = "many", language } = {},
) {
  const ctx = await site.browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: width < 1000,
    hasTouch: width < 1000,
    ...(language ? { locale: language } : {}),
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const email = `many-racer${++who}@example.test`;
  const post = async (path, data) => {
    const r = await page.request.post(`${site.base}/api/account/${path}`, {
      data,
    });
    assert.ok(r.ok(), `${path} ${r.status()}`);
  };
  await post("start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await post("verify", { email, code });
  await page.request.put(`${site.base}/api/account/card`, {
    data: { name: "Ada Birch", king: "snow", city: null },
  });
  await page.goto(
    `${site.base}/p/k7m2qx4pz9ab?solo=1&variant=speed&game=${game}&play=1&nohowto=1&social=accounts`,
  );
  if (large)
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
  await page.waitForFunction(
    () => {
      const g = window.__kubb?.game;
      return g?.racing && g.raceNow() > 1300 && g.phase === "aim";
    },
    null,
    { timeout: 60000 },
  );
  return { ctx, page, errors };
}

// The HUD on a view, and where everything is, in one go: the race under it runs on, and its
// next view is the game's own again.
const measure = ({ views }) => {
  const g = window.__kubb.game;
  const { hud } = g.modeHost.parts;
  for (const v of views) hud.update(v);
  const box = (r) =>
    r?.width ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null;
  const q = (s) => document.querySelector(s);
  const el = (s) => box(q(s)?.getBoundingClientRect());
  const text = (s) => {
    const r = document.createRange();
    r.selectNodeContents(q(s));
    return q(s).hidden ? null : box(r.getBoundingClientRect());
  };
  hud.tick();
  const m = g.L?.minimap;
  return {
    parts: {
      place: el(".many-place"),
      head: el(".many-head"),
      tiles: el(".many-tiles"),
      last: el(".many-t:last-child"),
      plate: el(".many-plate"),
      field: text(".many-field-row"),
    },
    others: {
      MENU: el(".menu-btn"),
      minimap: m && [m.x, m.y, m.x + m.width, m.y + m.height],
    },
    coming: q(".many-coming").textContent,
    warn: q(".many-warn").textContent,
    W: innerWidth,
    H: innerHeight,
  };
};
const over = (a, b) =>
  a[0] < b[2] - 1 && a[2] > b[0] + 1 && a[1] < b[3] - 1 && a[3] > b[1] + 1;

for (const [w, h, large] of [
  [320, 568],
  [375, 667, true],
  [390, 844],
  [430, 932],
  [568, 320],
  [844, 390],
  [1280, 800],
])
  browserTest(
    `the top of the second game is clear of the rest at ${w}×${h}${large ? ", large text" : ""}`,
    async () => {
      const { ctx, page, errors } = await open(w, h, { large });
      const full = viewOf("full, a crack coming");
      const cracked = viewOf("cracked, one left");
      // (the page's own clock runs: due long since, and never down)
      full.lanes.A.waiting[0].at = -1;
      const most = structuredClone(full);
      most.lanes.A.waiting = [
        { from: "H", n: 17, at: -1 },
        { from: "E", n: 12, at: 9e9 },
      ];
      for (const [views, coming, warn] of [
        [[full], "Next throw: crack", ""],
        [[most], "Next throw: crack15 wait, 12 in air", ""],
        [[full, cracked], "0 of 5", "One crack left"],
      ]) {
        const got = await page.evaluate(measure, { views });
        assert.equal(got.coming, coming);
        assert.equal(got.warn, warn);
        const { MENU, minimap } = got.others;
        assert.ok(MENU && minimap, "MENU and the minimap");
        for (const [name, a] of Object.entries(got.parts)) {
          if (!a) continue;
          assert.ok(
            a[0] >= 0 && a[2] <= got.W && a[1] >= 0 && a[3] < got.H * 0.45,
            `${name} at ${a} on ${got.W}×${got.H}`,
          );
          assert.ok(!over(a, MENU), `${name} ${a} over MENU ${MENU}`);
          assert.ok(
            !over(a, minimap),
            `${name} ${a} over the minimap ${minimap}`,
          );
        }
        const { field, plate } = got.parts;
        assert.ok(field[2] <= plate[2], `field ${field} past ${plate}`);
      }
      assert.deepEqual(errors, []);
      await ctx.close();
    },
  );

// Every language's longest lines, whole and in their places.
for (const [language, w, h] of [
  ["sv", 375, 667],
  ["de", 375, 667],
  ["es", 375, 667],
  ["es", 667, 375],
])
  browserTest(
    `the second game's lines fit in ${language} at ${w}×${h}`,
    async () => {
      const { ctx, page, errors } = await open(w, h, { language });
      const lang = await page.evaluate(() => document.documentElement.lang);
      assert.match(lang, new RegExp(`^${language}`));
      const full = viewOf("full, a crack coming");
      full.lanes.A.waiting = [
        { from: "H", n: 17, at: -1 },
        { from: "E", n: 12, at: 9e9 },
      ];
      const got = await page.evaluate(measure, { views: [full] });
      const { field, plate } = got.parts;
      assert.ok(field[2] <= plate[2], `${got.coming}: ${field} past ${plate}`);
      assert.ok(!over(field, got.others.minimap), got.coming);
      // the longest callout: what a baton blocked, and then a crack
      const was = structuredClone(full);
      const now = structuredClone(viewOf("cracked, one left"));
      const said = await page.evaluate(
        async ([was, now]) => {
          const { hud } = window.__kubb.game.modeHost.parts;
          hud.update(was);
          hud.update(now);
          const el = document.querySelector(".many-hit");
          for (let i = 0; i < 100 && !el.textContent; i++) {
            hud.tick();
            await new Promise((r) => setTimeout(r, 30));
          }
          return [el.textContent, el.scrollWidth, el.clientWidth];
        },
        [was, now],
      );
      assert.ok(said[0], "a callout");
      assert.ok(said[1] <= said[2], `${said}`);
      assert.deepEqual(errors, []);
      await ctx.close();
    },
  );

for (const [w, h] of [
  [320, 568],
  [390, 844],
  [568, 320],
  [844, 390],
  [1280, 800],
])
  browserTest(
    `the first tip comes after GO, clear of the aim and the meter, once, at ${w}×${h}`,
    async () => {
      const { ctx, page, errors } = await open(w, h);
      const tip = page.locator("[data-test=many-tip]");
      await tip.waitFor({ timeout: 5000 });
      assert.equal(await tip.innerText(), "Last one standing wins.");
      const got = await page.evaluate(() => {
        // the longest of them, where this one stands
        const el = document.querySelector(".many-tip");
        const kept = el.textContent;
        el.textContent =
          "One kubb too many cracks your pitch. 3 cracks and you are out.";
        const box = (r) => [r.left, r.top, r.right, r.bottom];
        const at = (s) =>
          box(document.querySelector(s).getBoundingClientRect());
        const L = window.__kubb.game.L;
        const b = L.minimap;
        const out = {
          tip: box(el.getBoundingClientRect()),
          MENU: at(".menu-btn"),
          plate: at(".many-plate"),
          minimap: [b.x, b.y, b.x + b.width, b.y + b.height],
        };
        el.textContent = kept;
        return out;
      });
      const { tip: t, ...others } = got;
      assert.ok(t[0] >= 0 && t[2] <= w && t[3] < h * 0.45, `${t}`);
      for (const [name, o] of Object.entries(others))
        assert.ok(!over(t, o), `${t} over ${name} ${o}`);
      // (held sideways the meter is on the right)
      if (w > h) assert.ok(t[2] < w * 0.62, `${t} by the meter`);
      await page.waitForFunction(
        () =>
          JSON.parse(localStorage.getItem("kubb:tips:many") ?? "[]").includes(
            "aim",
          ),
        null,
        { timeout: 8000 },
      );
      assert.deepEqual(errors, []);
      await ctx.close();
    },
  );

browserTest("How it plays has the rules of the game being played", async () => {
  for (const [game, has, not] of [
    ["many", /Your field holds 5/, /First king down wins/],
    ["kingrace", /First king down wins/, /Your field holds/],
  ]) {
    const { ctx, page } = await open(320, 568, { game });
    const { name } = await page.evaluate(() => {
      window.__kubb.game.modeHost.showHow();
      return { name: window.__kubb.game.need.variant.many?.name };
    });
    const card = page.locator("[data-test=speed-how]");
    const said = await card.innerText();
    assert.match(said, has);
    assert.doesNotMatch(said, not);
    if (name) assert.ok(said.toLowerCase().includes(name.toLowerCase()));
    await page.getByRole("button", { name: "Got it" }).tap();
    await card.waitFor({ state: "detached" });
    await ctx.close();
  }
});

browserTest(
  "resigned while aiming, the rest of the race runs out fast and REMATCH starts the next",
  async () => {
    const { ctx, page, errors } = await open(390, 844);
    await page.evaluate(() => {
      window.__first = window.__kubb.game.trail;
    });
    await page.click(".menu-btn");
    await page.click("[data-test=menu-resign]");
    await page.click("[data-test=resign-yes]");
    const card = page.locator("[data-test=speed-end]");
    await card.locator("h2", { hasText: "You're out" }).waitFor();
    // asked for at once: it waits for the finished race to be sent, then goes
    await page.click("[data-test=speed-rematch]");
    await page.waitForFunction(
      () => {
        const g = window.__kubb.game;
        return g.trail !== window.__first && g.need?.kind === "throw";
      },
      null,
      { timeout: 90000 },
    );
    assert.deepEqual(errors, []);
    await ctx.close();
  },
);
