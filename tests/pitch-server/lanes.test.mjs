// A race of lanes (PROTOCOL.md section 5b, server 54): the pitch puts a lane's action
// where it arrives and checks only that lane's own count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Harness, act, id, start } from "./harness.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.mjs";
import { LIMITS, step } from "../../backend/pitch-server/core.mjs";

const KEY = "test-card-key-not-a-secret";
const mac = (key, text) => createHmac("sha256", key).update(text).digest();
const acct = (name) => name.repeat(16).slice(0, 16);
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

// `variant` null: a Kubb pitch
function pitch({ variant = "speed", ...options } = {}) {
  const h = new Harness({ options: { cardKey: KEY, ...options } });
  const record = { ...RECORD, ...(variant ? { variant } : {}) };
  h.apply(step(h.state, { type: "record", record, now: h.now }).effects);
  return h;
}
// joined on the connection named as the player is; `lanes: undefined` for an older page
function enter(h, name, extra = {}, dt = 0) {
  const card = signCard(
    {
      acct: acct(name),
      name: "Brave Birch",
      king: "snow",
      iat: Math.floor(h.now / 1000),
      exp: Math.floor(h.now / 1000) + CARD.ttl,
      m: ["speed"],
    },
    KEY,
    mac,
  );
  return h.join(
    name,
    name,
    { rev: 3, variant: "speed", card, lanes: 1, ...extra },
    { dt },
  );
}
const header = (A, B) => ({
  players: {
    A: A.map((x) => ({ id: id(x) })),
    B: B.map((x) => ({ id: id(x) })),
  },
});
const begin = (h, host, lanes, match, n = 1) => {
  h.send(
    host,
    start(h.state.doc.v, n, {
      doc: { ...h.state.doc.value, started: true, n, match },
      ...(lanes ? { lanes } : {}),
    }),
  );
  return h.take(host).find((f) => f.re === "start");
};
const lane = (L, k, extra = {}) => ({
  t: "act",
  id: `${L}-${k}`,
  n: 1,
  lane: L,
  k,
  a: { type: "throw", lane: L, seq: k - 1 },
  ...extra,
});
const close = (seq, extra = {}) =>
  act(seq, { id: "close", a: { act: "close" }, over: true, ...extra });
const end = (seq, extra = {}) => ({
  t: "end",
  id: "end",
  n: 1,
  seq,
  h: "h-end",
  snap: "snap-end",
  ...extra,
});
const answer = (h, conn, msg, opts) => {
  h.take(conn);
  h.send(conn, msg, opts);
  return h.take(conn).at(-1);
};
const LANES = { A: id("anna"), B: id("bert") };
// anna hosts and races bert
function race(options) {
  const h = pitch(options);
  enter(h, "anna");
  enter(h, "bert");
  const ok = begin(h, "anna", LANES, header(["anna"], ["bert"]));
  assert.deepEqual(ok.lanes, LANES);
  return h;
}

test("the pitch says it knows the rule, to a page of a mode that does", () => {
  const h = pitch();
  assert.equal(enter(h, "anna").limits.lanes, LIMITS.lanesMax);
  assert.equal("lanes" in enter(h, "bert", { lanes: undefined }).limits, false);
  const k = pitch({ variant: null });
  const j = k.join("a", "anna", { rev: 3, lanes: 1 });
  assert.equal("lanes" in j.limits, false);
});

test("two throws at once are both taken, each where it arrived", () => {
  const h = race();
  const relayed = h.take("bert").find((f) => f.t === "start");
  assert.deepEqual(relayed.lanes, LANES);
  const a = answer(h, "anna", lane("A", 1));
  const b = answer(h, "bert", lane("B", 1));
  // each made before the other's came: today's rule refused the second
  assert.deepEqual([a.t, a.seq, a.lane, a.k], ["ok", 1, "A", 1]);
  assert.deepEqual([b.t, b.seq, b.lane, b.k], ["ok", 2, "B", 1]);
  // a few on their way together
  h.send("bert", lane("B", 2));
  h.send("bert", lane("B", 3));
  h.send("anna", lane("A", 2));
  const got = h.take("anna").filter((f) => f.t === "act");
  assert.deepEqual(
    got.map((f) => [f.seq, f.lane, f.k, f.m, "h" in f, "snap" in f]),
    [
      [2, "B", 1, id("bert"), false, false],
      [3, "B", 2, id("bert"), false, false],
      [4, "B", 3, id("bert"), false, false],
    ],
  );
  assert.deepEqual(h.state.match.k, { A: 2, B: 3 });
  // nobody has a snapshot of what the pitch put in order
  assert.deepEqual([h.state.match.h, h.state.match.snap], [null, null]);
});

