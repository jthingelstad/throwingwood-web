// The player who plays through the page: what is on the screen now, then one thing done
// about it with the page's own controls (a card's button, the raise's AUTO, THROW and its
// two taps, a power move from the tray). It reads the game through window.__kubb and
// changes nothing there but how fast the picture runs (`speed`, the replay's own dial).

// What the page is at, in one read.
export const LOOK = () => {
  const k = window.__kubb;
  const g = k?.game;
  if (!g) return { boot: true, text: document.body?.innerText?.slice(0, 200) };
  const pitch = k.pitch;
  const need = g.need;
  const v = need?.variant;
  const job = !!g.engine?.job;
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !el.closest("[hidden],[inert]");
  };
  const buttons = [...document.querySelectorAll("button[data-test]")]
    .filter((b) => shown(b) && !b.disabled)
    .map((b) => b.dataset.test);
  const cards = [
    ...document.querySelectorAll("[role=dialog],.card,.mode-end > *"),
  ]
    .filter(shown)
    .map((c) => c.dataset.test ?? c.getAttribute("aria-label") ?? c.className);
  // a notice over everything: its name and the words on its buttons (they have no names)
  const card = [...document.querySelectorAll(".notice-card")]
    .filter(shown)
    .at(-1);
  const done = k.game.trail?.actions?.length ?? 0;
  const lane = v?.lanes?.[v?.lane];
  return {
    phase: g.phase,
    mode: g.mode,
    kind: need?.kind ?? null,
    drill: !!need?.drill,
    // a raise with no end to pick (the known fault 1)
    noEnd: need?.kind === "raise" && need.choices?.length === 0,
    side: need?.side ?? null,
    may: g.mayAct(),
    holding: !!g.modeHost?.holding,
    modal: !!g.modal,
    over: need?.kind === "over" && g.mode === "match",
    winner:
      need?.kind === "over"
        ? (need.winner?.winner ?? need.winner ?? null)
        : null,
    how: need?.kind === "over" ? (need.winner?.how ?? need.how ?? null) : null,
    title: need?.title ?? null,
    acts: done,
    start: g.trail?.start ? g.trail.start.length : 0,
    // which game this is: the seed its start names
    game: /"seed":(\d+)/.exec(g.trail?.start ?? "")?.[1] ?? null,
    hash: job || g.mode !== "match" ? null : g.engine.hash().hash,
    racing: !!g.racing,
    raceNow: g.racing ? g.raceNow() : null,
    lane: lane
      ? { batons: lane.batons, left: lane.left, out: lane.out ?? null }
      : null,
    vphase: v?.phase ?? null,
    score: v?.line
      ? [v.line.A?.R, v.line.B?.R, v.half, v.inning, v.strikes].join(" ")
      : v?.power
        ? `${v.power.A}/${v.power.B}`
        : null,
    paused: g.racePausedAt != null,
    swing: !!g.timedSwing,
    engine: g.engine?.version,
    buttons,
    cards,
    notice: card
      ? {
          test: card.dataset.test,
          says: card.innerText.replace(/\s+/g, " ").slice(0, 300),
          buttons: [...card.querySelectorAll("button")].map((b) => b.innerText),
        }
      : null,
    // what the end screen says it paid, and the levels it says it brought
    paid:
      [...document.querySelectorAll("[data-test=end-chips]")]
        .filter(shown)
        .map((x) => x.innerText.replace(/\s+/g, " ").trim())[0] ?? null,
    levels: [...document.querySelectorAll("[data-test=end-badge]")]
      .filter(shown)
      .map((x) => x.dataset.badge ?? x.innerText),
    pitch: pitch
      ? {
          mode: pitch.mode,
          status: pitch.room?.status,
          code: pitch.code,
          you: pitch.you,
          host: pitch.room?.host,
          // the side this page plays: whoever arrives first has A
          side:
            Object.entries(pitch.room?.doc?.teams ?? {}).find(([, t]) =>
              t?.includes(pitch.you),
            )?.[0] ?? null,
          n: pitch.local?.n,
          seq: pitch.local?.seq,
          docSeq: pitch.room?.match?.seq ?? null,
          docHash: pitch.room?.match?.h ?? null,
          pending: !!pitch.pending,
          queued: pitch.queue?.length ?? 0,
          out: pitch.outOfStep ? JSON.stringify(pitch.outOfStep) : null,
          members: pitch.room?.members?.length ?? 0,
          net: pitch.net?.hidden ? "" : pitch.net?.textContent,
          log: pitch.log?.slice(-12).map((x) => x.slice(1).join(" ")),
        }
      : null,
  };
};

// The picture's speed: the replay's own dial on the Game, and a quick ring.
export const PACE = (speed) => {
  const k = window.__kubb;
  if (!k?.game || k.game.racing) return;
  if (speed > 1) {
    k.game.timeScale = speed;
    k.game.cpuSpeed = 4;
  }
};

