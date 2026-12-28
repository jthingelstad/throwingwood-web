// The 4.0 client opt-in, a real local account and all of the engines carried
// by one page. No network calls to the live site or the live pitch server.
import { setTimeout as delay } from "node:timers/promises";
import { baseballPeer } from "../../tools/baseball-peer.mjs";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { message } from "../../src/game/messages.ts";
import { saveOf } from "../../src/game/solo-save.ts";
import { handBox } from "../../src/render/throw-hand.ts";
import { makePitchCode } from "../../src/net/pitch-client.ts";
import {
  serve,
  VIEWPORTS,
  homeAnswer,
  modesAnswer,
  makePitch,
  play,
  played,
  sit,
  state,
  sweep,
  swing,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/staged-hand-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let local, site, old;
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    stage4: true,
    verifier: true,
  });
  site = await serve({ stage4: true, api: local.httpUrl, togo: true });
  old = await serve({ api: local.httpUrl });
});
after(async () => {
  if (old) await old.close();
  if (site) await site.close();
  if (local) await local.close();
});

const kubb = "/p/k7m2qx4pz9ab?solo=1&play=1&social=accounts";
const baseball = kubb + "&variant=baseball";
const sample = JSON.parse(
  fs.readFileSync("tests/fixtures/baseball-hand.json", "utf8"),
);

async function player(t, options, build = site) {
  const ctx = await build.browser.newContext(options);
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

async function signIn(page, name) {
  const send = async (method, path, data) => {
    const r = await page.request[method](site.base + "/api/account/" + path, {
      data,
    });
    assert.ok(r.ok(), path + " " + r.status());
  };
  const email = name + "@example.test";
  await send("post", "start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await send("post", "verify", { email, code });
  await send("put", "card", { name, king: "snow", city: null });
}

const aiming = (page) =>
  page.waitForFunction(() => {
    const g = window.__kubb?.game;
    return (
      g?.mode === "match" &&
      g.phase === "aim" &&
      g.mayAct() &&
      !g.modal &&
      !g.modeHost?.holding &&
      g.out?.dial?.timing
    );
  });
const stage = (page, lesson) =>
  page.waitForFunction((lesson) => {
    const g = window.__kubb?.game;
    return (
      g?.mode === "practice" &&
      g.phase === "aim" &&
      (g.lesson ?? null) === lesson
    );
  }, lesson);
const stroke = async (page, id) => {
  const sampleStroke = sample.strokes.find((s) => s.id === id);
  const result = await page.evaluate(async ({ pressesMs, lagMs }) => {
    const g = window.__kubb.game;
    const press = (ms) => g.throwButton(ms / 1000, lagMs / 1000);
    if (!g.need?.together) return pressesMs.map(press);
    // the throw to go: its swing starts by itself, on the count
    while (g.need?.together && !g.timedSwing)
      await new Promise((done) => setTimeout(done, 10));
    const go = g.timedSwing.t0 * 1000 + lagMs;
    const rest = pressesMs.slice(1).map((ms) => go + ms - pressesMs[0]);
    return [true, ...rest.map(press)];
  }, sampleStroke);
  assert.deepEqual(result, [true, true, true]);
};
async function resume(page, url, version, hashes) {
  await page.goto(site.base + url + "&resume=1");
  if (url === kubb) await page.click("[data-test=resume-go]");
  await page.waitForFunction(() => window.__kubb?.game.trail?.kind === "match");
  const result = await page.evaluate((n) => {
    const g = window.__kubb.game;
    return [
      g.engine.version,
      !!g.hand4,
      g.lesson ?? null,
      g.trail.hashes.slice(0, n),
    ];
  }, hashes.length);
  assert.deepEqual(result, [version, version.startsWith("4."), null, hashes]);
}

browserTest(
  "a 320px German lesson leaves the field kubb and both buttons clear, then Baseball plays, saves and resumes a real bot reply",
  async (t) => {
    const page = await player(t, {
      ...VIEWPORTS.portrait,
      viewport: { width: 320, height: 568 },
      locale: "de-DE",
    });
    await signIn(page, "Snow");
    await page.goto(site.base + baseball);
    await stage(page, "guided");
    const hint = page.locator("[data-test=look-hint]");
    const skip = page.locator("[data-test=hand-skip]");
    const cue = (key) =>
      page.waitForFunction(
        (text) =>
          document.querySelector("[data-test=hand-cue]")?.textContent === text,
        message("timedHand." + key, {}, "de"),
      );
    await cue("ready");
    assert.deepEqual(
      await page.evaluate(() => {
        const { game: g, engines, config } = window.__kubb;
        return [
          g.engine.version,
          engines.live(),
          config.modePreview.version,
          config.engines["4.3"].luaUrl === config.modeEngine.luaUrl,
        ];
      }),
      ["4.3.4", ["4.3", "4.1", "4.0"], "4.0.18", true],
    );
    const button = await hint.boundingBox(),
      next = await skip.boundingBox();
    assert.ok(next.x + next.width + 8 <= button.x && next.height >= 44);
    assert.equal(await hint.textContent(), "WERFEN");
    await hint.tap();
    await cue("set");
    const { layout, marker } = await page.evaluate(() => {
      const g = window.__kubb.game;
      return { layout: g.L, marker: g.out.aim.marker };
    });
    assert.equal(marker.y, 4.25);
    const box = handBox(layout, true);
    assert.ok(box.y + box.reach < 338, "above the standing field kubb");
    assert.deepEqual(await hint.boundingBox(), button);
    await hint.tap();
    await cue("letGo");
    await hint.tap();
    await page.waitForFunction(
      () => window.__kubb.game.play?.rec?.result?.down === 1,
    );
    await stage(page, "field");
    assert.deepEqual(
      await page.evaluate(() => {
        const g = window.__kubb.game;
        const { x, y } = g.out.aim.marker;
        return { x, y, toppled: g.items[0].toppled };
      }),
      sample.reset,
    );
    await stroke(page, "repeat");
    // Seed the match as in the reference, so the player wins the choice.
    const go = page.locator("[data-test=setup-go]");
    await go.waitFor();
    await page.evaluate(() => {
      window.realRandom = Math.random;
      Math.random = () => 7 / 2 ** 31;
    });
    await go.click();
    await aiming(page);
    await page.evaluate(() => {
      Math.random = window.realRandom;
    });
    await stroke(page, "opening");
    await page.click("[data-test=bat-last]");
    await page.waitForFunction(() =>
      window.__kubb.game.trail.actions.some(
        (a) => a.type === "throw" && a.scripted && a.swing,
      ),
    );
    const save = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("kubb:mode:baseball:game")),
    );
    assert.equal(save.engine, "4.3");
    assert.deepEqual(
      save.actions.slice(0, 3).map((a) => a.type),
      ["togo", "variant", "throw"],
    );
    assert.ok(
      save.actions[0].swing &&
        save.actions[2].scripted &&
        save.actions[2].swing,
    );
    assert.deepEqual(
      await page.evaluate(() =>
        window.__kubb.counted.filter((n) => n.startsWith("action:hand_")),
      ),
      ["action:hand_lesson_done"],
    );
    await resume(page, baseball, "4.3.4", save.hashes);
  },
);

