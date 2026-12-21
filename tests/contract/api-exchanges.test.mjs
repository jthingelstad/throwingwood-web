// The api exchanges (contract/README.md "Api exchanges"): contract/api-exchanges.json must
// be what tools/api-exchanges.mjs records from the api's own handlers today, every route
// the api answers must have a recording that succeeds, and every route API.md names must
// be one of them. The Apple apps and Android decode each recorded answer with their own
// models, so a handler whose answer changes shape fails here first, naming the exchange
// and where its shape moved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { API_ROUTES, recordExchanges } from "../../tools/api-exchanges.mjs";
import { EXCHANGES_FILE } from "../../tools/contract.mjs";

const kept = readFileSync(EXCHANGES_FILE, "utf8");
const file = JSON.parse(kept);
const fresh = await recordExchanges();

// A value's shape: its type, an object's keys each with its shape, an array's emptiness
// and its first element's shape.
function shapeDiff(want, got, at) {
  const kind = (v) =>
    v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
  if (kind(want) !== kind(got))
    return `${at}: ${kind(want)} in the file, ${kind(got)} now`;
  if (Array.isArray(want)) {
    if (!want.length !== !got.length)
      return `${at}: ${want.length ? "a list" : "empty"} in the file, ${got.length ? "a list" : "empty"} now`;
    return want.length ? shapeDiff(want[0], got[0], `${at}[0]`) : null;
  }
  if (kind(want) === "object") {
    const a = Object.keys(want).sort();
    const b = Object.keys(got).sort();
    const gone = a.filter((k) => !b.includes(k));
    const added = b.filter((k) => !a.includes(k));
    if (gone.length || added.length)
      return `${at}: ${[
        ...gone.map((k) => `${k} is gone`),
        ...added.map((k) => `${k} is new`),
      ].join(", ")}`;
    for (const k of a) {
      const d = shapeDiff(want[k], got[k], `${at}.${k}`);
      if (d) return d;
    }
  }
  return null;
}

test("each exchange answers as the file says: the same status and the same shape", () => {
  const now = new Map(fresh.exchanges.map((e) => [e.id, e]));
  assert.deepEqual(
    fresh.exchanges.map((e) => e.id),
    file.exchanges.map((e) => e.id),
    "the exchanges recorded are not the file's: run node tools/contract.mjs write",
  );
  for (const e of file.exchanges) {
    const got = now.get(e.id);
    assert.equal(got.route, e.route, `${e.id}: its route changed`);
    assert.equal(
      got.response.status,
      e.response.status,
      `${e.id}: answered ${got.response.status}, the file says ${e.response.status}`,
    );
    const diff = shapeDiff(e.response.body, got.response.body, "response.body");
    assert.equal(diff, null, `${e.id}: its answer changed shape at ${diff}`);
  }
});

test("contract/api-exchanges.json is what the api answers today (node tools/contract.mjs write)", () => {
  assert.equal(kept, JSON.stringify(fresh, null, 2) + "\n");
});

test("every route the api answers has a recording that succeeds", () => {
  assert.deepEqual(file.routes, [...API_ROUTES]);
  const ok = new Set(
    file.exchanges
      .filter((e) => e.response.status >= 200 && e.response.status < 300)
      .map((e) => e.route),
  );
  assert.deepEqual(
    API_ROUTES.filter((r) => !ok.has(r)),
    [],
    "routes with no 2xx exchange",
  );
  for (const e of file.exchanges)
    assert.ok(API_ROUTES.includes(e.route), `${e.id}: ${e.route} is no route`);
  assert.equal(
    new Set(file.exchanges.map((e) => e.id)).size,
    file.exchanges.length,
    "exchange ids are unique",
  );
});

test("every route API.md names in its tables is a route with a recording", () => {
  const doc = readFileSync(
    new URL("../../backend/api/API.md", import.meta.url),
    "utf8",
  );
  const named = [];
  for (const line of doc.split("\n")) {
    const m = /^\|\s*`([a-z][^`]*)`\s*\|\s*([A-Z ,/]+?)\s*\|/.exec(line);
    if (!m) continue;
    const path =
      "/" + m[1].replace(/<([A-Za-z]+)>/g, (_, x) => `{${x.toLowerCase()}}`);
    for (const method of m[2].split(/[\s,/]+/).filter(Boolean))
      named.push(`${method} ${path}`);
  }
  assert.ok(named.length > 40, `API.md's tables name ${named.length} routes`);
  const recorded = new Set(file.exchanges.map((e) => e.route));
  for (const key of named) {
    assert.ok(
      API_ROUTES.includes(key),
      `API.md names ${key}, which the api does not answer`,
    );
    assert.ok(recorded.has(key), `API.md names ${key}, which has no recording`);
  }
});

test("only made-up addresses", () => {
  const found =
    kept.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+/g) ?? [];
  assert.ok(found.length > 0);
  for (const address of found)
    assert.match(address, /@example\.(test|com)$/, `${address} is not made up`);
});
