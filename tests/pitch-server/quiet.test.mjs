// A connection that has gone quiet (PROTOCOL.md section 4 "Gone quiet"): its member is away,
// its seat kept, and it is back as itself when it joins again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start } from "./harness.mjs";
import { LIMITS } from "../../backend/pitch-server/core.mjs";

// The alarms as they come due, up to `ms` from now; `each` runs before every one.
function pass(h, ms, each = () => {}) {
  const end = h.now + ms;
  while (h.alarm !== null && h.alarm <= end) {
    h.now = Math.max(h.now, h.alarm);
    each();
    h.tick();
  }
  h.now = end;
}
const on = (h, name) => Boolean(h.state.members.get(id(name))?.conn);

function two(anna = { pings: 20 }, bert = { pings: 20 }) {
  const h = new Harness();
  h.join("a", "anna", anna);
  h.join("b", "bert", bert);
  const doc = {
    teams: { A: [id("anna")], B: [id("bert")] },
    started: true,
    n: 1,
    match: { players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] } },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  h.take("a");
  h.take("b");
  return h;
}

test("45 s with nothing from it: away, the seat kept, the host passed, and back", () => {
  const h = two();
  pass(h, 44_000, () => h.ping("b"));
  assert.ok(on(h, "anna"));
  h.ping("b");
  pass(h, 2000);
  assert.equal(on(h, "anna"), false);
  assert.ok(on(h, "bert"));
  assert.ok(h.state.members.has(id("anna")), "still a member");
  assert.deepEqual(h.state.doc.value.teams.A, [id("anna")]);
  const said = h.take("b").find((f) => f.t === "member");
  assert.equal(said.member.connected, false);
  pass(h, LIMITS.hostGraceMs + 1000, () => h.ping("b"));
  assert.equal(h.state.host, id("bert"));
  const back = h.join("a2", "anna", { pings: 20 });
  assert.equal(back.host, id("anna"), "the host again");
  assert.equal(back.match.n, 1);
});

test("a ping every 20 s keeps it, one lost among them, through a sleep of the pitch", () => {
  const h = two();
  for (let i = 1; i <= 12; i++) {
    pass(h, 20_000);
    if (i % 2) {
      h.ping("a");
      h.ping("b");
    }
    if (i % 5 === 0) h.wake();
  }
  assert.ok(on(h, "anna") && on(h, "bert"));
});

test("a client that never said how often it pings is never taken for quiet", () => {
  const h = two({}, {});
  pass(h, 10 * 60_000);
  assert.ok(on(h, "anna") && on(h, "bert"));
  const one = two({}, { pings: 20 });
  pass(one, 60_000);
  assert.ok(on(one, "anna"));
  assert.equal(on(one, "bert"), false);
});

test("a page in the background says it pings each minute, and is held to that", () => {
  const h = two();
  h.ping("a");
  h.send("a", { t: "ping", every: 60 });
  assert.equal(h.last("a").t, "pong");
  pass(h, 120_000, () => h.ping("b"));
  assert.ok(on(h, "anna"));
  h.wake();
  h.ping("b");
  pass(h, 6000);
  assert.equal(on(h, "anna"), false);
});

test("alone, nobody is taken off, and no alarm is set for it", () => {
  const h = new Harness();
  h.join("a", "anna", { pings: 20 });
  assert.equal(h.state.quietAt, null);
  pass(h, 5 * 60_000);
  assert.ok(on(h, "anna"));
});

test("one that pings sooner is looked at sooner, joined later or back in front", () => {
  const h = two({ pings: 60 }, { pings: 60 });
  const others = () => (h.ping("a"), h.ping("b"));
  h.join("c", "cleo", { pings: 20 });
  pass(h, 46_000, others);
  assert.equal(on(h, "cleo"), false);
  h.send("a", { t: "ping", every: 20 });
  h.pinged.a = 0;
  pass(h, 46_000, () => h.ping("b"));
  assert.equal(on(h, "anna"), false);
  assert.ok(on(h, "bert"));
});

test("frames move no alarm", () => {
  const h = two();
  const { alarm } = h;
  for (let i = 0; i < 10; i++)
    h.send("a", { t: "cast", d: { t: "aim", i } }, { dt: 200 });
  assert.equal(h.alarm, alarm);
});