browserTest(
  "a guest learns once in Practice, reopens the lesson, and starts Kubb with the same hand",
  async (t) => {
    const page = await player(t, { ...VIEWPORTS.desktop, locale: "sv-SE" });
    await page.goto(site.base + "/practice/");
    await stage(page, "guided");
    await page.click("[data-test=hand-skip]");
    await stage(page, null);
    assert.deepEqual(
      await page.evaluate(() => {
        const { game: g, engines } = window.__kubb;
        return [
          g.engine.version,
          engines.live(),
          g.out.aim.marker.y,
          g.activeThrowLevel,
        ];
      }),
      ["4.3.4", ["4.3", "4.1", "3.3", "3.2"], 8, "easy"],
    );
    const counts = () =>
      page.evaluate(() =>
        window.__kubb.counted.filter((n) => n.startsWith("action:hand_")),
      );
    assert.deepEqual(await counts(), ["action:hand_lesson_skip"]);
    await stroke(page, "repeat");
    await page.waitForFunction(() => window.__kubb?.game.play?.rec?.result);
    assert.ok(
      (await counts()).includes("action:hand_started"),
      (await counts()).join(),
    );
    await page.reload();
    await stage(page, null);
    await page.goto(site.base + "/practice/?lesson=hand");
    await stage(page, "guided");
    await page.click("[data-test=hand-skip]");
    await stage(page, null);
    assert.deepEqual(await counts(), []);
    await page.goto(site.base + kubb);
    await aiming(page);
    assert.equal(
      await page.locator("[data-test=look-hint]").textContent(),
      "KASTA",
    );
    await stroke(page, "opening");
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem("kubb:soloMatch"))?.actions.some(
        (a) => a.type === "togo" && a.swing,
      ),
    );
    const save = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("kubb:soloMatch")),
    );
    assert.equal(save.engine, "4.3");
    await resume(page, kubb, "4.3.4", save.hashes);
  },
);

