import test from "node:test";
import assert from "node:assert/strict";
import { setProfile } from "../../src/game/profile.js";
import { PitchResult } from "../../src/net/pitch-result.js";
import { pitchChipsTune } from "../../src/net/pitch-chips.js";

test("late payments belong to a single room, match and account across replay", async (t) => {
  const waits = pitchChipsTune.waits;
  pitchChipsTune.waits = [0];
  t.after(() => {
    setProfile(null);
    pitchChipsTune.waits = waits;
  });
  for (const change of [
    (p) => p.local.n++,
    (p) => p.room.made++,
    (p) => (p.room = { ...p.room }),
    (p) => (p.mode = "gone"),
    (p) => (p.result = null),
    () => setProfile(null),
    () => setProfile({ id: "other" }),
  ]) {
    setProfile({ id: "self" });
    const p = {
      room: { made: 42 },
      code: "abc",
      local: { n: 1 },
      mode: "match",
    };
    const result = (p.result = new PitchResult(p));
    p.mode = "replay";
    assert.equal(result.current(1), true);
    p.mode = "match";
    let called;
    const sent = new Promise((resolve) => (called = resolve));
    let reply;
    p.badges = {
      chips: {
        match: (key) => {
          called(key);
          return new Promise((resolve) => (reply = resolve));
        },
      },
    };
    const extras = (result.endExtras = {});
    const lookup = result.pitchChips({ n: 1 }, extras, () => {
      throw new Error("late result reached the board");
    });
    assert.deepEqual(await sent, {
      forAccount: "self",
      pitch: "abc",
      made: 42,
      n: 1,
    });
    change(p);
    reply({ status: "paid", amount: 5, balance: 6, preview: true });
    await lookup;
    assert.equal(result.current(1), false);
    assert.deepEqual(extras, {});
  }
});
