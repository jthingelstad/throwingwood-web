// Local 4.1 peers. These full matches run in the browser suite, alongside the
// shorter Baseball case in the staged smoke tests.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test, before, after } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { baseballPeer } from "../../tools/baseball-peer.mjs";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { serve } from "./browser.mjs";

const available = existsSync(chromium.executablePath());
if (!available)
  console.log(
    "# tests/game/shared-modes-client.test.mjs SKIPPED: no Playwright Chromium",
  );
let local, site;
before(async () => {
  if (!available) return;
  local = await startPitchServer({
    stage4: true,
    modes: ["power", "speed", "baseball"],
    badges: true,
    verifier: true,
  });
  site = await serve({
    stage4: true,
    api: local.httpUrl,
    togo: true,
    args: ["--disable-renderer-backgrounding"],
  });
});
after(async () => {
  await site?.close();
  await local?.close();
});

async function player(
  t,
  variant,
  op,
  name,
  code,
  { legacy = null, favorite = null } = {},
) {
  const peer = baseballPeer(legacy ? undefined : site);
  t.after(peer.close);
  const ctx = await site.browser.newContext();
  let cookie;
  try {
    const { request } = ctx;
    const email = name + "-" + variant + "@example.test";
    const send = async (method, path, data) => {
      const r = await request[method](site.base + "/api/account/" + path, {
        data,
      });
      assert.ok(r.ok(), path + " " + r.status());
      return r.json();
    };
    await send("post", "start", { email, turnstile: "good" });
    const pin = /code: (\d{3} \d{3})/
      .exec(local.mails.at(-1).text)[1]
      .replace(" ", "");
    await send("post", "verify", { email, code: pin });
    const { account } = await send("put", "card", {
      name,
      king: "snow",
      city: null,
    });
    // One extra owned on this local test account. The server adds the
    // free eight and issues the signed card in the usual way.
    if (favorite) {
      await local.api.accountStore.put({
        pk: "acct#" + account.id,
        sk: "emotes",
        owned: ["popcorn-kubb"],
        rev: 3,
      });
      await send("put", "emotes/fav", { fav: [favorite] });
    }
    cookie =
      "tw_session=" +
      (await ctx.cookies()).find((c) => c.name === "tw_session").value;
  } finally {
    await ctx.close();
  }
  const opened = await peer.command({
    op,
    legacy,
    variant,
    code,
    cookie,
    apiUrl: local.apiUrl,
    pitchUrl: local.url,
  });
  return {
    ...opened,
    send: (op, args) => peer.command({ op, ...args }),
    ...(legacy
      ? {}
      : { favorite, page: site.browser.contexts().at(-1).pages()[0] }),
  };
}

async function checkRaceView(page) {
  const view = page.locator("[data-test=view]");
  await view.waitFor();
  // A personal best from the watcher's own races stays off this result.
  await page.evaluate(() =>
    localStorage.setItem("tw.speed.best.kingrace", "33700"),
  );
  assert.deepEqual(await page.locator(".sp-who").allTextContents(), [
    "Maple",
    "Aspen",
  ]);
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [1024, 700],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    // The rail height follows a ResizeObserver.
    const covered = await page.evaluate(async () => {
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      const hits = [];
      for (const control of document.querySelectorAll(
        ".view-tray, .menu-btn",
      )) {
        const a = control.getBoundingClientRect();
        for (const part of document.querySelectorAll(
          ".sp-time, .sp-who, .sp-track, .sp-batons",
        )) {
          const b = part.getBoundingClientRect();
          if (
            a.left < b.right &&
            a.right > b.left &&
            a.top < b.bottom &&
            a.bottom > b.top
          )
            hits.push(control.className + " over " + part.className);
        }
      }
      return hits;
    });
    assert.deepEqual(covered, [], `${width}×${height}: ${covered}`);
  }
  await view.click();
  assert.equal(await view.textContent(), "WIDE VIEW");
  await view.click();
}

