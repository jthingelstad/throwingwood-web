// The renderer's check of a shared match against the computer (backend/reels/check.mjs,
// backend/api/API.md "share") on a real match: a short club game played the way the
// iPhone's solo game plays it (tools/solo-match.mjs), then changed one way at a time.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { checkShare } from "../../backend/reels/check.mjs";
import { checkHandler } from "../../backend/reels/handler.mjs";
import {
  sources,
  ENGINE,
  played,
  share,
  check,
  copy,
  renamed,
} from "./check-setup.mjs";

// the forgery Codex found: the start's options keep the generated name, its saved game
// carries typed text, which is what a restored match shows
test("check: a start whose saved game names another side than its options is refused: name", async () => {
  const s = JSON.parse(played.start);
  assert.equal(s.opts.teams.A.name, "Mighty Maple");
  s.save.game.teams.A.name = "Typed Text";
  const out = await check(share({ start: JSON.stringify(s) }));
  assert.deepEqual(out, { ok: false, why: "name", step: "names-check" });
});

test("check: the computer's side under another name is refused", async () => {
  // a typed name there is a name the game did not make
  let out = await check(share(await renamed({ B: "Robot" })));
  assert.deepEqual(out, { ok: false, why: "name", step: "names-check" });
  // a generated name there is not the computer: the sides check refuses it
  out = await check(share(await renamed({ B: "Lucky Larch" })));
  assert.deepEqual(out, { ok: false, why: "does-not-replay", step: "sides" });
});

test("check: a forged computer throw is found", async () => {
  const log = copy(played.log);
  const i = log.findIndex((x) => x.a.type === "throw" && x.a.scripted);
  assert.ok(i >= 0, "the match has a computer throw");
  log[i].a.launch.speed += 0.4;
  const out = await check(share({ log }));
  assert.deepEqual(out, {
    ok: false,
    why: "does-not-replay",
    step: "computer",
  });
});

test("check: a person's throw the dial cannot make is out of bounds", async () => {
  const log = copy(played.log);
  const i = log.findIndex((x) => x.a.type === "throw" && !x.a.scripted);
  log[i].a.launch.speed = 60;
  const out = await check(share({ log }));
  assert.deepEqual(out, { ok: false, why: "does-not-replay", step: "bounds" });
});

test("check: a wrong claimed winner or throw count is refused", async () => {
  const other = played.end.winner === "A" ? "B" : "A";
  for (const end of [
    { winner: other, throws: played.end.throws },
    { winner: played.end.winner, throws: played.end.throws - 1 },
  ]) {
    const out = await check(share({ end }));
    assert.deepEqual(out, { ok: false, why: "does-not-replay", step: "end" });
  }
});

test("check: a match the computer gave up is not shared", async () => {
  // played to the computer's turn, where the side that throws gives up
  const e = await Engine.create({ sources });
  useRoomEngine(e);
  e.restore(played.start);
  const log = [];
  for (const { a } of played.log) {
    if (e.need().side === "B" && e.need().kind === "throw") break;
    e.call("apply", a);
    log.push({ a });
  }
  e.call("apply", { type: "resign" });
  const { winner } = e.need().winner;
  e.lua.global.close();
  assert.equal(winner, "A");
  const throws = log.filter((x) => x.a.type === "throw").length;
  const gave = [...log, { a: { type: "resign" } }];
  assert.deepEqual(await check(share({ log: gave, end: { winner, throws } })), {
    ok: false,
    why: "does-not-replay",
    step: "resigned",
  });
  // the person giving up is the computer's win, as ever
  // (on their own turn: before their last throw)
  const before = log.slice(
    0,
    log.findLastIndex((x) => x.a.type === "throw"),
  );
  const mine = [...before, { a: { type: "resign", side: "A" } }];
  const end = { winner: "B", throws: throws - 1 };
  const lost = await check(share({ log: mine, end }));
  assert.equal(lost.ok, true, lost.step);
});

test("check: an action out of turn, or a match not over, does not replay", async () => {
  const log = copy(played.log);
  log.splice(1, 0, { a: { type: "raise" } });
  assert.deepEqual(await check(share({ log })), {
    ok: false,
    why: "does-not-replay",
    step: "refused",
  });
  assert.deepEqual(await check(share({ log: played.log.slice(0, -1) })), {
    ok: false,
    why: "does-not-replay",
    step: "not-over",
  });
});

test("check: another engine, a broken start or a log the engine cannot read", async () => {
  assert.deepEqual(await check(share({ engine: "0.6.3" })), {
    ok: false,
    why: "engine",
    step: "engine",
  });
  assert.equal(
    (
      await checkShare({
        g: share(),
        sources,
        engine: ENGINE,
        engines: ["0.10"],
      })
    ).why,
    "engine",
  );
  const start = JSON.parse(played.start);
  start.opts.seed += 1;
  assert.equal(
    (await check(share({ start: JSON.stringify(start) }))).step,
    "start",
  );
  const out = await check(
    share({ log: [{ a: { type: "throw", launch: "x" } }] }),
  );
  assert.equal(out.ok, false);
  assert.equal(out.why, "does-not-replay");
});

test("check: the handler logs the step and engine, never a name", async () => {
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    const r = await renamed({ A: "Jolly Juniper" });
    const out = await checkHandler(
      { check: share(r) },
      {
        sources,
        engine: ENGINE,
        engines: [ENGINE.split(".").slice(0, 2).join(".")],
      },
    );
    assert.equal(out.ok, true);
  } finally {
    console.log = log;
  }
  assert.ok(lines.length >= 1);
  assert.ok(!lines.join("\n").includes("Jolly Juniper"));
  assert.match(lines.join("\n"), /"check":"ok"|"check":true/);
});
