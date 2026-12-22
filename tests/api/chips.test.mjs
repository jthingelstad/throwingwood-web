// Chips in the api (backend/api/chips.mjs, API.md "Chips"): what a match pays by its
// opponent, the baseline kubbs left standing and the run of wins; a match kept once is
// paid once; the first five matches of the player's own day pay; a badge level reached
// since chips began pays once; nothing from before `start`; a zone changed mid-day keeps
// the day's end. On the accounts table in memory and over DynamoDB on a fake. The
// engine's jobs are a fake here.
import { createModeChips } from "../../backend/api/mode-chips.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { createBadges } from "../../backend/api/badges.mjs";
import {
  CHIPS_RULES,
  createChips,
  levelsHeld,
  chipsFields,
  whoResigned,
  matchChips,
  dayEnds,
  nextMidnight,
  zoneOf,
  ledgerMatch,
} from "../../backend/api/chips.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const START = Date.UTC(2026, 11, 14, 0, 0, 0);
const RULES = { ...CHIPS_RULES, start: new Date(START).toISOString() };
// 10 AM Central on Monday, December 14, 2026
const T0 = Date.UTC(2026, 11, 14, 16, 0, 0);
const ID = "AbCdEfGhIjKlMnOp";

// The engine's facts job, faked: the next match's result is `next` (the person's seat
// A1, against a bot on B1, or a person when `person`).
function setup({ kind = "memory" } = {}) {
  let t = T0;
  const now = () => t;
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store = fake
    ? dynamoAccountsStore({ client: fake, table: "accounts", now })
    : memoryAccountsStore({ now });
  const next = {
    result: "won",
    how: "king",
    knocked: 2,
    level: "club",
    person: false,
    resigned: false,
    turns: 12,
  };
  const runBadges = async (job) => {
    if (job.facts) {
      const won = next.result === "won";
      const seat = (side, s, extra) => ({
        date: job.facts.date,
        season: "2026-12",
        where: job.facts.where,
        side,
        seat: s,
        name: "Someone",
        key: `member-${side}${s}`,
        bot: false,
        result: (side === "A") === won ? "won" : "lost",
        how: next.how,
        doubles: 0,
        ...extra,
      });
      const a = seat("A", 1, {
        vsBot: next.person ? undefined : next.level,
        resigned: next.resigned,
      });
      const b = next.person
        ? seat("B", 1, {})
        : seat("B", 1, { bot: true, level: next.level });
      return {
        ok: true,
        engine: "3.0.5",
        match: {
          winner: won ? "A" : "B",
          how: next.how,
          turns: next.turns,
          people: { A: 1, B: next.person ? 1 : 0 },
          // the base kubbs each side knocked down: B knocked `knocked` of A's
          score: {
            A: { base: won ? 5 : 2, field: 4 },
            B: { base: won ? next.knocked : 5, field: 3 },
          },
        },
        seats: [a, b],
      };
    }
    return {
      ok: true,
      engine: "3.0.5",
      adornments: [10, 30, 60],
      counts: job.count.players.map((recs) => ({
        badges: [
          {
            id: "played",
            count: recs.length,
            level:
              recs.length >= 3 ? "club" : recs.length >= 1 ? "beginner" : null,
          },
        ],
      })),
    };
  };
  const badges = createBadges({
    store,
    pitches: null,
    runBadges,
    now,
    chipsRules: RULES,
  });
  // an account's tag (no email row: no first-N badge's place in line here)
  const made = store.put({ pk: `acct#${ID}`, sk: "tag", tag: "#S896RT4C" });
  let n = 0;
  const play = async (extra = {}, { beta = false } = {}) => {
    await made;
    Object.assign(next, extra);
    t += 60 * 1000; // a minute between matches, so the newest payment sorts first
    return badges.deviceGame({
      acct: ID,
      beta,
      g: {
        mode: "solo",
        engine: "3.0.5",
        start: `start-${++n}`,
        actions: [],
      },
    });
  };
  return {
    store,
    fake,
    badges,
    chips: badges.chips,
    play,
    next,
    setTime: (ms) => (t = ms),
    now,
  };
}