test("a race starts once everyone in it is connected", () => {
  const h = pitch();
  enter(h, "anna");
  enter(h, "bert");
  h.close("bert");
  const match = header(["anna"], ["bert"]);
  const doc = { ...h.state.doc.value, started: true, n: 1, match };
  const go = () => start(h.state.doc.v, 1, { doc, lanes: LANES });
  const no = answer(h, "anna", go());
  assert.deepEqual([no.t, no.code, no.re], ["error", "away", "start"]);
  assert.deepEqual(no.away, [id("bert")]);
  assert.equal(h.state.match, null);
  assert.equal(h.state.doc.value.started ?? false, false);
  // back: the same start is taken
  enter(h, "bert");
  assert.equal(answer(h, "anna", go()).re, "start");
  assert.equal(h.state.match.n, 1);
  // a computer in the other lane is never away
  const c = pitch();
  enter(c, "anna");
  const bot = {
    players: { A: [{ id: id("anna") }], B: [{ id: "cpu:1", cpu: true }] },
  };
  assert.equal(begin(c, "anna", { A: id("anna"), B: null }, bot).t, "ok");
});

test("a lane's own order is held, and its action sent again is the same one", () => {
  const h = race();
  h.send("anna", lane("A", 1));
  const gap = answer(h, "anna", lane("A", 3));
  assert.deepEqual(gap, {
    t: "refused",
    id: "A-3",
    n: 1,
    lane: "A",
    k: 3,
    why: "lane",
    head: { n: 1, seq: 1, h: null, over: false, k: { A: 1, B: 0 } },
  });
  assert.equal(answer(h, "anna", lane("A", 1, { id: "other" })).why, "lane");
  const again = answer(h, "anna", lane("A", 1));
  assert.deepEqual(
    [again.t, again.dup, again.seq, again.lane, again.k],
    ["ok", true, 1, "A", 1],
  );
  assert.equal(h.state.match.acts.length, 1);
});

test("a person's lane is theirs alone, a computer's the host's of the moment", () => {
  const h = pitch();
  enter(h, "anna");
  enter(h, "bert");
  begin(
    h,
    "anna",
    { A: id("anna"), B: id("bert"), C: null },
    header(["anna"], ["bert"]),
  );
  assert.equal(answer(h, "anna", lane("B", 1)).why, "sender");
  assert.equal(answer(h, "bert", lane("A", 1)).why, "sender");
  assert.equal(answer(h, "bert", lane("C", 1)).why, "sender");
  assert.equal(answer(h, "anna", lane("D", 1)).why, "sender");
  assert.equal(answer(h, "anna", lane("toString", 1)).why, "sender");
  assert.equal(answer(h, "anna", lane("C", 1)).t, "ok");
  // the lanes nobody else could use up are as they were
  assert.deepEqual(h.state.match.k, { A: 0, B: 0, C: 1 });
  // the host goes, and the other throws for the computer; not for the one away
  h.close("anna");
  h.tick(LIMITS.hostGraceMs + 1);
  assert.equal(h.state.host, id("bert"));
  assert.equal(answer(h, "bert", lane("C", 1, { id: "x" })).why, "lane");
  assert.equal(answer(h, "bert", lane("C", 2)).t, "ok");
  assert.equal(answer(h, "bert", lane("A", 1)).why, "sender");
});

test("the close is held to the race's order, and nothing follows it", () => {
  const h = race();
  h.send("anna", lane("A", 1));
  h.send("bert", lane("B", 1));
  const late = answer(h, "anna", close(2));
  assert.deepEqual([late.why, late.head.seq], ["seq", 2]);
  assert.equal(
    answer(h, "anna", close(3, { over: false })).code,
    "bad-message",
  );
  assert.equal(h.state.match.over, false);
  assert.equal(answer(h, "anna", close(3)).seq, 3);
  assert.deepEqual([h.state.match.h, h.state.match.snap], ["h3", "snap-1-3"]);
  const after = answer(h, "bert", lane("B", 2));
  assert.deepEqual([after.why, after.head.over], ["over", true]);
});

test("the close is the host's, or one who was host during the race", () => {
  const h = race();
  h.send("anna", lane("A", 1));
  const no = answer(h, "bert", close(2));
  assert.deepEqual([no.t, no.why], ["refused", "sender"]);
  assert.equal(h.state.match.over, false);
  // the host passes on: bert's now, and anna's sent before she went still counts
  h.close("anna");
  h.tick(LIMITS.hostGraceMs + 1);
  assert.equal(h.state.host, id("bert"));
  enter(h, "anna");
  assert.equal(answer(h, "anna", close(2)).t, "ok");
  assert.equal(h.state.match.over, true);
  const b = race();
  b.send("anna", lane("A", 1));
  b.close("anna");
  b.tick(LIMITS.hostGraceMs + 1);
  assert.equal(answer(b, "bert", close(2)).t, "ok");
});

