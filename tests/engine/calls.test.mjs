// The web's engine calls against each carried engine's list (engine.json "calls", from
// kubb-engine 3.3.1; tools/engine-calls.mjs). An engine whose engine.json lists no calls
// is skipped by name, never passed in silence. The wrapper tests below edit the newest
// carried engine's own list (vendor/engine/engine.json, 3.3.2 on), which must have one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  carriedEngineJsons,
  checkCalls,
  webCalls,
} from "../../tools/engine-calls.mjs";

const web = webCalls();
const FIXTURE = JSON.parse(
  fs.readFileSync("vendor/engine/engine.json", "utf8"),
);

for (const { dir, json, modes } of carriedEngineJsons()) {
  test(`every call the web makes is one ${dir} (${json.version}) answers`, (t) => {
    const r = checkCalls(json, web, { modes });
    if (!r.checked)
      return t.skip(
        `${dir} (${json.version}): its engine.json has no calls (from 3.3.1), so its calls are not checked`,
      );
    assert.deepEqual(r.missing, []);
    if (r.optional.length)
      t.diagnostic(
        `asked for first, not in ${json.version}: ${r.optional.map((c) => c.name).join(", ")}`,
      );
  });
}

test("the newest carried engine lists its calls, and answers every one the web makes", () => {
  const r = checkCalls(FIXTURE, web);
  assert.equal(r.checked, true, `${FIXTURE.version} has no calls`);
  assert.deepEqual(r.missing, []);
  assert.equal(carriedEngineJsons()[0].json.version, FIXTURE.version);
});

test("a call only the game modes make is their engine's to answer, not Kubb's", () => {
  const made = (files) => ({
    calls: new Map([["modes", files]]),
    asked: new Set(),
  });
  const names = (files, at) =>
    checkCalls(FIXTURE, made(files), at).missing.map((c) => c.name);
  assert.deepEqual(names(["src/modes/solo.js"]), []);
  assert.deepEqual(names(["src/modes/solo.js"], { modes: true }), ["modes"]);
  assert.deepEqual(names(["src/game/game.js", "src/modes/solo.js"]), ["modes"]);
});

test("the scan finds each way the web calls the engine", () => {
  for (const name of [
    "new", // engine.call
    "restore", // callText
    "frame", // sliced
    "neighbours.open", // a worker's callText
    "pitch.lineup", // roomCall
    "names.roll", // the names door
    "names.themes", // names.call from a card
    "badges.list", // the badges caller
    "badges.facts",
    "badges.count",
    "badges.diff",
    "pitch.startMatch", // the lobby's write, forwarded to roomCall
    "pitch.commitAction",
    "pitch.joinTeam",
    "wood.geometry",
  ])
    assert.ok(web.calls.has(name), name);
  // the door's own name and the caller's are not engine calls
  for (const name of ["roll", "themes", "call"])
    assert.ok(!web.calls.has(name), name);
});

test("a call made through a wrapper is checked too (Codex on #611)", () => {
  const forwarded = [
    "pitch.startMatch",
    "pitch.commitAction",
    "pitch.setOptions",
    "badges.facts",
    "badges.count",
    "badges.diff",
  ];
  const r = checkCalls(
    {
      ...FIXTURE,
      calls: FIXTURE.calls.filter((c) => !forwarded.includes(c.name)),
    },
    web,
  );
  assert.deepEqual(r.missing.map((c) => c.name).sort(), [...forwarded].sort());
});

test("a call an engine lacks fails, unless the web asks for it first", () => {
  const without = (names) => ({
    ...FIXTURE,
    calls: FIXTURE.calls.filter((c) => !names.includes(c.name)),
  });
  // a call the web asked for (as `e.has("rebuild")`) is optional, beside training's
  // (docs/TRAINING.md), which no carried engine has yet
  assert.deepEqual(
    checkCalls(without(["rebuild"]), web).missing.map((c) => c.name),
    ["rebuild"],
  );
  const asking = { ...web, asked: new Set([...web.asked, "rebuild"]) };
  const r = checkCalls(without(["new", "rebuild"]), asking);
  assert.deepEqual(
    r.missing.map((c) => c.name),
    ["new"],
  );
  assert.deepEqual(
    r.optional.map((c) => c.name).filter((n) => !n.startsWith("training.")),
    ["rebuild"],
  );
  assert.deepEqual(checkCalls({ version: "3.3.0" }, web), {
    checked: false,
    version: "3.3.0",
  });
});

test("asking for a feature covers its own calls and no other namespace's", () => {
  const made = {
    calls: new Map([
      ["later.list", ["src/a.js"]],
      ["other.list", ["src/a.js"]],
    ]),
    asked: new Set(["later"]),
  };
  const r = checkCalls(FIXTURE, made);
  assert.deepEqual(
    r.optional.map((c) => c.name),
    ["later.list"],
  );
  assert.deepEqual(
    r.missing.map((c) => c.name),
    ["other.list"],
  );
});
