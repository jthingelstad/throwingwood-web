// A whole game on the real engine, the computer on both sides, at each size: a picture at
// each kind of moment into build/baseball/play/<size>/, and what every throw caused.
//   node src/modes/baseball/dev/play.mjs [--no-build] [--size=wide] [--seed=3]
//     [--level=club] [--fast=8]
// Needs an engine that has the mode. Not part of the site: nothing imports it.
import fs from "node:fs/promises";
import { serve, VIEWPORTS } from "../../../../tests/game/browser.mjs";

const arg = (k, d) =>
  process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
VIEWPORTS.small = {
  ...VIEWPORTS.portrait,
  viewport: { width: 320, height: 568 },
};
VIEWPORTS.wide = {
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
};
const env = await serve({ build: !process.argv.includes("--no-build") });
async function run(size) {
  const dir = `build/baseball/play/${size}`;
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  const page = await env.browser.newPage(VIEWPORTS[size]);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.stack));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${env.base}/modes-dev/?mode=baseball&step=5`);
  await page.waitForSelector("body[data-ready='1']", { timeout: 60000 });
  await page.evaluate(
    ({ seed, level, fast, cpu }) => {
      document.querySelector("[data-test=modes-dev]").style.display = "none";
      const { game, engine } = window.__modes;
      // the page's fixtures off: the engine's own views from here
      for (const k of ["view", "need", "apply"]) delete engine[k];
      game.seat = { sides: [], cpu: true };
      game.localSide = "A";
      game.timeScale = fast;
      const side = (name) => ({
        name,
        players: [{ name, cpu: true, level }],
      });
      game.newMatch({
        seed,
        variant: "baseball",
        cpu,
        computer: level,
        teams: { A: side("Mighty Maple"), B: side("Club Bot") },
      });
    },
    {
      seed: Number(arg("seed", 3)),
      level: arg("level", "club"),
      fast: Number(arg("fast", 8)),
      cpu: arg("cpu", "both"),
    },
  );
  const seen = {};
  let n = 0,
    last = "",
    over = 0,
    moved = Date.now();
  const began = Date.now();
  while (Date.now() - began < 540000 && over < 3) {
    const s = await page.evaluate(() => {
      const { game } = window.__modes;
      const v = game.modeHost.view;
      const q = (t) => document.querySelector(`[data-test=${t}]`);
      return {
        phase: v.phase,
        kind: game.need?.kind,
        toss: game.need?.setup?.kind === "toss",
        half: `${v.half} ${v.inning}`,
        score: `${v.line.A.R}-${v.line.B.R}`,
        events: (v.events ?? []).map(
          (e) =>
            `${e.kind}${e.why ? ":" + e.why : ""}${e.count ?? ""}${e.result ?? ""}`,
        ),
        word: q("moment")?.innerText.replace("\n", " / "),
        card: !!q("half-over"),
        final: !!q("final"),
        pill: q("half")?.innerText,
        joined: v.events?.find((e) => e.kind === "joined")?.kubbs?.length ?? 0,
      };
    });
    const key = JSON.stringify([s.half, s.events, s.score, s.pill]);
    if (key === last && Date.now() - moved > 40000) {
      console.log(
        "stands still",
        await page.evaluate(() => {
          const { game, engine } = window.__modes;
          return JSON.stringify({
            phase: game.phase,
            holding: game.modeHost.holding,
            modal: game.modal,
            job: !!engine.job,
            card: document.querySelector(".scrim")?.innerText,
            need: { ...game.need, variant: undefined },
          });
        }),
      );
      await page.screenshot({ path: `${dir}/still.png` });
      break;
    }
    if (key !== last) {
      moved = Date.now();
      last = key;
      if (size === (arg("size", "wide").split(",")[0] ?? "wide"))
        console.log(s.half, s.score, s.pill, s.events.join(" "));
    }
    const kinds = [
      s.word && `word-${s.word.split(" / ")[0]}`,
      s.card && `card-${s.joined ? "joined" : "plain"}-${s.half}`,
      s.final && "final",
      !s.word &&
        !s.card &&
        !s.final &&
        `${s.phase}-${s.kind}${s.toss ? "-toss" : ""}`,
    ].filter(Boolean);
    for (const k of kinds) {
      seen[k] = (seen[k] ?? 0) + 1;
      if (seen[k] === 1) {
        const f = k.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        if (s.word || s.card) await page.waitForTimeout(250);
        await page.screenshot({
          path: `${dir}/${String(++n).padStart(2, "0")}-${f}.png`,
        });
      }
    }
    if (s.card)
      await page.click("[data-test=half-go]", { timeout: 500 }).catch(() => {});
    if (s.final) over++;
    await page.waitForTimeout(60);
  }
  console.log(
    size,
    over ? "finished" : "NOT FINISHED",
    Date.now() - began,
    "ms",
  );
  if (errors.length) console.log(size, [...new Set(errors)].slice(0, 5));
  await page.close();
}
try {
  for (const size of arg("size", "wide").split(",")) await run(size);
} finally {
  await env.close();
}