test("a race every lane finished ends with the hash one racer gives", () => {
  const h = race();
  assert.equal(answer(h, "anna", end(0)).why, "seq");
  h.send("anna", lane("A", 1));
  h.send("bert", lane("B", 1));
  assert.equal(answer(h, "anna", end(1)).why, "seq");
  assert.equal(answer(h, "anna", end(2, { n: 2 })).why, "match");
  assert.equal(answer(h, "anna", end(2, { snap: "" })).code, "bad-message");
  h.take("bert");
  const ok = answer(h, "anna", end(2));
  assert.deepEqual([ok.t, ok.re, ok.seq, ok.dup], ["ok", "end", 2, undefined]);
  const told = h.take("bert").at(-1);
  assert.deepEqual(told, {
    t: "end",
    m: id("anna"),
    n: 1,
    seq: 2,
    h: "h-end",
    s: ok.s,
    ts: ok.ts,
  });
  // the other saw it too; one that made a different race is told so
  assert.equal(answer(h, "bert", end(2, { id: "e2" })).dup, true);
  const other = answer(h, "bert", end(2, { id: "e3", h: "else" }));
  assert.deepEqual([other.why, other.head.h], ["over", "h-end"]);
  assert.equal(answer(h, "bert", lane("B", 2)).why, "over");
});

test("the api gets the start, the last action and the replay, and no more", () => {
  const h = race();
  h.pushes.length = 0;
  h.send("anna", lane("A", 1), { dt: 10 });
  h.send("bert", lane("B", 1), { dt: 10 });
  assert.deepEqual(h.pushes, []);
  h.send("bert", end(2), { dt: 10 });
  assert.deepEqual(
    h.pushes.map((p) => p.k),
    ["act:1:2", "keep:1"],
  );
  const [last, keep] = h.pushes.map((p) => p.body);
  assert.deepEqual(
    [last.seq, last.h, last.snap, last.over, last.variant, last.a.lane],
    [2, "h-end", "snap-end", true, "speed", "B"],
  );
  assert.deepEqual(
    keep.log.map((e) => [e.a.lane, e.h, typeof e.ts]),
    [
      ["A", undefined, "number"],
      ["B", "h-end", "number"],
    ],
  );
});

test("what an action says inside is its own lane's too", () => {
  const h = race();
  const said = (conn, L, a) => answer(h, conn, lane(L, 1, { a })).why;
  assert.equal(said("bert", "B", { type: "resign", side: "A" }), "sender");
  assert.equal(said("bert", "B", { type: "throw", lane: "A" }), "sender");
  assert.equal(said("bert", "B", { type: "throw" }), "sender");
  // the close is the whole race's
  const over = { type: "variant", act: "close", lane: "B" };
  assert.equal(said("bert", "B", over), "sender");
  assert.equal(said("bert", "B", { type: "resign", side: "B" }), undefined);
  assert.equal(h.state.match.acts.length, 1);
});

test("one page that does not know the rule, and the race is played by the old one", () => {
  const old = (setUp) => {
    const h = pitch();
    enter(h, "anna");
    setUp(h);
    const ok = begin(h, "anna", LANES, header(["anna"], ["bert"]));
    assert.equal("lanes" in ok, false);
    assert.equal("lanes" in h.state.match, false);
    return h;
  };
  const h = old((h) => enter(h, "bert", { lanes: undefined }));
  assert.equal("lanes" in h.take("bert").find((f) => f.t === "start"), false);
  assert.equal(answer(h, "anna", act(1)).seq, 1);
  assert.equal(answer(h, "bert", act(1, { id: "b1" })).why, "seq");
  assert.deepEqual(answer(h, "anna", lane("A", 1)).why, "seq");
  assert.equal(answer(h, "anna", end(1)).why, "match");
  // someone watching on an older page
  old((h) => {
    enter(h, "bert");
    enter(h, "olga", { role: "observer", lanes: undefined });
  });
});

