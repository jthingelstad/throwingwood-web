// Badges in the api (backend/api/badges.mjs, API.md "Badges" and "Claiming a match"), on
// the accounts table in memory and over DynamoDB on a fake: a verified pitch match keeps
// each signed-in seat's facts with the api's own fields and counts their badges; a level
// is never taken away; a guest's seat is claimed with the proof of its member key, once;
// a signed-in player's match on one device earns too, never a Kid match or one from
// before 2.1; the card carries the adornment and the counts; off, nothing answers. The
// engine's jobs are a fake here (the reel function's own runner is
// tests/reel/badges.test.mjs, on the engine).
import { readChipsStop, setChipsStop } from "../../backend/api/chips-stop.mjs";
import { sentId } from "../../backend/api/game-id.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import { badgeOf, sign } from "../../backend/api/push.mjs";
import {
  createBadges,
  keptOrder,
  seatCommitment,
  seatProof,
  withApiFields,
} from "../../backend/api/badges.mjs";
import { LIMITS } from "../../backend/api/checks.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import { readCard } from "../../backend/pitch-server/card.mjs";
import { memoryRecords } from "../../backend/api/records.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 9, 18, 0, 0);
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-push-key";
const CARD_KEY = "test-card-key-not-a-secret";
const CODE = "k7mpq2rstw";
const MADE = T0 - 60_000;
const GUEST_KEY = "GuestMemberKey0123456789abcdefghij";
const MPLS = {
  name: "Minneapolis",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.3,
};
// a final snapshot as gameLine reads it: Team A won on turn 9
const SNAP = JSON.stringify({ save: { game: { winner: "A", turn: 9 } } });

// The engine's jobs, faked: a match's seats (A1 and B1 people, B2 a bot), and a count
// that adds up `played` and `double` with levels at 1, 2 and 3 (Club from 2), unless
// `rule.low` makes every level Beginner (a rule changed for the worse). `rule.flip`
// makes B the winner of a match played from its start (a device that said A won).
function fakeEngine() {
  const jobs = [];
  // `rule.countFail` fails the next count job; `rule.countHold` (a promise) holds it
  const rule = {
    low: false,
    facts: null,
    flip: false,
    finalWhy: null,
    countFail: false,
    countHold: null,
  };
  const runBadges = async (job) => {
    jobs.push(job);
    if (job.facts) {
      // (a function answers for one job, and null lets it play)
      const said =
        typeof rule.facts === "function" ? rule.facts(job.facts) : rule.facts;
      if (said) return said;
      if (rule.finalWhy && job.facts.final)
        return { ok: false, why: rule.finalWhy };
      const won = rule.flip && !job.facts.final ? "B" : "A";
      const base = {
        date: job.facts.date,
        season: "2026-12",
        where: job.facts.where,
        kid: false,
        scene: "day",
        surface: "grass",
        full: false,
        turns: 9,
        how: "king",
      };
      const seat = (side, seat, extra) => ({
        ...base,
        side,
        seat,
        name: "Someone",
        key: `member-${side}${seat}`,
        bot: false,
        result: side === won ? "won" : "lost",
        doubles: 1,
        throws: 10,
        field: 6,
        base: 1,
        triples: 0,
        king: side === won,
        ...extra,
      });
      return {
        ok: true,
        engine: "2.1.0",
        match: { ...base, winner: won },
        seats:
          job.facts.where === "device"
            ? [seat("A", 1), seat("B", 1, { bot: true, level: "club" })]
            : [
                seat("A", 1),
                seat("B", 1),
                seat("B", 2, { bot: true, level: "pro" }),
              ],
      };
    }
    if (rule.countFail) {
      rule.countFail = false;
      throw new Error("count failed");
    }
    if (rule.countHold) {
      const hold = rule.countHold;
      rule.countHold = null;
      await hold;
    }
    const lvl = (n) =>
      rule.low
        ? n >= 1
          ? "beginner"
          : undefined
        : n >= 3
          ? "pro"
          : n >= 2
            ? "club"
            : n >= 1
              ? "beginner"
              : undefined;
    return {
      ok: true,
      engine: "2.1.0",
      adornments: [10, 30, 60],
      counts: job.count.players.map((recs) => {
        const played = recs.length;
        const double = recs.reduce((a, r) => a + (r.doubles ?? 0), 0);
        const badges = [
          { id: "played", count: played, level: lvl(played) },
          { id: "double", count: double, level: lvl(double) },
          { id: "triple", count: 0 },
        ];
        return { badges, levels: 0, adornment: 0 };
      }),
    };
  };
  return { runBadges, jobs, rule };
}

function setup({
  kind = "memory",
  badges = true,
  checkShare = null,
  // the push function's Watch a pitch (its games log at keep), or off
  watch = false,
  combined = false,
  // a device match paid at once, checked after (API.md "Badges"): the recordings kept in
  // memory and the push function's checks queued in `checks`; "down" fails every ask
  checks = false,
  // that check in sections (backend/api/sections.mjs), or null: whole alone
  checkSections = null,
} = {}) {
  let t = T0;
  const now = () => t;
  const lines = [];
  const mails = [];
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fake, table: "accounts", now })
      : memoryAccountsStore({ now });
  const pitches = memoryStore({ now });
  const engine = fakeEngine();
  const games = [];
  const records = memoryRecords();
  const asked = [];
  const deviceChecks = checks
    ? {
        recordGame: async (entry) => {
          games.push(entry);
          return records.recordGame(entry);
        },
        readGame: records.readGame,
        startDeviceCheck: async (job) => {
          if (checks === "down") throw new Error("lambda unavailable");
          asked.push(job);
        },
      }
    : {};
  const api = createApi({
    store: pitches,
    origins: [ORIGIN],
    now,
    secret: async () => SECRET,
    log: (line) => lines.push(line),
    recordPush: async () => "kept",
    recordGame: async (g) => games.push(g),
    verifyMatch: async (replay, { facts }) =>
      combined
        ? {
            ok: true,
            facts: await engine.runBadges({ facts: { ...facts, replay } }),
          }
        : { ok: true },
    reelEngines: ["2.1", "1.13"],
    checkSections,
    ...(checkShare ? { checkShare } : {}),
    accounts: {
      store,
      sendMail: async (m) => mails.push(m),
      turnstile: async () => "pass",
      turnstileMode: "enforce",
      newsletter: null,
      places: fakePlaces(),
      names: NAMES,
      cookie: { name: "__Host-tw_session", secure: true },
      signinOrigin: ORIGIN,
      cardKey: async () => CARD_KEY,
    },
    badges: badges ? { store, runBadges: engine.runBadges } : null,
    ...(watch ? { watch: { store, apns: null } } : {}),
    ...deviceChecks,
  });
  let ip = 0;
  async function call(
    method,
    path,
    { body, cookie, headers = {}, origin = ORIGIN } = {},
  ) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(),
      headers: {
        ...(origin ? { origin } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(body)),
      ip: `10.2.${++ip % 250}.9`,
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  }
  async function signIn(email, card = true) {
    await call("POST", "/account/start", {
      body: { email, turnstile: "ok", newsletter: false },
    });
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await call("POST", "/account/verify", { body: { token } });
    const cookie = res.headers["set-cookie"].split(";")[0];
    if (card) {
      const saved = await call("PUT", "/account/card", {
        cookie,
        body: { name: "Brave Birch", king: "day", city: MPLS },
      });
      assert.equal(saved.status, 200, JSON.stringify(saved.json));
    }
    return { cookie, id: res.json.account.id };
  }
  // match n kept on the pitch: its keep push (with the seats' accounts, the starter and
  // the commitments), its final snapshot, then the verdict
  async function keepMatch({
    n = 1,
    accounts,
    host = null,
    seats = undefined,
    series = undefined,
    beta = undefined,
    engine: eng = "2.1.0",
    verify = true,
  }) {
    const body = {
      pitch: CODE,
      n,
      at: t,
      meta: { v: 1, engine: eng.split(".").slice(0, 2).join("."), setup: {} },
      h0: "0",
      log: [{ a: { type: "throw" }, h: "1", ts: t }],
      ...(accounts ? { accounts } : {}),
      ...(host ? { host } : {}),
      ...(series ? { series } : {}),
      ...(beta ? { beta } : {}),
      seats: seats ?? {
        A: [null],
        B: [seatCommitment(seatProof(CODE, n, GUEST_KEY)), null],
      },
    };
    // the replay's engine as the clients write it (its major.minor)
    const raw = Buffer.from(
      JSON.stringify({
        v: 1,
        pitch: CODE,
        made: MADE,
        k: `keep:${n}`,
        topic: "keep",
        sent: t,
        body,
      }),
    );
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: {
        "x-pitch-scope": "production",
        "x-pitch-signature": sign(raw, SECRET),
        "idempotency-key": `${CODE}:${MADE}:keep:${n}`,
      },
      body: raw,
    });
    assert.equal(res.status, 200, res.body);
    await pitches.putFinal(CODE, { made: MADE, n, snap: SNAP, exp: 9e9 });
    if (verify) await api.verify({ pitch: CODE, made: MADE, n });
  }
  return {
    api,
    call,
    signIn,
    keepMatch,
    store,
    pitches,
    engine,
    games,
    lines,
    records,
    asked,
    advance: (ms) => (t += ms),
  };
}

const rows = async (store, id, prefix) =>
  (await store.query(`acct#${id}`)).filter((r) => r.sk.startsWith(prefix));

// from T0 to past chips' start (src/chips/chips.json `start`), so matches pay
const CHIPS_FROM = Date.UTC(2026, 11, 14, 6, 0, 0) - T0;
// each match payment, newest first: [amount, the beta bonus or null]
const matchPays = async (store, id) =>
  (await rows(store, id, "chips#"))
    .filter((r) => r.kind === "match")
    .sort((x, y) => y.at - x.at)
    .map((r) => [r.amount, r.parts?.beta ?? null]);

test("a keep's badge parts are read strictly; anything else is left out", () => {
  const c = "a".repeat(64);
  assert.deepEqual(
    badgeOf({
      host: "AbCdEfGhIjKlMnOp",
      series: { of: 5, games: [{ n: 1, win: "B" }] },
      seats: { A: [c], B: [null] },
    }),
    {
      host: "AbCdEfGhIjKlMnOp",
      series: { of: 5, games: [{ n: 1, win: "B" }] },
      seats: { A: [c], B: [null] },
    },
  );
  assert.equal(badgeOf({}), null);
  assert.equal(
    badgeOf({ host: "x", series: { of: 4, games: [] }, seats: { A: ["no"] } }),
    null,
  );
  assert.deepEqual(badgeOf({ seats: { C: [c] }, host: "AbCdEfGhIjKlMnOp" }), {
    host: "AbCdEfGhIjKlMnOp",
  });
  // the seats played from a TestFlight build (pitch server 37): booleans, one true
  assert.deepEqual(badgeOf({ beta: { A: [true], B: [false, false] } }), {
    beta: { A: [true], B: [false, false] },
  });
  assert.equal(badgeOf({ beta: { A: [false], B: [] } }), null);
  assert.equal(badgeOf({ beta: { A: ["yes"] } }), null);
  assert.equal(badgeOf({ beta: { C: [true] } }), null);
  assert.equal(badgeOf({ beta: [true] }), null);
});

