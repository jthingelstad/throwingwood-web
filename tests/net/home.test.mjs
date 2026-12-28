// Home in one call (src/net/home.ts): one ask answers every part the home shows, and an
// api without it is asked as before. Nothing here talks to a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOME_FRESH_MS, MODES_FRESH_MS, homeCall } from "../../src/net/home.ts";
import { createReadCache } from "../../src/net/read-cache.ts";
import { accountApi } from "../../src/net/account.ts";
import { chipsApi } from "../../src/net/chips.ts";
import { badgesApi } from "../../src/net/badges.ts";
import { findingApi } from "../../src/net/finding.ts";
import { homeGames, homeOnline } from "../../src/modes/online-games.ts";

const base = "https://play.test/api/";
const pitch = (code, over = {}) => ({ code, tag: null, ...over });
const HOME = {
  account: { id: "a1", card: { name: "Kai" } },
  here: true,
  modes: { engine: "4.1", public: ["speed"], disabled: [], beta: [] },
  backyard: null,
  chips: { balance: 70, news: [], modes: [] },
  badges: { badges: [], levels: 0 },
  modeBadges: { groups: [], badges: [], levels: 0 },
  pitches: [
    pitch("k7m2qx4p"),
    pitch("b7m2qx4p", { variant: "speed" }),
    pitch("c7m2qx4p", { variant: "power" }),
  ],
  games: {
    kubb: { games: [{ n: 1 }], next: null },
    speed: { games: [{ n: 4 }], next: "more" },
  },
};

// an api that answers `routes` ("account/home": body, or a status), and what it was asked
function setUp(routes) {
  let t = 1_000_000;
  const now = () => t;
  const asked = [];
  const fetch = async (url) => {
    const call = new URL(url).pathname.replace("/api/", "");
    asked.push(call);
    const a = routes[call] ?? 404;
    const status = typeof a === "number" ? a : 200;
    return new Response(
      JSON.stringify(status === 200 ? a : { error: "no", message: "No." }),
      { status, headers: { "content-type": "application/json" } },
    );
  };
  const cache = createReadCache({ storage: null, now });
  let heard;
  const written = (fn) => {
    heard = fn;
    return () => {};
  };
  const opts = { base, fetch, cache, now, written };
  const read = { cached: true, cache };
  return {
    asked,
    home: homeCall(opts),
    later: (ms) => (t += ms),
    wrote: (call) => heard({ call }),
    me: () => accountApi({ base, fetch }).me(read),
    chips: () => chipsApi({ base, fetch }).mine(read),
    badges: () => badgesApi({ base, fetch }).mine(read),
    pitches: () => findingApi({ base, fetch }).myPitches(read),
  };
}
const never = () => assert.fail("asked by itself");

test("one call answers every part of the home", async () => {
  const s = setUp({ "account/home": HOME });
  s.home.start();
  s.home.start();
  assert.equal((await s.me()).id, "a1");
  s.home.follow("a1");
  assert.equal((await s.chips()).balance, 70);
  assert.ok(await s.badges());
  // the You tab's, whatever is played on them
  assert.deepEqual(
    (await s.pitches()).map((p) => p.code),
    ["k7m2qx4p", "b7m2qx4p", "c7m2qx4p"],
  );
  assert.deepEqual(await s.home.modes(never), HOME.modes);
  const whose = { whose: "a1" };
  assert.deepEqual(
    await s.home.part("modeBadges", never, whose),
    HOME.modeBadges,
  );
  assert.deepEqual(await homeGames(s.home, "kubb", "a1"), HOME.games.kubb);
  // a mode never played has an empty page
  assert.deepEqual((await homeGames(s.home, "power", "a1")).games, []);
  assert.deepEqual(await homeOnline(s.home, "speed", "a1"), {
    games: [{ n: 4 }],
    pitches: [HOME.pitches[1]],
  });
  // there are more of them than its first page
  assert.equal(await homeOnline(s.home, "speed", "a1", { whole: true }), null);
  assert.deepEqual(s.asked, ["account/home"]);
});

