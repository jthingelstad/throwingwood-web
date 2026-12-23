// The game modes' badges (backend/api/API.md "Mode badges"): what each counts, who is told
// of them, and the tool that counts the games from before there were any.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MODE_BADGES,
  countModeBadges,
  createModeBadges,
  gameOfRow,
  liveBadges,
  rankAt,
} from "../../backend/api/mode-badges.mjs";
import { withResigned, withRival } from "../../backend/api/mode-games.mjs";
import { grantModes, revokeModes } from "../../backend/api/modes-flag.mjs";
import { VARIANTS } from "../../backend/pitch-server/variants.mjs";
import { servedList } from "../../src/badges/served.js";
import { badgesOver } from "../../tools/badges-list.mjs";
import { backfillModeBadges } from "../../tools/mode-badges-backfill.mjs";
import { T0, setup } from "./pitch-setup.mjs";

const HOUR = 3600 * 1000;
const badge = (id) => MODE_BADGES.badges.find((b) => b.id === id);
let made = 0;
const game = (variant, facts, more = {}) => ({
  sk: `g${++made}`,
  variant,
  game: variant === "speed" ? "kingrace" : null,
  at: T0 + made * 60_000,
  facts: { result: "won", resigned: false, ...facts },
  people: [],
  ...more,
});
const counts = (games, zone) =>
  Object.fromEntries(
    Object.entries(countModeBadges(games, { zone })).map(([id, x]) => [
      id,
      x.count,
    ]),
  );

test("the list is whole: groups, words, levels that go one way, ids of its own", () => {
  const kubb = new Set(servedList(null, badgesOver()).badges.map((b) => b.id));
  const ids = MODE_BADGES.badges.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length);
  const groups = new Map(MODE_BADGES.groups.map((g) => [g.id, g]));
  for (const g of groups.values())
    assert.ok(!g.variant || VARIANTS.includes(g.variant), g.id);
  for (const b of MODE_BADGES.badges) {
    assert.ok(!kubb.has(b.id), `${b.id} is one of Kubb's`);
    assert.ok(groups.has(b.group) && b.name && b.words, b.id);
    const { beginner, club, pro } = b.levels;
    if (b.count.how === "best") {
      assert.ok(beginner > club && club > pro && pro > 0, b.id);
      assert.equal(b.unit.length, 2);
    } else assert.ok(0 < beginner && beginner < club && club < pro, b.id);
  }
});

test("a badge not marked live is left out, and so is a group with none", () => {
  const waiting = (b) => b.group === "many" || b.id === "photoFinish";
  const live = liveBadges({
    ...MODE_BADGES,
    badges: MODE_BADGES.badges.map((b) =>
      waiting(b) ? { ...b, live: undefined } : b,
    ),
  });
  assert.equal(live.badges.length, 21);
  assert.ok(!live.badges.some(waiting));
  assert.deepEqual(
    live.groups.map((g) => g.id),
    MODE_BADGES.groups.map((g) => g.id).filter((id) => id !== "many"),
  );
});

test("players have all 26 badges, and no level pays chips", () => {
  assert.equal(MODE_BADGES.badges.length, 26);
  assert.deepEqual(liveBadges(MODE_BADGES), MODE_BADGES);
  assert.equal(MODE_BADGES.pays, false);
});

test("each way of counting", () => {
  const g = [
    game("baseball", { how: "nine", biggestInning: 5, behind: 3 }),
    game("baseball", { how: "resigned", behind: 4, shutout: true }),
    game("baseball", { result: "lost", how: "nine", biggestInning: 4 }),
    game("power", { how: "king", moves: 0, shieldsHeld: 2 }),
    game("power", { how: "king", moves: 3, boughtBomb: 2, boughtLowg: 0 }),
    game("power", { result: "lost", moves: 2, boughtBomb: 1, boughtShield: 1 }),
    game("power", { how: "king", shieldsHeld: 3, bombBest: 3 }),
  ];
  const n = counts(g);
  assert.deepEqual(
    [n.baseballPlayed, n.baseballWon, n.bigInning, n.shutout, n.rally],
    [2, 2, 1, 1, 1],
  );
  assert.deepEqual(
    [n.notToday, n.fullArsenal, n.boom, n.bareHands],
    [5, 2, 1, 1],
  );
  // facts the engine does not give yet count nothing
  const many = { game: "many" };
  const before = counts([game("speed", {}, many)]);
  assert.deepEqual(
    [before.lastOneIn, before.knockout, before.notACrack, before.twoAtOnce],
    [1, 0, 0, 0],
  );
  const after = counts([
    game("speed", { ko: 2, cracksTaken: 0, mostDown: 2 }, many),
  ]);
  assert.deepEqual(
    [after.knockout, after.notACrack, after.twoAtOnce, after.onYourMarks],
    [2, 1, 1, null],
  );
});

