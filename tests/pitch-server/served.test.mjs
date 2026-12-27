// A match the server plays itself (docs/SERVER-GAMES.md): the pitch holds the one game,
// people's apps send what they do and are told what came of it. The pitch core with the
// real engine (tools/pitch-games.mjs) on a clock of our own, and phones with engines of their own.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Harness, id, start } from "./harness.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.ts";
import {
  appEngine,
  arms,
  servedGames,
  SERVES,
} from "../../tools/pitch-games.mjs";
import { step } from "../../backend/pitch-server/core.ts";

const START = { year: 2026, month: 12, day: 27, hour: 12, min: 0 };
const RECORD = {
  name: null,
  scene: "day",
  open: false,
  fixed: true,
  quick: false,
  tag: "#K7QM3RXT",
  opened: null,
  faded: false,
  pin: null,
};
const FEATURES = {
  baseball: ["variant:baseball:1"],
  power: ["variant:power:1"],
  speed: ["variant:speed:2", "variant:speed:2:many:pitch"],
};
const KEY = "test-card-key-not-a-secret";
const LANES = "ABCDEFGH";
const engines = [];
after(() => engines.forEach((e) => e.close()));
const engine = () => {
  const e = appEngine();
  engines.push(e);
  return e;
};
const maker = engine(); // starts matches, as a host's app does

function pitch({ variant, game, options } = {}) {
  const h = new Harness({ options: { games: servedGames(), ...options } });
  const record = {
    ...RECORD,
    ...(variant ? { variant } : {}),
    ...(game ? { game } : {}),
  };
  h.apply(step(h.state, { type: "record", record, now: h.now }).effects);
  return h;
}
const enter = (h, name, variant, extra = {}) => {
  h.now += 10_000; // joins are counted by the minute
  return h.join(name, name, {
    rev: 3,
    ...(variant ? { variant } : {}),
    lanes: 1,
    moves: 1,
    me: { name, features: variant ? FEATURES[variant] : [] },
    // (a signed-in player's card)
    ...(h.state.opts.cardKey
      ? {
          card: signCard(
            {
              acct: name.repeat(4),
              name: "Brave Birch",
              king: "snow",
              iat: Math.floor(h.now / 1000),
              exp: Math.floor(h.now / 1000) + CARD.ttl,
              m: [variant],
            },
            KEY,
            (key, text) => createHmac("sha256", key).update(text).digest(),
          ),
        }
      : {}),
    ...extra,
  });
};
const bot = (n) => ({
  name: `Club Bot${n > 1 ? ` ${n}` : ""}`,
  level: "club",
  cpu: true,
});

// `people` on a pitch, the host first, and their match started. In a game of turns the
// first is side A and the second B; a side with nobody is the computer's.
function begin({
  variant,
  game,
  people,
  lanes = 0,
  opts = {},
  options,
  seed = 5,
}) {
  const h = pitch({ variant, game, options });
  for (const n of people) assert.equal(enter(h, n, variant).t, "joined");
  const seats = lanes ? [...LANES].slice(0, lanes) : ["A", "B"];
  const player = (n) =>
    n ? { name: n, key: id(n) } : { name: "Club Bot", level: "club" };
  const team = (i) => ({
    name: people[i] ?? "Club Bot",
    players: [player(people[i])],
  });
  const made = {
    mode: "match",
    seed,
    start: START,
    first: "A",
    raising: "hand",
    ...(variant ? { variant } : {}),
    ...(game ? { game } : {}),
    ...(people[1] ? {} : { cpu: "B" }),
    teams: { A: team(0), B: team(1) },
    ...(lanes
      ? {
          variantOptions: {
            players: seats.map((_, i) =>
              people[i] ? player(people[i]) : bot(i + 1 - people.length),
            ),
          },
        }
      : {}),
    ...opts,
  };
  maker.call("new", made);
  const { snap, hash } = maker.call("snapshotWithHash");
  const players = Object.fromEntries(
    seats.map((s, i) => [
      s,
      [
        people[i]
          ? { id: id(people[i]) }
          : { id: `cpu:${i}`, ...bot(i + 1 - people.length) },
      ],
    ]),
  );
  h.send(
    people[0],
    start(h.state.doc.v, 1, {
      doc: {
        ...h.state.doc.value,
        teams: {
          A: people.filter((_, i) => i % 2 === 0).map(id),
          B: people.filter((_, i) => i % 2 === 1).map(id),
        },
        started: true,
        n: 1,
        match: { players },
      },
      h: hash,
      snap,
      meta: { v: 1, engine: SERVES, setup: { seed }, players },
    }),
  );
  return {
    h,
    snap,
    at: h.now,
    got: h.box(people[0]),
    start: h.box(people[0]).find((f) => f.re === "start"),
  };
}

