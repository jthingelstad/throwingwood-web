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
    modes: ["power", "speed"],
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

async function player(t, variant, op, name, code, legacy = null) {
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
    };
    await send("post", "start", { email, turnstile: "good" });
    const pin = /code: (\d{3} \d{3})/
      .exec(local.mails.at(-1).text)[1]
      .replace(" ", "");
    await send("post", "verify", { email, code: pin });
    await send("put", "card", { name, king: "snow", city: null });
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
  return { ...opened, send: (op, args) => peer.command({ op, ...args }) };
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
                v.engine === "4.1.0",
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
      if (race)
        assert.ok(
          ["A", "B"].includes(ended.winner),
          "race winner in peer state",
        );
      if (race)
        assert.ok(
          [ended.lanes.A, ended.lanes.B].some(
            (l) => l.left === 0 && l.batons >= 6,
          ),
        );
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
      assert.equal(replay.version, "4.1.0");
      if (bought)
        assert.ok(
          replay.log.some((e) => e.a.act === "buy" && e.a.move === "bonus"),
        );
      await guest.send("rematch");
      const [next] = await status((v) => v[0].n === 2);
      assert.equal(next.seq, 0);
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
        legacy,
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
