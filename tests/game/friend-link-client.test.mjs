// A friend's link to a mode's game, opened by a guest, by somebody with an account and no
// profile yet, and by one who has both; and a guest's own pitch of a mode, from Home to the
// next game.
// The page, api and pitch server are this machine's.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import {
  modesAnswer,
  makePitch,
  modeGames,
  play,
  serve,
  VIEWPORTS,
  played,
} from "./browser.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const available = fs.existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/friend-link-client.test.mjs SKIPPED: no Playwright Chromium",
  );
const browserTest = available ? test : test.skip;

let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({ stage4: true, verifier: true });
  site = await serve({ stage4: true, api: local.httpUrl });
});
after(async () => {
  if (site) await site.close();
  if (local) await local.close();
});

async function player(name, card, { fresh = false } = {}) {
  const ctx = await site.browser.newContext(VIEWPORTS.portrait);
  if (!fresh) await played(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  const send = async (method, path, data) => {
    const r = await page.request[method](`${site.base}/api/${path}`, { data });
    assert.ok(r.ok(), `${path} ${r.status()}`);
    return r.json();
  };
  const email = `${name}@example.test`;
  await send("post", "account/start", { email, turnstile: "good" });
  const code = /code: (\d{3} \d{3})/
    .exec(local.mails.at(-1).text)[1]
    .replace(" ", "");
  await send("post", "account/verify", { email, code });
  if (card)
    await send("put", "account/card", { name, king: "snow", city: null });
  return page;
}

const joined = (page) =>
  page.waitForFunction(
    () => window.__kubb?.pitch?.room?.status === "open",
    null,
    { timeout: 30000 },
  );

for (const variant of ["baseball", "power"])
  browserTest(
    `${variant}: an account with no profile yet opens a friend's link and is in the game`,
    async () => {
      const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
      const host = await player(`Hazel${variant}`, true);
      const guest = await player(`Larch${variant}`, false);
      try {
        await host.goto(
          `${site.base}/p/k7m2qx4pz9ab?variant=${variant}&make=1${more}`,
        );

        await makePitch(host);
        await joined(host);
        const code = await host.evaluate(() => window.__kubb.pitch.code);
        await guest.goto(`${site.base}/p/${code}?variant=${variant}${more}`);
        await joined(guest);
        await host.waitForFunction(
          () => window.__kubb.pitch.room.members.length === 2,
        );
        assert.deepEqual([...host.errors, ...guest.errors], []);
      } finally {
        await host.context().close();
        await guest.context().close();
      }
    },
  );

const MORE = () =>
  `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
// a page signed out: `fresh` has never played
async function guestPage({ fresh = false } = {}) {
  const ctx = await site.browser.newContext(VIEWPORTS.portrait);
  if (!fresh) await played(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  return page;
}
const inMatch = (page) =>
  page.waitForFunction(
    () => window.__kubb?.pitch?.state?.().mode === "match",
    null,
    { timeout: 30000 },
  );
const seat = (page) =>
  page.evaluate(() => !!window.__kubb.pitch.state().playing);

browserTest(
  "a guest opens an account's link: the welcome, not a wall; playing or watching is theirs to say",
  async () => {
    const host = await player("Hazelgrove", true);
    const [guest, watcher] = [
      await guestPage({ fresh: true }),
      await guestPage({ fresh: true }),
    ];
    try {
      await host.goto(
        `${site.base}/p/k7m2qx4pz9ab?variant=power&make=1${MORE()}`,
      );

      await makePitch(host);
      await joined(host);
      const code = await host.evaluate(() => window.__kubb.pitch.code);
      const link = `${site.base}/p/${code}?variant=power${MORE()}`;
      for (const page of [guest, watcher]) {
        await page.goto(link);
        const card = page.locator("[data-test=welcome]");
        await card.waitFor({ timeout: 30000 });
        // (who is there comes with the pitch, a moment after the card)
        await card.getByText(/Hazelgrove/i).waitFor({ timeout: 30000 });
        assert.match(await card.innerText(), /Power Kubb/i);
        // the mode's own picture, drawn
        await page.waitForFunction(
          () =>
            document.querySelector("[data-test=welcome] .welcome-scene img")
              ?.naturalWidth > 0,
        );
      }
      // nobody took the free side by only looking
      assert.equal(
        await host.evaluate(() => window.__kubb.pitch.state().mode),
        "lobby",
      );
      await watcher.click("[data-test=welcome-watch]");
      await guest.click("[data-test=welcome-join]");
      await play(host);
      for (const page of [host, guest, watcher]) await inMatch(page);
      assert.deepEqual([await seat(guest), await seat(watcher)], [true, false]);
      assert.deepEqual(
        [...host.errors, ...guest.errors, ...watcher.errors],
        [],
      );
    } finally {
      for (const page of [host, guest, watcher]) await page.context().close();
    }
  },
);

browserTest(
  "one person alone starts a shared Kubb 99 against seven computers, and a START refused says so",
  async () => {
    const host = await player("Birchgrove", true);
    try {
      await host.goto(`${site.base}/p/?make=1&variant=speed${MORE()}`);
      // (the pitch first, then which of Speed Kubb's games)
      await makePitch(host);
      await host.click("[data-test=game-many]");
      await joined(host);
      const go = host.locator("[data-test=lobby-start]");
      await go.waitFor({ timeout: 15000 });
      // refused with a code the page has no words for: never a START that does nothing
      await host.evaluate(() => {
        const { room } = window.__kubb.pitch;
        const real = room.start;
        let left = 4;
        room.start = (m) =>
          left-- > 0
            ? Promise.reject(Object.assign(new Error("No."), { code: "new" }))
            : real.call(room, m);
      });
      await go.click();
      await host
        .getByText("The match could not start. Try again.")
        .waitFor({ timeout: 15000 });
      await go.click();
      await inMatch(host);
      const names = await host.evaluate(() =>
        Object.values(window.__kubb.pitch.match.players).map((p) => p[0].name),
      );
      assert.equal(names.length, 8);
      assert.equal(names.at(-1), "Beginner Bot 7");
    } finally {
      await host.context().close();
    }
  },
);

browserTest(
  "Play a friend from Home: a King Race in the player's Backyard with a guest, then both on to Baseball there",
  async () => {
    const host = await player("Backyarder", true);
    const guest = await guestPage();
    try {
      await host.goto(`${site.base}/p/?make=1&friend=1&variant=speed${MORE()}`);
      // (Speed Kubb has two games to play with a friend, and asks which)
      await host.click("[data-test=game-kingrace]");
      await joined(host);
      const code = await host.evaluate(() => window.__kubb.pitch.code);
      assert.equal(
        await host.evaluate(() => window.__kubb.pitch.record.backyard),
        true,
      );
      // nobody is here yet, so the link to send is up; it is closed for good
      const link = host.locator("[data-test=share-link]");
      await link.waitFor();
      assert.match(await link.textContent(), new RegExp(`/p/${code}`));
      await host.click("[data-test=share-close]");
      await guest.goto(`${site.base}/p/${code}?variant=speed${MORE()}`);
      await play(host);
      assert.equal(await link.count(), 0);
      for (const page of [host, guest]) await inMatch(page);
      assert.deepEqual([await seat(host), await seat(guest)], [true, true]);

      // over by giving up; the end card offers to sign in, and needs nothing
      for (const part of ["menu", "menu-resign", "resign-yes"])
        await guest.click(`[data-test=${part}]`);
      await guest
        .locator("[data-test=speed-end]")
        .getByText("Sign in and games like this earn badges.")
        .waitFor({ timeout: 30000 });
      const end = host.locator("[data-test=speed-end]");
      await end.getByRole("button", { name: /something else/i }).click();
      await host.click("[data-test=other-baseball]");
      for (const page of [host, guest])
        await page.waitForURL(/variant=baseball/, { timeout: 30000 });
      await play(host);
      for (const page of [host, guest]) {
        await inMatch(page);
        assert.equal(await page.locator("[data-test=welcome]").count(), 0);
        assert.equal(await seat(page), true);
      }
      const next = await host.evaluate(() => window.__kubb.pitch.record);
      assert.equal(next.code, code, "the same pitch");
      assert.deepEqual([...host.errors, ...guest.errors], []);
    } finally {
      for (const page of [host, guest]) await page.context().close();
    }
  },
);

browserTest(
  "Play something else keeps the players playing and the host the host, however fast the third one's page is",
  async () => {
    const [host, seated, third] = [
      await player("Hazelmove", true),
      await guestPage(),
      await guestPage(),
    ];
    const all = [host, seated, third];
    try {
      await host.goto(`${site.base}/p/?make=1&variant=power${MORE()}`);

      await makePitch(host);
      await joined(host);
      const code = await host.evaluate(() => window.__kubb.pitch.code);
      // (the third one only watches: there is a place for everybody)
      for (const [page, only] of [
        [seated, ""],
        [third, "&observe=1"],
      ])
        await page.goto(`${site.base}/p/${code}?variant=power${only}${MORE()}`);
      await play(host);
      for (const page of all) await inMatch(page);
      // from here on the players' pages are the slow ones
      for (const page of [host, seated])
        await page.route("**/p/*", async (route) => {
          await new Promise((done) => setTimeout(done, 700));
          await route.continue();
        });
      const seats = () => Promise.all(all.map(seat));
      const isHost = () =>
        Promise.all(
          all.map((p) => p.evaluate(() => window.__kubb.pitch.room.isHost())),
        );
      assert.deepEqual(await seats(), [true, true, false]);
      const moveTo = async (id) => {
        await host.evaluate(() => window.__kubb.pitch.playOther()());
        await host.click(`[data-test=other-${id}]`);
        // the same pitch, and every page follows it
        for (const page of all)
          await page.waitForFunction(
            ([id, code]) => {
              const p = window.__kubb?.pitch;
              return (
                p?.room?.status === "open" &&
                p.code === code &&
                (p.variant ?? "kubb") === id &&
                p.room.doc?.teams?.A?.length === 1 &&
                p.room.doc.teams.B.length === 1
              );
            },
            [id, code],
            { timeout: 30000 },
          );
        assert.deepEqual(await isHost(), [true, false, false]);
      };

      // the side to throw gives up, so the match ends there and then
      const giveUp = async () => {
        // (the menu offers RESIGN once the page has the game itself)
        for (const page of [host, seated])
          await page.waitForFunction(() => window.__kubb.game.need?.setup);
        for (const page of [host, seated])
          if (await page.evaluate(() => window.__kubb.pitch.state().mayAct)) {
            for (const part of ["menu", "menu-resign", "resign-yes"])
              await page.click(`[data-test=${part}]`);
            break;
          }
        await host.waitForFunction(
          () => window.__kubb.game.need?.kind === "over",
          null,
          { timeout: 30000 },
        );
      };

      // between modes
      await giveUp();
      await moveTo("speed");
      await play(host);
      for (const page of all) await inMatch(page);
      assert.deepEqual(await seats(), [true, true, false]);

      // back to Kubb, and from its lobby into a mode again
      await giveUp();
      await moveTo("kubb");
      await moveTo("baseball");
      await play(host);
      for (const page of all) await inMatch(page);
      assert.deepEqual(await seats(), [true, true, false]);
      assert.deepEqual(
        all.flatMap((p) => p.errors),
        [],
      );
    } finally {
      for (const page of all) await page.context().close();
    }
  },
);

browserTest("a link that lost its mode still opens the game", async () => {
  const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
  const host = await player("Hazelnut", true);
  const guest = await player("Larchwood", true);
  try {
    await host.goto(
      `${site.base}/p/k7m2qx4pz9ab?variant=baseball&make=1${more}`,
    );

    await makePitch(host);
    await joined(host);
    const code = await host.evaluate(() => window.__kubb.pitch.code);
    await guest.goto(`${site.base}/p/${code}?1${more}`);
    await guest.waitForURL(/variant=baseball/, { timeout: 30000 });
  } finally {
    await host.context().close();
    await guest.context().close();
  }
});

for (const variant of ["baseball", "power", "speed"])
  browserTest(
    `${variant}: a new player finds a friend's running game again from Home, after a reload and on a second device`,
    async () => {
      const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
      const host = await player(`Hazelrun${variant}`, true);
      const guest = await player(`Larchrun${variant}`, true, { fresh: true });
      const second = await site.browser.newContext(VIEWPORTS.portrait);
      try {
        await host.goto(
          `${site.base}/p/k7m2qx4pz9ab?variant=${variant}&make=1${more}`,
        );
        await makePitch(host);
        if (variant === "speed") await host.click("[data-test=game-kingrace]");
        await joined(host);
        const code = await host.evaluate(() => window.__kubb.pitch.code);
        await guest.goto(`${site.base}/p/${code}?variant=${variant}${more}`);
        // (a device that has never played is welcomed, signed in too, as to a Kubb pitch)
        await guest.click("[data-test=welcome-join]");
        await joined(guest);
        await play(host);
        await guest.waitForFunction(
          () => window.__kubb.pitch.state().mode === "match",
          null,
          { timeout: 30000 },
        );

        // from Home to the game's row, and by it into the same match
        const wayBack = async (page) => {
          // (a reload keeps the games, with the modes behind them)
          await page.waitForSelector("[data-test=modes]", {
            state: "attached",
            timeout: 15000,
          });
          for (let i = 0; i < 4; i++) {
            const now = await page.evaluate(() =>
              JSON.parse(localStorage.getItem("kubb:mode") ?? "null"),
            );
            if (now === variant) break;
            await page.click("[data-test=modes-next]");
          }
          await modeGames(page);
          const row = page.locator(`[data-test=mode-game][href*="${code}"]`);
          await row.waitFor({ timeout: 15000 });
          return row;
        };
        await guest.goto(`${site.base}/play/?social=accounts`);
        await wayBack(guest);
        await guest.reload();
        await wayBack(guest);

        // the same account on a device that has never played
        await second.addCookies(await guest.context().cookies());
        const other = await second.newPage();
        await other.goto(`${site.base}/play/?social=accounts`);
        const row = await wayBack(other);
        const href = await row.getAttribute("href");
        await other.goto(
          `${new URL(href, site.base)}${href.includes("?") ? "" : "?1"}${more}`,
        );
        await other.waitForFunction(
          () => window.__kubb?.pitch?.state?.().mode === "match",
          null,
          { timeout: 30000 },
        );
        assert.equal(
          await other.evaluate(() => !!window.__kubb.pitch.state().playing),
          true,
          "in their own seat",
        );
      } finally {
        await second.close();
        await host.context().close();
        await guest.context().close();
      }
    },
  );