// ---------- phones ----------
let sent = 0;
class Phone {
  constructor(h, name, { late = 60 } = {}) {
    Object.assign(this, { h, name, late, me: id(name), q: [], up: [] });
    this.e = engine();
    this.own = this.refused = this.changed = 0;
    this.why = [];
    this.next = 0;
  }
  // the match as a `match` or a joined frame has it
  open(m) {
    this.race = Boolean(m.lanes);
    this.side = Object.entries(m.meta.players).find(([, l]) =>
      l.some((p) => p.id === this.me),
    )?.[0];
    this.go = m.at + 3000;
    this.seq = m.seq;
    this.over = m.over;
    this.e.call("restore", { snap: m.snap });
    this.e.call(
      "setControl",
      this.race
        ? { served: true, me: this.me }
        : {
            sides: this.side ? [this.side] : [],
            togo: this.side ? [this.side] : [],
            cpu: false,
          },
    );
    this.hand = null;
  }
  collect(now) {
    for (const f of this.h.take(this.name))
      this.q.push({ at: now + this.late, f });
  }
  say(now, a) {
    this.own++;
    const msg = { t: "act", id: `${this.name}-${++sent}`, n: 1, a };
    if (!this.race) msg.seq = this.seq + 1;
    this.up.push({ at: now + this.late, msg });
    this.waits = msg.id;
  }
  hear(f) {
    if (f.t === "act") {
      assert.equal(f.seq, this.seq + 1, `${this.name} missed an action`);
      this.seq = f.seq;
      this.over ||= f.over;
      if (this.race) {
        if (f.lane) {
          const { a, lane, state, last, landing, nextAt, events } = f;
          const r = this.e.call("take", {
            a,
            lane,
            state,
            last,
            landing,
            nextAt,
            events,
          });
          assert.equal(r.ok, true, r.why);
          if (lane === this.side && r.changed) this.changed++;
        } else this.e.call("take", { a: f.a });
        return;
      }
      this.e.call("finish");
      const r = this.e.call("apply", f.a);
      assert.notEqual(r.ok, false, JSON.stringify(r));
      // (its own of the opening throw, still on its way, is in its game already)
      if (!this.waits) this.same(f.h);
    } else if (f.t === "ok" && f.re === "act") {
      if (this.waits === f.id) this.waits = null;
      if (this.race) return;
      this.seq = f.seq;
      this.over ||= this.e.call("need").kind === "over";
      this.same(f.h);
    } else if (f.t === "refused") {
      this.refused++;
      this.why.push(f.because ?? f.why);
      this.waits = null;
      this.hand = null;
      if (f.state)
        this.e.call("take", { lane: f.lane, state: f.state, reset: true });
    } else if (f.t === "error") assert.fail(JSON.stringify(f));
  }
  same(hash) {
    assert.equal(this.e.call("hash").hash, hash, `${this.name} at ${this.seq}`);
  }
  turn(now) {
    while (this.q[0]?.at <= now) this.hear(this.q.shift().f);
    if (this.over || this.waits || !this.side) return;
    if (this.race) return this.run(now);
    const need = this.e.call("need");
    if (need.kind === "togo" && need.reveal?.includes(this.side)) {
      const a = this.shown;
      this.e.call("apply", a);
      return this.say(now, a);
    }
    if (need.cpu || need.side !== this.side || now < this.next) return;
    this.next = now + 1500;
    if (now > this.quits)
      return this.make(now, { type: "resign", side: this.side, now: true });
    if (need.kind === "raise") return this.make(now, { type: "raise" });
    if (need.kind === "punish")
      return this.make(now, { type: "punish", ...need.cursor });
    if (need.kind === "variant")
      return this.make(
        now,
        need.variant.phase === "place"
          ? {
              type: "variant",
              act: "place",
              kubb: need.variant.place.kubb,
              frame: need.variant.frame,
              ...need.variant.place.at,
            }
          : { type: "variant", act: "choose", bat: "last" },
      );
    for (const arm of arms(this.e.call("view").dial)) {
      const { action } = this.e.call("frame", { dt: 1 / 60, arm });
      if (!action) continue;
      this.e.call("finish");
      return this.say(now, action);
    }
    // a sealed baton is held, not sent: its seal goes first, and the baton once both are in
    if (this.e.call("need").blind?.held) {
      this.e.call("finish");
      const sealed = this.e.call("togoSeal", { salt: "5a".repeat(16) });
      this.shown = sealed.reveal;
      return this.say(now, sealed.action);
    }
    assert.fail(`${this.name} could not throw (${need.kind})`);
  }
  make(now, a) {
    const r = this.e.call("apply", a);
    assert.notEqual(
      r.ok,
      false,
      JSON.stringify([a, r, this.e.call("need").variant]),
    );
    this.say(now, a);
  }
  run(now) {
    const t = now - this.go;
    let arm;
    if (t > 0 && !this.idle) {
      this.hand ??= arms(this.e.call("view").dial);
      arm = this.hand.shift();
      if (!this.hand.length) this.hand = null;
    }
    const out = this.e.call("frame", { dt: 1 / 20, now: t, arm });
    for (const a of out.actions ?? []) {
      assert.equal(a.lane, this.side, "an app sends its own throws alone");
      this.hand = null;
      this.own++;
      this.up.push({
        at: now + this.late,
        msg: { t: "act", id: `${this.name}-${++sent}`, n: 1, a },
      });
    }
  }
}

