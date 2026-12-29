// Kubb 99 on a shared pitch (PROTOCOL.md section 4e "A game in lanes", 5b): the pitch keeps
// its game, takes only clients that play it, seats eight by lane, and puts out who is away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start } from "./harness.mjs";
import { LIMITS, step } from "../../backend/pitch-server/core.ts";
import {
  laneGame,
  modeGame,
  playsLanes,
  sidesIn,
  snapFacts,
} from "../../backend/pitch-server/variants.ts";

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
  variant: "speed",
};
const FEATURES = ["variant:speed:2", "variant:speed:2:many:pitch"];
const NAMES = ["anna", "bert", "cleo", "dora", "emil", "finn", "gina", "hugo"];
const LANES = "ABCDEFGH";

function pitch(game = "many") {
  const h = new Harness();
  const record = { ...RECORD, ...(game ? { game } : {}) };
  h.apply(step(h.state, { type: "record", record, now: h.now }).effects);
  return h;
}
const enter = (h, name, { features = FEATURES, ...extra } = {}) => {
  h.now += 10_000; // joins are counted by the minute
  return h.join(name, name, {
    rev: 3,
    variant: "speed",
    lanes: 1,
    moves: 1,
    me: { name, features },
    ...extra,
  });
};
const botName = (word, n) => `${word} Bot${n > 1 ? ` ${n}` : ""}`;
// `people` in the race, in order; computers in the rest, named as the engine names them
function race(people, h = pitch()) {
  const ok = begin(people, h);
  assert.equal(ok?.t, "ok", JSON.stringify(ok));
  for (const n of people) h.take(n);
  return h;
}
// the pitch's answer to its START. `word`: the computers' level; `rename(players)`
function begin(people, h = pitch(), { word = "Club", rename } = {}) {
  for (const n of people) assert.equal(enter(h, n).t, "joined");
  const lanes = {};
  const players = {};
  [...LANES].forEach((L, i) => {
    lanes[L] = people[i] ? id(people[i]) : null;
    players[L] = people[i]
      ? [{ id: id(people[i]) }]
      : [
          {
            id: `cpu:${i}`,
            name: botName(word, i + 1 - people.length),
            level: word.toLowerCase(),
            cpu: true,
          },
        ];
  });
  rename?.(players);
  const teams = {
    A: people.filter((_, i) => i % 2 === 0).map(id),
    B: people.filter((_, i) => i % 2 === 1).map(id),
  };
  h.send(
    people[0],
    start(h.state.doc.v, 1, {
      doc: {
        ...h.state.doc.value,
        teams,
        started: true,
        n: 1,
        match: { players },
      },
      lanes,
      meta: { v: 1, engine: "4.1", setup: { seed: 1 }, players },
    }),
  );
  return h.take(people[0]).find((f) => f.re === "start");
}
const thrown = (L, k, a = { type: "throw", lane: L, seq: k - 1 }) => ({
  t: "act",
  id: `${L}-${k}`,
  n: 1,
  lane: L,
  k,
  a,
});
const leave = (L, k, t = 0) =>
  thrown(L, k, { type: "variant", act: "leave", lane: L, t });
const answer = (h, conn, msg) => {
  h.take(conn);
  h.send(conn, msg);
  return h.take(conn).at(-1);
};

test("which games are played in lanes, and who plays them", () => {
  assert.deepEqual(laneGame("speed", "many"), { most: 12, seats: 6 });
  assert.deepEqual(laneGame("speed", "kingrace"), {
    most: 12,
    seats: 6,
    two: true,
  });
  assert.equal(laneGame("power", "many"), null);
  assert.equal(modeGame("speed"), "kingrace");
  assert.equal(modeGame("baseball"), null);
  assert.equal(playsLanes(FEATURES, "speed", "many"), true);
  assert.equal(playsLanes(["variant:speed:2"], "speed", "many"), false);
  assert.equal(
    playsLanes(["variant:speed:2:many:pitch:12"], "speed", "many"),
    true,
  );
  assert.equal(playsLanes(undefined, "speed", "kingrace"), true);
  assert.deepEqual(sidesIn({ L: [], A: [], M: [], x: [] }), ["A", "B", "L"]);
});

