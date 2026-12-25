// Every generated name fits wherever the web draws one (the engine's docs/NAMES.md
// section 8: "Each client measures its widest name in its own font"). In a real browser
// with the game's own fonts loaded, every name the engine can make (names.all, players
// and teams) is measured in the type of: the name row's text (NAME_FIT.text), each
// word's button in the name picker (NAME_FIT.word), Settings' guest name, the lobby's team title, and the
// header, whose name breaks between words, so its widest word must fit the narrowest
// header's name (a phone held upright, beside the two numbers and MENU). The longest
// name in characters is not the widest, so all are measured.
// Skipped with a notice when Playwright's Chromium is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { serve, open, SOCIAL_OFF } from "./browser.mjs";
import { NAME_FIT } from "../../src/ui/name-row.ts";

let available = false;
try {
  available = fs.existsSync(chromium.executablePath());
} catch {
  available = false;
}
if (!available)
  console.log(
    "# tests/game/names-fit-client.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
  );
const browserTest = available ? test : test.skip;

let env;
before(async () => {
  if (!available) return;
  env = await serve({ build: true });
});
after(async () => {
  if (env) await env.close();
});

browserTest(
  "the widest name and word, measured in the game's fonts, fit the name row, the lobby and the rail",
  async () => {
    // Settings' steppers are its name row's while `names` is off (on, the reels): the
    // switch-off path, the site's file with every social part off
    const page = await open(env, "/settings/", "portrait", {
      prefs: {},
      routes: SOCIAL_OFF,
    });
    try {
      await page.waitForSelector("[data-test=settings-name-text]");
      const m = await page.evaluate(async () => {
        await document.fonts.ready;
        const { names } = window.__kubb;
        const all = {
          player: names.all("player"),
          team: names.all("team"),
        };
        const ui = document.getElementById("ui");
        // an element of a class, in the page, for its computed type
        const probe = (html) => {
          const box = document.createElement("div");
          box.style.position = "absolute";
          box.style.visibility = "hidden";
          box.innerHTML = html;
          ui.append(box);
          return box;
        };
        const fontOf = (el) => {
          const c = getComputedStyle(el);
          return `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
        };
        const ctx = document.createElement("canvas").getContext("2d");
        const widest = (font, list, upper = false) => {
          ctx.font = font;
          let best = { w: 0, s: "" };
          for (const s of list) {
            const t = upper ? s.toUpperCase() : s;
            const w = ctx.measureText(t).width;
            if (w > best.w) best = { w, s: t };
          }
          return best;
        };
        // the name picker's type (src/ui/name-row.ts: the name's text and a word's
        // button, in the lobby and the profile's editor); Settings' guest row is the
        // name beside its face and SHUFFLE (the 3.0 polish's Settings board)
        const text = probe('<span class="name-text">X</span>').firstChild;
        const pick = probe('<button class="name-word">X</button>').firstChild;
        const guest = document.querySelector("[data-test=settings-name-text]");
        const words = new Set();
        for (const s of [...all.player, ...all.team])
          for (const w of s.split(" ")) words.add(w);
        const rail = probe(
          '<div class="hud hud-rail"><div class="rail-what">TURN 12 · BATON 6 OF 6</div><div class="rail-name">X</div><div class="rail-score"><span class="rail-n team-a">10</span><span class="rail-n team-b">10</span></div><div class="rail-menu"><button class="btn small menu-btn">MENU</button></div></div>',
        );
        const railEl = rail.firstChild;
        const railName = rail.querySelector(".rail-name");
        const rc = getComputedStyle(railEl);
        // the header's room for its name on this screen: its max width less padding,
        // border, the two numbers, MENU and the gaps between them
        const railRoom =
          parseFloat(rc.maxWidth) -
          parseFloat(rc.paddingLeft) -
          parseFloat(rc.paddingRight) -
          parseFloat(rc.borderLeftWidth) -
          parseFloat(rc.borderRightWidth) -
          rail.querySelector(".rail-score").getBoundingClientRect().width -
          rail.querySelector(".rail-menu").getBoundingClientRect().width -
          2 * parseFloat(rc.columnGap);
        const title = probe('<p class="team-title">X</p>').firstChild;
        const pc = getComputedStyle(pick);
        return {
          counts: { player: all.player.length, team: all.team.length },
          textFont: fontOf(text),
          name: widest(fontOf(text), [...all.player, ...all.team]),
          word: widest(fontOf(pick), [...words]),
          pickPad:
            parseFloat(pc.paddingLeft) +
            parseFloat(pc.paddingRight) +
            parseFloat(pc.borderLeftWidth) +
            parseFloat(pc.borderRightWidth),
          pickMin: parseFloat(pc.minWidth),
          team: widest(fontOf(title), all.team),
          railWord: widest(fontOf(railName), [...words]),
          railRoom,
          textMin: parseFloat(getComputedStyle(text).minWidth),
          rowWidth: document
            .querySelector("[data-test=settings-name-row]")
            .getBoundingClientRect().width,
          guestWord: widest(fontOf(guest), [...words]),
          guestRoom: guest.getBoundingClientRect().width,
          fontsLoaded: [...document.fonts].filter((f) => f.status === "loaded")
            .length,
        };
      });
      console.log(
        `# widest name ${JSON.stringify(m.name)}; widest word ${JSON.stringify(m.word)}; widest rail word ${JSON.stringify(m.railWord)} in ${m.railRoom} px; ${m.counts.player} player and ${m.counts.team} team names`,
      );
      assert.ok(m.counts.player > 4000 && m.counts.team > 6000);
      assert.ok(m.fontsLoaded > 0, "the game's fonts are loaded");
      // the name row's text: the widest name within NAME_FIT.text, which the row keeps
      // as its least width, and the row has that room on a phone
      assert.ok(m.name.w <= NAME_FIT.text, JSON.stringify(m.name));
      assert.equal(m.textMin, NAME_FIT.text);
      assert.ok(m.rowWidth >= NAME_FIT.text, `row ${m.rowWidth}`);
      // a stepper's word box shows its widest word with its padding
      assert.ok(m.word.w + m.pickPad <= NAME_FIT.word, JSON.stringify(m.word));
      assert.ok(m.pickMin >= m.word.w + m.pickPad, `stepper ${m.pickMin}`);
      // Settings' guest name breaks between words: each word fits beside the face
      assert.ok(m.guestWord.w <= m.guestRoom, JSON.stringify(m.guestWord));
      // the lobby's team title fits a team's column on a phone
      assert.ok(m.team.w <= m.rowWidth, JSON.stringify(m.team));
      // the header breaks the name between words: each word fits the narrowest one
      assert.ok(m.railWord.w <= m.railRoom, JSON.stringify(m.railWord));
      assert.deepEqual(page.errors, []);
    } finally {
      await page.context().close();
    }
  },
);

// The score strip on the smallest phones, upright and on its side: neither side's kubbs
// lie over the other's, the turn stands on one line beside any name (a long one is cut),
// and six winners' faces leave the end card's sentence its width (QA 2026-12-21).
for (const [width, height] of [
  [568, 320],
  [320, 568],
])
  browserTest(
    `at ${width} by ${height} both sides' kubbs, the turn and six winners fit`,
    async () => {
      const page = await open(
        env,
        "/p/abcdefgh?solo=1&play=1&nohowto=1",
        "portrait",
        { context: { viewport: { width, height } }, routes: SOCIAL_OFF },
      );
      try {
        await page.waitForFunction(
          () =>
            window.__kubb?.game?.mode === "match" &&
            document.querySelector("[data-test=strip-them] .pip"),
        );
        const m = await page.evaluate(async () => {
          await document.fonts.ready;
          const box = (sel, all = document.querySelectorAll(sel)) => {
            const rs = [...all].map((e) => e.getBoundingClientRect());
            return {
              left: Math.min(...rs.map((r) => r.left)),
              right: Math.max(...rs.map((r) => r.right)),
            };
          };
          const name = document.querySelector(".rail-name-text");
          const what = document.querySelector("[data-test=rail-what]");
          const lines = {};
          for (const n of ["Early Elm", "Ada, Beginner Bot & Beginner Bot 2"]) {
            name.textContent = n;
            what.textContent = "Turn 1 · baton 1 of 2";
            const line = parseFloat(getComputedStyle(what).lineHeight);
            lines[n] = what.getBoundingClientRect().height / line;
          }
          // words that wrap whatever the name is leave a short name whole (2026-12-25)
          const pill = name.closest(".strip-pill");
          pill.classList.add("wraps");
          name.textContent = "Maple Fox";
          what.textContent =
            "Turn 2 · baton 4 of 6 · 2 field kubbs · easy throw";
          const whole = name.scrollWidth <= name.clientWidth + 1;
          pill.classList.remove("wraps");
          // the end card's line with six faces, in the card's own styles
          const line = (n) => {
            const card = document.createElement("div");
            card.className = "card winner end-card";
            card.innerHTML = `<div class="end-line"><span class="end-faces">${'<span class="end-person"><i class="face"></i></span>'.repeat(n)}</span><p class="end-how">Team B toppled the king on turn 8. You had 7 kubbs left.</p></div>`;
            document.getElementById("ui").append(card);
            const r = (s) => card.querySelector(s).getBoundingClientRect();
            const out = {
              under: r(".end-how").top >= r(".end-faces").bottom,
              how: r(".end-how").width,
              card: card.getBoundingClientRect().width,
            };
            card.remove();
            return out;
          };
          return {
            us: box("[data-test=strip-us] .pip"),
            them: box("[data-test=strip-them] .pip"),
            lines,
            whole,
            six: line(6),
            one: line(1),
          };
        });
        assert.ok(m.us.right < m.them.left, JSON.stringify(m));
        assert.ok(m.whole, "Maple Fox is whole beside words on two lines");
        for (const [n, l] of Object.entries(m.lines))
          assert.ok(l < 1.5, `${n}: ${l} lines`);
        assert.ok(m.six.under, JSON.stringify(m.six));
        assert.ok(m.six.how > m.six.card / 2, JSON.stringify(m.six));
        assert.ok(!m.one.under, JSON.stringify(m.one));
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    },
  );
