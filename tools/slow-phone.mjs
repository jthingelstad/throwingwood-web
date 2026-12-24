// The game on a slow phone, measured: what is downloaded before PLAY can be pressed, how
// long that takes, how long a match takes to open, and what a throw costs a frame.
// Headless Chromium at a phone's size, its processor slowed 6 times and its line a slow
// 4G's (1.6 Mbit/s, 150 ms), from a server on this machine that compresses as the site's
// does. The numbers are for comparing two builds on one calm computer, never a promise
// about a phone.
//
//   node tools/slow-phone.mjs <built folder> [<another>] [--only=load|frames] [--runs=3]
//
// Build each with `KUBB_STAGE_4=true npm run build` (4.0) or `npm run build` (before it).
import http from "node:http";
import zlib from "node:zlib";
import { chromium, devices } from "playwright";
import { assertLocalBuild } from "../tests/game/browser.mjs";
import { startPreview } from "./preview.mjs";

export const SLOW = {
  cpu: 6,
  down: (1.6e6 / 8) | 0,
  up: (750e3 / 8) | 0,
  latency: 150,
};
const TEXT = /javascript|css|json|html|svg|wasm|manifest/;
const CODE = "k7m2qx4pz9ab";

// The site's delivery compresses text with Brotli; tools/preview.mjs does not.
async function compressed(root) {
  const inner = await startPreview({ port: 0, root });
  const to = inner.address().port;
  const kept = new Map();
  const server = http.createServer((req, res) => {
    http
      .get(
        { port: to, host: "127.0.0.1", path: req.url, headers: req.headers },
        async (r) => {
          const parts = [];
          for await (const p of r) parts.push(p);
          let body = Buffer.concat(parts);
          const headers = { ...r.headers };
          if (TEXT.test(headers["content-type"] ?? "") && body.length > 1000) {
            if (!kept.has(req.url))
              kept.set(
                req.url,
                zlib.brotliCompressSync(body, {
                  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
                }),
              );
            body = kept.get(req.url);
            headers["content-encoding"] = "br";
          }
          headers["content-length"] = body.length;
          delete headers["transfer-encoding"];
          res.writeHead(r.statusCode, headers).end(body);
        },
      )
      .on("error", () => res.writeHead(502).end());
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close() {
      server.close();
      inner.close();
    },
  };
}

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const round = (n) => Math.round(n);

async function phone(browser, { prefs = {}, line = true } = {}) {
  const ctx = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    serviceWorkers: "block",
  });
  await ctx.addInitScript((prefs) => {
    for (const [k, v] of Object.entries(prefs))
      localStorage.setItem(`kubb:${k}`, JSON.stringify(v));
  }, prefs);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  if (line)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: SLOW.latency,
      downloadThroughput: SLOW.down,
      uploadThroughput: SLOW.up,
    });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW.cpu });
  const got = [];
  const urls = new Map();
  cdp.on("Network.responseReceived", (e) =>
    urls.set(e.requestId, e.response.url),
  );
  cdp.on("Network.loadingFinished", (e) =>
    got.push({
      url: urls.get(e.requestId) ?? "",
      bytes: e.encodedDataLength,
    }),
  );
  return { ctx, page, got };
}

// PLAY on the home: drawn, and the topmost thing where a thumb lands. The opening's film
// is left out (?nohowto): it is as long in both.
async function load(browser, base) {
  const { ctx, page, got } = await phone(browser, {
    prefs: { handTaught: true, throwsMade: 3, testTogo: "off" },
  });
  const t0 = Date.now();
  await page.goto(`${base}/play/?nohowto=1`, { waitUntil: "commit" });
  await page.waitForFunction(
    () => {
      const b = document.querySelector("[data-test=look-backyard-play]");
      if (!b) return false;
      const r = b.getBoundingClientRect();
      const at = document.elementFromPoint(
        r.x + r.width / 2,
        Math.min(innerHeight - 1, r.y + r.height / 2),
      );
      return r.height > 0 && b.contains(at);
    },
    null,
    { timeout: 120000, polling: 50 },
  );
  const play = Date.now() - t0;
  const bytes = got.reduce((n, g) => n + g.bytes, 0);
  await ctx.close();

  // straight into a match with an empty cache: the engine is most of it
  const m = await phone(browser, {
    prefs: { handTaught: true, throwsMade: 3, testTogo: "off" },
  });
  const t1 = Date.now();
  await m.page.goto(`${base}/p/${CODE}?solo=1&play=1&nohowto=1`, {
    waitUntil: "commit",
  });
  await m.page.waitForFunction(
    () => window.__kubb?.game?.phase === "aim",
    null,
    { timeout: 120000, polling: 50 },
  );
  const match = Date.now() - t1;
  const matchBytes = m.got.reduce((n, g) => n + g.bytes, 0);
  await m.ctx.close();
  return { play, bytes, match, matchBytes };
}

