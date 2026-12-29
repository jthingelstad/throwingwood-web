// One game from its first card to its end, with trouble on the way (tools/abuse/README.md),
// and what has to be true once it is over. Everything it chooses comes from `seed`.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { rng } from "./world.mjs";

import { act, LOOK, PACE } from "./bot.mjs";

export const GAMES = {
  kubb: { variant: null, game: null, length: 45, est: "kubb" },
  baseball: { variant: "baseball", game: null, length: 130 },
  power: { variant: "power", game: null, length: 45 },
  race: { variant: "speed", game: "kingrace", length: 30, race: true },
  many: { variant: "speed", game: "many", length: 50, race: true, solo: true },
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (e) => String(e?.message ?? e).split("\n")[0];

// ---------- trouble ----------

// Each: what it does to player `p` in the middle of a game. `r` its luck, `say` the log.
// `whole` ones are on from the start.
export const TROUBLE = {
  async reload(p, r, say) {
    if (p.upgrades && p.old) {
      say("the newer build from here");
      await p.renew();
    }
    await p.page.reload({ waitUntil: "commit" });
  },
  async offline(p, r, say) {
    const ms = r.pick([1500, 4000, 9000, 20000]);
    say(`offline ${ms} ms`);
    await p.ctx.setOffline(true);
    p.wire.cut(true);
    await wait(ms);
    p.wire.cut(false);
    await p.ctx.setOffline(false);
  },
  // the line gone and the page loaded again once it is back
  async offlineReload(p, r, say) {
    await TROUBLE.offline(p, r, say);
    await p.page.reload({ waitUntil: "commit" });
  },
  // the connection dropped once, as a deploy or a change of network does
  async drop(p) {
    p.wire.cut(true);
    p.wire.cut(false);
  },
  async close(p, r, say) {
    const ms = r.pick([500, 3000, 12000]);
    const to = p.page.url();
    say(`closed ${ms} ms`);
    await p.page.close();
    await wait(ms);
    await p.open();
    await p.page.goto(to, { waitUntil: "commit" });
  },
  // the same address in a second tab; then the first is closed, or the second
  async tab(p, r, say) {
    const first = p.page;
    const to = first.url();
    const second = p.watch(await p.ctx.newPage());
    await second.goto(to, { waitUntil: "commit" });
    p.second = second;
    await wait(r.pick([2000, 6000, 12000]));
    const stay = r() < 0.5 ? "first" : "second";
    say(`the ${stay} tab stays`);
    p.second = null;
    if (stay === "second") p.page = second;
    await (stay === "second" ? first : second).close();
    await p.page.bringToFront();
  },
  // another app over the page for a while
  async hide(p, r) {
    const other = await p.ctx.newPage();
    await other.bringToFront();
    await wait(r.pick([1000, 5000, 15000]));
    await other.close();
    await p.page.bringToFront();
  },
  async resign(p, r, say) {
    for (let i = 0; i < 20; i++) {
      try {
        if (!(await p.page.locator("[data-test=menu-card]").count()))
          await p.page.click("[data-test=menu]", { timeout: 1500 });
        await p.page.click("[data-test=menu-resign]", { timeout: 1500 });
        // it asks first; the older build does not
        const yes = p.page.locator("[data-test=resign-yes]");
        if (await yes.count()) await yes.click({ timeout: 1500 });
        p.resigned = true;
        return;
      } catch (e) {
        say(`resign: ${short(e)}`);
        await wait(500);
      }
    }
    throw new Error("never could resign");
  },
};
export const WHOLE = {
  async slow(p, r, say) {
    const rate = r.pick([4, 5, 6]);
    say(`processor slowed ${rate} times`);
    p.rate = rate;
    await throttle(p);
  },
  async delay(p, r, say) {
    const [lo, hi] = r.pick([
      [100, 400],
      [300, 1500],
      [1000, 4000],
    ]);
    say(`messages ${lo} to ${hi} ms late`);
    const luck = r.fork(1);
    p.wire.delay = () => luck.int(lo, hi);
  },
  // sent twice on their way up, as a client that never heard the answer sends again
  async double(p, r) {
    const luck = r.fork(2);
    p.wire.twice.up = (text) =>
      /"t":"(act|set|start|end)"/.test(text) && luck() < 0.4;
  },
  async doubleDown(p, r) {
    const luck = r.fork(3);
    p.wire.twice.down = (text) =>
      /"t":"(act|ok|doc|start)"/.test(text) && luck() < 0.3;
  },
  // the build of before today, for good
  async old() {},
  // the build of before today, until the page is next loaded
  async upgrade(p) {
    p.upgrades = true;
  },
};
async function throttle(p) {
  if (!p.rate) return;
  const cdp = await p.ctx.newCDPSession(p.page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: p.rate });
}

