import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { baseballHand } from "../../tools/baseball-hand.mjs";
import { verifyMatch } from "../../backend/reels/verify.mjs";
import { devCarried, devReelEngines } from "../../tools/reels-dev.mjs";
import { bundleText } from "../../tools/lua-bundle.mjs";
import { message } from "../../src/game/messages.js";

const original = readFileSync("tests/fixtures/baseball-hand.json", "utf8");
const reference = JSON.parse(original);
const next = JSON.parse(
  readFileSync("tests/fixtures/baseball-hand-4.1.json", "utf8"),
);
// Both games share the same raw presses, actions and result. Keep the engine's
// snapshots opaque and pair each 4.1 hash with the corresponding action.
const companion = {
  ...reference,
  engine: next.engine,
  start: next.start,
  h0: next.h0,
  save: next.save,
  // Baseball's rules moved on in 4.1.3 (a kubb left standing is placed by hand)
  facts: { ...reference.facts, rev: next.rev },
  log: reference.log.map(({ a }, i) => ({ a, h: next.hashes[i] })),
};

test("the 4.1 checkpoints refer to this exact Baseball sequence", () => {
  assert.equal(
    createHash("sha256").update(original).digest("hex"),
    next.referenceSha256,
  );
  assert.equal(reference.engine, "4.0.18");
  assert.equal(next.engine, "4.1.3");
  assert.equal(next.hashes.length, reference.log.length);
  assert.equal(JSON.parse(next.start).engine.match, "4.1");
  assert.equal(JSON.parse(next.save.snap).engine.match, "4.1");
  assert.equal(next.save.after, reference.save.after);
  assert.equal(next.save.hash, next.hashes[next.save.after - 1]);
  assert.notEqual(next.h0, reference.h0);
  next.hashes.forEach((hash, i) => {
    assert.match(hash, /^[0-9a-f]{8}$/);
    assert.notEqual(hash, reference.log[i].h);
  });
});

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

async function verifyGame(
  { engine, start, log, facts },
  other,
  carried,
  otherStep,
) {
  const verify = (actions, snapshot = start) =>
    verifyMatch({
      replay: JSON.stringify({ engine, start: snapshot, log: actions }),
      home: true,
      carried,
      engines: devReelEngines(),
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
  const bad = await verify(changed);
  assert.equal(bad.ok, false);
  assert.equal(bad.step, "home");
  // Relabel a valid game with this minor. Its start must be refused
  // before the checker considers even the first action.
  const mismatch = await verify(other.log, other.start);
  assert.equal(mismatch.ok, false);
  // (by its rules: a revision this engine does not have yet, or one it has left behind)
  assert.equal(mismatch.step, otherStep);
}

test("the local checker verifies 4.0 and refuses a 4.1 start on 4.0", async () => {
  await verifyGame(reference, companion, devCarried(), "engine");
});

// Always check the exact packaged engine. A caller may additionally compare
// the sibling release tree, but CI and gameplay rely on the pin alone.
test("the tagged 4.1 package reproduces Baseball and verifies both minors", async () => {
  const installed = devCarried();
  const { engine, sources } = installed("4.1");
  assert.equal(engine, next.engine);
  assert.equal(
    createHash("sha256").update(JSON.stringify(sources)).digest("hex"),
    next.bundleSha256,
  );
  const dir = process.env.TW_BASEBALL_41_DIR;
  if (dir)
    assert.equal(
      bundleText(dir).sha256,
      next.bundleSha256,
      "expected kubb-engine v4.1.3",
    );
  const fresh = await baseballHand({ sources });
  assert.deepEqual(JSON.parse(JSON.stringify(fresh)), companion);
  await verifyGame(companion, reference, installed, "old");
});