// One throw, from the aim to its rest, timed frame by frame: the frames a second shown,
// and the time the game itself takes in one (its tick), typical and worst in twenty.
async function frames(browser, base, path) {
  const { ctx, page } = await phone(browser, {
    line: false,
    prefs: { handTaught: true, throwsMade: 3, testTogo: "off", muted: true },
  });
  await page.goto(`${base}${path}`);
  const setup = page.locator("[data-test=setup-go]");
  await page.waitForFunction(
    () =>
      document.querySelector("[data-test=setup-go]") ||
      window.__kubb?.game?.phase === "aim",
    null,
    { timeout: 120000 },
  );
  if (await setup.count()) await setup.click();
  await page.waitForFunction(
    () => {
      const g = window.__kubb.game;
      return (
        g.phase === "aim" &&
        g.mayAct() &&
        !g.modal &&
        !g.modeHost?.holding &&
        (!g.racing || g.raceNow() > 0)
      );
    },
    null,
    { timeout: 120000 },
  );
  await page.waitForTimeout(1500);
  const watch = () =>
    page.evaluate(() => {
      const g = window.__kubb.game;
      const w = (window.__watch = { ticks: [], from: performance.now(), n: 0 });
      g.__tick ??= g.tick;
      g.tick = function (...a) {
        const t = performance.now();
        const r = g.__tick.apply(g, a);
        w.ticks.push(performance.now() - t);
        return r;
      };
      const step = () => {
        w.n++;
        w.raf = requestAnimationFrame(step);
      };
      w.raf = requestAnimationFrame(step);
    });
  const read = () =>
    page.evaluate(() => {
      const w = window.__watch;
      cancelAnimationFrame(w.raf);
      const s = (performance.now() - w.from) / 1000;
      const t = [...w.ticks].sort((a, b) => a - b);
      const at = (q) => t[Math.min(t.length - 1, Math.floor(t.length * q))];
      return { fps: w.n / s, mid: at(0.5), slow: at(0.95) };
    });
  await watch();
  await page.waitForTimeout(3000);
  const aim = await read();
  await watch();
  // the throw at its marks, by the hand 4.0 has or the one before it
  await page.evaluate(() => {
    const g = window.__kubb.game;
    const d = g.out.dial;
    if (d.timing && g.hand4) {
      const now = performance.now() / 1000;
      g.throwButton(now);
      const t = d.timing;
      const turn = g.timedSwing.t0 + t.back / t.descent;
      g.throwButton(turn);
      g.throwButton(turn + (t.back + t.stop) / t.sweep);
    } else {
      g.throwButton(performance.now() / 1000);
      const s = g.timedSwing;
      const turn = s.t0 + (d.powerLo + d.powerHi) / 2 / s.descent;
      g.throwButton(turn);
      const p = g.timedSwing;
      const mark = (d.releaseLo + d.releaseHi) / 2;
      g.throwButton(p.swingAt + (mark + p.back) / p.sweep);
    }
  });
  await page.waitForFunction(() => window.__kubb.game.phase === "play", null, {
    timeout: 30000,
  });
  await page.waitForFunction(() => window.__kubb.game.phase !== "play", null, {
    timeout: 60000,
  });
  const thrown = await read();
  await ctx.close();
  return { aim, thrown };
}

const PLACES = [
  ["Kubb", `/p/${CODE}?solo=1&play=1&nohowto=1`],
  ...[
    "day",
    "beach",
    "night",
    "neon",
    "tournament",
    "court",
    "mars",
    "snow",
  ].map((s) => [`Practice, ${s}`, `/practice/?nohowto=1&scene=${s}`]),
  ["Baseball", `/p/${CODE}?solo=1&play=1&variant=baseball&nohowto=1`, 4],
  ["Power", `/p/${CODE}?solo=1&play=1&variant=power&nohowto=1`, 4],
  ["Speed", `/p/${CODE}?solo=1&play=1&variant=speed&game=many&nohowto=1`, 4],
];

const args = process.argv.slice(2);
const flag = (n) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
const roots = args.filter((a) => !a.startsWith("--"));
if (!roots.length) throw Error("Name a built folder, such as dist");
const runs = Number(flag("runs") ?? 3);
const only = flag("only");
const browser = await chromium.launch();
try {
  for (const root of roots) {
    await assertLocalBuild(root);
    const site = await compressed(root);
    console.log(`\n${root}`);
    if (only !== "frames") {
      const all = [];
      for (let i = 0; i < runs; i++) all.push(await load(browser, site.base));
      const m = (k) => median(all.map((a) => a[k]));
      console.log(
        `PLAY can be pressed: ${(m("play") / 1000).toFixed(1)} s, ${round(m("bytes") / 1024)} KB`,
      );
      console.log(
        `a match straight away: ${(m("match") / 1000).toFixed(1)} s, ${round(m("matchBytes") / 1024)} KB`,
      );
    }
    if (only !== "load")
      for (const [name, path, major] of PLACES) {
        try {
          const all = [];
          for (let i = 0; i < runs; i++)
            all.push(await frames(browser, site.base, path));
          const show = (k) => {
            const m = (f) => median(all.map((a) => a[k][f]));
            return `${round(m("fps"))} fps, ${m("mid").toFixed(1)} ms (${m("slow").toFixed(1)})`;
          };
          console.log(
            `${name.padEnd(16)} aim ${show("aim")} | throw ${show("thrown")}`,
          );
        } catch (err) {
          console.log(
            `${name.padEnd(16)} ${major ? "not in this build? " : ""}${err.message.split("\n")[0]}`,
          );
        }
      }
    site.close();
  }
} finally {
  await browser.close();
}