test("a race's badges: the fewest batons, and a finish against a person", () => {
  const race = (facts) => game("speed", { finished: true, ...facts });
  const g = [
    race({ batons: 15, vsBot: "pro" }),
    race({ batons: 6, finished: false }),
    race({ batons: 12, rivalDown: 5 }),
    race({ batons: 30, rivalDown: 4 }),
    race({ batons: 30, rivalDown: 5, vsBot: "club" }),
  ];
  const n = counts(g);
  assert.deepEqual(
    [n.nothingWasted, n.photoFinish, n.beatTheProBot],
    [12, 1, 1],
  );
  const { earned, rank } = countModeBadges(g).nothingWasted;
  assert.equal(rank, 2);
  assert.deepEqual(earned, {
    beginner: Math.floor(g[0].at / 1000),
    club: Math.floor(g[2].at / 1000),
  });
  const best = badge("nothingWasted");
  const { beginner, pro } = best.levels;
  assert.deepEqual(
    [null, beginner + 1, beginner, pro, 1].map((c) => rankAt(best, c)),
    [0, 0, 1, 3, 3],
  );
});

test("a race lost was still raced; one given up was not", () => {
  const lost = { result: "lost", finished: false };
  const n = counts([
    game("speed", lost),
    game("speed", { ...lost, resigned: true }),
  ]);
  assert.deepEqual([n.onYourMarks, n.firstToTheKing], [1, 0]);
});

test("a race's winner is told how near the nearest rival still racing was", () => {
  const won = { result: "won", finished: true };
  const near = (others) => withRival(won, others).rivalDown;
  assert.equal(near([{ down: 3 }]), 3);
  // both down to the king, whether or not the second king fell
  assert.equal(near([{ down: 5 }, { down: 2 }]), 5);
  assert.equal(near([{ down: 5, finished: true }]), 5);
  for (const gone of [{ earlyKing: true }, { left: true }, { resigned: true }])
    assert.equal(near([{ down: 5, ...gone }]), undefined);
  for (const facts of [
    { ...won, result: "lost" },
    { ...won, finished: false },
    { result: "won", runs: 7 },
  ])
    assert.equal(withRival(facts, [{ down: 5 }]), facts);
});

test("the other racer's resignation is told in a race of two alone", () => {
  const facts = { result: "won", how: "last", lanes: 2 };
  const told = (f, others) => withResigned(f, others).rivalResigned;
  assert.equal(told(facts, [{ resigned: true }]), true);
  assert.equal(withResigned(facts, [{ resigned: false }]), facts);
  // a race of more went on without them, and another mode's `how` says it already
  const more = [{ resigned: true }, { resigned: false }];
  assert.equal(told({ ...facts, lanes: 3 }, more), undefined);
  assert.equal(told({ result: "won" }, [{ resigned: true }]), undefined);
});

test("across the modes: Kubb is one, by day, by person and by the Pro bot", () => {
  // 11 PM and, two hours on, 1 AM in Chicago: one UTC day, two of the player's
  const eleven = Date.UTC(2026, 11, 23, 5);
  const pro = { vsBot: "pro" };
  const g = [
    game("kubb", pro, { at: eleven, people: ["ann"] }),
    game("power", pro, { at: eleven + 2 * HOUR, people: ["ann", "ben"] }),
    game(
      "baseball",
      { result: "lost" },
      { at: eleven + 3 * HOUR, people: ["ben"] },
    ),
    game(
      "speed",
      { result: "lost", resigned: true },
      { at: eleven + 48 * HOUR },
    ),
  ];
  const n = counts(g, "America/Chicago");
  assert.deepEqual(
    [n.allRounder, n.grandSlam, n.gameNight, n.bestOfFriends, n.giantKiller],
    [3, 2, 2, 2, 2],
  );
  assert.equal(counts(g, "UTC").gameNight, 3);
});

