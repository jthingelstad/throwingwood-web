// A shared mode's game played over days, in real browsers against the pitch server and api
// run on this machine (PROTOCOL.md section 4e): the maker opens it on another device before
// the friend has come, and a player who never comes back.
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
    "# tests/game/days-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const AFTER_MS = 6000;
let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    modes: ["baseball"],
    options: { limits: { claimAfterMs: AFTER_MS, laneAwayMs: 1500 } },
  });
  site = await serve({ stage4: true, togo: true, api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function player(name, email) {
  const ctx = await site.browser.newContext({ ...VIEWPORTS.portrait });
  await played(ctx);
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

const q = () =>
  `variant=baseball&nohowto=1&social=accounts&pitchserver=${encodeURIComponent(local.url)}`;
async function made(page) {
  await page.goto(site.base + `/p/?make=1&${q()}`);
  await makePitch(page);
  const code = await page.waitForFunction(
    () => window.__kubb?.pitch?.record?.code,
    null,
    { timeout: 30000 },
  );
  await page.waitForFunction(
    () => {
      const room = window.__kubb?.pitch?.room;
      return room?.doc?.teams?.A?.length === 1 && !room.pending?.length;
    },
    null,
    { timeout: 30000 },
  );
  return code.jsonValue();
}
const matched = (page) =>
  page.waitForFunction(
    () => window.__kubb?.pitch?.state().mode === "match",
    null,
    { timeout: 30000 },
  );

browserTest(
  "the maker on another device before the friend comes: one place, and no game yet",
  async (t) => {
    const a = await player("Ada Birch", "ada@example.test");
    const b = await player("Bo Ash", "bo@example.test");
    const laptop = await site.browser.newContext(VIEWPORTS.portrait);
    for (const ctx of [a.ctx, b.ctx, laptop]) t.after(() => ctx.close());
    const code = await made(a.page);
    const link = site.base + `/p/${code}?${q()}`;
    await a.page.close();
    await laptop.addCookies(await a.ctx.cookies());
    const page = await laptop.newPage();
    await page.goto(link);
    await page.waitForFunction(
      () => window.__kubb?.pitch?.room?.status === "open",
      null,
      { timeout: 30000 },
    );
    await page.waitForTimeout(1500);
    assert.deepEqual(
      await page.evaluate(() => {
        const { room, you } = window.__kubb.pitch;
        const { teams, started } = room.doc;
        return [teams.A[0] === you, teams.B.length, !!started];
      }),
      [true, 0, false],
    );
    // the friend comes, and the game is between the two of them
    await b.page.goto(link);
    await play(page);
    for (const p of [page, b.page]) await matched(p);
    assert.deepEqual(
      await b.page.evaluate(() => {
        const { game, pitch } = window.__kubb;
        const { A, B } = pitch.room.doc.teams;
        const cpu = Object.values(game.need.throwers ?? {}).some((x) => x?.cpu);
        return [A.length, B[0] === pitch.you, cpu];
      }),
      [1, true, false],
    );
  },
);

// this side's throw to go: the count starts the swing, and the hand stops it in time. A
// busy machine can be too late, which is a miss: both go again, as they would for a player.
async function throwToGo(page) {
  await page.waitForFunction(
    () => {
      const g = window.__kubb?.game;
      if (!g?.need || g.need.kind === "over") return false;
      if (g.need.kind !== "togo") return true;
      const t = g.out?.dial?.timing;
      const s = g.timedSwing;
      if (!s || !t) return false;
      const now = performance.now() / 1000;
      const at =
        s.phase === "descent"
          ? s.t0 + t.back / t.descent
          : s.swingAt + (s.back + t.stop) / s.sweep;
      if (now >= at) g.throwButton(now, 0);
      return false;
    },
    null,
    { timeout: 60000 },
  );
}

browserTest(
  "a player who never comes back: the throw to go goes on without them, and the other ends the game after the week",
  async (t) => {
    const a = await player("Cy Birch", "cy@example.test");
    const b = await player("Di Ash", "di@example.test");
    for (const { ctx } of [a, b]) t.after(() => ctx.close());
    const code = await made(a.page);
    const link = site.base + `/p/${code}?${q()}`;
    await b.page.goto(link);
    await play(a.page);
    for (const { page } of [a, b]) await matched(page);
    const side = await b.page.evaluate(
      () => window.__kubb.pitch.state().playing,
    );
    await b.page.close();
    // the count waits a while for them, then it is a miss
    await throwToGo(a.page);
    await a.page
      .locator("[data-test=bat-last]")
      .click({ timeout: AFTER_MS + 40000 });
    await a.page.waitForFunction(
      (side) => {
        const { game, pitch } = window.__kubb;
        return (
          game.need?.kind === "throw" &&
          game.need.side === side &&
          !pitch.room.pending.length
        );
      },
      side,
      { timeout: 20000 },
    );
    const acts = local.pitch(code).match.acts;
    assert.ok(
      acts.some((r) => r.a.type === "togoMiss" && r.a.side === side && r.srv),
      "the pitch counted the absent side's miss",
    );
    assert.equal(acts.at(-1).a.type, "variant", "and the other chose");
    await a.page.goto(link);
    const asked = a.page.locator("[data-test=mode-long]");
    await asked.waitFor({ timeout: AFTER_MS + 30000 });
    assert.match(await asked.innerText(), /Di Ash/);
    await a.page.getByRole("button", { name: "END THE GAME" }).click();
    const end = () => {
      const g = window.__kubb?.game;
      if (g?.need?.kind !== "over" || window.__kubb.pitch.room.pending.length)
        return null;
      const { winner, how } = JSON.parse(g.engine.snapshot()).save.game;
      return { winner, how, lost: !!window.__kubb.pitch.outOfStep };
    };
    const ended = async (page) =>
      (await page.waitForFunction(end, null, { timeout: 20000 })).jsonValue();
    const won = {
      winner: side === "A" ? "B" : "A",
      how: "resigned",
      lost: false,
    };
    assert.deepEqual(await ended(a.page), won);
    assert.equal(local.pitch(code).match.over, true);
    // whoever comes back finds the end, and nothing out of step
    const back = await b.ctx.newPage();
    await back.goto(link);
    assert.deepEqual(await ended(back), won);
    assert.deepEqual([a.errors, b.errors], [[], []]);
  },
);
