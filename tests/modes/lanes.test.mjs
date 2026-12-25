// A race on a pitch in its lanes' own order (src/modes/lanes.ts, the socket's half in
// src/net/pitch-client.ts; PROTOCOL.md section 5b): two pages on the real engine, each
// with its own racer's throws of one recorded race, and a stand-in pitch that keeps the
// rule of the lanes alone. What either line carries waits until the test lets it through.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import "../net/room-engine.mjs";
import { Engine } from "../../src/engine/index.ts";
import { bundleLua, modesEngine } from "../../tools/lua-bundle.mjs";
import { PitchClient } from "../../src/net/pitch-client.ts";
import { ModePitch } from "../../src/modes/pitch.ts";
import { placed, sameAction } from "../../src/modes/lanes.ts";

const RACE = JSON.parse(
  fs.readFileSync("tests/fixtures/race-two-throwers.json", "utf8"),
);
const sources = bundleLua(modesEngine().dir);
const ID = {
  A: RACE.meta.players.A[0].id,
  B: RACE.meta.players.B[0].id,
};
const THROWS = {
  A: RACE.acts.filter((x) => x.a.lane === "A").map((x) => x.a),
  B: RACE.acts.filter((x) => x.a.lane === "B").map((x) => x.a),
};
const wire = (x) => JSON.parse(JSON.stringify(x));

// The pitch: a lane's action where it arrives, by its lane's count alone.
class StandIn {
  constructor() {
    this.s = 5;
    this.acts = [];
    this.k = { A: 0, B: 0 };
    this.over = false;
    this.h = null;
    this.pages = [];
  }
  all(m, but = null) {
    for (const p of this.pages)
      if (p !== but && p.line) p.line.in.push(wire(m));
  }
  take(page, m) {
    const say = (x) => page.line.in.push(wire(x));
    const had = this.acts.find((x) => x.id === m.id);
    if (had) return say({ t: "ok", re: "act", n: 1, dup: true, ...had });
    if (m.t === "join") return this.join(page, m);
    if (m.t === "resync")
      return (say(this.view(null, "state")), this.log(page));
    if (m.t !== "act" && m.t !== "end") return;
    const no = (why) =>
      say({
        t: "refused",
        ...(m.t === "end" ? { re: "end" } : {}),
        id: m.id,
        n: m.n,
        seq: m.seq,
        lane: m.lane,
        k: m.k,
        why,
        head: {
          n: 1,
          seq: this.acts.length,
          h: this.h,
          over: this.over,
          k: this.k,
        },
      });
    if (this.over) return no("over");
    if (m.t === "end") {
      if (m.seq !== this.acts.length) return no("seq");
      this.over = true;
      this.h = m.h;
      const s = ++this.s;
      this.all({ t: "end", m: page.you, n: 1, seq: m.seq, h: m.h, s }, page);
      return say({ t: "ok", re: "end", id: m.id, n: 1, seq: m.seq, s });
    }
    if (m.lane) {
      if (page.you !== ID[m.lane]) return no("sender");
      if (m.k !== this.k[m.lane] + 1) return no("lane");
      this.k[m.lane] = m.k;
    } else if (m.seq !== this.acts.length + 1) return no("seq");
    const e = {
      id: m.id,
      m: page.you,
      seq: this.acts.length + 1,
      ...(m.lane ? { lane: m.lane, k: m.k } : { h: m.h, over: true }),
      a: m.a,
      ts: 1000 + this.s,
      s: ++this.s,
    };
    this.acts.push(e);
    if (e.over) Object.assign(this, { over: true, h: m.h });
    this.all({ t: "act", n: 1, ...e }, page);
    say({ t: "ok", re: "act", ...e, n: 1, a: undefined });
  }
  view(since, t) {
    const head = {
      n: 1,
      seq: this.acts.length,
      h: this.h,
      over: this.over,
      lanes: ID,
      k: this.k,
    };
    const match =
      since == null
        ? {
            ...head,
            full: true,
            h0: RACE.h0,
            meta: RACE.meta,
            snap: null,
            log: 1,
          }
        : {
            ...head,
            full: false,
            hosts: [ID.A],
            acts: this.acts
              .filter((x) => x.seq > since)
              .map((x) => ({ n: 1, ...x })),
          };
    return {
      t,
      s: this.s,
      host: ID.A,
      v: 1,
      members: [ID.A, ID.B].map((id) => ({ id, connected: true })),
      doc: DOC,
      match,
    };
  }
  join(page, m) {
    page.line.in.push(
      wire({
        ...this.view(m.n === 1 ? m.seq : null, "joined"),
        you: page.you,
        role: "player",
        limits: { lanes: 16, snapBytes: 65536 },
      }),
    );
    if (m.n !== 1) this.log(page);
  }
  log(page) {
    page.line.in.push(
      wire({
        t: "log",
        n: 1,
        i: 0,
        of: 1,
        start: {
          snap: null,
          h0: RACE.h0,
          meta: RACE.meta,
          at: 1,
          hosts: [ID.A],
        },
        acts: this.acts,
      }),
    );
  }
}
const DOC = {
  variant: "speed",
  started: true,
  match: {
    n: 1,
    players: RACE.meta.players,
    cpu: null,
    host: ID.A,
    engine: "4.0",
  },
};