browserTest(
  "the lesson never opens by itself on a new pitch, nor for somebody who has played",
  async (t) => {
    // a signed-in player who never saw the lesson makes a pitch: the card, no lesson
    const page = await player(t, VIEWPORTS.desktop);
    await signIn(page, "Rowan");
    await page.goto(site.base + "/p/?make=1");
    await page.waitForSelector("[data-test=make-pitch-go]");
    assert.equal(
      await page.evaluate(() => window.__kubb?.game?.lesson ?? null),
      null,
    );
    // a device that has thrown, but never went through the lesson
    const thrown = await player(t, VIEWPORTS.desktop);
    await thrown.addInitScript(() =>
      localStorage.setItem("kubb:throwsMade", "5"),
    );
    await thrown.goto(site.base + "/practice/");
    await stage(thrown, null);
    // a new device, and an account with games: the account is asked
    const back = await player(t, VIEWPORTS.desktop);
    await signIn(back, "Alder");
    await back.route("**/api/account/home", async (route) => {
      const r = await route.fetch();
      const body = await r.json();
      body.games = { kubb: { games: [{ id: "g1" }], next: null } };
      await route.fulfill({ response: r, json: body });
    });
    await back.goto(site.base + "/practice/");
    await stage(back, null);
    assert.equal(
      await back.evaluate(() => localStorage.getItem("kubb:playedMatch")),
      "true",
    );
    // and an account with none, on a new device, learns first
    const fresh = await player(t, VIEWPORTS.desktop);
    await signIn(fresh, "Hazel");
    await fresh.goto(site.base + "/practice/");
    await stage(fresh, "guided");
  },
);

browserTest(
  "a 4.0 preview save stays on its own engine when the staged page resumes it",
  async (t) => {
    const page = await player(t, VIEWPORTS.desktop);
    await signIn(page, "Birch");
    const log = sample.log.slice(0, sample.save.after);
    const save = saveOf(
      {
        mode: "match",
        trail: {
          kind: "match",
          start: sample.start,
          actions: log.map((v) => v.a),
          hashes: log.map((v) => v.h),
          now: sample.save.snap,
        },
      },
      "4.0",
    );
    await page.goto(site.base + "/practice/?nohowto=1");
    await stage(page, null);
    await page.evaluate(
      (s) => localStorage.setItem("kubb:mode:baseball:game", JSON.stringify(s)),
      {
        ...save,
        rev: JSON.parse(sample.start).opts.variantRev,
        variant: "baseball",
        level: "beginner",
      },
    );
    await resume(page, baseball, "4.0.18", save.hashes);
  },
);

browserTest(
  "a Kubb save from 3.3 resumes on 3.3 without offering the hand lesson or modifying either throw preference",
  async (t) => {
    const page = await player(t, VIEWPORTS.desktop);
    await page.goto(site.base + "/practice/?nohowto=1");
    await stage(page, null);
    const { version, start } = await page.evaluate(
      async (setup) => {
        const old = await window.__kubb.engines.loadEngine("3.3");
        old.newMatch(setup);
        return { version: old.version, start: old.snapshot() };
      },
      { seed: 7, first: "A", cpu: "B", start: sample.setup.start },
    );
    const save = saveOf(
      {
        mode: "match",
        trail: { kind: "match", start, actions: [], hashes: [], now: start },
      },
      "3.3",
    );
    await page.evaluate((s) => {
      localStorage.setItem("kubb:throw", JSON.stringify("hard"));
      localStorage.setItem("kubb:throw4", JSON.stringify("easy"));
      localStorage.setItem("kubb:soloMatch", JSON.stringify(s));
    }, save);
    await resume(page, kubb, version, []);
    assert.deepEqual(
      await page.evaluate(() => {
        const g = window.__kubb.game;
        return [
          g.throwLevel,
          g.throwHand,
          localStorage.getItem("kubb:handTaught"),
          JSON.parse(localStorage.getItem("kubb:throw4")),
        ];
      }),
      ["hard", true, null, "easy"],
    );
  },
);

async function seated(t, hostBuild, guestBuild) {
  const code = makePitchCode();
  async function join(build, options) {
    const p = await player(t, options, build);
    await played(p.context());
    await p.addInitScript(() => {
      localStorage.setItem("kubb:throw", JSON.stringify("hard"));
      localStorage.setItem("kubb:throw4", JSON.stringify("easy"));
    });
    await p.goto(
      build.base +
        "/p/" +
        code +
        "?nohowto=1&pitchserver=" +
        encodeURIComponent(local.url),
    );
    await p.waitForFunction(
      () => window.__kubb?.pitch?.room?.status === "open",
    );
    return p;
  }
  const host = await join(hostBuild, VIEWPORTS.desktop);
  const guest = await join(guestBuild, VIEWPORTS.portrait);
  await sit(host, "A");
  await sit(guest, "B");
  await host.waitForFunction(
    () => window.__kubb.pitch.room.doc.teams.B.length === 1,
  );
  return { host, guest, code };
}

async function checkThrows(page, expected) {
  await page.waitForFunction(
    () =>
      window.__kubb?.game.mode === "match" && !window.__kubb.game.engine.job,
  );
  const result = await page.evaluate(() => {
    const { game: g, pitch: p } = window.__kubb;
    const lineup = JSON.parse(g.engine.snapshot()).save.lineup;
    return {
      level: g.throwLevel,
      presence: p.room.me.throw,
      lobby: p.lobby.throwV,
      lineup: [lineup.A[0].throw, lineup.B[0].throw],
      prefs: ["throw", "throw4"].map((k) =>
        JSON.parse(localStorage.getItem("kubb:" + k)),
      ),
    };
  });
  assert.deepEqual(result, {
    level: expected,
    presence: expected,
    lobby: expected,
    lineup: [expected, expected],
    prefs: ["hard", "easy"],
  });
}

