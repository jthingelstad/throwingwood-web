// A mode's match played at Home against the computer, checked from its start and actions
// (backend/reels/verify.mjs). Its own file so the runner plays it beside the others.
import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyMatch } from "../../backend/reels/verify.mjs";
import { snapFacts } from "../../backend/pitch-server/variants.mjs";
import {
  engines,
  carried,
  copy,
  played,
  fromHome,
  threw,
  home,
  withHashes,
} from "./mode-verify-setup.mjs";

test("a match from Home is checked from its start and actions", async () => {
  for (const variant of ["baseball", "power"]) {
    // to the person's first turn after one of the computer's, which they give up on
    const { e, start, log, resign } = await fromHome(
      variant,
      (x, l) => threw(l) > 0 && x.need().side === "A" && !x.need().cpu,
    );
    const open = await home(e, start, log);
    assert.equal(open.ok, false, "a match that is not over");
    assert.equal(open.why, "does-not-replay");
    resign();
    const out = await home(e, start, log);
    assert.equal(out.ok, true, `${variant} ${out.step}`);
    assert.equal(out.mode.variant, variant);
    assert.deepEqual(
      [out.mode.seats.A.result, out.mode.seats.A.resigned],
      ["lost", true],
    );
    assert.equal(out.mode.seats.A.vsBot, "beginner");
    // a computer's throw that is not the one it makes
    const forged = copy(log);
    const i = forged.findIndex((x) => x.a.scripted === true);
    forged[i].a.launch.speed *= 0.9;
    assert.equal((await home(e, start, forged)).ok, false);
    e.lua.global.close();
  }
});

test("the computer's actions made in one frame may share a hash", async () => {
  for (const variant of ["baseball", "power"]) {
    // Power Kubb's computer buys a move and throws with it
    const { e, start, log, resign } = await fromHome(
      variant,
      (x, l) =>
        threw(l) > 1 &&
        x.need().side === "A" &&
        !x.need().cpu &&
        (variant !== "power" || l.some(({ a }) => a.act === "buy")),
    );
    resign();
    const { hashed, cpu } = await withHashes(start, log);
    assert.equal((await home(e, start, hashed)).ok, true, variant);
    const shared = copy(hashed);
    for (let i = shared.length - 2; i >= 0; i--)
      if (cpu[i] && cpu[i + 1]) shared[i].h = shared[i + 1].h;
    assert.notDeepEqual(shared, hashed);
    if (variant === "power") {
      const buy = log.findIndex(({ a }) => a.act === "buy");
      assert.equal(shared[buy].h, shared[buy + 1].h);
    }
    const out = await home(e, start, shared);
    assert.equal(out.ok, true, `${variant} ${out.step}`);
    // the last has to be the device's own, and every throw the one that was made
    const end = copy(hashed);
    end.at(-1).h = end[0].h;
    assert.equal((await home(e, start, end)).ok, false);
    const forged = copy(shared);
    forged.find((x) => x.a.scripted === true).a.launch.speed *= 0.9;
    assert.equal((await home(e, start, forged)).ok, false);
    e.lua.global.close();
  }
});

test("the computer never gives up a match from Home", async () => {
  const { e, start, log, resign } = await fromHome(
    "baseball",
    (x, l) => threw(l) === 2,
  );
  assert.deepEqual([e.need().side, e.need().cpu], ["B", true]);
  resign();
  assert.equal(snapFacts(e.snapshot()).winner, "A");
  const out = await home(e, start, log);
  assert.deepEqual([out.ok, out.step], [false, "computer"]);
  // nor with its side named, as a page names the side that resigns
  const named = log.slice(0, -1).concat({ a: { type: "resign", side: "B" } });
  assert.equal((await home(e, start, named)).step, "computer");
  e.lua.global.close();
});

test("only a mode's match is checked as one from Home", async () => {
  const { r } = await played("baseball");
  const start = JSON.stringify({ opts: { ...r.setup, variant: undefined } });
  const out = await verifyMatch({
    replay: JSON.stringify({ engine: r.engine, start, log: r.log }),
    home: true,
    carried,
    engines,
  });
  assert.equal(out.ok, false);
});