// The whole of it on one clock, `ms` a step, until `stop(now)` or the end.
function play({ h, phones, ms = 33, most = 700_000, stop = () => false }) {
  const from = h.now;
  const m = () => h.state.match;
  for (const p of phones) {
    h.take(p.name);
    p.open({ ...m(), snap: m().snap });
  }
  while (h.now - from < most) {
    h.now += ms;
    for (const p of phones)
      while (p.up[0]?.at <= h.now) h.send(p.name, p.up.shift().msg);
    if (h.alarm !== null && h.alarm <= h.now) h.tick();
    for (const p of phones) {
      p.collect(h.now);
      p.turn(h.now);
    }
    if (stop(h.now - from)) return;
    if (m().over && phones.every((p) => p.over && !p.q.length && !p.up.length))
      return;
  }
  assert.fail("it never ended");
}
const failures = (h) => h.notes.filter((n) => n.what === "game-error");
const ends = (h, phones) => {
  assert.deepEqual(failures(h), []);
  assert.equal(h.state.match.over, true);
  assert.equal(h.state.game, null, "its engine is given back");
  assert.deepEqual(
    h.notes.filter((n) => n.what !== "act"),
    [],
  );
  const keep = h.pushes.filter((p) => p.topic === "keep");
  assert.equal(keep.length, 1);
  for (const p of phones) {
    assert.deepEqual(p.why, []);
    p.same(h.state.match.h);
  }
};

for (const variant of [undefined, "baseball", "power"])
  test(`${variant ?? "Kubb"}: a person and the server's computer, to the end`, () => {
    const g = begin({ variant, people: ["anna"] });
    assert.equal(g.start?.served, true, JSON.stringify(g.got));
    const phones = [new Phone(g.h, "anna")];
    // (a person who never misses makes a very long game of Baseball: they give it up)
    if (variant === "baseball") phones[0].quits = g.h.now + 200_000;
    play({ ...g, phones, ms: 100 });
    ends(g.h, phones);
    const acts = g.h.state.match.acts;
    assert.ok(acts.some((a) => a.srv) && acts.some((a) => !a.srv));
  });

