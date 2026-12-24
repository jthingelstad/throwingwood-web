// A race as the pitch keeps it: late throws, the computer's owed ones and its close
// (backend/reels/verify.mjs). Its own file so the runner plays it beside the others.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { MODE_CHIPS, payRecord } from "../../backend/api/mode-chips.mjs";
import {
  own,
  home,
  raced,
  onPitch,
  closeAt,
  bots,
} from "./mode-verify-setup.mjs";

test("a race is closed only once every computer lane is done", async () => {
  const r = await raced({ level: "beginner", seed: 7, think: 300 });
  const { e, start, log, race } = r;
  assert.equal(race.winner, "A");
  const T = race.decided;
  const throws = log.filter((x) => x.a.type === "throw");
  const last = throws.findLast(bots);
  assert.ok(last.a.t <= T);
  const close = closeAt(T + 20_000);
  // the computer's next throw comes after the finish: closed, its mark never sent
  const later = [...throws, close];
  assert.equal((await home(e, start, later)).ok, true);
  // its last throw, due before the finish, reaches the log after it: the client held it
  // while the person swung, or the host was away
  const others = throws.filter((x) => x !== last);
  const held = await onPitch(r, [...others, last, close]);
  assert.equal(held.ok, true, held.step);
  assert.equal(held.mode.seats.A.result, "won");
  assert.equal("ownClock" in held.mode.seats.A, false);
  // a throw it owed that is not there
  assert.equal((await onPitch(r, [...others, close])).step, "close");
  const none = [...throws.filter((x) => !bots(x)), close];
  assert.equal((await home(e, start, none)).step, "close");
});

test("a race whose throws came late stands while they decided nothing", async () => {
  const r = await raced({ level: "beginner", seed: 7, think: 300 });
  const { log, race } = r;
  const mine = log.filter((x) => x.a.type === "throw" && !bots(x));
  const [first, last] = [mine[1].a, mine.at(-1).a];
  const by = (a, ms) => onPitch(r, log, (x) => (x === a ? ms : 0));
  assert.equal(race.winner, "A");
  for (const ms of [2500, 6000]) {
    const out = await by(first, ms);
    assert.equal(out.ok, true, `${ms}: ${out.step}`);
    const { A, B } = out.mode.seats;
    assert.deepEqual([A.result, B.result], ["won", "lost"]);
    // the late racer's times are their own device's word, and nobody else's are
    assert.deepEqual([A.ownClock, B.ownClock], [true, undefined]);
  }
  const prompt = await by(first, 1000);
  assert.equal(prompt.mode.seats.A.ownClock, undefined);
  const step = async (out) => [(await out).why, (await out).step];
  // against the computer, whose times are the seed's, the winning throw may be late too
  assert.equal((await by(last, 8000)).mode.seats.A.result, "won");
  // one later than any slow line
  assert.deepEqual(await step(by(first, 25_000)), [
    "does-not-replay",
    "stamps",
  ]);
  // one with no time: no verdict
  assert.deepEqual(await step(by(first, null)), ["engine", "stamps"]);
});

test("a race a slow line alone decided has no winner, and pays both", async () => {
  // one person's race, and the same throws again in a second person's lane, `gap` ms later
  const { e, start, log } = await raced({
    level: "beginner",
    seed: 7,
    think: 300,
  });
  const mine = log.filter((x) => x.a.type === "throw" && !bots(x));
  const opts = JSON.parse(start).opts;
  const { cpu: _, computer: __, ...rest } = opts;
  const team = (name) => ({ name, players: [{ name }] });
  const race = async (gap, late) => {
    const x = await Engine.create({ sources: bundleLua(own.dir) });
    useRoomEngine(x);
    x.call("new", {
      mode: "match",
      ...rest,
      variantOptions: undefined,
      teams: { A: team("Brave Birch"), B: team("Calm Cedar") },
    });
    const first = x.snapshot();
    const h0 = x.call("hash").hash;
    x.lua.global.close();
    const both = mine
      .flatMap(({ a }) => [
        { a: { ...a, lane: "A" } },
        { a: { ...a, lane: "B", t: a.t + gap } },
      ])
      .sort((p, q) => p.a.t + late[p.a.lane] - (q.a.t + late[q.a.lane]));
    return onPitch({ e, start: first, h0 }, both, (a) => late[a.lane]);
  };
  const results = (out) => {
    assert.equal(out.ok, true, out.step);
    const { A, B } = out.mode.seats;
    return [A.result, B.result, A.how, A.ownClock, B.ownClock];
  };
  // a fifth of a second between them
  const won = ["won", "lost", "king", undefined, undefined];
  assert.deepEqual(results(await race(200, { A: 0, B: 0 })), won);
  assert.deepEqual(results(await race(200, { A: 150, B: 0 })), won);
  assert.deepEqual(results(await race(200, { A: 0, B: 900 })), won);
  const close = await race(200, { A: 260, B: 0 });
  assert.deepEqual(results(close), ["tied", "tied", "too-close", true, true]);
  for (const side of ["A", "B"]) {
    const facts = close.mode.seats[side];
    assert.equal(facts.won, false);
    const rec = payRecord(facts, 40, MODE_CHIPS.speed);
    assert.deepEqual([rec.result, rec.earlyResign], ["won", true]);
  }
  // a throw over 2 s late that decided nothing, and one that did
  const ahead = results(await race(5000, { A: 3000, B: 0 }));
  assert.deepEqual(ahead, ["won", "lost", "king", true, undefined]);
  const took = results(await race(2000, { A: 3000, B: 0 }));
  assert.deepEqual(took, ["tied", "tied", "too-close", true, true]);
});
