// The world an abuse run plays in (tools/abuse/README.md): this machine's pitch server and
// api with their real checks, chips and badges, the site as built here (and, when asked, as
// an older commit built it), and a player's browser behind a wire that can be cut, slowed
// and made to say things twice. Nothing here reaches past 127.0.0.1.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import {
  assertLocal,
  assertLocalBuild,
  serve,
  signedOutAsk,
  VIEWPORTS,
} from "../../tests/game/browser.mjs";
import { grantModes } from "../../backend/api/modes-flag.mjs";
import { startPitchServer } from "../pitch-dev.mjs";
import { startPreview } from "../preview.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const MODE_IDS = ["baseball", "power", "speed"];

// mulberry32: every choice of a run comes from one of these
export function rng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (a, b) => a + Math.floor(next() * (b - a + 1));
  next.pick = (list) => list[Math.floor(next() * list.length)];
  next.fork = (n) => rng((seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0);
  return next;
}

// The site as commit `rev` built it, kept in build/abuse-old/<sha>/dist: a checkout of
// its own (git archive), this checkout's node_modules.
export async function oldBuild(rev) {
  const sha = execFileSync("git", ["rev-parse", "--short=10", rev], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();
  const dir = path.join(ROOT, "build/abuse-old", sha);
  if (!fs.existsSync(path.join(dir, "dist/pitch/index.html"))) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const tar = path.join(dir, "src.tar");
    execFileSync("git", ["archive", "-o", tar, sha], { cwd: ROOT });
    execFileSync("tar", ["-xf", tar, "-C", dir]);
    fs.rmSync(tar);
    fs.symlinkSync(
      path.join(ROOT, "node_modules"),
      path.join(dir, "node_modules"),
    );
    execFileSync("node", ["tools/build.mjs"], { cwd: dir, stdio: "ignore" });
  }
  const root = path.join(dir, "dist");
  await assertLocalBuild(root);
  return { sha, root };
}

export async function startWorld({ build = true, old = null, log } = {}) {
  const lines = []; // everything the servers say, with when
  const say = (...a) => {
    const x = a.length === 1 && typeof a[0] === "object" ? a[0] : { text: a };
    lines.push({ at: Date.now(), ...x });
    log?.(x);
  };
  const local = await startPitchServer({
    verifier: true,
    badges: true,
    modes: [],
    log: say,
  });
  assertLocal(local.url, "pitch server");
  const site = await serve({
    build,
    api: local.httpUrl,
    togo: true,
    // two pages in one browser both go on drawing
    args: [
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
    ],
  });
  let oldSite = null;
  if (old) {
    const { sha, root } = await oldBuild(old);
    const server = await startPreview({ port: 0, root, api: local.httpUrl });
    oldSite = {
      sha,
      server,
      base: `http://127.0.0.1:${server.address().port}`,
    };
  }
  let people = 0;
  return {
    local,
    site,
    oldSite,
    lines,
    playing: new Set(), // the games going now (game.mjs)
    // how many have signed in here: the api takes 20 an hour from one address
    people: () => people,
    async player(name, opts = {}) {
      return makePlayer({ local, site, oldSite, n: ++people }, name, opts);
    },
    async close() {
      if (oldSite) await new Promise((r) => oldSite.server.close(r));
      await site.close();
      await local.close();
    },
  };
}

// One player's way to the pitch server. Frames keep their order whatever is done to them.
//   cut(true)      every socket dropped, and new ones refused
//   delay          () -> ms a frame waits
//   twice          { up, down }: (frame) -> whether a frame that way is said twice
async function startWire(target) {
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise((r) => wss.once("listening", r));
  const wire = {
    url: `ws://127.0.0.1:${wss.address().port}`,
    down: false,
    delay: () => 0,
    twice: { up: () => false, down: () => false },
    pairs: new Set(),
    frames: 0,
    doubled: 0,
    cut(on) {
      wire.down = on;
      if (on)
        for (const [a, b] of wire.pairs) {
          a.terminate();
          b.terminate();
        }
    },
    async close() {
      wire.cut(true);
      await new Promise((r) => wss.close(r));
    },
  };
  wss.on("connection", (page, req) => {
    if (wire.down) return page.terminate();
    const up = new WebSocket(target + req.url, {
      headers: req.headers.origin ? { origin: req.headers.origin } : {},
    });
    const pair = [page, up];
    wire.pairs.add(pair);
    const end = (code, reason) => {
      wire.pairs.delete(pair);
      for (const s of pair)
        if (s.readyState === 1)
          s.close(code >= 1000 && code !== 1005 && code !== 1006 ? code : 1000);
        else if (s.readyState === 0) s.terminate();
    };
    const opened = new Promise((r) => up.once("open", r));
    const lane = (from, to, dir) => {
      let last = Promise.resolve();
      let due = 0;
      from.on("message", (data, binary) => {
        const text = binary ? data : String(data);
        wire.frames++;
        due = Math.max(due, Date.now() + wire.delay(dir));
        const at = due;
        const again = !binary && wire.twice[dir](text);
        last = last.then(async () => {
          if (dir === "up") await opened;
          const wait = at - Date.now();
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
          if (to.readyState !== 1) return;
          to.send(text);
          if (again) {
            wire.doubled++;
            to.send(text);
          }
        });
      });
      from.on("close", (code) => last.then(() => end(code)));
      from.on("error", () => end(1006));
    };
    lane(page, up, "up");
    lane(up, page, "down");
  });
  return wire;
}

