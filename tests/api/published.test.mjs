// The check after a deploy that an address answers with the build's bytes
// (tools/published.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SHARED_EVERY_MS,
  SHARED_TRIES,
  publishedAs,
} from "../../tools/published.mjs";

const PAGE = "public, max-age=0, s-maxage=60, must-revalidate";
const NEW = Buffer.from("new");

// An address that answers `answers` in turn, the last one from then on.
function site(answers, cache) {
  const seen = { asks: 0, waited: 0 };
  return {
    seen,
    options: {
      live: async () => {
        const [status, text] =
          answers[Math.min(seen.asks++, answers.length - 1)];
        return {
          response: new Response(null, {
            status,
            headers: cache ? { "cache-control": cache } : {},
          }),
          bytes: Buffer.from(text),
        };
      },
      wait: async (ms) => {
        seen.waited += ms;
      },
    },
  };
}
const differs = /Published bytes differ: \/p\/abcd2345 \(\d+\)/;

test("a page the CDN keeps for a minute is asked for again while its old copy comes back", async () => {
  const { seen, options } = site(
    [
      [200, "old"],
      [200, "old"],
      [200, "new"],
    ],
    PAGE,
  );
  const { bytes } = await publishedAs("/p/abcd2345", NEW, options);
  assert.ok(bytes.equals(NEW));
  assert.deepEqual(seen, { asks: 3, waited: 2 * SHARED_EVERY_MS });
});

test("one still old after a minute and a half fails the deploy", async () => {
  const { seen, options } = site([[200, "old"]], PAGE);
  await assert.rejects(publishedAs("/p/abcd2345", NEW, options), differs);
  assert.deepEqual(seen, { asks: SHARED_TRIES, waited: 90_000 });
});

test("anything the CDN does not keep, and any failure, fails at once", async () => {
  for (const [answer, cache] of [
    [[200, "old"], "no-store"],
    [[200, "old"], "public, max-age=31536000, immutable"],
    [[200, "old"], null],
    [[404, "none"], PAGE],
  ]) {
    const { seen, options } = site([answer], cache);
    await assert.rejects(publishedAs("/p/abcd2345", NEW, options), differs);
    assert.equal(seen.asks, 1);
  }
});