browserTest(
  "a shared game under way can be finished after its mode is paused, from Home",
  async () => {
    const more = `&social=accounts&nohowto=1&pitchserver=${encodeURIComponent(local.url)}`;
    const host = await player("Hazelstop", true);
    const guest = await player("Larchstop", true);
    try {
      await host.goto(
        `${site.base}/p/k7m2qx4pz9ab?variant=power&make=1${more}`,
      );

      await makePitch(host);
      await joined(host);
      const code = await host.evaluate(() => window.__kubb.pitch.code);
      await guest.goto(`${site.base}/p/${code}?variant=power${more}`);
      await joined(guest);
      await play(host);
      await guest.waitForFunction(
        () => window.__kubb.pitch.state().mode === "match",
        null,
        { timeout: 20000 },
      );
      // paused: Power, with this game; and Baseball, with none
      await modesAnswer(guest, () => ({
        engine: "4.1",
        public: ["speed"],
        beta: [],
        disabled: ["baseball", "power"],
      }));
      await guest.goto(`${site.base}/play/?social=accounts`);
      await guest.click("[data-test=mode-now]");
      const modes = guest.locator("[data-test=modes-all] [data-mode]");
      await guest
        .locator("[data-test=modes-all] [data-mode=power]")
        .waitFor({ timeout: 15000 });
      assert.ok(
        !(
          await modes.evaluateAll((l) => l.map((b) => b.dataset.mode))
        ).includes("baseball"),
      );
      await guest.click("[data-test=modes-all] [data-mode=power]");
      assert.equal(await guest.locator("[data-test=mode-friend]").count(), 0);
      const playIt = guest.locator("[data-test=mode-play]");
      assert.match(await playIt.getAttribute("href"), new RegExp(`/p/${code}`));
      await guest.goto(
        new URL(await playIt.getAttribute("href"), site.base).href +
          more.replace("&social=accounts", ""),
      );
      await joined(guest);
      await guest.waitForFunction(
        () => window.__kubb.pitch.state().mode === "match",
        null,
        { timeout: 20000 },
      );
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  },
);
