// The share check's names: what a side may be called in a shared match. Its own file so
// the runner plays it beside check.test.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { checkShare, nameAllowed } from "../../backend/reels/check.mjs";
import { devShareChecker } from "../../tools/reels-dev.mjs";
import {
  sources,
  ENGINE,
  played,
  share,
  check,
  renamed,
} from "./check-setup.mjs";

test("check: names a share may carry: a generated player name or a default", async () => {
  const e = await Engine.create({ sources });
  try {
    for (const ok of ["Mighty Maple", "Lucky Larch", "Player 1", "Computer"])
      assert.equal(nameAllowed(e, ok), true, ok);
    for (const bad of [
      "",
      "Ann",
      "Riverside",
      "You",
      "mighty maple",
      " Mighty Maple",
      "Mighty  Maple",
      "Wobbly Towers", // a team's name, not a player's
      "Mighty Yew", // a word taken out for safety
      "Ünïcödé 🪵",
      7,
      null,
    ])
      assert.equal(nameAllowed(e, bad), false, String(bad));
  } finally {
    e.lua.global.close();
  }
});

test("check: a fair match replays, and the room gets the engine's document and replay", async () => {
  const out = await check(share());
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.actions, played.log.length);
  assert.equal(out.throws, played.end.throws);
  const doc = JSON.parse(out.document);
  const replay = JSON.parse(out.replay);
  assert.equal(doc.match.over, true);
  assert.equal(doc.match.cpu, "B");
  // the engine's own seat id, never a member id from the device
  assert.equal(doc.match.host, "A1");
  assert.deepEqual(doc.teams, { A: ["A1"], B: [] });
  assert.equal(replay.log.length, played.log.length);
  assert.equal(replay.snap, doc.match.snap);
  // ASCII JSON, as the room keeps text
  assert.match(out.document, /^[\x20-\x7e]*$/);
});

test("check: a renamed side under a generated name replays", async () => {
  const r = await renamed({ A: "Lucky Larch" });
  const out = await check(share(r));
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(
    JSON.parse(out.document).match.setup.teams.A.name,
    "Lucky Larch",
  );
});

test("check: a typed name, You, or a team's name is refused: Pick a name", async () => {
  for (const name of ["Ann", "You", "a".repeat(17), "Wobbly Towers"]) {
    const out = await check(share(await renamed({ A: name })));
    // the engine's names.check finds it first, or (a typed shape engine 3.0.1 takes,
    // which no api has vouched for: a share keeps generated names) sidesOf's own check
    assert.equal(out.ok, false, name);
    assert.equal(out.why, "name", name);
    assert.ok(["names-check", "name"].includes(out.step), name);
  }
});

// A typed name goes on a reel only as the api vouched for it: the signed-in sharer's own
// card name (backend/api/core.mjs share; Jamie, 2026-12-10: only account holders have
// typed names). Never on the client's word, and never one with a never-fine word.
test("check: a typed name the api vouched for replays; the same name unvouched is refused", async () => {
  const r = await renamed({ A: "Grandma Jo" });
  const g = share(r);
  const own = await checkShare({
    g,
    vouched: ["Grandma Jo"],
    sources,
    engine: ENGINE,
    engines: [ENGINE.split(".").slice(0, 2).join(".")],
  });
  assert.equal(own.ok, true, own.step);
  assert.equal(JSON.parse(own.document).match.setup.teams.A.name, "Grandma Jo");
  const guest = await check(g);
  assert.deepEqual(
    { ok: guest.ok, why: guest.why },
    { ok: false, why: "name" },
  );
  const other = await checkShare({
    g,
    vouched: ["Someone Else"],
    sources,
    engine: ENGINE,
    engines: [ENGINE.split(".").slice(0, 2).join(".")],
  });
  assert.equal(other.ok, false);
});

// `npm run dev`'s checker in this process forwards the api's vouched names as the
// Lambda's does (backend/api/handler.mjs lambdaShareChecker)
test("check: the dev share checker forwards the vouched names", async () => {
  const g = share(await renamed({ A: "Grandma Jo" }));
  // (no time limit: on a busy runner a check can take longer than the service waits)
  const dev = devShareChecker({ log: () => {}, waitMs: Infinity });
  assert.equal((await dev(g, { vouched: ["Grandma Jo"] })).ok, true);
  assert.equal((await dev(g)).why, "name");
});

test("check: nameAllowed takes a vouched typed name only in the engine's shape and free of the never-fine words", async () => {
  const e = await Engine.create({ sources });
  try {
    const v = (n) => new Set([n]);
    assert.equal(nameAllowed(e, "Grandma Jo", v("Grandma Jo")), true);
    assert.equal(nameAllowed(e, "Grandma Jo"), false, "not vouched");
    assert.equal(
      nameAllowed(e, "Robot Ann", v("Robot Ann")),
      false,
      "a bot word",
    );
    assert.equal(nameAllowed(e, "Shit Head", v("Shit Head")), false);
    assert.equal(nameAllowed(e, "Lake$ide", v("Lake$ide")), false);
  } finally {
    e.lua.global.close();
  }
});