test("a part goes stale, the modes later", async () => {
  const s = setUp({ "account/home": HOME });
  s.home.start();
  await s.me();
  s.later(HOME_FRESH_MS);
  assert.equal(await s.home.part("chips", async () => "own"), "own");
  assert.deepEqual(await s.home.modes(never), HOME.modes);
  s.later(MODES_FRESH_MS);
  // asked for again, in one call of the whole home
  assert.deepEqual(await s.home.modes(never), HOME.modes);
  assert.deepEqual(s.asked, ["account/home", "account/home"]);
});

test("a write makes the parts old at once, on their way or in", async () => {
  const s = setUp({ "account/home": HOME });
  s.home.start();
  await s.me();
  s.wrote("account/language");
  assert.deepEqual(await s.home.part("chips", never), HOME.chips);
  s.wrote("account/chips/buy");
  assert.equal(await s.home.part("chips", async () => "own"), "own");
  assert.deepEqual(await s.home.modes(never), HOME.modes);
  const other = setUp({ "account/home": HOME });
  other.home.start();
  const chips = other.home.part("chips", async () => "own");
  other.wrote("account/chips/buy");
  assert.equal(await chips, "own");
  assert.deepEqual(other.asked, ["account/home"]);
});

test("signed out it answers the modes alone, and nothing more is asked", async () => {
  const s = setUp({ "account/home": { account: null, modes: HOME.modes } });
  s.home.start();
  assert.equal(await s.me(), null);
  s.home.follow(null);
  assert.equal(await s.chips(), null);
  assert.deepEqual(await s.pitches(), []);
  assert.deepEqual(await s.home.modes(never), HOME.modes);
  assert.deepEqual(s.asked, ["account/home"]);
});

test("a sign-in asks once more, for the account that is here now", async () => {
  const routes = { "account/home": { account: null, modes: HOME.modes } };
  const s = setUp(routes);
  s.home.start();
  await s.me();
  // never another account's part
  assert.equal(
    await s.home.part("chips", async () => "own", { whose: "a1" }),
    "own",
  );
  routes["account/home"] = HOME;
  s.home.follow("a1");
  assert.equal(
    (await s.home.part("chips", never, { whose: "a1" })).balance,
    70,
  );
  s.home.follow("a1");
  assert.deepEqual(s.asked, ["account/home", "account/home"]);
});

test("a part the api could not read is asked for by itself", async () => {
  const s = setUp({
    "account/home": { ...HOME, chips: null, pitches: null },
    "account/chips": { balance: 8 },
    "account/pitches": { pitches: [pitch("k7m2qx4p")] },
  });
  s.home.start();
  assert.equal((await s.chips()).balance, 8);
  assert.equal((await s.pitches()).length, 1);
  assert.deepEqual(s.asked.sort(), [
    "account/chips",
    "account/home",
    "account/pitches",
  ]);
});

test("an api from before the call is asked for each part; one that is down is not", async () => {
  const old = setUp({ account: { account: HOME.account }, modes: HOME.modes });
  old.home.start();
  assert.equal((await old.me()).id, "a1");
  assert.equal(await old.home.modes(async () => "own"), "own");
  assert.equal(await homeGames(old.home, "kubb", "a1"), null);

  const down = setUp({ "account/home": 500 });
  down.home.start();
  await assert.rejects(down.me());
  await assert.rejects(down.home.part("chips", never));
  assert.deepEqual([...new Set(down.asked)], ["account/home"]);
});

test("a Backyard is made already: whoever comes first is not asked to make it", async () => {
  globalThis.location ??= new URL("http://127.0.0.1/p/k7m2qx4p");
  const { Pitch } = await import("../../src/net/pitch.ts");
  const come = async (rec) => {
    const page = Object.create(Pitch.prototype);
    page.code = "k7m2qx4p";
    page.finding = { pitchRecord: async () => rec };
    page.broughtHere = () => false;
    await page.movedHere();
    return page.madeWith;
  };
  const rec = { scene: "beach", mode: "open", name: "Kai", tag: "#K7QM3RXT" };
  assert.deepEqual(await come({ ...rec, backyard: true }), {
    scene: "beach",
    open: true,
    name: "Kai",
    tag: "#K7QM3RXT",
  });
  assert.equal(await come(rec), undefined);
  assert.equal(await come(null), undefined);
});
