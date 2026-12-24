// Who sends what in a running match (backend/pitch-server/senders.mjs, PROTOCOL.md
// section 5 "Who sent it"): the seats are START's, a resignation is its own side's, a
// race's action is its own lane's, and the log says who sent each action.
import assert from "node:assert/strict";
import { test } from "node:test";
import { keptReplay } from "../../backend/pitch-server/core.mjs";
import {
  AWAY_SLACK_MS,
  BY,
  maySend,
} from "../../backend/pitch-server/senders.mjs";
import { Harness, act, id, start } from "./harness.mjs";

const A = "phone-a";
const B = "phone-b";
const person = (name) => ({ id: id(name) });
const throwing = (side) =>
  JSON.stringify({ save: { game: { attacker: side, phase: "batons" } } });
const header = (a, b) => ({
  teams: { A: [], B: [] },
  started: true,
  n: 1,
  match: { n: 1, players: { A: a, B: b } },
});

// a hosts and plays side A, b side B, unless `seats` says otherwise
function playing(seats = [[person(A)], [person(B)]], { before } = {}) {
  const h = new Harness();
  before?.(h);
  h.join("a", A);
  h.join("b", B);
  h.send(
    h.state.host === id(A) ? "a" : "tv",
    start(h.state.doc.v, 1, { doc: header(...seats), snap: throwing("A") }),
  );
  for (const c of ["tv", "a", "b"]) h.take(c);
  return h;
}
const answer = (h, conn, msg, opts) => {
  h.take(conn);
  h.send(conn, msg, opts);
  const f = h.take(conn).findLast((x) => x.t !== "act");
  return f.why ?? f.code ?? f.t;
};
const resign = (seq, side, extra = {}) =>
  act(seq, {
    a: { type: "resign", ...(side ? { side } : {}) },
    snap: throwing("A"),
    ...extra,
  });
const log = (h) => h.state.match.acts.map((r) => r.by);

test("a resignation is taken from a person of that side and nobody else", () => {
  for (const [conn, side, said] of [
    ["a", "A", "ok"],
    ["b", "B", "ok"],
    ["a", "B", "sender"],
    ["b", "A", "sender"],
    ["a", "", "sender"],
  ])
    assert.equal(
      answer(playing(), conn, act(1, { a: { type: "resign", side } })),
      said,
      `${conn} ${side}`,
    );
  // nor a host standing in, with that side away
  const h = playing();
  h.close("b");
  assert.equal(answer(h, "a", resign(1, "B")), "sender");
});

test("a resignation that names no side is the throwing side's", () => {
  const h = playing();
  assert.equal(answer(h, "b", resign(1)), "sender");
  assert.equal(answer(h, "a", act(1, { snap: throwing("B") })), "ok");
  assert.equal(answer(h, "a", resign(2)), "sender");
  assert.equal(answer(h, "b", resign(2)), "ok");
});

test("one person on both sides resigns for either, and a teammate for the team", () => {
  for (const side of ["A", "B", null]) {
    const h = playing([[person(A)], [person(A)]]);
    assert.equal(answer(h, "a", resign(1, side)), "ok");
    assert.equal(log(h)[0] & (BY.A + BY.B), BY.A + BY.B);
  }
  const h = playing([[person(A)], [person("gone"), person(B)]]);
  assert.equal(answer(h, "b", resign(1, "B")), "ok");
});

test("a match against the computer: a person resigns, and never the computer", () => {
  const seats = [[person(A)], [{ id: "cpu:1", cpu: true }]];
  assert.equal(answer(playing(seats), "a", resign(1, "A")), "ok");
  assert.equal(answer(playing(seats), "a", resign(1, "B")), "sender");
});

test("a match whose header names nobody is played as before", () => {
  const h = new Harness();
  h.join("a", A);
  h.join("b", B);
  h.send("a", start(0));
  assert.equal(answer(h, "b", resign(1, "A")), "ok");
  assert.deepEqual(log(h), [undefined]);
});