test("across the modes: a resigned game is finished in none of them", () => {
  const with_ = (facts) => {
    const n = counts(
      ["kubb", "power", "baseball"].map((v, i) =>
        game(v, i ? facts : {}, { at: 1000 + i, people: ["ann"] }),
      ),
      "UTC",
    );
    return [n.allRounder, n.gameNight, n.bestOfFriends];
  };
  assert.deepEqual(with_({ result: "lost" }), [3, 3, 3]);
  assert.deepEqual(with_({ result: "lost", resigned: true }), [1, 1, 1]);
  assert.deepEqual(with_({ result: "won", how: "resigned" }), [1, 1, 1]);
});

test("only a checked game with facts, against somebody else, is one", () => {
  const seats = { A: [{ acct: "me" }], B: [{ acct: "you" }] };
  const row = {
    sk: "x",
    variant: "speed",
    over: true,
    checked: true,
    side: "A",
    seats,
    facts: { result: "won" },
  };
  const got = gameOfRow(row);
  assert.deepEqual([got.game, got.people], ["kingrace", ["you"]]);
  for (const no of [
    { over: false },
    { checked: undefined },
    { checked: false },
    { checked: false, old: true },
    { facts: undefined },
    { seats: { A: seats.A, B: seats.A } },
  ])
    assert.equal(gameOfRow({ ...row, ...no }), null);
});

// ---------- the account's ----------

const both = (name, fn) => {
  for (const kind of ["memory", "dynamo"])
    test(`${kind}: ${name}`, () =>
      fn(
        setup({
          kind,
          runBadges: async () => {
            throw new Error("the reel function is not asked");
          },
        }),
      ));
};

const pad = (x, n) => String(x).padStart(n, "0");
let n = 0;
// a finished pitch game on each player's account, as mode-games.mjs keeps it
async function played(s, { variant = "power", A, B = [], facts, ...more }) {
  n += 1;
  const at = s.now() + n * 60_000;
  const sk = `mode-game#${variant}#${pad(at, 13)}#k7m2qx4p#${pad(T0, 13)}#${pad(n, 4)}`;
  const seats = {
    A: A.map((acct) => ({ acct, tag: null })),
    B: B.map((acct) => ({ acct, tag: null })),
  };
  for (const side of ["A", "B"])
    for (const id of new Set(side === "A" ? A : B))
      await s.store.put({
        pk: `acct#${id}`,
        sk,
        variant,
        started: at,
        at,
        over: true,
        checked: true,
        side,
        seats,
        facts: facts[side],
        ...more,
      });
  return sk;
}
const won = { result: "won", how: "king", resigned: false };
const lost = { ...won, result: "lost" };
const mine = async (s, who, query = "variant=any") => {
  const r = await s.call("GET", "/account/badges", {
    cookie: who.cookie,
    query,
  });
  return r;
};
const only = (list, id) => list.badges.find((b) => b.id === id);
const rowsOf = (s, id) => s.store.query(`acct#${id}`, "mode-badge#");

both(
  "only an account with a mode is told of them, its own modes' alone",
  async (s) => {
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    const plain = (await mine(s, a, "")).body;
    assert.equal((await mine(s, a)).json.error, "variant");
    await grantModes(s.store, a.id, ["power"], { now: s.now });
    await played(s, { A: [a.id], B: [b.id], facts: { A: won, B: lost } });
    const { status, json } = await mine(s, a);
    assert.equal(status, 200);
    assert.deepEqual(
      json.groups.map((g) => g.id),
      ["power", "across"],
    );
    const got = only(json, "powerWon");
    assert.deepEqual(
      [got.count, got.level, got.icon],
      [1, "beginner", "/art/modes/powerWon-{level}-{size}.png"],
    );
    assert.ok(got.earned.beginner < 1e11);
    assert.equal(only(json, "baseballWon"), undefined);
    assert.equal(json.levels, 2);
    // Kubb's own answer, the player's page and card are as they were
    assert.equal((await mine(s, a, "")).body, plain);
    const tag = (
      await s.call("GET", "/account", { cookie: a.cookie })
    ).json.account.tag.slice(1);
    for (const cookie of [undefined, a.cookie, b.cookie]) {
      const page = await s.call("GET", `/tag/${tag}`, { cookie });
      assert.ok(!/power|mode/i.test(page.body), page.body);
    }
    // who it was played with has them only with the mode
    assert.deepEqual(
      [(await mine(s, b)).status, await rowsOf(s, b.id)],
      [403, []],
    );
    assert.equal((await mine(s, a, "variant=baseball")).json.error, "variant");
    assert.equal((await mine(s, a, "variant=golf")).json.error, "bad-variant");
    await revokeModes(s.store, a.id, null, { now: s.now });
    assert.equal((await mine(s, a)).json.error, "variant");
  },
);

