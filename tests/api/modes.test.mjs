// Game modes on the api (backend/api/API.md "Modes"): a mode's pitch made by an account or
// a guest, and a client that says nothing about modes answered byte for byte as if no
// mode's pitch were there.
import { WORDS } from "../../backend/api/words/index.ts";
import { createModeChecks, waitAfter } from "../../backend/api/mode-checks.ts";
import { memoryAccountsStore } from "../../backend/api/accounts-store.ts";
import { gameId, sentId } from "../../backend/api/game-id.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { setChipsStop } from "../../backend/api/chips-stop.ts";
import { modePolicy } from "../../backend/pitch-server/mode-policy.ts";
import {
  mayKeepHome,
  readModes,
  grantModes,
  revokeModes,
} from "../../backend/api/modes-flag.ts";
import { LIMITS, shareProblem, startsMode } from "../../backend/api/checks.ts";
import { SOCIAL_LIMITS } from "../../backend/api/social.ts";
import { MODE_CHIPS, placeChips } from "../../backend/api/mode-chips.ts";
import { seatCommitment, seatProof } from "../../backend/api/badges.ts";
import { MODES } from "../../backend/pitch-server/variants.ts";
import { OPEN_MODES } from "../open-modes.mjs";
import { T0, setup } from "./pitch-setup.mjs";

const MINUTE = 60_000;
const both = (name, fn, options = () => ({})) => {
  for (const kind of ["memory", "dynamo"])
    test(`${kind}: ${name}`, () => fn(setup({ kind, ...options() })));
};

both("any account makes a mode's pitch, whatever its list says", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const made = await s.make(cookie, {
    variant: "baseball",
    pin: "1234",
  });
  assert.equal(made.status, 201);
  const p = made.json.pitch;
  assert.deepEqual(
    [p.variant, p.mode, p.open, p.scene, p.listed, p.pinCode, p.mine],
    ["baseball", "invite", false, "ballpark", false, "1234", true],
  );
  // the pitch server is told
  assert.equal((await s.record(p.code)).json.pitch.variant, "baseball");
  // a scene is the mode's own, its first for none, and never another's either way
  const at = await s.make(cookie, {
    variant: "baseball",
    scene: "ballpark",
  });
  assert.equal(at.json.pitch.scene, "ballpark");
  assert.equal(
    (await s.record(at.json.pitch.code)).json.pitch.scene,
    "ballpark",
  );
  const refused = async (body, status, error, who = cookie) => {
    const r = await s.make(who, body);
    assert.deepEqual([r.status, r.json.error], [status, error]);
  };
  await refused({ variant: "cricket" }, 400, "bad-variant");
  await refused({ variant: 7 }, 400, "bad-variant");
  await refused({ variant: "baseball", mode: "open" }, 400, "bad-mode");
  await refused({ variant: "baseball", scene: "mars" }, 400, "bad-scene");
  await refused({ variant: "baseball", scene: "forge" }, 400, "bad-scene");
  for (const { scenes } of Object.values(MODES))
    for (const scene of scenes) await refused({ scene }, 400, "bad-scene");
  // a mode of several games is told which; one without them takes none
  await refused({ variant: "baseball", game: "kingrace" }, 400, "bad-game");
  await refused({ variant: "speed", game: "marathon" }, 400, "bad-game");
  const race = await s.make(cookie, { variant: "speed", game: "kingrace" });
  assert.deepEqual(
    [race.json.pitch.scene, race.json.pitch.game],
    ["speedway", "kingrace"],
  );
  assert.equal(
    (await s.record(race.json.pitch.code)).json.pitch.game,
    "kingrace",
  );
  assert.equal("game" in p, false);
  await refused({ variant: "baseball" }, 401, "signed-out", null);
  // no `pitch-make` line on the dashboards
  assert.deepEqual(
    s.lines.filter((l) => l.event === "product" && l.action === "pitch-make"),
    [],
  );
});

