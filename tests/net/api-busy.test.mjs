// A 429 with no code of ours is Lambda with no room for the call (src/net/api.ts): the
// function never ran, so the call is asked again a little later, a write too. A 429 that
// names its reason is the api's own answer and is final.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiCall, BUSY_WAITS_MS } from "../../src/net/api.ts";

const full = () =>
  new Response('{"Message":"Rate Exceeded."}', { status: 429 });
const fine = () => Response.json({ fine: true });

// answers[i] is what the i-th try gets; the last one repeats
const server = (...answers) => {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, method: init.method, body: init.body });
    return answers[Math.min(seen.length, answers.length) - 1]();
  };
  return { seen, fetch };
};
const call = (fetch, more = {}) =>
  apiCall({
    base: "https://api.test",
    call: "account/games",
    fetch,
    busyWaitsMs: [1, 1, 1],
    ...more,
  });

test("a call there was no room for is asked again and gets its answer", async () => {
  const s = server(full, full, fine);
  assert.deepEqual(await call(s.fetch), { fine: true });
  assert.equal(s.seen.length, 3);
});

test("a write is asked again with the same body", async () => {
  const s = server(full, fine);
  await call(s.fetch, { body: { a: 1 } });
  assert.deepEqual(
    s.seen.map(({ method, body }) => [method, body]),
    [
      ["POST", '{"a":1}'],
      ["POST", '{"a":1}'],
    ],
  );
});

test("after the last wait it is too-many", async () => {
  const s = server(full);
  await assert.rejects(call(s.fetch), { code: "too-many", status: 429 });
  assert.equal(s.seen.length, 4);
});

test("a limit of the api's own is final", async () => {
  for (const error of ["too-many", "slow-down"]) {
    const s = server(() => Response.json({ error }, { status: 429 }));
    await assert.rejects(call(s.fetch), { code: error });
    assert.equal(s.seen.length, 1);
  }
});

test("no other failure is asked again", async () => {
  for (const status of [403, 500, 503]) {
    const s = server(() => new Response("", { status }));
    await assert.rejects(call(s.fetch), { status });
    assert.equal(s.seen.length, 1);
  }
});

test("the waits stop at the call's own timeout", async () => {
  const s = server(full);
  await assert.rejects(
    call(s.fetch, { timeoutMs: 20, busyWaitsMs: [60, 60, 60] }),
    { code: "too-many" },
  );
  assert.equal(s.seen.length, 1);
});

// Two environments that each take three calls at a time, and a home that asks for eleven
// at once: what throwing-wood-web-api did from 2026-12-21, when six of eleven got through.
test("a home that opens gets every answer from a server with room for six", async () => {
  let running = 0;
  const fetch = async () => {
    if (running >= 6) return full();
    running++;
    await new Promise((done) => setTimeout(done, 10));
    running--;
    return fine();
  };
  const scale = BUSY_WAITS_MS.map((ms) => ms / 10);
  const got = await Promise.all(
    Array.from({ length: 11 }, () => call(fetch, { busyWaitsMs: scale })),
  );
  assert.equal(got.length, 11);
});