test("the api's fields beside a seat's facts", () => {
  const rec = withApiFields(
    { side: "A", seat: 1 },
    {
      code: CODE,
      acct: "a1",
      host: "a1",
      seated: { A: ["a1", null], B: ["b1", "b1"] },
      countries: ["Sweden"],
    },
  );
  assert.deepEqual(rec, {
    side: "A",
    seat: 1,
    pitch: CODE,
    host: true,
    countries: ["Sweden"],
    accounts: 2,
    opponents: ["b1"],
  });
});

import { Engine } from "../../src/engine/index.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";

for (const kind of ["memory", "dynamo"]) {
  test(
    kind +
      ": match payment follows the exact game and signed-in seat without settling gifts",
    async () => {
      const s = setup({ kind });
      s.advance(CHIPS_FROM);
      const a = await s.signIn("anna@example.com");
      const b = await s.signIn("bob@example.com");
      const lookup = (user, fields = {}) =>
        s.call("POST", "/account/chips/match", {
          cookie: user.cookie,
          body: {
            forAccount: user.id,
            pitch: CODE,
            made: MADE,
            n: 1,
            ...fields,
          },
        });
      assert.equal((await lookup(a)).json.status, "pending");
      assert.equal((await lookup(a, { n: -1 })).status, 400);
      assert.equal(
        (await lookup(b, { forAccount: a.id })).json.error,
        "account-changed",
      );
      await s.keepMatch({
        accounts: { A: [a.id], B: [null, null] },
        host: a.id,
      });
      assert.equal((await lookup(b)).json.status, "pending");
      assert.equal(
        (await lookup(a, { made: MADE + 1 })).json.status,
        "pending",
      );
      const ledger = await rows(s.store, a.id, "chips#");
      const result = (await lookup(a)).json;
      assert.equal(result.status, "paid");
      assert.equal(
        result.amount,
        (await rows(s.store, a.id, "match#"))[0].paid,
      );
      assert.equal(
        result.balance,
        (await s.store.get("acct#" + a.id, "chips")).balance,
      );
      assert.deepEqual((await lookup(a)).json, result);
      assert.deepEqual(await rows(s.store, a.id, "chips#"), ledger);
      await s.store.put({
        pk: "acct#" + a.id,
        sk: `match#${CODE}#${MADE}#0002`,
        paid: 0,
      });
      assert.deepEqual((await lookup(a, { n: 2 })).json, { status: "unpaid" });
    },
  );
  test(
    kind + " pending and verified guest claims count the same three countries",
    async (t) => {
      const lua = await Engine.create({ sources: bundleLua() });
      t.after(() => lua.close?.());
      const s = setup({ kind });
      s.advance(CHIPS_FROM);
      const a = await s.signIn("anna@example.com"),
        b = await s.signIn("bert@example.com"),
        g = await s.signIn("guest@example.com");
      for (const [x, country] of [
        [a, "Sweden"],
        [b, "Canada"],
        [g, "United States"],
      ]) {
        const pk = "acct#" + x.id;
        await s.store.put({
          ...(await s.store.get(pk, "card")),
          pk,
          sk: "card",
          country,
        });
      }
      const seats = await s.engine.runBadges({
        facts: { date: "2026-12-16", where: "pitch" },
      });
      seats.seats[2].bot = false;
      s.engine.rule.facts = seats;
      for (const n of [1, 2]) {
        await s.keepMatch({
          n,
          accounts: { A: [a.id], B: [null, b.id] },
          verify: n === 2,
        });
        const r = await s.call("POST", "/account/claim", {
          cookie: g.cookie,
          body: { pitch: CODE, n, proof: seatProof(CODE, n, GUEST_KEY) },
        });
        assert.equal(r.status, n === 1 ? 202 : 200);
        await s.api.verify({ pitch: CODE, made: MADE, n });
        const kept = await rows(s.store, g.id, "match#");
        assert.equal(kept.length, n);
        const rec = kept.at(-1).rec;
        const badge = lua
          .call("badges.count", { matches: [rec] })
          .badges.find((d) => d.id === "threeCountries");
        assert.equal(badge?.count, 1);
        assert.equal((await matchPays(s.store, g.id)).length, n);
        s.advance(2000);
      }
    },
  );
  test(
    kind +
      " signed recordings recover from a failed commit and return the exact payment on retry",
    async () => {
      const s = setup({ kind });
      s.advance(CHIPS_FROM);
      const a = await s.signIn("anna@example.com");
      const send = (n) =>
        s.call("POST", "/game", {
          cookie: a.cookie,
          body: {
            forAccount: a.id,
            g: {
              mode: "solo",
              engine: "2.1.0",
              start: JSON.stringify({ n }),
              actions: [{ type: "throw" }],
              hashes: ["1"],
              options: {},
            },
          },
        });
      const atomic = s.store.atomic;
      s.store.atomic = async (ops) => {
        if (ops.some((op) => op.put?.sk.startsWith("match#device#")))
          throw new Error("offline");
        return atomic.call(s.store, ops);
      };
      assert.equal((await send(1)).status, 503);
      s.store.atomic = atomic;
      const first = (await send(1)).json.reward;
      assert.ok(first.amount > 0 && first.balance >= first.amount);
      for (let n = 2; n <= 5; n++)
        assert.ok((await send(n)).json.reward.amount > 0);
      const sixth = (await send(6)).json.reward;
      assert.equal(sixth.amount, 0);
      assert.deepEqual((await send(1)).json.reward, {
        ...first,
        balance: sixth.balance,
      });
      assert.equal((await matchPays(s.store, a.id)).length, 5);
      assert.equal((await rows(s.store, a.id, "log#")).length, 6);
    },
  );

  test(`${kind}: a verified pitch match keeps each signed-in seat's facts and counts their badges`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    await s.keepMatch({
      accounts: { A: [a.id], B: [null, null] },
      host: a.id,
      series: { of: 3, games: [{ n: 0, win: "A" }] },
    });
    // the facts job: the replay, the day it ended, a pitch, the series with this game
    const job = s.engine.jobs.find((j) => j.facts).facts;
    assert.equal(job.where, "pitch");
    assert.equal(job.date, "2026-12-09");
    assert.deepEqual(job.series, {
      of: 3,
      games: [
        { n: 0, win: "A" },
        { n: 1, win: "A" },
      ],
    });
    const kept = await rows(s.store, a.id, "match#");
    assert.equal(kept.length, 1);
    assert.equal(
      kept[0].sk,
      `match#${CODE}#${String(MADE).padStart(13, "0")}#0001`,
    );
    const rec = kept[0].rec;
    assert.equal(rec.side, "A");
    assert.equal(rec.pitch, CODE);
    assert.equal(rec.host, true);
    assert.equal(rec.accounts, 1);
    assert.deepEqual(rec.countries, ["United States"]);
    assert.deepEqual(rec.opponents, []);
    // the pitch's member id is never kept
    assert.equal("key" in rec, false);
    const season = await s.store.get(`acct#${a.id}`, "season#2026-12");
    assert.equal(season.matches, 1);
    assert.equal(season.won, 1);
    assert.equal(season.doubles, 1);
    // GET account/badges
    const mine = await s.call("GET", "/account/badges", { cookie: a.cookie });
    assert.equal(mine.status, 200);
    assert.deepEqual(
      mine.json.badges.map((b) => [b.id, b.count, b.level]).sort(),
      [
        ["double", 1, "beginner"],
        // the served badges (src/badges/badges-over.json): the first account is in
        // the First 100, and one pitch played is on the way to Pitch hopper
        ["firstHundred", 1, "one"],
        ["pitchHopper", 1, null],
        ["played", 1, "beginner"],
      ],
    );
    assert.equal(mine.json.levels, 3);
    assert.equal(mine.json.adornment, 0);
    // asked again (Lambda's retry): nothing counted twice
    await s.api.verify({ pitch: CODE, made: MADE, n: 1 });
    assert.equal(
      (await s.store.get(`acct#${a.id}`, "season#2026-12")).matches,
      1,
    );
    // the guest's seat waits on the pitch for a claim, without its member id
    const facts = await s.store.get(
      `pitch#${CODE}`,
      `facts#${String(MADE).padStart(13, "0")}#0001`,
    );
    assert.equal(facts.seats.length, 1);
    assert.equal(facts.seats[0].side, "B");
    assert.equal("key" in facts.seats[0], false);
    // nothing logged names an account or a pitch
    assert.ok(
      !JSON.stringify(s.lines.filter((l) => l.event === "badges")).includes(
        a.id,
      ),
    );
  });

  test(`${kind}: a level shown is never taken away, and the card carries the badges`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    await s.keepMatch({ n: 1, accounts: { A: [a.id], B: [null, null] } });
    await s.keepMatch({ n: 2, accounts: { A: [a.id], B: [null, null] } });
    let mine = (await s.call("GET", "/account/badges", { cookie: a.cookie }))
      .json;
    assert.equal(mine.badges.find((b) => b.id === "played").level, "club");
    // the rule changes for the worse: the count goes on, the level stays
    s.engine.rule.low = true;
    await s.keepMatch({ n: 3, accounts: { A: [a.id], B: [null, null] } });
    mine = (await s.call("GET", "/account/badges", { cookie: a.cookie })).json;
    const played = mine.badges.find((b) => b.id === "played");
    assert.equal(played.count, 3);
    assert.equal(played.level, "club");
    assert.ok(played.earned.beginner && played.earned.club);
    // the signed card: the adornment step and each badge's count and level
    const tok = await s.call("POST", "/account/card-token", {
      cookie: a.cookie,
    });
    assert.equal(tok.status, 200);
    assert.ok(tok.json.card.length < 1600);
    const { card } = readCard(tok.json.card, CARD_KEY, T0);
    assert.equal(card.adorn, 0);
    assert.deepEqual(card.b.played, [3, 2]);
    assert.deepEqual(card.b.double, [3, 2]);
    assert.equal("triple" in card.b, false);
  });

  test(`${kind}: a guest claims their seat with the proof of its key, once`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const g = await s.signIn("guest@example.com");
    const o = await s.signIn("other@example.com");
    await s.keepMatch({ accounts: { A: [a.id], B: [null, null] } });
    const claim = (who, body) =>
      s.call("POST", "/account/claim", { cookie: who.cookie, body });
    const proof = seatProof(CODE, 1, GUEST_KEY);
    assert.equal(
      (await claim(o, { pitch: CODE, n: 1, proof, forAccount: g.id })).json
        .error,
      "account-changed",
    );
    // signed out, bad shapes, a proof of no seat
    assert.equal(
      (
        await s.call("POST", "/account/claim", {
          body: { pitch: CODE, n: 1, proof },
        })
      ).status,
      401,
    );
    assert.equal(
      (await claim(g, { pitch: "no", n: 1, proof })).json.error,
      "bad-pitch",
    );
    assert.equal(
      (await claim(g, { pitch: CODE, n: 1, proof: "abc" })).json.error,
      "bad-proof",
    );
    const wrong = await claim(g, {
      pitch: CODE,
      n: 1,
      proof: seatProof(CODE, 1, "another key"),
    });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.json.error, "not-yours");
    // another match's proof is not this one's
    assert.equal(
      (
        await claim(g, {
          pitch: CODE,
          n: 1,
          proof: seatProof(CODE, 2, GUEST_KEY),
        })
      ).json.error,
      "not-yours",
    );
    const ok = await claim(g, { pitch: CODE, n: 1, proof });
    assert.equal(ok.status, 200, ok.body);
    assert.equal(ok.json.claimed, true);
    assert.equal(ok.json.levels, 3); // with First 100
    const rec = (await rows(s.store, g.id, "match#"))[0].rec;
    assert.equal(rec.side, "B");
    assert.equal(rec.accounts, 2);
    assert.deepEqual(rec.opponents, [a.id]);
    assert.equal(rec.host, false);
    // a seat claimed follows nothing (a follow is a tap: the 3.0 polish), and the
    // game is in the guest's games log, the host their friend
    const w = await s.call("GET", "/account/watch", { cookie: g.cookie });
    assert.deepEqual(w.json.watching, []);
    const games = await s.call("GET", "/account/games", { cookie: g.cookie });
    assert.equal(games.status, 200, games.body);
    assert.equal(games.json.games.length, 1);
    const [game] = games.json.games;
    assert.equal(game.kind, "pitch");
    assert.deepEqual(
      game.vs.map((p) => p.tag),
      [(await s.store.get(`acct#${a.id}`, "tag"))?.tag ?? null],
    );
    assert.equal((await s.store.get(`acct#${g.id}`, `with#${a.id}`))?.games, 1);
    assert.equal((await s.store.get(`acct#${a.id}`, `with#${g.id}`))?.games, 1);
    // once: neither the guest again nor anyone else
    assert.equal((await claim(g, { pitch: CODE, n: 1, proof })).status, 409);
    assert.equal(
      (await claim(o, { pitch: CODE, n: 1, proof })).json.error,
      "claimed",
    );
    assert.equal((await rows(s.store, o.id, "match#")).length, 0);
    // too late
    s.advance(8 * 24 * 3600 * 1000);
    assert.equal(
      (await claim(o, { pitch: CODE, n: 1, proof })).json.error,
      "expired",
    );
  });

  test(`${kind}: two guests who claim their seats are friends, and their logs show both`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const g = await s.signIn("guest@example.com");
    const h = await s.signIn("second@example.com");
    const OTHER_KEY = "SecondGuestKey0123456789abcdefghijk";
    await s.keepMatch({
      accounts: { A: [a.id], B: [null, null] },
      seats: {
        A: [null],
        B: [
          seatCommitment(seatProof(CODE, 1, GUEST_KEY)),
          seatCommitment(seatProof(CODE, 1, OTHER_KEY)),
        ],
      },
    });
    const claim = (who, key) =>
      s.call("POST", "/account/claim", {
        cookie: who.cookie,
        body: { pitch: CODE, n: 1, proof: seatProof(CODE, 1, key) },
      });
    // kept now, or (the second seat's facts not in yet) when the match is: either way
    // the game is in the log
    // at once: each sees the other's claim row, and the pair still counts once
    for (const res of await Promise.all([
      claim(g, GUEST_KEY),
      claim(h, OTHER_KEY),
    ]))
      assert.ok([200, 202].includes(res.status), res.body);
    // every pair, once
    for (const [x, y] of [
      [g, h],
      [h, g],
      [a, g],
      [a, h],
    ])
      assert.equal(
        (await s.store.get(`acct#${x.id}`, `with#${y.id}`))?.games,
        1,
        `${x.id} with ${y.id}`,
      );
    // the first claimant's log shows the second as a player, not a guest
    const tagOf = async (who) =>
      (await s.store.get(`acct#${who.id}`, "tag"))?.tag ?? null;
    const [game] = (await s.call("GET", "/account/games", { cookie: g.cookie }))
      .json.games;
    assert.deepEqual(
      game.with.map((p) => p.tag),
      [await tagOf(h)],
    );
    // and the export carries the log, by tag, never an id
    const out = await s.call("GET", "/account/export", { cookie: g.cookie });
    assert.equal(out.status, 200, out.body);
    assert.equal(out.json.games.length, 1);
    assert.equal(out.json.games[0].kind, "pitch");
    assert.equal(out.json.games[0].won, game.won);
    assert.deepEqual(out.json.games[0].seats.A, [{ tag: await tagOf(a) }]);
    assert.equal(out.body.includes(a.id), false);
    assert.equal(out.body.includes(h.id), false);
  });

  test(`${kind}: a verify that finishes while the keep writes its log: the result lands`, async () => {
    const s = setup({ kind, watch: true });
    const a = await s.signIn("anna@example.com");
    // the match is verified (its last act, say) just before the keep writes its log
    const put = s.store.put.bind(s.store);
    let raced = false;
    s.store.put = async (item, opts) => {
      if (!raced && item.sk?.startsWith("log#")) {
        raced = true;
        await s.pitches.putFinal(CODE, {
          made: MADE,
          n: 1,
          snap: SNAP,
          exp: 9e9,
        });
        await s.api.verify({ pitch: CODE, made: MADE, n: 1 });
      }
      return put(item, opts);
    };
    await s.keepMatch({
      accounts: { A: [a.id], B: [null, null] },
      verify: false,
    });
    s.store.put = put;
    assert.ok(raced);
    const [row] = await rows(s.store, a.id, "log#");
    assert.equal(typeof row.won, "boolean");
  });

  test(`${kind}: a claim overtaken by another: neither claimant leaves a log`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const g = await s.signIn("guest@example.com");
    const h = await s.signIn("second@example.com");
    const OTHER_KEY = "SecondGuestKey0123456789abcdefghijk";
    await s.keepMatch({
      accounts: { A: [a.id], B: [null, null] },
      seats: {
        A: [null],
        B: [
          seatCommitment(seatProof(CODE, 1, GUEST_KEY)),
          seatCommitment(seatProof(CODE, 1, OTHER_KEY)),
        ],
      },
    });
    const claim = (who, key) =>
      s.call("POST", "/account/claim", {
        cookie: who.cookie,
        body: { pitch: CODE, n: 1, proof: seatProof(CODE, 1, key) },
      });
    // the first claim has its seats (only its own claimed) and is about to write the
    // logs when the second claim runs from start to end
    const get = s.store.get.bind(s.store);
    let raced = false;
    s.store.get = async (pk, sk) => {
      if (!raced && sk?.startsWith("log#")) {
        raced = true;
        const res = await claim(h, OTHER_KEY);
        assert.ok([200, 202].includes(res.status), res.body);
      }
      return get(pk, sk);
    };
    const res = await claim(g, GUEST_KEY);
    s.store.get = get;
    assert.ok(raced);
    assert.ok([200, 202].includes(res.status), res.body);
    for (const who of [a, g, h]) {
      const [row] = await rows(s.store, who.id, "log#");
      assert.deepEqual(
        row.seats.B.map((x) => x.acct),
        [g.id, h.id],
        who === a ? "anna" : who === g ? "first" : "second",
      );
    }
  });

  test(`${kind}: a claim the verify overtakes: every seat keeps its result`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const g = await s.signIn("guest@example.com");
    await s.keepMatch({
      accounts: { A: [a.id], B: [null, null] },
      verify: false,
    });
    // the claim reads the game, then the verify finishes before the claim's rows are
    // written: the claim holds a stale, unverified copy
    const getGame = s.pitches.getGame.bind(s.pitches);
    let raced = false;
    s.pitches.getGame = async (code, n) => {
      const item = await getGame(code, n);
      if (!raced) {
        raced = true;
        await s.api.verify({ pitch: CODE, made: MADE, n: 1 });
      }
      return item;
    };
    const res = await s.call("POST", "/account/claim", {
      cookie: g.cookie,
      body: { pitch: CODE, n: 1, proof: seatProof(CODE, 1, GUEST_KEY) },
    });
    s.pitches.getGame = getGame;
    assert.ok(raced);
    assert.ok([200, 202].includes(res.status), res.body);
    const wonOf = async (who) =>
      (await rows(s.store, who.id, "log#")).map((r) => r.won);
    const [anna] = await wonOf(a);
    const [guest] = await wonOf(g);
    assert.equal(typeof anna, "boolean");
    assert.equal(typeof guest, "boolean");
    assert.notEqual(anna, guest);
  });

  test(`${kind}: a claim before the match is verified is kept when it is`, async () => {
    const s = setup({ kind });
    const g = await s.signIn("guest@example.com");
    const proof = seatProof(CODE, 1, GUEST_KEY);
    // not whole yet
    assert.equal(
      (
        await s.call("POST", "/account/claim", {
          cookie: g.cookie,
          body: { pitch: CODE, n: 1, proof },
        })
      ).json.error,
      "not-yet",
    );
    await s.keepMatch({ accounts: null, verify: false });
    const early = await s.call("POST", "/account/claim", {
      cookie: g.cookie,
      body: { pitch: CODE, n: 1, proof },
    });
    assert.equal(early.status, 202);
    assert.equal(early.json.pending, true);
    assert.equal((await rows(s.store, g.id, "match#")).length, 0);
    await s.api.verify({ pitch: CODE, made: MADE, n: 1 });
    const kept = await rows(s.store, g.id, "match#");
    assert.equal(kept.length, 1);
    assert.equal(kept[0].rec.side, "B");
    assert.equal(
      (await s.call("GET", "/account/badges", { cookie: g.cookie })).json
        .levels,
      3, // with First 100
    );
  });

  test(`${kind}: a signed-in player's match on one device earns; a Kid match, a guest's and an old engine's do not`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const game = (over = {}) => ({
      g: {
        mode: "solo",
        engine: "2.1.0",
        start: "{}",
        actions: [{ type: "throw" }],
        hashes: ["1"],
        options: {},
        ...over,
      },
    });
    const send = (body, cookie) =>
      s.call("POST", "/game", { body, ...(cookie ? { cookie } : {}) });
    const transfer = { ...game(), forAccount: a.id };
    assert.equal((await send(transfer)).json.error, "account-changed");
    assert.equal(
      (await send({ ...transfer, forAccount: "another" }, a.cookie)).json.error,
      "account-changed",
    );
    assert.equal((await rows(s.store, a.id, "match#device#")).length, 0);
    const first = await send(game(), a.cookie);
    assert.equal(first.status, 200);
    // the match kept is a game with a tag (API.md "Tags")
    assert.match(first.json.tag, /^#[2-9A-HJKMNP-TV-Z]{8}$/);
    const kept = await rows(s.store, a.id, "match#device#");
    assert.equal(kept.length, 1);
    assert.equal(kept[0].rec.where, "device");
    assert.equal(kept[0].rec.side, "A");
    const job = s.engine.jobs.find((j) => j.facts).facts;
    assert.equal(job.where, "device");
    assert.deepEqual(job.game.actions, [{ type: "throw" }]);
    // the same match sent again, later (a retry): kept once, counted once
    s.advance(1000);
    const put = s.store.put;
    s.store.put = async (row, ...rest) => {
      if (row.sk.startsWith("log#")) throw new Error("offline");
      return put.call(s.store, row, ...rest);
    };
    assert.equal((await send(transfer, a.cookie)).status, 503);
    s.store.put = put;
    const again = await send(transfer, a.cookie);
    assert.equal(again.status, 200);
    assert.equal(again.json.tag, first.json.tag);
    assert.equal((await rows(s.store, a.id, "match#device#")).length, 1);
    // the Backyard's game in the account's log, once (API.md "Your games")
    const logged = await rows(s.store, a.id, "log#");
    assert.equal(logged.length, 1);
    assert.equal(logged[0].kind, "device");
    assert.equal(logged[0].gtag, first.json.tag);
    const games = (await s.call("GET", "/account/games", { cookie: a.cookie }))
      .json.games;
    assert.deepEqual(
      games.map((g) => [
        g.kind,
        g.tag,
        g.pitch,
        g.with,
        g.vs.map((p) => p.name),
      ]),
      [["device", first.json.tag, null, [], ["Club Bot"]]],
    );
    const looked = await s.call("GET", `/tag/${first.json.tag.slice(1)}`);
    assert.equal(looked.status, 200);
    assert.equal(looked.json.kind, "game");
    assert.equal(looked.json.game.result.winner !== undefined, true);
    assert.equal(looked.json.replay, null);
    // a guest's, a Kid match, watch mode, an engine before badges: kept as a record,
    // earning nothing
    const before = s.engine.jobs.length;
    s.advance(1000);
    assert.equal((await send(game())).status, 200);
    assert.equal(
      (await send(game({ options: { rules: "kid" } }), a.cookie)).status,
      200,
    );
    assert.equal((await send(game({ mode: "watch" }), a.cookie)).status, 200);
    assert.equal(
      (await send(game({ engine: "1.13.13" }), a.cookie)).status,
      200,
    );
    assert.equal(s.engine.jobs.length, before);
    assert.equal((await rows(s.store, a.id, "match#")).length, 1);
    assert.equal(s.games.length, 7);
    // the engine refusing the log keeps nothing, and the match is kept all the same
    s.engine.rule.facts = { ok: false, why: "does-not-replay" };
    assert.equal((await send(game(), a.cookie)).status, 200);
    assert.equal((await rows(s.store, a.id, "match#")).length, 1);
  });

  // A typed name goes on a shared match only as the api vouched for it (API.md "Sharing a
  // match"): the share sends the check the signed-in sharer's own card name, and a
  // guest's share none (Jamie, 2026-12-10: only account holders have typed names).
  test(`${kind}: a share vouches for the signed-in sharer's card name, a guest's for none`, async () => {
    const asked = [];
    const s = setup({
      kind,
      checkShare: async (g, opts) => {
        asked.push(opts);
        return { ok: false, why: "name" };
      },
    });
    const a = await s.signIn("anna@example.com");
    const g = {
      engine: "2.1.0",
      start: JSON.stringify({ opts: {} }),
      log: [{ a: { type: "throw" } }],
      end: { winner: "A", throws: 1 },
    };
    const mine = await s.call("POST", "/share", {
      body: { g },
      cookie: a.cookie,
    });
    assert.equal(mine.status, 200);
    assert.equal(mine.json.why, "name");
    assert.deepEqual(asked.at(-1), { vouched: ["Brave Birch"] });
    s.advance(1000);
    await s.call("POST", "/share", { body: { g } });
    assert.deepEqual(asked.at(-1), { vouched: [] });
    // signed in with no card yet: nothing to vouch for
    const b = await s.signIn("ben@example.com", false);
    await s.call("POST", "/share", { body: { g }, cookie: b.cookie });
    assert.deepEqual(asked.at(-1), { vouched: [] });
  });

  test(`${kind}: an app from TestFlight says so in a header, and its matches earn Tester`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const game = {
      g: {
        mode: "solo",
        engine: "2.1.0",
        start: "{}",
        actions: [{ type: "throw" }],
        hashes: ["1"],
        options: {},
      },
    };
    // a match before the header is no test build's
    assert.equal(
      (await s.call("POST", "/game", { body: game, cookie: a.cookie })).status,
      200,
    );
    const tester = async () =>
      (
        await s.call("GET", "/account/badges", { cookie: a.cookie })
      ).json.badges.find((b) => b.id === "tester");
    assert.equal(await tester(), undefined);
    // a browser (it sends Origin) is never a test build, whatever it says
    await s.call("GET", "/account/badges", {
      cookie: a.cookie,
      headers: { "x-throwing-wood-channel": "testflight" },
    });
    assert.equal(await s.store.get(`acct#${a.id}`, "channel#testflight"), null);
    // an unknown channel is not kept
    await s.call("GET", "/account/badges", {
      cookie: a.cookie,
      origin: null,
      headers: { "x-throwing-wood-channel": "beta" },
    });
    assert.equal(await s.store.get(`acct#${a.id}`, "channel#beta"), null);
    s.advance(1000);
    await s.call("GET", "/account/badges", {
      cookie: a.cookie,
      origin: null,
      headers: { "x-throwing-wood-channel": "TestFlight" },
    });
    assert.ok(await s.store.get(`acct#${a.id}`, "channel#testflight"));
    assert.equal(await tester(), undefined);
    // the next kept match earns it, one level, for good
    s.advance(1000);
    const again = { g: { ...game.g, start: '{"n":2}' } };
    assert.equal(
      (await s.call("POST", "/game", { body: again, cookie: a.cookie })).status,
      200,
    );
    const got = await tester();
    assert.equal(got.level, "one");
    assert.equal(got.count, 1);
  });

  test(`${kind}: a TestFlight build whose first call sends a match earns Tester for it`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const sent = await s.call("POST", "/game", {
      cookie: a.cookie,
      origin: null,
      headers: { "x-throwing-wood-channel": "testflight" },
      body: {
        g: {
          mode: "solo",
          engine: "2.1.0",
          start: "{}",
          actions: [{ type: "throw" }],
          hashes: ["1"],
          options: {},
        },
      },
    });
    assert.equal(sent.status, 200);
    assert.ok(await s.store.get(`acct#${a.id}`, "channel#testflight"));
    const got = (
      await s.call("GET", "/account/badges", { cookie: a.cookie })
    ).json.badges.find((b) => b.id === "tester");
    assert.equal(got?.level, "one");
  });

  test(`${kind}: a match sent from a TestFlight build pays the beta bonus; a browser's never`, async () => {
    const s = setup({ kind });
    s.advance(CHIPS_FROM);
    const a = await s.signIn("anna@example.com");
    let n = 0;
    const send = (opts) =>
      s.call("POST", "/game", {
        cookie: a.cookie,
        ...opts,
        body: {
          g: {
            mode: "solo",
            engine: "2.1.0",
            start: `{"n":${++n}}`,
            actions: [{ type: "throw" }],
            hashes: ["1"],
            options: {},
          },
        },
      });
    const beta = { "x-throwing-wood-channel": "testflight" };
    assert.equal((await send({ origin: null, headers: beta })).status, 200);
    s.advance(1000);
    // a browser saying so is not a test build; an App Store app says nothing
    assert.equal((await send({ headers: beta })).status, 200);
    s.advance(1000);
    assert.equal((await send({ origin: null })).status, 200);
    // newest first: a beginner bot's win (the fake's) is 15, and 3 more from
    // TestFlight; the next two add the run of wins (5, then 5 again: at most the
    // win's own against a Beginner Bot) and no bonus
    assert.deepEqual(await matchPays(s.store, a.id), [
      [20, null],
      [20, null],
      [18, 3],
    ]);
  });

  test(`${kind}: a pitch match pays the beta bonus to the seats its push says played from TestFlight`, async () => {
    const s = setup({ kind });
    s.advance(CHIPS_FROM);
    const a = await s.signIn("anna@example.com");
    const b = await s.signIn("bert@example.com");
    await s.keepMatch({
      accounts: { A: [a.id], B: [b.id, null] },
      beta: { A: [true], B: [false, false] },
      seats: { A: [null], B: [null, null] },
    });
    assert.deepEqual(await matchPays(s.store, a.id), [[18, 3]]);
    assert.deepEqual(await matchPays(s.store, b.id), [[10, null]]);
    // a push from before server 37 says nothing: no bonus
    s.advance(1000);
    await s.keepMatch({
      n: 2,
      accounts: { A: [a.id], B: [b.id, null] },
      seats: { A: [null], B: [null, null] },
    });
    assert.deepEqual((await matchPays(s.store, a.id))[0], [20, null]);
  });

  test(`${kind}: a claimed seat goes by its own build, else the claimer's`, async () => {
    const s = setup({ kind });
    s.advance(CHIPS_FROM);
    const a = await s.signIn("anna@example.com");
    const g = await s.signIn("guest@example.com");
    const proof = (n) => seatProof(CODE, n, GUEST_KEY);
    const claim = (n, opts = {}) =>
      s.call("POST", "/account/claim", {
        cookie: g.cookie,
        ...opts,
        body: { pitch: CODE, n, proof: proof(n) },
      });
    const beta = {
      origin: null,
      headers: { "x-throwing-wood-channel": "testflight" },
    };
    const seats = (n) => ({
      A: [null],
      B: [seatCommitment(proof(n)), null],
    });
    // 1: claimed from TestFlight, the seat with no build of its own: 10 and 2
    await s.keepMatch({ n: 1, accounts: { A: [a.id], B: [null, null] } });
    assert.equal((await claim(1, beta)).status, 200);
    assert.deepEqual(await matchPays(s.store, g.id), [[12, 2]]);
    // 2: claimed from the App Store build: none
    s.advance(1000);
    await s.keepMatch({ n: 2, accounts: { A: [a.id], B: [null, null] } });
    assert.equal((await claim(2, { origin: null })).status, 200);
    assert.deepEqual((await matchPays(s.store, g.id))[0], [10, null]);
    // 3: the seat played from TestFlight, as the push says: its own build goes first
    s.advance(1000);
    await s.keepMatch({
      n: 3,
      accounts: { A: [a.id], B: [null, null] },
      seats: seats(3),
      beta: { A: [false], B: [true, false] },
    });
    assert.equal((await claim(3, { origin: null })).status, 200);
    assert.deepEqual((await matchPays(s.store, g.id))[0], [12, 2]);
    // 4: claimed from TestFlight before the match is verified: kept with it after
    s.advance(1000);
    await s.keepMatch({
      n: 4,
      accounts: { A: [a.id], B: [null, null] },
      seats: seats(4),
      verify: false,
    });
    assert.equal((await claim(4, beta)).status, 202);
    await s.api.verify({ pitch: CODE, made: MADE, n: 4 });
    assert.deepEqual((await matchPays(s.store, g.id))[0], [12, 2]);
  });

  test(`${kind}: a card made for a TestFlight build says so to the pitch; a browser's never`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const made = async (opts) => {
      const r = await s.call("POST", "/account/card-token", {
        cookie: a.cookie,
        ...opts,
      });
      assert.equal(r.status, 200, r.body);
      return readCard(r.json.card, CARD_KEY, T0).card;
    };
    const beta = { "x-throwing-wood-channel": "testflight" };
    assert.equal(
      (await made({ origin: null, headers: beta })).ch,
      "testflight",
    );
    assert.equal("ch" in (await made({ headers: beta })), false);
    assert.equal("ch" in (await made({ origin: null })), false);
    assert.equal(
      "ch" in
        (await made({
          origin: null,
          headers: { "x-throwing-wood-channel": "beta" },
        })),
      false,
    );
  });

  test(`${kind}: making a pitch takes a First 25 makers place at once`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const made = await s.call("POST", "/pitches", {
      cookie: a.cookie,
      body: { name: "Brave Kings", scene: "beach", mode: "invite" },
    });
    assert.equal(made.status, 201, made.body);
    const b = await s.store.get(`acct#${a.id}`, "badge#firstMakers");
    assert.equal(b?.level, "one");
    assert.equal(
      (await s.store.get(`acct#${a.id}`, "badge#pitchMaker")).level,
      "beginner",
    );
  });

  test(`${kind}: a pitch match on an engine before badges, or with nobody signed in, earns nothing`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    await s.keepMatch({
      accounts: { A: [a.id], B: [null, null] },
      engine: "1.13.13",
    });
    assert.equal(s.engine.jobs.length, 0);
    assert.equal((await rows(s.store, a.id, "match#")).length, 0);
    await s.keepMatch({ n: 2, accounts: null, seats: { A: [], B: [] } });
    assert.equal(s.engine.jobs.length, 0);
  });
}