const open = [];
afterEach(() => {
  for (const c of open.splice(0)) c.close();
});

// A page: ModePitch on a real engine, with the little of the Game that it asks.
async function openPage(pitch, side) {
  const engine = await Engine.create({ sources });
  const you = ID[side];
  const page = { you, side, line: null, thrown: 0, notes: [] };
  const game = {
    racing: true,
    phase: "aim",
    engine,
    localSide: side,
    adopted: 0,
    get need() {
      return engine.need();
    },
    applyRemote: (a, trust) =>
      engine.applyFrom({ a, from: trust.from, ctx: trust.ctx, check: true }),
    adopt(snap) {
      this.adopted++;
      engine.restoreChecked(snap);
      engine.setControl({ sides: [side], cpu: false, me: you });
    },
  };
  engine.newMatch({ ...RACE.meta.setup, seed: RACE.meta.setup.seed });
  engine.setControl({ sides: [side], cpu: false, me: you });
  assert.equal(engine.hash().hash, RACE.h0);
  class Line {
    constructor() {
      this.readyState = 1;
      this.in = [];
      this.out = [];
      page.line = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(x) {
      if (x !== "ping") this.out.push(JSON.parse(x));
    }
    close() {}
  }
  const room = new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: "k7m2qx4p",
    member: you,
    rev: 3,
    variant: "speed",
    lanes: true,
    WebSocket: Line,
    tune: { firstRetryMs: 1, retryMs: 1, retryMaxMs: 2 },
  });
  open.push(room);
  const p = Object.create(ModePitch.prototype);
  Object.assign(p, {
    mod: { id: "speed" },
    variant: "speed",
    mode: "lobby",
    local: { n: null, seq: 0 },
    queue: [],
    room,
    game,
    note: (...x) => page.notes.push(x),
    onMembers() {},
    onAct() {},
    refreshSeat() {},
    showOutOfStep() {},
    renderNet() {},
    forgetRace() {},
  });
  // entering a match, less what is drawn for it
  p.enterMatch = function (m) {
    if (!m.fresh) this.takeLanes(m.lanes ? Object.keys(m.lanes) : null);
    this.mode = "match";
    this.match = DOC.match;
    this.matchMm = "4.0";
    this.local = { n: m.n, seq: m.seq };
    this.rebuildMatch(m);
  };
  p.takeFaces = () => {};
  for (const [ev, fn] of Object.entries({
    state: "onState",
    acts: "onActs",
    log: "onLog",
    ok: "onOk",
    refused: "onRefused",
    end: "onEnd",
  }))
    room.on(ev, (e) => p[fn](e));
  Object.assign(page, { p, room, game, engine });
  // this racer's next throw, as the Game makes it: applied, then given to the pitch
  page.throw = () => {
    const a = THROWS[side][page.thrown++];
    assert.equal(engine.apply(a).ok, true);
    const { snap, hash } = engine.snapshotWithHash();
    p.onAction(a, snap, hash);
  };
  page.up = (n = Infinity) => {
    for (const m of page.line.out.splice(0, n)) pitch.take(page, m);
  };
  page.down = (n = Infinity) => {
    for (const m of page.line.in.splice(0, n))
      page.line.onmessage({ data: JSON.stringify(m) });
  };
  page.cut = async () => {
    page.line = null;
    room.ws.onclose({ code: 1006 });
    while (!page.line?.out.length) await new Promise((r) => setTimeout(r, 2));
  };
  page.hash = () => engine.hash().hash;
  pitch.pages.push(page);
  room.open();
  while (!page.line?.out.length) await new Promise((r) => setTimeout(r, 2));
  page.up();
  page.down();
  return page;
}