test("an older page is kept out until the race has ended", () => {
  const h = race();
  h.send("anna", lane("A", 1));
  const no = enter(h, "olga", { role: "observer", lanes: undefined });
  assert.deepEqual([no.code, no.why], ["update", "lanes"]);
  assert.ok(no.message.length > 10);
  h.close("bert");
  assert.equal(enter(h, "bert", { lanes: undefined }).code, "update");
  assert.equal(enter(h, "bert").t, "joined");
  h.send("anna", end(1));
  assert.equal(
    enter(h, "olga", { role: "observer", lanes: undefined }).t,
    "joined",
  );
});

test("a race taken up again, by a page and by a pitch that slept", () => {
  const h = race();
  h.send("anna", lane("A", 1), { dt: 5 });
  h.send("bert", lane("B", 1), { dt: 5 });
  // bert's second is taken, and its `ok` lost with the socket
  h.send("bert", lane("B", 2), { dt: 5 });
  h.close("bert");
  h.take("bert");
  h.wake();
  assert.deepEqual(h.state.match.k, { A: 1, B: 2 });
  assert.deepEqual(h.state.match.lanes, LANES);
  const back = enter(h, "bert", { n: 1, seq: 1 });
  assert.equal(back.match.full, false);
  assert.deepEqual(back.match.k, { A: 1, B: 2 });
  assert.deepEqual(
    back.match.acts.map((f) => [f.seq, f.id, f.lane, f.k]),
    [
      [2, "B-1", "B", 1],
      [3, "B-2", "B", 2],
    ],
  );
  assert.equal(answer(h, "bert", lane("B", 2)).dup, true);
  assert.equal(answer(h, "bert", lane("B", 3)).seq, 4);

  // the whole race, to a page with none of it
  h.close("bert");
  const whole = enter(h, "bert");
  assert.deepEqual(
    [whole.match.full, whole.match.h, whole.match.snap, whole.match.log],
    [true, null, null, 1],
  );
  const log = h.take("bert").find((f) => f.t === "log");
  assert.deepEqual(log.start.lanes, LANES);
  assert.deepEqual(
    log.acts.map((e) => [e.seq, e.lane, e.k, "h" in e]),
    [
      [1, "A", 1, false],
      [2, "B", 1, false],
      [3, "B", 2, false],
      [4, "B", 3, false],
    ],
  );

  // ended, and asleep again: the last action says so
  h.send("anna", end(4));
  h.wake();
  assert.deepEqual(
    [h.state.match.over, h.state.match.h, h.state.match.snap],
    [true, "h-end", "snap-end"],
  );
  assert.equal(h.state.match.acts.length, 4);
  assert.deepEqual(
    [h.state.match.acts[3].h, h.state.match.acts[3].over],
    ["h-end", true],
  );
});

test("lanes' actions have a budget of their own", () => {
  const h = race({ limits: { laneActsBurst: 3, laneActsPerMinute: 60 } });
  for (const k of [1, 2, 3])
    assert.equal(answer(h, "anna", lane("A", k)).t, "ok");
  assert.equal(answer(h, "anna", lane("A", 4)).why, "full");
  assert.equal(h.state.budget.acts, null);
  assert.equal(answer(h, "anna", lane("A", 4), { dt: 1000 }).seq, 4);
});

test("`lanes` that is not lanes is refused, and starts nothing", () => {
  const h = pitch();
  enter(h, "anna");
  const many = Object.fromEntries(
    Array.from({ length: LIMITS.lanesMax + 1 }, (_, i) => [`L${i}`, null]),
  );
  for (const lanes of [
    ["A"],
    {},
    { "a b": null },
    { A: 7 },
    { A: "x" },
    many,
  ]) {
    h.send(
      "anna",
      start(h.state.doc.v, 1, {
        doc: h.state.doc.value,
        lanes,
      }),
    );
    assert.equal(h.take("anna").at(-1).code, "bad-message");
  }
  assert.equal(h.state.match, null);
});

