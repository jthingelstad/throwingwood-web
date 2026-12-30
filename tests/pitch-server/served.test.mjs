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
import { verifyMatch } from "../../backend/reels/verify.ts";
import { bundleLua, servedEngine } from "../../tools/lua-bundle.mjs";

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
  speed: [
    "variant:speed:2",
    "variant:speed:2:many:pitch",
    "variant:speed:2:many:pitch:12",
    "variant:speed:2:kingrace:pitch:12",
  ],
};
const KEY = "test-card-key-not-a-secret";
const LANES = "ABCDEFGHIJKL";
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
// first is side A, the second B, the third A again; a side with nobody is the computer's.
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
  const side = (i) =>
    people[i] && !lanes ? people.filter((_, k) => k % 2 === i) : [people[i]];
  const team = (i) => ({
    name: people.length > 2 ? `Team ${i + 1}` : (people[i] ?? "Club Bot"),
    players: side(i).map(player),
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
      people[i] && !lanes
        ? side(i).map((n) => ({ id: id(n) }))
        : [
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
    this.togo = m.togo ?? null;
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
    if (f.t === "togo") {
      assert.equal("a" in f, false);
      this.togo = f;
      return;
    }
    if (f.t === "ok" && f.held) {
      assert.equal(f.seq, undefined);
      this.waits = null;
      this.held = true;
      return;
    }
    if (f.t === "act") {
      if (this.waits === f.id) this.waits = null;
      this.held = false;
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
    if (!this.mine(need)) return;
    if (need.together) {
      // the swing starts by itself, once a round
      if (this.held || this.asleep || !this.togo?.at) return;
      if (this.togo.round !== need.round || now < this.togo.at + 1500) return;
    }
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
  // on a team the one whose throw it is throws, and its first player does the rest
  mine(need) {
    const team = this.h.state.match.meta.players[this.side];
    if (team.length < 2) return true;
    const who = need.setup?.thrower?.key ?? team[0].id;
    return who === this.me;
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

test("King race: a player who gives up in the count has given up", () => {
  const people = ["anna", "bert"];
  const g = begin({ variant: "speed", people, lanes: 2 });
  const { h } = g;
  h.take("bert");
  h.send("bert", {
    t: "act",
    id: "b-1",
    n: 1,
    a: { type: "resign", side: "B" },
  });
  assert.deepEqual(
    h.take("bert").filter((f) => f.t === "refused"),
    [],
  );
  // (closed once GO and the wait for a throw on its way are past)
  const until = h.now + 10_000;
  for (; !h.state.match.over && h.now < until; h.now += 100)
    if (h.alarm !== null && h.alarm <= h.now) h.tick();
  assert.equal(h.state.match.over, true);
  assert.deepEqual(failures(h), []);
  assert.equal(h.pushes.filter((x) => x.topic === "keep").length, 1);
});

for (const game of ["many", "kingrace"])
  test(`${game}: a throw before GO is refused, and one after it is taken`, () => {
    const people = ["anna", "bert"];
    const g = begin({ variant: "speed", game, people, lanes: 2 });
    const { h } = g;
    const bert = new Phone(h, "bert");
    bert.open(h.state.match);
    // a throw as its app makes it, had it not waited for GO
    let msg;
    for (let now = bert.go + 50; !msg; now += 50) {
      bert.run(now);
      msg = bert.up.shift()?.msg;
    }
    const before = h.state.match.h;
    h.now = bert.go - 1;
    const no = answer(h, "bert", msg);
    assert.equal(no.t, "refused", JSON.stringify(no));
    assert.deepEqual([no.why, no.because], ["engine", "before GO"]);
    assert.equal(no.lane, "B");
    assert.equal(JSON.parse(no.state).rec.batons, 0);
    assert.equal(h.state.match.seq, 0);
    assert.equal(h.state.match.h, before);
    // its app puts the lane back, and may throw it again
    const { lane, state } = no;
    assert.equal(bert.e.call("take", { lane, state, reset: true }).ok, true);
    h.now = bert.go + 2000;
    assert.equal(answer(h, "bert", { ...msg, id: "b-2" }).t, "ok");
    assert.deepEqual(failures(h), []);
  });

// (whole races of twelve take minutes of engines here: 2026-12-27 both ran to their end)
for (const game of ["many", "kingrace"])
  test(`${game}: twelve people on one pitch all throw at once`, () => {
    const people = Array.from({ length: 12 }, (_, i) => `pal${i}`);
    const g = begin({ variant: "speed", game, people, lanes: 12 });
    assert.equal(g.start?.served, true, JSON.stringify(g.got));
    const phones = people.map(
      (n, i) => new Phone(g.h, n, { late: 40 + 30 * i }),
    );
    play({ ...g, phones, ms: 100, stop: (t) => t > 15_000 });
    const { acts } = g.h.state.match;
    const threw = new Set(
      acts.filter((r) => r.a.type === "throw").map((r) => r.m),
    );
    assert.equal(threw.size, 12);
    assert.equal(g.h.state.match.over, false);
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

test("Kubb 99: a player back after their time is out, before any timer rings", () => {
  const { h } = begin({
    variant: "speed",
    game: "many",
    people: ["anna", "bert", "cleo"],
    lanes: 3,
  });
  h.now += 5100;
  h.close("bert");
  h.now += h.state.opts.limits.laneAwayMs + 250;
  h.now -= 10_000; // (enter's own)
  enter(h, "bert", "speed");
  assert.deepEqual(
    h.state.match.acts.filter((r) => r.lane === "B").map((r) => r.a.act),
    ["leave"],
  );
});

test("Kubb 99: two gone are out 30 seconds after each went, through a sleep", () => {
  const g = begin({
    variant: "speed",
    game: "many",
    people: ["anna", "bert", "cleo"],
    lanes: 3,
  });
  const { h } = g;
  const anna = new Phone(h, "anna");
  anna.idle = true;
  const out = {};
  const went = {};
  const leaves = (n) => {
    h.send(n, { t: "leave" });
    went[n] = h.now;
  };
  leaves("cleo");
  play({
    ...g,
    phones: [anna],
    ms: 100,
    stop: (t) => {
      if (t >= 20_000 && !went.bert) {
        leaves("bert");
        h.wake();
      }
      for (const r of h.state.match.acts)
        if (r.a.act === "leave") out[r.lane] ??= h.now;
      return Boolean(out.B);
    },
  });
  const away = h.state.opts.limits.laneAwayMs;
  assert.ok(Math.abs(out.C - went.cleo - away) <= 200, JSON.stringify(out));
  assert.ok(Math.abs(out.B - went.bert - away) <= 200, JSON.stringify(out));
  assert.deepEqual(failures(h), []);
});

test("Kubb 99: only bots left, their rest is played at once and still checks", async () => {
  const people = ["anna", "bert"];
  const g = begin({ variant: "speed", game: "many", people, lanes: 5 });
  const { h, at, snap } = g;
  const phones = people.map((n) => new Phone(h, n));
  const m = () => h.state.match;
  let gone = null;
  let most = 0;
  let had = 0;
  let slept = false;
  play({
    ...g,
    phones,
    ms: 50,
    stop: (t) => {
      const lately = m().acts.length - had;
      had = m().acts.length;
      if (gone !== null) most = Math.max(most, lately);
      if (gone === null && t > 20_000) {
        gone = h.now;
        for (const p of phones) p.make(h.now, { type: "resign", side: p.side });
      }
      // (a pitch that sleeps meanwhile goes on with it)
      if (!slept && gone !== null && h.now > gone + 3500) {
        slept = true;
        h.wake();
      }
      return false;
    },
  });
  ends(h, phones);
  const left = m().acts.findLastIndex((r) => !r.srv);
  const rest = m().acts.slice(left + 1);
  assert.ok(rest.length > 40, `${rest.length} of the bots' own`);
  // seconds, not the minutes the race still had
  const took = h.now - gone;
  assert.ok(took > 3000 && took < 30_000, `${took} ms`);
  assert.ok(rest.at(-1).a.t > took + 60_000, `${rest.at(-1).a.t} ms of race`);
  assert.ok(most <= 17, `${most} actions at once`);
  const keep = h.pushes.find((x) => x.topic === "keep").body;
  const out = await verifyMatch({
    replay: {
      engine: SERVES,
      start: snap,
      h0: keep.h0,
      log: keep.log,
      snap: m().snap,
    },
    started: at,
    carried: () => ({
      engine: SERVES,
      sources: bundleLua(servedEngine().dir),
    }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.mode.seats.A.ownClock, undefined);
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

// ---------- the throw to go, both sides at once ----------
const TOGETHER = { first: undefined, togo: true, togoTogether: true };
const kinds = (h) =>
  h.state.match.acts.map((r) => `${r.a.type}${r.srv ? " srv" : ""}`);
const run = (h, ms) => {
  for (const to = h.now + ms; h.now < to;) {
    h.now += 100;
    if (h.alarm !== null && h.alarm <= h.now) h.tick();
  }
};

// (Power opens with no throw to go, and a race with its own count)
for (const variant of [undefined, "baseball"])
  test(`${variant ?? "Kubb"}: the throw to go, one count for both, to the end`, () => {
    const g = begin({
      variant,
      people: ["anna", "bert"],
      opts: { ...TOGETHER, maxTurns: variant ? undefined : 2 },
    });
    assert.equal(g.start?.served, true, JSON.stringify(g.got));
    const phones = ["anna", "bert"].map(
      (n, i) => new Phone(g.h, n, { late: 60 + 400 * i }),
    );
    if (variant) phones[0].quits = g.h.now + 60_000;
    play({ ...g, phones, ms: 100 });
    ends(g.h, phones);
    assert.deepEqual(kinds(g.h).slice(0, 2), ["togo", "togo"]);
  });

test("the throw to go: nobody sees the first baton before the second, through a sleep", () => {
  const { h } = begin({ people: ["anna", "bert"], opts: TOGETHER });
  const M = h.state.match;
  const [anna, bert] = ["anna", "bert"].map((n) => new Phone(h, n));
  const go = h.box("bert").findLast((f) => f.t === "togo");
  assert.deepEqual([go.round, go.at, go.held], [1, h.now + 5000, []]);
  for (const p of [anna, bert]) p.open({ ...M, togo: go });
  h.now = go.at + 1600;
  const snap = M.snap;
  anna.turn(h.now);
  const first = anna.up.shift().msg;
  h.take("bert");
  assert.equal(answer(h, "anna", first).held, true);
  assert.equal(answer(h, "anna", first).dup, true, "sent again");
  assert.equal(h.state.match.seq, 0);
  assert.equal(h.state.match.snap, snap);
  const told = JSON.stringify(h.take("bert"));
  assert.ok(told.includes('"held":["A"]') && !told.includes("launch"), told);
  h.send("bert", { t: "resync" });
  assert.ok(!JSON.stringify(h.take("bert")).includes("launch"));
  // a throw of the other side's that is refused shows nothing of it, and moves nothing
  const { at } = h.state.match.togo;
  const wrong = { type: "togoMiss", side: "B", round: 2 };
  h.send("bert", { t: "act", id: "wrong-1", n: M.n, seq: 1, a: wrong });
  const no = h.take("bert");
  assert.equal(no.at(-1).t, "refused", JSON.stringify(no));
  assert.ok(!JSON.stringify(no).includes("launch"));
  assert.ok(!h.take("anna").some((f) => f.t === "act"));
  assert.deepEqual(
    [h.state.match.seq, h.state.match.togo.at, h.state.match.togo.held.length],
    [0, at, 1],
  );
  // the pitch sleeps with the baton in its hand
  h.wake();
  const other = bert.turn(h.now) ?? bert.up.shift().msg;
  h.take("anna");
  h.take("bert");
  h.send("bert", other);
  assert.deepEqual(kinds(h), ["togo", "togo"]);
  for (const p of [anna, bert]) {
    p.waits = null;
    const acts = h.take(p.name).filter((f) => f.t === "act");
    assert.deepEqual(
      acts.map((f) => f.seq),
      [1, 2],
      "its own comes back to each",
    );
    p.open({ ...h.state.match, snap });
    p.seq = 0;
    for (const f of acts) p.hear(f);
  }
});

test("the throw to go: a resignation that waits for its turn shows nobody the baton in hand", () => {
  const { h } = begin({ people: ["anna", "bert"], opts: TOGETHER });
  const M = () => h.state.match;
  const send = (name, id, a) => {
    h.send(name, { t: "act", id, n: M().n, seq: M().seq + 1, a });
    return h.take(name).at(-1);
  };
  h.now = M().togo.at + 1000;
  const { at } = M().togo;
  const miss = (side) => ({ type: "togoMiss", side, round: 1 });
  assert.equal(send("anna", "anna-miss-1", miss("A")).held, true);
  h.take("bert");
  const ok = send("anna", "anna-resign", { type: "resign", side: "A" });
  assert.deepEqual([ok.t, ok.seq, ok.h], ["ok", 1, M().h]);
  assert.deepEqual(kinds(h), ["resign"]);
  assert.ok(!JSON.stringify(h.take("bert")).includes("togoMiss"));
  assert.deepEqual([M().togo.at, M().togo.held.length], [at, 1]);
  // through a sleep, and then both, after it
  h.wake();
  send("bert", "bert-miss-1", miss("B"));
  assert.deepEqual(kinds(h), ["resign", "togoMiss", "togoMiss"]);
  const e = appEngine();
  e.call("restore", { snap: M().snap });
  assert.equal(e.call("hash").hash, M().h);
  e.close();
  assert.equal(M().togo.round, 2);
});

test("the throw to go: a baton that comes once its time is over misses, before any timer rings", () => {
  const { h } = begin({ people: ["anna", "bert"], opts: TOGETHER });
  h.now = h.state.match.togo.at + 1600;
  const [a, b] = ["anna", "bert"].map((n) => {
    const p = new Phone(h, n);
    p.open(h.state.match);
    p.turn(h.now);
    return p.up.shift().msg;
  });
  h.send("anna", a);
  h.now = h.alarm + 250;
  h.take("bert");
  h.send("bert", b);
  assert.deepEqual(kinds(h).slice(0, 2), ["togo", "togoMiss srv"]);
});

test("the throw to go: a silent side misses, two silent ones end it at the third round", () => {
  const one = begin({ people: ["anna", "bert"], opts: TOGETHER });
  const phones = ["anna", "bert"].map((n) => new Phone(one.h, n));
  phones[1].asleep = true;
  play({
    ...one,
    phones,
    ms: 100,
    stop: () => one.h.state.match.seq >= 2,
  });
  assert.deepEqual(kinds(one.h), ["togo", "togoMiss srv"]);
  assert.equal(
    JSON.parse(one.h.state.match.snap).save.game.attacker,
    "A",
    "who threw goes first",
  );

  const { h } = begin({ people: ["anna", "bert"], opts: TOGETHER });
  run(h, 60_000);
  assert.deepEqual(kinds(h), Array(6).fill("togoMiss srv"));
  assert.equal(h.state.match.togo, null);
  assert.deepEqual(failures(h), []);
});

test("the throw to go: the count waits for a side that is away, and not for ever", () => {
  const { h } = begin({ people: ["anna", "bert"], opts: TOGETHER });
  h.now += 3000;
  h.close("bert");
  assert.equal(h.state.match.togo.at, null, "stopped before the swings");
  run(h, 10_000);
  assert.equal(h.state.match.togo.at, null);
  enter(h, "bert");
  assert.equal(h.state.match.togo.at, h.now + 3000);
  h.close("bert");
  run(h, 34_000);
  assert.ok(h.state.match.togo.at, "30 s is long enough");
  run(h, 12_000);
  assert.deepEqual(kinds(h).slice(0, 2), ["togoMiss srv", "togoMiss srv"]);
  // with nobody here nothing is counted
  h.close("anna");
  const { seq } = h.state.match;
  run(h, 120_000);
  assert.equal(h.state.match.seq, seq);
});

test("Power Kubb: teams of two and of six, every throw its own player's", () => {
  for (const n of [4, 12]) {
    const people = Array.from({ length: n }, (_, i) => `pal${i}`);
    const g = begin({ variant: "power", people });
    assert.equal(g.start?.served, true, JSON.stringify(g.got));
    const phones = people.map((name) => new Phone(g.h, name));
    phones[0].quits = g.h.now + 300_000;
    play({ ...g, phones, ms: 100 });
    ends(g.h, phones);
    const threw = new Set(
      g.h.state.match.acts.filter((r) => r.a.type === "throw").map((r) => r.m),
    );
    // the match was won before two of side B had a turn: all of A threw, in turn
    assert.equal(g.h.state.match.over, true);
    for (let i = 0; i < n; i += 2)
      assert.ok(threw.has(phones[i].id ?? `pal${i}-member-id`), `pal${i}`);
    assert.ok(threw.size >= Math.min(n, 10), `${threw.size}`);
  }
});
