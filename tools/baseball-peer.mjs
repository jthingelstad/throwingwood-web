// One participant in the shared-pitch development run. Only a local coordinator,
// the local stand-in and a staged build served here. The cookie is the stand-in's.
// TW_SHARED_URL=http://127.0.0.1:<port>/web node tools/baseball-peer.mjs
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { PITCH_CODE } from "../src/net/pitch-client.js";
import {
  assertLocal,
  played,
  serve,
  VIEWPORTS,
} from "../tests/game/browser.mjs";

function loopback(address, protocol) {
  const u = new URL(address);
  assertLocal(address);
  if (
    u.hostname !== "127.0.0.1" ||
    u.protocol !== protocol ||
    !u.port ||
    u.username ||
    u.password ||
    u.search ||
    u.hash
  )
    throw new Error("Expected a loopback server with a port");
  return u;
}

// Runs in the game page. Skip only playback and announcements. Every throw still
// goes through the hand control, the engine, and the pitch's usual checked log.
function readState() {
  const { game: g, pitch: p } = window.__kubb;
  if (g.phase === "play") g.skip();
  if (g.phase === "lift") g.skipLifts();
  document.querySelector("[data-test=half-go]")?.click();
  document
    .querySelector(".bb-tap")
    ?.dispatchEvent(new PointerEvent("pointerdown"));
  const s = p.state();
  if (s.outOfStep) throw new Error("Pitch out of step");
  const active = s.mode === "match";
  const n = active ? g.need : null;
  const v = n?.variant;
  const button = { variant: "bat-first", raise: "raise-auto", punish: "place" }[
    n?.kind
  ];
  const pick = button && document.querySelector(`[data-test=${button}]`);
  const ready = button
    ? pick?.getClientRects().length && !pick.disabled
    : ["togo", "throw"].includes(n?.kind) &&
      g.phase === "aim" &&
      !g.modal &&
      !g.timedSwing &&
      !g.pendingHand &&
      g.out?.dial?.timing;
  return {
    mode: s.mode,
    observe: s.observe,
    language: document.documentElement.lang,
    engine: s.engine,
    n: s.local.n,
    seq: s.local.seq,
    // The peer's sequence can advance before a queued throw's animation and
    // mode view finish catching up. Never pair that sequence with the old hash.
    hash:
      active && v && g.phase !== "play" && !s.pending && !s.queued
        ? s.hash
        : null,
    phase: v?.phase ?? null,
    kind: n?.kind ?? null,
    mayAct: !!(
      s.status === "open" &&
      !s.observe &&
      s.mayAct &&
      ready &&
      !s.pending &&
      !s.queued &&
      !g.modeHost?.holding &&
      !g.engine.job
    ),
    side: active ? s.playing : s.side,
    turn: n?.side ?? null,
    inning: v?.inning ?? null,
    innings: v?.innings ?? p.room.doc.variantOptions?.innings ?? 6,
    half: v?.half ?? null,
    runsA: v?.line.A.R ?? null,
    runsB: v?.line.B.R ?? null,
    winner: n?.winner?.winner ?? null,
  };
}

function stroke(miss) {
  const g = window.__kubb.game;
  const t = g.out.dial.timing;
  const at = performance.now() / 1000;
  const power = at + t.back / t.descent;
  // The release must still cross the bottom of the arc to count as a throw.
  const stop = miss ? Math.max(2, t.stop - 0.2 * t.sweep) : t.stop;
  const release = power + (t.back + stop) / t.sweep;
  if (
    ![at, power, release].every((time) => g.throwButton(time, 0)) ||
    !g.pendingHand
  )
    throw new Error("Hand did not release");
}