// Everything on both lines through, until nothing more comes of it.
function settle(...pages) {
  for (let i = 0; i < 40; i++)
    for (const x of pages) {
      x.up();
      x.down();
    }
}
const refused = (page) => page.notes.filter((x) => x[0] === "refused");
const noted = (page, what) => page.notes.filter((x) => x[0] === what).length;

async function two() {
  const pitch = new StandIn();
  const a = await openPage(pitch, "A");
  const b = await openPage(pitch, "B");
  for (const x of [a, b]) {
    assert.ok(x.p.lanes, "a race of lanes");
    x.game.adopted = 0;
  }
  return { pitch, a, b };
}

test("lanes: a throw is sent with its lane and count alone, and no more", async () => {
  const { a } = await two();
  a.throw();
  const [m] = a.line.out;
  assert.deepEqual(Object.keys(m).sort(), [
    "a",
    "c",
    "id",
    "k",
    "lane",
    "n",
    "t",
  ]);
  assert.deepEqual([m.lane, m.k], ["A", 1]);
  // the next goes too: it waits for no answer
  a.throw();
  assert.deepEqual(
    a.line.out.map((x) => x.k),
    [1, 2],
  );
});

test("lanes: both throw at once all race long, one line seconds behind: one race, nothing refused or taken back", async () => {
  const { pitch, a, b } = await two();
  for (let i = 0; i < 6; i++) {
    a.throw();
    b.throw();
    a.up();
    a.down();
    // the slow racer hears of three throws at a time, and is heard as late
    if (i % 3 === 2) settle(b);
  }
  settle(a, b);
  assert.equal(pitch.acts.length, 12);
  assert.deepEqual([a.hash(), b.hash()], [RACE.h, RACE.h]);
  for (const x of [a, b]) {
    assert.deepEqual(
      refused(x).filter((r) => r[1] !== "end"),
      [],
    );
    assert.equal(x.game.adopted, 0, "the pitch in hand is never made again");
    assert.equal(x.p.outOfStep ?? null, null);
    assert.equal(x.room.pending.length, 0);
    // the log each page keeps is the pitch's, in its order
    assert.deepEqual(
      x.p.acts.map((e) => [e.a.lane, e.a.seq]),
      pitch.acts.map((e) => [e.a.lane, e.a.seq]),
    );
  }
  assert.equal(pitch.over, true, "a racer's page gave the race its end");
  assert.equal(pitch.h, RACE.h);
  assert.equal(noted(a, "end differs") + noted(b, "end differs"), 0);
});