// One throw: the aim put on a target, THROW, POWER near the middle of its band, RELEASE
// near its mark. `luck` two numbers in -1..1, `skill` how far off they may be (degrees).
export const THROW = async ({ luck, skill, wide, at }) => {
  const g = window.__kubb.game;
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const until = async (t) => {
    while (performance.now() / 1000 < t - 0.004) await frame();
  };
  const ready = () => {
    if (!(g.phase === "aim" && g.mayAct() && !g.timedSwing && !g.modal))
      return false;
    if (g.modeHost?.holding || !g.out?.aim?.plan) return false;
    if (!g.racing) return true;
    const v = g.need?.variant;
    const now = g.raceNow();
    return now >= 0 && now >= (v?.lanes?.[v?.lane]?.known ?? 0);
  };
  if (!ready()) return "not ready";
  if (at) {
    // a target as a tap on it gives
    const kubbs = (g.items ?? []).filter(
      (it) => it.kind === "kubb" && it.y > 1 && !it.toppled,
    );
    const want = kubbs.length
      ? kubbs[Math.floor(at * kubbs.length) % kubbs.length]
      : null;
    if (want && !g.need?.drill)
      g.aimResult(g.engine.setTarget(want.x, want.y, false));
    await frame();
    if (!ready()) return "not ready";
  }
  const p = g.out.aim.plan;
  if (!g.throwButton(performance.now() / 1000)) return "no throw";
  const s = g.timedSwing;
  if (!s) return "no ring";
  const depth = (p.powerLo + p.powerHi) / 2 + luck[0] * skill;
  const t1 = s.t0 + depth / s.descent;
  await until(t1);
  if (g.timedSwing !== s) return "let go";
  g.timedSwing = null;
  g.timedPowerTap(s, t1);
  if (g.timedSwing !== s) return "too early";
  const stop = p.release + luck[1] * skill * (wide ? 4 : 1);
  const t2 = s.swingAt + (stop + s.back) / s.sweep;
  await until(t2);
  if (g.timedSwing !== s) return "let go";
  g.timedSwing = null;
  g.timedTap(s, t2);
  for (let i = 0; i < 40 && g.phase === "aim"; i++) await frame();
  return "thrown";
};

// The cards a player taps through, in the order they are looked for.
const TAPS = [
  "badge-skip",
  "speed-go-on",
  "half-go",
  "how-go",
  "howto-close",
  "raise-auto",
  "raise-done",
];

// One step for player `p`. `look` is what LOOK said. Answers what was done, or null.
export async function act(p, look, r, { skill = 5, buy = true } = {}) {
  const { page } = p;
  const has = (t) => look.buttons.includes(t);
  const tap = async (t) => {
    await page.click(`[data-test="${t}"]`, { timeout: 2500 });
    return t;
  };
  if (look.boot) return null;
  // with the other tab still open, the first one's question waits
  if (p.second && look.notice?.test === "join-replaced") return null;
  const pressed = await answer(page, look.notice);
  if (pressed) return pressed;
  if (has("resume-go")) return tap("resume-go");
  if (has("setup-go")) return tap("setup-go");
  if (look.over) return null;
  for (const t of TAPS) if (has(t)) return tap(t);
  if (has("bat-first") || has("bat-last"))
    return tap(r() < 0.5 ? "bat-first" : "bat-last");
  if (look.pitch?.mode === "lobby") return null;
  if (!look.may || look.holding || look.modal || look.drill) return null;
  if (look.phase === "raise")
    return page.evaluate(() => {
      window.__kubb.game.raiseAuto();
      return "raise";
    });
  if (look.phase === "punish")
    return page.evaluate(() => {
      window.__kubb.game.punish();
      return "punish";
    });
  if (look.phase !== "aim" || look.swing) return null;
  if (buy && has("power-meter") && r() < 0.35) {
    const got = await spend(p, r);
    if (got) return got;
  }
  const said = await page.evaluate(THROW, {
    luck: [r() * 2 - 1, r() * 2 - 1],
    skill,
    wide: r() < 0.1,
    at: r() < 0.6 ? r() : null,
  });
  return said === "thrown" ? "throw" : null;
}

// A notice a player answers to go on with the game they were in: its button, by its words.
const ANSWERS = {
  "mode-resume": "RESUME",
  "mode-changed": "NEW GAME",
  "join-elsewhere": "USE HERE",
  "join-replaced": "USE IT HERE",
};
async function answer(page, notice) {
  const word = notice && ANSWERS[notice.test];
  if (!word || !notice.buttons.includes(word)) return null;
  await page
    .locator(".notice-card button", { hasText: new RegExp(`^${word}$`) })
    .last()
    .click({ timeout: 2500 });
  return word;
}

// A power move from the tray, by its own buttons; a pick on the pitch is a tap on it.
async function spend(p, r) {
  const { page } = p;
  const open = await page.evaluate(() => {
    const v = window.__kubb.game.need?.variant;
    return (v?.moves ?? []).filter((m) => m.ok).map((m) => m.id);
  });
  if (!open.length) return null;
  const id = r.pick(open);
  await page.click("[data-test=power-meter]", { timeout: 2500 });
  const row = page.locator(`[data-test="power-${id}"]:not([disabled])`);
  if (!(await row.count())) {
    await page.keyboard.press("Escape");
    return null;
  }
  await row.click({ timeout: 2500 });
  for (let i = 0; i < 6; i++) {
    if (!(await page.locator("[data-test=power-pick]").count())) break;
    const at = await page.evaluate(
      ([a, b]) => {
        const g = window.__kubb.game;
        const list = (g.items ?? []).filter((x) => x.kind === "kubb");
        const it = list[Math.floor(a * list.length)];
        const s = it && b < 0.7 ? g.screenOf(it) : null;
        return s ?? { x: 80 + a * 230, y: 250 + b * 300 };
      },
      [r(), r()],
    );
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(120);
  }
  if (await page.locator("[data-test=power-pick]").count()) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);
  }
  if (await page.locator("[data-test=power-tray]").count())
    await page.keyboard.press("Escape");
  return `buy ${id}`;
}