test("the players stay as START named them while a match runs", () => {
  const h = playing();
  const set = (match, more = {}) =>
    answer(h, "a", {
      t: "set",
      id: "w",
      base: h.state.doc.v,
      doc: { ...h.state.doc.value, match, ...more },
    });
  const { match } = h.state.doc.value;
  const to = (players) => ({ ...match, players });
  for (const players of [
    { A: [person(A)], B: [{ id: "cpu:1", cpu: true }] },
    { A: [person(A)], B: [] },
    { A: [person(A)] },
    { A: [person(B)], B: [person(A)] },
    { A: [person(A)], B: [person(B), person("new")] },
    { A: [person(A)], B: [person(B)], C: [person("new")] },
    undefined,
    null,
  ])
    assert.equal(set(to(players)), "playing", JSON.stringify(players));
  // the same people, whatever else is written of them
  assert.equal(
    set(to({ A: [person(A)], B: [{ ...person(B), level: "club" }] })),
    "ok",
  );
  // everyone back to the lobby, as every client writes it
  assert.equal(set(null, { started: false }), "ok");
  assert.equal(set(to({ A: [person(A)], B: [] })), "playing");
  // and the next match has its own
  h.send(
    "a",
    start(h.state.doc.v, 2, {
      doc: { ...header([person(B)], [person(A)]), n: 2 },
    }),
  );
  assert.deepEqual(h.state.match.seats, { A: [id(B)], B: [id(A)] });
});

test("a finished match leaves the lobby free", () => {
  const h = playing();
  h.send("a", resign(1, "A", { over: true }));
  const doc = header([person(A)], []);
  assert.equal(
    answer(h, "a", { t: "set", id: "w", base: h.state.doc.v, doc }),
    "ok",
  );
});

test("the log says who sent each action, and the keep carries it", () => {
  const h = playing();
  const later = AWAY_SLACK_MS + 1;
  h.now += later * 10;
  h.send("a", act(1), { dt: later });
  h.send("b", act(2), { dt: later });
  h.send("a", act(3, { over: true }), { dt: later });
  const by = [BY.A + BY.HOST, BY.B, BY.A + BY.HOST];
  assert.deepEqual(log(h), by);
  // never to the players: the frames are as they were
  for (const c of ["a", "b"])
    for (const f of h.take(c)) assert.equal("by" in f, false);
  const { body } = h.pushes.find((p) => p.topic === "keep");
  assert.deepEqual(
    body.log.map((x) => x.by),
    by,
  );
});

test("a side is away while none of its people is there, and just after", () => {
  const h = playing();
  const min = 60_000;
  const away = () => {
    const seq = h.state.match.seq + 1;
    assert.equal(answer(h, "a", act(seq)), "ok");
    return Boolean(log(h).at(-1) & BY.AWAY_B);
  };
  h.now += min;
  away();
  h.now += min;
  assert.equal(away(), false);
  h.close("b", { dt: min });
  assert.equal(away(), true);
  // it comes back while a throw for it is on its way
  h.join("b2", B, {}, { dt: min });
  h.now += 200;
  assert.equal(away(), true);
  h.now += min;
  away();
  h.now += min;
  assert.equal(away(), false);
});

test("a stand-in's actions sent again once its own line is back count as made then", () => {
  const h = playing();
  const min = 60_000;
  h.now += min;
  h.close("b");
  h.send("a", act(1), { dt: min });
  // the host's line drops with throws not sent; the other comes back first
  h.close("a", { dt: 5000 });
  h.join("b2", B, {}, { dt: 1000 });
  h.now += min;
  h.join("a2", A);
  for (const seq of [2, 3, 4])
    assert.equal(answer(h, "a2", act(seq), { dt: 300 }), "ok");
  assert.deepEqual(
    log(h).map((by) => Boolean(by & BY.AWAY_B)),
    [true, true, true, true],
  );
  // that is over once it plays on
  h.now += min;
  assert.equal(answer(h, "a2", act(5)), "ok");
  assert.equal(log(h).at(-1) & BY.AWAY_B, 0);
});

test("dropping its own line makes nobody else away", () => {
  const h = playing();
  h.now += 600_000;
  h.send("a", act(1));
  h.close("a", { dt: 60_000 });
  h.join("a2", A, {}, { dt: 100 });
  assert.equal(answer(h, "a2", act(2)), "ok");
  assert.equal(log(h).at(-1) & BY.AWAY_B, 0);
});

test("a host with no team stands in, and is no side's", () => {
  const h = playing(undefined, { before: (x) => x.join("tv", "apple-tv") });
  h.close("b", { dt: 60_000 });
  h.now += 60_000;
  assert.equal(answer(h, "tv", act(1)), "ok");
  assert.equal(log(h)[0] & 7, BY.HOST);
  assert.equal(answer(h, "tv", resign(2, "B")), "sender");
});

