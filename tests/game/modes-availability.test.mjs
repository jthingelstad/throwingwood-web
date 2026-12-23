import test from "node:test";
import assert from "node:assert/strict";
import { availability, publicModes } from "../../src/modes/availability.js";
const policy = {
  engine: "4.1",
  public: ["baseball", "power"],
  disabled: ["power"],
  beta: ["power"],
};
test("the public reply never stores account grants, malformed settings or disabled games as public", () => {
  assert.deepEqual(
    publicModes({ ...policy, account: "private", modes: ["speed"] }),
    { ...policy, public: ["baseball"] },
  );
  for (const value of [
    null,
    {},
    { ...policy, engine: "4.0" },
    { ...policy, public: ["bogus"] },
    { ...policy, disabled: "speed" },
    { ...policy, beta: null },
  ])
    assert.equal(publicModes(value), null);
});
test("4.x refresh, signed-in and offline access stay distinct; a first match unlocks Home", async () => {
  let online = true,
    hits = 0;
  const store = new Map();
  const account = { modes: ["speed", "power"] };
  const make = (stage4) =>
    availability({
      stage4,
      store,
      base: () => "/api",
      online: () => online,
      ask: async ({ call }) => {
        hits++;
        assert.equal(call, "modes");
        return policy;
      },
    });
  const old = make(false);
  await old.refresh();
  assert.deepEqual(old.visible(account), ["power", "speed"]);
  assert.equal(hits, 0);
  const now = make(true);
  await Promise.all([now.refresh(), now.refresh()]);
  assert.equal(hits, 1);
  assert.deepEqual(now.visible(account), ["baseball", "speed"]);
  assert.deepEqual(now.visible(null), ["baseball"]);
  assert.equal(now.returning(), false);
  store.set("handProgress", { throws: 9 });
  assert.equal(now.returning(), false);
  store.set("handProgress", { finished: true });
  assert.equal(now.returning(), true);
  store.clear();
  store.set("throwsMade", 1);
  assert.equal(now.returning(), true);
  await now.refresh();
  online = false;
  const offline = make(true);
  await offline.refresh();
  assert.deepEqual(offline.visible(account), ["baseball"]);
  assert.deepEqual(offline.visible(null), ["baseball"]);
  assert.equal(hits, 2);
});
test("the release Beta label is present before a network answer, including setup after a reload", () => {
  const mod = { id: "power", betaOnRelease: true };
  const make = (stage4) =>
    availability({ stage4, store: new Map(), base: () => null });
  assert.equal(make(true).present(mod).beta, true);
  assert.equal(make(true).present({ id: "baseball" }).beta, false);
  assert.equal(make(false).present(mod).beta, undefined);
});