test("a match's chips: played, the win by opponent, kubbs standing, the run", () => {
  const rec = (extra) => ({ result: "won", opponent: "club", ...extra });
  // a squeaker and a sweep against each opponent (the table Jamie approved)
  const pay = (opponent, standing) =>
    matchChips(rec({ opponent, standing })).amount;
  assert.equal(pay("beginner", 0), 15);
  assert.equal(pay("beginner", 5), 20);
  assert.equal(pay("club", 0), 20);
  assert.equal(pay("club", 5), 30);
  assert.equal(pay("pro", 0), 30);
  assert.equal(pay("pro", 5), 50);
  assert.equal(pay("person", 5), 50);
  // a loss pays 10 and ends the run
  assert.deepEqual(matchChips({ result: "lost", opponent: "pro" }, 4), {
    amount: 10,
    parts: { played: 10, won: 0, standing: 0, streak: 0 },
    streak: 0,
  });
  // the third win in a row: +10, and the run's extra stops at the win's own (Jamie,
  // 2026-12-18): 5 against a Beginner Bot, 10 a Club Bot, 20 a Pro Bot or a person
  const third = matchChips(rec({ standing: 3 }), 2);
  assert.deepEqual(third.parts, {
    played: 10,
    won: 10,
    standing: 6,
    streak: 10,
  });
  assert.equal(third.streak, 3);
  assert.equal(matchChips(rec({}), 20).parts.streak, 10);
  assert.equal(matchChips(rec({ opponent: "beginner" }), 20).parts.streak, 5);
  assert.equal(matchChips(rec({ opponent: "beginner" }), 1).parts.streak, 5);
  assert.equal(matchChips(rec({ opponent: "pro" }), 20).parts.streak, 20);
  assert.equal(matchChips(rec({ opponent: "person" }), 3).parts.streak, 15);
  // `streak.cap` stays the ceiling over all, and without `capAtWin` the run is as before
  const old = {
    ...CHIPS_RULES,
    streak: { step: 5, cap: 25 },
  };
  assert.equal(matchChips(rec({}), 20, old).parts.streak, 25);
  assert.equal(
    matchChips(rec({ opponent: "pro" }), 20, {
      ...CHIPS_RULES,
      streak: { step: 5, cap: 15, capAtWin: true },
    }).parts.streak,
    15,
  );
  // a side that resigned earns nothing
  assert.equal(
    matchChips({ result: "lost", resigned: true, opponent: "pro" }).amount,
    0,
  );
});

test("a win the other side gave up early pays for playing, and leaves the run where it was", () => {
  const early = matchChips(
    { result: "won", opponent: "pro", earlyResign: true },
    3,
  );
  assert.deepEqual(early, {
    amount: 10,
    parts: { played: 10, won: 0, standing: 0, streak: 0 },
    streak: 3,
  });
  // from TestFlight, a fifth of the 10
  assert.equal(
    matchChips(
      { result: "won", opponent: "pro", earlyResign: true, beta: true },
      0,
    ).amount,
    12,
  );
  // a resignation from the fourth turn on pays the win and keeps the run going
  const late = matchChips({ result: "won", opponent: "pro" }, 3);
  assert.deepEqual(late.parts, {
    played: 10,
    won: 20,
    standing: 0,
    streak: 15,
  });
  assert.equal(late.streak, 4);
});

