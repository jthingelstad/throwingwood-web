// The api's side of a check in sections (backend/api/sections.mjs, API.md "Checked in
// sections"): the positions a pitch's pushes and a Home record bring, the sections asked
// for side by side, and the whole check whenever they do not all hold.
import assert from "node:assert/strict";
import { test } from "node:test";
import { packPositions } from "../../src/net/positions.js";
import { LIMITS, checkGame } from "../../backend/api/checks.mjs";
import { ShareBusy } from "../../backend/api/core.mjs";
import { dynamoStore } from "../../backend/api/dynamo-store.mjs";
import {
  lambdaSectionAsker,
  lambdaShareChecker,
} from "../../backend/api/handler.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import { grantModes } from "../../backend/api/modes-flag.mjs";
import {
  AT_ONCE,
  createSectionCheck,
  homePositions,
} from "../../backend/api/sections.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";
import { T0, setup } from "./pitch-setup.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const game = (actions, every = 4) => ({
  replay: {
    engine: "3.3.2",
    setup: {},
    snap: "{}",
    log: Array.from({ length: actions }, (_, i) => ({
      a: { type: i < actions / 2 ? "raise" : "throw" },
    })),
  },
  positions: Array.from({ length: Math.ceil(actions / every) - 1 }, (_, i) => [
    (i + 1) * every,
    `p${i}`,
  ]),
});
const YES = { ok: true, engine: "3.3.2" };

// ---------- asking ----------

test("every section is asked for once, the dearest first, no more at once than there are places", async () => {
  const asked = [];
  let now = 0;
  let most = 0;
  const lines = [];
  const check = createSectionCheck({
    log: (l) => lines.push(l),
    ask: async (s) => {
      asked.push(s);
      most = Math.max(most, (now += 1));
      await wait(2);
      now -= 1;
      return YES;
    },
  });
  const g = game(160, 2);
  assert.deepEqual(await check(g), YES);
  assert.ok(asked.length > AT_ONCE, `${asked.length}`);
  assert.equal(most, AT_ONCE);
  assert.equal(
    asked.reduce((n, s) => n + s.log.length, 0),
    160,
  );
  const throws = asked.map(
    (s) => s.log.filter((x) => x.a.type === "throw").length,
  );
  assert.equal(throws[0], Math.max(...throws));
  assert.equal(lines.length, 1);
  assert.deepEqual(
    [lines[0].event, lines[0].sections, lines[0].count, lines[0].step],
    ["sections", "ok", asked.length, null],
  );
});

test("one section that does not hold, or cannot be had, is no answer, and stops the rest", async () => {
  for (const [bad, step] of [
    [
      () => ({ ok: false, why: "does-not-replay", step: "position" }),
      "position",
    ],
    [() => null, "no-answer"],
    [() => Promise.reject(new ShareBusy("throttled")), "busy"],
    // a check function from before sections
    [() => Promise.reject(new Error("section answered Unhandled")), "error"],
  ]) {
    let n = 0;
    const lines = [];
    const check = createSectionCheck({
      atOnce: 2,
      log: (l) => lines.push(l),
      ask: async () => ((n += 1) === 2 ? bad() : YES),
    });
    assert.equal(await check(game(80)), null);
    assert.ok(n <= 6, `${n} asked`);
    assert.deepEqual([lines[0].sections, lines[0].step], ["whole", step]);
  }
});

test("sections that take too long are no answer", async () => {
  const lines = [];
  const check = createSectionCheck({
    waitMs: 20,
    log: (l) => lines.push(l),
    ask: (_, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      ),
  });
  assert.equal(await check(game(80)), null);
  assert.equal(lines[0].sections, "whole");
});

test("a game without positions, or with ones that are none, asks for nothing", async () => {
  const check = createSectionCheck({
    ask: () => assert.fail("asked"),
  });
  const g = game(80);
  for (const positions of [null, [], [[0, "p"]], [[81, "p"]], "p"])
    assert.equal(await check({ ...g, positions }), null);
  assert.equal(await check({ ...g, replay: "{" }), null);
});

