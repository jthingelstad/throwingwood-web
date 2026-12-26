// "Play something else" (src/modes/other.ts) and the pitch's `move` frame (PROTOCOL.md
// section 5): the client's half, on a socket of the test's own.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MOVED_WAIT,
  movedAgain,
  moveEveryone,
  openOther,
} from "../../src/modes/other.ts";
import { fakeDom } from "../ui/fake-dom.mjs";
import { PitchClient } from "../../src/net/pitch-client.ts";

const api = (code, asked = []) => ({
  asked,
  makePitch: async (body) => (asked.push(body), code && { code }),
});

test("the new pitch is made first, in the mode, then everyone is told", async () => {
  const told = [];
  const room = { move: async (...a) => told.push(a) };
  const a = api("k7m2qx4p");
  assert.equal(
    await moveEveryone({ room, api: a, variant: "two" }),
    "k7m2qx4p",
  );
  await moveEveryone({ room, api: a, variant: null });
  assert.deepEqual(a.asked, [
    { mode: "invite", variant: "two" },
    { mode: "invite", scene: "day" },
  ]);
  // a guest's are Quick Pitches
  const g = api("k7m2qx4p");
  const quick = { room: { move: async () => {} }, api: g, quick: true };
  await moveEveryone({ ...quick, variant: "two" });
  await moveEveryone({ ...quick, variant: null });
  assert.deepEqual(g.asked, [
    { quick: true, variant: "two" },
    { quick: true, scene: "day" },
  ]);
  assert.deepEqual(told, [
    ["k7m2qx4p", "two", null],
    ["k7m2qx4p", null, null],
  ]);
  await assert.rejects(moveEveryone({ room, api: api(null), variant: "two" }));
  assert.equal(told.length, 2, "nobody is moved to a pitch that was not made");
});

// A client that is on a pitch, as far as `move` can tell.
function joined() {
  const sent = [];
  const c = Object.create(PitchClient.prototype);
  Object.assign(c, { joined: true, sent, heard: [] });
  c.send = (m) => (sent.push(m), true);
  c.emit = (name, e) => c.heard.push([name, e]);
  return c;
}

test("a move is answered once, by its own id", async () => {
  const c = joined();
  const went = c.move("k7m2qx4p", "two");
  const { id, ...rest } = c.sent[0];
  assert.deepEqual(rest, { t: "move", to: "k7m2qx4p", variant: "two" });
  assert.equal(c.moved("another", null), false);
  c.onOk({ t: "ok", re: "move", id, moved: 1, stayed: 0 });
  await went;
  const refused = c.move("k7m2qx4p");
  c.onError({ re: "move", id: c.sent[1].id, code: "playing", message: "" });
  await assert.rejects(refused, { code: "playing" });
  c.send = () => false;
  await assert.rejects(c.move("k7m2qx4p"), { code: "closed" });
});

test("a move heard: where to, or that the others went", () => {
  const c = joined();
  c.frame({ t: "move", m: "host", to: "k7m2qx4p", variant: "two" });
  c.frame({ t: "move", m: "host", to: null });
  c.frame({ t: "move", m: "host", to: "../elsewhere", variant: "two" });
  c.frame({ t: "move", m: "host" });
  assert.deepEqual(c.heard, [
    ["move", { from: "host", to: "k7m2qx4p", variant: "two", game: null }],
    ["move", { from: "host", to: null, variant: null, game: null }],
  ]);
});

test("a watcher moved to an empty pitch tries again, a set number of times", () => {
  let at = "https://x.test/p/k7m2qx4p?observe=1&moved=1";
  let n = 0;
  while ((at = movedAgain(at))) {
    assert.match(at, /observe=1&moved=\d+$/);
    n++;
  }
  assert.equal(n, MOVED_WAIT.tries - 1);
  assert.equal(movedAgain("https://x.test/p/k7m2qx4p?observe=1"), null);
  assert.equal(movedAgain("https://x.test/p/k7m2qx4p?moved=x"), null);
});

test("the card marks a mode in Preview, and no other", async () => {
  const { body: root } = fakeDom();
  openOther(
    root,
    [
      { id: null, name: "Kubb", line: "The game" },
      { id: "two", name: "Two Kubb", line: "Earn it", beta: true },
      { id: "one", name: "One Kubb", beta: false },
    ],
    { move: async () => "", href: () => "" },
  );
  const named = (id) => root.querySelector(`[data-test=other-${id}]`);
  assert.match(named("two").textContent, /^Two Kubb · Preview/);
  assert.equal(named("one").textContent, "One Kubb");
  assert.equal(named("kubb").textContent, "KubbThe game");
});

test("the host is told who cannot come before anybody leaves", async () => {
  const { body: root } = fakeDom();
  const moved = [];
  const hooks = {
    move: async (id) => (moved.push(id), Promise.reject(new Error("no"))),
    href: () => "",
  };
  const games = [{ id: "two", name: "Two Kubb" }];
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const at = (name) => root.querySelector(`[data-test=${name}]`);

  let card = openOther(root, games, {
    ...hooks,
    staying: async () => ["Olga", "Per"],
  });
  assert.equal(at("other-without").hidden, true);
  at("other-two").dispatch("click");
  await settle();
  assert.deepEqual(moved, []);
  assert.match(
    root.querySelector(".lobby-note").textContent,
    /^Cannot come along: Olga, Per\. That takes the newest version of the game\.$/,
  );
  at("other-without").dispatch("click");
  await settle();
  assert.deepEqual(moved, ["two"]);
  card.close();

  // everyone can, or the pitch does not know the question: straight there
  for (const staying of [
    async () => [],
    async () => Promise.reject(new Error("bad-message")),
  ]) {
    moved.length = 0;
    card = openOther(root, games, { ...hooks, staying });
    at("other-two").dispatch("click");
    await settle();
    assert.deepEqual(moved, ["two"]);
    card.close();
  }
});

test("who would stay is asked of the pitch, by the same frame", async () => {
  const c = joined();
  const who = c.whoStays("two");
  const { id, ...rest } = c.sent[0];
  assert.deepEqual(rest, { t: "move", variant: "two", ask: true });
  c.onOk({ t: "ok", re: "move", id, moved: 1, stayed: 1, who: ["olga"] });
  assert.deepEqual(await who, ["olga"]);
});