both(
  "a guest makes a Quick Pitch in a mode, on Kubb's Quick Pitch's own terms",
  async (s) => {
    const make = (body, from = "10.9.9.9") =>
      s.call("POST", "/pitches", { from, body: { quick: true, ...body } });
    for (const [variant, { scenes, games }] of Object.entries(MODES)) {
      const { status, json } = await make({ variant });
      assert.equal(status, 201, JSON.stringify(json));
      const { code, tag, made, ...rest } = json.pitch;
      assert.match(tag, /^#/);
      assert.equal(made, T0);
      assert.deepEqual(rest, {
        name: null,
        scene: scenes[0],
        mode: "invite",
        open: false,
        quick: true,
        listed: false,
        pin: false,
        point: null,
        last: null,
        games: 0,
        regulars: 0,
        faded: null,
        mine: false,
        variant,
      });
      // the pitch server is told both, and anybody who names modes may read it
      const { pitch } = (await s.record(code)).json;
      assert.deepEqual([pitch.quick, pitch.variant], [true, variant]);
      const read = (query) => s.call("GET", `/pitch/${code}`, { query });
      assert.equal((await read("variant=any")).json.pitch.variant, variant);
      assert.equal((await read("")).status, 404);
      for (const game of games ?? [])
        assert.equal((await make({ variant, game })).json.pitch.game, game);
    }
    for (const [body, error] of [
      [{ variant: "cricket" }, "bad-variant"],
      [{ variant: "baseball", scene: "day" }, "bad-scene"],
      [{ variant: "baseball", game: "kingrace" }, "bad-game"],
      [{ variant: "speed", game: "marathon" }, "bad-game"],
      [{ variant: "baseball", name: "Our own words" }, "bad-name"],
      [{ variant: "baseball", mode: "open" }, "bad-mode"],
      [{ variant: "baseball", pin: "1234" }, "bad-pin"],
      [{ variant: "baseball", point: { lat: 45, lon: -93 } }, "bad-point"],
    ])
      assert.deepEqual(
        [(await make(body)).status, (await make(body)).json.error],
        [400, error],
        JSON.stringify(body),
      );
    // on no list, and one count with Kubb's
    const { cookie } = await s.signIn("a@example.com");
    const mine = await s.call("GET", "/account/pitches", {
      cookie,
      query: "variant=baseball",
    });
    assert.deepEqual(mine.json.pitches, []);
    const each = Math.floor(SOCIAL_LIMITS.quickPerNetworkHour / 2);
    for (let i = 0; i < each; i++) {
      assert.equal((await make({ variant: "power" }, "10.1.1.1")).status, 201);
      assert.equal((await make({ scene: "day" }, "10.1.1.1")).status, 201);
    }
    assert.equal((await make({ variant: "power" }, "10.1.1.1")).status, 429);
  },
);

both(
  "a paused mode's pitch is made by nobody, signed in or not",
  async (s) => {
    const { cookie, id } = await s.signIn("a@example.com");
    await grantModes(s.store, id, ["power"], { now: s.now });
    for (const headers of [{}, { "x-throwing-wood-modes": "4.1" }])
      for (const [who, body] of [
        [cookie, { variant: "power", mode: "invite" }],
        [undefined, { variant: "power", quick: true }],
      ]) {
        const no = await s.call("POST", "/pitches", {
          cookie: who,
          headers,
          body,
        });
        assert.deepEqual([no.status, no.json.error], [403, "variant"]);
      }
    const other = await s.make(null, { variant: "baseball", quick: true });
    assert.equal(other.status, 201);
  },
  () => ({
    policy: modePolicy({
      publicModes: Object.keys(MODES),
      disabled: { power: T0 },
    }),
  }),
);

both("a mode's pitch is read only when the request names it", async (s) => {
  const { cookie, id } = await s.signIn("a@example.com");
  await grantModes(s.store, id, ["baseball", "power"], { now: s.now });
  const { code, tag } = (await s.make(cookie, { variant: "baseball" })).json
    .pitch;
  const kubb = (await s.make(cookie, { scene: "beach", mode: "invite" })).json
    .pitch;
  const get = async (path, query) => {
    const r = await s.call("GET", path, { cookie, query });
    return [r.status, r.json.error ?? r.json.pitch?.variant ?? null];
  };
  for (const [path, error] of [
    [`/pitch/${code}`, "no-pitch"],
    [`/pitch/${code}/players`, "no-pitch"],
    [`/pitch/${code}/place`, "no-place"],
    [`/tag/${tag.slice(1)}`, "no-tag"],
  ]) {
    assert.deepEqual(await get(path), [404, error]);
    assert.deepEqual(await get(path, "variant=power"), [404, error]);
    for (const q of ["variant=baseball", "variant=any"])
      assert.equal((await get(path, q))[0], 200, path);
    assert.deepEqual(await get(path, "variant=x"), [400, "bad-variant"]);
  }
  assert.deepEqual(await get(`/pitch/${code}`, "variant=any"), [
    200,
    "baseball",
  ]);
  // its card by tag never says its code
  const card = await s.call("GET", `/tag/${tag.slice(1)}`, {
    query: "variant=any",
  });
  assert.equal(card.json.pitch.variant, "baseball");
  assert.equal(card.body.includes(code), false);
  // Kubb's pitch answers the same whatever is named
  assert.equal(
    (await s.call("GET", `/pitch/${kubb.code}`, { cookie })).body,
    (
      await s.call("GET", `/pitch/${kubb.code}`, {
        cookie,
        query: "variant=any",
      })
    ).body,
  );
  const mine = async (query) =>
    (
      await s.call("GET", "/account/pitches", { cookie, query })
    ).json.pitches.map((p) => [p.code, p.variant, p.mine]);
  assert.deepEqual(await mine(), [[kubb.code, undefined, true]]);
  assert.deepEqual(await mine("variant=baseball"), [[code, "baseball", true]]);
  assert.deepEqual(await mine("variant=power"), []);
  // its place is its mode's, and nobody follows it
  const scene = await s.call("PUT", `/pitch/${code}/scene`, {
    cookie,
    query: "variant=any",
    body: { scene: "snow" },
  });
  assert.deepEqual([scene.status, scene.json.error], [409, "fixed"]);
  const follow = await s.call("PUT", `/account/watch/${code}`, { cookie });
  assert.deepEqual([follow.status, follow.json.error], [403, "variant"]);
  // its owner pulls it up and opens it again
  assert.equal(
    (await s.call("DELETE", `/pitch/${code}`, { cookie })).status,
    204,
  );
  const again = (query) =>
    s.call("POST", `/pitch/${code}/open-again`, { cookie, query, body: {} });
  assert.equal((await again()).status, 404);
  assert.equal((await again("variant=baseball")).json.pitch.faded, null);
});

both("mode pitches change no answer a client without them gets", async (s) => {
  const a = await s.signIn("a@example.com");
  const b = await s.signIn("b@example.com");
  const kubb = (await s.make(a.cookie, { mode: "open" })).json.pitch;
  const tagOf = async (who) =>
    (await s.call("GET", "/account", { cookie: who.cookie })).json.account.tag;
  const aTag = (await tagOf(a)).slice(1);
  const answers = async () => {
    const out = {};
    for (const [who, cookie] of [
      ["guest", undefined],
      ["a", a.cookie],
      ["b", b.cookie],
    ])
      for (const [path, query] of [
        ["/pitches/list"],
        ["/pitches/list", "filter=yours"],
        ["/pitches/list", "filter=played"],
        ["/pitches/near", "lat=45&lon=-93"],
        ["/account/pitches"],
        ["/account/watch"],
        ["/account/games"],
        ["/account/badges"],
        ["/account/export"],
        [`/tag/${aTag}`],
        [`/pitch/${kubb.code}`],
        [`/pitch/${kubb.code}/players`],
      ]) {
        const r = await s.call("GET", path, { cookie, query });
        out[`${who} ${path}?${query ?? ""}`] = `${r.status} ${r.body}`;
      }
    return out;
  };
  const before = await answers();
  await grantModes(s.store, a.id, ["baseball", "power"], { now: s.now });
  for (const variant of ["baseball", "power"])
    assert.equal((await s.make(a.cookie, { variant })).status, 201);
  const after = await answers();
  // the export is the one answer that grows, for the account that made them
  const key = "a /account/export?";
  const { modePlaces, account, ...rest } = JSON.parse(after[key].slice(4));
  assert.deepEqual(modePlaces.map((p) => p.variant).sort(), [
    "baseball",
    "power",
  ]);
  const { modes, turnNotices, ...plain } = account;
  assert.deepEqual([modes, turnNotices], [["baseball", "power"], true]);
  const was = JSON.parse(before[key].slice(4));
  assert.deepEqual({ account: plain, ...rest }, { ...was });
  delete before[key];
  delete after[key];
  assert.deepEqual(after, before);
});

both("deleting the account lets its mode pitches go", async (s) => {
  const { cookie, id } = await s.signIn("a@example.com");
  await grantModes(s.store, id, ["power"], { now: s.now });
  const { code } = (await s.make(cookie, { variant: "power" })).json.pitch;
  assert.equal((await s.call("DELETE", "/account", { cookie })).status, 204);
  const row = await s.store.get(`pitch#${code}`, "place");
  assert.deepEqual([row.maker, row.unlisted], [undefined, true]);
  assert.deepEqual(await s.store.query(`acct#${id}`), []);
});

// ---------- a mode's matches ----------

const DAY = 24 * 3600 * 1000;
// (a race's snapshot is another shape: `race`)
const snap = ({ race, engine, ...game }) =>
  JSON.stringify({
    ...(engine ? { engine: { match: engine } } : {}),
    ...(race ? { race } : { save: { game } }),
  });
const META = {
  engine: "4.0.0",
  setup: {
    variant: "baseball",
    teams: {
      A: { players: [{ name: "Brave Birch" }] },
      B: { players: [{ name: "Calm Cedar" }] },
    },
  },
};

// One match on a pitch as its pushes: `variant` null for Kubb's
function match(s, code, accounts, { n = 1, variant = "baseball", meta } = {}) {
  const more = { ...(variant ? { variant } : {}) };
  const start = () => ({
    n,
    ts: began,
    meta: meta ?? META,
    h0: "h0",
    snap: snap({ phase: "batons", attacker: "A" }),
    accounts,
    ...more,
  });
  let began = null;
  return {
    start() {
      began ??= s.now();
      return s.push("start", code, start(), { k: `start:${n}` });
    },
    act: (seq, game = { phase: "batons", attacker: "B" }) =>
      s.push(
        "act",
        code,
        {
          n,
          seq,
          a: { type: "throw" },
          h: `h${seq}`,
          ts: s.now(),
          over: game.phase === "over",
          snap: snap(game),
          ...more,
        },
        { k: `act:${n}:${seq}` },
      ),
    keep: (extra = {}) =>
      s.push(
        "keep",
        code,
        {
          n,
          at: s.now(),
          started: began,
          meta: meta ?? META,
          h0: "h0",
          log: [{ a: { type: "throw" }, h: "h1", ts: s.now() }],
          accounts,
          ...more,
          ...extra,
        },
        { k: `keep:${n}` },
      ),
  };
}
const OVER = { phase: "over", winner: "A", how: "nine", attacker: "A" };

async function two(s, variant = "baseball") {
  const a = await s.signIn("a@example.com");
  const b = await s.signIn("b@example.com");
  for (const { id } of [a, b])
    await grantModes(s.store, id, ["baseball", "power", variant], {
      now: s.now,
    });
  const pitch = (await s.make(a.cookie, { variant })).json.pitch;
  const games = async (who, query = `variant=${variant}`) =>
    (await s.call("GET", "/account/games", { cookie: who.cookie, query })).json
      .games;
  return { a, b, code: pitch.code, games, seats: { A: [a.id], B: [b.id] } };
}

both(
  "a mode's match is on both players' lists, from its start to its end",
  async (s) => {
    const { a, b, code, games, seats } = await two(s);
    const m = match(s, code, seats);
    assert.deepEqual(await games(a), []);
    assert.equal((await m.start()).status, 200);
    const [g] = await games(b);
    assert.deepEqual(
      [g.variant, g.game, g.n, g.over, g.side, g.turn, g.won, g.actions],
      ["baseball", null, 1, false, "B", "A", null, 0],
    );
    assert.deepEqual([g.pitch.code, g.pitch.faded], [code, false]);
    assert.deepEqual([g.with.length, g.vs.length], [0, 1]);
    // the one match by itself is the same row
    const one = await s.call("POST", "/account/games/match", {
      cookie: b.cookie,
      body: { variant: "baseball", pitch: code, n: 1 },
    });
    assert.deepEqual(one.json.game, g);
    assert.match(g.vs[0].tag, /^#/);
    // who joined it finds the pitch too
    const mine = await s.call("GET", "/account/pitches", {
      cookie: b.cookie,
      query: "variant=baseball",
    });
    assert.deepEqual(
      mine.json.pitches.map((p) => [p.code, p.mine]),
      [[code, false]],
    );
    // days later, still there, with the turn moved on
    s.advance(6 * DAY);
    await m.act(1);
    const [later] = await games(a);
    assert.deepEqual(
      [later.over, later.turn, later.actions, later.at],
      [false, "B", 1, s.now()],
    );
    s.advance(6 * DAY);
    // its end, the two pushes in either order, each sent again
    await m.keep();
    assert.equal((await games(a))[0].over, false);
    await m.act(2, OVER);
    for (let i = 0; i < 2; i++) {
      const [won] = await games(a);
      const [lost] = await games(b);
      assert.deepEqual(
        [won.over, won.won, won.how, won.turn, won.started, won.at],
        [true, true, "nine", null, T0, s.now()],
      );
      assert.deepEqual([lost.over, lost.won], [true, false]);
      assert.equal((await games(a)).length, 1);
      assert.equal((await m.act(2, OVER)).status, 200);
      assert.equal((await m.keep()).status, 200);
      assert.equal((await m.start()).status, 200);
    }
    // counted on its pitch, once, which so does not fade
    const place = await s.store.get(`pitch#${code}`, "place");
    assert.deepEqual([place.games, place.last], [1, s.now()]);
    assert.deepEqual(await games(a, "variant=power"), []);
  },
);

both(
  "a match of guests alone on a lasting pitch ends, and is counted there",
  async (s) => {
    const { code } = await two(s);
    // (the pitch server names no accounts when nobody has one)
    const m = match(s, code, undefined);
    await m.start();
    assert.equal((await m.act(1, OVER)).status, 200);
    assert.equal((await m.keep()).status, 200);
    const place = await s.store.get(`pitch#${code}`, "place");
    assert.deepEqual([place.games, place.last], [1, s.now()]);
  },
);

both(
  "a match between a guest and an account: the account's is kept and paid, the guest's nobody's",
  async (s) => {
    const b = await s.signIn("b@example.com");
    const { code } = (await s.make(null, { quick: true, variant: "baseball" }))
      .json.pitch;
    const games = async () =>
      (
        await s.call("GET", "/account/games", {
          cookie: b.cookie,
          query: "variant=baseball",
        })
      ).json.games;
    const m = match(s, code, { A: [null], B: [b.id] });
    await m.start();
    // days of it, a throw a day: the pitch has not ended
    for (let seq = 1; seq < 4; seq++) {
      s.advance(DAY - MINUTE);
      await m.act(seq);
      const [g] = await games();
      assert.deepEqual([g.over, g.pitch.code], [false, code]);
      assert.deepEqual([g.vs[0].name, g.vs[0].tag], ["Brave Birch", null]);
    }
    await m.act(4, { ...OVER, winner: "B" });
    await m.keep();
    reel.seats = {
      A: { ...reel.facts, result: "lost", runs: 2 },
      B: reel.facts,
    };
    assert.deepEqual(await s.verify(), ["ok"]);
    const [won] = await games();
    assert.deepEqual([won.won, won.chips], [true, B.played + B.win.person]);
    const rows = await s.store.query("acct#null", "");
    assert.deepEqual(rows, []);

    // one nobody came back to goes with its Quick Pitch: a day after the last throw they
    // may only just have left, and the pitch still waits for them
    const more = match(s, code, { A: [b.id], B: [null] }, { n: 2 });
    await more.start();
    s.advance(DAY + 5 * 60 * MINUTE);
    assert.deepEqual(
      (await games()).map((g) => [g.n, g.over, g.pitch.code]),
      [
        [2, false, code],
        [1, true, undefined],
      ],
    );
    s.advance(DAY - 5 * 60 * MINUTE);
    const left = await games();
    assert.deepEqual(
      left.map((g) => [g.n, g.over, g.pitch.faded]),
      [[1, true, true]],
    );
  },
  () => checking(),
);

// senders that keep what they are given; `gone`, a token its service has dropped
function senders() {
  const sent = [];
  const one = (platform) => ({
    async send(notice) {
      sent.push({ platform, ...notice });
      return notice.token === "gone" ? { ok: false, gone: true } : { ok: true };
    },
  });
  return {
    sent,
    ...Object.fromEntries(["ios", "android", "web"].map((p) => [p, one(p)])),
  };
}
let heard;
both(
  "your turn: one notice a turn, in the player's browsers alone, unless turned off",
  async (s) => {
    const { a, b, code, seats } = await two(s);
    const device = async (id, name, platform) => {
      const [pk, sk] = [`acct#${id}`, `device#${name}`];
      await s.store.put({ pk, sk, token: name, platform, at: 1 });
      await s.store.put({ pk: sk, sk: "acct", id });
    };
    for (const p of ["ios", "android", "web"]) await device(b.id, p, p);
    await device(b.id, "gone", "web");
    await device(a.id, "anna", "web");
    const m = match(s, code, seats);
    await m.start();
    await m.act(1);
    const turn = (body = {}, k = null) => {
      const t = {
        n: 1,
        seq: 1,
        side: "B",
        accounts: [b.id],
        variant: "baseball",
        ...body,
      };
      t.head ??= t.seq;
      return s.push("turn", code, t, { k: k ?? `turn:${t.n}:${t.seq}` });
    };
    const told = async (body) => {
      heard.sent.length = 0;
      assert.equal((await turn(body)).status, 200);
      return heard.sent.map((x) => x.token).sort();
    };
    assert.deepEqual(await told(), ["gone", "web"]);
    const [n] = heard.sent;
    assert.deepEqual(
      [n.platform, n.pitch, n.ttl],
      ["web", code, SOCIAL_LIMITS.turnTtl],
    );
    assert.match(n.text, /^It’s your turn on .+\. Tap to play\.$/);
    assert.equal(await s.store.get(`acct#${b.id}`, "device#gone"), null);
    // the same push again tells nobody twice
    assert.deepEqual(await told(), []);
    // one that comes before the action it follows is believed; one anybody has played
    // since is not, their turn still or again
    assert.deepEqual(await told({ seq: 3 }), ["web"]);
    await m.act(4, { phase: "batons", attacker: "A" });
    assert.deepEqual(await told({ seq: 2 }), []);
    await m.act(5);
    assert.deepEqual(await told({ seq: 2, head: 4 }), []);
    // off, and on again; only who has a mode has the switch
    const put = (who, body) =>
      s.call("PUT", "/account/turn-notices", { cookie: who?.cookie, body });
    assert.equal((await put(b, { on: "no" })).json.error, "bad-message");
    assert.equal((await put(null, { on: false })).status, 401);
    const off = await put(b, { on: false });
    assert.deepEqual([off.status, off.json.account.turnNotices], [200, false]);
    assert.deepEqual(await told({ seq: 5 }), []);
    assert.equal((await put(b, { on: true })).json.account.turnNotices, true);
    const selected = await s.call("PUT", "/account/language", {
      cookie: b.cookie,
      body: { account: b.id, language: "sv", deviceLanguage: "de" },
    });
    assert.equal(selected.status, 200);
    assert.deepEqual(await told({ seq: 5 }), ["web"]);
    assert.match(
      heard.sent[0].text,
      /^Det är din tur på .+\. Tryck för att spela\.$/,
    );
    const texts = new Set();
    let at = 5;
    for (const language of Object.keys(WORDS)) {
      const set = await s.call("PUT", "/account/language", {
        cookie: b.cookie,
        body: { account: b.id, language },
      });
      assert.equal(set.status, 200, language);
      assert.deepEqual(await told({ seq: (at += 100) }), ["web"], language);
      assert.doesNotMatch(heard.sent[0].text, /undefined|null|\[object|\$\{/);
      texts.add(heard.sent[0].text);
    }
    assert.equal(texts.size, Object.keys(WORDS).length);
    const c = await s.signIn("c@example.com");
    assert.equal((await put(c, { on: false })).status, 404);
    // an account whose mode was taken away hears of a match that began before, and no other
    s.advance(MINUTE);
    await revokeModes(s.store, b.id, null, { now: s.now });
    assert.deepEqual(await told({ seq: 6 }), ["web"]);
    // however many the account began after it
    const [row] = await s.store.query(`acct#${b.id}`, "mode-game#");
    for (let i = 1; i <= 120; i++)
      await s.store.put({
        ...row,
        sk: `mode-game#baseball#${row.started + i}#home#${i}`,
        pitch: null,
      });
    assert.deepEqual(await told({ seq: 6, head: 7 }), []);
    assert.deepEqual(await told({ seq: 9 }), ["web"]);
    assert.equal((await put(b, { on: false })).status, 200);
    assert.deepEqual(await told({ seq: 7 }), []);
    assert.equal((await put(b, { on: true })).status, 200);
    assert.deepEqual(await told({ seq: 7 }), ["web"]);
    const flag = await s.store.get(`acct#${b.id}`, "modes");
    await s.store.put({ ...flag, ended: { baseball: 1 } });
    assert.deepEqual(await told({ seq: 8 }), []);
    await s.store.put({ ...flag, ended: undefined });
    assert.deepEqual(await told({ seq: 8 }), []);
    // that was a match of the preview's engine: one of 4.x's is anybody's, flag or none
    const played = await s.pitches.getState(code);
    const on = async (match) => {
      const old = await s.pitches.getState(code);
      const text = JSON.stringify({
        ...JSON.parse(played.snap),
        engine: { name: "kubb-engine", match },
      });
      assert.ok(
        await s.pitches.putState(
          code,
          { ...old, snap: text, rev: old.rev + 1 },
          old.rev,
        ),
      );
    };
    await on("4.0");
    assert.deepEqual(await told({ seq: 10 }), []);
    await on("4.1");
    assert.deepEqual(await told({ seq: 10 }), ["web"]);
    // a turn is a mode's push, and says itself whole
    for (const bad of [
      { variant: undefined },
      { side: "C" },
      { seq: -1 },
      { seq: 7, head: 6 },
    ])
      assert.equal((await turn(bad)).status, 400);
    assert.equal((await turn({}, "turn:1:9")).status, 400);
  },
  () => ({ senders: (heard = senders()) }),
);

// The reel function's answer about the next mode match (backend/reels/verify.ts), and
// each check's own arguments.
let reel;
const checking = () => {
  reel = {
    asked: [],
    facts: { result: "won", how: "nine", resigned: false, runs: 7 },
    out: null,
  };
  return {
    runBadges: async () => {
      throw new Error("a mode's match is no badge's");
    },
    verifyMatch: async (data, options) => {
      reel.asked.push(options);
      if (reel.out) return reel.out;
      // from Home, the person (A) met the computer
      const met = options?.home ? { vsBot: "pro" } : {};
      const lost = { ...reel.facts, result: "lost", runs: 2, ...reel.other };
      return {
        ok: true,
        engine: "4.0.1",
        mode: {
          variant: (
            JSON.parse(data).setup ?? JSON.parse(JSON.parse(data).start).opts
          ).variant,
          engine: "4.0.1",
          rev: 1,
          seats: reel.seats ?? { A: { ...reel.facts, ...met }, B: lost },
        },
      };
    },
  };
};
const chipsOf = async (s, who, query = "") => {
  const r = await s.call("GET", "/account/chips", {
    cookie: who.cookie,
    query,
  });
  assert.equal(r.status, 200, r.body);
  return r.json;
};
const B = MODE_CHIPS.baseball;

both(
  "a checked match keeps each seat's facts and pays its mode's chips, once",
  async (s) => {
    const { a, b, code, games, seats } = await two(s);
    const kubbs = await chipsOf(s, a);
    await chipsOf(s, b);
    const rows = async () => {
      const out = [];
      for (const { id } of [a, b])
        for (const prefix of ["match#", "badge#", "chips#"])
          out.push(...(await s.store.query(`acct#${id}`, prefix)));
      return out;
    };
    const before = await rows();
    const m = match(s, code, seats);
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    // on the list at once, with what it pays not known yet
    assert.deepEqual(
      [(await games(a))[0].won, (await games(a))[0].chips],
      [true, null],
    );
    assert.deepEqual(await s.verify(), ["ok"]);
    // nothing of Kubb's facts was asked for
    assert.equal(reel.asked[0].facts, null);
    assert.equal(reel.asked[0].started, T0);
    const won = B.played + B.win.person;
    assert.deepEqual(
      [(await games(a))[0].chips, (await games(b))[0].chips],
      [won, B.played],
    );
    const [row] = await s.store.query(`acct#${a.id}`, "mode-game#");
    assert.deepEqual(
      [row.checked, row.facts, row.rev, row.engine, row.paid],
      [true, reel.facts, 1, "4.0.1", won],
    );
    // the badges it brought are on its line
    assert.deepEqual(
      (await games(a))[0].badges.map((b) => b.id),
      ["baseballPlayed", "baseballWon"],
    );
    // the pushes again, and the check: the row stays, and nothing is paid twice
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    await s.verify();
    await s.again({ pitch: code, made: T0, n: 1 });
    assert.deepEqual(
      (await s.store.query(`acct#${a.id}`, "mode-game#"))[0],
      row,
    );
    const mine = await chipsOf(s, a, "variant=baseball");
    assert.deepEqual(
      [mine.balance, mine.today.paid, mine.today.of, mine.streak],
      [kubbs.balance + won, 1, B.perDay, 1],
    );
    // the balance is one; Kubb's own day, run and payments are as they were
    assert.deepEqual(await chipsOf(s, a), {
      ...kubbs,
      balance: kubbs.balance + won,
    });
    // and no badge, no kept match, no payment on Kubb's list
    assert.deepEqual(await rows(), before);
    const out = (await s.call("GET", "/account/export", { cookie: a.cookie }))
      .json;
    assert.deepEqual(
      [out.modeGames[0].chips, out.modeGames[0].facts],
      [won, reel.facts],
    );
  },
  checking,
);

both(
  "each mode has its own day and run of wins, into one balance",
  async (s) => {
    const { a, code, seats } = await two(s);
    const power = (await s.make(a.cookie, { variant: "power" })).json.pitch;
    const play = async (n, variant = "baseball") => {
      const at = variant === "power" ? power.code : code;
      const meta = { ...META, setup: { ...META.setup, variant } };
      const m = match(s, at, seats, { n, variant, meta });
      await m.start();
      await m.act(1, OVER);
      await m.keep();
      assert.deepEqual(await s.verify(), ["ok"]);
      s.advance(1000);
      const mine = await chipsOf(s, a, `variant=${variant}`);
      return [mine.today.paid, mine.streak, mine.balance];
    };
    const win = B.played + B.win.person;
    let { balance } = await chipsOf(s, a);
    for (let n = 1; n <= B.perDay; n++) {
      balance += win + B.streak.step * (n - 1);
      assert.deepEqual(await play(n), [n, n, balance]);
    }
    // past the day's games: kept, its facts too, the run going on, and nothing paid
    const n = B.perDay + 1;
    assert.deepEqual(await play(n), [B.perDay, n, balance]);
    // another mode's day and run are untouched by it
    const P = MODE_CHIPS.power;
    balance += P.played + P.win.person;
    assert.deepEqual(await play(1, "power"), [1, 1, balance]);
    // the next day pays again
    s.advance(DAY);
    balance += win + Math.min(B.streak.cap, B.streak.step * n);
    assert.deepEqual(await play(n + 1), [1, n + 1, balance]);
    assert.equal((await chipsOf(s, a)).balance, balance);
  },
  checking,
);

both(
  "a match that does not play again pays nothing; one that cannot be checked waits",
  async (s) => {
    const { a, code, games, seats } = await two(s);
    const { balance } = await chipsOf(s, a);
    const m = match(s, code, seats);
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    const replay = async (n) =>
      (
        await s.call("GET", "/replay", { query: `pitch=${code}&variant=any` })
      ).json.games.find((g) => g.n === n);
    // a reel function without the mode's engine, or this revision of its rules
    reel.out = { ok: false, why: "engine", step: "engine" };
    assert.deepEqual(await s.verify(), ["engine"]);
    assert.equal((await games(a))[0].chips, null);
    assert.equal((await replay(1)).winner, "A");
    // asked again once it has it
    reel.out = null;
    assert.equal((await s.again({ pitch: code, made: T0, n: 1 })).verify, "ok");
    const paid = (await games(a))[0].chips;
    assert.ok(paid > 0);
    // a forged one
    s.advance(1000);
    const next = match(s, code, seats, { n: 2 });
    await next.start();
    await next.act(1, OVER);
    await next.keep();
    reel.out = { ok: false, why: "does-not-replay", step: "snap" };
    assert.deepEqual(await s.verify(), ["does-not-replay"]);
    assert.equal((await games(a))[0].chips, 0);
    assert.equal((await replay(2)).winner, null);
    assert.equal((await chipsOf(s, a)).balance, balance + paid);
    const [, row] = await s.store.query(`acct#${a.id}`, "mode-game#");
    assert.deepEqual([row.checked, row.facts], [false, undefined]);
    // nor one that plays as another mode than its pitch's
    reel.out = null;
    s.advance(1000);
    const meta = { ...META, setup: { ...META.setup, variant: "power" } };
    const other = match(s, code, seats, { n: 3, meta });
    await other.start();
    await other.act(1, OVER);
    await other.keep();
    assert.deepEqual(await s.verify(), ["does-not-replay"]);
    assert.equal((await games(a))[0].chips, 0);
  },
  checking,
);

both(
  "a match the host took a player off during is nobody's win, and pays nothing",
  async (s) => {
    const { a, b, code, games, seats } = await two(s);
    const { balance } = await chipsOf(s, a);
    const m = match(s, code, seats);
    await m.start();
    await m.act(1, OVER);
    await m.keep({ removed: true });
    assert.deepEqual(await s.verify(), ["removed"]);
    for (const who of [a, b]) {
      const [line] = await games(who);
      assert.deepEqual(
        [line.over, line.won, line.how, line.chips, line.checked],
        [true, null, null, 0, false],
      );
    }
    assert.equal((await chipsOf(s, a)).balance, balance);
    // asked again (a push sent twice), the same
    await s.again({ pitch: code, made: T0, n: 1 });
    assert.equal((await games(a))[0].won, null);
  },
  checking,
);

both(
  "who resigned, who played both sides, and a race nobody won",
  async (s) => {
    const { a, b, code, games, seats } = await two(s);
    const paid = async (n, accounts, facts, who = a) => {
      reel.facts = { result: "won", how: "nine", resigned: false, ...facts };
      const m = match(s, code, accounts, { n });
      await m.start();
      await m.act(1, OVER);
      await m.keep();
      assert.deepEqual(await s.verify(), ["ok"]);
      s.advance(DAY);
      return (await games(who)).find((g) => g.n === n).chips;
    };
    // an early resignation pays for playing alone
    assert.equal(await paid(1, seats, { how: "resigned" }), B.played);
    // a race's `how` never says so: the seat of the one who left does
    reel.other = { resigned: true };
    assert.equal(await paid(7, seats, { how: "last" }), B.played);
    reel.other = null;
    assert.equal(await paid(2, { A: [a.id], B: [a.id] }, {}), 0);
    assert.equal(await paid(3, seats, { result: undefined }), 0);
    const { streak } = await chipsOf(s, a, "variant=baseball");
    assert.equal(await paid(6, seats, { result: "tied" }), B.played);
    assert.equal((await chipsOf(s, a, "variant=baseball")).streak, streak);
    // against the computer, by its level
    assert.equal(
      await paid(4, { A: [a.id], B: [null] }, { vsBot: "pro" }),
      B.played + B.win.pro,
    );
    // the side that resigned earns nothing (the fake's B is what A's facts say, lost)
    assert.equal(
      await paid(5, seats, { resigned: true, how: "resigned" }, b),
      0,
    );
  },
  checking,
);

both(
  "a race its check says nobody won says so for both, and pays both for playing",
  async (s) => {
    const { a, b, code, games, seats } = await two(s, "speed");
    const S = MODE_CHIPS.speed;
    const race = async (n) => {
      const m = match(s, code, seats, {
        n,
        variant: "speed",
        meta: { ...META, setup: { ...META.setup, variant: "speed" } },
      });
      await m.start();
      await m.act(1, { ...OVER, how: "king" });
      await m.keep();
      const line = async (who) => {
        const { won, how, checked, chips } = (await games(who)).find(
          (g) => g.n === n,
        );
        return [won, how, checked, chips];
      };
      return { line };
    };
    reel.facts = {
      result: "tied",
      how: "too-close",
      won: false,
      ownClock: true,
    };
    reel.other = { result: "tied" };
    const { line } = await race(1);
    // until the check, as its players' devices ended it
    assert.deepEqual(await line(a), [true, "king", null, null]);
    assert.deepEqual(await line(b), [false, "king", null, null]);
    assert.deepEqual(await s.verify(), ["ok"]);
    for (const who of [a, b])
      assert.deepEqual(await line(who), [null, "too-close", true, S.played]);
    // a race somebody won keeps its winner
    reel.facts = { result: "won", how: "king" };
    reel.other = null;
    const next = await race(2);
    assert.deepEqual(await s.verify(), ["ok"]);
    assert.deepEqual((await next.line(a)).slice(0, 3), [true, "king", true]);
    assert.deepEqual((await next.line(b)).slice(0, 3), [false, "king", true]);
  },
  checking,
);

// Each racer's facts as the engine gives them (modes/speed/race.lua `facts`): one who resigns
// has left, and `how` is how the race was decided.
const racer = (more) => ({
  lanes: 2,
  how: "last",
  resigned: false,
  finished: false,
  ...more,
});
const stayed = racer({ result: "won", place: 1 });
const resigned = racer({
  result: "lost",
  place: 2,
  resigned: true,
  left: true,
});
const fell = { how: "king", finished: true };
for (const [name, seats, credit] of [
  ["A resigned counts for neither", { A: resigned, B: stayed }, 0],
  ["B resigned counts for neither", { A: stayed, B: resigned }, 0],
  [
    "both finished counts for both",
    {
      A: racer({ result: "won", ...fell }),
      B: racer({ result: "lost", ...fell }),
    },
    1,
  ],
  [
    "one walked away from without resigning counts for both",
    {
      A: racer({ result: "won", ...fell }),
      B: racer({ result: "lost", how: "king", down: 0 }),
    },
    1,
  ],
])
  both(
    `toward the badges for different modes, a race ${name}`,
    async (s) => {
      const { a, b, code, games, seats: on } = await two(s, "speed");
      const m = match(s, code, on, {
        variant: "speed",
        meta: { ...META, setup: { ...META.setup, variant: "speed" } },
      });
      await m.start();
      await m.act(1, { ...OVER, how: seats.A.how });
      await m.keep();
      reel.seats = seats;
      try {
        assert.deepEqual(await s.verify(), ["ok"]);
      } finally {
        reel.seats = null;
      }
      for (const [side, who] of Object.entries({ A: a, B: b })) {
        const { json } = await s.call("GET", "/account/badges", {
          cookie: who.cookie,
          query: "variant=any",
        });
        const count = (id) => json.badges.find((x) => x.id === id).count ?? 0;
        assert.deepEqual(
          [count("gameNight"), count("bestOfFriends")],
          [credit, credit],
          side,
        );
        // its pay, and the win and played badges, are as they were
        const won = seats[side].result === "won";
        const gone = seats[side].resigned;
        assert.equal(count("firstToTheKing"), won ? 1 : 0);
        assert.equal(count("onYourMarks"), gone ? 0 : 1);
        const [line] = await games(who);
        const S = MODE_CHIPS.speed;
        const full = S.played + (won && credit ? S.win.person : 0);
        assert.equal(line.chips, gone ? 0 : full);
      }
    },
    checking,
  );

// Kubb 99 on a shared pitch: a seat a lane, A to H. Three people, the third in lane C, and
// computers in the rest.
const LANES8 = [..."ABCDEFGH"];
const manyMeta = (people) => ({
  engine: "4.1.4",
  setup: {
    variant: "speed",
    game: "many",
    teams: {
      A: { players: [{ name: "Brave Birch" }] },
      B: { players: [{ name: "Calm Cedar" }] },
    },
    variantOptions: {
      players: LANES8.map((_, i) =>
        i < people
          ? {
              key: `m${i + 1}`,
              name: ["Brave Birch", "Calm Cedar", "Early Elder"][i],
            }
          : { cpu: true, key: `cpu:${i}`, level: "pro", name: `Pro Bot ${i}` },
      ),
    },
  },
});
const manyFacts = (order, people) =>
  Object.fromEntries(
    LANES8.map((L, i) => [
      L,
      {
        lanes: 8,
        how: "last",
        finished: false,
        resigned: false,
        down: 3,
        place: order.indexOf(L) + 1,
        result: order[0] === L ? "won" : "lost",
        ...(i < people ? { vsBot: "pro" } : { cpu: true }),
      },
    ]),
  );
for (const [name, people, order, won] of [
  ["three people, and the one in lane C wins", 3, "CABDEFGH", "C"],
  ["three people, and a computer wins", 3, "DABCEFGH", null],
  ["one person against seven computers", 1, "ABCDEFGH", "A"],
])
  both(
    `Kubb 99 on a pitch: ${name}`,
    async (s) => {
      const { a, b, code, games } = await two(s, "speed");
      const c = await s.signIn("c@example.com");
      await grantModes(s.store, c.id, ["speed"], { now: s.now });
      const who = { A: a, B: b, C: c };
      const on = Object.fromEntries(
        LANES8.map((L, i) => [L, i < people ? [who[L].id] : []]),
      );
      const m = match(s, code, on, {
        variant: "speed",
        meta: manyMeta(people),
      });
      await m.start();
      for (const L of LANES8.slice(0, people)) {
        const [g] = await games(who[L]);
        assert.deepEqual([g.side, g.over, g.vs.length], [L, false, 7], L);
        assert.equal(g.vs.filter((x) => x.bot).length, 8 - people);
      }
      await m.act(1, {
        ...OVER,
        race: { ...OVER, winner: order[0], how: "last" },
      });
      const throws = Array.from({ length: 40 }, (_, k) => ({
        a: { type: "throw" },
        h: `h${k + 1}`,
        ts: s.now(),
      }));
      await m.keep({ log: throws });
      reel.seats = manyFacts([...order], people);
      try {
        assert.deepEqual(await s.verify(), ["ok"]);
      } finally {
        reel.seats = null;
      }
      const S = MODE_CHIPS.speed.games.many;
      for (const L of LANES8.slice(0, people)) {
        const [g] = await games(who[L]);
        assert.equal(g.won, L === won, L);
        const win = people > 1 ? S.win.person : S.win.pro;
        const [row] = await s.store.query(`acct#${who[L].id}`, "mode-game#");
        const { place, lanes } = row.facts;
        assert.equal(lanes, 8);
        const ahead =
          (lanes - place) * (people > 1 ? S.ahead.person : S.ahead.pro);
        assert.equal(g.chips, S.played + (L === won ? win : 0) + ahead, L);
        assert.equal("rivalDown" in row.facts, false);
        assert.equal(row.facts.vsBot, people > 1 ? undefined : "pro");
      }
      // nobody else has it
      if (people === 1) assert.deepEqual(await games(b), []);
    },
    checking,
  );

both(
  "a mode's chips are read by who has the mode",
  async (s) => {
    const { a } = await two(s);
    const get = async (query, cookie = a.cookie) => {
      const r = await s.call("GET", "/account/chips", { cookie, query });
      return [r.status, r.json.error ?? r.json.variant ?? null];
    };
    assert.deepEqual(await get("variant=baseball"), [200, "baseball"]);
    assert.deepEqual(await get("variant=speed"), [403, "variant"]);
    assert.deepEqual(await get("variant=chess"), [400, "bad-variant"]);
    assert.deepEqual(await get("variant=any"), [200, null]);
    const c = await s.signIn("c@example.com");
    assert.deepEqual(await get("variant=baseball", c.cookie), [403, "variant"]);
  },
  checking,
);

both(
  "the chips of every mode are read at once, and only when asked for",
  async (s) => {
    const { a, code, seats } = await two(s);
    const plain = await chipsOf(s, a);
    // (and what is there before: a badge of its first day)
    const games = (list) => list.filter((p) => p.variant);
    assert.equal("modes" in plain || "payments" in plain, false);
    const none = await chipsOf(s, a, "variant=any");
    assert.deepEqual(none, {
      ...plain,
      modes: none.modes,
      payments: plain.recent,
    });
    // one on a pitch, then one from Home
    const m = match(s, code, seats);
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    s.advance(60_000);
    const { id } = (await sendHome(s, a, homeGame())).json;
    await s.checkDevices();
    const home = (await listHome(s, a)).find((g) => g.id === id);
    const all = await chipsOf(s, a, "variant=any");
    const day = await chipsOf(s, a, "variant=baseball");
    assert.deepEqual(
      all.modes.find((m) => m.variant === "baseball"),
      { variant: "baseball", today: day.today, streak: day.streak },
    );
    assert.equal(all.today.paid, 0);
    assert.deepEqual(games(all.recent), []);
    const [newest] = all.payments;
    assert.deepEqual(
      [newest.kind, newest.variant, newest.amount, newest.opponent, newest.won],
      ["match", "baseball", home.chips, "pro", true],
    );
    assert.equal("pitch" in newest, false);
    const sum = (xs) => xs.reduce((n, x) => n + x, 0);
    for (const p of games(all.payments))
      assert.equal(sum(Object.values(p.parts)), p.amount);
    assert.equal(
      sum(games(all.payments).map((p) => p.amount)),
      all.balance - plain.balance,
    );
    const { news: _, ...rest } = await chipsOf(s, a);
    for (const k of Object.keys(rest)) assert.deepEqual(all[k], rest[k], k);
    // an account with no mode is answered too
    const c = await s.signIn("c@example.com");
    const empty = await chipsOf(s, c, "variant=any");
    assert.deepEqual([empty.modes, games(empty.payments)], [[], []]);
  },
  () => checking(),
);

both("a match left behind leaves the list", async (s) => {
  const { a, code, games, seats } = await two(s);
  await match(s, code, seats).start();
  // the pitch went on to its next match
  s.advance(1000);
  await match(s, code, seats, { n: 2 }).start();
  assert.deepEqual(
    (await games(a)).map((g) => g.n),
    [2],
  );
  // (a session is used now and then, or it ends)
  s.advance(SOCIAL_LIMITS.modeWaitMs / 2);
  assert.equal((await games(a)).length, 1);
  s.advance(SOCIAL_LIMITS.modeWaitMs / 2 + 1);
  assert.deepEqual(await games(a), []);
});

both("its pages go back in time", async (s) => {
  const { a, code, seats } = await two(s);
  for (let n = 1; n <= SOCIAL_LIMITS.gamesPage + 2; n++) {
    const m = match(s, code, seats, { n });
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    s.advance(60_000);
  }
  const page = async (cursor) =>
    (
      await s.call("GET", "/account/games", {
        cookie: a.cookie,
        query: `variant=baseball${cursor ? `&cursor=${cursor}` : ""}`,
      })
    ).json;
  const first = await page();
  assert.deepEqual(
    [first.games.length, first.games[0].n],
    [SOCIAL_LIMITS.gamesPage, SOCIAL_LIMITS.gamesPage + 2],
  );
  const next = await page(first.next);
  assert.deepEqual([next.games.map((g) => g.n), next.next], [[2, 1], null]);
  // and Kubb's list takes no cursor of a mode's
  const wrong = await s.call("GET", "/account/games", {
    cookie: a.cookie,
    query: `cursor=${first.next}`,
  });
  assert.equal(wrong.json.error, "bad-cursor");
});

both(
  "its replay is kept, and read only when the request names it",
  async (s) => {
    const { a, code, seats } = await two(s);
    const m = match(s, code, seats);
    await m.start();
    await m.act(1, OVER);
    const proof = seatProof(code, 1, "k".repeat(22));
    await m.keep({ seats: { A: [seatCommitment(proof)], B: [null] } });
    const read = (query) => s.call("GET", "/replay", { query });
    const never = (await read("pitch=zzzzzzzzzzzz")).json;
    for (const q of ["", "&n=1", "&variant=power"])
      assert.deepEqual((await read(`pitch=${code}${q}`)).json, {
        ...never,
        pitch: code,
      });
    for (const q of ["&variant=baseball", "&variant=any", "&n=1&variant=any"]) {
      const r = (await read(`pitch=${code}${q}`)).json;
      assert.equal(r.variant, "baseball");
      assert.equal(r.replay.setup.variant, "baseball");
      assert.equal(r.replay.snap, snap(OVER));
      assert.deepEqual(
        r.games.map((g) => [g.n, g.winner, g.variant]),
        [[1, "A", "baseball"]],
      );
    }
    // past the replay window the ending is still said, as in the list
    s.advance(40 * DAY);
    const late = (await read(`pitch=${code}&n=1&variant=baseball`)).json;
    assert.deepEqual(
      [late.expired, late.replay, late.result.winner, late.result.how],
      [true, null, "A", "nine"],
    );
    assert.equal(late.games[0].winner, "A");
    // nobody claims a seat of one for Kubb's badges, whether they are open or not
    const claim = await s.call("POST", "/account/claim", {
      cookie: a.cookie,
      body: { pitch: code, n: 1, proof },
    });
    assert.notEqual(claim.status, 200);
    // the match is kept as long as any, its unfinished state past its week
    assert.ok(LIMITS.modeTtl * 1000 > 7 * DAY);
  },
);

// Kubb's own: each answer, and each row on both accounts, before and after a mode's
// matches, unfinished and finished.
both("a mode's matches change nothing of Kubb's", async (s) => {
  const { a, b, code, seats } = await two(s);
  const kubb = (await s.make(a.cookie, { mode: "open" })).json.pitch;
  const meta = { setup: { teams: META.setup.teams } };
  const old = match(s, kubb.code, seats, { variant: null, meta });
  await old.start();
  await old.act(1, OVER);
  await old.keep();
  const tag = async (who) =>
    (
      await s.call("GET", "/account", { cookie: who.cookie })
    ).json.account.tag.slice(1);
  const tags = [await tag(a), await tag(b)];
  const seen = async () => {
    const out = {};
    for (const cookie of [undefined, a.cookie, b.cookie])
      for (const [path, query] of [
        ["/pitches/list"],
        ["/pitches/list", "filter=played"],
        ["/account/pitches"],
        ["/account/watch"],
        ["/account/games"],
        ["/account/badges"],
        ["/account/chips"],
        ["/account/friends"],
        [`/tag/${tags[0]}`],
        [`/tag/${tags[1]}`],
        [`/pitch/${kubb.code}`],
        [`/pitch/${kubb.code}/players`],
        ["/replay", `pitch=${kubb.code}`],
      ]) {
        const r = await s.call("GET", path, { cookie, query });
        out[`${cookie} ${path} ${query}`] = `${r.status} ${r.body}`;
      }
    for (const { id } of [a, b])
      out[id] = (await s.store.query(`acct#${id}`)).filter(
        (r) => !r.sk.startsWith("mode-") && !r.sk.startsWith("session#"),
      );
    out.lines = s.lines.filter((l) => l.event === "product").length;
    return out;
  };
  const before = await seen();
  const m = match(s, code, seats);
  await m.start();
  await m.act(1);
  const next = match(s, code, seats, { n: 2 });
  await next.start();
  await next.act(1, OVER);
  await next.keep({ watched: [b.id] });
  const after = await seen();
  // (limits are counted by the hour, and `lines` by each read above)
  const reads = before.lines;
  delete before.lines;
  assert.ok(after.lines <= reads * 2);
  delete after.lines;
  assert.deepEqual(after, before);
  assert.deepEqual(
    s.lines
      .filter((l) => l.event === "product")
      .filter((l) => /^match-/.test(l.action)).length,
    2,
  );
  const mode = (await s.store.query(`acct#${a.id}`, "mode-")).map((r) =>
    r.sk.slice(0, r.sk.indexOf("#")),
  );
  assert.deepEqual([...new Set(mode)].sort(), [
    "mode-game",
    "mode-made",
    "mode-played",
  ]);
  // the export says them apart, by tag, and deleting the account takes them
  const out = (await s.call("GET", "/account/export", { cookie: a.cookie }))
    .json;
  assert.equal(out.modeGames.length, 2);
  assert.equal(JSON.stringify(out.modeGames).includes(b.id), false);
  await s.call("DELETE", "/account", { cookie: a.cookie });
  assert.deepEqual(await s.store.query(`acct#${a.id}`), []);
});

both("a mode's push must name a mode by its shape", async (s) => {
  const { code, seats } = await two(s);
  for (const variant of ["Base Ball", 7, null, ""]) {
    const r = await match(s, code, seats, { variant: "x" }).keep({ variant });
    assert.deepEqual([r.status, r.json.error], [400, "bad-message"]);
  }
});

test("a mode's match is no device match and is not shared", () => {
  const start = JSON.stringify({ opts: { variant: "baseball" } });
  assert.equal(startsMode(start), true);
  assert.equal(
    startsMode(JSON.stringify({ opts: {}, save: { game: { variant: {} } } })),
    true,
  );
  for (const x of [JSON.stringify({ opts: {} }), "-", undefined])
    assert.equal(startsMode(x), false);
  const g = { log: [{ a: { type: "throw" } }], end: { throws: 1 } };
  assert.equal(shareProblem({ ...g, start }), "engine");
  assert.equal(shareProblem({ ...g, start: '{"opts":{}}' }), null);
});

both("emotes sent in a mode's match count as any do", async (s) => {
  const { a, code, seats } = await two(s);
  const m = match(s, code, seats);
  await m.start();
  await m.act(1, OVER);
  const one = { s: 0, d: 1, by: "A", seat: 0, id: "crying-baton", acct: a.id };
  for (let i = 0; i < 2; i++) await m.keep({ emotes: [one, one] });
  for (const pk of [`acct#${a.id}`, `pitch#${code}`])
    assert.equal((await s.store.get(pk, "emote-use"))["crying-baton"], 2);
});

// A match from Home as the web sends it (API.md "Modes", "Games from Home").
const homeGame = ({ seed = 1, variant = "baseball", over, ...more } = {}) => ({
  mode: "solo",
  engine: "4.0.2",
  start: JSON.stringify({
    opts: {
      mode: "match",
      variant,
      variantRev: 1,
      seed,
      cpu: "B",
      computer: "pro",
      start: {
        year: 2026,
        month: 12,
        day: 10,
        hour: 11,
        min: 30,
        utcOffset: -360,
      },
      teams: {
        A: { name: "Brave Birch", players: [{ name: "Brave Birch" }] },
        B: { name: "Pro Bot", players: [{ name: "Pro Bot", level: "pro" }] },
      },
      ...more,
    },
  }),
  actions: Array.from({ length: 40 }, (_, i) => ({ type: "throw", i })),
  ...(over === null ? {} : { final: snap(over ?? OVER) }),
});
const sendHome = (s, who, g, extra = {}) =>
  s.call("POST", "/game", { cookie: who?.cookie, body: { g, ...extra } });
const listHome = async (s, who, variant = "baseball") =>
  (
    await s.call("GET", "/account/games", {
      cookie: who.cookie,
      query: `variant=${variant}`,
    })
  ).json.games;

both(
  "a mode's match a side with nobody on it resigned is played, and not won",
  async (s) => {
    const { a, code, games } = await two(s);
    const had = (await chipsOf(s, a)).balance;
    const setup = (b) => ({
      ...META,
      setup: {
        ...META.setup,
        teams: { ...META.setup.teams, B: { players: b } },
      },
    });
    const bot = { name: "Pro Bot", level: "pro", cpu: true };
    const gaveUp = { ...OVER, how: "resigned" };
    // the computer's side alone; then with a person on it, who may
    for (const [n, players, won] of [
      [1, [bot], null],
      [2, [bot, { name: "Calm Cedar" }], true],
    ]) {
      const seats = { A: [a.id], B: players.map(() => null) };
      const m = match(s, code, seats, { n, meta: setup(players) });
      await m.start();
      await m.act(1, gaveUp);
      await m.keep();
      assert.deepEqual(await s.verify(), ["ok"]);
      const game = (await games(a)).find((g) => g.n === n);
      assert.equal(game.won, won, `match ${n}`);
      assert.equal(game.chips > 0, won === true, `match ${n}`);
    }
    const rows = await s.store.query(`acct#${a.id}`, "mode-game#");
    const row = rows.find((r) => r.n === 1);
    assert.deepEqual([row.checked, row.paid, row.facts], [true, 0, undefined]);
    assert.ok((await chipsOf(s, a)).balance > had);
  },
  checking,
);

both(
  "a match from Home is kept once, checked and paid",
  async (s) => {
    const a = await s.signIn("a@example.com");
    await grantModes(s.store, a.id, ["baseball"], { now: s.now });
    const kubb = async () => [
      (await s.call("GET", "/account/games", { cookie: a.cookie })).body,
      (await s.call("GET", "/account/stats", { cookie: a.cookie })).body,
    ];
    const before = await kubb();
    const had = (await chipsOf(s, a)).balance;
    const earned = async () => (await chipsOf(s, a)).balance - had;
    const g = homeGame();
    const sent = await sendHome(s, a, g, { forAccount: a.id });
    assert.equal(sent.status, 200);
    assert.match(sent.json.id, /^[0-9a-f]{32}$/);
    const [row, ...rest] = await listHome(s, a);
    assert.deepEqual(rest, []);
    assert.deepEqual(
      [row.id, row.pitch, row.n, row.over, row.side, row.won, row.how],
      [sent.json.id, null, null, true, "A", true, "nine"],
    );
    assert.equal(row.started, Date.UTC(2026, 11, 10, 17, 30));
    assert.deepEqual(
      [row.actions, row.chips, row.checked, row.with],
      [40, null, null, []],
    );
    assert.deepEqual(
      row.vs.map((x) => x.bot),
      ["pro"],
    );
    // sent again before the check, without its last snapshot: the same row, asked again
    s.advance(10 * MINUTE);
    const again = await sendHome(s, a, homeGame({ over: null }));
    assert.equal(again.json.id, sent.json.id);
    assert.equal(s.records.size, 1);
    assert.equal(s.deviceJobs.length, 2);
    assert.deepEqual(await s.checkDevices(), ["ok", "had"]);
    assert.equal(reel.asked[0].home, true);
    const [done] = await listHome(s, a);
    assert.equal(done.checked, true);
    assert.ok(done.chips > 0);
    assert.equal(await earned(), done.chips);
    // and after it: nothing is asked and nothing more is paid
    await sendHome(s, a, g);
    assert.equal(s.deviceJobs.length, 0);
    assert.equal(await earned(), done.chips);
    assert.equal((await listHome(s, a)).length, 1);
    // nothing of Kubb's moved
    assert.deepEqual(await kubb(), before);
    const rows = await s.store.query(`acct#${a.id}`);
    assert.deepEqual(
      rows.filter((r) => /^(log|match|with|gtag)#/.test(r.sk)),
      [],
    );
    assert.equal(
      s.lines.some((l) => l.event === "product" && l.action === "game"),
      false,
    );
    // its recording goes with the account
    const gone = await s.call("DELETE", "/account", { cookie: a.cookie });
    assert.equal(gone.status, 204);
    assert.equal(s.records.size, 0);
  },
  () => checking(),
);

both(
  "an account stopped from earning is paid for no mode's match, on a pitch or from Home",
  async (s) => {
    const { a, b, code, games, seats } = await two(s);
    const day = async (who) =>
      (await chipsOf(s, who, "variant=baseball")).today;
    const onPitch = async (n) => {
      const m = match(s, code, seats, { n });
      await m.start();
      await m.act(1, OVER);
      await m.keep();
      assert.deepEqual(await s.verify(), ["ok"]);
      s.advance(1000);
      const line = async (who) => (await games(who)).find((g) => g.n === n);
      return [await line(a), await line(b)];
    };
    const fromHome = async (seed) => {
      const { id } = (await sendHome(s, a, homeGame({ seed }))).json;
      assert.deepEqual(await s.checkDevices(), ["ok"]);
      s.advance(1000);
      return (await listHome(s, a)).find((g) => g.id === id);
    };
    const stopped = await setChipsStop(s.store, a.id, "made-up reason", {
      now: s.now,
    });
    assert.equal(stopped.ok, true);
    const [won, lost] = await onPitch(1);
    // won and checked, with its badges; only the pay is none, and only theirs
    assert.deepEqual([won.won, won.chips, lost.chips], [true, 0, B.played]);
    assert.ok(won.badges.length > 0);
    const home = await fromHome(1);
    assert.deepEqual([home.won, home.checked, home.chips], [true, true, 0]);
    assert.equal((await day(a)).paid, 0);
    assert.equal((await day(b)).paid, 1);
    // allowed again
    await setChipsStop(s.store, a.id, null, { now: s.now });
    assert.ok((await onPitch(2))[0].chips > 0);
    assert.ok((await fromHome(2)).chips > 0);
    assert.equal((await day(a)).paid, 2);
  },
  checking,
);

both(
  "a recording from Home is paid for once, whoever sends it",
  async (s) => {
    const [a, b, c] = [
      await s.signIn("a@example.com"),
      await s.signIn("b@example.com"),
      await s.signIn("c@example.com"),
    ];
    for (const { id } of [a, b, c])
      await grantModes(s.store, id, ["baseball"], { now: s.now });
    const chips = async (who) => {
      const { balance, today, streak } = await chipsOf(
        s,
        who,
        "variant=baseball",
      );
      return [balance, today.paid, streak];
    };
    const start = await Promise.all([a, b, c].map(chips));
    const g = homeGame();
    // the first account's check cannot be made: nothing is paid, and nothing is taken
    reel.out = { ok: false, why: "engine", step: "engine" };
    const { id } = (await sendHome(s, a, g)).json;
    assert.deepEqual(await s.checkDevices(), ["engine"]);
    assert.ok(!(await s.store.get(`first#game#${id}`, "paid")));
    reel.out = null;
    // sent again it is paid, once
    s.advance(10 * MINUTE);
    await sendHome(s, a, g);
    assert.deepEqual(await s.checkDevices(), ["ok"]);
    const [paid] = await listHome(s, a);
    assert.ok(paid.chips > 0);
    assert.deepEqual(await chips(a), [start[0][0] + paid.chips, 1, 1]);
    const mark = await s.store.get(`first#game#${id}`, "paid");
    assert.equal(JSON.stringify(mark).includes(a.id), false);
    // under a key the push function's role may write (infra/pitches.json)
    const watch = JSON.parse(
      fs.readFileSync("infra/pitches.json", "utf8"),
    ).Resources;
    const allowed = Object.values(watch)
      .flatMap((r) => r.Properties?.Policies ?? [])
      .flatMap((p) => p.PolicyDocument.Statement)
      .find((x) => x.Sid === "WatchItems").Condition["ForAllValues:StringLike"][
      "dynamodb:LeadingKeys"
    ];
    assert.ok(allowed.some((k) => mark.pk.startsWith(k.replace(/\*$/, ""))));
    // the same recording from another account is in its games, and pays nothing
    await sendHome(s, b, g);
    assert.deepEqual(await s.checkDevices(), ["ok"]);
    const [other] = await listHome(s, b);
    assert.deepEqual([other.id, other.checked, other.chips], [id, true, 0]);
    assert.deepEqual(await chips(b), start[1]);
    const [row] = await s.store.query(`acct#${b.id}`, "mode-game#");
    assert.equal(row.facts, undefined);
    assert.deepEqual(await s.store.query(`acct#${b.id}`, "mode-badge#"), []);
    // two accounts before either is checked: one payment
    const next = homeGame({ seed: 2 });
    await Promise.all([sendHome(s, b, next), sendHome(s, c, next)]);
    assert.deepEqual(await s.checkDevices(), ["ok", "ok"]);
    const both = [await chips(b), await chips(c)];
    assert.equal(both[0][1] + both[1][1], 1);
    // a match of its own pays as ever
    await sendHome(s, b, homeGame({ seed: 3 }));
    await s.checkDevices();
    assert.ok((await listHome(s, b)).some((x) => x.chips > 0));
    // and the mark outlives the account that was paid
    await s.call("DELETE", "/account", { cookie: a.cookie });
    assert.ok(await s.store.get(`first#game#${id}`, "paid"));
  },
  () => checking(),
);

// The same game as its device might have written it down another day.
const rewritten = (g) => {
  const start = JSON.parse(g.start);
  start.opts.start.day += 1;
  const actions = g.actions.map((a) => ({ ...a, note: "x" }));
  return { ...g, engine: "4.0.9", start: JSON.stringify(start), actions };
};
// A row kept before 2026-12-23, under its recording's id then.
async function asKeptBefore(s, who, g, id) {
  const [row] = (await s.store.query(`acct#${who.id}`, "mode-game#")).filter(
    (r) => r.home === id,
  );
  const old = sentId(g);
  await s.store.del(row.pk, row.sk);
  await s.store.put({ ...row, sk: row.sk.replace(id, old), home: old });
  return old;
}

both(
  "a game from Home is paid once, however its recording is written",
  async (s) => {
    const [a, b] = [
      await s.signIn("a@example.com"),
      await s.signIn("b@example.com"),
    ];
    for (const x of [a, b])
      await grantModes(s.store, x.id, ["baseball"], { now: s.now });
    const paid = async (who) =>
      (await listHome(s, who)).filter((x) => x.chips > 0).length;
    const wins = async (who) =>
      (await s.store.query(`acct#${who.id}`, "mode-game#")).filter(
        (r) => r.facts,
      ).length;
    const g = homeGame();
    const { id } = (await sendHome(s, a, g)).json;
    await s.checkDevices();
    for (const who of [a, b]) {
      assert.equal((await sendHome(s, who, rewritten(g))).json.id, id);
      await s.checkDevices();
    }
    assert.deepEqual([await paid(a), await wins(a)], [1, 1]);
    assert.deepEqual([await paid(b), await wins(b)], [0, 0]);
    // another game is its own
    await sendHome(s, b, homeGame({ seed: 2 }));
    await s.checkDevices();
    assert.deepEqual([await paid(b), await wins(b)], [1, 1]);
  },
  () => checking(),
);

both(
  "a game from Home that began before its mode was taken away is kept, paid and counted",
  async (s) => {
    const a = await s.signIn("a@example.com");
    const DAY = 24 * 60 * MINUTE;
    const began = Date.UTC(2026, 11, 10, 17, 30);
    const taken = (at) =>
      revokeModes(s.store, a.id, ["baseball"], { now: () => at });
    const sent = async (seed) => {
      const r = await sendHome(s, a, homeGame({ seed }));
      return r.status === 200 ? "kept" : r.json.error;
    };
    // never had it
    assert.equal(await sent(1), "variant");
    await grantModes(s.store, a.id, ["baseball", "power"], { now: s.now });
    await taken(began);
    // began as it was taken away, or after
    assert.equal(await sent(1), "variant");
    await grantModes(s.store, a.id, ["baseball"], { now: s.now });
    await taken(began + MINUTE);
    s.advance(began + 5 * MINUTE - s.now());
    assert.equal(await sent(1), "kept");
    await s.checkDevices();
    const [row] = await s.store.query(`acct#${a.id}`, "mode-game#");
    assert.deepEqual([row.checked, row.paid > 0], [true, true]);
    assert.ok((await s.store.query(`acct#${a.id}`, "mode-badge#")).length > 0);
    // a mode it had not lost is no way in for another
    const other = await sendHome(s, a, homeGame({ variant: "speed" }));
    assert.equal(other.json.error, "variant");
    // one waiting for its check is asked for again when the chips are read
    assert.equal(await sent(2), "kept");
    s.deviceJobs.length = 0;
    s.advance(60 * MINUTE);
    await s.call("GET", "/account/chips", { cookie: a.cookie });
    assert.equal(s.deviceJobs.length, 1);
    // for 7 days
    s.advance(began + MINUTE + 7 * DAY - 1 - s.now());
    a.cookie = (await s.signIn("a@example.com")).cookie;
    assert.equal(await sent(3), "kept");
    s.advance(1);
    assert.equal(await sent(4), "variant");
  },
  () => checking(),
);

both(
  "a game from Home kept under its earlier id is found, checked and paid once",
  async (s) => {
    const [a, b] = [
      await s.signIn("a@example.com"),
      await s.signIn("b@example.com"),
    ];
    for (const x of [a, b])
      await grantModes(s.store, x.id, ["baseball"], { now: s.now });
    const rows = async (who) =>
      (await s.store.query(`acct#${who.id}`, "mode-game#")).map((r) => [
        r.home,
        r.checked,
        r.paid > 0,
      ]);
    // waiting for its check: sent again it is the same row, and that one is paid
    const g = homeGame();
    const sent = (await sendHome(s, a, g)).json.id;
    const old = await asKeptBefore(s, a, g, sent);
    assert.equal((await sendHome(s, a, g)).json.id, old);
    await s.checkDevices();
    assert.deepEqual(await rows(a), [[old, true, true]]);
    await sendHome(s, a, g);
    await s.checkDevices();
    assert.deepEqual(await rows(a), [[old, true, true]]);
    // paid under that id before: no other account is paid for it
    const next = homeGame({ seed: 2 });
    await s.store.put({
      pk: `first#game#${sentId(next)}`,
      sk: "paid",
      at: s.now(),
    });
    await sendHome(s, b, next);
    await s.checkDevices();
    assert.deepEqual(await rows(b), [[gameId(next), true, false]]);
  },
  () => checking(),
);

// A mode's matches, each asked about a while after the last time.
both(
  "a finished match with no verdict is asked for again when its account reads",
  async (s) => {
    const { a, b, code, games, seats } = await two(s);
    const m = match(s, code, seats);
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    reel.out = { ok: false, why: "engine", step: "engine" };
    await sendHome(s, a, homeGame());
    assert.deepEqual(await s.verify(), ["engine"]);
    assert.deepEqual(await s.checkDevices(), ["engine"]);
    const asked = async () => [await s.verify(), await s.checkDevices()];
    const none = [[], []];
    // not at once
    await games(a);
    await chipsOf(s, a, "variant=baseball");
    assert.deepEqual(await asked(), none);
    // a while later: once, by whichever read comes first, then further and further apart
    for (const wait of [10, 60, 120]) {
      s.advance(wait * MINUTE);
      await chipsOf(s, a, wait === 60 ? "" : "variant=baseball");
      assert.deepEqual(await asked(), [["engine"], ["engine"]], `${wait}`);
      await games(a);
      s.advance(9 * MINUTE);
      await games(a);
      assert.deepEqual(await asked(), none);
    }
    // the check can play it again: both are paid, once, and asked for no more
    reel.out = null;
    s.advance(24 * 60 * MINUTE);
    assert.ok((await games(a)).every((g) => g.chips === null));
    assert.deepEqual(await asked(), [["ok"], ["ok"]]);
    assert.ok((await games(a)).every((g) => g.chips > 0));
    s.advance(24 * 60 * MINUTE);
    await games(a);
    await games(b);
    assert.deepEqual(await asked(), none);
  },
  () => checking(),
);

both(
  "one game sent many times is checked once until it is due again",
  async (s) => {
    const a = await s.signIn("a@example.com");
    await grantModes(s.store, a.id, ["baseball"], { now: s.now });
    const g = homeGame();
    await Promise.all(Array.from({ length: 20 }, () => sendHome(s, a, g)));
    for (let i = 0; i < 20; i++)
      assert.equal((await sendHome(s, a, g)).status, 200);
    assert.equal(s.deviceJobs.length, 1);
    s.advance(10 * MINUTE);
    for (let i = 0; i < 5; i++) await sendHome(s, a, g);
    assert.equal(s.deviceJobs.length, 2);
  },
  () => checking(),
);

test("an ask is claimed, waits longer each time, and has a limit an hour", async () => {
  let t = T0;
  const now = () => t;
  const store = memoryAccountsStore({ now });
  const jobs = [];
  let fails = false;
  const checks = createModeChecks({
    store,
    now,
    startDeviceCheck: async (job) => {
      if (fails) throw new Error("no function");
      jobs.push(job);
    },
  });
  const row = (n, more = {}) => ({
    pk: "acct#x",
    sk: `mode-game#power#${n}`,
    variant: "power",
    home: `h${n}`,
    record: `r${n}`,
    over: true,
    at: T0,
    ...more,
  });
  const read = (n) => store.get("acct#x", row(n).sk);
  assert.deepEqual(
    [1, 2, 3, 4, 7, 30].map((n) => waitAfter(n) / MINUTE),
    [10, 60, 120, 240, 1440, 1440],
  );
  // an ask that failed leaves the row free at once
  await store.put(row(1));
  fails = true;
  await assert.rejects(checks.ask("x", await read(1)), /no function/);
  fails = false;
  assert.equal(await checks.ask("x", await read(1)), true);
  // a row as it was before that ask: the claim is gone
  assert.equal(await checks.ask("x", row(1)), false);
  assert.deepEqual(
    jobs.map((j) => [j.acct, j.record, j.variant, j.tries]),
    [["x", "r1", "power", 1]],
  );
  // a pitch's, with nobody to check one here, and one that is settled or not over
  for (const more of [{ home: null }, { checked: false }, { over: false }])
    assert.equal(await checks.ask("x", row(1, more)), false);
  // five a read, twenty an hour
  t += 60 * MINUTE;
  jobs.length = 0;
  const rows = Array.from({ length: 30 }, (_, i) => row(100 + i));
  for (const r of rows) await store.put(r);
  const all = () => store.query("acct#x", "mode-game#power#1");
  for (const total of [5, 10, 15, 20, 20]) {
    await checks.again(
      "x",
      (await all()).filter((r) => r.sk.length > 18),
    );
    assert.equal(jobs.length, total);
  }
  // a read never fails for them
  t += 60 * MINUTE;
  fails = true;
  await checks.look("x", ["power"]);
  assert.equal(jobs.length, 20);
});

both(
  "a match from Home that is refused, waits, or is not one",
  async (s) => {
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    await grantModes(s.store, a.id, ["baseball", "speed"], { now: s.now });
    const refused = async (who, g, status, error, extra) => {
      const r = await sendHome(s, who, g, extra);
      assert.deepEqual([r.status, r.json.error], [status, error]);
    };
    await refused(null, homeGame(), 403, "variant");
    await refused(b, homeGame(), 403, "variant");
    await refused(a, homeGame({ variant: "power" }), 403, "variant");
    await refused(a, homeGame(), 409, "account-changed", { forAccount: b.id });
    await refused(a, homeGame({ cpu: undefined }), 400, "bad-message");
    await refused(a, homeGame({ cpu: ["A", "B"] }), 400, "bad-message");
    await refused(a, { ...homeGame(), mode: "watch" }, 400, "bad-message");
    assert.equal(s.records.size, 0);
    const had = (await chipsOf(s, a)).balance;

    // no engine for it: no verdict, and the match sent again asks again
    reel.out = { ok: false, why: "engine", step: "engine" };
    await sendHome(s, a, homeGame());
    assert.deepEqual(await s.checkDevices(), ["engine"]);
    assert.equal((await listHome(s, a))[0].checked, null);
    // played again and not so: refused for good, whatever its last snapshot said
    reel.out = { ok: false, why: "does-not-replay", step: "home" };
    s.advance(10 * MINUTE);
    await sendHome(s, a, homeGame());
    assert.deepEqual(await s.checkDevices(), ["refused"]);
    const [row] = await listHome(s, a);
    assert.deepEqual([row.checked, row.chips, row.won], [false, 0, null]);
    reel.out = null;
    s.advance(10 * MINUTE);
    await sendHome(s, a, homeGame());
    assert.equal(s.deviceJobs.length, 0);
    assert.equal((await chipsOf(s, a)).balance, had);
    // the seats that were played are not the start's: two people, the computer on the
    // account's side, on both, or a third
    const met = { result: "won", how: "nine", vsBot: "pro" };
    const person = { result: "won", how: "nine" };
    for (const [seed, seats] of [
      { A: person, B: person },
      { A: person, B: met },
      { A: met, B: met },
      { A: met, B: person, C: person },
    ].entries()) {
      reel.seats = seats;
      const sent = await sendHome(s, a, homeGame({ seed: 10 + seed }));
      assert.deepEqual(await s.checkDevices(), ["refused"]);
      const kept = (await listHome(s, a)).find((x) => x.id === sent.json.id);
      assert.deepEqual([kept.checked, kept.chips, kept.won], [false, 0, null]);
    }
    reel.seats = null;
    assert.equal((await chipsOf(s, a)).balance, had);
    // the result is the check's, not the snapshot's
    reel.facts = { ...reel.facts, result: "lost", how: "king" };
    await sendHome(s, a, homeGame({ seed: 2 }));
    assert.deepEqual(await s.checkDevices(), ["ok"]);
    const two = (await listHome(s, a)).find((x) => x.checked);
    assert.deepEqual([two.won, two.how], [false, "king"]);
  },
  () => checking(),
);

both(
  "a race of many lanes from Home is one person's among the computer's",
  async (s) => {
    const a = await s.signIn("a@example.com");
    await grantModes(s.store, a.id, ["speed"], { now: s.now });
    const bot = { name: "Club Bot", level: "club", cpu: true };
    const race = (seed, at = 0) =>
      homeGame({
        seed,
        variant: "speed",
        over: null,
        variantOptions: {
          players: Object.assign(Array(8).fill(bot), {
            [at]: { name: "Brave Birch" },
          }),
        },
      });
    const facts = { result: "lost", how: "first", vsBot: "club" };
    const lanes = (mine, more) =>
      Object.fromEntries(
        [..."ABCDEFGH"].map((x) => [
          x,
          x === mine ? { ...facts, ...more } : { ...facts, cpu: true },
        ]),
      );
    const one = async (g) => {
      const { id } = (await sendHome(s, a, g)).json;
      const [check] = await s.checkDevices();
      const line = (await listHome(s, a, "speed")).find((x) => x.id === id);
      return { check, line };
    };
    const { win, played } = MODE_CHIPS.speed;
    reel.seats = lanes("A", { result: "won" });
    const won = await one(race(1));
    assert.equal(won.check, "ok");
    assert.deepEqual(
      [won.line.side, won.line.won, won.line.checked],
      ["A", true, true],
    );
    assert.ok(won.line.chips >= played + win.club);
    assert.deepEqual(
      won.line.vs.map((x) => x.bot),
      Array(7).fill("club"),
    );
    // beaten by any of the seven, from a lane that is not the first
    reel.seats = lanes("C");
    const lost = await one(race(2, 2));
    assert.deepEqual(
      [lost.check, lost.line.side, lost.line.won, lost.line.chips],
      ["ok", "C", false, played],
    );
    assert.equal(lost.line.vs.length, 7);
    // the person was in another lane than the start's
    const other = await one(race(3));
    assert.deepEqual(
      [other.check, other.line.checked, other.line.chips],
      ["refused", false, 0],
    );
  },
  () => checking(),
);

test("Kubb 99 pays by place", () => {
  const own = MODE_CHIPS.speed.games.many;
  const at = (place, more = {}, lanes = 8, actions = 40) =>
    placeChips({ result: "lost", place, lanes, ...more }, actions, own);
  assert.deepEqual(
    [1, 2, 4, 8].map((p) => at(p)),
    [21, 18, 12, 0],
  );
  assert.deepEqual(
    ["club", "beginner", "pro"].map((vsBot) => at(1, { vsBot })),
    [14, 7, 21],
  );
  assert.equal(at(1, {}, 12), 33);
  // a dead heat: both at the top are second
  assert.equal(at(1, { result: "tied" }), at(2, { result: "tied" }));
  assert.equal(at(2, { resigned: true }), 0);
  assert.equal(at(1, {}, 8, own.resign.minActions - 1), 0);
  // a game with no such entry, and facts with no place
  assert.equal(placeChips({ place: 1, lanes: 8 }, 40, MODE_CHIPS.speed), 0);
  assert.equal(at(undefined), 0);
});

both(
  "Kubb 99 has its own pay and day, and King Race keeps its own",
  async (s) => {
    const { a } = await two(s);
    await grantModes(s.store, a.id, ["speed"], { now: s.now });
    const { games, ...king } = MODE_CHIPS.speed;
    const own = games.many;
    const play = async (seed, game) => {
      const g = homeGame({
        seed,
        variant: "speed",
        game,
        over: null,
        variantOptions: {
          players: LANES8.map((_, i) =>
            i
              ? { name: "Club Bot", level: "club", cpu: true }
              : { name: "Brave Birch" },
          ),
        },
      });
      const { id } = (await sendHome(s, a, g)).json;
      assert.deepEqual(await s.checkDevices(), ["ok"]);
      return (await listHome(s, a, "speed")).find((x) => x.id === id).chips;
    };
    // the person is second of eight, in lane A
    const facts = { how: "last", ownClock: true, lanes: 8, vsBot: "club" };
    reel.seats = Object.fromEntries(
      LANES8.map((L, i) => [
        L,
        {
          ...facts,
          result: L === "B" ? "won" : "lost",
          place: [2, 1][i] ?? i + 1,
          ...(L === "A" ? {} : { cpu: true }),
        },
      ]),
    );
    const second = own.played + 6 * own.ahead.club;
    for (let i = 1; i <= own.perDay; i++)
      assert.equal(await play(i, "many"), second);
    assert.equal(await play(50, "many"), 0);
    // King Race's day is untouched, and a place in it pays nothing more
    assert.equal(await play(51, "kingrace"), king.played);
    const answer = await chipsOf(s, a, "variant=speed");
    assert.deepEqual(
      [answer.today.paid, answer.today.of],
      [own.perDay + 1, own.perDay + king.perDay],
    );
  },
  () => checking(),
);

both(
  "races from Home and from a pitch are paid out of one day",
  async (s) => {
    const { a, code, seats } = await two(s);
    await grantModes(s.store, a.id, ["speed"], { now: s.now });
    const race = (seed) => {
      const g = homeGame({
        seed,
        variant: "speed",
        game: "kingrace",
        over: null,
      });
      g.start = JSON.stringify({ ...JSON.parse(g.start), race: {} });
      return g;
    };
    reel.facts = {
      result: "won",
      how: "king",
      resigned: false,
      ownClock: true,
      time: 31240,
    };
    const of = MODE_CHIPS.speed.perDay;
    for (let i = 0; i < of - 1; i++) await sendHome(s, a, race(i + 1));
    assert.deepEqual(new Set(await s.checkDevices()), new Set(["ok"]));
    const day = async () => (await chipsOf(s, a, "variant=speed")).today;
    assert.equal((await day()).paid, of - 1);
    // the last of the day on a pitch, and the next from Home is not paid
    const { ownClock, ...onPitch } = reel.facts;
    reel.facts = onPitch;
    const meta = { ...META, setup: { ...META.setup, variant: "speed" } };
    const m = match(s, code, seats, { variant: "speed", meta });
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    assert.deepEqual(await s.verify(), ["ok"]);
    assert.equal((await day()).paid, of);
    reel.facts = { ...onPitch, ownClock };
    const last = await sendHome(s, a, race(of + 1));
    assert.deepEqual(await s.checkDevices(), ["ok"]);
    const games = await listHome(s, a, "speed");
    const row = games.find((x) => x.id === last.json.id);
    assert.deepEqual([row.checked, row.chips, row.game], [true, 0, "kingrace"]);
    assert.equal(row.time, 31240);
    // whose clock a time came from is kept with it
    const rows = (await s.store.query(`acct#${a.id}`)).filter((r) =>
      r.sk.startsWith("mode-game#speed#"),
    );
    for (const r of rows)
      assert.equal(r.facts.ownClock, r.home ? true : undefined);
  },
  () => checking(),
);

both(
  "a match played under rules since changed is kept as played, and pays nothing",
  async (s) => {
    const { a, code, games, seats } = await two(s);
    const had = (await chipsOf(s, a)).balance;
    const old = { ok: false, why: "engine", step: "old" };
    const m = match(s, code, seats);
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    reel.out = old;
    assert.deepEqual(await s.verify(), ["old"]);
    const settled = (g) => [g.won, g.how, g.chips, g.checked, g.old];
    const [pitch] = await games(a);
    assert.deepEqual(settled(pitch), [true, "nine", 0, null, true]);
    // the pitch still says how it ended, and a push sent again asks the check nothing
    const kept = await s.call("GET", "/replay", {
      query: `pitch=${code}&variant=any`,
    });
    assert.equal(kept.json.games[0].winner, "A");
    const asked = reel.asked.length;
    const again = await s.again({ pitch: code, made: T0, n: 1 });
    assert.equal(again.verify, "old");
    assert.equal(reel.asked.length, asked);
    // one from Home, sent late
    const { id } = (await sendHome(s, a, homeGame())).json;
    assert.deepEqual(await s.checkDevices(), ["old"]);
    const home = async () => (await listHome(s, a)).find((g) => g.id === id);
    assert.deepEqual(settled(await home()), [true, "nine", 0, null, true]);
    assert.deepEqual(await s.store.query(`acct#${a.id}`, "mode-badge#"), []);
    // settled: sent again it is asked about no more
    reel.out = null;
    assert.equal((await sendHome(s, a, homeGame())).status, 200);
    assert.equal(s.deviceJobs.length, 0);
    assert.equal((await chipsOf(s, a)).balance, had);
    // a match of today's rules pays, however it was won, and is not called old
    reel.facts = { result: "won", how: "a way nobody has named" };
    const next = (await sendHome(s, a, homeGame({ seed: 2 }))).json.id;
    assert.deepEqual(await s.checkDevices(), ["ok"]);
    const now = (await listHome(s, a)).find((g) => g.id === next);
    assert.deepEqual(
      [now.won, now.how, now.checked, "old" in now],
      [true, "a way nobody has named", true, false],
    );
    assert.ok(now.chips > 0);
  },
  () => checking(),
);

const POWER = {
  variant: "power",
  meta: { ...META, setup: { ...META.setup, variant: "power" } },
};

both(
  "a checked match's badges are on its line and counted once; a forged one's never",
  async (s) => {
    const { a, b, code, games, seats } = await two(s, "power");
    const m = match(s, code, seats, POWER);
    const whole = async (x) => {
      await x.start();
      await x.act(1, OVER);
      await x.keep();
    };
    await whole(m);
    assert.deepEqual(await s.verify(), ["ok"]);
    const played = { id: "powerPlayed", level: "beginner" };
    const badges = async (who) => (await games(who))[0].badges;
    const first = [played, { id: "powerWon", level: "beginner" }];
    assert.deepEqual(await badges(a), first);
    assert.deepEqual(await badges(b), [played]);
    const wins = async () =>
      (await s.store.get(`acct#${a.id}`, "mode-badge#powerWon")).count;
    assert.equal(await wins(), 1);
    // the pushes again, and the check
    await whole(m);
    await s.verify();
    await s.again({ pitch: code, made: T0, n: 1 });
    assert.deepEqual(await badges(a), first);
    assert.equal(await wins(), 1);
    // one that does not play again
    s.advance(1000);
    reel.out = { ok: false, why: "does-not-replay", step: "snap" };
    await whole(match(s, code, seats, { ...POWER, n: 2 }));
    assert.deepEqual(await s.verify(), ["does-not-replay"]);
    assert.deepEqual(await badges(a), []);
    assert.equal(await wins(), 1);
  },
  checking,
);

both(
  "a race won with the other racer down to the king",
  async (s) => {
    const { a, b, code, games, seats } = await two(s, "speed");
    reel.facts = { result: "won", finished: true, resigned: false, down: 5 };
    reel.other = { finished: false };
    const m = match(s, code, seats, {
      variant: "speed",
      meta: { ...META, setup: { ...META.setup, variant: "speed" } },
    });
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    assert.deepEqual(await s.verify(), ["ok"]);
    const has = async (who) =>
      (await games(who))[0].badges.some((x) => x.id === "photoFinish");
    assert.deepEqual([await has(a), await has(b)], [true, false]);
  },
  checking,
);

both(
  "badges that cannot be counted keep nobody's chips waiting",
  async (s) => {
    const { a, code, games, seats } = await two(s, "power");
    const m = match(s, code, seats, POWER);
    await m.start();
    await m.act(1, OVER);
    await m.keep();
    const { query } = s.store;
    s.store.query = async (pk, prefix) => {
      if (prefix === "mode-badge#") throw new Error("throttled");
      return query.call(s.store, pk, prefix);
    };
    assert.deepEqual(await s.verify(), ["ok"]);
    s.store.query = query;
    assert.equal(s.lines.filter((l) => l.error === "mode badges").length, 2);
    const [game] = await games(a);
    assert.deepEqual([game.chips > 0, game.badges], [true, null]);
    assert.ok(s.lines.some((l) => l.error === "mode badges"));
    // they come when they are read
    const r = await s.call("GET", "/account/badges", {
      cookie: a.cookie,
      query: "variant=any",
    });
    assert.equal(r.json.badges.find((b) => b.id === "powerWon").count, 1);
    // one failure is not even seen
    s.advance(1000);
    const next = match(s, code, seats, { ...POWER, n: 2 });
    await next.start();
    await next.act(1, OVER);
    await next.keep();
    let failures = 1;
    s.store.query = async (pk, prefix) => {
      if (prefix === "mode-badge#" && failures-- > 0)
        throw new Error("throttled");
      return query.call(s.store, pk, prefix);
    };
    assert.deepEqual(await s.verify(), ["ok"]);
    s.store.query = query;
    assert.deepEqual((await games(a))[0].badges, []);
  },
  checking,
);

both(
  "a match says what was picked of its mode's options, and no more of them",
  async (s) => {
    const { a, b, code, games, seats } = await two(s);
    const lines = async (seed, variantOptions) => {
      const g = homeGame({ seed, over: null, variantOptions });
      const { id } = (await sendHome(s, a, g)).json;
      return (await listHome(s, a)).find((x) => x.id === id).options;
    };
    assert.deepEqual(await lines(1, { innings: 9 }), { innings: 9 });
    assert.equal(await lines(2, undefined), undefined);
    assert.deepEqual(
      await lines(3, {
        game: "two",
        night: true,
        park: "old",
        note: "Not A Plain Word",
        "bad key": 1,
        half: 1.5,
        list: [1],
        deep: { a: 1 },
      }),
      { night: true, park: "old" },
    );
    // on a pitch, for both players
    const meta = {
      ...META,
      setup: { ...META.setup, variantOptions: { innings: 8 } },
    };
    await match(s, code, seats, { meta }).start();
    for (const who of [a, b])
      assert.deepEqual((await games(who)).find((g) => g.pitch).options, {
        innings: 8,
      });
  },
  () => checking(),
);

both(
  "a client that sends no header is answered byte for byte as before every mode was public",
  async (s) => {
    const none = await s.signIn("none@example.test");
    const some = await s.signIn("some@example.test");
    const had = await s.signIn("had@example.test");
    for (const { cookie } of [none, some, had])
      await s.call("PUT", "/account/card", {
        cookie,
        body: { name: "Brave Birch", king: "snow" },
      });
    await grantModes(s.store, some.id, ["baseball"], { now: s.now });
    await grantModes(s.store, had.id, ["power"], { now: s.now });
    await revokeModes(s.store, had.id, ["power"], { now: s.now });
    const pitch = (await s.make(some.cookie, { variant: "baseball" })).json
      .pitch.code;
    const before = s.under(modePolicy()); // nothing public, as until 4.0
    const now = s.under(OPEN_MODES);
    const card = { pitch: "abcdefghjkmn" };
    const calls = [
      ["GET", "/account"],
      ["POST", "/account/card-token", { body: card }],
      ["GET", "/account/pitches"],
      ["GET", "/account/pitches", { query: "variant=baseball" }],
      ["GET", "/account/games"],
      ["GET", "/account/games", { query: "variant=power" }],
      ["GET", "/account/chips"],
      ["GET", "/account/chips", { query: "variant=baseball" }],
      ["GET", "/account/badges", { query: "variant=any" }],
      ["GET", "/account/export"],
      ["GET", `/pitch/${pitch}`],
      ["GET", `/pitch/${pitch}`, { query: "variant=any" }],
      ["PUT", "/account/turn-notices", { body: { on: true } }],
    ];
    const seen = [];
    for (const who of [none, some, had, { cookie: undefined }])
      for (const [method, path, more = {}] of calls) {
        const ask = async (through) => {
          const r = await s.call(method, path, {
            ...more,
            cookie: who.cookie,
            from: "10.9.9.9",
            through,
          });
          return { status: r.status, headers: r.headers, body: String(r.body) };
        };
        const was = await ask(before);
        assert.deepEqual(await ask(now), was, `${method} ${path}`);
        seen.push(was.status);
      }
    assert.ok(seen.includes(200) && seen.includes(401), seen.join());
    // the same accounts from a 4.x client have every mode, whatever their rows say
    const headers = { "x-throwing-wood-modes": "4.1" };
    for (const { cookie, id } of [none, some, had]) {
      const rows = await readModes(s.store, id);
      const { account } = (
        await s.call("GET", "/account", { cookie, headers, through: now })
      ).json;
      assert.deepEqual(account.modes, ["baseball", "power", "speed"]);
      assert.equal(account.modesEnded, undefined);
      const token = (
        await s.call("POST", "/account/card-token", {
          cookie,
          headers,
          body: card,
          through: now,
        })
      ).json.card;
      assert.deepEqual(
        JSON.parse(Buffer.from(token.split(".").at(-2), "base64url")).m,
        ["baseball", "power", "speed"],
      );
      for (const variant of ["baseball", "power", "speed"])
        assert.equal(
          (
            await s.call("POST", "/pitches", {
              cookie,
              headers,
              body: { variant, mode: "invite" },
              through: now,
            })
          ).status,
          201,
        );
      assert.deepEqual(await readModes(s.store, id), rows, "rows left alone");
    }
  },
);

both(
  "a compatible client sees the public modes, and private grants never change",
  async (s) => {
    const { cookie, id } = await s.signIn("home@example.test");
    const policy = modePolicy({
      publicModes: ["baseball", "power"],
      disabled: { power: T0 },
    });
    await grantModes(s.store, id, ["speed", "power"]);
    const headers = { "x-throwing-wood-modes": "4.1" };
    const profile = async (headers) =>
      (await s.call("GET", "/account", { cookie, headers })).json.account;
    const info = await s.call("GET", "/modes");
    assert.equal(info.status, 200);
    assert.deepEqual(info.json, {
      engine: "4.1",
      public: ["baseball"],
      disabled: ["power"],
      beta: ["power"],
    });
    assert.deepEqual((await profile()).modes, ["speed"]);
    assert.deepEqual((await profile(headers)).modes, ["baseball", "speed"]);
    assert.deepEqual((await profile(headers)).modesEnded, ["power"]);
    assert.deepEqual(await readModes(s.store, id), ["power", "speed"]);
    await s.call("PUT", "/account/card", {
      cookie,
      headers,
      body: { name: "Brave Birch", king: "snow" },
    });
    const token = (
      await s.call("POST", "/account/card-token", {
        cookie,
        headers,
        body: { pitch: "abcdefghjkmn" },
      })
    ).json.card;
    assert.deepEqual(
      JSON.parse(Buffer.from(token.split(".").at(-2), "base64url")).m,
      ["baseball", "speed"],
    );
    const make = async (variant, headers) =>
      (
        await s.call("POST", "/pitches", {
          cookie,
          headers,
          body: { variant, mode: "invite" },
        })
      ).status;
    // a pitch asks nothing of the account's list, only that the mode is not paused
    for (const more of [undefined, headers]) {
      assert.equal(await make("baseball", more), 201);
      assert.equal(await make("power", more), 403);
    }
    for (const offset of [-1, 0, 1])
      assert.equal(
        await mayKeepHome(s.store, id, "power", T0 + offset, T0 + 1, policy),
        offset < 0,
      );
    assert.equal(
      await mayKeepHome(
        s.store,
        id,
        "power",
        T0 - 1,
        T0 + 31 * 86400000,
        policy,
      ),
      false,
    );
  },
  () => ({
    policy: modePolicy({
      publicModes: ["baseball", "power"],
      disabled: { power: T0 },
    }),
  }),
);

both(
  "native turn pushes go only to devices able to open modes",
  async (s) => {
    const { b, code, seats } = await two(s);
    const ios = "a".repeat(64),
      android = "b".repeat(80);
    const add = async (platform, token, modeTurns) =>
      assert.equal(
        (
          await s.call("PUT", "/account/device", {
            cookie: b.cookie,
            body: { platform, token, modeTurns },
          })
        ).status,
        204,
      );
    await add("ios", ios, true);
    await add("android", android, true);
    await add("ios", "c".repeat(64));
    const language = await s.call("PUT", "/account/language", {
      cookie: b.cookie,
      body: { account: b.id, deviceLanguage: "es" },
    });
    assert.equal(language.status, 200);
    const m = match(s, code, seats);
    await m.start();
    await m.act(1);
    const turn = async (seq) => {
      heard.sent.length = 0;
      assert.equal(
        (
          await s.push(
            "turn",
            code,
            {
              n: 1,
              seq,
              head: seq,
              side: "B",
              accounts: [b.id],
              variant: "baseball",
            },
            { k: `turn:1:${seq}` },
          )
        ).status,
        200,
      );
      return heard.sent.map((d) => d.token).sort();
    };
    assert.deepEqual(await turn(1), [ios, android]);
    for (const notice of heard.sent)
      assert.match(
        notice.text,
        /^Te toca jugar en .+\. Toca para continuar\.$/,
      );
    assert.deepEqual(await turn(1), []);
    await add("ios", ios);
    await m.act(2);
    assert.deepEqual(await turn(2), [android]);
  },
  () => {
    heard = senders();
    return { senders: { ios: heard.ios, android: heard.android } };
  },
);

// Everyone's modes came with engine 4.1, and every engine since has them: 4.3 is one of
// them, and so is one with two figures.
both(
  "a public mode's match from Home is taken on engine 4.1 and every later one",
  async (s) => {
    const a = await s.signIn("a@example.com");
    for (const [engine, status] of [
      ["4.0.2", 403],
      ["3.9.9", 403],
      ["4.1.8", 200],
      ["4.3.0", 200],
      ["4.10.0", 200],
    ]) {
      const g = { ...homeGame({ seed: 7 }), engine };
      const sent = await sendHome(s, a, g, { forAccount: a.id });
      assert.equal(sent.status, status, engine);
    }
  },
  () => ({ ...checking(), policy: modePolicy({ publicModes: ["baseball"] }) }),
);

both(
  "a public mode's turn is told on engine 4.1 and every later one",
  async (s) => {
    const { code, ids } = await strangers(s);
    let n = 0;
    for (const [mm, told] of [
      ["4.0", 0],
      ["4.1", 1],
      ["4.3", 1],
    ]) {
      n++;
      const m = match(s, code, { A: [ids[0]], B: [ids[1]] }, { n });
      await m.start();
      await m.act(1, { phase: "batons", attacker: "B", engine: mm });
      heard.sent.length = 0;
      const body = { n, seq: 1, head: 1, side: "B", variant: "baseball" };
      const pushed = await s.push(
        "turn",
        code,
        { ...body, accounts: [ids[1]] },
        { k: `turn:${n}:1` },
      );
      assert.equal(pushed.status, 200);
      assert.equal(heard.sent.length, told, mm);
    }
  },
  () => {
    heard = senders();
    return {
      senders: { ios: heard.ios, android: heard.android },
      policy: modePolicy({ publicModes: ["baseball"] }),
    };
  },
);

// Two players nobody gave a mode to, the second with a phone that opens modes.
async function strangers(s) {
  const a = await s.signIn("a@example.com");
  const b = await s.signIn("b@example.com");
  const { code } = (await s.make(a.cookie, { variant: "baseball" })).json.pitch;
  const device = await s.call("PUT", "/account/device", {
    cookie: b.cookie,
    body: { platform: "ios", token: "a".repeat(64), modeTurns: true },
  });
  assert.equal(device.status, 204);
  return { code, ids: [a.id, b.id] };
}