test("off: the badge calls answer badges-off, and a card carries none", async () => {
  const s = setup({ badges: false });
  const a = await s.signIn("anna@example.com");
  for (const [method, path] of [
    ["GET", "/account/badges"],
    ["POST", "/account/claim"],
  ]) {
    const res = await s.call(method, path, {
      cookie: a.cookie,
      ...(method === "POST" ? { body: {} } : {}),
    });
    assert.equal(res.status, 503);
    assert.equal(res.json.error, "badges-off");
  }
  await s.keepMatch({ accounts: { A: [a.id], B: [null, null] } });
  assert.equal(s.engine.jobs.length, 0);
  const tok = await s.call("POST", "/account/card-token", { cookie: a.cookie });
  const { card } = readCard(tok.json.card, CARD_KEY, T0);
  assert.equal("adorn" in card, false);
  assert.equal("b" in card, false);
});

test("the function takes badges only when configured for them", async () => {
  const { badgesFromEnv } = await import("../../backend/api/handler.mjs");
  const env = {
    BADGES: "on",
    ACCOUNTS_TABLE: "accounts",
    REELS_FUNCTION: "arn:reels",
    REEL_ENGINES: "2.1,1.13",
  };
  assert.ok(badgesFromEnv(env, { client: {}, lambda: {} }));
  for (const off of [
    { BADGES: "off" },
    { BADGES: undefined },
    { ACCOUNTS_TABLE: "" },
    { REELS_FUNCTION: "" },
    { REEL_ENGINES: "" },
  ])
    assert.equal(
      badgesFromEnv({ ...env, ...off }, { client: {}, lambda: {} }),
      null,
    );
});

