import test from "node:test";
import assert from "node:assert/strict";
import { availability, publicModes } from "../../src/modes/availability.ts";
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
const ALL = ["baseball", "power", "speed"];
test("4.x offers every mode to everybody, less what the last good answer paused", async () => {
  let online = true;
  let answer = async () => ({ ...policy, public: [], disabled: [] });
  let hits = 0;
  const store = new Map();
  const make = (stage4 = true) =>
    availability({
      stage4,
      store,
      base: () => "/api",
      online: () => online,
      ask: ({ call }) => {
        hits++;
        assert.equal(call, "modes");
        return answer();
      },
    });
  const accounts = [
    null,
    {},
    { modes: [] },
    { modes: ["speed"], modesEnded: ["power"] },
  ];
  const offers = (a, ids) => {
    for (const account of accounts) assert.deepEqual(a.visible(account), ids);
  };
  // a fresh install with no network
  online = false;
  const fresh = make();
  await fresh.refresh();
  offers(fresh, ALL);
  assert.equal(hits, 0);
  // an old server, an error, nonsense, and a service that lists nothing as public
  online = true;
  for (const a of [
    async () => Promise.reject(new Error("not-found")),
    async () => ({}),
    async () => ({ ...policy, disabled: "power" }),
    async () => ({ ...policy, public: [], disabled: [] }),
  ]) {
    answer = a;
    const page = make();
    await Promise.all([page.refresh(), page.refresh()]);
    offers(page, ALL);
  }
  assert.equal(hits, 4, "two asks at once are one");
  // a pause holds through an error and offline, on the next page too, until it is lifted
  answer = async () => policy;
  const now = make();
  await now.refresh();
  offers(now, ["baseball", "speed"]);
  answer = async () => Promise.reject(new Error("down"));
  await now.refresh();
  offers(now, ["baseball", "speed"]);
  online = false;
  offers(make(), ["baseball", "speed"]);
  assert.equal(make().disabled("power"), true);
  online = true;
  answer = async () => ({ ...policy, disabled: [] });
  await now.refresh();
  offers(now, ALL);
  // the build before 4.0 asks nothing and goes by the account
  const before = hits;
  const old = make(false);
  await old.refresh();
  assert.deepEqual(old.visible({ modes: ["speed", "power"] }), [
    "power",
    "speed",
  ]);
  assert.deepEqual(old.visible(null), []);
  assert.equal(hits, before);
});
test("a first match unlocks Home", () => {
  const store = new Map();
  const now = availability({ stage4: true, store, base: () => null });
  assert.equal(now.returning(), false);
  store.set("handProgress", { throws: 9 });
  assert.equal(now.returning(), false);
  store.set("handProgress", { finished: true });
  assert.equal(now.returning(), true);
  store.clear();
  store.set("throwsMade", 1);
  assert.equal(now.returning(), true);
});
test("the release Preview label is present before a network answer, including setup after a reload", () => {
  const mod = { id: "power", betaOnRelease: true };
  const make = (stage4) =>
    availability({ stage4, store: new Map(), base: () => null });
  assert.equal(make(true).present(mod).beta, true);
  assert.equal(make(true).present({ id: "baseball" }).beta, false);
  assert.equal(make(false).present(mod).beta, undefined);
});