test("a match from a TestFlight build adds a fifth, rounded up, as its own part", () => {
  const rec = (extra) => ({
    result: "won",
    opponent: "club",
    beta: true,
    ...extra,
  });
  // 10 + 10 + 6 is 26: a fifth is 5.2, so 6 more
  const won = matchChips(rec({ standing: 3 }));
  assert.deepEqual(won.parts, {
    played: 10,
    won: 10,
    standing: 6,
    streak: 0,
    beta: 6,
  });
  assert.equal(won.amount, 32);
  // the whole payment, the run included: 10 + 20 + 0 + 20 = 50, and 10 more exactly
  assert.equal(matchChips(rec({ opponent: "pro" }), 20).parts.beta, 10);
  // 10 + 5 + 0 + 5 is 20: 4 more
  assert.equal(
    matchChips(rec({ opponent: "beginner", standing: 0 }), 3).parts.beta,
    4,
  );
  // integer arithmetic: 10 + 20 + 0 + 5 is 35, 7 more and never 8
  assert.equal(
    matchChips({ result: "won", opponent: "pro", standing: 0, beta: true }, 1)
      .parts.beta,
    7,
  );
  // a loss: 10 and 2
  assert.equal(matchChips({ result: "lost", beta: true }).amount, 12);
  // a resignation earns nothing, the bonus included
  assert.deepEqual(
    matchChips({ result: "lost", resigned: true, beta: true }).parts,
    { played: 0, won: 0, standing: 0, streak: 0 },
  );
  // anything but true is no beta build
  assert.equal("beta" in matchChips(rec({ beta: "yes" })).parts, false);
});

test("chipsFields: a person when the other team has one, kubbs standing on a king win", () => {
  const match = {
    how: "king",
    people: { A: 1, B: 0 },
    score: { A: { base: 5 }, B: { base: 2 } },
  };
  assert.deepEqual(
    chipsFields(match, { side: "A", result: "won", vsBot: "pro" }),
    { opponent: "pro", standing: 3 },
  );
  assert.deepEqual(
    chipsFields(
      { ...match, people: { A: 1, B: 2 } },
      { side: "A", result: "won", vsBot: "pro" },
    ),
    { opponent: "person", standing: 3 },
  );
  // no margin for a resignation or a king toppled early; a resignation before the
  // fourth turn is marked early (Jamie, 2026-12-18)
  assert.deepEqual(
    chipsFields(
      { ...match, how: "resigned", turns: 4 },
      { side: "A", result: "won", vsBot: "club" },
    ),
    { opponent: "club", standing: null },
  );
  for (const turns of [1, 3, undefined])
    assert.deepEqual(
      chipsFields(
        { ...match, how: "resigned", turns },
        { side: "A", result: "won", vsBot: "club" },
      ),
      { opponent: "club", standing: null, earlyResign: true },
    );
  // the side that resigned is not marked: it earns nothing anyway
  assert.deepEqual(
    chipsFields(
      { ...match, how: "resigned", turns: 2 },
      { side: "B", result: "lost", vsBot: undefined },
    ),
    { opponent: "person", standing: null },
  );
  // the seat's own `turns` when the match's is missing
  assert.deepEqual(
    chipsFields(
      { ...match, how: "resigned" },
      { side: "A", result: "won", vsBot: "club", turns: 9 },
    ),
    { opponent: "club", standing: null },
  );
  assert.deepEqual(
    chipsFields(match, { side: "B", result: "lost", vsBot: undefined }),
    { opponent: "person", standing: null },
  );
});