both(
  "a level is never taken away, and a recount changes nothing",
  async (s) => {
    const { id } = await s.signIn("a@example.com");
    const badges = createModeBadges({ store: s.store, now: s.now });
    const key = await played(s, { A: [id], facts: { A: won } });
    const { brought } = await badges.settle(id, { game: key });
    assert.deepEqual(brought, [
      { id: "powerPlayed", level: "beginner" },
      { id: "powerWon", level: "beginner" },
    ]);
    const rows = await rowsOf(s, id);
    assert.deepEqual((await badges.settle(id, { game: key })).changes, []);
    assert.deepEqual(await rowsOf(s, id), rows);
    // counted already when the badges were read first, they are still this game's
    assert.deepEqual((await badges.settle(id, { game: key })).brought, brought);
    // a second win brings no level
    const next = await played(s, { A: [id], facts: { A: won } });
    assert.deepEqual((await badges.settle(id, { game: next })).brought, []);
    // the games gone, the level stays
    for (const sk of [key, next])
      await s.store.atomic([{ pk: `acct#${id}`, sk, remove: true }]);
    await badges.settle(id);
    const kept = (await rowsOf(s, id)).find((r) => r.id === "powerWon");
    assert.deepEqual([kept.count, kept.level], [null, "beginner"]);
    assert.ok(kept.earned.beginner);
    // and a later game does not bring what was there before it
    const later = await played(s, { A: [id], facts: { A: won } });
    assert.deepEqual((await badges.settle(id, { game: later })).brought, []);
  },
);

both(
  "a level across the modes that resigned games brought stays",
  async (s) => {
    const { id } = await s.signIn("a@example.com");
    const badges = createModeBadges({ store: s.store, now: s.now });
    const gone = { result: "lost", resigned: true };
    await played(s, { A: [id], facts: { A: gone } });
    await badges.settle(id);
    const night = async () =>
      (await rowsOf(s, id)).find((r) => r.id === "gameNight");
    // as it was counted before: two modes in a day, one of them resigned
    await s.store.put({
      pk: `acct#${id}`,
      sk: "mode-badge#gameNight",
      id: "gameNight",
      count: 2,
      level: "beginner",
      earned: { beginner: 1 },
      changed: 1,
      rev: 1,
    });
    await played(s, { variant: "baseball", A: [id], facts: { A: won } });
    await badges.settle(id);
    const { count, level, earned } = await night();
    assert.deepEqual([count, level, earned], [1, "beginner", { beginner: 1 }]);
  },
);

both(
  "an account with one mode has its group and the one across them, and no other is named",
  async (s) => {
    const a = await s.signIn("a@example.com");
    await grantModes(s.store, a.id, ["baseball"], { now: s.now });
    await played(s, { variant: "baseball", A: [a.id], facts: { A: won } });
    const { json, body } = await mine(s, a);
    assert.deepEqual(
      json.groups.map((g) => g.id),
      ["baseball", "across"],
    );
    assert.deepEqual(
      [...new Set(json.badges.map((b) => b.group))],
      ["baseball", "across"],
    );
    assert.equal(only(json, "allRounder").levels.pro, 4);
    const others = MODE_BADGES.groups.filter(
      (g) => !["baseball", "across"].includes(g.id),
    );
    const names = [
      ...others.flatMap((g) => [g.id, g.name, g.variant]),
      ...MODE_BADGES.badges
        .filter((b) => others.some((g) => g.id === b.group))
        .map((b) => b.id),
      "speed",
      "race",
    ];
    const exported = await s.call("GET", "/account/export", {
      cookie: a.cookie,
    });
    for (const text of [body, JSON.stringify(exported.json.modeBadges)])
      for (const name of names)
        assert.ok(!text.toLowerCase().includes(name.toLowerCase()), name);
  },
);