// ---------- the game ----------

const homeOf = (g, q) =>
  `/p/k7m2qx4p?solo=1&play=1${g.variant ? `&variant=${g.variant}` : ""}${g.game ? `&game=${g.game}` : ""}&${q}`;

// spec: { game, shared, seed, trouble: [{ who, kind, at?, after? }], speed, view }
export async function playGame(world, spec, { out, onLog = null } = {}) {
  const g = GAMES[spec.game];
  const r = rng(spec.seed);
  const t0 = Date.now();
  const lines = [];
  const say = (who, text) => {
    const l = `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} ${who} ${text}`;
    lines.push(l);
    onLog?.(l);
  };
  const problems = [];
  const bad = (kind, text) => {
    problems.push({ kind, text });
    say("!", `${kind}: ${text}`);
  };
  const from = world.lines.length;
  const here = { alone: true };
  world.playing.add(here);
  if (world.playing.size > 1) for (const x of world.playing) x.alone = false;
  const names = ["Ada Birch", "Bo Ash"].slice(0, spec.shared ? 2 : 1);
  const players = [];
  const trouble = spec.trouble ?? [];
  const has = (who, kind) =>
    trouble.some((t) => t.who === who && t.kind === kind);
  try {
    for (const [i, name] of names.entries()) {
      const who = "AB"[i];
      const p = await world.player(name, {
        old: has(who, "old") || has(who, "upgrade"),
        view: spec.view?.[i] ?? "portrait",
        seed: spec.seed + i,
      });
      p.who = who;
      p.luck = r.fork(10 + i);
      players.push(p);
      for (const t of trouble)
        if (t.who === who && WHOLE[t.kind])
          await WHOLE[t.kind](p, r.fork(20 + i), (x) => say(who, x));
    }
    const code = await begin(world, g, spec, players, say);
    spec.code = code;
    const stop = { on: false };
    const cap = t0 + (spec.capMs ?? (g.variant === "baseball" ? 900e3 : 480e3));
    await Promise.all(
      players.map((p) =>
        run(p, { g, spec, r, say, bad, stop, cap, trouble, players }),
      ),
    );
    if (!problems.some((x) => x.kind === "stuck" || x.kind === "out-of-step"))
      await settle(world, g, spec, players, { say, bad });
  } catch (e) {
    bad("harness", e.stack ?? String(e));
  }
  for (const p of players)
    for (const e of p.errors)
      if (!expected(e, trouble, p))
        bad("page-error", `${p.who} ${e.where} ${e.text}`);
  // with another game going at once, only an error that names this one's pitch or players is
  // this one's; the rest are told by the run (run.mjs)
  const ours = [spec.code, ...players.flatMap((p) => [p.id, p.tag])].filter(
    Boolean,
  );
  for (const l of world.lines.slice(from)) {
    const text = serverError(l);
    if (!text || l.told) continue;
    if (!here.alone && !ours.some((x) => text.includes(x))) continue;
    l.told = true;
    bad("server-error", text.slice(0, 600));
  }
  world.playing.delete(here);
  const ms = Date.now() - t0;
  const known = knownFault(problems);
  const result = {
    spec,
    ok: problems.length === 0,
    known,
    ms,
    actions: Math.max(0, ...players.map((p) => p.last?.acts ?? 0)),
    ended: players.map((p) => `${p.last?.winner}/${p.last?.how}`),
    late: players.filter((p) => p.sentLate).map((p) => p.who),
    met: trouble.filter((t) => t.met || WHOLE[t.kind]).map((t) => t.kind),
    // trouble that was tried and did not happen: this game says nothing about it
    failed: trouble
      .filter((t) => t.failed)
      .map(({ who, kind, failed }) => ({ who, kind, why: failed })),
    problems,
  };
  if (problems.length && out) {
    const dir = path.join(
      out,
      `${spec.game}-${spec.shared ? "pitch" : "solo"}-${spec.seed}-${specId(spec)}`,
    );
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "log.txt"), lines.join("\n") + "\n");
    fs.writeFileSync(
      path.join(dir, "result.json"),
      JSON.stringify(result, null, 1),
    );
    fs.writeFileSync(
      path.join(dir, "server.jsonl"),
      world.lines
        .slice(from)
        .map((x) => JSON.stringify(x))
        .join("\n"),
    );
    for (const p of players) {
      await p.page
        ?.screenshot({ path: path.join(dir, `${p.who}.png`), timeout: 5000 })
        .catch(() => {});
      const kept = await p.page
        ?.evaluate(() => {
          const g = window.__kubb?.game;
          const t = g?.trail;
          return {
            start: t?.start,
            actions: t?.actions,
            hashes: t?.hashes,
            pitch: window.__kubb?.pitch?.log ?? null,
          };
        })
        .catch(() => null);
      fs.writeFileSync(
        path.join(dir, `${p.who}-actions.json`),
        JSON.stringify({ ...kept, look: p.last }, null, 1),
      );
      fs.writeFileSync(
        path.join(dir, `${p.who}-rows.json`),
        JSON.stringify(await p.rows(), null, 1),
      );
    }
    result.dir = dir;
  }
  for (const p of players) await p.close().catch(() => {});
  return result;
}

