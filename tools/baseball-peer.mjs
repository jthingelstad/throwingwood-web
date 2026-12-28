// One participant in the shared-pitch development run. Only a local coordinator,
// the local stand-in and a staged build served here. The cookie is the stand-in's.
// TW_SHARED_URL=http://127.0.0.1:<port>/web node tools/baseball-peer.mjs
import fs from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { PITCH_CODE } from "../src/net/pitch-client.ts";
import {
  assertLocal,
  played,
  serve,
  sit,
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
  const { game: g, pitch: p } = window.__kubb ?? {};
  if (!p?.room || p.room.status !== "open") return null;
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
  const race = !!v?.lanes;
  const phase = !active
    ? null
    : n?.kind === "over"
      ? "over"
      : n?.kind === "togo"
        ? "lag"
        : (v?.phase ?? "play");
  const raceTurn =
    !race ||
    (g.raceNow() >= Math.max(0, v.lanes[v.lane]?.known ?? 0) &&
      phase === "race");
  const waiting =
    !active ||
    g.phase === "play" ||
    s.pending ||
    s.queued ||
    p.room.pending?.length ||
    s.rebuildWait ||
    g.engine.job;
  const variant = p.variant ?? "kubb";
  if (active) window.__peerPlayed = true;
  // The lobby starts at the host's tap, once for each game the pitch moves to, when both players have a place (a race has a
  // side each, A and B among them).
  if (
    s.mode === "lobby" &&
    !window.__peerPlayed &&
    !p.movingOn &&
    p.room.isHost() &&
    !p.starting &&
    ["A", "B"].every((k) => p.room.doc?.teams?.[k]?.length === 1)
  )
    document.querySelector("[data-test=lobby-start]")?.click();
  // Baseball's own questions: which half to bat in, and where a kubb left standing goes
  const button = {
    variant: v?.place ? "place" : "bat-first",
    raise: "raise-auto",
    punish: "place",
  }[n?.kind];
  const pick = button && document.querySelector(`[data-test=${button}]`);
  const ready = button
    ? pick?.getClientRects().length && !pick.disabled
    : ["togo", "throw"].includes(n?.kind) &&
      g.phase === "aim" &&
      !g.modal &&
      // (a throw to go together starts its own swing, on the count)
      (n?.together ? !g.togo.done(n) : !g.timedSwing) &&
      !g.pendingHand &&
      (g.hand4 ? g.out?.dial?.timing : g.out?.aim?.plan);
  return {
    mode: s.mode,
    code: p.code,
    variant,
    isHost: s.you === s.host,
    observing: !!s.observe,
    observe: s.observe,
    language: document.documentElement.lang,
    engine: s.engine,
    n: s.local.n,
    seq: s.local.seq,
    // The peer's sequence can advance before a queued throw's animation and
    // mode view finish catching up. Never pair that sequence with the old hash.
    hash: waiting ? null : s.hash,
    phase,
    kind: n?.kind ?? null,
    mayAct: !!(
      s.status === "open" &&
      !s.observe &&
      s.mayAct &&
      ready &&
      raceTurn &&
      !waiting &&
      !g.modeHost?.holding &&
      !g.engine.job
    ),
    side: active ? s.playing : s.side,
    turn: race ? (v.lane ?? null) : (n?.side ?? null),
    ...(race
      ? {
          lanes: Object.fromEntries(
            Object.entries(v.lanes).map(([id, { left, batons }]) => [
              id,
              { left, batons },
            ]),
          ),
        }
      : {}),
    ...(variant === "power"
      ? {
          moves:
            s.mayAct && !waiting && n?.kind === "throw"
              ? (v?.moves ?? []).filter((m) => m.ok).map((m) => m.id)
              : [],
          power: v?.power ?? null,
        }
      : {}),
    ...(variant === "baseball"
      ? {
          inning: v?.inning ?? null,
          innings: v?.innings ?? p.room.doc.variantOptions?.innings ?? 6,
          half: v?.half ?? null,
          runsA: v?.line.A.R ?? null,
          runsB: v?.line.B.R ?? null,
          left: v?.place?.left ?? 0,
          toss: n?.setup?.kind === "toss",
        }
      : {}),
    winner:
      (typeof n?.winner === "string" ? n.winner : n?.winner?.winner) ??
      v?.winner ??
      null,
  };
}