for (const role of ["host", "guest"])
  browserTest(
    `a staged ${role} announces the older throw level before the first mixed lineup`,
    async (t) => {
      const { host, guest } = await seated(
        t,
        role === "host" ? site : old,
        role === "host" ? old : site,
      );
      await host.click("[data-test=lobby-start]");
      for (const p of [host, guest]) await checkThrows(p, "hard");
    },
  );

browserTest(
  "a 3.3 observer gets the update notice while 4.1 players keep throwing",
  async (t) => {
    const { host, guest, code } = await seated(t, site, site);
    const ctx = await old.browser.newContext({
      ...VIEWPORTS.desktop,
      locale: "de-DE",
    });
    await played(ctx);
    const watcher = await ctx.newPage();
    const errors = [];
    watcher.on("pageerror", (e) => errors.push(e.message));
    await watcher.goto(
      old.base +
        "/p/" +
        code +
        "?observe=1&nohowto=1&pitchserver=" +
        encodeURIComponent(local.url),
    );
    await watcher.waitForFunction(
      () => window.__kubb?.pitch?.room?.status === "open",
    );
    await host.click("[data-test=lobby-start]");
    const notice = watcher.locator("[data-test=engine-differs]");
    await notice.waitFor();
    assert.match(await notice.innerText(), /neuere Version/);
    assert.equal(await notice.locator("button").count(), 2);
    assert.equal(
      await notice.getByRole("button", { name: "NEU LADEN" }).count(),
      1,
    );
    assert.equal(
      await notice.getByRole("button", { name: "ZUSCHAUEN" }).count(),
      0,
    );
    for (const p of [host, guest]) await checkThrows(p, "easy");
    await aiming(host);
    await Promise.all([host, guest].map((p) => stroke(p, "opening")));
    for (const p of [host, guest, watcher])
      await p.waitForFunction(() => window.__kubb.pitch.state().docSeq === 2);
    await watcher.evaluate(() => window.__kubb.pitch.room.resync());
    await guest.reload();
    await guest.waitForFunction(
      () => window.__kubb?.pitch?.state().local.seq === 2,
    );
    const hashes = await Promise.all(
      [host, guest].map((p) =>
        p.evaluate(() => {
          const s = window.__kubb.pitch.state();
          return [s.engine, s.hash, s.docHash];
        }),
      ),
    );
    assert.deepEqual(hashes[0], hashes[1]);
    assert.equal(hashes[0][0], "4.3.4");
    assert.ok(hashes[0][1] && hashes[0][1] === hashes[0][2]);
    assert.deepEqual(
      await watcher.evaluate(() => {
        const s = window.__kubb.pitch.state();
        return [s.observe, s.hash, s.queued, s.mayAct, s.local.seq];
      }),
      [true, null, 0, false, 0],
    );
    assert.ok(await notice.isVisible());
    assert.deepEqual(errors, []);
  },
);

// The same browser participant that can play with the development native builds.
// Only local API sessions. Each seat, including the observer, has its own context.
async function participant(t, name, locale) {
  const signup = await site.browser.newContext();
  const peer = baseballPeer(site);
  t.after(peer.close);
  try {
    await signIn(await signup.newPage(), name);
    const { value } = (await signup.cookies()).find(
      (c) => c.name === "tw_session",
    );
    return (op, options) =>
      peer.command({
        op,
        apiUrl: local.apiUrl,
        pitchUrl: local.url,
        cookie: "tw_session=" + value,
        locale,
        ...options,
      });
  } finally {
    await signup.close();
  }
}