// What a line of the servers' log says went wrong, or null.
export function serverError(l) {
  if (l.level === "error" || l.event === "error") return JSON.stringify(l);
  const first = l.text?.[0];
  return first === "push refused" || /failed/.test(first ?? "")
    ? JSON.stringify(l.text)
    : null;
}

// A short name for how a game is played apart from its seed: one seed is played with
// different trouble, and each has a folder of its own.
function specId({ trouble, speed, skill }) {
  const how = trouble.map(({ who, kind, at, after }) => [who, kind, at, after]);
  return createHash("sha256")
    .update(JSON.stringify([how, speed, skill]))
    .digest("hex")
    .slice(0, 6);
}

// What needs no look: a name for it, so it can be told from a fault. A fault written up and
// not fixed yet can be named here too.
function knownFault(problems) {
  const said = (re) => problems.some((x) => re.test(`${x.kind}: ${x.text}`));
  // two builds that say they cannot play together, before a game starts: as it should be
  if (said(/another version of/)) return "told to update";
  return null;
}

// A browser says so itself when a request fails while the line is cut, or a page goes.
function expected(e, trouble, p) {
  const mine = trouble.filter((t) => t.who === p.who).map((t) => t.kind);
  // Emscripten's own note that its wasm took over ten seconds; not a fault by itself
  if (
    /still waiting on run dependencies|Blocked call to navigator.vibrate|dependency: wasm-instantiate|\(end of list\)/.test(
      e.text,
    )
  )
    return true;
  const net =
    /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_FAILED|WebSocket connection to|ERR_CONNECTION|Failed to fetch dynamically|net::ERR_ABORTED/;
  return (
    mine.some((k) => ["offline", "offlineReload", "drop"].includes(k)) &&
    net.test(e.text)
  );
}