test("asleep and awake: the seats and who sent what are kept", () => {
  const h = playing();
  h.send("b", act(1), { dt: 60_000 });
  h.wake();
  assert.deepEqual(h.state.match.seats, { A: [id(A)], B: [id(B)] });
  assert.ok(log(h)[0] & BY.B);
  assert.equal(answer(h, "a", resign(2, "B")), "sender");
});

test("a match already running when the rule came goes on, its seats as they stood", () => {
  const h = playing();
  h.send("a", act(1));
  const older = () => {
    delete h.store.match.seats;
    for (const r of h.store.acts) delete r.by;
    h.wake();
  };
  older();
  assert.deepEqual(h.state.match.seats, { A: [id(A)], B: [id(B)] });
  assert.equal(answer(h, "b", act(2)), "ok");
  assert.equal(log(h)[0], undefined);
  assert.ok(log(h)[1] & BY.B);
  // the lobby was dropped before: what START kept for the badges says
  h.store.doc.text = JSON.stringify({ started: false, match: null });
  older();
  assert.deepEqual(h.state.match.seats, { A: [id(A)], B: [id(B)] });
  // and one of no header at all
  h.store.match.badge = null;
  older();
  assert.equal(h.state.match.seats, null);
  assert.equal(answer(h, "a", resign(3, "B", { over: true })), "ok");
});

test("in a race each lane is its person's, whatever order it is played in", () => {
  const race = (a, from, more = {}) =>
    maySend({
      seats: { A: ["a"], B: ["b"], C: [null] },
      hosts: ["a"],
      id: from,
      a,
      snap: null,
      race: true,
      ...more,
    });
  const lane = (L) => ({ type: "throw", lane: L });
  assert.equal(race(lane("A"), "a"), true);
  assert.equal(race(lane("B"), "a"), false);
  assert.equal(race(lane("B"), "b"), true);
  // a computer's lane and the close are the host's
  assert.equal(race(lane("C"), "a"), true);
  assert.equal(race(lane("C"), "b"), false);
  assert.equal(race({ type: "variant", act: "close" }, "a"), true);
  assert.equal(race({ type: "variant", act: "close" }, "b"), false);
  assert.equal(race({ type: "resign", side: "B" }, "b"), true);
  assert.equal(race({ type: "resign", side: "B" }, "a"), false);
  assert.equal(race({ type: "resign" }, "b"), false);
});

test("a player the host takes off ends the count of the match, and its log says so", () => {
  const C = "phone-c";
  const kick = (h, who) => h.send("a", { t: "kick", member: id(who) });
  const team = [[person(A)], [person(B), person(C)]];
  const three = (seats) =>
    playing(seats, {
      before: (h) => {
        h.join("a", A);
        h.join("c", C);
      },
    });
  const removed = (h) => {
    h.wake();
    return keptReplay(h.state, h.now).removed;
  };
  // one of a team, the others still on; away or not
  let h = three(team);
  kick(h, C);
  assert.equal(h.state.match.over, false);
  assert.equal(removed(h), true);
  assert.equal(answer(h, "b", act(1)), "ok", "it can be played on");
  h = playing();
  h.close("b");
  kick(h, B);
  assert.equal(removed(h), true);
  // a watcher, nobody of the match
  h = three();
  kick(h, C);
  assert.equal(removed(h), undefined);
  // leaving, or a lost connection
  h = three(team);
  h.send("b", { t: "leave" });
  h.close("c", { dt: 60_000 });
  assert.equal(removed(h), undefined);
  // once it is over
  h = playing();
  h.send("a", act(1, { over: true }));
  kick(h, B);
  assert.equal(removed(h), undefined);
});

test("a removal is the match's own: the next one counts", () => {
  const h = playing();
  h.join("c", "phone-c");
  h.send("a", { t: "kick", member: id(B) });
  h.send("a", act(1, { over: true }));
  h.send(
    "a",
    start(h.state.doc.v, 2, {
      doc: { ...header([person(A)], [person("phone-c")]), n: 2 },
      snap: throwing("A"),
    }),
  );
  assert.equal(h.state.match.n, 2);
  assert.equal(keptReplay(h.state, h.now).removed, undefined);
});
