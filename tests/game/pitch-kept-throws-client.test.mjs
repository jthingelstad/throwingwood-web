// Three throws made while the line is down are all kept, in order, when the page is loaded
// again as the line comes back (docs/MULTIPLAYER.md "An action made while the line is
// down"): the pitch has the first by then and the page never heard so. Kubb and two modes
// whose turns are longer than one throw, in real browsers against the servers run on this
// machine.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  makePitch,
  play,
  serve,
  VIEWPORTS,
  played,
  sit,
  signedOutAsk,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.ts";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/pitch-kept-throws-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ modes: ["power", "baseball"] });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

const waitFor = (page, fn, arg, ms = 20000) =>
  page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

async function person(name, email) {
  const ctx = await site.browser.newContext({ ...VIEWPORTS.portrait });
  await played(ctx);
  await ctx.route("http://127.0.0.1:8797/open", (route) =>
    route.continue({ url: local.httpUrl + "/open" }),
  );
  const p = { ctx, errors: [] };
  const call = async (method, path, data) => {
    const r = await ctx.request[method](`${site.base}/api/account/${path}`, {
      data,
    });
    assert.ok(r.ok(), `${path} ${r.status()}`);
  };
  await call("post", "start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.findLast((m) => m.to === email).text)[1]
    .replace(" ", "");
  await call("post", "verify", { email, code });
  await call("put", "card", { name, king: "snow", city: null });
  p.open = async (path) => {
    p.page = await ctx.newPage();
    p.page.on("pageerror", (e) => p.errors.push(e.message));
    p.page.on("console", (m) => {
      if (m.type() === "error" && !signedOutAsk(m)) p.errors.push(m.text());
    });
    const url = new URL(path, site.base);
    url.searchParams.set("nohowto", "1");
    url.searchParams.set("social", "accounts");
    url.searchParams.set("pitchserver", local.url);
    await p.page.goto(String(url));
  };
  return p;
}

// Two people in a match: Kubb by its lobby, a mode by its link.
async function match(variant) {
  const n = variant ?? "kubb";
  const a = await person("Ada Birch", `ada-${n}@example.test`);
  const b = await person("Bo Ash", `bo-${n}@example.test`);
  const isOpen = () => window.__kubb?.pitch?.state().status === "open";
  if (variant) {
    await a.open(`/p/?make=1&variant=${variant}`);
    await makePitch(a.page);
    a.code = await (
      await waitFor(a.page, () => window.__kubb?.pitch?.record?.code)
    ).jsonValue();
    a.path = `/p/${a.code}?variant=${variant}`;
    await b.open(a.path);
    await play(a.page);
  } else {
    a.code = makePitchCode();
    a.path = `/p/${a.code}`;
    await a.open(a.path);
    await waitFor(a.page, isOpen);
    await b.open(a.path);
    await waitFor(b.page, isOpen);
    await sit(a.page, "A");
    await sit(b.page, "B");
    await waitFor(
      a.page,
      () => window.__kubb.pitch.room.doc?.teams?.B?.length === 1,
    );
    await a.page.click("[data-test=lobby-start]");
  }
  b.path = a.path;
  for (const { page } of [a, b])
    await waitFor(page, () => window.__kubb?.pitch?.mode === "match");
  return { code: a.code, people: [a, b] };
}

// One throw, well wide of everything, so nothing has to be raised or decided after it.
const throwWide = (page) =>
  page.evaluate(async () => {
    const g = window.__kubb.game;
    g.timeScale = 6;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const until = async (t) => {
      while (performance.now() / 1000 < t - 0.004) await frame();
    };
    const seq = window.__kubb.pitch.local.seq;
    const end = performance.now() + 20000;
    while (performance.now() < end) {
      await frame();
      if (window.__kubb.pitch.local.seq > seq) return;
      if (g.phase !== "aim" || !g.mayAct() || g.timedSwing || g.modal) continue;
      if (g.modeHost?.holding || !g.out?.aim?.plan) continue;
      if (g.need?.kind === "throw")
        g.aimResult(g.engine.setTarget(2.3, 6.5, false));
      await frame();
      const p = g.out.aim.plan;
      if (!g.throwButton(performance.now() / 1000)) continue;
      const s = g.timedSwing;
      if (!s) continue;
      const t1 = s.t0 + (p.powerLo + p.powerHi) / 2 / s.descent;
      await until(t1);
      if (g.timedSwing !== s) continue;
      g.timedSwing = null;
      g.timedPowerTap(s, t1);
      if (g.timedSwing !== s) continue;
      const t2 = s.swingAt + (p.release + s.back) / s.sweep;
      await until(t2);
      if (g.timedSwing !== s) continue;
      g.timedSwing = null;
      g.timedTap(s, t2);
    }
    throw new Error("nobody could throw");
  });

// The page of whoever is to throw and has three batons or more to go; the turns before
// it are thrown.
async function threeToGo(people) {
  for (let i = 0; i < 40; i++) {
    for (const p of people) {
      const look = await p.page.evaluate(() => {
        const g = window.__kubb.game;
        const tap = [
          "howto-close",
          "how-go",
          "half-go",
          "bat-first",
          "raise-auto",
          "raise-done",
        ]
          .map((t) => document.querySelector(`button[data-test=${t}]`))
          .find((b) => b?.getClientRects().length && !b.disabled);
        tap?.click();
        const { need } = g;
        return {
          may:
            !tap &&
            g.phase === "aim" &&
            g.mayAct() &&
            ["throw", "togo"].includes(need?.kind),
          label: need?.setup?.label ?? "",
        };
      });
      if (!look.may) continue;
      const m = /baton (\d+) of (\d+)/.exec(look.label);
      const left = m ? m[2] - m[1] + 1 : 0;
      if (left >= 3) return p;
      await throwWide(p.page);
    }
    await people[0].page.waitForTimeout(150);
  }
  throw new Error("no turn of three batons came");
}

for (const [name, variant] of [
  ["Kubb", null],
  ["Power Kubb", "power"],
  ["Baseball Kubb", "baseball"],
])
  browserTest(
    `${name}: three throws made while offline are all kept after a reload`,
    async () => {
      const { code, people } = await match(variant);
      try {
        const me = await threeToGo(people);
        const other = people.find((p) => p !== me);
        const from = local.pitch(code).match.seq;
        await me.page.evaluate(() => {
          const { room } = window.__kubb.pitch;
          room.dial = () => {};
          room.ws.close();
        });
        for (let i = 0; i < 3; i++) await throwWide(me.page);
        const made = await me.page.evaluate(() => window.__kubb.pitch.head);
        assert.equal(made.seq, from + 3);
        assert.equal(local.pitch(code).match.seq, from);
        // the line is back; the page goes before it hears that the first one was taken
        await me.page.evaluate(() => {
          const { room } = window.__kubb.pitch;
          room.onOk = () => {};
          delete room.dial;
          room.dial();
        });
        for (let i = 0; i < 200 && local.pitch(code).match.seq === from; i++)
          await other.page.waitForTimeout(20);
        assert.equal(local.pitch(code).match.seq, from + 1);
        await me.page.close();
        await me.open(me.path);
        for (const { page, errors } of [me, other]) {
          await waitFor(
            page,
            (seq) => {
              const s = window.__kubb?.pitch?.state();
              return s?.local?.seq === seq && !s.queued && s.hash;
            },
            made.seq,
          );
          const s = await page.evaluate(() => window.__kubb.pitch.state());
          assert.equal(s.hash, made.h, "the same three throws");
          assert.equal(s.outOfStep, null);
          assert.deepEqual(errors, []);
        }
      } finally {
        for (const p of people) await p.ctx.close();
      }
    },
  );
