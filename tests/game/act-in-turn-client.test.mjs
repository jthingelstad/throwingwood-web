// A player with others' moves still to be played on their screen (they came back after
// some were made, or a throw is still being watched) makes none of their own on that
// older state: sent as the move after those, it put the match out of step for everybody,
// for good. A resignation waits for them and then goes in. In real browsers and, for the
// rules themselves, on the classes. Skipped with a notice when Playwright's Chromium is
// not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  serve,
  sweep,
  swing,
  VIEWPORTS,
  played,
  signedOutAsk,
  sit,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { makePitchCode } from "../../src/net/pitch-client.ts";
import { Pitch } from "../../src/net/pitch.ts";
import { Game } from "../../src/game/game.ts";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/act-in-turn-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env, rooms;
before(async () => {
  if (!available) return;
  rooms = await startPitchServer();
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
  if (rooms) await rooms.close();
});

async function join(code, name, query = "") {
  const ctx = await env.browser.newContext(VIEWPORTS.desktop);
  await played(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !signedOutAsk(m)) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(
    `${env.base}/p/${code}?nohowto=1&pitchserver=${encodeURIComponent(rooms.url)}&api=${encodeURIComponent(rooms.apiUrl)}${query}`,
  );
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  if (name) {
    await page.waitForSelector("[data-test=lobby]");
    await page.evaluate((n) => window.__kubb.game.setPlayerName(n), name);
  }
  await waitFor(page, () => window.__kubb.pitch?.state().status === "open");
  return page;
}

const waitFor = (page, fn, arg, ms = 20000) =>
  page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

const inMatch = (n) => {
  const s = window.__kubb.pitch.state();
  return s.mode === "match" && s.local.n === n;
};

test("a player acts only once others' moves are played", () => {
  const game = Object.create(Game.prototype);
  Object.assign(game, { mode: "match", modeHost: null, resignNext: null });
  game.seat = { sides: ["A"], cpu: false, mayAct: () => true };
  const need = { kind: "raise", side: "A", local: true };
  let waiting = 2;
  game.backlogOf = () => waiting;
  assert.equal(game.mayAct(need), false);
  waiting = 0;
  assert.equal(game.mayAct(need), true);
  // a race's lanes do not wait for each other
  waiting = 2;
  game.modeHost = { pace: "race" };
  assert.equal(game.mayAct(need), true);
});

test("a resignation made while others' moves are played keeps its `now`", () => {
  const sent = [];
  const game = Object.create(Game.prototype);
  let waiting = 1;
  Object.assign(game, {
    mode: "match",
    phase: "play",
    resignNext: null,
    behind: () => waiting > 0,
    stamp: () => null,
    emit: (a) => sent.push(a),
    resignationWaits: () => false,
    engine: { need: () => ({ kind: "throw" }), apply: () => ({ ok: true }) },
  });
  game.resign("A", { now: true });
  assert.deepEqual(sent, []);
  waiting = 0;
  game.caughtUp();
  assert.deepEqual(sent, [{ type: "resign", side: "A", now: true }]);
});

test("a move made on a state others have gone on from is never sent", () => {
  const pitch = Object.create(Pitch.prototype);
  const did = [];
  Object.assign(pitch, {
    mode: "match",
    log: [],
    local: { n: 1, seq: 8 },
    queue: [{ seq: 8 }],
    game: { racing: false },
    room: { act: () => did.push("act"), resync: () => did.push("resync") },
  });
  pitch.onAction({ type: "raise", kubb: "a3" }, "snap", "hash");
  assert.deepEqual(did, ["resync"]);
  assert.equal(pitch.local.seq, 8);
  // nor is what follows it here (a throw being worked out), until the match is taken
  // again; and it is, though the head's number and hash are this page's
  pitch.onAction({ type: "throw" }, "snap", "hash");
  assert.deepEqual(did, ["resync"]);
  Object.assign(pitch, {
    ownAhead: () => [],
    trusted: () => false,
    adoptMatch: () => did.push("taken"),
    retryTogo() {},
    retryRace() {},
    onMembers() {},
  });
  pitch.game.engine = { hash: () => ({ hash: "h8" }) };
  const state = {
    doc: { started: true, match: { n: 1 } },
    match: { full: true, n: 1, seq: 8, h: "h8", snap: "snap" },
  };
  pitch.onState(state);
  assert.deepEqual(did, ["resync", "taken"]);
  pitch.onState(state);
  assert.deepEqual(did, ["resync", "taken"], "once");
  assert.equal(pitch.refusedWait, false);
});

const need = (page) =>
  page.evaluate(() => {
    const g = window.__kubb.game;
    return { kind: g.need?.kind, side: g.need?.side, phase: g.phase };
  });

async function throwOnce(page) {
  await waitFor(
    page,
    () =>
      window.__kubb.game.phase === "aim" &&
      window.__kubb.game.mayAct() &&
      window.__kubb.game.out?.aim?.plan,
  );
  const p = await page.evaluate(() => window.__kubb.game.out.aim.plan);
  await swing(
    page,
    sweep({
      back: (p.powerLo + p.powerHi) / 2,
      stop: p.release,
      backDps: 900,
      flickDps: 3600,
    }),
  );
}

browserTest(
  "RESIGN while the other side's throws wait to be shown: after them, and in step",
  async () => {
    const code = makePitchCode();
    const host = await join(code, "Happy Hazel");
    const guest = await join(code, "Gentle Ginkgo");
    const pages = [host, guest];
    try {
      await sit(host, "A");
      await sit(guest, "B");
      await waitFor(
        host,
        () => window.__kubb.pitch.room.doc?.teams?.B?.length === 1,
      );
      await host.click("[data-test=lobby-start]");
      for (const p of pages) await waitFor(p, inMatch, 1);
      await waitFor(host, () => window.__kubb.game.need?.kind === "throw");
      const { side } = await need(host);
      const [thrower, other] = side === "A" ? [host, guest] : [guest, host];
      // the other side's page is slow to show the first throw; the turn's second is made
      await other.evaluate(() => (window.__kubb.game.timeScale = 0.02));
      await thrower.evaluate(() => (window.__kubb.game.timeScale = 8));
      await throwOnce(thrower);
      await waitFor(other, () => window.__kubb.game.phase === "play");
      await throwOnce(thrower);
      await waitFor(other, () => window.__kubb.pitch.state().queued === 1);
      await other.click("[data-test=menu]");
      await other.click("[data-test=menu-resign]");
      await other.click("[data-test=resign-yes]");
      assert.equal((await need(other)).phase, "play", "nothing is cut short");
      await other.evaluate(() => (window.__kubb.game.timeScale = 8));
      for (const p of pages)
        await waitFor(p, () => window.__kubb.game.need?.kind === "over");
      const states = await Promise.all(
        pages.map((p) => p.evaluate(() => window.__kubb.pitch.state())),
      );
      for (const s of states) {
        assert.equal(s.outOfStep, null);
        assert.equal(s.hash, states[0].docHash);
        assert.equal(s.docSeq, 3, "two throws and the resignation");
      }
      for (const p of pages) assert.deepEqual(p.errors, []);
    } finally {
      for (const p of pages) await p.context().close();
    }
  },
);