test("two people and one who watches, through sleeps: every hash is the server's", () => {
  const g = begin({ people: ["anna", "bert"], opts: { maxTurns: 6 } });
  const w = enter(g.h, "wanda", undefined, { role: "observer" });
  assert.equal(w.match.served, true);
  const phones = ["anna", "bert", "wanda"].map((n) => new Phone(g.h, n));
  let slept = 0;
  play({
    ...g,
    phones,
    ms: 100,
    stop: (t) => {
      if (t > (slept + 1) * 9000) {
        slept++;
        g.h.wake();
      }
      return false;
    },
  });
  assert.ok(slept > 1);
  ends(g.h, phones);
});

test("Kubb 99: one game on the server, two phones far apart and two computers", () => {
  const people = ["anna", "bert"];
  const g = begin({ variant: "speed", game: "many", people, lanes: 4 });
  assert.equal(g.start?.served, true, JSON.stringify(g.got));
  const phones = people.map(
    (n, i) => new Phone(g.h, n, { late: [40, 400][i] }),
  );
  let slept = false;
  play({
    ...g,
    phones,
    ms: 50,
    stop: (t) => {
      if (!slept && t > 60_000) {
        slept = true;
        g.h.wake();
      }
      return false;
    },
  });
  ends(g.h, phones);
  const own = phones.reduce((n, p) => n + p.own, 0);
  assert.ok(own > 100, `${own} throws of their own`);
});

test("King race: a person and the server's computer", () => {
  const g = begin({ variant: "speed", people: ["anna"], lanes: 0 });
  const phones = [new Phone(g.h, "anna")];
  play({ ...g, phones });
  ends(g.h, phones);
});

// ---------- what is refused ----------
const answer = (h, conn, msg) => {
  h.take(conn);
  h.send(conn, { t: "act", n: 1, ...msg });
  return h.take(conn).findLast((f) => f.id === msg.id || f.t === "error");
};

test("a throw not its sender's, forged, out of turn or the server's own is refused", () => {
  const g = begin({ people: ["anna", "bert"] });
  const { h } = g;
  const anna = new Phone(h, "anna");
  anna.open(h.state.match);
  anna.turn((h.now += 1000));
  const real = anna.up[0].msg;
  const before = h.state.match.h;
  const no = (conn, over, why) => {
    const f = answer(h, conn, { ...real, ...over });
    assert.equal(f.t, "refused", JSON.stringify(f));
    assert.equal(f.why, why, JSON.stringify(f));
    assert.equal(h.state.match.h, before);
    assert.equal(h.state.match.seq, 0);
  };
  no("bert", { id: "b-1" }, "sender");
  no("anna", { id: "a-1", seq: 2 }, "seq");
  no("anna", { id: "a-2", n: 2 }, "match");
  const forged = structuredClone(real.a);
  forged.launch.speed *= 3;
  const f = answer(h, "anna", { ...real, id: "a-3", a: forged });
  assert.equal(f.t, "refused");
  assert.ok(f.because, "the engine says why");
  assert.equal(h.state.match.h, before);
  assert.equal(answer(h, "anna", { ...real, id: "srv-1-1" }).t, "error");
  const ok = answer(h, "anna", real);
  assert.equal(ok.t, "ok");
  assert.equal(ok.h, h.state.match.h);
  assert.notEqual(ok.h, before);
  // sent again (its answer was lost): taken once
  assert.equal(answer(h, "anna", real).dup, true);
  assert.equal(h.state.match.seq, 1);
  // nobody may say a match is over but the server
  h.send("anna", { t: "end", n: 1, why: "done" });
  assert.equal(h.state.match.over, false);
});

