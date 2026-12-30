// A match the pitch plays itself, from the page's side (PROTOCOL.md 5c): PitchClient on
// the local pitch server, which plays the match with the real engine, and engines of the
// pages' own. In turns: the action goes alone and the pitch says what the match is after
// it. In a race: a page's throws come back in the pitch's order with their lanes.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import { appEngine, arms, SERVES } from "../../tools/pitch-games.mjs";
import { connect, makePitchCode } from "../../src/net/pitch-client.ts";
import { ServedPitch } from "../../src/modes/served.ts";

let server;
const clients = [];
const engines = [];
before(async () => {
  server = await startPitchServer({ stage4: true });
});
after(async () => {
  for (const c of clients) c.close();
  for (const e of engines) e.close();
  await server?.close();
});

const member = (name) => `${name}-member-id-0`;
const engine = () => {
  const e = appEngine();
  engines.push(e);
  return e;
};
const join = (pitch, name, opts = {}) => {
  const c = connect({
    url: server.url,
    pitch,
    member: member(name),
    me: { name, features: opts.features ?? [] },
    tune: { firstRetryMs: 20, retryMs: 40, retryMaxMs: 120 },
    ...opts,
  });
  clients.push(c);
  c.heard = [];
  for (const type of ["ok", "refused", "acts"])
    c.on(type, (e) => c.heard.push({ type, e }));
  return c;
};
async function until(fn, what, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const out = fn();
    if (out) return out;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const heard = (c, type, fits = () => true) =>
  until(
    () => c.heard.find((x) => x.type === type && fits(x.e))?.e,
    `${type} at ${c.you}`,
  );
const throwing = (e, frame = {}) => {
  for (const arm of arms(e.call("view").dial)) {
    const out = e.call("frame", { dt: 1 / 60, arm, ...frame });
    const a = out.action ?? out.actions?.[0];
    if (!a) continue;
    e.call("finish");
    return a;
  }
  assert.fail("no throw was made");
};

async function begin(names, { made = {}, features = [], mode = {} } = {}) {
  const code = makePitchCode();
  const all = [];
  for (const name of names) {
    const c = join(code, name, { features, ...mode });
    await c.ready;
    all.push(c);
  }
  const player = (n) => ({ name: n, key: member(n) });
  const maker = engine();
  maker.call("new", {
    mode: "match",
    seed: 5,
    start: { year: 2026, month: 12, day: 27, hour: 12, min: 0 },
    first: "A",
    raising: "hand",
    teams: {
      A: { name: names[0], players: [player(names[0])] },
      B: { name: names[1], players: [player(names[1])] },
    },
    ...made,
  });
  const { snap, hash } = maker.call("snapshotWithHash");
  const players = {
    A: [{ id: member(names[0]) }],
    B: [{ id: member(names[1]) }],
  };
  const r = await all[0].start({
    doc: {
      ...all[0].doc,
      teams: { A: [member(names[0])], B: [member(names[1])] },
      started: true,
      n: 1,
      match: { players },
    },
    n: 1,
    h: hash,
    snap,
    meta: { v: 1, engine: SERVES, setup: { seed: 5 }, players },
  });
  return { code, all, snap, r };
}

test("a match in turns: the action goes alone, and the pitch says what came of it", async () => {
  const { all, snap, r } = await begin(["anna", "bert"]);
  const [anna, bert] = all;
  assert.equal(r.served, true);
  assert.equal(anna.match.served, true);
  await until(() => bert.match?.served, "bert's match");
  const e = engine();
  e.call("restore", { snap });
  e.call("setControl", { sides: ["A"], cpu: false });
  const a = throwing(e);
  const h = e.call("hash").hash;

  // one the engine does not make is refused, and the pitch says why
  const forged = structuredClone(a);
  forged.launch.speed *= 3;
  anna.act({ n: 1, seq: 1, a: forged, h, snap: "not sent" });
  const no = await heard(anna, "refused");
  assert.equal(no.why, "dial");
  assert.ok(no.because);
  assert.equal(anna.pending.length, 0);

  anna.act({ n: 1, seq: 1, a, h, snap: "not sent" });
  const { msg } = anna.pending[0];
  assert.deepEqual([msg.h, msg.snap], [undefined, undefined]);
  const ok = await heard(anna, "ok");
  assert.deepEqual(
    [ok.served, ok.was, ok.seq, ok.own, ok.h],
    [true, 1, 1, h, h],
  );
  const [seen] = await heard(bert, "acts");
  assert.deepEqual([seen.seq, seen.h], [1, h]);
  assert.deepEqual(seen.a, a);
  assert.equal(anna.match.h, h);
});

test("a match in turns: a page that comes back takes the pitch's own state", async () => {
  const { code, all, snap } = await begin(["cara", "dave"]);
  const e = engine();
  e.call("restore", { snap });
  e.call("setControl", { sides: ["A"], cpu: false });
  all[0].act({ n: 1, seq: 1, a: throwing(e) });
  const ok = await heard(all[0], "ok");
  all[1].close();
  const back = join(code, "dave");
  back.on("state", (e) => (back.state = e));
  await back.ready;
  const m = back.match;
  assert.equal(m.seq, 1);
  assert.equal(m.h, ok.h);
  const own = engine();
  own.call("restore", { snap: back.state.match.snap });
  assert.equal(own.call("hash").hash, ok.h);
  assert.equal(back.logPages ?? null, null, "no log is waited for");
});

test("a match in turns: back after giving up, with a throw taken before it, the page asks for the match", async () => {
  const { all, snap } = await begin(["anna", "bert"]);
  const [anna, bert] = all;
  const e = engine();
  e.call("restore", { snap });
  e.call("setControl", { sides: ["A"], cpu: false });
  const states = [];
  bert.on("state", (x) => states.push(x.match));
  // bert's line is up but brings nothing more: he hears neither the throw nor his answer
  const line = bert.ws;
  line.onmessage = null;
  anna.act({ n: 1, seq: 1, a: throwing(e) });
  await heard(anna, "ok");
  bert.act({ n: 1, seq: 1, a: { type: "resign", side: "B" }, h: "his own" });
  await until(() => anna.match.seq === 2, "the resignation");
  line.close();
  bert.dropped(null);
  await until(() => states.some((m) => m?.full), "the whole match");
  assert.deepEqual([bert.match.seq, bert.match.h], [2, anna.match.h]);
  assert.equal(bert.pending.length, 0);
  assert.equal(
    bert.heard.filter((x) => x.type === "acts").length,
    0,
    "nothing is played on top of what he had",
  );
});

test("a baton to go made with no line, and the page loaded again: it still goes to the pitch", async () => {
  const stored = new Map();
  const unsent = {
    read: () => stored.get("v") ?? null,
    put: (who, n, list) =>
      stored.set("v", structuredClone({ member: who, n, list })),
    prune() {},
  };
  const { code, all, snap } = await begin(["anna", "bert"], {
    made: { first: undefined, togo: true, togoTogether: true },
    mode: { unsent: null },
  });
  const [anna, bert] = all;
  await until(() => anna.match?.togo?.at && bert.match?.togo?.at, "the count");
  anna.unsent = unsent;
  anna.dial = () => {};
  anna.ws.close();
  await until(() => !anna.joined, "the line down");
  const e = engine();
  e.call("restore", { snap });
  e.call("setControl", { sides: ["A"], cpu: false });
  anna.act({ n: 1, seq: 1, a: throwing(e), unplayed: true });
  assert.equal(stored.get("v").list.length, 1);
  anna.close();
  const back = join(code, "anna", { unsent, key: anna.key });
  await back.ready;
  await until(() => bert.match?.togo?.held.includes("A"), "anna's held");
  assert.equal(back.pending[0].unplayed, true);
});

test("a race's throw made with no line, and the page loaded again: it goes under its own id", () => {
  const back = Object.create(Object.getPrototypeOf(clients[0]));
  const left = { id: "a7", seq: 4, h: "h", race: true, a: { type: "throw" } };
  const take = (mt) => {
    Object.assign(back, {
      you: "anna",
      pending: [],
      unsent: {
        read: () => ({ member: "anna", n: 1, list: [left] }),
        prune() {},
      },
    });
    back.takeUnsent({ n: 1, seq: 9, over: false, ...mt });
    return back.pending;
  };
  const [p] = take({ served: true, lanes: {} });
  assert.deepEqual(p.msg, { t: "act", id: "a7", n: 1, a: left.a, c: "web" });
  assert.deepEqual(
    [p.race, p.served, p.again, p.sent],
    [true, true, true, false],
  );
  // a match that is no race, one that is over, the next one
  assert.equal(take({ served: true }).length, 0);
  assert.equal(take({ served: true, lanes: {}, over: true }).length, 0);
  assert.equal(take({ served: true, lanes: {}, n: 2 }).length, 0);
});

// ---------- a race's page, on what the pitch says ----------
test("the throw to go: each baton waits on the pitch, and both pages play the same two", async () => {
  const { all, snap } = await begin(["anna", "bert"], {
    made: { first: undefined, togo: true, togoTogether: true },
  });
  const [anna, bert] = all;
  const now = (c) => c.match?.togo;
  await until(() => now(bert)?.at && now(anna)?.at, "the count");
  assert.equal(now(anna).at, now(bert).at);
  assert.ok(now(anna).at - anna.serverNow() > 2000, "3, 2, 1 is still to come");
  const page = (side) => {
    const e = engine();
    e.call("restore", { snap });
    e.call("setControl", { sides: [side], cpu: false });
    return e;
  };
  const [a, b] = [page("A"), page("B")];
  anna.act({ n: 1, seq: 1, a: throwing(a), unplayed: true });
  await until(() => now(bert).held.includes("A"), "anna's held");
  assert.equal(bert.heard.length, 0, "nothing of it is shown");
  await until(() => anna.pending[0]?.held, "anna told it is held");
  // her line drops with it held, and comes back
  const line = anna.ws;
  line.close();
  await until(
    () => anna.ws && anna.ws !== line && anna.joined && anna.pending[0]?.sent,
    "sent again",
  );
  assert.deepEqual(now(anna).held, ["A"]);
  bert.act({ n: 1, seq: 1, a: throwing(b), unplayed: true });
  for (const [c, e] of [
    [anna, a],
    [bert, b],
  ]) {
    const got = () =>
      c.heard.filter((x) => x.type === "acts").flatMap((x) => x.e);
    await until(() => got().length === 2, `both at ${c.you}`);
    assert.deepEqual(
      got().map((x) => [x.seq, x.a.side]),
      [
        [1, "A"],
        [2, "B"],
      ],
    );
    for (const x of got()) assert.equal(e.call("apply", x.a).ok, true);
    assert.equal(e.call("hash").hash, got()[1].h, `${c.you} plays the same`);
    assert.equal(c.pending.length, 0);
    assert.equal(c.heard.filter((x) => x.type !== "acts").length, 0);
  }
});

function racer(answers = {}) {
  const p = Object.create(ServedPitch.prototype);
  const did = [];
  Object.assign(p, {
    did,
    served: true,
    mode: "match",
    local: { n: 1, seq: 3 },
    note: (...x) => did.push(["note", ...x]),
    room: {
      pending: [],
      resync: () => did.push(["resync"]),
      act: (x) => did.push(["act", x]),
    },
    game: {
      racing: true,
      raceTake: (x) => {
        did.push(["take", x]);
        return answers.take?.(x) ?? { ok: true };
      },
      raceAgain: (a) => did.push(["again", a]),
      engine: {
        finish: () => did.push(["finish"]),
        snapshot: () => "the end",
        hash: () => ({ hash: "here" }),
      },
    },
  });
  return p;
}
const calls = (p) => p.did.filter(([k]) => k !== "note").map(([k]) => k);
const landing = { t: 900, from: "B", id: "a6" };
const lane = (seq, more = {}) => ({
  n: 1,
  seq,
  a: { type: "throw", lane: "B" },
  lane: "A",
  state: `s${seq}`,
  landing,
  ...more,
});

test("a race: each act is taken once, in order, with its lane and what lands", () => {
  const p = racer();
  p.onActs([lane(3), lane(4), lane(5)]);
  assert.deepEqual(calls(p), ["take", "take"]);
  assert.deepEqual(p.did.at(-1)[1].landing, landing);
  assert.equal(p.local.seq, 5);
});

test("a race: a gap, or an act the engine cannot take, asks for the pitch's state", () => {
  const gap = racer();
  gap.onActs([lane(5)]);
  assert.deepEqual([calls(gap), gap.local.seq], [["resync"], 3]);
  const bad = racer({ take: () => ({ ok: false, why: "no" }) });
  bad.onActs([lane(4), lane(5)]);
  assert.deepEqual(calls(bad), ["take", "resync"]);
});

test("a race: a refused throw is taken back by its lane", () => {
  const p = racer();
  p.onRefused({ n: 1, why: "engine", lane: "A", state: "as it is" });
  assert.deepEqual(p.did.at(-1), [
    "take",
    { lane: "A", state: "as it is", reset: true },
  ]);
  p.onRefused({ n: 1, why: "full" });
  assert.equal(calls(p).at(-1), "resync");
  p.did.length = 0;
  p.onRefused({ n: 0, why: "match", lane: "A", state: "another race's" });
  assert.deepEqual(calls(p), []);
});

test("a race: its end waits for a throw being worked out, and is the pitch's", () => {
  const p = racer({ take: () => ({ ok: true, held: true }) });
  p.onActs([lane(4, { over: true, h: "here" })]);
  assert.deepEqual(calls(p), ["take", "finish"]);
  assert.equal(p.overSnap, "the end");
  const other = racer();
  other.onActs([lane(4, { over: true, h: "there" })]);
  assert.deepEqual(calls(other), ["take", "resync"]);
});

test("a race: a page that comes back plays its throws still unanswered, this race's alone", () => {
  const p = racer();
  const mine = { type: "throw", lane: "A" };
  p.room.pending = [
    { n: 1, race: true, msg: { a: mine } },
    { n: 0, race: true, msg: { a: "old" } },
    { n: 1, msg: { a: "not a race's" } },
  ];
  p.playUnanswered();
  assert.deepEqual(p.did, [["again", mine]]);
});

test("a page's seat says the pitch plays the race before the race is on", () => {
  const p = racer();
  p.room.you = member("anna");
  p.ctx = () => ({ host: null, players: { A: [], B: [] } });
  p.game.racing = false;
  const seat = p.seatFor({ sides: ["A"], cpu: false });
  assert.equal(seat.served, true);
  p.served = false;
  assert.equal(p.seatFor({ sides: ["A"], cpu: false }).served, undefined);
});