test("lanes: the end is sent again when a throw was on its way", async () => {
  const { pitch, a, b } = await two();
  for (let i = 0; i < 6; i++) a.throw();
  for (let i = 0; i < 5; i++) b.throw();
  settle(a, b);
  assert.equal(pitch.over, false);
  b.throw();
  b.up();
  // A's page would have it over a throw early: refused, then right
  a.room.endRace({ n: 1, h: "early", snap: "{}" });
  a.line.out.at(-1).seq = 11;
  settle(a, b);
  assert.deepEqual([pitch.over, pitch.h], [true, RACE.h]);
});

test("lanes: cut off with throws unanswered, one of them taken: each is in once, in order", async () => {
  const { pitch, a, b } = await two();
  a.throw();
  a.throw();
  a.up(1); // the first reaches the pitch; its answer and the second are lost
  b.throw();
  b.up();
  await a.cut();
  a.up();
  a.down();
  a.throw();
  settle(a, b);
  assert.deepEqual(
    pitch.acts.filter((x) => x.lane === "A").map((x) => x.a.seq),
    [0, 1, 2],
  );
  assert.equal(a.hash(), b.hash());
  assert.equal(a.game.adopted, 0);
});

test("lanes: the whole pitch asked for mid-race undoes nothing here", async () => {
  const { a, b } = await two();
  b.throw();
  b.throw();
  b.up();
  a.line.in.length = 0; // two frames lost
  b.throw();
  b.up();
  a.throw(); // and a throw of ours not answered yet
  settle(a, b);
  assert.equal(noted(a, "state"), 1, "the jump asked for the pitch");
  assert.equal(a.game.adopted, 0);
  assert.equal(a.hash(), b.hash());
  assert.deepEqual(a.p.lanes.here, { A: 1, B: 3 });
});

test("lanes: a throw whose answer was lost is counted once when the race is made again", async () => {
  const { pitch, a, b } = await two();
  a.throw();
  a.up();
  a.line.in.length = 0; // its answer lost
  a.room.resync();
  a.up();
  a.down(); // the pitch's log has it, and it is still unanswered here
  assert.equal(a.room.pending.length, 1);
  a.p.remakeLanes("test");
  assert.deepEqual(a.p.lanes.here, { A: 1, B: 0 });
  assert.equal(noted(a, "skipped"), 0);
  a.throw();
  settle(a, b);
  assert.deepEqual(
    pitch.acts.map((x) => x.k),
    [1, 2],
  );
  assert.deepEqual(refused(a), []);
  assert.equal(a.hash(), b.hash());
});

test("lanes: a page that comes in part way makes the race from the log", async () => {
  const { pitch, a, b } = await two();
  for (let i = 0; i < 3; i++) (a.throw(), b.throw());
  settle(a, b);
  const again = await openPage(pitch, "B");
  assert.equal(again.hash(), a.hash());
  assert.deepEqual(again.p.lanes.here, { A: 3, B: 3 });
  // and its next throw is the lane's fourth
  again.thrown = 3;
  again.throw();
  assert.equal(again.line.out.at(-1).k, 4);
});

test("lanes: an action the engine refuses is passed over by every page, live or from the log", async () => {
  const { pitch, a, b } = await two();
  a.throw();
  settle(a, b);
  // a faulty page's: a throw before its last result is known
  b.p.sendLane({ ...THROWS.B[0], t: -5 });
  settle(a, b);
  assert.equal(noted(a, "skipped"), 1);
  assert.equal(a.p.outOfStep ?? null, null);
  // the race goes on: the lane's own count has moved, the lane has not
  a.throw();
  b.throw();
  settle(a, b);
  assert.equal(a.hash(), b.hash());
  const late = await openPage(pitch, "A");
  assert.equal(noted(late, "skipped"), 1);
  assert.equal(late.hash(), a.hash());
});