test("a host just back throws for a side only while that side has nobody here", () => {
  const { h } = begin({ people: ["anna", "bert"], opts: { first: "B" } });
  const bert = new Phone(h, "bert");
  bert.open(h.state.match);
  bert.turn((h.now += 1000));
  const real = bert.up[0].msg;
  h.close("anna");
  enter(h, "anna");
  assert.equal(h.state.host, id("anna"));
  const f = answer(h, "anna", { ...real, id: "a-1" });
  assert.deepEqual([f.t, f.why], ["refused", "sender"], "bert is here");
  h.close("bert");
  assert.equal(answer(h, "anna", { ...real, id: "a-2" }).t, "ok");
});

test("nobody throws for the server's computer", () => {
  const { h } = begin({ people: ["anna"], opts: { first: "B" } });
  const e = engine();
  e.call("restore", { snap: h.state.match.snap });
  e.call("setControl", { sides: [], cpu: true });
  const a = e.call("cpuPlay", { most: 1 }).steps[0].a;
  const f = answer(h, "anna", { id: "a-1", seq: 1, a });
  assert.deepEqual([f.t, f.why], ["refused", "computer"]);
  h.tick(h.alarm - h.now);
  const [r] = h.state.match.acts;
  assert.equal(r.srv, true);
  assert.deepEqual(r.a, a, "the throw it was going to make");
});

test("a start that is not a match's start is refused, and the lobby stays", () => {
  const { h, snap } = begin({ people: ["anna", "bert"] });
  h.send("anna", { t: "act", id: "a-1", n: 1, seq: 1, a: { type: "resign" } });
  assert.equal(h.state.match.over, true);
  const v = h.state.match;
  h.take("anna");
  h.send(
    "anna",
    start(h.state.doc.v, 2, {
      doc: { ...h.state.doc.value, started: true, n: 2 },
      h: v.h,
      snap: v.snap,
      meta: v.meta,
    }),
  );
  const f = h.take("anna").at(-1);
  assert.deepEqual([f.t, f.code], ["error", "bad-message"]);
  assert.equal(h.state.match.n, 1);
  assert.ok(snap);
});

test("an app on an older engine plays as before: the pitch relays", () => {
  const h = pitch();
  for (const n of ["anna", "bert"]) enter(h, n);
  h.take("anna");
  h.send(
    "anna",
    start(h.state.doc.v, 1, { meta: { engine: "4.1.8", setup: { seed: 1 } } }),
  );
  const ok = h.take("anna").find((f) => f.re === "start");
  assert.equal(ok.served, undefined);
  assert.equal(h.state.game, null);
  assert.equal(h.alarm === null || h.alarm > h.now + 5000, true);
});

test("Kubb 99: a player gone too long is out, and the race goes on", () => {
  const g = begin({
    variant: "speed",
    game: "many",
    people: ["anna", "bert"],
    lanes: 3,
  });
  const { h } = g;
  const anna = new Phone(h, "anna");
  anna.idle = true;
  h.close("bert");
  play({
    ...g,
    phones: [anna],
    ms: 100,
    stop: () =>
      h.state.match.acts.some((r) => r.lane === "B" && r.a.act === "leave"),
  });
  assert.ok(h.now - g.at >= h.state.opts.limits.laneAwayMs);
  assert.equal(h.state.match.over, false);
  assert.deepEqual(failures(h), []);
});

test("Kubb 99: a kubb due as the last person leaves lands first, and one replay is kept", () => {
  const { h, at } = begin({
    variant: "speed",
    game: "many",
    people: ["anna"],
    lanes: 2,
  });
  // on to a moment one is due in anna's lane (the server waits a little with it, for a throw
  // still on its way), and the computer has thrown since: nothing is left to wait for
  const due = () => {
    maker.call("restore", { snap: h.state.match.snap });
    const { A, B } = maker.call("need").variant.lanes;
    const t = A.next?.[0]?.at;
    return t <= Math.min(B.clock, h.now - at - 3000) ? t : null;
  };
  for (h.now = h.alarm; due() === null; h.now = h.alarm) h.tick();
  const { seq } = h.state.match;
  const ok = answer(h, "anna", {
    id: "a-1",
    a: { type: "resign", side: "A", t: due() },
  });
  assert.equal(ok.t, "ok", JSON.stringify(ok));
  const { acts, over, h: hash } = h.state.match;
  assert.equal(over, true);
  assert.deepEqual(
    acts.slice(seq).map((r) => [r.a.act, r.over, r.srv]),
    [
      ["land", false, true],
      ["leave", true, undefined],
    ],
  );
  assert.equal(ok.h, hash);
  assert.deepEqual(failures(h), []);
  const keeps = h.pushes.filter((x) => x.topic === "keep");
  assert.equal(keeps.length, 1);
  assert.equal(h.state.game, null);
});