async function begin(world, g, spec, players, say) {
  const [a, b] = players;
  if (!spec.shared) {
    await a.go(homeOf(g, a.query));
    return null;
  }
  const v = g.variant ? `&variant=${g.variant}` : "";
  // the older build wants some code in the address before it makes one
  const some = a.old ? "k7m2qx4p" : "";
  await a.go(`/p/${some}?make=1${v}&${a.query}`);
  // Kubb asks what pitch to make first
  if (!g.variant)
    await a.page.click("[data-test=make-pitch-go]", { timeout: 60000 });
  const code = await (
    await a.page.waitForFunction(
      () => window.__kubb?.pitch?.record?.code,
      null,
      {
        timeout: 60000,
      },
    )
  ).jsonValue();
  say("A", `made ${code}`);
  await b.go(`/p/${code}?${v.slice(1)}&${b.query}`);
  if (g.variant) return code;
  // Kubb's lobby: a seat each, then PLAY
  for (const [p, side] of [
    [a, "A"],
    [b, "B"],
  ]) {
    await p.page.waitForFunction(
      () => window.__kubb?.pitch?.state().status === "open",
      null,
      { timeout: 60000 },
    );
    await sitDown(p, side);
    say(p.who, `sat on ${side}`);
  }
  await a.page.waitForFunction(
    () => window.__kubb.pitch.room.doc?.teams?.B?.length === 1,
    null,
    { timeout: 20000 },
  );
  await a.page.click("[data-test=lobby-start]", { timeout: 10000 });
  return code;
}
async function sitDown(p, side) {
  const { page } = p;
  const seated = () =>
    page.evaluate((s) => {
      const k = window.__kubb.pitch;
      return !!k.room?.doc?.teams?.[s]?.includes(k.you);
    }, side);
  for (let i = 0; i < 30; i++) {
    if (await seated()) return;
    try {
      const here = page.locator(`[data-test=join-${side}]`);
      if (!(await here.isVisible())) {
        const seat = page.locator(`[data-test=seat-open-${side}]`).first();
        if (await seat.count()) await seat.click({ timeout: 2000 });
        else await page.click("[data-test=lobby-you]", { timeout: 2000 });
      }
      await here.click({ timeout: 2000 });
    } catch {}
    await wait(400);
  }
  throw new Error(`${p.who} never sat on ${side}`);
}

// A player plays until the game is over on their screen and its end is shown.
async function run(p, { g, spec, r, say, bad, stop, cap, trouble, players }) {
  const mine = trouble.filter((t) => t.who === p.who && TROUBLE[t.kind]);
  const going = [];
  let moved = Date.now();
  let key = "";
  let gaveUp = false;
  let endAt = 0;
  let quiet = 0; // trouble under way: standing still is no fault
  while (!stop.on) {
    let look;
    try {
      look = await Promise.race([
        p.page.evaluate(LOOK),
        wait(20000).then(() => {
          throw new Error("the page does not answer");
        }),
      ]);
    } catch (e) {
      look = { boot: true, why: short(e) };
    }
    p.last = look.boot && p.last?.over ? p.last : look;
    p.side = look.pitch?.side ?? p.side;
    // another game than the one being played, or this one with fewer throws than it had
    if (!look.boot && look.mode === "match" && look.game) {
      // a page that joins a pitch again counts from there, so the pitch's own number
      const acts = look.pitch ? (look.pitch.seq ?? 0) : look.acts;
      const was = p.at;
      if (was && was.game !== look.game) {
        p.fresh = [...(p.fresh ?? []), was];
        say(p.who, `!! another game: the last stood at ${was.acts}`);
      } else if (was && acts < was.acts && look.kind !== "togo") {
        p.back = [...(p.back ?? []), `${was.acts} to ${acts}`];
        say(p.who, `!! went back from ${was.acts} to ${acts}`);
      }
      p.at = { game: look.game, acts, over: look.over };
    }
    const k = JSON.stringify([
      look.boot,
      look.phase,
      look.kind,
      look.acts,
      look.score,
      look.lane,
      look.cards,
      look.notice?.test,
      look.pitch?.net,
      look.pitch?.mode,
      look.pitch?.status,
      look.vphase,
      look.over,
      look.may,
      look.why,
    ]);
    if (k !== key) {
      key = k;
      moved = Date.now();
      say(
        p.who,
        `${look.acts ?? "-"} ${look.phase ?? look.why ?? "loading"}/${look.kind ?? "-"}${look.may ? " may" : ""} ${look.score ?? ""}${look.lane ? ` ${look.lane.batons}b ${look.lane.left}l` : ""}${look.pitch?.net ? ` "${look.pitch.net}"` : ""}${look.notice ? ` [${look.notice.test}]` : ""}${look.cards?.length ? ` {${look.cards}}` : ""}`,
      );
    }
    if (look.pitch?.out || look.notice?.test === "out-of-step") {
      bad(
        "out-of-step",
        `${p.who} ${look.pitch?.out} ${look.notice?.says ?? ""}`,
      );
      stop.on = true;
      break;
    }
    for (const t of mine) {
      if (t.begun || look.boot || look.over || look.mode !== "match") continue;
      if ((look.acts ?? 0) < t.at) continue;
      t.begun = true;
      quiet++;
      going.push(
        (async () => {
          await wait(t.after ?? 0);
          if (p.last?.over) return;
          say(p.who, `>> ${t.kind} at ${p.last?.acts} ${p.last?.phase}`);
          await TROUBLE[t.kind](p, r.fork(1000 + t.at), (x) =>
            say(p.who, `>> ${x}`),
          );
          t.met = true;
          await throttle(p).catch(() => {});
          say(p.who, `<< ${t.kind}`);
        })()
          .catch((e) => {
            t.failed = short(e);
            say(p.who, `<< ${t.kind} failed: ${t.failed}`);
          })
          .finally(() => {
            quiet--;
            moved = Date.now();
          }),
      );
    }
    if (look.over && !quiet) {
      // the end shown: Kubb's winner card, or the mode's own
      const shown = g.variant
        ? look.cards.some((c) => /-end$|^final$/.test(c))
        : look.cards.includes("winner");
      if (shown) {
        say(p.who, `ended ${look.winner}/${look.how} "${look.title ?? ""}"`);
        break;
      }
      endAt ||= Date.now();
      if (Date.now() - endAt > 30000) {
        bad(
          "no-end",
          `${p.who} is over with no end screen: ${JSON.stringify(look.cards)}`,
        );
        break;
      }
    }
    const patience = (p.rate ? 3 : 1) * (g.race ? 45000 : 60000);
    if (
      !quiet &&
      Date.now() - moved > patience &&
      !waitsForOther(look, p, players)
    ) {
      bad(
        "stuck",
        `${p.who} stands still: ${JSON.stringify({ ...look, pitch: look.pitch && { ...look.pitch } })}`,
      );
      stop.on = true;
      break;
    }
    if (Date.now() > cap && !gaveUp) {
      gaveUp = true;
      say(p.who, "long enough: resigns");
      if (p.who === "A") await TROUBLE.resign(p, r, (x) => say(p.who, x));
    }
    if (Date.now() > cap + 120000) {
      bad("stuck", `${p.who} never ended: ${JSON.stringify(look)}`);
      stop.on = true;
      break;
    }
    if (!look.boot) {
      await p.page.evaluate(PACE, spec.speed ?? 6).catch(() => {});
      try {
        const did = await act(p, look, p.luck, { skill: spec.skill ?? 3 });
        // the game kept was of rules since changed: the page says so, and it is over
        if (did === "NEW GAME") p.changed = true;
        if (did) say(p.who, `- ${did}`);
      } catch (e) {
        say(p.who, `- ${short(e)}`);
      }
    }
    await wait(60);
  }
  await Promise.all(going);
}
// Not this player's to do anything: somebody else's turn, or their trouble.
function waitsForOther(look, p, players) {
  if (players.length < 2 || look.over) return false;
  if (look.boot || look.notice || look.may || look.pitch?.queued) return false;
  const other = players.find((x) => x !== p);
  return other.last?.may || other.last?.boot || !other.last;
}

