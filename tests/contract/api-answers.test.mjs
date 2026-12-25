// The types of the api's answers (src/net/api-answers.ts) against the answers themselves:
// every successful exchange in contract/api-exchanges.json is written out as a constant of
// its route's type and given to the compiler, which refuses a missing field, one the type
// does not name and one of another kind.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { compileAnswers } from "../../tools/answer-types.mjs";

const TYPES = new URL("../../src/net/api-answers.ts", import.meta.url).pathname;
const { exchanges } = JSON.parse(
  fs.readFileSync(
    new URL("../../contract/api-exchanges.json", import.meta.url),
    "utf8",
  ),
);
// an answer with no body (204) has no type
const answers = exchanges
  .filter((x) => x.response.status < 300 && x.response.body != null)
  .map((x) => ({ key: x.route, value: x.response.body, about: x.id }));

test("every recorded api answer is what its type says", () => {
  assert.ok(answers.length > 60);
  assert.deepEqual(compileAnswers(TYPES, "ApiAnswers", answers), []);
});

test("every route with an answer has a type, and no type is left without a route", () => {
  const typed = [
    ...fs
      .readFileSync(TYPES, "utf8")
      .matchAll(/^ {2}"((?:GET|POST|PUT|DELETE) \/[^"]*)":/gm),
  ].map((m) => m[1]);
  assert.deepEqual(
    [...typed].sort(),
    [...new Set(answers.map((a) => a.key))].sort(),
  );
});

test("a wrong answer is refused, so the check above can fail", () => {
  const wrong = (value) =>
    compileAnswers(TYPES, "ApiAnswers", [
      { key: "GET /health", value, about: "health" },
    ]);
  assert.deepEqual(wrong({ ok: true, commit: null, bundle: null }), []);
  assert.equal(wrong({ ok: "yes", commit: null, bundle: null }).length, 1);
  assert.equal(wrong({ ok: true, commit: null }).length, 1);
  assert.equal(wrong({ ok: true, commit: null, bundle: null, x: 1 }).length, 1);
});
