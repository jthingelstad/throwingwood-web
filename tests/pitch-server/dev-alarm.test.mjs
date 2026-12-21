import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMITS } from "../../backend/pitch-server/core.mjs";
import { setPitchAlarm } from "../../tools/pitch-dev.mjs";

test("the local pitch fires its 30-day alarm once at the idle deadline", (t) => {
  const clock = t.mock.timers;
  clock.enable({ apis: ["Date", "setTimeout"], now: 100 });
  let ticks = 0;
  setPitchAlarm({}, Date.now() + LIMITS.idleMs, () => ticks++);
  clock.tick(1);
  assert.equal(ticks, 0);
  clock.tick(LIMITS.idleMs - 2);
  assert.equal(ticks, 0);
  clock.tick(1);
  assert.equal(ticks, 1);
});

test("a nearer alarm replaces a long wait, and either can be cancelled", (t) => {
  const clock = t.mock.timers;
  clock.enable({ apis: ["Date", "setTimeout"], now: 100 });
  const pitch = {};
  const ticks = [];
  setPitchAlarm(pitch, Date.now() + LIMITS.idleMs, () => ticks.push("old"));
  clock.tick(2 ** 31 - 1);
  setPitchAlarm(pitch, Date.now() + 10, () => ticks.push("near"));
  clock.tick(10);
  assert.deepEqual(ticks, ["near"]);
  for (const delay of [10, LIMITS.idleMs]) {
    setPitchAlarm(pitch, Date.now() + delay, () => ticks.push("cancelled"));
    setPitchAlarm(pitch, null);
  }
  clock.tick(LIMITS.idleMs);
  assert.deepEqual(ticks, ["near"]);
});

test("a timer one millisecond early still delivers the host handover at its deadline", (t) => {
  const clock = t.mock.timers;
  clock.enable({ apis: ["setTimeout"] });
  let now = 100;
  t.mock.method(Date, "now", () => now);
  const at = now + LIMITS.hostGraceMs;
  const ticks = [];
  setPitchAlarm({}, at, () => ticks.push(now));
  now = at - 1;
  clock.tick(LIMITS.hostGraceMs);
  assert.deepEqual(ticks, []);
  now = at;
  clock.tick(1);
  assert.deepEqual(ticks, [at]);
});
