// DynamoDB cancels a transaction that meets another write to one of its items
// (TransactionConflict) and writes none of it. Every transaction the api sends goes
// through backend/api/conflict-retry.mjs: tried again up to five times in all, then the
// error goes to the caller. accounts-store.mjs `atomic` (chips, gifts, emote purchases)
// is held in chips/gifts/emotes.test.mjs; these hold the shared retry, accounts-store
// `countOnce` (a pitch's regulars) and dynamo-store `keepShare` (a shared match kept).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDynamo } from "./fake-dynamo.mjs";
import {
  CONFLICT_TRIES,
  conflicted,
  retryConflicts,
} from "../../backend/api/conflict-retry.mjs";
import { dynamoAccountsStore } from "../../backend/api/accounts-store.mjs";
import { dynamoStore } from "../../backend/api/dynamo-store.mjs";

const NOW = 1_800_000_000_000;
const now = () => NOW;
const later = Math.floor(NOW / 1000) + 86400;
const CONFLICT = Object.assign(new Error("cancelled"), {
  name: "TransactionCanceledException",
  CancellationReasons: [{ Code: "None" }, { Code: "TransactionConflict" }],
});
const writes = (fake, from) =>
  fake.calls.slice(from).filter((c) => c.op === "TransactWriteCommand").length;
const allConflict = (e) =>
  e.CancellationReasons?.every((r) => r.Code === "TransactionConflict");

test("the shared retry: four conflicts pass, a fifth is the caller's, nothing else is retried", async () => {
  assert.equal(CONFLICT_TRIES, 5);
  assert.equal(conflicted(CONFLICT), true);
  assert.equal(conflicted(new Error("x")), false);
  const waits = [];
  const wait = async (n) => waits.push(n);
  let n = 0;
  const flaky = (fails) => async () => {
    if (n++ < fails) throw CONFLICT;
    return "sent";
  };
  assert.equal(await retryConflicts(flaky(4), { wait }), "sent");
  assert.deepEqual(waits, [0, 1, 2, 3]);
  n = 0;
  await assert.rejects(
    retryConflicts(flaky(5), { wait }),
    (e) => e === CONFLICT,
  );
  assert.equal(n, 5);
  n = 0;
  const other = Object.assign(new Error("failed"), {
    name: "TransactionCanceledException",
    CancellationReasons: [{ Code: "ConditionalCheckFailed" }],
  });
  await assert.rejects(
    retryConflicts(async () => {
      n++;
      throw other;
    }),
    (e) => e === other,
  );
  assert.equal(n, 1, "a failed condition is not tried again");
});

function accounts() {
  const fake = fakeDynamo();
  const store = dynamoAccountsStore({ client: fake, table: "accounts", now });
  for (const id of ["p1", "p2"])
    fake.items.set(`pitch#ABCD|player#${id}`, {
      pk: "pitch#ABCD",
      sk: `player#${id}`,
      exp: later,
    });
  fake.items.set("pitch#ABCD|place", {
    pk: "pitch#ABCD",
    sk: "place",
    exp: later,
  });
  const once = (id) =>
    store.countOnce(
      { pk: "pitch#ABCD", sk: `player#${id}`, flag: "counted" },
      { pk: "pitch#ABCD", sk: "place", field: "regulars" },
    );
  return { fake, store, once };
}

test("countOnce: a regular counted over four conflicts is counted once", async () => {
  const { fake, store, once } = accounts();
  fake.conflict(4, () => true);
  const from = fake.calls.length;
  assert.equal(await once("p1"), true);
  assert.equal(writes(fake, from), 5);
  assert.equal((await store.get("pitch#ABCD", "place")).regulars, 1);
  assert.equal((await store.get("pitch#ABCD", "player#p1")).counted, true);
  // and only once
  assert.equal(await once("p1"), false);
  assert.equal((await store.get("pitch#ABCD", "place")).regulars, 1);
});

test("countOnce: past five conflicts it throws and writes nothing", async () => {
  const { fake, store, once } = accounts();
  const before = structuredClone([...fake.items]);
  fake.conflict(5, () => true);
  const from = fake.calls.length;
  await assert.rejects(once("p2"), allConflict);
  assert.equal(writes(fake, from), 5);
  assert.deepEqual([...fake.items], before);
  // sent again once the conflicts pass: counted
  assert.equal(await once("p2"), true);
  assert.equal((await store.get("pitch#ABCD", "place")).regulars, 1);
});

const share = (code) => ({
  state: {
    made: NOW,
    n: 1,
    seq: 0,
    over: true,
    snap: "{}",
    hash: null,
    sealed: true,
    rev: 1,
    exp: later,
  },
  replay: {
    made: NOW,
    n: 1,
    v: 1,
    data: `{"code":"${code}"}`,
    snap: "{}",
    hash: null,
    exp: later,
  },
});

test("keepShare: kept whole over four conflicts", async () => {
  const fake = fakeDynamo();
  const store = dynamoStore({ client: fake, table: "rooms", now });
  fake.conflict(4, () => true);
  const from = fake.calls.length;
  assert.equal(await store.keepShare("h1", "WXYZ", share("WXYZ")), true);
  assert.equal(writes(fake, from), 5);
  assert.deepEqual(await store.getShare("h1"), { code: "WXYZ", exp: later });
  assert.equal(fake.items.size, 3);
});

test("keepShare: past five conflicts it throws and keeps nothing", async () => {
  const fake = fakeDynamo();
  const store = dynamoStore({ client: fake, table: "rooms", now });
  fake.conflict(5, () => true);
  await assert.rejects(
    store.keepShare("h2", "QRST", share("QRST")),
    allConflict,
  );
  assert.equal(fake.items.size, 0);
  assert.equal(await store.getShare("h2"), null);
  // kept once the conflicts pass
  assert.equal(await store.keepShare("h2", "QRST", share("QRST")), true);
  assert.equal(fake.items.size, 3);
});
