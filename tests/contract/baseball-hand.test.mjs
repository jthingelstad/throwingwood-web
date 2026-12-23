import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseballHand } from "../../tools/baseball-hand.mjs";
import { verifyMatch } from "../../backend/reels/verify.mjs";
import { devCarried } from "../../tools/reels-dev.mjs";
import { carriedEngines } from "../../tools/lua-bundle.mjs";
import { message } from "../../src/game/messages.js";

const reference = JSON.parse(
  readFileSync("tests/fixtures/baseball-hand.json", "utf8"),
);

test("the field repeat, lag, bot, save and replay come from the reference engine", async () => {
  const fresh = await baseballHand();
  assert.deepEqual(
    JSON.parse(JSON.stringify(fresh)),
    reference,
    "run node tools/contract.mjs write",
  );
  const { reset, strokes, log, save, facts } = reference;
  assert.deepEqual(reset, { x: 1, y: 4.25, toppled: false });
  const [guide, early, repeat, opening] = strokes;
  assert.equal(guide.down, 1);
  assert.equal(early.action, null);
  assert.equal(repeat.down, 1);
  assert.equal(opening.action.type, "togo");
  assert.deepEqual(log[0].a, opening.action);
  assert.equal(log[save.after - 1].h, save.hash);
  assert.ok(log[save.after - 1].a.scripted && log[save.after - 1].a.swing);
  for (const stroke of strokes) {
    for (const id of stroke.cues) assert.ok(message(id));
  }
  assert.equal(facts.winner, "B");
  assert.equal(facts.how, "resigned");
  assert.equal(
    message("baseball.final", { a: facts.seats.A.runs, b: facts.seats.B.runs }),
    "Final, 0 to 5",
  );
});

test("the local replay checker accepts the saved game's completed log and rejects a changed final hash", async () => {
  const { engine, start, log, facts } = reference;
  const verify = (actions) =>
    verifyMatch({
      replay: JSON.stringify({ engine, start, log: actions }),
      home: true,
      carried: devCarried(),
      engines: carriedEngines().map((e) => e.mm),
    });
  const out = await verify(log);
  assert.ok(out.ok, out.step);
  assert.equal(out.mode.engine, engine);
  assert.equal(out.mode.variant, "baseball");
  for (const side of ["A", "B"]) {
    assert.equal(out.mode.seats[side].result, facts.seats[side].result);
    assert.equal(out.mode.seats[side].runs, facts.seats[side].runs);
  }
  const changed = structuredClone(log);
  // Home batches can share a hash. Its checker holds the final one.
  changed.at(-1).h = "00000000";
  assert.equal((await verify(changed)).ok, false);
});
