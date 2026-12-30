// The apps released before 4.0 on a pitch of players who have it (old-apps.ts): they
// carry engines 3.3 and 3.2 (3.3.0) or 3.2 alone (3.2.0, Android Preview 3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { carried, waitingFrame } from "../../backend/pitch-server/old-apps.ts";
import { Harness, act, id, start } from "./harness.mjs";

const me = (...engines) => ({ engine: `${engines[0]}+engines`, engines });
// each app's join, as it sends it: only 3.3.0 says what it is (`c`)
const APPS = {
  "3.3.0": { rev: 3, me: me("3.3", "3.2"), matchPay: 1, c: "ios" },
  "3.2.0": { rev: 3, me: me("3.2") },
};
const NEW = { rev: 3, me: me("4.1", "3.3", "3.2"), moves: 1, c: "web" };
const lobby = { teams: { A: [], B: [] }, started: false, n: 0, match: null };
const header = (n, engine, extra = []) => ({
  ...lobby,
  started: true,
  n,
  match: {
    n,
    engine,
    players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }, ...extra] },
  },
});
const begin = (h, conn, n = 1, engine = "4.1.2", extra) =>
  h.send(
    conn,
    start(h.state.doc.v, n, {
      doc: header(n, engine.slice(0, 3), extra),
      meta: { engine, setup: { seed: 1 } },
    }),
  );
const set = (h, conn, doc) =>
  h.send(conn, { t: "set", id: `w${h.now}`, base: h.state.doc.v, doc });
function pair() {
  const h = new Harness();
  h.join("a", "anna", NEW);
  h.join("b", "bert", NEW);
  set(h, "a", lobby);
  return h;
}
// every stamped frame in order, none missed: a gap makes an app ask for it all again
const STAMPED = ["member", "left", "host", "doc", "start", "act"];
function inStep(frames, s) {
  for (const f of frames)
    if (STAMPED.includes(f.t)) assert.equal(f.s, ++s, `${f.t} at ${f.s}`);
  return s;
}

test("the engines a member carries, as the engine reads them", () => {
  assert.deepEqual(carried(me("3.3", "3.2")), ["3.3", "3.2"]);
  assert.deepEqual(carried({ engine: "3.2.0", engines: ["4.1"] }), ["3.2"]);
  assert.deepEqual(carried({ engine: "4.1+engines", engines: ["3.3"] }), [
    "4.1",
  ]);
  assert.deepEqual(carried({}), []);
});