test("the player's midnight, across daylight saving and zones", () => {
  // 10 AM Central in December (UTC-6): midnight is 06:00 UTC the next day
  assert.equal(
    nextMidnight(T0, "America/Chicago"),
    Date.UTC(2026, 11, 15, 6, 0, 0),
  );
  // 11 PM on March 13, 2027 Central (UTC-6), the night clocks go forward: midnight is
  // still 06:00 UTC on March 14 (the change is at 2 AM)
  assert.equal(
    nextMidnight(Date.UTC(2027, 2, 14, 5, 0, 0), "America/Chicago"),
    Date.UTC(2027, 2, 14, 6, 0, 0),
  );
  // that afternoon, in CDT (UTC-5): midnight is 05:00 UTC
  assert.equal(
    nextMidnight(Date.UTC(2027, 2, 14, 18, 0, 0), "America/Chicago"),
    Date.UTC(2027, 2, 15, 5, 0, 0),
  );
  // Cairo moves its clocks forward at midnight (April 30, 2027): there is no 00:00, so
  // the day starts at the jump, 01:00 local, 22:00 UTC
  assert.equal(
    nextMidnight(Date.parse("2027-04-29T10:00:00Z"), "Africa/Cairo"),
    Date.parse("2027-04-29T22:00:00Z"),
  );
  // and on a plain day Cairo's midnight is 22:00 UTC (UTC+2) or 21:00 (UTC+3)
  assert.equal(
    nextMidnight(Date.parse("2027-01-10T10:00:00Z"), "Africa/Cairo"),
    Date.parse("2027-01-10T22:00:00Z"),
  );
  assert.equal(
    nextMidnight(Date.parse("2027-06-10T10:00:00Z"), "Africa/Cairo"),
    Date.parse("2027-06-10T21:00:00Z"),
  );
  // 11:30 PM on October 31, 2026 (CDT), the night clocks go back: 05:00 UTC
  assert.equal(
    nextMidnight(Date.UTC(2026, 10, 1, 4, 30, 0), "America/Chicago"),
    Date.UTC(2026, 10, 1, 5, 0, 0),
  );
  // Tokyo (UTC+9): 16:00 UTC is 1 AM on the 15th there; midnight is 15:00 UTC the 15th
  assert.equal(
    nextMidnight(T0, "Asia/Tokyo"),
    Date.UTC(2026, 11, 15, 15, 0, 0),
  );
  // exactly at midnight, the next one
  const m = Date.UTC(2026, 11, 15, 6, 0, 0);
  assert.equal(nextMidnight(m, "America/Chicago"), m + 24 * 3600 * 1000);
  assert.equal(zoneOf("Europe/Stockholm"), "Europe/Stockholm");
  assert.equal(zoneOf("Not/AZone"), null);
  assert.equal(zoneOf("../etc"), null);
  assert.equal(zoneOf(42), null);
});

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: a match pays once, in the write that keeps it`, async () => {
    const s = setup({ kind });
    assert.equal(await s.play({ knocked: 2 }), "kept");
    // a club win with three standing: 10 + 10 + 6
    let mine = await s.chips.mine(ID);
    // plus the Beginner level of Played, reached with this match: 25
    assert.equal(mine.balance, 26 + 25);
    assert.equal(mine.today.paid, 1);
    assert.equal(mine.today.of, 5);
    assert.equal(mine.today.until, Date.UTC(2026, 11, 15, 6, 0, 0));
    assert.equal(mine.streak, 1);
    assert.equal(mine.preview, true);
    const match = mine.recent.find((r) => r.kind === "match");
    assert.deepEqual(match.parts, {
      played: 10,
      won: 10,
      standing: 6,
      streak: 0,
    });
    assert.equal(match.opponent, "club");
    assert.equal(match.standing, 3);
    // a device match names no pitch (a pitch's match does: ledgerMatch)
    assert.equal("pitch" in match, false);
    const badge = mine.recent.find((r) => r.kind === "badge");
    assert.deepEqual(
      [badge.badge, badge.level, badge.amount],
      ["played", "beginner", 25],
    );
    // the same match sent again keeps nothing and pays nothing
    await s.badges.deviceGame({
      acct: ID,
      g: { mode: "solo", engine: "3.0.5", start: "start-1", actions: [] },
    });
    mine = await s.chips.mine(ID);
    assert.equal(mine.balance, 51);
    assert.equal(mine.today.paid, 1);
    // the match's record carries what it paid from
    const kept = await s.store.query(`acct#${ID}`, "match#");
    assert.equal(kept.length, 1);
    assert.equal(kept[0].rec.opponent, "club");
    assert.equal(kept[0].rec.standing, 3);
  });
}