// ---------- after it ----------

const PAYS = JSON.parse(
  fs.readFileSync(
    new URL("../../backend/api/mode-chips.json", import.meta.url),
    "utf8",
  ),
);

async function settle(world, g, spec, players, { say, bad }) {
  const [a, b] = players;
  if (b) {
    // a page back from being offline hears of the end the pitch has: what each shows then
    for (let i = 0; i < 20; i++) {
      for (const p of players) {
        const now = await p.page.evaluate(LOOK).catch(() => null);
        if (now?.over) p.last = now;
      }
      if (a.last.hash === b.last.hash && a.last.winner === b.last.winner) break;
      await wait(500);
    }
    if (a.last.winner !== b.last.winner || a.last.how !== b.last.how)
      bad(
        "two-results",
        `A ${a.last.winner}/${a.last.how}, B ${b.last.winner}/${b.last.how}`,
      );
    if (a.last.hash && b.last.hash && a.last.hash !== b.last.hash)
      bad("two-boards", `A ${a.last.hash}, B ${b.last.hash}`);
  }
  for (const p of players) await account(world, g, spec, p, { say, bad });
  // a game that anybody resigned counts for nobody toward the badges for finishing games in
  // different modes
  if (players.some((p) => p.facts?.resigned === true))
    for (const p of players)
      for (const { id, count } of p.badges ?? [])
        if (["gameNight", "bestOfFriends"].includes(id) && count > 0)
          bad(
            "badges",
            `${p.who} has ${id} ${count} from a game that was resigned`,
          );
}

