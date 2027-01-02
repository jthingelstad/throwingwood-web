// "Using engine" (src/game/engine-choice.ts): only an account given an engine on trial has
// the row, and its pick holds only while the account and the page both still have it.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  engineRow,
  pickEngine,
  trialEngine,
} from "../../src/game/engine-choice.ts";
import { setProfile } from "../../src/game/profile.ts";

const store = () => {
  const m = new Map();
  return { get: (k, d) => m.get(k) ?? d, set: (k, v) => m.set(k, v) };
};
const page = (...extra) => ({ extra: () => extra });
const config = {
  engine: "4.3.5",
  experimental: { 4.4: { version: "4.4.0" }, 4.5: { version: "4.5.0" } },
};
test.after(() => setProfile(null));

test("an account with no engine on trial has no row, whatever the device kept", () => {
  const s = store();
  pickEngine("4.4", s);
  for (const account of [null, { id: "a" }, { id: "a", engines: [] }]) {
    setProfile(account);
    assert.equal(engineRow(page("4.4"), config, s), null);
    assert.equal(trialEngine(page("4.4"), s), null);
  }
});

test("the row lists the account's versions and the site's own, which is the default", () => {
  const s = store();
  setProfile({ id: "a", engines: ["4.4"] });
  const engines = page("4.5", "4.4");
  const choices = [
    ["4.4", "4.4.0"],
    ["", "4.3.5"],
  ];
  assert.deepEqual(engineRow(engines, config, s), { choices, value: "" });
  pickEngine("4.4", s);
  assert.deepEqual(engineRow(engines, config, s), { choices, value: "4.4" });
  assert.equal(trialEngine(engines, s), "4.4");
  // a page without it any more, then the site's own picked again
  assert.equal(trialEngine(page("4.5"), s), null);
  pickEngine("", s);
  assert.equal(trialEngine(engines, s), null);
});