browserTest(
  "Baseball Kubb shares a lag thrown together, a choice, hand, reconnect, result, replay and rematch with a watcher",
  async (t) => {
    const host = await participant(t, "Oak", "en");
    const guest = await participant(t, "Rowan", "sv");
    const watch = await participant(t, "Willow", "de");
    await assert.rejects(
      host("host", { pitchUrl: "ws://example.test:8797" }),
      /only against servers on this machine/,
    );
    await assert.rejects(
      host("host", { apiUrl: "http://example.test:8797/api" }),
      /only against servers on this machine/,
    );
    await host("host", { innings: 6 });
    assert.equal((await host("state")).innings, 6);
    await host("close");
    const { code, invite } = await host("host", { innings: 9 });
    assert.equal(invite, "/p/" + code + "?variant=baseball");
    await guest("join", { code });
    const guestPage = site.browser.contexts().at(-1).pages()[0];
    // The mode hint can go missing from a copied link. A watcher must still enter
    // this pitch as an observer, never a third player or a Kubb replay.
    await watch("watch", { code, bare: true });
    const peers = [host, guest, watch];
    const synced = async (expected) => {
      let views;
      for (let i = 0; i < 200; i++) {
        views = await Promise.all(peers.map((p) => p("state")));
        const { hash, seq, n } = views[0];
        if (
          hash &&
          views.every(
            (v) =>
              v.hash === hash &&
              v.seq === seq &&
              v.n === n &&
              v.innings === 9 &&
              v.engine === "4.3.4",
          ) &&
          expected(views)
        ) {
          const spectator = views[2];
          assert.ok(spectator.observe && !spectator.side && !spectator.mayAct);
          return views;
        }
        await delay(50);
      }
      assert.fail("Peers did not converge: " + JSON.stringify(views));
    };
    const lag = (n) =>
      synced(
        (v) =>
          v[0].n === n &&
          v.every((s) => s.kind === "togo") &&
          v[0].mayAct &&
          v[1].mayAct,
      );
    const seated = await lag(1);
    assert.deepEqual(
      seated.map((s) => s.language),
      ["en", "sv", "de"],
    );
    assert.deepEqual(
      seated.slice(0, 2).map((s) => s.side),
      ["A", "B"],
    );
    await assert.rejects(watch("throw"), /No player seat/);
    await host("throw");
    // (it leaves the page a moment after the release)
    const held = () =>
      (local.pitch(code).match.togo?.held ?? []).map((x) => x.a.side);
    for (let i = 0; i < 100 && !held().length; i++) await delay(20);
    assert.deepEqual(held(), ["A"]);
    // Reload with the baton in and the other side's still to come. The pitch has it, and
    // the guest, who lets the swing go by, misses.
    await host("reconnect");
    const acting = async (kind) => {
      const v = await synced(
        (v) => v.every((s) => s.kind === kind) && v.some((s) => s.mayAct),
      );
      return peers[v.findIndex((s) => s.mayAct)];
    };
    const winnerOfLag = await acting("variant");
    assert.equal(winnerOfLag, host);
    await winnerOfLag("choose");
    assert.equal(await acting("throw"), winnerOfLag);
    await winnerOfLag("throw");
    await synced((v) => v[0].seq === 4 && v.some((s) => s.mayAct));
    // coming back does not play the last throw's moment again, nor hold the next one up
    await guest("reconnect");
    await synced((v) => v[0].seq === 4 && v.some((s) => s.mayAct));
    assert.deepEqual(
      await guestPage.evaluate(() => {
        const g = window.__kubb.game;
        return [g.need.variant.events.length > 0, g.modeHost.turn ?? 0];
      }),
      [true, 0],
    );
    const batter = await acting("throw");
    await batter("resign");
    const ended = await synced((v) => v.every((s) => s.kind === "over"));
    const winner = batter === host ? "B" : "A";
    assert.ok(ended.every((s) => s.winner === winner));
    // The final frame can reach all browsers before the server has
    // queued its verification. Wait for this result, not just an empty queue.
    let kept;
    for (let i = 0; i < 100; i++) {
      await local.verified();
      kept = await local.api.store.getGame(code, 1);
      if (kept?.checked) break;
      await delay(50);
    }
    assert.equal(kept?.variant, "baseball");
    assert.equal(kept.checked?.ok, true);
    const url = local.apiUrl + "/replay?pitch=" + code + "&n=1";
    const kubb = await (await fetch(url)).json();
    assert.equal(kubb.replay, null);
    const { variant, replay } = await (
      await fetch(url + "&variant=baseball")
    ).json();
    assert.equal(variant, "baseball");
    assert.equal(replay.hash, ended[0].hash);
    assert.equal(replay.version, "4.3.4");
    assert.equal(replay.setup.variantOptions.innings, 9);
    assert.equal(replay.setup.togoTogether, true);
    assert.deepEqual(
      replay.log.map((e) => e.a.type),
      ["togo", "togoMiss", "variant", "throw", "resign"],
    );
    assert.ok(replay.log[3].a.swing.back > 0);
    await guest("rematch");
    const next = await lag(2);
    assert.equal(next[0].seq, 0);
  },
);

