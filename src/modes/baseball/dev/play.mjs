// A whole game against the computer in the real page (/p/…?solo=1&variant=baseball), as a
// flagged account plays it: you on side A swing (an arm sweep, a little off each time), pick
// first or last at bat, raise and place; the computer plays B. A picture at each kind of
// moment into build/baseball/play/<size>/, and what every throw caused.
//   node src/modes/baseball/dev/play.mjs [--no-build] [--size=portrait,wide] [--bat=last]
//     [--fast=6] [--innings=9]
// The account is stubbed in the page (no api is asked). A local build only, with an engine
// that has the mode (KUBB_MODES_SOURCES=<sources.json> npm run build, docs/MODES.md).
// Not part of the site: nothing imports it.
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
  const vp = VIEWPORTS[size];
  const context = await env.browser.newContext({
    ...vp,
    hasTouch: vp.viewport.width < 600,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.stack));
  page.on(
    "console",
    (m) =>
      m.type() === "error" &&
      !/404|GPU stall|GL Driver/.test(m.text()) &&
      errors.push(m.text()),
  );
  await page.route("**/api/**", (r) =>
    new URL(r.request().url()).pathname === "/api/account"
      ? r.fulfill({
          json: {
            account: {
              id: "me",
              card: { name: "Mighty Maple", king: "day" },
              modes: ["baseball"],
            },
          },
        })
      : r.fulfill({ status: 404, json: { error: "none" } }),
  );
  await page.goto(
    `${env.base}/p/k7m2qx4p?solo=1&variant=baseball&play=1&nohowto=1`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 60000 });
  // the game set up: --innings=9, or the last choice
  await page.waitForSelector("[data-test=mode-setup]");
  if (arg("innings"))
    await page.click(`[data-option=innings] [data-value="${arg("innings")}"]`);
  await page.click("[data-test=setup-go]");
  await page.waitForTimeout(1200);
  // your swing: an arm sweep fed to the engine's frames, as a finger would give it
  await page.evaluate(
    (fast) => {
      const g = window.__kubb.game;
      g.timeScale = fast;
      g.cpuSpeed = 4;
      const frame = g.engine.frame.bind(g.engine);
      window.__arms = [];
      g.engine.frame = (i, done) =>
        frame(
          window.__arms.length && g.mayAct()
            ? { ...i, dt: 1 / 60, arm: window.__arms.shift() }
            : i,
          done,
        );
    },
    Number(arg("fast", 6)),
  );
  const seen = {};
  let n = 0,
    last = "",
    over = 0,
    moved = Date.now();
  const began = Date.now();
  while (Date.now() - began < 540000 && over < 3) {
    const s = await page.evaluate(() => {
      const g = window.__kubb.game;
      const v = g.modeHost?.view ?? {};
      const q = (t) => document.querySelector(`[data-test=${t}]`);
      return {
        phase: v.phase,
        kind: g.need?.kind,
        mine: g.mayAct() && !g.modeHost.holding,
        gphase: g.phase,
        toss: g.need?.setup?.kind === "toss",
        half: `${v.half} ${v.inning}`,
        score: `${v.line?.A?.R}-${v.line?.B?.R}`,
        events: (v.events ?? []).map(
          (e) =>
            `${e.kind}${e.why ? ":" + e.why : ""}${e.count ?? ""}${e.result ?? ""}${e.rebound ? ":rebound" : ""}`,
        ),
        word: q("moment")?.innerText.replace("\n", " / "),
        card: !!q("half-over"),
        choice: !!q("lag-choice"),
        final: !!q("final"),
        pill: q("half")?.innerText,
        joined: v.events?.find((e) => e.kind === "joined")?.kubbs?.length ?? 0,
      };
    });
    const key = JSON.stringify([s.half, s.events, s.score, s.pill, s.gphase]);
    if (key === last && Date.now() - moved > 40000) {
      console.log(
        "stands still",
        await page.evaluate(() => {
          const g = window.__kubb.game;
          return JSON.stringify({
            phase: g.phase,
            holding: g.modeHost.holding,
            modal: g.modal,
            card: document.querySelector(".scrim")?.innerText,
            need: { ...g.need, variant: undefined },
          });
        }),
      );
      await page.screenshot({ path: `${dir}/still.png` });
      break;
    }
    if (key !== last) {
      moved = Date.now();
      last = key;
      if (size === arg("size", "portrait").split(",")[0])
        console.log(s.half, s.score, s.pill, s.events.join(" "));
    }
    const kinds = [
      s.word && `word-${s.word.split(" / ")[0]}`,
      s.card && `card-${s.joined ? "joined" : "plain"}-${s.half}`,
      s.choice && "choice",
      s.final && "final",
      !s.word &&
        !s.card &&
        !s.final &&
        !s.choice &&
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
    if (s.final) over++;
    else if (s.card)
      await page.click("[data-test=half-go]", { timeout: 500 }).catch(() => {});
    else if (s.choice)
      await page
        .click(`[data-test=bat-${arg("bat", "last")}]`, { timeout: 500 })
        .catch(() => {});
    else if (s.mine)
      await page.evaluate(() => {
        const g = window.__kubb.game;
        if (g.phase === "raise") g.raiseAuto();
        else if (g.phase === "punish") g.punish();
        else if (g.phase === "aim" && !window.__arms.length) {
          // the aim's own plan: the middle of its power band, released near its mark,
          // at a hand's speed (450 degrees a second back, 1800 forward)
          const p = g.out?.aim?.plan ?? {};
          const back = ((p.powerLo ?? 70) + (p.powerHi ?? 84)) / 2;
          const stop = (p.release ?? 60) + (Math.random() - 0.5) * 12;
          const arms = window.__arms;
          for (let a = 0; a < back; a += 7.5) arms.push(-a);
          for (let a = -back; a < stop; a += 30) arms.push(a);
          arms.push(stop);
          for (let i = 0; i < 30; i++) arms.push(null);
        }
      });
    await page.waitForTimeout(60);
  }
  console.log(
    size,
    over ? "finished" : "NOT FINISHED",
    Date.now() - began,
    "ms",
  );
  if (errors.length) console.log(size, [...new Set(errors)].slice(0, 5));
  await context.close();
}
try {
  for (const size of arg("size", "portrait").split(",")) await run(size);
} finally {
  await env.close();
}