test("the first five matches of the day pay; the run goes on past them", async () => {
  const s = setup();
  for (let i = 0; i < 7; i++) await s.play({ knocked: 5 });
  let mine = await s.chips.mine(ID);
  // five club wins with none standing: 20, 25, 30, 30, 30 with the run (at most the
  // win's 10)
  const matches = 20 + 25 + 30 + 30 + 30;
  // Played reached Beginner (1) and Club (3): 25 + 50
  assert.equal(mine.balance, matches + 75);
  assert.equal(mine.today.paid, 5);
  assert.equal(mine.streak, 7);
  assert.equal(mine.recent.filter((r) => r.kind === "match").length, 5);
  // past midnight the kubbs come back, and the run's extra is still the win's 10
  s.setTime(Date.UTC(2026, 11, 15, 6, 0, 1));
  await s.play({ knocked: 5 });
  mine = await s.chips.mine(ID);
  assert.equal(mine.today.paid, 1);
  assert.equal(mine.balance, matches + 75 + 10 + 10 + 10);
  // a loss pays 10 and ends the run
  await s.play({ result: "lost" });
  mine = await s.chips.mine(ID);
  assert.equal(mine.streak, 0);
  assert.equal(mine.recent[0].amount, 10);
});

test("the beta bonus rides inside the day's five, and only on the matches that earn it", async () => {
  const s = setup();
  // a club win with none standing from a TestFlight build: 20, and 4 more
  await s.play({ knocked: 5 }, { beta: true });
  let mine = await s.chips.mine(ID);
  const first = mine.recent.find((r) => r.kind === "match");
  assert.equal(first.amount, 24);
  assert.equal(first.parts.beta, 4);
  // the same player on the App Store build: no bonus
  await s.play({ knocked: 5 }, { beta: false });
  mine = await s.chips.mine(ID);
  assert.equal(mine.recent[0].amount, 25);
  assert.equal("beta" in mine.recent[0].parts, false);
  for (let i = 0; i < 3; i++) await s.play({ knocked: 5 }, { beta: true });
  mine = await s.chips.mine(ID);
  assert.equal(mine.today.paid, 5);
  const balance = mine.balance;
  // past the day's five a beta match pays nothing either
  await s.play({ knocked: 5 }, { beta: true });
  mine = await s.chips.mine(ID);
  assert.equal(mine.today.paid, 5);
  assert.equal(mine.balance, balance);
  // the export carries the part
  const out = await s.chips.exportOf(ID);
  assert.equal(
    out.payments.filter((p) => p.kind === "match" && p.parts.beta).length,
    4,
  );
});

test("a resignation pays nothing and leaves the day's kubbs", async () => {
  const s = setup();
  await s.play({ result: "lost", resigned: true, how: "resigned" });
  const mine = await s.chips.mine(ID);
  assert.equal(mine.today.paid, 0);
  assert.equal(mine.recent.filter((r) => r.kind === "match").length, 0);
});

test("a match before chips began pays nothing, but the badge level it reached does", async () => {
  const s = setup();
  s.setTime(START - 3600 * 1000);
  await s.play({});
  let mine = await s.chips.mine(ID);
  // no back-pay for the match; Played's Beginner level, held, pays its 25
  assert.equal(mine.balance, 25);
  assert.equal(mine.recent.filter((r) => r.kind === "match").length, 0);
  s.setTime(T0);
  await s.play({ knocked: 5 });
  mine = await s.chips.mine(ID);
  assert.equal(mine.balance, 25 + 20);
});

test("badges held from before chips pay once, every level up to the one held", async () => {
  const s = setup();
  // a row from before chips: Pro reached, with only the newest level's time kept, and a
  // one-level badge with none
  await s.store.put({
    pk: `acct#${ID}`,
    sk: "badge#throws",
    id: "throws",
    count: 900,
    level: "pro",
    earned: { pro: 1765000000000 },
  });
  await s.store.put({
    pk: `acct#${ID}`,
    sk: "badge#first100",
    id: "first100",
    count: 1,
    level: "one",
  });
  assert.equal(await s.chips.payBadges(ID), 25 + 50 + 100 + 50);
  assert.equal(await s.chips.payBadges(ID), 0);
  const mine = await s.chips.mine(ID);
  assert.equal(mine.balance, 225);
  assert.deepEqual(
    mine.recent
      .filter((r) => r.kind === "badge")
      .map((r) => `${r.badge}.${r.level}`)
      .sort(),
    ["first100.one", "throws.beginner", "throws.club", "throws.pro"],
  );
});

