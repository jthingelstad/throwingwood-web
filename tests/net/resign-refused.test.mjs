// A resignation the pitch did not take is said to the player who made it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Pitch } from "../../src/net/pitch.ts";

const page = () =>
  Object.assign(Object.create(Pitch.prototype), {
    mode: "match",
    local: { n: 2 },
    room: { status: "joined" },
    game: { need: { kind: "throw" } },
    net: { textContent: "", hidden: true, classList: { toggle() {} } },
    watchNoteUntil: 0,
    resignNoteUntil: 0,
    resignLine: () => "",
    awayLine: () => "",
  });
const resign = { type: "resign", side: "A" };

test("a refused resignation is said, for a moment", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const p = page();
  p.resignRefused({ n: 2, why: "seq", a: resign });
  assert.equal(p.net.textContent, "THAT DIDN'T WORK. TRY AGAIN.");
  assert.equal(p.net.hidden, false);
  t.mock.timers.tick(5000);
  assert.equal(p.net.textContent, "");
  assert.equal(p.net.hidden, true);
});

test("nothing is said of another action, another match or one that is over", () => {
  for (const e of [
    { n: 2, why: "seq", a: { type: "throw" } },
    { n: 1, why: "seq", a: resign },
    { n: 2, why: "over", a: resign },
    { n: 2, why: "seq" },
  ]) {
    const p = page();
    p.resignRefused(e);
    assert.equal(p.net.textContent, "");
  }
});
