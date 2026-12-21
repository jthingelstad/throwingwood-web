// Pictures of every step in fixtures.js at each size, over the development page
// (docs/MODES.md), into build/baseball/:
//   node src/modes/baseball/dev/shot.mjs [part of a label ...] [--no-build] [--size=wide]
// --away draws the pitch from the other end; Not part of the site: nothing imports it.
import fs from "node:fs/promises";
import { serve, VIEWPORTS } from "../../../../tests/game/browser.mjs";
import fixtures from "../fixtures.js";
import { EXTRA, WHEN } from "./shots.mjs";

const args = process.argv.slice(2);
const only = args
  .filter((a) => !a.startsWith("--"))
  .map((a) => a.toLowerCase());
const sizes = args
  .find((a) => a.startsWith("--size="))
  ?.slice(7)
  .split(",");
VIEWPORTS.small = {
  ...VIEWPORTS.portrait,
  viewport: { width: 320, height: 568 },
};
VIEWPORTS.wide = {
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
};
const out = "build/baseball";
await fs.mkdir(out, { recursive: true });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const shots = [
  ...fixtures.steps.map((s, i) => [slug(s.label), i, WHEN[s.label] ?? 450]),
  ...EXTRA.map(([name, label, ms]) => [
    name,
    fixtures.steps.findIndex((s) => s.label === label),
    ms,
  ]),
  ["rules", 4, 450, "how"],
].filter(([name]) => !only.length || only.some((o) => name.includes(o)));

const env = await serve({ build: !args.includes("--no-build") });
try {
  for (const size of sizes || ["small", "portrait", "landscape", "wide"]) {
    const page = await env.browser.newPage(VIEWPORTS[size]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`${env.base}/modes-dev/?mode=baseball&step=5`);
    await page.waitForSelector("body[data-ready='1']", { timeout: 60000 });
    await page.evaluate(() => {
      const d = document.querySelector("[data-test=modes-dev]");
      if (d) d.style.display = "none";
    });
    await page.waitForTimeout(1000);
    for (const [name, step, ms, what] of shots) {
      // from an ordinary view, its own moments over
      await page.evaluate(() => {
        const { game, go } = window.__modes;
        game.modeHost.closeHow?.();
        game.modeHost.parts.moments?.destroy?.();
        go(4);
      });
      await page.waitForTimeout(1600);
      await page.evaluate(
        ([n, how]) => {
          const { game, go } = window.__modes;
          game.modeHost.closeHow?.();
          game.modeHost.parts.moments?.destroy?.();
          go(n);
          if (how) game.modeHost.showHow();
        },
        [step, what === "how"],
      );
      await page.waitForTimeout(ms);
      await page.screenshot({ path: `${out}/${name}-${size}.png` });
    }
    if (errors.length) console.log(size, [...new Set(errors)]);
    await page.close();
  }
} finally {
  await env.close();
}