test("lanes: a throw past the pitch's budget goes again, itself", async () => {
  const { pitch, a, b } = await two();
  a.room.tune.rateRetryMs = 5;
  a.throw();
  const [m] = a.line.out.splice(0);
  a.line.in.push({
    t: "refused",
    id: m.id,
    n: 1,
    lane: "A",
    k: 1,
    why: "full",
  });
  a.down();
  assert.equal(noted(a, "refused"), 0);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(a.line.out[0].id, m.id);
  settle(a, b);
  assert.equal(pitch.acts.length, 1);
  assert.equal(b.hash(), a.hash());
});

test("lanes: a throw after the race was over is not the race's", async () => {
  const { pitch, a, b } = await two();
  for (let i = 0; i < 6; i++) a.throw();
  for (let i = 0; i < 5; i++) b.throw();
  settle(a, b);
  pitch.over = true; // the race closed as B's last throw was on its way
  pitch.h = a.hash();
  b.throw();
  settle(a, b);
  assert.deepEqual(
    refused(b).map((x) => x.slice(1)),
    [["B", 6, "over"]],
  );
  assert.equal(b.hash(), a.hash(), "both have the pitch's race");
  assert.equal(b.p.outOfStep ?? null, null);
});

test("lanes: the host's close gives way to a throw that reached the pitch before it", async () => {
  const { pitch, a, b } = await two();
  for (let i = 0; i < 6; i++) a.throw();
  for (let i = 0; i < 5; i++) b.throw();
  settle(a, b);
  // five seconds after A was home the host's page closes the race ...
  const shut = { type: "variant", act: "close", t: 26000 };
  assert.equal(a.engine.apply(shut).why, undefined);
  const { snap, hash } = a.engine.snapshotWithHash();
  // ... as B's last throw comes in
  b.throw();
  b.up();
  a.p.onAction(shut, snap, hash);
  assert.equal(a.line.out[0].seq, 12);
  settle(a, b);
  assert.equal(pitch.acts.at(-1).a.type, "throw");
  assert.deepEqual([a.hash(), b.hash(), pitch.h], [RACE.h, RACE.h, RACE.h]);
  assert.equal(a.game.adopted, 1, "made again without the close");
});

test("lanes: the host's close waits for its own throws to be in, and ends the race", async () => {
  const { pitch, a, b } = await two();
  for (let i = 0; i < 5; i++) b.throw();
  settle(a, b);
  for (let i = 0; i < 6; i++) a.throw();
  const shut = { type: "variant", act: "close", t: 26000 };
  assert.equal(a.engine.apply(shut).why, undefined);
  const { snap, hash } = a.engine.snapshotWithHash();
  a.p.onAction(shut, snap, hash);
  assert.ok(
    a.line.out.every((m) => m.lane),
    "not before they are answered",
  );
  settle(a, b);
  assert.deepEqual([pitch.acts.length, pitch.over, pitch.h], [12, true, hash]);
  assert.equal(b.hash(), hash);
  assert.equal(noted(a, "end") + noted(b, "end"), 0, "a close needs no end");
});

test("lanes: a host who only watches gives the end when the racers have gone without it", async () => {
  const { pitch, a, b } = await two();
  a.p.endLanes = b.p.endLanes = () => {}; // both went before they had said so
  for (let i = 0; i < 6; i++) (a.throw(), b.throw());
  settle(a, b);
  assert.equal(b.game.need.kind, "over");
  assert.equal(pitch.over, false);
  delete b.p.endLanes;
  b.engine.setControl({ sides: [], cpu: true, me: "somebody else" });
  assert.equal(b.game.need.variant.lane ?? null, null, "no lane of its own");
  b.room.isHost = () => false;
  ModePitch.prototype.endLanes.call(b.p);
  settle(a, b);
  assert.equal(pitch.over, false, "not a watcher's to say");
  b.room.isHost = () => true;
  b.p.endLanes();
  settle(a, b);
  assert.deepEqual([pitch.over, pitch.h], [true, RACE.h]);
});