for (const variant of ["kubb", "power", "speed"])
  test(
    "shared 4.1 " +
      variant +
      " plays through a checked result and a fresh rematch",
    { skip: !available },
    async (t) => {
      const host = await player(t, variant, "host", "Maple");
      const { code } = host;
      const guest = await player(t, variant, "join", "Aspen", code);
      const observer = await player(t, variant, "watch", "Cedar", code);
      const peers = [host, guest, observer];
      const status = async (check) => {
        let views;
        for (let i = 0; i < 200; i++) {
          views = await Promise.all(peers.map((p) => p.send("state")));
          const s = views[0];
          assert.equal(views[2].mayAct, false);
          if (
            s.hash &&
            views.every(
              (v) =>
                v.mode === "match" &&
                v.n === s.n &&
                v.seq === s.seq &&
                v.hash === s.hash &&
                v.variant === variant &&
                v.engine === "4.3.5",
            ) &&
            check(views)
          )
            return views;
          await delay(80);
        }
        assert.fail("Peers did not converge: " + JSON.stringify(views));
      };
      let bought = false,
        shots = 0;
      const race = variant === "speed";
      for (let i = 0; i < 48; i++) {
        const views = await status(
          (v) => v.every((s) => s.kind === "over") || v.some((s) => s.mayAct),
        );
        if (race && i === 0) {
          await checkRaceView(observer.page);
          assert.deepEqual(
            await host.page.locator(".sp-who").allTextContents(),
            ["You", "Aspen"],
          );
          assert.deepEqual(
            await guest.page.locator(".sp-who").allTextContents(),
            ["You", "Maple"],
          );
        }
        const actor = views.findIndex((s) => s.mayAct);
        if (actor < 0) break;
        const v = views[actor],
          p = peers[actor];
        if (race) assert.ok(v.lanes.A.left >= 0 && v.lanes.B.left >= 0);
        if (v.moves?.includes("bonus") && !bought) {
          await p.send("buy", { move: "bonus" });
          bought = true;
        } else if ((variant === "kubb" && shots > 0) || bought) {
          await p.send("resign");
          break;
        } else if (v.kind === "togo")
          await p.send("throw", { miss: actor === 1 });
        else if (v.kind === "throw") {
          await p.send("throw");
          shots++;
        } else await p.send(v.kind);
      }
      const [ended] = await status((v) => v.every((s) => s.kind === "over"));
      assert.ok(shots > 0);
      if (variant === "power") assert.ok(bought);
      if (race) {
        assert.ok(
          ["A", "B"].includes(ended.winner),
          "race winner in peer state",
        );
        assert.ok(
          [ended.lanes.A, ended.lanes.B].some(
            (l) => l.left === 0 && l.batons >= 6,
          ),
        );
        const who = ended.winner === "A" ? "Maple" : "Aspen";
        const card = observer.page.locator(".sp-end");
        assert.equal(
          await card.locator(".sp-end-title").textContent(),
          who + " wins",
        );
        assert.deepEqual(
          (await card.locator("tbody th").allTextContents()).sort(),
          ["Aspen", "Maple"],
        );
        assert.doesNotMatch(await card.innerText(), /\bYour?\b/);
      }
      // The last action can reach the third browser before the server
      // has queued the finished replay for its local verifier.
      let kept;
      for (let i = 0; i < 100; i++) {
        await local.verified();
        kept = await local.api.store.getGame(code, 1);
        if (kept?.checked) break;
        await delay(50);
      }
      assert.ok(kept?.checked?.ok, JSON.stringify(kept?.checked));
      const replay = JSON.parse(kept.data);
      assert.equal(replay.hash, ended.hash);
      assert.equal(replay.version, "4.3.5");
      if (bought)
        assert.ok(
          replay.log.some((e) => e.a.act === "buy" && e.a.move === "bonus"),
        );
      await guest.send("rematch");
      const [next] = await status((v) => v[0].n === 2);
      assert.equal(next.seq, 0);
    },
  );