async function stroke({ miss, short }) {
  const g = window.__kubb.game;
  if (!g.hand4) {
    const plan = g.out.aim.plan;
    const start = performance.now() / 1000;
    if (!g.throwButton(start, 0)) throw Error("Legacy throw unavailable");
    const swing = g.timedSwing;
    const back = (plan.powerLo + plan.powerHi) / 2;
    const power = swing.t0 + back / swing.descent;
    if (!g.throwButton(power, 0) || g.timedSwing !== swing)
      throw Error("Legacy power unavailable");
    const stop = miss
      ? Math.max(2, plan.release - 0.2 * swing.sweep)
      : plan.release;
    if (!g.throwButton(swing.swingAt + (swing.back + stop) / swing.sweep, 0))
      throw Error("Legacy release unavailable");
    return;
  }
  const t = g.out.dial.timing;
  const lag = !!g.need?.together;
  for (const until = performance.now() + 20000; lag && !g.timedSwing;) {
    if (performance.now() > until || !g.need?.together)
      throw new Error("The count never came");
    await new Promise((done) => setTimeout(done, 10));
  }
  const at = lag ? g.timedSwing.t0 : performance.now() / 1000;
  const back = short ? 31 : t.back;
  const power = at + back / t.descent;
  // The release must still cross the bottom of the arc to count as a throw.
  const stop = miss ? Math.max(2, t.stop - 0.2 * t.sweep) : t.stop;
  const release = power + (back + stop) / t.sweep;
  for (const time of lag ? [power, release] : [at, power, release]) {
    // A race must pay for the whole swing on the server's clock.
    if ((g.racing || lag) && time !== at)
      await new Promise((done) =>
        setTimeout(done, Math.max(0, time * 1000 - performance.now())),
      );
    // A simultaneous finish can close the race before this swing releases.
    if (g.racing && g.need?.kind === "over") return { ended: true };
    if (!g.throwButton(time, 0)) throw new Error("Button unavailable");
  }
  if (!g.pendingHand) throw new Error("Hand did not release");
}