test("an engine that fails: the match waits at its head and goes on from it", () => {
  let broken = false;
  const real = servedGames();
  const games = {
    carries: real.carries,
    open(v) {
      const e = real.open(v);
      return {
        get lost() {
          return e.lost;
        },
        call(m, a) {
          if (broken) throw new Error("boom");
          return e.call(m, a);
        },
        close: () => e.close(),
      };
    },
  };
  const g = begin({
    people: ["anna"],
    opts: { first: "B" },
    options: { games },
  });
  const { h } = g;
  broken = true;
  h.tick(h.alarm - h.now);
  assert.equal(h.state.match.seq, 0);
  assert.equal(failures(h).length, 1);
  assert.ok(h.alarm >= h.now + 4000, "asked again later, not at once");
  broken = false;
  h.tick(h.alarm - h.now);
  assert.equal(h.state.match.seq, 1);
});

test("many pitches, two engines: each goes on where it was", () => {
  const games = servedGames(2);
  const all = [1, 2, 3, 4].map((seed) =>
    begin({
      people: ["anna"],
      seed,
      opts: { cpu: "both", maxTurns: 4 },
      options: { games },
    }),
  );
  const alone = [1, 2, 3, 4].map((seed) =>
    begin({ people: ["anna"], seed, opts: { cpu: "both", maxTurns: 4 } }),
  );
  const on = ({ h }) => !h.state.match.over;
  for (let i = 0; i < 400 && all.some(on); i++)
    for (const g of all.filter(on)) g.h.tick(g.h.alarm - g.h.now);
  for (const g of alone)
    for (let i = 0; i < 400 && on(g); i++) g.h.tick(g.h.alarm - g.h.now);
  all.forEach((g, i) => {
    assert.deepEqual(failures(g.h), []);
    assert.equal(g.h.state.match.over, true);
    assert.equal(g.h.state.match.h, alone[i].h.state.match.h);
  });
});

test("a side that never comes back: the other claims the match, and not a moment sooner", () => {
  const { h } = begin({
    variant: "power",
    people: ["anna", "bert"],
    options: { cardKey: KEY },
  });
  const waits = h.state.match.turn.side;
  const [gone, here] = waits === "A" ? ["anna", "bert"] : ["bert", "anna"];
  h.close(gone);
  const claim = (n) =>
    answer(h, here, {
      id: `claim-${n}`,
      seq: h.state.match.seq + 1,
      claim: true,
      a: { type: "resign", side: waits, now: true },
    });
  assert.deepEqual([claim(1).why, h.state.match.over], ["sender", false]);
  h.now += h.state.opts.limits.claimAfterMs;
  const ok = claim(2);
  assert.equal(ok.t, "ok", JSON.stringify(ok));
  assert.equal(h.state.match.over, true);
  assert.equal(h.state.match.acts.at(-1).m, id(gone));
});

test("the opening throw, sealed: both at once, each on a slow phone", () => {
  const g = begin({
    people: ["anna", "bert"],
    opts: { first: undefined, togo: true, togoBlind: true, maxTurns: 2 },
  });
  const phones = ["anna", "bert"].map((n) => new Phone(g.h, n, { late: 400 }));
  play({ ...g, phones, ms: 100 });
  ends(g.h, phones);
  const kinds = g.h.state.match.acts.map((r) => r.a.type);
  assert.deepEqual(kinds.slice(0, 4), [
    "togoCommit",
    "togoCommit",
    "togoReveal",
    "togoReveal",
  ]);
});