// The same Kubb match, with and without every new field: each frame, record and push the
// same, byte for byte. (The recorded exchanges in conformance/ hold it to what it was.)
test("nothing of it reaches a Kubb pitch", () => {
  const play = (on) => {
    const h = pitch({ variant: null });
    const said = [];
    const run = h.apply.bind(h);
    h.apply = (effects, o) => {
      said.push(JSON.stringify(effects));
      return run(effects, o);
    };
    const j = on ? { lanes: 1 } : {};
    const keys = { a: "k".repeat(32), b: "m".repeat(32) };
    h.join("a", "anna", { rev: 3, ...j });
    h.join("b", "bert", { rev: 2, ...j });
    h.send(
      "a",
      start(h.state.doc.v, 1, {
        doc: { ...h.state.doc.value, match: header(["anna"], ["bert"]) },
        ...(on ? { lanes: 7 } : {}),
      }),
    );
    const l = on ? { lane: "A", k: 1 } : {};
    h.send("a", act(1, l), { dt: 20 });
    h.send("b", act(1, { id: "late", ...l }), { dt: 20 });
    h.send("b", act(2, l), { dt: 20 });
    h.close("b", { dt: 20 });
    h.join("b2", "bert", { rev: 2, n: 1, seq: 1, ...j });
    h.send("a", { t: "resync" });
    h.wake({ dt: 20 });
    h.send("a", act(3, { over: true, ...l }), { dt: 20 });
    // a member's key is drawn at random
    let text = said.join("\n");
    let i = 0;
    for (const m of ["anna", "bert"])
      text = text.replaceAll(h.keys.get(id(m)), Object.values(keys)[i++]);
    assert.ok(h.pushes.some((p) => p.k === "keep:1"));
    return text;
  };
  assert.equal(play(true), play(false));
  const h = pitch({ variant: null });
  h.join("a", "anna", { rev: 3, lanes: 1 });
  h.send("a", end(1));
  assert.deepEqual(h.last("a"), {
    t: "error",
    code: "bad-message",
    message: 'Unknown message "end".',
    re: "end",
    id: "end",
  });
});

// Eight lanes at random: sockets that drop with an answer on its way, a pitch that sleeps,
// everything unanswered sent again. Every throw once, each lane in order, and every page
// with the pitch's log.
test("eight racers, dropped sockets and a sleeping pitch lose nothing", () => {
  let s = 7;
  // (the generator's low bits repeat, so its high ones)
  const rnd = (n) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >>> 8) % n;
  for (let round = 0; round < 25; round++) {
    const names = ["ada", "bo", "cy", "di", "ed"];
    const h = pitch();
    for (const x of names) enter(h, x);
    const lanes = { F: null, G: null, H: null };
    names.forEach((x, i) => (lanes["ABCDE"[i]] = id(x)));
    begin(h, "ada", lanes, header(names.slice(0, 3), names.slice(3)));
    for (const x of names) h.take(x);
    const page = Object.fromEntries(
      names.map((x) => [
        x,
        { on: true, k: {}, out: [], log: new Map(), seq: 0 },
      ]),
    );
    const hear = (x) => {
      const p = page[x];
      for (const f of h.take(x)) {
        assert.notEqual(f.t, "refused", JSON.stringify(f));
        if (f.t === "act") p.log.set(f.seq, f.id);
        if (f.t === "ok" && f.re === "act") {
          p.log.set(f.seq, f.id);
          p.out = p.out.filter((m) => m.id !== f.id);
        }
      }
      while (p.log.has(p.seq + 1)) p.seq++;
    };
    for (let i = 0; i < 160; i++) {
      const x = names[rnd(names.length)];
      const p = page[x];
      const dice = rnd(20);
      if (dice === 0) h.wake({ dt: 3 });
      else if (dice === 1 && p.on) {
        h.close(x);
        h.take(x); // what was on its way is lost
        p.on = false;
      } else if (!p.on) {
        const j = enter(h, x, { n: 1, seq: p.seq }, 20_000);
        assert.equal(j.match.full, false);
        for (const f of j.match.acts) {
          p.log.set(f.seq, f.id);
          p.out = p.out.filter((m) => m.id !== f.id);
        }
        p.on = true;
        for (const m of p.out) h.send(x, m);
      } else {
        const mine = Object.keys(lanes).filter(
          (L) => lanes[L] === id(x) || (!lanes[L] && h.state.host === id(x)),
        );
        const L = mine[rnd(mine.length)];
        // a computer's next is read from the pitch; a person's is their own page's
        const k = (lanes[L] ? (p.k[L] ?? 0) : h.state.match.k[L]) + 1;
        const m = lane(L, k);
        p.k[L] = k;
        if (lanes[L]) p.out.push(m);
        h.send(x, m, { dt: 200 });
      }
      if (rnd(3) === 0) for (const y of names) if (page[y].on) hear(y);
    }
    for (const x of names) if (page[x].on) hear(x);
    const acts = h.state.match.acts;
    assert.deepEqual(
      acts.map((r) => r.seq),
      acts.map((_, i) => i + 1),
    );
    for (const L of Object.keys(lanes)) {
      const ks = acts.filter((r) => r.lane === L).map((r) => r.k);
      assert.deepEqual(
        ks,
        ks.map((_, i) => i + 1),
      );
    }
    for (const x of names)
      if (page[x].on)
        assert.deepEqual(
          [...page[x].log].sort((a, b) => a[0] - b[0]).map(([, i]) => i),
          acts.map((r) => r.id),
        );
  }
});