for (const [app, join] of Object.entries(APPS)) {
  test(`${app} opens the pitch during a 4.1 match: the lobby, then the next game`, () => {
    const h = pair();
    begin(h, "a");
    const j = h.join("old", "olga", join);
    assert.equal(j.t, "joined");
    assert.equal(j.match, null);
    assert.equal(j.doc.started, false);
    assert.equal(j.doc.match, null);
    h.send("a", act(1));
    h.send("b", { t: "cast", d: { t: "aim", s: {} } });
    h.send("b", act(2, { over: true }));
    let got = h.take("old");
    assert.deepEqual(
      got.map((f) => f.t),
      ["host", "host"],
    );
    let s = inStep(got, j.s);
    // asked for again, it is the same lobby
    h.send("old", { t: "resync" });
    const again = h.take("old");
    assert.deepEqual([again.length, again[0].match], [1, null]);
    assert.equal(again[0].doc.started, false);
    // a seat waits for the lobby: its write would end the others' game
    set(h, "old", { ...lobby, teams: { A: [id("olga")], B: [] } });
    assert.equal(h.take("old")[0].code, "not-host");
    assert.equal(h.state.doc.value.started, true);
    // back in the lobby it sits down like anyone, and the next match is its own to see
    set(h, "a", lobby);
    set(h, "old", { ...lobby, teams: { A: [id("olga")], B: [] } });
    begin(h, "a", 2, `${join.me.engines[0]}.4`, [{ id: id("olga") }]);
    got = h.take("old");
    assert.deepEqual(
      got.map((f) => f.t),
      ["doc", "ok", "start"],
    );
    assert.equal(got[2].snap, "snap-2-0");
  });

  test(`${app} on the pitch without a seat stays in the lobby at START`, () => {
    const h = pair();
    const j = h.join("old", "olga", join);
    h.take("a");
    begin(h, "a");
    h.send("b", act(1));
    const got = h.take("old");
    assert.deepEqual(
      got.map((f) => f.t),
      ["doc", "host"],
    );
    assert.equal(got[0].v, h.state.doc.v);
    assert.equal(got[0].doc.started, false);
    inStep(got, j.s);
    // the same after the pitch has slept
    h.wake();
    h.send("a", act(2));
    assert.equal(h.take("old")[0].t, "host");
  });

  test(`${app} opens WATCH on a 4.1 match: it is told to update`, () => {
    const h = pair();
    begin(h, "a");
    const j = h.join("old", "olga", { ...join, role: "observer" });
    assert.deepEqual([j.code, j.why], ["update", "engine"]);
    assert.equal(h.state.members.size, 2);
  });

  test(`${app} that hosted and slept is not given the host of a 4.1 match`, () => {
    const h = new Harness();
    h.join("tv", "tina", join);
    h.join("a", "anna", NEW);
    h.join("b", "bert", NEW);
    h.close("tv");
    h.tick(20_000);
    assert.equal(h.state.host, id("anna"));
    begin(h, "a");
    assert.equal(h.join("tv", "tina", join).t, "joined");
    assert.equal(h.state.host, id("anna"));
    h.send("a", act(1, { over: true }));
    assert.equal(h.state.host, id("tina"), "it hosts again after the match");
  });
}

test("the count of a throw to go moves a waiting app along too", () => {
  const h = pair();
  const at = { s: 7, ts: 5 };
  assert.deepEqual(
    waitingFrame(h.state, { t: "togo", n: 1, round: 1, ...at }),
    {
      t: "host",
      host: h.state.host,
      ...at,
    },
  );
});

test("a match every client here can play is sent as ever", () => {
  const h = pair();
  h.join("old", "olga", APPS["3.3.0"]);
  begin(h, "a", 1, "3.3.4");
  h.send("b", act(1));
  assert.deepEqual(
    h.take("old").map((f) => f.t),
    ["start", "act"],
  );
});

test("a web page is sent the match: it says itself that it needs the newest version", () => {
  const h = pair();
  h.join("old", "olga", { ...NEW, me: me("3.3", "3.2") });
  begin(h, "a");
  assert.equal(h.take("old")[0].t, "start");
});

test("play something else: the host asks who cannot come, and an app left behind is told", () => {
  const h = pair();
  h.join("old", "olga", APPS["3.3.0"]);
  for (const c of ["a", "b", "old"]) h.take(c);
  // asked first: nobody is told and nobody goes
  h.send("a", { t: "move", id: "q", variant: null, ask: true });
  assert.equal(h.take("a")[0].code, "bad-message", "the pitch plays Kubb");
  const p = new Harness({ options: { cardKey: "k" } });
  p.join("a", "anna", NEW);
  p.join("old", "olga", APPS["3.2.0"]);
  p.state.members.get(id("anna")).card = {
    acct: "A".repeat(16),
    m: ["baseball"],
    exp: p.now + 1e9,
  };
  for (const c of ["a", "old"]) p.take(c);
  p.send("a", { t: "move", id: "q", variant: "baseball", ask: true });
  assert.deepEqual(p.take("a"), [
    {
      t: "ok",
      re: "move",
      id: "q",
      moved: 0,
      stayed: 1,
      who: [id("olga")],
    },
  ]);
  assert.deepEqual(p.take("old"), []);
  p.send("a", { t: "move", id: "go", to: "zz9mpq2rst", variant: "baseball" });
  assert.equal(p.take("a")[0].stayed, 1);
  const [told] = p.take("old");
  assert.deepEqual([told.code, told.why], ["update", "variant"]);
  assert.ok(!JSON.stringify(told).includes("baseball"));
});
