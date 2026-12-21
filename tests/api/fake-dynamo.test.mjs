// The fake DynamoDB refuses the transactions AWS refuses, and can make one conflict
// (tests/api/fake-dynamo.mjs), so the stores' tests mean what they say on AWS.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PutCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { dynamoAccountsStore } from "../../backend/api/accounts-store.mjs";
import {
  TRANSACTION_BYTES,
  TRANSACTION_ITEMS,
  fakeDynamo,
} from "./fake-dynamo.mjs";

const put = (sk, extra = {}) => ({
  Put: { TableName: "t", Item: { pk: "p", sk, ...extra } },
});
const send = (fake, TransactItems) =>
  fake.send(new TransactWriteCommand({ TransactItems }));
const validation = (pattern) => (e) =>
  e.name === "ValidationException" && pattern.test(e.message);

test("a transaction is refused as AWS refuses it, and writes nothing", async () => {
  const fake = fakeDynamo();
  // two operations on one item, whichever kinds
  await assert.rejects(
    send(fake, [
      put("a"),
      {
        Update: {
          TableName: "t",
          Key: { pk: "p", sk: "a" },
          UpdateExpression: "SET n = :n",
          ExpressionAttributeValues: { ":n": 1 },
        },
      },
    ]),
    validation(/multiple operations on one item/),
  );
  // the same key in another table is another item
  await send(fake, [
    put("a"),
    { Put: { TableName: "u", Item: { pk: "p", sk: "a" } } },
  ]);
  fake.items.clear();
  // more than 100 items; 100 is fine
  const many = (n) => Array.from({ length: n }, (_, i) => put(`k${i}`));
  await assert.rejects(
    send(fake, many(TRANSACTION_ITEMS + 1)),
    validation(/less than or equal to 100/),
  );
  assert.equal(fake.items.size, 0);
  await send(fake, many(TRANSACTION_ITEMS));
  assert.equal(fake.items.size, TRANSACTION_ITEMS);
  fake.items.clear();
  // more than 4 MB in all, binary counted at its length
  const big = Buffer.alloc(Math.ceil(TRANSACTION_BYTES / 4));
  await assert.rejects(
    send(
      fake,
      [0, 1, 2, 3, 4].map((i) => put(`b${i}`, { z: big })),
    ),
    validation(/4 MB/),
  );
  await send(fake, [put("b0", { z: big })]);
  // what counts is the items' size, not the request's JSON: twelve items of 200 KiB of
  // backslashes are 2.4 MB, though their JSON is twice that
  fake.items.clear();
  const slashes = "\\".repeat(200 * 1024);
  await send(
    fake,
    Array.from({ length: 12 }, (_, i) => put(`s${i}`, { s: slashes })),
  );
  assert.equal(fake.items.size, 12);
  // strings by their UTF-8 bytes: 5 items of a million two-byte letters is 10 MB
  await assert.rejects(
    send(
      fake,
      [0, 1, 2, 3, 4].map((i) => put(`u${i}`, { s: "é".repeat(1 << 20) })),
    ),
    validation(/4 MB/),
  );
  // empty, or an item with two operations in it
  await assert.rejects(send(fake, []), validation(/empty/));
  await assert.rejects(
    send(fake, [
      { ...put("c"), Delete: { TableName: "t", Key: { pk: "p", sk: "d" } } },
    ]),
    validation(/one operation/),
  );
});

test("a condition check takes part in the transaction and writes nothing", async () => {
  const fake = fakeDynamo();
  const check = {
    ConditionCheck: {
      TableName: "t",
      Key: { pk: "p", sk: "gate" },
      ConditionExpression: "attribute_exists(pk)",
    },
  };
  await assert.rejects(
    send(fake, [check, put("a")]),
    (e) =>
      e.CancellationReasons.map((r) => r.Code).join() ===
      "ConditionalCheckFailed,None",
  );
  await fake.send(
    new PutCommand({ TableName: "t", Item: { pk: "p", sk: "gate" } }),
  );
  await send(fake, [check, put("a")]);
  assert.deepEqual([...fake.items.keys()].sort(), ["p|a", "p|gate"]);
});

test("conflict(): the next transactions are cancelled as a concurrent write cancels them", async () => {
  const fake = fakeDynamo();
  fake.conflict(1, (entry) => entry.Put?.Item.sk === "b");
  await assert.rejects(
    send(fake, [put("a"), put("b")]),
    (e) =>
      e.name === "TransactionCanceledException" &&
      e.CancellationReasons.map((r) => r.Code).join() ===
        "None,TransactionConflict",
  );
  assert.equal(fake.items.size, 0);
  await send(fake, [put("a"), put("b")]);
  assert.equal(fake.items.size, 2);
});

test("the accounts store's atomic write tries a conflict again, five times in all", async () => {
  const fake = fakeDynamo();
  const store = dynamoAccountsStore({
    client: fake,
    table: "accounts",
    now: () => 0,
  });
  const ops = [{ put: { pk: "acct#x", sk: "a", v: 1 }, absent: true }];
  const tries = () =>
    fake.calls.filter((c) => c.op === "TransactWriteCommand").length;
  fake.conflict(4);
  assert.equal(await store.atomic(ops), true);
  assert.equal(tries(), 5);
  // a conflict to the end is thrown, not taken for a lost condition
  fake.conflict(5);
  await assert.rejects(
    store.atomic([{ put: { pk: "acct#x", sk: "b" }, absent: true }]),
    (e) => e.name === "TransactionCanceledException",
  );
  assert.equal(tries(), 10);
  assert.equal(await store.get("acct#x", "b"), null);
  // a lost condition is an answer, tried once
  assert.equal(await store.atomic(ops), false);
  assert.equal(tries(), 11);
  // AWS refuses two operations on one item: so does the fake, through the store
  await assert.rejects(
    store.atomic([
      { put: { pk: "acct#x", sk: "c" } },
      { pk: "acct#x", sk: "c", set: { n: 1 } },
    ]),
    (e) => e.name === "ValidationException",
  );
});