test(
  "shared 4.1 baseball: the side that defended places a kubb left standing",
  { skip: !available },
  async (t) => {
    const host = await player(t, "baseball", "host", "Maple");
    const guest = await player(t, "baseball", "join", "Aspen", host.code);
    const watch = await player(t, "baseball", "watch", "Cedar", host.code);
    const peers = [host, guest, watch];
    // everyone on one position, and one of them to act (or `check`'s own)
    const settled = async (check = (all) => all.some((v) => v.mayAct)) => {
      let all;
      for (let i = 0; i < 250; i++) {
        all = await Promise.all(peers.map((p) => p.send("state")));
        const [a] = all;
        if (
          a.hash &&
          all.every((v) => v.hash === a.hash && v.seq === a.seq) &&
          check(all)
        )
          return all;
        await delay(60);
      }
      assert.fail("Peers did not converge: " + JSON.stringify(all));
    };
    // The first side to bat fells a kubb or two, which the other throws in and then misses.
    // A throw that means to miss can still fell one on its way, so the batter throws two
    // good ones in every half it bats, until the other side leaves a kubb standing.
    let batter = null,
      half = null,
      good = 0,
      earlier = 0,
      views;
    for (let i = 0; i < 100; i++) {
      views = await settled();
      const actor = views.findIndex((v) => v.mayAct);
      const v = views[actor];
      if (v.kind === "variant" && v.phase === "place") {
        if (actor === batter) break;
        // one the batter left standing, after a stray throw: the other side's to place
        earlier++;
      }
      if (v.kind === "throw") batter ??= actor;
      if (v.kind === "togo")
        await peers[actor].send("throw", { miss: actor === 1 });
      else if (v.kind === "throw") {
        if (half !== v.inning + v.half) {
          half = v.inning + v.half;
          good = 0;
        }
        const hit = v.toss || (actor === batter && good < 2);
        if (!v.toss) good++;
        await peers[actor].send("throw", { miss: !hit });
      } else await peers[actor].send(v.kind === "variant" ? v.phase : v.kind);
    }
    const [{ left }] = views;
    assert.ok(left > 0, JSON.stringify(views));
    // the side that defended is the one that batted first here
    assert.deepEqual(
      views.map((v) => v.mayAct),
      peers.map((_, i) => i === batter),
    );
    const card = (p) => p.page.locator("[data-test=place]");
    assert.equal(await card(peers[1 - batter]).count(), 0);
    assert.equal(await card(watch).count(), 0);
    for (let n = left; n > 0; n--) {
      const [now] = await settled(
        (all) => all[batter].mayAct && all[0].left === n,
      );
      // along the line first, then down: a place of the player's own, not the one offered
      await peers[batter].page.keyboard.press("ArrowRight");
      await peers[batter].send("place");
      const [then] = await settled((all) => all[0].seq > now.seq);
      assert.equal(then.left, n - 1);
      assert.notEqual(then.hash, now.hash);
    }
    const after = await settled();
    assert.equal(after[batter].mayAct, true);
    assert.equal(after[batter].kind, "throw");
    await peers[batter].send("resign");
    await settled((all) => all.every((v) => v.kind === "over"));
    let kept;
    for (let i = 0; i < 100; i++) {
      await local.verified();
      kept = await local.api.store.getGame(host.code, 1);
      if (kept?.checked) break;
      await delay(50);
    }
    assert.ok(kept?.checked?.ok, JSON.stringify(kept?.checked));
    const placed = JSON.parse(kept.data).log.filter((e) => e.a.act === "place");
    assert.equal(placed.length, earlier + left);
  },
);

for (const [legacy, version] of [
  ["3.2", "3.2.2"],
  ["3.3", "3.3.4"],
]) {
  test(
    "a 4.1 guest reopens a " + legacy + " Kubb match on its original engine",
    { skip: !available },
    async (t) => {
      const host = await player(
        t,
        "kubb",
        "host",
        legacy === "3.2" ? "Willow" : "Oak",
        undefined,
        { legacy },
      );
      const guest = await player(
        t,
        "kubb",
        "join",
        legacy === "3.2" ? "Larch" : "Elm",
        host.code,
      );
      const seats = [host, guest];
      async function settled(check) {
        let views;
        for (let i = 0; i < 200; i++) {
          views = await Promise.all(seats.map((p) => p.send("state")));
          const [a, b] = views;
          if (
            a.hash &&
            a.hash === b.hash &&
            a.seq === b.seq &&
            views.every((v) => v.mode === "match") &&
            check(views)
          ) {
            for (const v of views) assert.equal(v.engine, version);
            return views;
          }
          await delay(80);
        }
        assert.fail("Peers did not converge: " + JSON.stringify(views));
      }
      const views = await settled((v) => v.some((s) => s.mayAct));
      const actor = views.findIndex((s) => s.mayAct);
      await seats[actor].send("throw");
      const [played] = await settled(([s]) => s.seq > views[0].seq);
      await guest.send("reconnect");
      const [resumed] = await settled(([s]) => s.seq >= played.seq);
      assert.equal(resumed.hash, played.hash);
    },
  );
}