browserTest(
  "4.0 shows new guests Kubb first, recognizes an upgrade and enforces public changes at setup",
  async (t) => {
    const p = await player(t, { ...VIEWPORTS.portrait, locale: "de-DE" });
    let settings = {
      engine: "4.1",
      public: ["baseball", "speed", "power"],
      beta: ["power"],
      disabled: [],
    };
    await modesAnswer(p, () => settings);
    const home = site.base + "/play/?social=accounts";
    await p.goto(home);
    await p.waitForFunction(() => !!localStorage.getItem("kubb:publicModes"));
    // new here: Kubb is the one picked, and the others are locked
    const now = p.locator("[data-test=mode-now]");
    assert.equal(await now.getAttribute("data-mode"), "kubb");
    await p.click("[data-test=modes-next]");
    assert.match(
      await p.locator("[data-test=mode-locked-line]").innerText(),
      /Beende eine Partie Kubb/,
    );
    assert.equal(await p.locator("[data-test=mode-play]").count(), 0);
    await p.evaluate(() => {
      localStorage.setItem("kubb:throwsMade", "2");
      localStorage.setItem("kubb:handTaught", "true");
    });
    await p.reload();
    await p.click("[data-test=modes-next]");
    assert.equal(
      await p.locator("[data-test=mode-now]").getAttribute("data-mode"),
      "baseball",
    );
    assert.equal(await p.locator(".lk-mode-tag").count(), 0);
    await p.click("[data-test=modes-next]");
    assert.equal(
      await p.locator("[data-test=mode-now]").getAttribute("data-mode"),
      "power",
    );
    assert.equal(
      (await p.locator(".lk-mode-tag").innerText()).toLowerCase(),
      "vorschau",
    );
    await p.click("[data-test=mode-play]");
    const setup = p.locator("[data-test=mode-setup]");
    await setup.waitFor();
    assert.match((await setup.innerText()).toLowerCase(), /vorschau/);
    assert.match(await setup.innerText(), /ändern/);
    settings = { ...settings, disabled: ["power"] };
    await p.click("[data-test=setup-go]");
    await p.waitForSelector("[data-test=mode-disabled]");
    assert.equal(
      await p.evaluate(() => localStorage.getItem("kubb:mode:power:game")),
      null,
    );
    settings = { ...settings, disabled: [] };
    await p.goto(site.base + baseball);
    await p.click("[data-test=setup-go]");
    await aiming(p);
    // The first aim is visible before the browser grants the match lock.
    // Wait for that first save before testing its owner and resuming it.
    await p.waitForFunction(
      () => !!localStorage.getItem("kubb:mode:baseball:game"),
    );
    const kept = () =>
      p.evaluate(() =>
        JSON.parse(localStorage.getItem("kubb:mode:baseball:game")),
      );
    const before = await kept();
    assert.equal(before.engine, "4.3");
    assert.equal(before.owner, null, "no reward account for a guest game");
    settings = { ...settings, disabled: ["baseball"] };
    await p.goto(site.base + baseball + "&resume=1");
    await aiming(p);
    assert.equal((await kept()).id, before.id, "an active game can finish");
    await p.goto(home);
    await p.waitForSelector("[data-test=modes-next]");
    await p.click("[data-test=mode-now]");
    await p.click("[data-test=modes-all] [data-mode=baseball]");
    assert.match(
      await p.locator("[data-test=mode-play]").getAttribute("href"),
      /resume=1/,
    );
    assert.equal(await p.locator("[data-test=mode-friend]").count(), 0);
    assert.equal(await p.locator("[data-test=mode-level]").count(), 0);
    await p.click("[data-test=mode-play]");
    await aiming(p);
    assert.equal((await kept()).id, before.id);
  },
);

browserTest(
  "a guest starts every mode from Home with no word from the server, and Play a friend opens for them too",
  async (t) => {
    const p = await player(t, VIEWPORTS.portrait);
    await played(p.context());
    await p.addInitScript(() =>
      localStorage.setItem("kubb:handTaught", "true"),
    );
    // as a server from before `GET /modes`
    for (const call of ["modes", "account/home"])
      await p.route(`**/api/${call}`, (r) =>
        r.fulfill({ status: 404, json: { error: "not-found" } }),
      );
    for (const mode of ["baseball", "power", "speed"]) {
      await p.goto(site.base + "/play/?social=accounts");
      await p.click("[data-test=mode-now]");
      await p.click(`[data-test=modes-all] [data-mode=${mode}]`);
      const friend = await p
        .locator("[data-test=mode-friend]")
        .getAttribute("href");
      await p.click("[data-test=mode-play]");
      const go = p.locator(
        "[data-test=setup-go], [data-test=game-kingrace], .mode-setup button",
      );
      await go.first().waitFor({ timeout: 30000 });
      assert.equal(await p.locator("[data-test^=mode-signed]").count(), 0);
      await p.goto(new URL(friend, site.base).href);
      // (this page has no pitch server: the way in is what is looked at)
      await p.waitForFunction(() => !!window.__kubb?.pitch, null, {
        timeout: 30000,
      });
      assert.equal(await p.locator("[data-test^=mode-signed]").count(), 0);
    }
  },
);

browserTest(
  "a brand-new player has the modes locked on Home but any mode by its link; games on the account bring the modes to a new device",
  async (t) => {
    const p = await player(t, VIEWPORTS.portrait);
    const home = site.base + "/play/?social=accounts";
    const next = p.locator("[data-test=modes-next]");
    const locked = p.locator("[data-test=mode-locked]");
    await p.goto(home);
    await next.click();
    await locked.waitFor();
    await p.goto(site.base + baseball + "&nohowto=1");
    await p.waitForSelector("[data-test=setup-go]", { timeout: 30000 });
    // signed in with no game anywhere: still new
    await signIn(p, "Newdevice");
    let games = [];
    await homeAnswer(p, (json) => {
      json.games.kubb = { games, next: null };
    });
    const asked = p.waitForResponse("**/api/account/home");
    await p.goto(home);
    await asked;
    await p.waitForTimeout(500);
    await next.click();
    assert.equal(await locked.count(), 1);
    games = [{ n: 1 }];
    await p.goto(home);
    // (opened by the account's answer, whether or not it is being looked at by then)
    await next.click();
    await p.waitForSelector("[data-test=mode-play]", { timeout: 15000 });
    assert.equal(await locked.count(), 0);
  },
);