// One address that serves the older build until renew(), then the newer; the api is the
// newer's all along.
async function startFront(site, oldSite) {
  let from = oldSite.base;
  const server = http.createServer((req, res) => {
    const to = new URL(req.url, req.url.startsWith("/api") ? site.base : from);
    const headers = { ...req.headers, host: to.host };
    if (headers.origin) headers.origin = to.origin;
    const up = http.request(to, { method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on("error", () => res.destroy());
    req.pipe(up);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    renew: () => (from = site.base),
    close: () => {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  };
}

// A signed-in player in a browser of their own. `modes`: the modes their account has.
// `old`: on the older build. `seed`: what Math.random gives their pages.
async function makePlayer(
  { local, site, oldSite, n },
  name,
  { modes = MODE_IDS, old = false, view = "portrait", seed = n } = {},
) {
  // the older build and the newer one at the one address, so what the page keeps on the
  // device is there after it is brought up to date
  const front = old ? await startFront(site, oldSite) : null;
  const base = front?.base ?? site.base;
  const wire = await startWire(local.url);
  const ctx = await site.browser.newContext({
    ...VIEWPORTS[view],
    ...(old ? { serviceWorkers: "block" } : {}),
  });
  await ctx.addInitScript((seed) => {
    // the page's own luck, from the seed; another each time a page loads
    const k = Number(localStorage.getItem("abuse:loads") ?? 0) + 1;
    localStorage.setItem("abuse:loads", String(k));
    let s = (seed * 7919 + k * 104729) >>> 0;
    Math.random = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    localStorage.setItem("kubb:testMoment", '"on"');
    if (localStorage.getItem("kubb:throwsMade") === null)
      localStorage.setItem("kubb:throwsMade", "9");
  }, seed);
  await ctx.route("http://127.0.0.1:8797/open", (r) =>
    r.continue({ url: local.httpUrl + "/open" }),
  );
  const p = {
    name,
    ctx,
    wire,
    base,
    old,
    modes,
    errors: [],
    page: null,
    query: `nohowto=1&social=accounts&pitchserver=${encodeURIComponent(wire.url)}`,
  };
  p.watch = (page) => {
    const where = () => new URL(page.url()).pathname;
    page.on("pageerror", (e) =>
      p.errors.push({ at: Date.now(), where: where(), text: e.stack }),
    );
    page.on("console", (m) => {
      if (m.type() !== "error" || signedOutAsk(m)) return;
      p.errors.push({
        at: Date.now(),
        where: where(),
        text: `${m.location().url} ${m.text()}`,
      });
    });
    page.on("dialog", (d) => d.accept().catch(() => {}));
    return page;
  };
  // from the next load on, the build of now
  p.renew = () => {
    p.old = false;
    front?.renew();
  };
  p.open = async () => (p.page = p.watch(await ctx.newPage()));
  p.go = (to) => p.page.goto(base + to, { waitUntil: "commit" });
  p.api = async (call, { method = "get", data } = {}) => {
    const r = await ctx.request[method](`${site.base}/api/${call}`, {
      data,
      headers: { "x-throwing-wood-tz": "America/Chicago" },
    });
    let json = null;
    try {
      json = await r.json();
    } catch {}
    return { status: r.status(), json };
  };
  p.close = async () => {
    await ctx.close();
    await wire.close();
    await front?.close();
  };
  // signed in as a person is: the mailed code, then a card
  const email = `abuse-${n}@example.test`;
  const must = (r, what) => {
    if (r.status >= 300) throw new Error(`${what}: ${r.status}`);
    return r.json;
  };
  must(
    await p.api("account/start", {
      method: "post",
      data: { email, turnstile: "good" },
    }),
    "sign-in",
  );
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.findLast((m) => m.to === email).text)[1]
    .replace(" ", "");
  must(
    await p.api("account/verify", { method: "post", data: { email, code } }),
    "the code",
  );
  must(
    await p.api("account/card", {
      method: "put",
      data: { name, king: "snow", city: null },
    }),
    "the card",
  );
  const { account } = must(await p.api("account"), "the account");
  p.id = account.id;
  p.tag = account.tag ?? null;
  const store = local.api.accountStore;
  if (modes.length) await grantModes(store, p.id, modes);
  p.rows = (sk = "") => store.query(`acct#${p.id}`, sk);
  await p.open();
  return p;
}