test(
  "players and a watcher take their owned emotes through Play something else",
  { skip: !available },
  async (t) => {
    const enter = (op, name, favorite, code) =>
      player(t, "power", op, name, code, { favorite });
    const host = await enter("host", "Larch", "popcorn-kubb");
    const guest = await enter("join", "Grove", "crown-tip", host.code);
    const watch = await enter("watch", "Yew", "pitch-wave", host.code);
    const peers = [host, guest, watch];
    const state = async (check) => {
      let all;
      for (let i = 0; i < 150; i++) {
        all = await Promise.all(peers.map((x) => x.send("state")));
        if (check(all)) return all;
        await delay(60);
      }
      assert.fail("Waiting for peers: " + JSON.stringify(all));
    };
    const pick = async ({ page, favorite }) => {
      await page.waitForFunction(() => {
        const k = window.__kubb;
        return (k?.pitch?.emoteMine ?? k?.emotes?.mine)?.fav?.length;
      });
      await page.click("[data-test=emote-button]");
      const ids = (sel) =>
        page
          .locator(sel + " .emote-tile")
          .evaluateAll((x) => x.map((e) => e.dataset.emote));
      await page.waitForSelector("[data-test=emote-picker]");
      assert.deepEqual(await ids("[data-test=emote-quick]"), [favorite]);
      const all = await ids("[data-test=emote-picker]");
      assert.equal(new Set(all).size, 9);
      assert.ok(all.includes("popcorn-kubb"));
      await page.click(
        '[data-test=emote-quick] [data-emote="' + favorite + '"]',
      );
    };
    const shown = (player, place, id) =>
      player.page.waitForSelector(
        "[data-test=emote-" + place + '][data-emote="' + id + '"]',
        { timeout: 4000 },
      );
    // Each throws once their own screen has the turn: the other's throw may still be
    // playing there when the one who made it is done.
    const throwToGo = async () => {
      for (const [who, how] of [
        [host, undefined],
        [guest, { miss: true }],
      ]) {
        await state((all) => all[peers.indexOf(who)].mayAct);
        await who.send("throw", how);
      }
    };
    const { code } = host;
    for (const [current, next] of [
      ["power", "speed"],
      ["speed", "baseball"],
      ["baseball", "kubb"],
    ]) {
      const views = await state(
        (all) =>
          all.every(
            (x) =>
              x.mode === "match" && x.code === code && x.variant === current,
          ) && all.some((x) => x.mayAct),
      );
      assert.deepEqual(
        views.map((x) => x.observing),
        [false, false, true],
      );
      for (const who of peers) {
        await pick(who);
        if (who === watch)
          await Promise.all(
            [host, guest].map((p) => shown(p, "crowd", who.favorite)),
          );
        else await shown(who === host ? guest : host, "far", who.favorite);
      }
      if (current === "baseball") {
        await throwToGo();
        const choice = await state((all) =>
          all.some((x) => x.kind === "variant" && x.mayAct),
        );
        await peers[choice.findIndex((x) => x.mayAct)].send("choose");
      }
      const active = await state((all) =>
        all.some((x) => x.kind === "throw" && x.mayAct),
      );
      await peers[active.findIndex((x) => x.mayAct)].send("resign");
      const end = await state((all) => all.every((x) => x.kind === "over"));
      if (current === "speed") {
        const result = watch.page.locator(".sp-end");
        await result.locator(".sp-end-title").waitFor();
        assert.doesNotMatch(await result.innerText(), /\bYour?\b/);
        assert.match(
          await result.locator(".sp-end-why").innerText(),
          /^(Larch|Grove) left the race$/,
        );
      }
      const moved = await peers[end.findIndex((x) => x.isHost)].send("move", {
        variant: next,
      });
      assert.equal(moved.code, code, "the group stays on its pitch");
    }
    // Kubb's own end card has the same way on
    const kubb = await state((all) =>
      all.every(
        (x) =>
          x.mode === "match" &&
          x.code === code &&
          x.variant === "kubb" &&
          x.kind === "togo",
      ),
    );
    assert.deepEqual(
      kubb.map((x) => x.observing),
      [false, false, true],
    );
    await throwToGo();
    const thrower = await state((all) =>
      all.some((x) => x.kind === "throw" && x.mayAct),
    );
    await peers[thrower.findIndex((x) => x.mayAct)].send("resign");
    const over = await state((all) => all.every((x) => x.kind === "over"));
    const last = await peers[over.findIndex((x) => x.isHost)].send("move", {
      variant: "power",
    });
    assert.equal(last.code, code);
    await state((all) =>
      all.every(
        (x) =>
          x.variant === "power" && x.code === last.code && x.mode === "match",
      ),
    );
    // Kubb 99 is solo, including the player's own emote bubble.
    await host.page.goto(
      site.base +
        "/p/k7m2qx4pz9ab?solo=1&variant=speed&game=many&play=1&nohowto=1&social=emotes",
    );
    await host.page.waitForFunction(
      () => window.__kubb?.game?.racing && window.__kubb.game.raceNow() > 250,
    );
    await pick(host);
    await shown(host, "near", host.favorite);
  },
);
