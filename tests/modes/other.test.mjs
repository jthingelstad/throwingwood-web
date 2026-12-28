// "Play something else" (src/modes/other.ts) and the pitch's `move` frame (PROTOCOL.md
// section 5): the client's half, on a socket of the test's own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOVED_WAIT, movedAgain, openOther } from "../../src/modes/other.ts";
import { fakeDom } from "../ui/fake-dom.mjs";
import { PitchClient } from "../../src/net/pitch-client.ts";

// A client that is on a pitch, as far as `move` can tell.
function joined() {
  const sent = [];
  const c = Object.create(PitchClient.prototype);
  Object.assign(c, { joined: true, sent, heard: [] });
  c.send = (m) => (sent.push(m), true);
  c.emit = (name, e) => c.heard.push([name, e]);
  return c;
}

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
    { play: async () => true },
  );
  const named = (id) => root.querySelector(`[data-test=other-${id}]`);
  assert.match(named("two").textContent, /^Two Kubb · Preview/);
  assert.equal(named("one").textContent, "One Kubb");
  assert.equal(named("kubb").textContent, "KubbThe game");
});

test("the host is told who is left out before the game changes", async () => {
  const { body: root } = fakeDom();
  const played = [];
  let took = false;
  const play = async (id) => (played.push(id), took);
  const games = [{ id: "two", name: "Two Kubb" }];
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const at = (name) => root.querySelector(`[data-test=${name}]`);
  const note = () => root.querySelector(".lobby-note").textContent;

  let card = openOther(root, games, { play, staying: () => ["Olga", "Per"] });
  assert.equal(at("other-without").hidden, true);
  at("other-two").dispatch("click");
  await settle();
  assert.deepEqual(played, []);
  assert.match(
    note(),
    /^Cannot come along: Olga, Per\. That takes the newest version of the game\.$/,
  );
  // the pitch did not take it: said so, and it can be picked again
  at("other-without").dispatch("click");
  await settle();
  assert.deepEqual(played, ["two"]);
  assert.match(note(), /^That did not work/);
  assert.equal(at("other-two").disabled, false);
  card.close();

  // everyone can: straight there, and the card waits for the pitch's word
  took = true;
  played.length = 0;
  card = openOther(root, games, { play });
  at("other-two").dispatch("click");
  await settle();
  assert.deepEqual(played, ["two"]);
  assert.equal(note(), "Changing the game…");
  assert.equal(at("other-two").disabled, true);
  card.close();
});