test("lanes: a computer's action two hosts made is taken once, the pitch's where they differ", () => {
  const p = Object.create(ModePitch.prototype);
  p.takeLanes(["A", "B"]);
  const mark = { type: "variant", act: "mark", lane: "B", t: 900 };
  p.lanes.here.B = 1;
  p.lanes.own.set("B:1", mark);
  const e = (k, action) => ({ lane: "B", k, action });
  assert.equal(p.laneHere(e(2, mark)), false);
  assert.equal(p.laneHere(e(1, { ...mark })), true);
  assert.equal(!!p.lanes.differs, false);
  assert.equal(p.laneHere(e(1, { ...mark, t: 950 })), true);
  assert.equal(p.lanes.differs, true);
});

test("lanes: a pitch, or a page, without them plays by the pitch's number", () => {
  const p = Object.create(ModePitch.prototype);
  const need = { variant: { lanes: { A: {}, B: {} } } };
  Object.assign(p, {
    match: { players: RACE.meta.players },
    game: { racing: true, engine: { need: () => need } },
    room: { limits: { lanes: 16 } },
  });
  assert.deepEqual(p.lanesFor(), ID);
  need.variant.lanes.B.cpu = true;
  assert.deepEqual(p.lanesFor(), { A: ID.A, B: null });
  p.room.limits = {};
  assert.equal(p.lanesFor(), null, "a pitch that does not know them");
  p.room.limits = { lanes: 16 };
  p.game.racing = false;
  assert.equal(p.lanesFor(), null, "a game of turns");
  // asked for and not given (somebody's page is older): Kubb's own rule
  Object.assign(p, { mode: "match", local: { n: 1 }, lanesHeld: [] });
  p.lanesAnswered(1, null);
  assert.equal(p.lanes, null);
});

test("lanes: Kubb's join says nothing of them", () => {
  const c = new PitchClient({
    url: "ws://127.0.0.1:1",
    pitch: "k7m2qx4p",
    member: "one-member-id",
    rev: 3,
    lanes: true,
    WebSocket: class {},
  });
  assert.equal("lanes" in c.joinMessage(), false);
  c.variant = "speed";
  assert.equal(c.joinMessage().lanes, 1);
});

test("lanes: an action's place in its lane, and one that went over the wire", () => {
  const log = [
    { a: { type: "throw", lane: "A" } },
    { a: { type: "throw", lane: "B" } },
    { a: { type: "resign", side: "A" } },
    { a: { type: "variant", act: "close" } },
  ];
  assert.deepEqual(
    placed(log).map((x) => [x.lane, x.k]),
    [
      ["A", 1],
      ["B", 1],
      ["A", 2],
      [undefined, undefined],
    ],
  );
  assert.equal(sameAction({ t: 1, l: { x: 2 } }, { l: { x: 2 }, t: 1 }), true);
  assert.equal(sameAction({ t: 1 }, { t: 2 }), false);
  assert.equal(sameAction({ t: 1 }, { t: 1, u: 1 }), false);
});

test("a final hash that arrives before the last lane or bot frame is reconciled once", () => {
  const p = Object.create(ModePitch.prototype);
  const remade = [];
  const engine = { job: true, hash: () => ({ hash: "local" }) };
  Object.assign(p, {
    mode: "match",
    local: { n: 2 },
    lanes: {},
    room: {
      at: { seq: 8 },
      match: { n: 2, h: "settled", over: true },
      pending: [],
    },
    queue: [{}],
    game: { engine, need: { kind: "over" } },
    note() {},
    remakeLanes: (why) => remade.push(why),
  });
  p.onEnd({ n: 1, h: "previous" });
  assert.equal(p.lanes.finish, undefined);
  p.onEnd({ n: 2, h: "settled" });
  assert.equal(p.lanes.finish, "settled");
  p.queue = [];
  p.endLanes();
  assert.deepEqual(remade, []);
  engine.job = false;
  p.endLanes();
  p.onEnd({ n: 2, h: "settled" });
  assert.deepEqual(remade, ["end"]);
});