test("levelsHeld: up to the row's level, and any level it says it earned", () => {
  assert.deepEqual(levelsHeld({ level: "club" }), ["beginner", "club"]);
  assert.deepEqual(levelsHeld({ level: "pro" }), ["beginner", "club", "pro"]);
  assert.deepEqual(levelsHeld({ level: "one" }), ["one"]);
  assert.deepEqual(levelsHeld({ level: null }), []);
  assert.deepEqual(levelsHeld({ level: null, earned: { beginner: 5 } }), [
    "beginner",
  ]);
  assert.deepEqual(levelsHeld(null), []);
});

test("a badge level pays once, however often the badges are settled", async () => {
  const s = setup();
  await s.play({ result: "lost" });
  await s.badges.settle(ID);
  await s.chips.payBadges(ID);
  const mine = await s.chips.mine(ID);
  assert.equal(mine.balance, 10 + 25);
  assert.equal(mine.recent.filter((r) => r.kind === "badge").length, 1);
});

test("a zone said mid-day keeps the day's end; the next day is the new zone's", async () => {
  const s = setup();
  await s.play({ knocked: 5 });
  const until = (await s.chips.mine(ID)).today.until;
  assert.equal(until, Date.UTC(2026, 11, 15, 6, 0, 0));
  assert.equal(await s.chips.noteZone(ID, "Asia/Tokyo"), true);
  // said again: nothing written
  assert.equal(await s.chips.noteZone(ID, "Asia/Tokyo"), false);
  assert.equal(await s.chips.noteZone(ID, "not a zone"), false);
  let mine = await s.chips.mine(ID);
  assert.equal(mine.zone, "Asia/Tokyo");
  assert.equal(mine.today.until, until);
  // after the Central day ends the days move to Tokyo's midnight (15:00 UTC), each one 20
  // hours or more after the last: 11 AM there, 7 AM, 3 AM, then midnight
  const hour = 3600 * 1000;
  let last = until;
  for (const hours of [20, 40, 60, 81, 105]) {
    s.setTime(last + 1000);
    await s.play({ knocked: 5 });
    mine = await s.chips.mine(ID);
    assert.equal(mine.today.paid, 1);
    assert.equal(mine.today.until, until + hours * hour);
    last = mine.today.until;
  }
});

test("a day ends at midnight, 20 hours or more after the day before it", () => {
  const at = Date.UTC(2026, 11, 15, 6, 30, 0);
  const midnight = Date.UTC(2026, 11, 16, 6, 0, 0);
  const hour = 3600 * 1000;
  const zone = "America/Chicago";
  // the first day, the day after another, and one after a week away
  for (const last of [undefined, null, at - hour / 2, at - 170 * hour])
    assert.equal(dayEnds(at, zone, last), midnight);
  // the night clocks go forward: 23 hours, and still midnight
  const spring = Date.UTC(2027, 2, 14, 6, 0, 0);
  assert.equal(dayEnds(spring + 1, zone, spring), spring + 23 * hour);
  // a zone whose midnight is near
  assert.equal(dayEnds(at, "Asia/Tokyo", at), at + 20 * hour);
});

test("someone who flies has the five of each of their own days", async () => {
  // Chicago to Tokyo on the 15th (and there at once), playing at eight each evening where they are
  const s = setup();
  const evening = (day, offset) => Date.UTC(2026, 11, day, 20 - offset);
  const days = [
    [evening(14, -6), "America/Chicago"],
    [evening(15, 9), "Asia/Tokyo"],
    [evening(16, 9), "Asia/Tokyo"],
    [evening(17, 9), "Asia/Tokyo"],
    [evening(18, 9), "Asia/Tokyo"],
    // and home again
    [evening(19, -6), "America/Chicago"],
    [evening(20, -6), "America/Chicago"],
  ];
  for (const [at, zone] of days) {
    s.setTime(at);
    await s.chips.noteZone(ID, zone);
    for (let i = 1; i <= RULES.perDay; i++) {
      await s.play({ knocked: 5 });
      assert.equal((await s.chips.mine(ID)).today.paid, i, `${zone} ${at}`);
    }
  }
});

