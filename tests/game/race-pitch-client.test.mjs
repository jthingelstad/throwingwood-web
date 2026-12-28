// A King Race between two people on one link, in two real browsers, against the pitch
// server and api run on this machine (tools/pitch-dev.mjs, every account flagged for
// Speed Kubb). Both throw in the same tick: each holds back what the pitch relays until
// its own throw is sent, so both send the race's next action under the same number. The
// pitch takes one and refuses the other; the refused throw goes in again after the one
// taken (src/net/pitch.ts retryRace), and both browsers go on to the same race. That is
// the rule where a page or the pitch does not know a race of lanes; where all do
// (src/modes/lanes.ts), neither is refused.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  makePitch,
  play,
  serve,
  VIEWPORTS,
  signedOutAsk,
  played,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/race-pitch-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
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

// `lanes` false: a page from before the lanes' own order, whose join does not say it.
async function racer(name, email, lanes = true) {
  const ctx = await site.browser.newContext({ ...VIEWPORTS.portrait });
  await played(ctx);
  if (!lanes)
    await ctx.addInitScript(() => {
      const { send } = WebSocket.prototype;
      WebSocket.prototype.send = function (x) {
        return send.call(
          this,
          typeof x === "string" ? x.replace(',"lanes":1', "") : x,
        );
      };
    });
  await ctx.route("http://127.0.0.1:8797/open", (route) =>
    route.continue({ url: local.httpUrl + "/open" }),
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m))
      errors.push(m.location().url + " " + m.text());
  });
  const post = async (path, data) => {
    const r = await page.request.post(site.base + "/api/account/" + path, {
      data,
    });
    assert.ok(r.ok(), path + " " + r.status());
    return r.status() === 204 ? null : r.json();
  };
  await post("start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await post("verify", { email, code });
  const card = await page.request.put(site.base + "/api/account/card", {
    data: { name, king: "snow", city: null },
  });
  assert.ok(card.ok());
  return { ctx, page, errors };
}

// The race as this browser has it: its lane, both lanes' batons, the hash, the phase.
const race = (page) =>
  page.evaluate(() => {
    const g = window.__kubb.game;
    const n = g.engine.need();
    const v = n.variant ?? {};
    return {
      lane: v.lane ?? null,
      phase: v.phase ?? null,
      batons: Object.fromEntries(
        Object.entries(v.lanes ?? {}).map(([L, l]) => [L, l.batons]),
      ),
      hash: g.engine.hash().hash,
      gamePhase: g.phase,
      outOfStep: !!window.__kubb.pitch.outOfStep,
      log: window.__kubb.pitch.log.map((x) => x[1]),
    };
  });

// Hold back (true) or hand on (false) what the pitch relays to this browser.
const hold = (page, on) =>
  page.evaluate((on) => {
    const p = window.__kubb.pitch;
    if (on) {
      p.heldActs = [];
      p.onActs = (acts) => p.heldActs.push(...acts);
    } else {
      delete p.onActs; // the class's own again
      const held = p.heldActs;
      p.heldActs = null;
      if (held?.length) p.onActs(held);
    }
  }, on);

// One timed throw, once this lane may aim: the power tap and the release in their
// windows' middles, as a person's taps. Resolves once the throw has been sent.
const throwOnce = (page, label = "") =>
  page.evaluate(async (label) => {
    const g = window.__kubb.game;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const until = async (t) => {
      while (performance.now() / 1000 < t - 0.004) await frame();
    };
    const end = performance.now() + 20000;
    while (performance.now() < end) {
      await frame();
      const v = g.need?.variant;
      const me = v?.lanes?.[v?.lane];
      const now = g.raceNow?.();
      const p = g.out?.aim?.plan;
      if (
        !(g.phase === "aim" && g.mayAct() && !g.timedSwing && me && p) ||
        !(now >= 0 && now >= me.known)
      )
        continue;
      if (!g.throwButton(performance.now() / 1000)) continue;
      const s = g.timedSwing;
      if (!s) continue;
      const at = s.t0 + (p.powerLo + p.powerHi) / 2 / s.descent;
      await until(at);
      if (g.timedSwing !== s) continue;
      g.timedSwing = null;
      g.timedPowerTap(s, at);
      if (g.timedSwing !== s) continue;
      const rel = s.swingAt + (p.release + s.back) / s.sweep;
      await until(rel);
      if (g.timedSwing !== s) continue;
      g.timedSwing = null;
      g.timedTap(s, rel);
      // until it is sent: a sliced throw goes once its job has completed
      for (
        let i = 0;
        i < 60 && (g.phase === "aim" || g.engine.job || g.raceSlicedActs);
        i++
      )
        await frame();
      return;
    }
    const v = g.need?.variant;
    throw new Error(
      label +
        " no throw in 20 s: " +
        JSON.stringify({
          phase: g.phase,
          may: g.mayAct(),
          need: g.need?.kind,
          lane: v?.lane,
          vphase: v?.phase,
          now: g.raceNow?.(),
          known: v?.lanes?.[v?.lane]?.known,
          plan: !!g.out?.aim?.plan,
          swing: !!g.timedSwing,
          modal: g.modal,
        }),
    );
  }, label);