class TooManyRequestsException extends Error {
  name = "TooManyRequestsException";
}

test("a section is a synchronous invoke, throttled a while, then busy", async () => {
  const calls = [];
  const answers = [
    new TooManyRequestsException(),
    { StatusCode: 200, Payload: Buffer.from(JSON.stringify(YES)) },
  ];
  let t = 0;
  const opts = {
    functionName: "f",
    now: () => t,
    sleep: async (ms) => (t += ms),
  };
  const client = {
    async send({ input }) {
      calls.push(input);
      const next = answers.shift() ?? new TooManyRequestsException();
      if (next instanceof Error) throw next;
      return next;
    },
  };
  const ask = lambdaSectionAsker({ client, ...opts });
  assert.deepEqual(await ask({ log: [] }), YES);
  assert.deepEqual(JSON.parse(calls[1].Payload), { section: { log: [] } });
  assert.equal(calls[1].InvocationType, "RequestResponse");
  const from = t;
  await assert.rejects(ask({ log: [] }), ShareBusy);
  assert.ok(t - from <= 4000);
  answers.push({ StatusCode: 200, FunctionError: "Unhandled" });
  await assert.rejects(ask({}), (e) => !(e instanceof ShareBusy));
});

test("the whole check has only what the sections left of the time", async () => {
  const client = { send: () => assert.fail("asked with no time left") };
  const check = lambdaShareChecker({ client, functionName: "f", waitMs: 100 });
  await assert.rejects(check({}, { spentMs: 100 }), ShareBusy);
});

// ---------- a pitch's ----------

const CODE = "abcdefgh";
async function played(s, n, { actions = 9, variant = {} } = {}) {
  const act = (seq, more = {}) =>
    s.push(
      "act",
      CODE,
      {
        n,
        seq,
        a: { type: "throw" },
        h: "h",
        snap: `{"at":${seq}}`,
        ...variant,
        ...more,
      },
      { k: `act:${n}:${seq}` },
    );
  await s.push(
    "start",
    CODE,
    { n, snap: "{}", meta: {}, h: "h", ...variant },
    { k: `start:${n}` },
  );
  for (let seq = 1; seq < actions; seq += 1)
    assert.equal((await act(seq)).status, 200);
  await act(actions, { over: true });
  await s.push(
    "keep",
    CODE,
    {
      n,
      at: s.now(),
      started: T0,
      meta: { engine: "3.3.2", setup: {} },
      h0: "h",
      log: Array.from({ length: actions }, () => ({
        a: { type: "throw" },
        h: "h",
        ts: T0,
      })),
      ...variant,
    },
    { k: `keep:${n}` },
  );
}

test("a pitch's match is checked at the positions its pushes brought", async () => {
  const seen = [];
  const whole = [];
  let answer = YES;
  const s = setup({
    reelEngines: ["3.3"],
    verifyMatch: async (data) => (whole.push(data), YES),
    checkSections: async (g) => (seen.push(g), answer),
  });
  await played(s, 1);
  assert.deepEqual(await s.verify(), ["ok"]);
  assert.deepEqual(seen[0].positions, [
    [4, '{"at":4}'],
    [8, '{"at":8}'],
  ]);
  assert.equal(JSON.parse(seen[0].replay).log.length, 9);
  assert.equal(whole.length, 0, "not checked twice");
  // the sections say nothing: the whole check does, on this match's own positions
  answer = null;
  await played(s, 2, { actions: 6 });
  assert.deepEqual(await s.verify(), ["ok"]);
  assert.deepEqual(seen[1].positions, [[4, '{"at":4}']]);
  assert.equal(whole.length, 1);
});

test("positions that cannot be kept or read cost a match nothing", async () => {
  const s = setup({
    reelEngines: ["3.3"],
    verifyMatch: async () => YES,
    checkSections: async ({ positions }) => {
      assert.equal(positions, null);
      return null;
    },
  });
  s.pitches.putPosition = async () => {
    throw new Error("table down");
  };
  s.pitches.getPositions = s.pitches.putPosition;
  await played(s, 1);
  assert.deepEqual(await s.verify(), ["ok"]);
});