test("a game mode's day is 20 hours or more after its last one too", async () => {
  const s = setup();
  const modes = createModeChips({ store: s.store, now: s.now });
  const until = async () => (await modes.mine(ID, "power")).today.until;
  let n = 0;
  const pay = async () => {
    const row = {
      pk: `acct#${ID}`,
      sk: `mode-game#power#${++n}`,
      variant: "power",
      over: true,
      actions: 40,
    };
    await s.store.put(row);
    const facts = { result: "won" };
    assert.equal(await modes.pay(ID, row, { facts, rev: 1 }), true);
    return until();
  };
  const first = await pay();
  await s.chips.noteZone(ID, "Asia/Tokyo");
  s.setTime(first + 1000);
  assert.equal(await until(), null);
  assert.equal(await pay(), first + 20 * 3600 * 1000);
});

test("a day's five come once in 20 hours, whatever zones are said", async () => {
  const s = setup();
  const hour = 3600 * 1000;
  const zones = Array.from({ length: 24 }, (_, i) =>
    i < 12 ? `Etc/GMT+${i}` : `Etc/GMT-${i - 11}`,
  );
  const ends = new Set();
  const from = s.now();
  for (let h = 0; h < 60; h++) {
    s.setTime(from + h * hour);
    // the zone whose midnight comes next
    const [zone] = zones.toSorted(
      (x, y) => nextMidnight(s.now(), x) - nextMidnight(s.now(), y),
    );
    await s.chips.noteZone(ID, zone);
    await s.play({ knocked: 5 });
    ends.add((await s.chips.mine(ID)).today.until);
  }
  assert.ok(ends.size <= 4, `${ends.size} days in 60 hours`);
});

test("a zone another instance wrote is said back, not taken as stored", async () => {
  const s = setup();
  const other = createChips({ store: s.store, now: s.now, rules: RULES });
  assert.equal(await s.chips.noteZone(ID, "America/Chicago"), true);
  assert.equal(await other.noteZone(ID, "Asia/Tokyo"), true);
  // this instance hears Chicago again: the row says Tokyo, so Chicago is written
  assert.equal(await s.chips.noteZone(ID, "America/Chicago"), true);
  assert.equal((await s.chips.mine(ID)).zone, "America/Chicago");
});

test("export carries the balance and every payment", async () => {
  const s = setup();
  await s.play({ knocked: 5 });
  const out = await s.chips.exportOf(ID);
  assert.equal(out.balance, 45);
  assert.equal(out.payments.length, 2);
});

test("a match the other side resigned early: played only, the run held; later, the win", async () => {
  const s = setup();
  await s.play({ knocked: 5 }); // a club win: 20, the run 1
  await s.play({ how: "resigned", turns: 3, person: true, level: "club" });
  let mine = await s.chips.mine(ID);
  assert.equal(mine.recent[0].amount, 10);
  assert.equal(mine.streak, 1);
  const row = (await s.store.query(`acct#${ID}`, "match#")).find(
    (r) => r.rec.how === "resigned",
  );
  assert.equal(row.rec.earlyResign, true);
  await s.play({ how: "resigned", turns: 4 });
  mine = await s.chips.mine(ID);
  // 10 + 20 and the run's 5
  assert.equal(mine.recent[0].amount, 35);
  assert.equal(mine.streak, 2);
});