both(
  "a mode taken away and given back has its badges as they were",
  async (s) => {
    const a = await s.signIn("a@example.com");
    const flags = (fn, modes) => fn(s.store, a.id, modes, { now: s.now });
    await flags(grantModes, ["baseball", "power"]);
    await played(s, { A: [a.id], facts: { A: won } });
    const before = only((await mine(s, a)).json, "powerWon");
    assert.equal(before.count, 1);
    await flags(revokeModes, ["power"]);
    s.advance(HOUR);
    const { json } = await mine(s, a);
    assert.deepEqual(
      json.groups.map((g) => g.id),
      ["baseball", "across"],
    );
    assert.equal(only(json, "powerWon"), undefined);
    await flags(grantModes, ["power"]);
    assert.deepEqual(only((await mine(s, a)).json, "powerWon"), before);
  },
);

both("two games checked before either is counted", async (s) => {
  const { id } = await s.signIn("a@example.com");
  const badges = createModeBadges({ store: s.store, now: s.now });
  const play = () => played(s, { A: [id], facts: { A: won } });
  const [first, second] = [await play(), await play()];
  const winner = async (sk) =>
    (await badges.settle(id, { game: sk })).brought.find(
      (b) => b.id === "powerWon",
    )?.level;
  // the first win's, whichever is counted first
  assert.equal(await winner(second), undefined);
  assert.equal(await winner(first), "beginner");
  // the tenth win's alone, of twelve
  const more = [];
  for (let i = 0; i < 10; i++) more.push(await play());
  const got = [];
  for (const sk of more.reverse()) got.push(await winner(sk));
  assert.deepEqual(got.reverse(), [
    ...Array(7).fill(undefined),
    "club",
    undefined,
    undefined,
  ]);
  // an older game checked after them takes no level that was told already
  const [row] = await s.store.query(`acct#${id}`, "mode-game#");
  const sk = "mode-game#power#0000000000001#k7m2qx4p#0#0000";
  await s.store.put({ ...row, sk, at: 1000, started: 1000 });
  assert.equal(await winner(sk), undefined);
});

both("a level an older game brings is told on it", async (s) => {
  const { id } = await s.signIn("a@example.com");
  const badges = createModeBadges({ store: s.store, now: s.now });
  const pk = `acct#${id}`;
  // each game's news as the check writes it (mode-games.mjs countBadges)
  const count = async (sk) => {
    const { brought } = await badges.settle(id, { game: sk });
    await s.store.edit(pk, sk, { set: { badges: brought } });
    return brought.find((b) => b.id === "powerWon")?.level;
  };
  const games = [];
  for (let i = 0; i < 10; i++)
    games.push(await played(s, { A: [id], facts: { A: won } }));
  // the fourth waits for its check, and the others are counted without it
  const late = await s.store.get(pk, games[3]);
  await s.store.edit(pk, late.sk, { unset: ["facts", "checked"] });
  const told = [];
  for (const sk of games) if (sk !== late.sk) told.push(await count(sk));
  assert.deepEqual(told, ["beginner", ...Array(8).fill(undefined)]);
  await s.store.put(late);
  // counted again, as after a failure, it says the same
  assert.equal(await count(late.sk), "club");
  assert.equal(await count(late.sk), "club");
  // and no other game says it
  assert.equal(await count(games[9]), undefined);
  const [row] = (await rowsOf(s, id)).filter((r) => r.id === "powerWon");
  assert.deepEqual([row.count, row.level], [10, "club"]);
});