test("one person starts it against seven computers, at each level", () => {
  for (const word of ["Beginner", "Club", "Pro"]) {
    const ok = begin(["anna"], pitch(), {
      word,
      rename: (p) => assert.equal(p.H[0].name, `${word} Bot 7`),
    });
    assert.equal(ok?.t, "ok", `${word}: ${JSON.stringify(ok)}`);
  }
  // no race has an eighth, and a computer's name is never a person's
  const eight = (p) => (p.H[0].name = "Beginner Bot 8");
  const posing = (p) => (p.A[0].name = "Beginner Bot 7");
  for (const rename of [eight, posing]) {
    const no = begin(["anna"], pitch(), { word: "Beginner", rename });
    assert.deepEqual([no?.t, no?.code], ["error", "bad-name"]);
  }
});

test("a client that cannot play it on a pitch is told to update, a watcher too", () => {
  const h = pitch();
  for (const role of ["player", "observer"]) {
    const no = enter(h, "olga", { role, features: ["variant:speed:2"] });
    assert.deepEqual([no.t, no.code, no.why], ["error", "update", "variant"]);
  }
  assert.equal(enter(h, "anna").t, "joined");
  assert.equal(h.state.doc.value.game, "many");
  // King Race asks for nothing new
  const k = pitch(null);
  assert.equal(enter(k, "olga", { features: ["variant:speed:2"] }).t, "joined");
  assert.equal("game" in k.state.doc.value, false);
});

test("a pitch keeps the game it was made for", () => {
  for (const [game, other] of [
    ["many", "kingrace"],
    ["many", undefined],
    [null, "many"],
  ]) {
    const h = pitch(game);
    enter(h, "anna");
    const doc = { ...h.state.doc.value };
    if (other) doc.game = other;
    else delete doc.game;
    const no = answer(h, "anna", {
      t: "set",
      id: "d1",
      base: h.state.doc.v,
      doc,
    });
    assert.equal(no.t, "error", `${game} to ${other}`);
    assert.equal(no.code, "fixed");
  }
});

test("a move names its game, and leaves behind who cannot play it", () => {
  const h = pitch(null);
  enter(h, "anna");
  enter(h, "bert");
  enter(h, "cleo", { features: ["variant:speed:2"] });
  for (const n of ["anna", "bert", "cleo"]) h.take(n);
  const to = "k7m2qx4p";
  h.send("anna", { t: "move", id: "m1", to, variant: "speed", game: "many" });
  assert.equal(h.take("anna").at(-1).t, "ok");
  const got = h.take("bert").find((f) => f.t === "move");
  assert.deepEqual(got, {
    t: "move",
    m: id("anna"),
    to,
    variant: "speed",
    game: "many",
  });
  const left = h.take("cleo").find((f) => f.t === "move");
  assert.ok(!left || left.to === null, JSON.stringify(left));
});

test("eight racers at a real pace: every throw is taken, each in its lane", () => {
  const h = race(NAMES);
  assert.deepEqual(Object.keys(h.state.match.seats), [...LANES]);
  // five minutes, a baton every 4 s in each lane
  let taken = 0;
  for (let k = 1; k <= 75; k++)
    NAMES.forEach((n, i) => {
      h.now += 500;
      const r = answer(h, n, thrown(LANES[i], k));
      assert.equal(r.t, "ok", `${n} ${k}: ${JSON.stringify(r)}`);
      taken++;
    });
  assert.equal(h.state.match.seq, taken);
  // nobody throws in another's lane
  assert.equal(answer(h, "hugo", thrown("C", 76)).why, "sender");
});

test("the host throws for the computers, and the next host does once it is gone", () => {
  const h = race(["anna", "bert", "cleo"]);
  assert.equal(answer(h, "anna", thrown("D", 1)).t, "ok");
  assert.equal(answer(h, "bert", thrown("D", 2)).why, "sender");
  h.close("anna");
  h.tick(LIMITS.hostGraceMs + 1000);
  const next = h.state.host === id("bert") ? "bert" : "cleo";
  assert.equal(h.state.host, id(next));
  assert.equal(answer(h, next, thrown("D", 2)).t, "ok");
});