// A makes the pitch, B comes in by its code, and A presses PLAY.
async function meet(a, b) {
  const q = `nohowto=1&social=accounts&pitchserver=${encodeURIComponent(local.url)}`;
  await a.page.goto(site.base + `/p/?make=1&variant=speed&game=kingrace&${q}`);
  await makePitch(a.page);
  // the pitch the api made (the address holds a code of its own until then)
  const code = await (
    await a.page.waitForFunction(
      () => window.__kubb?.pitch?.record?.code,
      null,
      {
        timeout: 30000,
      },
    )
  ).jsonValue();
  await b.page.goto(site.base + `/p/${code}?variant=speed&${q}`);
  await play(a.page);
  for (const { page } of [a, b])
    await page.waitForFunction(
      () => window.__kubb?.game?.need?.variant?.lane,
      null,
      { timeout: 30000 },
    );
}

browserTest(
  "two racers throw in the same tick: one throw is refused, goes in again, and both see the same race",
  async (t) => {
    const a = await racer("Ada Birch", "ada@example.test");
    const b = await racer("Bo Ash", "bo@example.test", false);
    t.after(() => a.ctx.close());
    t.after(() => b.ctx.close());
    await meet(a, b);

    // both hold what comes in, and both throw: the same next number on both
    await Promise.all([hold(a.page, true), hold(b.page, true)]);
    await Promise.all([throwOnce(a.page, "a1"), throwOnce(b.page, "b1")]);
    await Promise.all([hold(a.page, false), hold(b.page, false)]);

    // the pitch took one and refused the other, which went in again after it
    await a.page.waitForTimeout(3000);
    const [ra, rb] = [await race(a.page), await race(b.page)];
    const refused = [ra, rb].filter((r) => r.log.includes("refused"));
    assert.equal(refused.length, 1, "one of the two throws was refused");
    assert.ok(refused[0].log.includes("race again"), "and thrown again");
    for (const r of [ra, rb]) {
      assert.equal(r.outOfStep, false);
      assert.deepEqual(r.batons, { A: 1, B: 1 });
    }
    assert.equal(ra.hash, rb.hash, "the same race on both");

    // and the race goes on: a throw more each, in step
    await Promise.all([throwOnce(a.page, "a2"), throwOnce(b.page, "b2")]);
    await a.page.waitForTimeout(3000);
    const [ea, eb] = [await race(a.page), await race(b.page)];
    for (const r of [ea, eb]) assert.deepEqual(r.batons, { A: 2, B: 2 });
    assert.equal(ea.hash, eb.hash);
    assert.deepEqual(a.errors, []);
    assert.deepEqual(b.errors, []);
  },
);

browserTest(
  "in a race of lanes both throws of the same tick are taken, and one made while cut off goes in later, after a reload too",
  async (t) => {
    const a = await racer("Cy Elm", "cy@example.test");
    const b = await racer("Di Fir", "di@example.test");
    t.after(() => a.ctx.close());
    t.after(() => b.ctx.close());
    await meet(a, b);
    if (!(await a.page.evaluate(() => window.__kubb.pitch.room.limits?.lanes)))
      return t.skip("this pitch server does not know a race of lanes");
    for (const { page } of [a, b])
      assert.ok(await page.evaluate(() => !!window.__kubb.pitch.lanes));

    await Promise.all([hold(a.page, true), hold(b.page, true)]);
    await Promise.all([throwOnce(a.page, "a1"), throwOnce(b.page, "b1")]);
    await Promise.all([hold(a.page, false), hold(b.page, false)]);
    await a.page.waitForTimeout(1500);
    const both = async (batons) => {
      const [ra, rb] = [await race(a.page), await race(b.page)];
      for (const r of [ra, rb]) {
        assert.deepEqual(r.batons, batons);
        for (const x of ["refused", "remake", "skipped", "race again"])
          assert.ok(!r.log.includes(x), x);
      }
      assert.equal(ra.hash, rb.hash, "the same race on both");
    };
    await both({ A: 1, B: 1 });

    // B's line goes as it throws; A throws on; B is back
    await b.page.evaluate(() => {
      const { room } = window.__kubb.pitch;
      room.dial = () => {};
      room.ws.close();
    });
    await Promise.all([throwOnce(a.page, "a2"), throwOnce(b.page, "b2")]);
    await b.page.evaluate(() => {
      const { room } = window.__kubb.pitch;
      delete room.dial;
      room.dial();
    });
    await a.page.waitForTimeout(2000);
    await both({ A: 2, B: 2 });

    // B's line goes, B throws, and the page is loaded again
    await b.page.evaluate(() => {
      const { room } = window.__kubb.pitch;
      room.dial = () => {};
      room.ws.close();
    });
    await throwOnce(b.page, "b3");
    await b.page.reload();
    await b.page.waitForFunction(
      () => window.__kubb?.game?.need?.variant?.lanes?.B?.batons === 3,
      null,
      { timeout: 30000 },
    );
    await a.page.waitForTimeout(1500);
    await both({ A: 2, B: 3 });
    assert.deepEqual(a.errors, []);
    assert.deepEqual(b.errors, []);
  },
);