// A browser context per seat, including an observer. A reconnect reloads the same
// pitch in that tab, retaining the issued member/key.
export function baseballPeer(sharedSite) {
  let site,
    api,
    ctx,
    page,
    fault,
    selected = null;
  async function leave() {
    await ctx?.close();
    ctx = page = fault = null;
  }
  async function close() {
    await leave();
    if (site !== sharedSite) await site?.close();
    site = null;
  }
  // On the page of the mode the pitch plays: a link that names no mode opens on Kubb's
  // first, and goes on to the mode's own once it has the pitch.
  async function ready(variant) {
    await page.waitForFunction((variant) => {
      const p = window.__kubb?.pitch;
      return (
        p?.room?.status === "open" &&
        (!variant || (p.variant ?? "kubb") === variant)
      );
    }, variant);
    await page.evaluate(() => {
      if (window.__kubb.pitch.variant !== "speed")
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
    variant = "baseball",
    game,
    bare = false,
    legacy = null,
  }) {
    const u = loopback(apiUrl, "http:");
    const ws = loopback(pitchUrl, "ws:");
    if (u.pathname !== "/api" || u.host !== ws.host || ws.pathname !== "/")
      throw new Error("Expected the same local stand-in for API and pitch");
    if (
      legacy !== null &&
      (variant !== "kubb" || !["3.2", "3.3"].includes(legacy))
    )
      throw Error("Expected an older Kubb engine");
    const host = op === "host";
    if (
      !["kubb", "baseball", "speed", "power"].includes(variant) ||
      (variant === "speed" && game && game !== "kingrace")
    )
      throw new Error("Unexpected shared mode");
    if (!host && !PITCH_CODE.test(code))
      throw new Error("Expected a pitch code");
    if (variant === "baseball" && ![6, 7, 8, 9].includes(innings))
      throw new Error("Expected 6–9 innings");
    if (!["sv", "de", "en", "es"].includes(locale))
      throw new Error("Unexpected locale");
    const match = /^tw_session=([^;\s]+)$/.exec(cookie);
    if (!match) throw new Error("Expected a local session cookie");
    await leave();
    if (legacy && sharedSite)
      throw Error("Expected a private legacy test build");
    if (
      (api !== u.origin || selected !== legacy) &&
      site &&
      site !== sharedSite
    )
      await close();
    const first = !site;
    selected = legacy;
    api = u.origin;
    site ??=
      sharedSite ??
      (await serve({
        stage4: !legacy,
        togo: true,
        api,
        args: [
          "--disable-background-timer-throttling",
          "--disable-renderer-backgrounding",
        ],
      }));
    assertLocal(site.base, "site");
    // Restrict this test's private build to one legacy engine before a
    // page is loaded. Neither the tagged bundle nor dist/ changes.
    if (first && legacy) {
      if (!site.root.startsWith("build/test-dist-"))
        throw Error("Expected a private test build");
      const path = site.root + "/pitch/index.html";
      const html = await fs.readFile(path, "utf8");
      const block =
        /(<script type="application\/json" id="kubb-config">)([^<]*)/;
      if (!block.test(html)) throw Error("Missing test pitch configuration");
      await fs.writeFile(
        path,
        html.replace(block, (_, start, source) => {
          const cfg = JSON.parse(source);
          const own = cfg.engines[legacy];
          cfg.engines = { [legacy]: own };
          cfg.engine = own.version;
          cfg.luaUrl = own.luaUrl;
          return start + JSON.stringify(cfg).replace(/</g, "\\u003c");
        }),
      );
    }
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
      ...(variant === "kubb" ? {} : { variant }),
      social: "accounts",
      nohowto: "1",
      pitchserver: pitchUrl,
    });
    if (host) url.searchParams.set("make", "1");
    // (Speed Kubb asks which of its games otherwise)
    if (host && variant === "speed") url.searchParams.set("game", "kingrace");
    if (!host && bare) url.searchParams.delete("variant");
    if (op === "watch") url.searchParams.set("observe", "1");
    await page.goto(url.href);
    if (host) await page.click("[data-test=make-pitch-go]");
    await ready(variant);
    if (variant === "kubb" && op !== "watch") {
      const seat = host ? "A" : "B";
      const s = await page.evaluate(readState);
      if (s.mode === "lobby" && s.side !== seat)
        await sit(page, seat, { autoStart: !host });
    }
    if (host && variant === "baseball") {
      await page.click("[data-test=lobby-menu]");
      await page.click("[data-test=lobby-options-open]");
      await page.click(
        `[data-test=lobby-opt-innings] [data-value='${innings}']`,
      );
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
      await page.click("[data-test=lobby-options-done]");
    }
    return page.evaluate(() => {
      const p = window.__kubb.pitch;
      const { pathname, search } = new URL(p.linkFor());
      return { code: p.code, invite: pathname + search };
    });
  }
  // Every other browser follows the pitch's move announcement. A state
  // request can land between the two documents, including a watcher
  // retrying while the first player arrives. Wait for a connected room.
  async function state() {
    const until = Date.now() + 15000;
    while (Date.now() < until) {
      try {
        const view = await page.evaluate(readState);
        if (view) return view;
      } catch (error) {
        if (
          !/Execution context was destroyed|Cannot find context/.test(
            error.message,
          )
        )
          throw error;
      }
      await delay(50);
    }
    throw Error("No open pitch after navigation");
  }
  async function move(s, variant) {
    if (!s.isHost || s.observing || (s.mode !== "lobby" && s.kind !== "over"))
      throw Error("Only the host between games may move");
    if (
      !["baseball", "power", "speed", "kubb"].includes(variant) ||
      variant === s.variant
    )
      throw Error("Expected a different shared mode");
    const kubb = s.variant === "kubb";
    const lobby = s.mode === "lobby";
    if (lobby) await page.click("[data-test=lobby-menu]");
    const open = lobby ? "lobby-other" : kubb ? "winner-other" : "end-other";
    await page.click(`[data-test=${open}]`);
    await page.click(`[data-test=other-${variant}]`);
    await page.waitForFunction(
      ({ code, variant }) => {
        const p = window.__kubb?.pitch;
        return (
          p?.room?.status === "open" &&
          p.code === code &&
          (p.variant ?? "kubb") === variant
        );
      },
      { code: s.code, variant },
    );
    await ready();
    return { code: (await state()).code };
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
    const s = await state();
    if (op === "state") return s;
    if (op === "move") return move(s, request.variant);
    if (!s.side || s.mode !== "match") throw new Error("No player seat");
    if (op === "rematch") {
      const again =
        s.variant === "speed"
          ? "speed-rematch"
          : s.variant === "kubb"
            ? "rematch"
            : "end-again";
      return page.click(`[data-test=${again}]`);
    }
    if (op === "ready" && s.variant === "speed") return;
    if (op === "resign") {
      for (const part of ["menu", "menu-resign", "resign-yes"])
        await page.click(`[data-test=${part}]`);
      return;
    }
    if (!s.mayAct) throw new Error("Not ready to act");
    if (
      op === "buy" &&
      request.move === "bonus" &&
      s.moves?.includes(request.move)
    ) {
      await page.click("[data-test=power-meter]");
      return page.click("[data-test=power-bonus]");
    }
    if (op === "raise" && s.kind === "raise")
      return page.click("[data-test=raise-auto]");
    if (op === "punish" && s.kind === "punish")
      return page.click("[data-test=place]");
    if (op === "choose" && s.phase === "choose")
      return page.click("[data-test=bat-first]");
    if (op === "place" && s.phase === "place")
      return page.click("[data-test=place]");
    if (op === "throw" && ["throw", "togo"].includes(s.kind))
      return page.evaluate(stroke, {
        miss: request.miss === true,
        short: request.short === true,
      });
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