test("a player away for 30 seconds is out, on the host's word and no sooner", () => {
  const h = race(["anna", "bert", "cleo"]);
  // here: the host may not
  assert.equal(answer(h, "anna", leave("B", 1)).why, "not-away");
  h.close("bert");
  h.now += LIMITS.laneAwayMs - 1;
  assert.equal(answer(h, "anna", leave("B", 1)).why, "not-away");
  h.now += 1;
  // only the leave, only of that lane, only the host's
  assert.equal(answer(h, "anna", thrown("B", 1)).why, "sender");
  assert.equal(
    answer(h, "anna", { ...leave("B", 1), lane: "C" }).why,
    "sender",
  );
  assert.equal(answer(h, "cleo", leave("B", 1)).why, "sender");
  assert.equal(answer(h, "anna", leave("B", 1)).t, "ok");
  assert.equal(h.take("cleo").find((f) => f.t === "act").a.act, "leave");
});

test("back within the 30 seconds, the lane is theirs still", () => {
  const h = race(["anna", "bert"]);
  h.close("bert");
  h.now += 20_000;
  assert.equal(enter(h, "bert").t, "joined");
  h.now += 20_000;
  assert.equal(answer(h, "anna", leave("B", 1)).why, "not-away");
  assert.equal(answer(h, "bert", thrown("B", 1)).t, "ok");
});

test("one who left the pitch is out after as long; the host's own lane goes to the next host's word", () => {
  const h = race(["anna", "bert", "cleo"]);
  h.send("cleo", { t: "leave" });
  assert.equal(answer(h, "anna", leave("C", 1)).why, "not-away");
  h.now += LIMITS.laneAwayMs;
  assert.equal(answer(h, "anna", leave("C", 1)).t, "ok");
  h.close("anna");
  h.tick(LIMITS.hostGraceMs + 1);
  assert.equal(h.state.host, id("bert"));
  assert.equal(answer(h, "bert", leave("A", 1)).why, "not-away");
  h.now += LIMITS.laneAwayMs;
  assert.equal(answer(h, "bert", leave("A", 1)).t, "ok");
});

test("each who leaves is out after their own 30 seconds, whoever leaves after them", () => {
  const h = race(["anna", "bert", "cleo"]);
  h.send("cleo", { t: "leave" });
  h.now += 20_000;
  h.send("bert", { t: "leave" });
  h.now += LIMITS.laneAwayMs - 20_000;
  assert.equal(answer(h, "anna", leave("C", 1)).t, "ok");
  assert.equal(answer(h, "anna", leave("B", 1)).why, "not-away");
  h.now += 20_000;
  assert.equal(answer(h, "anna", leave("B", 1)).t, "ok");
});

test("in a King Race the pitch only relays nobody puts a racer out", () => {
  const h = pitch(null);
  for (const n of ["anna", "bert"]) enter(h, n);
  h.send(
    "anna",
    start(h.state.doc.v, 1, {
      doc: {
        ...h.state.doc.value,
        teams: { A: [id("anna")], B: [id("bert")] },
        started: true,
        n: 1,
        match: {
          players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] },
        },
      },
      lanes: { A: id("anna"), B: id("bert") },
    }),
  );
  h.close("bert");
  h.now += 10 * LIMITS.laneAwayMs;
  assert.equal(answer(h, "anna", leave("B", 1)).why, "sender");
});

test("any lane may win, and the api is told every seat", () => {
  const h = race(["anna", "bert", "cleo"]);
  h.pushes.length = 0;
  answer(h, "cleo", thrown("C", 1));
  const game = { phase: "over", winner: "C", how: "last" };
  const r = answer(h, "anna", {
    t: "end",
    id: "end",
    n: 1,
    seq: 1,
    h: "h-end",
    snap: JSON.stringify({ race: game }),
  });
  assert.equal(r.t, "ok", JSON.stringify(r));
  const [last, keep] = h.pushes.map((p) => p.body);
  assert.equal(snapFacts(last.snap).winner, "C");
  // a snapshot of a mode that is no race has no such winner
  assert.equal(snapFacts(JSON.stringify({ save: { game } })).winner, null);
  assert.ok(keep.log.length === 1, JSON.stringify(keep).slice(0, 300));
});