browserTest(
  "a racer who went to send the link keeps their place, and is in the race when they are back",
  async (t) => {
    const a = await racer("Eve Oak", "eve@example.test");
    const b = await racer("Flo Yew", "flo@example.test");
    t.after(() => a.ctx.close());
    t.after(() => b.ctx.close());
    const q = `nohowto=1&social=accounts&pitchserver=${encodeURIComponent(local.url)}`;
    await a.page.goto(
      site.base + `/p/?make=1&variant=speed&game=kingrace&${q}`,
    );
    await makePitch(a.page);
    const code = await (
      await a.page.waitForFunction(
        () =>
          window.__kubb?.pitch?.room?.doc?.teams?.A?.length &&
          window.__kubb.pitch.record?.code,
        null,
        { timeout: 30000 },
      )
    ).jsonValue();
    const link = site.base + `/p/${code}?variant=speed&${q}`;
    await a.page.goto("about:blank"); // off to send the link
    // the host's place has passed on by the time the friend comes
    const pitch = local.pitch(code);
    for (let i = 0; i < 100 && !pitch.hostAway; i++)
      await b.page.waitForTimeout(50);
    assert.ok(pitch.hostAway, "the pitch knows its host is away");
    pitch.hostAway -= 60_000;
    await b.page.goto(link);
    await b.page.waitForSelector("[data-test=lobby-start]", { timeout: 30000 });
    await b.page.waitForTimeout(1000);
    assert.equal(local.pitch(code).match, null, "nothing has started");
    await a.page.goto(link);
    await play(a.page); // the maker, back: the host again
    for (const { page } of [a, b])
      await page.waitForFunction(
        () => window.__kubb?.game?.need?.variant?.lane,
        null,
        { timeout: 30000 },
      );
    assert.deepEqual(b.errors, []);
  },
);

browserTest(
  "PLAY AGAIN long after a race began starts a whole race, on its own clock",
  async (t) => {
    const a = await racer("Gus Elm", "gus@example.test");
    const b = await racer("Hal Fir", "hal@example.test");
    t.after(() => a.ctx.close());
    t.after(() => b.ctx.close());
    await meet(a, b);
    for (const part of ["menu", "menu-resign", "resign-yes"])
      await b.page.click(`[data-test=${part}]`);
    const over = () => window.__kubb.game.need?.kind === "over";
    for (const { page } of [a, b])
      await page.waitForFunction(over, null, { timeout: 20000 });
    // the end card has stood for ten minutes: past the longest a race may go on. The
    // pitch's answer to the start is a moment coming.
    await a.page.evaluate(() => {
      const { room } = window.__kubb.pitch;
      room.log.start.at -= 600_000;
      room.match.at -= 600_000;
      const start = room.start.bind(room);
      room.start = async (x) => {
        await new Promise((r) => setTimeout(r, 400));
        return start(x);
      };
    });
    await a.page.click("[data-test=speed-rematch]");
    for (const { page } of [a, b])
      await page.waitForFunction(
        () => {
          const { game, pitch } = window.__kubb;
          return pitch.local.n === 2 && game.raceNow() > 300;
        },
        null,
        { timeout: 20000 },
      );
    const [x, y] = [await race(a.page), await race(b.page)];
    assert.deepEqual([x.phase, y.phase], ["race", "race"]);
    assert.equal(x.hash, y.hash);
    assert.deepEqual([a.errors, b.errors], [[], []]);
  },
);