both("two counts at one moment end with every game counted", async (s) => {
  const { id } = await s.signIn("a@example.com");
  const play = () => played(s, { A: [id], facts: { A: won } });
  const first = await play();
  // the second game is checked and counted between the first count's reads and its writes
  let meanwhile = async () => {
    meanwhile = null;
    await play();
    await createModeBadges({ store: s.store, now: s.now }).settle(id);
  };
  const fewer = createModeBadges({
    now: s.now,
    store: {
      ...s.store,
      atomic: async (ops) => {
        await meanwhile?.();
        return s.store.atomic(ops);
      },
    },
  });
  const { brought, changes } = await fewer.settle(id, { game: first });
  const counted = Object.fromEntries(
    (await rowsOf(s, id)).map((r) => [r.id, r.count]),
  );
  assert.equal(counted.powerWon, 2);
  assert.deepEqual(changes, []);
  assert.ok(brought.some((b) => b.id === "powerWon" && b.level === "beginner"));

  // the lower count first, and the higher one refused: it counts again
  let lower = async () => {
    lower = null;
    await createModeBadges({ store: s.store, now: s.now }).settle(id, {
      facts: { [fourth]: { result: "lost" } },
    });
  };
  await play();
  const fourth = await play();
  const more = createModeBadges({
    now: s.now,
    store: {
      ...s.store,
      atomic: async (ops) => {
        await lower?.();
        return s.store.atomic(ops);
      },
    },
  });
  await more.settle(id, { game: fourth });
  const rows = await rowsOf(s, id);
  assert.equal(rows.find((r) => r.id === "powerWon").count, 4);
  assert.equal(rows.find((r) => r.id === "powerPlayed").count, 4);
});

both("the export has them, and deleting the account takes them", async (s) => {
  const a = await s.signIn("a@example.com");
  const out = async () =>
    (await s.call("GET", "/account/export", { cookie: a.cookie })).json;
  assert.equal("modeBadges" in (await out()), false);
  await grantModes(s.store, a.id, ["power"], { now: s.now });
  await played(s, { A: [a.id], facts: { A: won } });
  await mine(s, a);
  const said = (await out()).modeBadges.find((b) => b.id === "powerWon");
  assert.deepEqual([said.count, said.level], [1, "beginner"]);
  await s.call("DELETE", "/account", { cookie: a.cookie });
  assert.deepEqual(await rowsOf(s, a.id), []);
});

both(
  "the backfill says what it would do, does it, and then has nothing to do",
  async (s) => {
    const [a, b, c] = [
      await s.signIn("a@example.com"),
      await s.signIn("b@example.com"),
      await s.signIn("c@example.com"),
    ];
    for (const { id } of [a, b])
      await grantModes(s.store, id, ["speed"], { now: s.now });
    const race = await played(s, {
      variant: "speed",
      A: [a.id],
      B: [b.id],
      facts: {
        A: { ...won, how: "king", finished: true, down: 5, batons: 9 },
        B: { ...lost, how: "king", finished: false, down: 5, batons: 14 },
      },
    });
    // a refused game, and one of a player without a mode
    await played(s, { A: [a.id], checked: false, facts: {} });
    await played(s, { A: [c.id], facts: { A: won } });
    const all = async () =>
      (
        await Promise.all(
          [a, b, c].map(({ id }) => s.store.query(`acct#${id}`)),
        )
      ).flat();
    const before = await all();
    const lines = [];
    const run = (write) =>
      backfillModeBadges({
        store: s.store,
        now: s.now,
        write,
        log: (l) => lines.push(l),
        rules: MODE_BADGES, // as if every badge were live
      });
    const dry = await run(false);
    assert.deepEqual(await all(), before);
    assert.deepEqual([dry.players, dry.races, dry.failed], [2, 1, 0]);
    assert.ok(lines.some((l) => /photoFinish, .*to beginner/.test(l)));
    for (const { id } of [a, b, c])
      assert.ok(!lines.join("\n").includes(id), "it names nobody");
    const said = [...lines];
    lines.length = 0;
    assert.deepEqual(await run(true), dry);
    assert.deepEqual(lines, said);
    const after = await all();
    assert.equal((await s.store.get(`acct#${a.id}`, race)).facts.rivalDown, 5);
    assert.deepEqual(await rowsOf(s, c.id), []);
    assert.deepEqual(
      after.filter((r) => !/^mode-(badge|game)#/.test(r.sk)),
      before.filter((r) => !/^mode-game#/.test(r.sk)),
    );
    const again = await run(true);
    assert.deepEqual([again.races, again.changes], [0, 0]);
    assert.deepEqual(await all(), after);
  },
);
