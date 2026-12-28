// A game of a mode whose other player has not thrown for a week (here a few seconds): the
// one who waits ends it as a win, in two real browsers against the pitch server and api run
// on this machine (src/modes/pitch.ts watchLong; PROTOCOL.md section 4e).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { makePitch, play, serve, VIEWPORTS, signedOutAsk } from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/long-wait-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

const AFTER_MS = 6000;
let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    modes: ["power"],
    options: { limits: { claimAfterMs: AFTER_MS } },
  });
  site = await serve({ api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function player(name, email) {
  const ctx = await site.browser.newContext({ ...VIEWPORTS.portrait });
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

const ready = (page) =>
  page.waitForFunction(
    () =>
      window.__kubb?.pitch?.state().mode === "match" &&
      window.__kubb.game.need?.kind === "throw",
    null,
    { timeout: 30000 },
  );
const ended = (page) =>
  page
    .waitForFunction(
      () => {
        const g = window.__kubb?.game;
        if (g?.need?.kind !== "over") return null;
        const { winner, how } = JSON.parse(g.engine.snapshot()).save.game;
        return { winner, how, lost: !!window.__kubb.pitch.outOfStep };
      },
      null,
      { timeout: 20000 },
    )
    .then((x) => x.jsonValue());

browserTest(
  "a week without a throw: the one who waits is asked, and ends the game as a win",
  async (t) => {
    const a = await player("Ada Birch", "ada@example.test");
    const b = await player("Bo Ash", "bo@example.test");
    t.after(() => a.ctx.close());
    t.after(() => b.ctx.close());
    const q = `variant=power&nohowto=1&social=accounts&pitchserver=${encodeURIComponent(local.url)}`;
    await a.page.goto(site.base + `/p/?make=1&${q}`);
    await makePitch(a.page);
    const code = await (
      await a.page.waitForFunction(
        () => window.__kubb?.pitch?.record?.code,
        null,
        { timeout: 30000 },
      )
    ).jsonValue();
    const link = site.base + `/p/${code}?${q}`;
    await b.page.goto(link);
    // a browser nobody has thrown in asks first, by the profile's name
    await b.page.click("[data-test=welcome-join]", { timeout: 30000 });
    await play(a.page);
    for (const { page } of [a, b]) await ready(page);
    // whose turn it is, and whether that is the first player's
    const { turn, first } = await a.page.evaluate(() => {
      const { pitch, game } = window.__kubb;
      const turn = game.need.side;
      return { turn, first: pitch.room.doc.teams[turn].includes(pitch.you) };
    });
    const [gone, waits] = first ? [a, b] : [b, a];
    const asked = (page) => page.locator("[data-test=mode-long]");

    // the one whose turn it is goes; the other comes back to the game
    await gone.page.close();
    await waits.page.goto(link);
    await ready(waits.page);
    assert.equal(await asked(waits.page).count(), 0);
    await asked(waits.page).waitFor({ timeout: AFTER_MS + 10000 });
    await waits.page.getByRole("button", { name: "END THE GAME" }).click();
    const end = {
      winner: turn === "A" ? "B" : "A",
      how: "resigned",
      lost: false,
    };
    assert.deepEqual(await ended(waits.page), end);
    // the pitch has it as the resignation of the one who went, who finds it so
    await waits.page.waitForFunction(
      () => !window.__kubb.pitch.room.pending.length,
    );
    const { match } = local.pitch(code);
    assert.equal(match.over, true);
    assert.equal(match.acts.at(-1).m, match.badge.seatIds[turn][0]);
    const back = await gone.ctx.newPage();
    await back.goto(link);
    assert.deepEqual(await ended(back), end);
    assert.deepEqual([a.errors, b.errors], [[], []]);
  },
);