browserTest(
  "installed Home launches an offline guest Power game and keeps it on the device",
  async (t) => {
    const p = await player(t, { ...VIEWPORTS.portrait, locale: "sv-SE" });
    const ctx = p.context();
    await played(ctx);
    await ctx.addInitScript(() => {
      localStorage.setItem("kubb:testSw", '"on"');
      localStorage.setItem("kubb:handTaught", "true");
    });
    await p.goto(site.base + "/play/?social=accounts");
    await p.waitForFunction(
      () =>
        !!navigator.serviceWorker.controller &&
        !!localStorage.getItem("kubb:publicModes"),
    );
    await ctx.setOffline(true);
    await p.reload();
    await p.click("[data-test=modes-next]");
    assert.equal(
      await p.locator("[data-test=mode-now]").getAttribute("data-mode"),
      "baseball",
      "offline too, every mode is there",
    );
    await p.click("[data-test=modes-next]");
    assert.equal(
      await p.locator("[data-test=mode-now]").getAttribute("data-mode"),
      "power",
    );
    await p.click("[data-test=mode-play]");
    await p.click("[data-test=setup-go]");
    await aiming(p);
    await stroke(p, "opening");
    await p.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem("kubb:mode:power:game"))?.actions
          .length,
    );
    const save = await p.evaluate(() =>
      JSON.parse(localStorage.getItem("kubb:mode:power:game")),
    );
    assert.equal(save.owner, null);
    assert.equal(save.actions[0].type, "throw");
    assert.ok(save.actions[0].swing);
    assert.equal(save.engine, "4.3");
    await p.reload();
    await p.waitForSelector("[data-test=mode-resume]");
    assert.equal(
      await p.evaluate(
        () => JSON.parse(localStorage.getItem("kubb:mode:power:game")).id,
      ),
      save.id,
    );
  },
);