// A browser context per seat, including an observer. A reconnect reloads the same
// pitch in that tab, retaining the issued member/key and any blind commitment.
export function baseballPeer(sharedSite) {
  let site, api, ctx, page, fault;
  async function leave() {
    await ctx?.close();
    ctx = page = fault = null;
  }
  async function close() {
    await leave();
    if (site !== sharedSite) await site?.close();
    site = null;
  }
  async function ready() {
    await page.waitForFunction(
      () => window.__kubb?.pitch?.room?.status === "open",
    );
    await page.evaluate(() => {
      window.__kubb.game.timeScale = 6;
    });
  }
  async function open({
    op,
    apiUrl,
    pitchUrl,
    code,
    innings = 9,
    cookie,
    locale = "en",
    bare = false,
  }) {
    const u = loopback(apiUrl, "http:");
    const ws = loopback(pitchUrl, "ws:");
    if (u.pathname !== "/api" || u.host !== ws.host || ws.pathname !== "/")
      throw new Error("Expected the same local stand-in for API and pitch");
    const host = op === "host";
    if (!host && !PITCH_CODE.test(code))
      throw new Error("Expected a pitch code");
    if (![6, 7, 8, 9].includes(innings))
      throw new Error("Expected 6–9 innings");
    if (!["sv", "de", "en"].includes(locale))
      throw new Error("Unexpected locale");
    const match = /^tw_session=([^;\s]+)$/.exec(cookie);
    if (!match) throw new Error("Expected a local session cookie");
    await leave();
    if (api !== u.origin && site && site !== sharedSite) await close();
    api = u.origin;
    site ??=
      sharedSite ??
      (await serve({
        stage4: true,
        togo: true,
        api,
        args: [
          "--disable-background-timer-throttling",
          "--disable-renderer-backgrounding",
        ],
      }));
    assertLocal(site.base, "site");
    ctx = await site.browser.newContext({
      ...VIEWPORTS.laptop,
      locale,
      reducedMotion: "reduce",
    });
    await played(ctx);
    await ctx.addCookies([
      { name: "tw_session", value: match[1], url: site.base },
    ]);
    await ctx.addInitScript(() => {
      localStorage.setItem("kubb:handTaught", "true");
      localStorage.setItem("kubb:throw4", '"easy"');
    });
    page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (err) => {
      fault ??= err;
    });
    const url = new URL(host ? "/p/" : "/p/" + code, site.base);
    url.search = new URLSearchParams({
      variant: "baseball",
      social: "accounts",
      nohowto: "1",
      pitchserver: pitchUrl,
    });
    if (host) url.searchParams.set("make", "1");
    else if (bare) url.searchParams.delete("variant");
    if (op === "watch") url.searchParams.set("observe", "1");
    await page.goto(url.href);
    await ready();
    if (host) {
      await page.click(`[data-test=mode-options] [data-value='${innings}']`);
      await page.waitForFunction(
        // A six-inning game omits the default, as a saved six-inning game does.
        (n) => {
          const p = window.__kubb.pitch;
          return (
            p.room.doc.teams.A?.includes(p.you) &&
            (p.room.doc.variantOptions?.innings ?? 6) === n
          );
        },
        innings,
      );
    }
    return page.evaluate(() => {
      const p = window.__kubb.pitch;
      const { pathname, search } = new URL(p.linkFor());
      return { code: p.code, invite: pathname + search };
    });
  }
  async function command(request) {
    const { op } = request;
    if (op === "stop") return close();
    if (op === "close") return leave();
    if (["host", "join", "watch"].includes(op)) return open(request);
    if (!page) throw new Error("No open pitch");
    if (fault) throw fault;
    if (op === "reconnect") {
      await page.reload();
      return ready();
    }
    const s = await page.evaluate(readState);
    if (op === "state") return s;
    if (!s.side || s.mode !== "match") throw new Error("No player seat");
    if (op === "rematch") return page.click("[data-test=end-again]");
    if (op === "resign") {
      for (const part of ["menu", "menu-resign", "resign-yes"])
        await page.click(`[data-test=${part}]`);
      return;
    }
    if (!s.mayAct) throw new Error("Not ready to act");
    if (op === "raise" && s.kind === "raise")
      return page.click("[data-test=raise-auto]");
    if (op === "punish" && s.kind === "punish")
      return page.click("[data-test=place]");
    if (op === "choose" && s.kind === "variant")
      return page.click("[data-test=bat-first]");
    if (op === "throw" && ["throw", "togo"].includes(s.kind))
      return page.evaluate(stroke, request.miss === true);
    throw new Error("Unexpected action");
  }
  return { command, close };
}

async function run(address) {
  const coordinator = loopback(address, "http:");
  const peer = baseballPeer();
  try {
    for (;;) {
      const next = await fetch(coordinator, { redirect: "error" });
      if (next.status === 204) {
        await delay(100);
        continue;
      }
      if (next.status !== 200) throw new Error("Coordinator stopped");
      const request = await next.json();
      let reply;
      try {
        reply = { ok: true, ...(await peer.command(request)) };
      } catch (err) {
        reply = { ok: false, error: err.message };
      }
      const result = await fetch(coordinator, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(reply),
      });
      if (!result.ok) throw new Error("Coordinator rejected response");
      if (request.op === "stop") return;
    }
  } finally {
    await peer.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await run(process.env.TW_SHARED_URL);