// A race between people that the line alone decided: the engine still names a winner, and the
// account says nobody won (backend/api/API.md "A race too close to call").
const TOO_CLOSE = "too-close";

// The end card of a race against the account's row, the last word on it. The card asks for the
// row now and then, so it has a while to come round.
async function endCard(p, row, bad) {
  const want = row.how === TOO_CLOSE ? "close" : row.won ? "won" : "not won";
  let says = null;
  for (let i = 0; i < 90; i++) {
    says = await p.page
      .evaluate(
        () => document.querySelector("[data-test=speed-end]")?.innerText,
      )
      .catch(() => null);
    if (!says) return;
    const told = /checking the finish/i.test(says)
      ? "waiting"
      : /too close to call/i.test(says)
        ? "close"
        : /you win/i.test(says)
          ? "won"
          : "not won";
    if (told === want) return;
    await wait(500);
  }
  bad(
    "end-card",
    `${p.who}: the account says ${want}, the end says ${says.replace(/\s+/g, " ").slice(0, 80)}`,
  );
}

// the page says how in words or a code by the mode; the account in a code. Both know a
// resignation.
const howOf = (how) => /resigned/.test(how);

const sum = (rows) => rows.reduce((n, x) => n + (x.amount ?? 0), 0);

async function account(world, g, spec, p, { say, bad }) {
  const v = g.variant;
  const over = p.last;
  const side = spec.shared ? (over.pitch?.side ?? p.side ?? p.who) : "A";
  // a race has up to twelve lanes, A to L
  const won =
    over.winner === side ? true : /^[A-L]$/.test(over.winner) ? false : null;
  // the check runs after the end: until this game's line has its verdict
  let row = null;
  const asked = Date.now();
  let again = false;
  let list = [];
  while (Date.now() < asked + 150000) {
    if (v) {
      const x = await p.api(`account/games?variant=${v}`);
      list = x.json?.games ?? [];
      row = list.find((y) => y.over) ?? null;
      if (
        row &&
        row.checked !== null &&
        row.chips !== null &&
        row.badges !== null
      )
        break;
    } else {
      list = await p.rows("match#");
      row = list[0] ?? null;
      if (row) break;
    }
    // a game that could not be sent at its end waits on the device for the next load
    if (!row && !again && Date.now() > asked + 20000) {
      again = true;
      p.sentLate = true;
      say(p.who, "not on the account yet: the game's Home opened");
      await p.page
        .screenshot({
          path: path.join(
            world.dir ?? "build/abuse",
            `unsent-${spec.game}-${spec.seed}.png`,
          ),
        })
        .catch(() => {});
      await p.go(`/play/?${p.query}`).catch(() => {});
    }
    // slower than the api's limit on asking
    await wait(v ? 2000 : 500);
  }
  await world.local.verified();
  if (!v) await wait(1500);
  if (!row)
    return bad(
      "not-listed",
      `${p.who}'s finished game never came to the account`,
    );
  const rows = await p.rows();
  const paid = rows.filter(
    (x) => /^chips#.*#m/.test(x.sk) || x.kind === "match" || x.kind === "mode",
  );
  const ledger = rows.filter((x) => x.sk.startsWith("chips#"));
  const chips = rows.find((x) => x.sk === "chips");
  // a mode's pay is on its game's own row; everything else has a chips# row
  const modePay = rows
    .filter((x) => x.sk.startsWith("mode-game#"))
    .reduce((n, x) => n + (x.paid ?? 0), 0);
  if ((chips?.balance ?? 0) !== sum(ledger) + modePay)
    bad(
      "chips",
      `${p.who} has ${chips?.balance}, the ledger says ${sum(ledger)} and the modes ${modePay}`,
    );
  const finished = v ? list.filter((x) => x.over) : list;
  const begun = 1 + (p.fresh?.length ?? 0);
  if (paid.length > begun)
    bad("paid-twice", `${p.who} was paid ${paid.length} times for one game`);
  if (finished.length > begun)
    bad(
      "listed-twice",
      `${p.who} has ${finished.length} finished games of ${begun}`,
    );
  if (begun > 1 && !p.changed)
    bad(
      finished.length === begun ? "end-unseen" : "game-gone",
      `${p.who} was given another game after ${p.fresh.map((x) => x.acts)} actions; ${finished.length} of ${begun} are on the account`,
    );
  if (p.back)
    bad("went-back", `${p.who}'s game lost throws it had shown: ${p.back}`);
  const lines = finished.reduce((n, x) => n + (x.chips ?? 0), 0);
  if (v) {
    // a game of rules since changed keeps its result and pays nothing, and says so
    if (row.checked !== true && !row.old)
      bad(
        "check",
        `${p.who}'s game: checked ${row.checked}, chips ${row.chips}`,
      );
    // what the check found, on the account's own row of this game
    const facts =
      rows.find(
        (x) => x.sk.startsWith("mode-game#") && x.started === row.started,
      )?.facts ?? {};
    const close = row.how === TOO_CLOSE;
    if (begun === 1) p.facts = facts;
    if (close && !(g.race && spec.shared && row.won === null))
      bad("result", `${p.who}: too close to call, and won ${row.won}`);
    if (close && row.chips !== PAYS[v].played)
      bad("chips", `${p.who} was paid ${row.chips} for a race nobody won`);
    if (row.checked && !close && row.won !== won)
      bad("result", `${p.who} saw won ${won}, the account says ${row.won}`);
    if (row.checked && howOf(row.how) !== howOf(over.how))
      bad(
        "result",
        `${p.who} saw how ${over.how}, the account says ${row.how}`,
      );
    // who resigned is what the check says: a game can end another way as RESIGN is tapped
    if (facts.resigned && !p.resigned)
      bad("result", `${p.who} never resigned, and the account says so`);
    if (row.checked && !facts.resigned && !(row.chips > 0))
      bad("unpaid", `${p.who} was paid ${row.chips}`);
    if (row.checked && facts.resigned && row.chips > 0)
      bad("paid-resigned", `${p.who} resigned and was paid ${row.chips}`);
    if (g.race && spec.shared && row.checked && !p.sentLate)
      await endCard(p, row, bad);
    if (modePay !== lines)
      bad("chips", `${p.who}'s lines say ${lines}, the mode's rows ${modePay}`);
    const one = await p.api("account/badges?variant=any");
    const two = await p.api("account/badges?variant=any");
    if (begun === 1) p.badges = one.json?.badges;
    const count = (x) =>
      JSON.stringify(
        (x.json?.badges ?? []).map((q) => [q.id, q.count, q.level]),
      );
    if (count(one) !== count(two))
      bad("badges", `${p.who} counts moved between reads`);
    const over1 = (one.json?.badges ?? []).filter(
      (q) =>
        /Played|Won|onYourMarks|firstToTheKing|lastOneIn/.test(q.id) &&
        q.count > begun,
    );
    if (over1.length)
      bad(
        "badges",
        `${p.who} counted twice: ${JSON.stringify(over1.map((q) => [q.id, q.count]))}`,
      );
  }
  if (!v) {
    const says = { won: true, lost: false }[row.rec?.result];
    if (says !== undefined && won !== null && says !== won)
      bad(
        "result",
        `${p.who} saw won ${won}, the account says ${row.rec.result}`,
      );
  }
  if (p.sentLate) {
    say(p.who, "it came once the game was opened again");
    p.rowsAfter = rows;
    return;
  }
  // what the screen says it paid, once it says it
  let now = p.last;
  for (let i = 0; i < 40; i++) {
    now = await p.page.evaluate(LOOK).catch(() => now);
    if (!now?.over || /\d/.test(now.paid ?? "") || !(row.chips > 0)) break;
    await wait(500);
  }
  const shown = Number(/\+?\s*(\d+)/.exec(now?.paid ?? "")?.[1] ?? NaN);
  if (v && begun === 1 && row.chips > 0 && shown !== row.chips)
    bad(
      "shown-chips",
      `${p.who}'s end says "${now?.paid}", the account ${row.chips}`,
    );
  say(
    p.who,
    `account: ${v ? `checked ${row.checked} won ${row.won} chips ${row.chips} badges ${JSON.stringify(row.badges)}` : `${row.sk} result ${row.rec?.result} paid ${sum(paid)}`}; end says "${now?.paid}" ${now?.levels ?? ""}`,
  );
  p.rowsAfter = rows;
}
