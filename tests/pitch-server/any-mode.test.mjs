// A pitch plays any mode (PROTOCOL.md section 4f): the host picks what is played between
// matches, everyone whose app plays every mode stays, and the pitch remembers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start } from "./harness.mjs";
import { step } from "../../backend/pitch-server/core.ts";

const LANES = [
  "variant:speed:2",
  "variant:speed:2:many:pitch:12",
  "variant:speed:2:kingrace:pitch:12",
];
const RECORD = {
  name: null,
  scene: "day",
  open: false,
  fixed: true,
  quick: false,
  tag: "#K7QM3RXT",
  opened: null,
  faded: false,
  pin: null,
};
const ANY = { rev: 3, variant: "any", lanes: 1, features: LANES };

function pitch(record = {}, options = {}) {
  const h = new Harness({ options });
  const given = { ...RECORD, ...record };
  h.apply(step(h.state, { type: "record", record: given, now: h.now }).effects);
  return h;
}
const enter = (h, conn, name, extra = {}) => {
  const { features, ...rest } = { ...ANY, ...extra };
  return h.join(conn, name, { ...rest, me: { features } });
};
const set = (h, conn, change, base = h.state.doc.v) => {
  h.send(conn, {
    t: "set",
    id: 1,
    base,
    doc: change({ ...h.state.doc.value }),
  });
  return h.take(conn).find((f) => ["ok", "no", "error"].includes(f.t));
};
const play = (variant, game, scene) => (doc) => {
  const out = { ...doc, settings: { scene } };
  delete out.variant;
  delete out.game;
  if (variant) out.variant = variant;
  if (game) out.game = game;
  return out;
};

test("the host picks mode after mode and nobody leaves", () => {
  const h = pitch();
  enter(h, "a", "anna");
  enter(h, "b", "bert");
  enter(h, "w", "wanda", { role: "observer" });
  for (const [variant, game, scene] of [
    ["speed", "kingrace", null],
    ["baseball", null, "ballpark"],
    [null, null, "mars"],
    ["power", null, null],
  ]) {
    const said = set(h, "a", play(variant, game, scene ?? undefined));
    assert.equal(said.t, "ok", JSON.stringify(said));
    const doc = h.take("b").find((f) => f.t === "doc").doc;
    assert.equal(doc.variant ?? null, variant);
    assert.equal(h.state.members.size, 3);
    const push = h.pushes.at(-1);
    assert.deepEqual(
      [push.topic, push.body.pick.variant, push.body.pick.game],
      ["game", variant, game],
    );
  }
});

test("what is played stays when the pitch wakes and when someone comes back", () => {
  const h = pitch();
  enter(h, "a", "anna");
  assert.equal(set(h, "a", play("baseball", null, "ballpark")).t, "ok");
  h.close("a");
  h.tick(1000);
  h.wake();
  const back = enter(h, "a", "anna");
  assert.equal(back.doc.variant, "baseball");
  assert.equal(back.doc.settings.scene, "ballpark");
  // the record, read again, does not put Kubb back
  h.apply(
    step(h.state, { type: "record", record: RECORD, now: h.now }).effects,
  );
  assert.equal(h.state.doc.value.variant, "baseball");
  // and back to Kubb, on a pitch made for a mode
  const m = pitch({ variant: "baseball", scene: "ballpark" });
  enter(m, "a", "anna");
  assert.equal(set(m, "a", play(null, null, "day")).t, "ok");
  assert.equal(m.join("k", "karl", { rev: 3 }).t, "joined");
});

test("an app without every mode is told to update, and takes its place back later", () => {
  const h = pitch();
  enter(h, "a", "anna");
  h.join("b", "bert", { rev: 3 });
  // the host is shown who would be left
  assert.deepEqual(h.state.members.get(id("bert")).any, undefined);
  assert.equal(set(h, "a", play("baseball", null, "ballpark")).t, "ok");
  const told = h.take("b").find((f) => f.t === "error");
  assert.deepEqual([told.code, told.why], ["update", "variant"]);
  assert.equal(h.state.members.has(id("bert")), false);
  assert.equal(h.join("b", "bert", { rev: 3 }).code, "update");
  assert.equal(set(h, "a", play(null, null, "day")).t, "ok");
  assert.equal(h.join("b", "bert", { rev: 3 }).t, "joined");
});

test("the host hears that a guest who comes plays every mode, with no card to show", () => {
  const h = pitch();
  enter(h, "a", "anna");
  h.take("a");
  enter(h, "b", "bert");
  const said = h.take("a").find((f) => f.t === "member");
  assert.deepEqual([said.member.id, said.member.any], [id("bert"), true]);
  assert.equal("card" in said.member, false);
});

test("a new scene in the same game takes nobody off", () => {
  const h = pitch();
  enter(h, "a", "anna");
  h.join("b", "bert", { rev: 3 });
  assert.equal(set(h, "a", play(null, null, "mars")).t, "ok");
  assert.equal(h.state.members.has(id("bert")), true);
});

test("only the host, only between matches, only games there are", () => {
  const h = pitch();
  enter(h, "a", "anna");
  enter(h, "b", "bert");
  const no = (conn, change) => {
    const f = set(h, conn, change);
    assert.equal(f.t, "error", JSON.stringify(f));
    assert.equal(h.state.doc.value.variant ?? null, null);
    return f.code;
  };
  no("b", play("baseball", null, "ballpark"));
  assert.equal(no("a", play("croquet", null, undefined)), "variant");
  assert.equal(no("a", play("baseball", null, "mars")), "bad-message");
  assert.equal(no("a", play("speed", "nonsense", undefined)), "bad-message");
  const doc = {
    ...h.state.doc.value,
    teams: { A: [id("anna")], B: [id("bert")] },
    started: true,
    n: 1,
    match: { players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] } },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  assert.equal(h.take("a").find((f) => f.t === "ok")?.re, "start");
  no("a", play("baseball", null, "ballpark"));
});

test("a pick is told however many pushes the day has had, and only the last one waits", () => {
  const h = pitch({}, { limits: { pushesPerDay: 0, pushBytesPerDay: 0 } });
  enter(h, "a", "anna");
  h.deliver = false; // the api does not answer
  assert.equal(set(h, "a", play("baseball")).t, "ok");
  assert.equal(set(h, "a", play("power")).t, "ok");
  const waiting = () => [...h.state.outbox.values()].map((e) => e.topic);
  assert.deepEqual(
    h.pushes.filter((p) => p.topic === "game").map((p) => p.body.pick.variant),
    ["baseball", "power"],
  );
  assert.deepEqual(
    waiting().filter((t) => t === "game"),
    ["game"],
  );
  h.wake();
  const left = [...h.state.outbox.values()].filter((e) => e.topic === "game");
  assert.deepEqual(
    left.map((e) => e.body.pick.variant),
    ["power"],
  );
});

test("a full outbox never loses the host's pick", () => {
  const h = pitch({}, { limits: { outboxMax: 1 } });
  enter(h, "a", "anna");
  h.deliver = false;
  assert.equal(set(h, "a", play("baseball")).t, "ok");
  h.send("a", start(h.state.doc.v, 1), { dt: 1000 });
  assert.ok([...h.state.outbox.values()].some((e) => e.topic === "game"));
});