test("who may resign: a side with nobody on it leaves a match played, and not won", async () => {
  const s = setup();
  await s.play({ knocked: 5 }); // a club win: 20, the run 1
  const before = await s.chips.mine(ID);
  const others = async () =>
    (await s.store.query(`acct#${ID}`)).filter(
      (r) => r.sk.startsWith("season#") || r.sk.startsWith("badge#"),
    );
  const counted = await others();
  for (const turns of [2, 12])
    assert.equal(await s.play({ how: "resigned", turns }), "kept");
  // no pay, no payment listed, the run and the day as they were, no badge, no season
  assert.deepEqual(await s.chips.mine(ID), before);
  assert.deepEqual(await others(), counted);
  // the matches are kept
  const kept = (await s.store.query(`acct#${ID}`, "match#")).filter(
    (r) => r.rec.how === "resigned",
  );
  assert.equal(kept.length, 2);
  for (const r of kept)
    assert.deepEqual(
      [r.rec.result, r.rec.counts, r.paid],
      [null, false, undefined],
    );
  // the next win goes on from the run
  await s.play({ how: "king" });
  assert.equal((await s.chips.mine(ID)).streak, 2);
});

test("whoResigned: only a win over a side with nobody on it", async () => {
  const { samePay } = await import("../../backend/api/badges.mjs");
  const rec = { side: "A", result: "won", opponent: "pro", standing: null };
  const over = { winner: "A", how: "resigned", people: { A: 1, B: 0 } };
  const out = whoResigned(over, { ...rec, king: true, earlyResign: true });
  assert.deepEqual(out, {
    ...rec,
    result: null,
    king: false,
    counts: false,
  });
  assert.equal(matchChips(out, 3).parts.won, 0);
  // paid at once and checked after agree
  assert.equal(samePay(out, whoResigned(over, rec)), true);
  assert.equal(samePay(rec, out), false);
  for (const match of [
    // a person on the side that resigned, with bots or without
    { ...over, people: { A: 1, B: 1 } },
    // the person's own side
    { ...over, winner: "B" },
    { ...over, how: "king" },
    { ...over, winner: null },
    null,
  ])
    assert.equal(whoResigned(match, rec), rec);
});

test("the fast pay and its check agree on an early resignation, or pay again", async () => {
  const { samePay } = await import("../../backend/api/badges.mjs");
  const rec = { result: "won", opponent: "club", standing: null };
  assert.equal(samePay(rec, { ...rec }), true);
  assert.equal(samePay(rec, { ...rec, earlyResign: true }), false);
});

test("ledgerMatch: the pitch match a payment's ledger key names", () => {
  assert.deepEqual(
    ledgerMatch("chips#1797703566293#m#nkuduy7c26yy#1797072539753#0001"),
    { pitch: "nkuduy7c26yy", n: 1 },
  );
  assert.deepEqual(ledgerMatch("chips#1797703566293#m#device#ab12cd"), {});
  assert.deepEqual(ledgerMatch("chips#1797703566293#b#winner.club"), {});
  assert.deepEqual(ledgerMatch(undefined), {});
});

// DynamoDB cancels a transaction that meets another write to one of its items
// (TransactionConflict): accounts-store.mjs `atomic` tries it again, up to five times in
// all, then throws. A match's payment over a few conflicts pays exactly as without
// them; over five, nothing of it is written and the match can be sent again.
test("dynamo: a match's payment survives transaction conflicts, and never half-pays", async () => {
  const s = setup({ kind: "dynamo" });
  s.fake.conflict(4);
  assert.equal(await s.play({ knocked: 2 }), "kept");
  let mine = await s.chips.mine(ID);
  assert.equal(mine.balance, 26 + 25);
  assert.equal(mine.today.paid, 1);

  const before = new Map(s.fake.items);
  const tries = s.fake.calls.length;
  s.fake.conflict(5, () => true);
  await assert.rejects(s.play(), (e) =>
    e.CancellationReasons?.every((r) => r.Code === "TransactionConflict"),
  );
  const sent = s.fake.calls
    .slice(tries)
    .filter((c) => c.op === "TransactWriteCommand");
  assert.equal(sent.length, 5);
  assert.deepEqual(s.fake.items, before);
  // sent again once the conflicts pass: paid once
  await s.badges.deviceGame({
    acct: ID,
    g: { mode: "solo", engine: "3.0.5", start: "start-2", actions: [] },
  });
  mine = await s.chips.mine(ID);
  assert.equal(mine.today.paid, 2);
  assert.equal((await s.store.query(`acct#${ID}`, "match#")).length, 2);
});
