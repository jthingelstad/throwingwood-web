// The throw level locked for the match (server 40, PROTOCOL.md section 5 "me"): while a
// match runs, a seated member keeps `me.throw` at its seat's, whatever a `me` or a join
// says; everyone (the sender too) is told what is kept. Anyone not seated, and everyone
// between matches, changes it as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Harness, id, start, act } from "./harness.mjs";

const players = {
  A: [{ id: id("anna"), throw: "easy" }],
  B: [{ id: id("bert") }],
};
const begin = (h) =>
  h.send(
    "a",
    start(h.state.doc.v, 1, {
      doc: { started: true, n: 1, match: { n: 1, players } },
    }),
  );
const lastMember = (h, conn, who) =>
  h
    .take(conn)
    .filter((f) => f.t === "member" && f.member.id === id(who))
    .at(-1)?.member;

test("a seated player's throw is kept at its seat's while the match runs", () => {
  const h = new Harness();
  h.join("a", "anna", { me: { name: "Mighty Maple", throw: "easy" } });
  h.join("b", "bert", { me: { name: "Lucky Larch" } });
  h.join("c", "carl", { me: { name: "Brave Birch" } });
  // between matches: anyone changes it, and everyone hears it
  h.send("b", { t: "me", me: { throw: "hard" } });
  assert.equal(lastMember(h, "a", "bert").me.throw, "hard");
  h.send("b", { t: "me", me: { throw: null } });
  assert.equal(lastMember(h, "a", "bert").me.throw, undefined);
  begin(h);
  h.take("a");
  h.take("b");
  h.take("c");

  // anna (Easy at the start) asks for Hard: kept Easy, told to her and the others
  h.send("a", { t: "me", me: { throw: "hard", ready: true } });
  const toAnna = lastMember(h, "a", "anna");
  assert.equal(toAnna.me.throw, "easy");
  assert.equal(toAnna.me.ready, true, "the rest of the `me` is merged");
  assert.equal(lastMember(h, "b", "anna").me.throw, "easy");
  // bert (Standard: his seat has none) asks for Easy: none kept
  h.send("b", { t: "me", me: { throw: "easy" } });
  assert.equal(lastMember(h, "c", "bert").me.throw, undefined);
  // a join again (a reconnect) cannot change it either
  h.join("b2", "bert", { me: { name: "Lucky Larch", throw: "hard" } });
  assert.equal(h.state.members.get(id("bert")).me.throw, undefined);
  // carl sits it out: his is his own
  h.send("c", { t: "me", me: { throw: "hard" } });
  assert.equal(lastMember(h, "a", "carl").me.throw, "hard");

  // the match over: free again
  h.send("a", act(1, { over: true }));
  h.send("a", { t: "me", me: { throw: "hard" } });
  assert.equal(lastMember(h, "b2", "anna").me.throw, "hard");
});

test("one who comes back says their throw and READY afresh (server 84)", () => {
  const h = new Harness();
  const bert = () => h.state.members.get(id("bert")).me;
  h.join("a", "anna", { me: { name: "Mighty Maple" } });
  h.join("b", "bert", {
    me: { name: "Lucky Larch", throw: "hard", ready: true },
  });
  assert.equal(bert().throw, "hard");
  h.close("b");
  // Standard is left out of a join, and so is a READY not pressed
  h.join("b2", "bert", { me: { name: "Lucky Larch" } });
  assert.equal(bert().throw, undefined);
  assert.equal(bert().ready, undefined);
  // a line that dropped joins again with both
  h.close("b2");
  h.join("b3", "bert", {
    me: { name: "Lucky Larch", throw: "easy", ready: true },
  });
  assert.deepEqual([bert().throw, bert().ready], ["easy", true]);
});