browserTest(
  "a friend's first opening throw is their own, with the maker away and before the controller's next tick",
  async (t) => {
    const q = `variant=baseball&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
    const a = await player(t, VIEWPORTS.portrait);
    await signIn(a, "Seatmaker");
    await a.goto(site.base + `/p/?make=1&${q}`);
    await makePitch(a);
    const code = await (
      await a.waitForFunction(() => {
        const p = window.__kubb?.pitch;
        return (
          p?.room?.doc?.teams?.A?.length === 1 &&
          !p.room.pending.length &&
          p.record?.code
        );
      })
    ).jsonValue();
    await a.close();
    local.pitch(code).hostAway -= 60_000; // the friend is the host by now

    const b = await player(t, VIEWPORTS.portrait);
    await played(b.context());
    // the controller's clock stands from the moment the opening throw is there
    await b.addInitScript(() => {
      const every = window.setInterval;
      window.setInterval = (fn, ms, ...rest) =>
        every(
          (...x) => {
            const k = window.__kubb;
            const togo =
              k?.pitch?.mode === "match" && k.game?.need?.kind === "togo";
            if (ms !== 200 || !togo) fn(...x);
          },
          ms,
          ...rest,
        );
    });
    await signIn(b, "Seatfriend");
    await b.goto(site.base + `/p/${code}?${q}`);
    await play(b, 1);
    await b.waitForFunction(() => {
      const k = window.__kubb;
      return k?.pitch?.mode === "match" && k.game.need?.kind === "togo";
    });
    const seen = await b.evaluate(() => {
      const { game, pitch } = window.__kubb;
      return {
        host: pitch.room.host === pitch.you,
        mine: pitch.sideHere(),
        throws: game.need.side,
        control: pitch.control.togo,
        phase: game.phase,
      };
    });
    assert.deepEqual(seen, {
      host: true,
      mine: "B",
      throws: "B",
      control: ["B"],
      phase: "aim",
    });
  },
);

// A connection that drops one of the new version's files.
const drop = async (page, file) => {
  const heal = () => page.unroute(file);
  await page.route(file, (r) => r.abort());
  return heal;
};

browserTest(
  "a kept match stays kept when its engine does not load, and goes on after a reload",
  async (t) => {
    const p = await player(t, {
      ...VIEWPORTS.portrait,
      serviceWorkers: "block",
    });
    await p.goto(site.base + "/practice/?nohowto=1");
    await p.waitForFunction(() => window.__kubb?.game.mode === "practice");
    const start = await p.evaluate(
      async (setup) => {
        const old = await window.__kubb.engines.loadEngine("3.3");
        old.newMatch(setup);
        return old.snapshot();
      },
      { seed: 7, first: "A", cpu: "B", start: sample.setup.start },
    );
    const save = saveOf(
      {
        mode: "match",
        trail: { kind: "match", start, actions: [], hashes: [], now: start },
      },
      "3.3",
    );
    await p.evaluate(
      (s) => localStorage.setItem("kubb:soloMatch", JSON.stringify(s)),
      save,
    );
    const heal = await drop(p, /lua-sources-3\.3-/);
    await p.goto(site.base + kubb);
    await p.click("[data-test=resume-go]");
    const card = p.locator("[data-test=error]");
    await card.waitFor();
    assert.equal(
      await card.locator("h2").textContent(),
      "The pitch did not load",
    );
    const kept = () =>
      p.evaluate(() => JSON.parse(localStorage.getItem("kubb:soloMatch"))?.id);
    assert.equal(await kept(), save.id);
    await heal();
    await card.locator("button").first().click();
    await p.click("[data-test=resume-go]");
    await p.waitForFunction(() => window.__kubb?.game.trail?.kind === "match");
    assert.equal(await kept(), save.id);
    assert.match(
      await p.evaluate(() => window.__kubb.game.engine.version),
      /^3\.3\./,
    );
  },
);

browserTest(
  "a shared match whose engine does not load says so, and is played after a reload",
  async (t) => {
    const { host, guest } = await seated(t, old, site);
    await host.click("[data-test=lobby-start]");
    await guest.waitForFunction(() => window.__kubb.pitch.mode === "match");
    const ctx = guest.context();
    await ctx.route(/lua-sources-3\.3-/, (r) => r.abort());
    await guest.reload();
    await guest.waitForFunction(
      () => window.__kubb?.pitch?.refused?.why === "load",
      null,
      { timeout: 20000 },
    );
    await guest.getByText("Could not load the match").waitFor();
    assert.deepEqual(
      await guest.evaluate(() => {
        const { game } = window.__kubb;
        return [game.mayAct(), game.localSide ?? null];
      }),
      [false, null],
    );
    await ctx.unroute(/lua-sources-3\.3-/);
    await guest.getByRole("button", { name: /^RELOAD/ }).click();
    await guest.waitForFunction(
      () =>
        window.__kubb?.pitch?.mode === "match" &&
        window.__kubb.game.localSide === "B" &&
        window.__kubb.game.engine.version.startsWith("3.3."),
    );
  },
);

browserTest(
  "a match on the older engine is waited for quietly when a page comes back to it",
  async (t) => {
    const { host, guest } = await seated(t, old, site);
    await host.click("[data-test=lobby-start]");
    await guest.waitForFunction(() => window.__kubb.pitch.mode === "match");
    // something to make again, which takes the engine more than one slice
    await host.waitForFunction(
      () => window.__kubb.game.phase === "aim" && window.__kubb.game.mayAct(),
    );
    const { plan } = await state(host);
    await swing(
      host,
      sweep({
        back: (plan.powerLo + plan.powerHi) / 2,
        stop: plan.release,
        backDps: 900,
        flickDps: 3600,
      }),
    );
    await guest.waitForFunction(() => window.__kubb.pitch.local.seq >= 1);
    const said = [];
    guest.on("console", (m) => said.push(m.text()));
    // the pitch's log, which the match is made again from, a while after its state
    let held = 0;
    await guest.context().routeWebSocket(/\/ws/, (ws) => {
      const server = ws.connectToServer();
      server.onMessage((m) => {
        if (JSON.parse(m).t !== "log") return ws.send(m);
        held++;
        setTimeout(() => ws.send(m), 1500);
      });
    });
    await guest.reload();
    await guest.waitForFunction(
      () => window.__kubb?.pitch?.state().rebuildWait === true,
    );
    assert.equal(
      await guest.evaluate(() => window.__kubb.game.mayAct()),
      false,
    );
    await guest.waitForFunction(
      () =>
        window.__kubb.pitch.state().rebuildWait === false &&
        window.__kubb.game.mode === "match" &&
        window.__kubb.game.need?.kind === "throw",
    );
    assert.ok(held > 0);
    assert.deepEqual(
      said.filter((s) => s.includes("no session")),
      [],
    );
    assert.equal(await guest.locator("[data-test=error]").count(), 0);
    assert.match(
      await guest.evaluate(() => window.__kubb.game.engine.version),
      /^3\.3\./,
    );
  },
);

browserTest(
  "a page whose script or stylesheet does not come offers a reload or asks again",
  async (t) => {
    const p = await player(t, {
      ...VIEWPORTS.portrait,
      serviceWorkers: "block",
    });
    const heal = await drop(p, /assets\/main-/);
    await p.goto(site.base + "/practice/?nohowto=1");
    const card = p.locator("[data-test=loading]");
    await card.locator("button").waitFor();
    assert.match(await card.innerText(), /The pitch did not load/);
    await heal();
    let asked = 0;
    await p.route(/assets\/game-.*\.css/, (r) =>
      ++asked === 1 ? r.abort() : r.continue(),
    );
    await card.locator("button").click();
    await p.waitForFunction(() => window.__kubb?.game.mode === "practice");
    await p.waitForFunction(
      () => getComputedStyle(document.body).margin === "0px",
    );
    assert.equal(asked, 2);
  },
);