test("a recount gives the engine each account's matches in the order they were kept", async () => {
  // engine 2.1.2's winStreak counts in the list's order, oldest first; the table's
  // sort key (match#<code>#..., match#device#...) is not time
  let t = T0;
  const store = memoryAccountsStore({ now: () => t });
  const acct = "AbCdEfGhIjKlMnOp";
  const kept = [
    ["match#zzzzzzzzzz#0000000000001#0001", "first"],
    ["match#device#ffff", "second"],
    ["match#aaaaaaaa#0000000000003#0001", "third"],
    ["match#device#0000", "fourth"],
  ];
  for (const [sk, tag] of kept) {
    t += 1000;
    await store.put({ pk: `acct#${acct}`, sk, rec: { tag }, at: t });
  }
  // a row kept in the same millisecond as another keeps the sort key's order
  await store.put({
    pk: `acct#${acct}`,
    sk: "match#zzzzzzzzzz#0000000000004#0001",
    rec: { tag: "fifth" },
    at: t,
  });
  await store.put({ pk: `acct#${acct}`, sk: "badges", levels: 0, at: 0 });
  const jobs = [];
  const badges = createBadges({
    store,
    pitches: null,
    now: () => t,
    runBadges: async (job) => {
      jobs.push(job);
      return { ok: true, counts: [{ badges: [] }], adornments: [10, 30, 60] };
    },
  });
  await badges.recount([acct]);
  assert.deepEqual(
    jobs[0].count.players[0].map((r) => r.tag),
    ["first", "second", "third", "fourth", "fifth"],
  );
  // and the rule alone: by `at`, then as given; only match rows
  assert.deepEqual(
    keptOrder([
      { sk: "match#b", at: 2 },
      { sk: "badges", at: 0 },
      { sk: "match#a", at: 2 },
      { sk: "match#c", at: 1 },
      { sk: "badge#played", at: 0 },
    ]).map((r) => r.sk),
    ["match#c", "match#b", "match#a"],
  );
});

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: a failed claim resumes for its owner, and counts a season and a pair once`, async () => {
    const s = setup({ kind, watch: true });
    const a = await s.signIn("anna@example.com"),
      g = await s.signIn("guest@example.com");
    await s.keepMatch({ accounts: { A: [a.id], B: [null, null] } });
    const claim = (who) =>
      s.call("POST", "/account/claim", {
        cookie: who.cookie,
        body: { pitch: CODE, n: 1, proof: seatProof(CODE, 1, GUEST_KEY) },
      });
    const atomic = s.store.atomic.bind(s.store);
    let failed = false;
    s.store.atomic = async (ops) => {
      if (!failed && ops.some((op) => op.sk?.startsWith("with#"))) {
        failed = true;
        throw Error("interrupted");
      }
      return atomic(ops);
    };
    assert.equal((await claim(g)).status, 500);
    assert.ok(failed);
    assert.equal((await claim(a)).json.error, "claimed");
    assert.equal((await claim(g)).status, 200);
    assert.equal((await claim(g)).json.error, "claimed");
    assert.equal(
      (await s.store.get("acct#" + g.id, "season#2026-12")).matches,
      1,
    );
    for (const [x, y] of [
      [a, g],
      [g, a],
    ])
      assert.equal(
        (await s.store.get("acct#" + x.id, "with#" + y.id)).games,
        1,
      );
  });
  test(`${kind}: late verification cannot recreate a deleted account`, async () => {
    const s = setup({ kind, watch: true });
    const a = await s.signIn("anna@example.com");
    await s.keepMatch({
      accounts: { A: [a.id], B: [null, null] },
      verify: false,
    });
    assert.equal(
      (await s.call("DELETE", "/account", { cookie: a.cookie })).status,
      204,
    );
    await s.api.verify({ pitch: CODE, made: MADE, n: 1 });
    assert.deepEqual(await s.store.query("acct#" + a.id), []);
  });
  test(`${kind}: an older recount finishing last preserves the newer level and summary`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com"),
      accounts = { A: [a.id], B: [null, null] };
    const atomic = s.store.atomic.bind(s.store);
    let raced = false;
    s.store.atomic = async (ops) => {
      if (!raced && ops.some((op) => op.put?.sk === "badge#played")) {
        raced = true;
        await s.keepMatch({ n: 2, accounts });
      }
      return atomic(ops);
    };
    await s.keepMatch({ accounts });
    assert.ok(raced);
    const pk = "acct#" + a.id;
    assert.equal((await s.store.get(pk, "badge#played")).level, "club");
    assert.deepEqual((await s.store.get(pk, "badges")).b.played, [2, 2]);
  });
}

test("when verification returns facts there is no second facts job", async () => {
  const s = setup({ combined: true });
  const a = await s.signIn("anna@example.com");
  await s.keepMatch({ accounts: { A: [a.id], B: [null, null] } });
  assert.equal(s.engine.jobs.filter((job) => job.facts).length, 1);
  assert.equal((await rows(s.store, a.id, "match#")).length, 1);
});

// A device match that says how it ended (`final`, its last snapshot) is paid at once from
// it and checked after on the push function (API.md "Badges", "Paid at once, checked
// after"): the end card waits for no replay; an honest match is counted once checked; a
// refused one gives its row and its pay back; a check that cannot run is asked again and
// never takes anything back.
for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: a device match that came with its positions is checked in sections`, async () => {
    const asked = [];
    let joined = null;
    const { s, a, send } = await fastSetup({
      checkSections: async (g) => (asked.push(g), joined),
    });
    const { packPositions } = await import("../../src/net/positions.js");
    const actions = [{ type: "throw" }, { type: "raise" }, { type: "throw" }];
    const list = [[2, "{after two}"]];
    await send({
      actions,
      hashes: null,
      positions: packPositions("{}", list),
    });
    // the sections' facts are the badges job's own
    const facts = await s.engine.runBadges({
      facts: {
        game: { engine: "2.1.0", start: "{}", actions, hashes: null },
        date: "2026-12-10",
        where: "device",
      },
    });
    const { engine, ...rest } = facts;
    joined = { ok: true, engine, facts: rest };
    const before = s.engine.jobs.filter((j) => j.facts).length;
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "ok",
    });
    assert.equal(s.engine.jobs.filter((j) => j.facts).length, before);
    assert.deepEqual(asked[0].positions, list);
    assert.equal(asked[0].home, true);
    assert.equal(asked[0].facts.where, "device");
    assert.equal(asked[0].replay.log.length, 3);
    const [row] = await rows(s.store, a.id, "match#device#");
    assert.equal(row.unchecked, undefined);
  });

  const fastSetup = async (opts = {}) => {
    const s = setup({ kind, checks: true, ...opts });
    s.advance(CHIPS_FROM);
    const a = await s.signIn("anna@example.com");
    const send = (over = {}, who = { cookie: a.cookie, forAccount: a.id }) =>
      s.call("POST", "/game", {
        cookie: who.cookie,
        body: {
          forAccount: who.forAccount,
          g: {
            mode: "solo",
            engine: "2.1.0",
            start: "{}",
            actions: [{ type: "throw" }],
            hashes: ["1"],
            options: {},
            final: SNAP,
            ...over,
          },
        },
      });
    const held = async () =>
      (await s.store.get(`acct#${a.id}`, "chips"))?.balance ?? 0;
    // what the account had before (a first badge's chips): the matches' pay on top
    const base = await held();
    const balance = async () => (await held()) - base;
    const events = (event) =>
      s.lines.filter(
        (l) => l.event === event && (event !== "badges" || l.kind),
      );
    return { s, a, send, balance, events, base };
  };

  test(`${kind}: a device match with its last snapshot is paid at once and counted once checked`, async () => {
    const { s, a, send, balance, events, base } = await fastSetup();
    const res = await send();
    assert.equal(res.status, 200, JSON.stringify(res.json));
    // paid in the request from the last snapshot alone: one facts job, no replay
    const facts = s.engine.jobs.filter((j) => j.facts);
    assert.equal(facts.length, 1);
    assert.deepEqual(facts[0].facts.final, { engine: "2.1.0", snap: SNAP });
    assert.equal(facts[0].facts.game, undefined);
    assert.equal(s.engine.jobs.filter((j) => j.count).length, 0);
    assert.equal(res.json.reward.amount, 15);
    assert.equal(res.json.reward.balance, (await balance()) + base);
    assert.match(res.json.tag, /^#/);
    const [row] = await rows(s.store, a.id, "match#device#");
    assert.equal(row.unchecked, true);
    assert.match(row.ledger, /^chips#/);
    assert.deepEqual(
      events("badges").map((l) => [l.kind, l.badges]),
      [["device-fast", "kept"]],
    );
    assert.ok(Number.isFinite(events("badges")[0].ms));
    // the check asked for, with no personal data beyond the account it is for
    assert.equal(s.asked.length, 1);
    assert.deepEqual(Object.keys(s.asked[0]).sort(), [
      "acct",
      "beta",
      "record",
      "t",
      "tries",
    ]);
    assert.match(s.asked[0].record, /^games\/browser\//);
    // the badges wait for it: an unchecked match counts for nothing
    const counted = async () =>
      (
        await s.call("GET", "/account/badges", { cookie: a.cookie })
      ).json.badges.filter((b) => b.id === "played");
    assert.deepEqual(await counted(), []);
    // the check: played from its start, agrees, counted; the pay as it was
    const out = await s.api.deviceCheck(s.asked[0]);
    assert.deepEqual(out, { deviceCheck: "ok" });
    const replay = s.engine.jobs.filter((j) => j.facts).at(-1).facts;
    assert.deepEqual(replay.game.actions, [{ type: "throw" }]);
    const [checked] = await rows(s.store, a.id, "match#device#");
    assert.equal(checked.unchecked, undefined);
    assert.equal(checked.ledger, row.ledger);
    assert.deepEqual(await matchPays(s.store, a.id), [[15, null]]);
    assert.equal((await counted())[0].count, 1);
    const count = s.engine.jobs.filter((j) => j.count);
    assert.equal(count.length, 1);
    assert.equal(count[0].count.players[0].length, 1);
    const line = events("device-check").at(-1);
    assert.equal(line.check, "ok");
    assert.equal(line.engine, "2.1");
    assert.equal(line.actions, 1);
    assert.equal(line.tries, 1);
    assert.ok(!JSON.stringify(s.lines).includes(a.id), "logs never say who");
    // asked twice (Lambda's retry): nothing more
    const had = await balance();
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "had",
    });
    assert.equal(await balance(), had);
  });

  test(`${kind}: a check whose recount failed counts again when it is asked again`, async () => {
    const { s, a, send } = await fastSetup();
    assert.equal((await send()).status, 200);
    s.engine.rule.countFail = true;
    await assert.rejects(s.api.deviceCheck(s.asked[0]), /count failed/);
    const [row] = await rows(s.store, a.id, "match#device#");
    assert.equal(row.unchecked, undefined, "swapped before the count failed");
    // Lambda's next try: checked already, and counted this time
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "had",
    });
    const played = await s.store.get(`acct#${a.id}`, "badge#played");
    assert.equal(played.count, 1);
  });

  test(`${kind}: a recount begun before a check cannot write over the one after it`, async () => {
    const { s, a, send } = await fastSetup();
    assert.equal((await send()).status, 200);
    // another match, played again in the request, its count held while the first is
    // checked: that count began without the first match
    let release;
    s.engine.rule.countHold = new Promise((r) => (release = r));
    s.advance(1000);
    const jobs = s.engine.jobs.length;
    const second = send({ final: null, start: '{"n":2}' });
    while (!s.engine.jobs.slice(jobs).some((j) => j.count))
      await new Promise((r) => setTimeout(r, 1));
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "ok",
    });
    assert.equal((await s.store.get(`acct#${a.id}`, "badge#played")).count, 2);
    release();
    assert.equal((await second).status, 200);
    assert.equal(
      (await s.store.get(`acct#${a.id}`, "badge#played")).count,
      2,
      "the older count wrote nothing over the newer",
    );
  });

  // a match with a seed, as every engine starts one, and the same written another way
  const seeded = (seed, more = {}) => ({
    start: JSON.stringify({ opts: { seed, start: more.day ?? 1 } }),
    actions: [{ type: "throw", ...(more.day ? { note: "x" } : {}) }],
  });

  test(`${kind}: a device match is paid to one account, once, however it is written`, async () => {
    const { s, a, send } = await fastSetup();
    const b = await s.signIn("bert@example.com");
    const other = (over) => send(over, { cookie: b.cookie, forAccount: b.id });
    const kept = async (who) => (await rows(s.store, who.id, "match#")).length;
    assert.equal((await send(seeded(5))).status, 200);
    await s.api.deviceCheck(s.asked[0]);
    assert.deepEqual(await matchPays(s.store, a.id), [[15, null]]);
    // another day's copy, from the same account and from another, before and after a check
    assert.equal((await send(seeded(5, { day: 2 }))).status, 200);
    assert.equal(await kept(a), 1);
    assert.deepEqual(await matchPays(s.store, a.id), [[15, null]]);
    for (const final of [SNAP, undefined]) {
      const res = await other({ ...seeded(5, { day: 2 }), final });
      assert.deepEqual([res.status, res.json], [200, { ok: true }]);
    }
    assert.equal(await kept(b), 0);
    // their own match is theirs
    assert.ok((await other(seeded(6))).json.reward.amount > 0);
    assert.equal(await kept(b), 1);
    // two accounts at once: one of them
    await Promise.all([send(seeded(7)), other(seeded(7))]);
    assert.equal((await kept(a)) + (await kept(b)), 3);
  });

  test(`${kind}: a device match that passed its check keeps it when another recording of it does not`, async () => {
    const { s, a, send } = await fastSetup();
    await send(seeded(5));
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "ok",
    });
    const kept = await rows(s.store, a.id, "match#device#");
    await send(seeded(5, { day: 2 }));
    // sent again it is not checked again; a check that comes all the same takes nothing
    assert.equal(s.asked.length, 1);
    s.engine.rule.facts = { ok: false, why: "does-not-replay" };
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "had",
    });
    assert.deepEqual(await rows(s.store, a.id, "match#device#"), kept);
    assert.deepEqual(await matchPays(s.store, a.id), [[15, null]]);
  });

  test(`${kind}: a device match taken back may be paid to the one who played it`, async () => {
    const { s, a, send } = await fastSetup();
    const b = await s.signIn("bert@example.com");
    await send(seeded(5));
    s.engine.rule.facts = { ok: false, why: "does-not-replay" };
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "refused",
    });
    s.engine.rule.facts = null;
    assert.deepEqual(await rows(s.store, a.id, "match#"), []);
    const res = await send(seeded(5), { cookie: b.cookie, forAccount: b.id });
    assert.ok(res.json.reward.amount > 0);
  });

  // a row as it was kept before 2026-12-23: under its recording's id, with no mark
  async function asKeptBefore(s, id, g) {
    const [{ once, ...row }] = await rows(s.store, id, "match#device#");
    await s.store.del(row.pk, row.sk);
    await s.store.del(`first#game#${once}`, "paid");
    await s.store.put({ ...row, sk: `match#device#${sentId(g)}` });
  }

  test(`${kind}: a device match kept under its earlier id is put right by its check`, async () => {
    const { s, a, send } = await fastSetup();
    const g = { engine: "2.1.0", ...seeded(5) };
    await send(g);
    await asKeptBefore(s, a.id, g);
    s.engine.rule.flip = true;
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "differs",
    });
    const [row] = await rows(s.store, a.id, "match#device#");
    assert.equal(row.rec.result, "lost");
    const [[paid]] = await matchPays(s.store, a.id);
    assert.ok(paid > 0 && paid < 15);
  });

  test(`${kind}: a device match kept under its earlier id is not kept again`, async () => {
    const { s, a, send } = await fastSetup();
    const b = await s.signIn("bert@example.com");
    const g = { engine: "2.1.0", ...seeded(5) };
    await send(g);
    await asKeptBefore(s, a.id, g);
    assert.equal((await send(g)).status, 200);
    for (const job of s.asked)
      assert.match((await s.api.deviceCheck(job)).deviceCheck, /^(ok|had)$/);
    const kept = await rows(s.store, a.id, "match#device#");
    assert.deepEqual(
      kept.map((r) => [r.sk, r.unchecked]),
      [[`match#device#${sentId(g)}`, undefined]],
    );
    assert.deepEqual(await matchPays(s.store, a.id), [[15, null]]);
    await send(seeded(5), { cookie: b.cookie, forAccount: b.id });
    assert.deepEqual(await rows(s.store, b.id, "match#"), []);
  });

  test(`${kind}: a device match the check refuses gives back its row, its pay and its season`, async () => {
    const { s, a, send, balance, events } = await fastSetup();
    const before = await balance();
    assert.equal((await send()).status, 200);
    assert.equal(await balance(), before + 15);
    const [row] = await rows(s.store, a.id, "match#device#");
    const season = await s.store.get(
      `acct#${a.id}`,
      `season#${row.rec.season}`,
    );
    assert.equal(season.matches, 1);
    s.engine.rule.facts = { ok: false, why: "does-not-replay" };
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "refused",
    });
    assert.equal((await rows(s.store, a.id, "match#")).length, 0);
    assert.equal(await balance(), before);
    assert.deepEqual(await matchPays(s.store, a.id), []);
    const after = await s.store.get(`acct#${a.id}`, `season#${row.rec.season}`);
    assert.equal(after.matches, 0);
    assert.equal(after.won, 0);
    const chips = await s.store.get(`acct#${a.id}`, "chips");
    assert.equal(chips.streak, 0);
    const line = events("device-check").at(-1);
    assert.deepEqual(
      [line.check, line.why, line.reversed, line.amount],
      ["refused", "does-not-replay", true, 15],
    );
    assert.deepEqual(
      events("chips")
        .filter((l) => l.chips === "reversed")
        .map((l) => l.amount),
      [15],
    );
  });

  test(`${kind}: a device match whose replay differs on the result is paid what it earned`, async () => {
    const { s, a, send, balance, events } = await fastSetup();
    assert.equal((await send()).status, 200);
    assert.equal(await balance(), 15);
    s.engine.rule.flip = true;
    assert.deepEqual(await s.api.deviceCheck(s.asked[0]), {
      deviceCheck: "differs",
    });
    const [row] = await rows(s.store, a.id, "match#device#");
    assert.equal(row.rec.result, "lost");
    assert.equal(row.unchecked, undefined);
    const [[paid]] = await matchPays(s.store, a.id);
    assert.ok(paid < 15, `a loss pays less than the win claimed (${paid})`);
    const line = events("device-check").at(-1);
    assert.deepEqual(
      [line.check, line.reversed, line.amount],
      ["differs", true, 15],
    );
  });

  const FAILS = { ok: false, why: "engine-error" };
  // Runs a check and every one it asks for, to its end: how many ran, and its last line.
  // `before(job, i)` may change the checker between them.
  const runOut = async (s, events, job, before = () => {}) => {
    for (let i = 1; ; i++) {
      const asked = s.asked.length;
      before(job, i);
      await s.api.deviceCheck(job);
      if (s.asked.length === asked)
        return { runs: i, line: events("device-check").at(-1) };
      assert.equal(s.asked.length, asked + 1);
      job = s.asked.at(-1);
    }
  };
  // a match that has passed its check (the known good one), and one that is paid and waits
  const waiting = async () => {
    const x = await fastSetup();
    await x.send(seeded(1));
    const checked = await x.s.api.deviceCheck(x.s.asked[0]);
    assert.deepEqual(checked, { deviceCheck: "ok" });
    const before = await x.balance();
    await x.send(seeded(2));
    const paid = await x.balance();
    assert.ok(paid > before);
    return { ...x, job: x.s.asked.at(-1), before, paid };
  };
  const only =
    (seed, out = FAILS) =>
    (facts) =>
      JSON.parse(facts.game?.start ?? "{}").opts?.seed === seed ? out : null;

  test(`${kind}: a match the engine alone cannot play is taken back, with the checker shown to be well`, async () => {
    const { s, a, balance, events, job, before, paid } = await waiting();
    s.engine.rule.facts = only(2);
    const { runs, line } = await runOut(s, events, job);
    // ten tries, then the good match, this one and the good one again
    assert.equal(runs, 13);
    assert.deepEqual(
      [line.check, line.why, line.known, line.reversed, line.amount],
      ["gave-up", "engine-error", "ok", true, paid - before],
    );
    assert.ok(line.ageMs >= 0);
    assert.equal(await balance(), before);
    assert.equal((await rows(s.store, a.id, "match#device#")).length, 1);
  });

  test(`${kind}: a check touches only the rows the push function's role allows`, async () => {
    const template = JSON.parse(
      readFileSync(
        new URL("../../infra/pitches.json", import.meta.url),
        "utf8",
      ),
    );
    const allowed = [];
    (function find(x) {
      if (!x || typeof x !== "object") return;
      if (x.Sid === "WatchItems")
        allowed.push(
          ...x.Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"],
        );
      for (const v of Object.values(x)) find(v);
    })(template);
    assert.ok(allowed.includes("acct#*"));
    const { s, send, events, job } = await waiting();
    await send(seeded(3));
    const passes = s.asked.at(-1);
    const keys = new Set();
    const note = (x) => {
      if (Array.isArray(x)) x.forEach(note);
      else if (x && typeof x === "object") {
        if (typeof x.pk === "string") keys.add(x.pk);
        note(x.put);
      }
    };
    for (const [name, real] of Object.entries(s.store))
      if (typeof real === "function")
        s.store[name] = (...args) => {
          if (typeof args[0] === "string") keys.add(args[0]);
          else note(args[0]);
          return real.apply(s.store, args);
        };
    // one that passes, and one that is taken back
    assert.deepEqual(await s.api.deviceCheck(passes), { deviceCheck: "ok" });
    s.engine.rule.facts = only(2);
    const { line } = await runOut(s, events, job);
    assert.equal(line.reversed, true);
    for (const start of ["acct#", "first#game#"])
      assert.ok([...keys].some((k) => k.startsWith(start)));
    const outside = [...keys].filter(
      (k) => !allowed.some((a) => k.startsWith(a.replace("*", ""))),
    );
    assert.deepEqual(outside, []);
  });

  test(`${kind}: a checker that fails every match takes nothing back, and the match can be asked again`, async () => {
    const { s, a, send, balance, events, job, paid } = await waiting();
    s.engine.rule.facts = FAILS;
    const { runs, line } = await runOut(s, events, job);
    assert.equal(runs, 11);
    assert.deepEqual(
      [line.check, line.known, line.reversed],
      ["gave-up", "failed", undefined],
    );
    assert.equal(await balance(), paid);
    assert.equal((await rows(s.store, a.id, "match#device#")).length, 2);
    // the spell over, sent again an hour later: checked, and it keeps its pay
    s.engine.rule.facts = null;
    s.advance(3600 * 1000);
    const asked = s.asked.length;
    await send(seeded(2));
    assert.equal(s.asked.length, asked + 1);
    assert.deepEqual(await s.api.deviceCheck(s.asked.at(-1)), {
      deviceCheck: "ok",
    });
    assert.ok((await balance()) >= paid);
  });

  test(`${kind}: a spell that ends or begins during the last runs takes nothing back`, async () => {
    // the good match passes only before, or only after: neither shows the checker well
    for (const well of [11, 13]) {
      const { s, balance, events, job, paid } = await waiting();
      const { line } = await runOut(s, events, job, (_job, i) => {
        s.engine.rule.facts = i === well ? null : FAILS;
      });
      assert.equal(line.check, "gave-up");
      assert.equal(line.reversed, undefined);
      assert.equal(await balance(), paid);
    }
    // it ends as the good match is asked: this one passes on its last run, and is kept
    const { s, balance, events, job, paid } = await waiting();
    const { runs, line } = await runOut(s, events, job, (_job, i) => {
      s.engine.rule.facts = i <= 10 ? FAILS : null;
    });
    assert.deepEqual([runs, line.check], [12, "ok"]);
    assert.ok((await balance()) >= paid);
  });

  test(`${kind}: with no good match to ask, nothing is taken back`, async () => {
    // none has passed on this engine
    const x = await fastSetup();
    await x.send(seeded(2));
    x.s.engine.rule.facts = only(2);
    const none = await runOut(x.s, x.events, x.s.asked[0]);
    assert.deepEqual([none.runs, none.line.known], [11, "none"]);
    assert.equal(await x.balance(), 15);
    // its recording is gone, with the account that sent it
    const y = await waiting();
    await y.s.store.put({
      pk: "list#checked",
      sk: "engine#2.1",
      record: "games/browser/gone",
      at: 1,
    });
    y.s.engine.rule.facts = only(2);
    const gone = await runOut(y.s, y.events, y.job);
    assert.deepEqual(
      [gone.line.known, gone.line.reversed],
      ["none", undefined],
    );
    assert.equal(await y.balance(), y.paid);
  });

  test(`${kind}: a recording that is not there is asked again, and takes nothing back`, async () => {
    const { s, send, balance, events } = await fastSetup();
    await send();
    // a recording not there: asked again too
    const lost = await s.api.deviceCheck({
      ...s.asked[0],
      record: "games/browser/none",
    });
    assert.deepEqual(lost, { deviceCheck: "busy" });
    assert.equal(events("device-check").at(-1).why, "no-record");
    // and given up it leaves the pay as it was: that says nothing of the match
    s.engine.rule.facts = null;
    await send(seeded(6));
    const paid = await balance();
    assert.ok(paid > 0);
    assert.deepEqual(
      await s.api.deviceCheck({
        ...s.asked.at(-1),
        record: "games/browser/none",
        tries: 10,
      }),
      { deviceCheck: "gave-up" },
    );
    assert.equal(await balance(), paid);
  });

  test(`${kind}: a match sent again is not checked again while its check is on its way, nor after it`, async () => {
    const { s, a, send, balance } = await fastSetup();
    for (let i = 0; i < 4; i++) assert.equal((await send()).status, 200);
    // the apps before 3.2.9 send no `final`: not played again in the request either
    const jobs = s.engine.jobs.length;
    assert.equal((await send({ final: undefined })).status, 200);
    assert.equal(s.engine.jobs.length, jobs);
    assert.equal(s.asked.length, 1);
    assert.equal(await balance(), 15);
    // an hour on with no verdict, it is asked for again, once
    s.advance(3600 * 1000);
    await Promise.all([send(), send()]);
    assert.equal(s.asked.length, 2);
    assert.deepEqual(await s.api.deviceCheck(s.asked[1]), {
      deviceCheck: "ok",
    });
    s.advance(3600 * 1000);
    const again = await send();
    assert.match(again.json.tag, /^#/);
    assert.equal(s.asked.length, 2);
    const [row] = await rows(s.store, a.id, "match#device#");
    assert.deepEqual([row.unchecked, row.checkAsked], [undefined, undefined]);
  });

  test(`${kind}: a badge count that failed is made good when the match is sent again`, async () => {
    const { s, a, send } = await fastSetup();
    const sent = { final: undefined };
    s.engine.rule.countFail = true;
    // kept and paid, but its answer waits on the count
    assert.equal((await send(sent)).status, 503);
    const played = () => s.store.get(`acct#${a.id}`, "badge#played");
    const facts = () => s.engine.jobs.filter((j) => j.facts).length;
    assert.equal(await played(), null);
    const before = facts();
    assert.equal((await send(sent)).status, 200);
    assert.equal((await played()).count, 1);
    assert.equal(facts(), before, "not played again");
  });

  test(`${kind}: a match that passes a check as another gives up keeps its pay`, async () => {
    const { s, a, balance, job: first, paid } = await waiting();
    const job = { ...first, tries: 10, proof: "after" };
    const { atomic } = s.store;
    let raced = false;
    // the last run gives up; before its write lands, the same match passes its check
    s.store.atomic = async (ops) => {
      if (!raced && ops.some((o) => o.remove && /^match#device#/.test(o.sk))) {
        raced = true;
        s.engine.rule.facts = null;
        assert.deepEqual(await s.api.deviceCheck(first), {
          deviceCheck: "ok",
        });
      }
      return atomic.call(s.store, ops);
    };
    s.engine.rule.facts = only(2);
    assert.deepEqual(await s.api.deviceCheck(job), { deviceCheck: "gave-up" });
    assert.equal(raced, true);
    assert.ok((await balance()) >= paid);
    assert.equal((await rows(s.store, a.id, "match#device#")).length, 2);
  });

  test(`${kind}: a checked match from before the paid marks takes one when it is sent again`, async () => {
    const { s, a, send } = await waiting();
    const bert = await s.signIn("bert@example.com");
    const [row] = (await rows(s.store, a.id, "match#device#")).filter(
      (r) => r.unchecked !== true,
    );
    // as it was kept then: no `once` on the row, and no mark
    await s.store.del(`first#game#${row.once}`, "paid");
    const { once: _once, ...old } = row;
    await s.store.put(old);
    assert.equal((await send(seeded(1))).status, 200);
    assert.ok(await s.store.get(`first#game#${row.once}`, "paid"));
    await send(seeded(1), { cookie: bert.cookie, forAccount: bert.id });
    assert.deepEqual(await rows(s.store, bert.id, "match#device#"), []);
  });

  test(`${kind}: an account stopped from earning is paid for no Kubb match, until it is allowed again`, async () => {
    const { s, a, send, balance } = await fastSetup();
    const paid = async (sk) =>
      (await rows(s.store, a.id, sk)).map((r) => r.paid);
    const stop = (reason) =>
      setChipsStop(s.store, a.id, reason, { now: () => 5 });
    const summary = async () =>
      (await s.call("GET", "/account/chips", { cookie: a.cookie })).json;
    // from Home, then on a pitch
    await send(seeded(1));
    await s.api.deviceCheck(s.asked[0]);
    await s.keepMatch({ n: 1, accounts: { A: [a.id], B: [null] } });
    const before = await summary();
    assert.equal(before.today.paid, 2);

    const none = await stop("  ");
    assert.equal(none.ok, false);
    assert.deepEqual(await stop("made-up reason"), {
      ok: true,
      before: null,
      after: { at: 5, reason: "made-up reason" },
    });
    await send(seeded(2));
    await s.api.deviceCheck(s.asked.at(-1));
    await s.keepMatch({ n: 2, accounts: { A: [a.id], B: [null] } });
    // both kept, and won; neither paid nor counted in the day, as past its five
    assert.deepEqual((await paid("match#device#")).sort((x, y) => x - y)[0], 0);
    assert.equal((await rows(s.store, a.id, "match#")).length, 4);
    assert.equal((await paid("match#")).filter((n) => n === 0).length, 2);
    const during = await summary();
    assert.equal(during.today.paid, 2);
    assert.equal(during.streak, before.streak + 2);
    // only a badge reached meanwhile added to the balance it had
    const matches = (x) => x.recent.filter((r) => r.kind === "match").length;
    assert.equal(matches(during), matches(before));
    assert.ok(during.balance >= before.balance);
    // no call of the player's says so
    const out = await s.call("GET", "/account/export", { cookie: a.cookie });
    for (const said of [during, out.json])
      assert.doesNotMatch(JSON.stringify(said), /made-up reason|chips-stop/);

    // allowed again: the next one pays
    assert.deepEqual((await stop(null)).after, null);
    assert.equal(await readChipsStop(s.store, a.id), null);
    const had = await balance();
    await send(seeded(3));
    assert.ok((await balance()) > had);
    assert.equal((await summary()).today.paid, 3);

    // a mark that cannot be read pays as normal
    await stop("made-up reason");
    const { get } = s.store;
    s.store.get = (pk, sk) =>
      sk === "chips-stop"
        ? Promise.reject(new Error("no answer"))
        : get.call(s.store, pk, sk);
    await send(seeded(4));
    assert.equal((await summary()).today.paid, 4);
  });

  test(`${kind}: a hundred matches an hour from one account; the rest wait, and others go on`, async () => {
    const { s, a, send } = await fastSetup();
    const b = await s.signIn("bert@example.com");
    for (let i = 0; i < LIMITS.accountGamesPerHour; i++)
      assert.equal((await send(seeded(7))).status, 200);
    const over = await send(seeded(8));
    assert.deepEqual([over.status, over.json.error], [429, "too-many"]);
    assert.equal(
      (await send(seeded(8), { cookie: b.cookie, forAccount: b.id })).status,
      200,
    );
    s.advance(3600 * 1000);
    assert.equal((await send(seeded(9))).status, 200);
    assert.equal((await rows(s.store, a.id, "match#device#")).length, 2);
  });

  test(`${kind}: a match nested too deep, or of a seed that cannot be read, is refused and pays nothing`, async () => {
    const { s, send, balance } = await fastSetup();
    let deep = 1;
    for (let i = 0; i < LIMITS.gameDepth; i++) deep = [deep];
    for (const g of [
      { actions: [{ type: "throw", x: deep }] },
      { options: { x: deep } },
      { start: `{"opts":{"seed":${2 ** 60}}}` },
    ]) {
      const no = await send(g);
      assert.deepEqual([no.status, no.json.error], [400, "bad-message"]);
    }
    assert.equal(s.asked.length, 0);
    assert.equal(await balance(), 0);
  });

  test(`${kind}: a check that cannot be asked for is made in the request`, async () => {
    const { s, a, send, balance, events } = await fastSetup({ checks: "down" });
    const res = await send();
    assert.equal(res.status, 200);
    assert.equal(res.json.reward.amount, 15);
    const [row] = await rows(s.store, a.id, "match#device#");
    assert.equal(row.unchecked, undefined);
    assert.equal(s.engine.jobs.filter((j) => j.count).length, 1);
    assert.deepEqual(await matchPays(s.store, a.id), [[15, null]]);
    const line = events("device-check").at(-1);
    assert.deepEqual([line.check, line.inline], ["ok", true]);
    assert.ok(
      s.lines.some(
        (l) =>
          l.event === "error" && /device check ask/.test(JSON.stringify(l)),
      ),
    );
  });

  test(`${kind}: a device match with no last snapshot, or one the engine cannot read, is played again first`, async () => {
    const { s, a, send, events } = await fastSetup();
    assert.equal((await send({ final: null })).status, 200);
    assert.equal(s.asked.length, 0);
    assert.deepEqual(
      events("badges").map((l) => l.kind),
      ["device"],
    );
    let [row] = await rows(s.store, a.id, "match#device#");
    assert.equal(row.unchecked, undefined);
    // the reel function refusing the snapshot: the long way, in the request
    s.advance(1000);
    s.engine.rule.finalWhy = "shape";
    assert.equal((await send({ start: '{"n":2}' })).status, 200);
    assert.deepEqual(
      events("badges").map((l) => [l.kind, l.badges]),
      [
        ["device", "kept"],
        ["device-fast", "final-shape"],
        ["device", "kept"],
      ],
    );
    assert.equal(s.asked.length, 0);
    const kept = await rows(s.store, a.id, "match#device#");
    assert.equal(kept.length, 2);
    assert.ok(kept.every((r) => r.unchecked === undefined));
  });
}

test("the match lookup skips account history and settlement", async (t) => {
  const s = setup({ kind: "memory" });
  s.advance(CHIPS_FROM);
  const a = await s.signIn("anna@example.com");
  const methods = [];
  for (const name of [
    "get",
    "page",
    "query",
    "put",
    "atomic",
    "update",
    "count",
  ]) {
    const op = s.store[name];
    if (typeof op === "function")
      s.store[name] = function (...args) {
        methods.push(name);
        return op.apply(this, args);
      };
  }
  const measure = async (method, path, body) => {
    methods.length = 0;
    const start = performance.now();
    const out = await s.call(method, path, { cookie: a.cookie, body });
    assert.equal(out.status, 200);
    t.diagnostic(
      path +
        " " +
        methods.length +
        " store calls in " +
        (performance.now() - start).toFixed(2) +
        "ms",
    );
    return methods.slice();
  };
  const body = { forAccount: a.id, pitch: CODE, made: MADE, n: 1 };
  const pending = await measure("POST", "/account/chips/match", body);
  await s.keepMatch({ accounts: { A: [a.id], B: [null, null] }, host: a.id });
  const paid = await measure("POST", "/account/chips/match", body);
  const full = await measure("GET", "/account/chips");
  for (const calls of [pending, paid]) {
    assert.ok(calls.length > 0 && calls.length < full.length);
    assert.ok(!calls.includes("page") && !calls.includes("query"));
  }
});

test("synthetic badge recount reads the complete history at each size", async (t) => {
  const store = memoryAccountsStore({ now: () => T0 });
  const acct = "AbCdEfGhIjKlMnOp";
  let count;
  const badges = createBadges({
    store,
    pitches: null,
    now: () => T0,
    runBadges: async (job) => {
      count = job.count.players[0].length;
      return { ok: true, counts: [{ badges: [] }], adornments: [10, 30, 60] };
    },
  });
  for (const size of [10, 100, 1000]) {
    for (let i = count ?? 0; i < size; i++)
      await store.put({
        pk: "acct#" + acct,
        sk: "match#device#" + i,
        rec: { tag: String(i) },
        at: T0 + i,
      });
    const start = performance.now();
    await badges.recount([acct]);
    assert.equal(count, size);
    t.diagnostic(
      count + " rows in " + (performance.now() - start).toFixed(2) + "ms",
    );
  }
});