test("a match's positions in both tables, each match's its own", async () => {
  for (const store of [
    memoryStore({ now: () => T0 }),
    dynamoStore({ client: fakeDynamo(), table: "pitches", now: () => T0 }),
  ]) {
    const exp = T0 / 1000 + 60;
    const put = (made, n, seq, snap) =>
      store.putPosition(CODE, { made, n, seq, snap, exp });
    await put(1, 1, 4, "four");
    await put(1, 1, 12, "twelve");
    await put(1, 2, 4, "another match");
    await put(2, 1, 4, "another pitch of the code");
    assert.deepEqual(
      await store.getPositions(CODE, { made: 1, n: 1, seqs: [4, 8, 12] }),
      [
        [4, "four"],
        [12, "twelve"],
      ],
    );
  }
});

// ---------- one from Home ----------

const START = JSON.stringify({
  opts: {
    mode: "match",
    variant: "baseball",
    variantRev: 1,
    seed: 1,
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
  },
});

test("a mode's match from Home is checked at the positions it came with", async () => {
  const list = [
    [4, `${START} after four`],
    [8, `${START} after eight`],
  ];
  const seen = [];
  let whole = 0;
  const seats = {
    A: { result: "won", vsBot: "pro", resigned: false },
    B: { result: "lost", resigned: false },
  };
  const yes = {
    ok: true,
    engine: "4.0.2",
    mode: { variant: "baseball", engine: "4.0.2", rev: 1, seats },
  };
  let answer = yes;
  const s = setup({
    reelEngines: ["3.3"],
    verifyMatch: async () => ((whole += 1), yes),
    checkSections: async (g) => (seen.push(g), answer),
    runBadges: async () => assert.fail("no badges for a mode"),
  });
  const a = await s.signIn("a@example.com");
  await grantModes(s.store, a.id, ["baseball"], { now: s.now });
  const send = async (more) => {
    const g = {
      mode: "solo",
      engine: "4.0.2",
      start: START,
      actions: Array.from({ length: 12 }, (_, i) => ({ type: "throw", i })),
      final: JSON.stringify({ over: true }),
      ...more,
    };
    const sent = await s.call("POST", "/game", {
      cookie: a.cookie,
      body: { g, forAccount: a.id },
    });
    assert.equal(sent.status, 200, sent.body);
    return s.checkDevices();
  };
  assert.deepEqual(await send({ positions: packPositions(START, list) }), [
    "ok",
  ]);
  assert.deepEqual([seen[0].positions, seen[0].home], [list, true]);
  assert.equal(whole, 0);
  // from an older page: none, and the whole check
  answer = null;
  const start = START.replace('"seed":1', '"seed":2');
  assert.deepEqual(await send({ start }), ["ok"]);
  assert.equal(seen[1].positions, null);
  assert.equal(whole, 1);
});

test("positions do not count toward a match's own size, and nothing is refused for them", () => {
  const g = { mode: "solo", start: "s", actions: [] };
  const size = (x) => JSON.stringify({ g: x }).length;
  const positions = [[4, ["x".repeat(40_000)]]];
  const full = { ...g, file: "f".repeat(LIMITS.gameBytes - size(g) - 10) };
  const with_ = { ...full, positions };
  assert.equal(checkGame({ g: with_ }, size(with_)), with_);
  // the same bytes anywhere else are too many
  const other = { ...full, extra: positions };
  assert.throws(() => checkGame({ g: other }, size(other)), /limited/);
  // ones that cannot be read are none
  for (const bad of ["x", [], [[1]], [[1, [5, 9000]]], [[1, [0]]], [null]]) {
    checkGame({ g: { ...g, positions: bad } }, 100);
    assert.equal(homePositions({ ...g, positions: bad }), null);
  }
});
