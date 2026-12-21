// No Holler (Jamie, 2026-12-21: "Holler should be removed entirely. Emotes replaced
// it."; PROTOCOL.md section 5 "cast", item 18). The App Store's Apple 3.2.0 and older can
// still cast a shout, as a player or as a revision 3 watcher, until they read
// `/versions.json`. These tests replay the frames that app sends (its
// `Holler.Piece.payload` through `PitchClient.cast(_:all: true)`) and hold what it gets
// back to what that build takes as silence:
// - a player's shout: nothing at all, to it or anyone, and no cast limit spent, so its
//   aim and emotes go on as if it had never shouted;
// - a watcher's shout: `error observer` with `re: "cast"`, which 3.2.0's OnlinePitch takes
//   as "this pitch takes no hollers" (`crowdRefused`: it hides HOLLER for the visit) and
//   its PitchClient finishes nothing on (no `id`); the socket stays and its emotes pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Harness, id } from "./harness.mjs";
import { LIMITS, OPTIONS } from "../../backend/pitch-server/core.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.mjs";

const KEY = "test-card-key-not-a-secret";
const NOW = 1_000_000;
const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();
const card = (acct) =>
  signCard(
    {
      acct,
      name: "Brave Birch",
      king: "snow",
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + CARD.ttl,
    },
    KEY,
    nodeMac,
  );

// Apple 3.2.0's two shouts, exactly as it casts them
const PHRASE = { t: "cast", d: { t: "shout", w: "NICE TOSS!" }, all: true };
const EMOJI = { t: "cast", d: { t: "shout", e: "🎉" }, all: true };
const AIM = { t: "cast", d: { t: "aim", s: { x: 1 } } };
const EMOTE = { t: "emote", id: "crying-baton" }; // free to every card

// anna plays on 3.2.0 (rev 3, emotes); bert plays on 2.0 (rev 2); olga watches on 3.2.0
// and otto on 2.0
function pitch() {
  const h = new Harness({ options: { cardKey: KEY } });
  h.now = NOW;
  const three = (acct) => ({ rev: 3, emotes: 1, card: card(acct) });
  h.join("a", "anna", three("AnnaAccount00001"));
  h.join("b", "bert");
  h.join("o", "olga", { role: "observer", ...three("OlgaAccount00003") });
  h.join("p", "otto", { role: "observer" });
  for (const c of ["a", "b", "o", "p"]) h.take(c);
  return h;
}
const everyone = (h) => ["a", "b", "o", "p"].map((c) => h.take(c));

test("the switch and its gap are gone", () => {
  assert.equal("crowdShout" in OPTIONS, false);
  assert.equal("crowdShoutMs" in LIMITS, false);
});

test("a player's shout is dropped: nobody hears it and the sender is told nothing", () => {
  const h = pitch();
  h.send("a", PHRASE);
  h.send("a", EMOJI, { dt: 1 });
  h.send("b", PHRASE, { dt: 1 });
  assert.deepEqual(everyone(h), [[], [], [], []]);
});

test("a player's shouts never spend the cast limit: the aim after a burst still goes", () => {
  const h = pitch();
  // more shouts at once than the cast burst, as fast as the message limit lets through
  for (let i = 0; i < LIMITS.castBurst + 4; i++) h.send("a", PHRASE);
  assert.deepEqual(h.take("a"), [], "no `error rate` for the shouts");
  // at once after them, a full burst of aims all goes (the message limit's burst holds
  // the shouts and the aims together)
  assert.ok(LIMITS.castBurst + 4 + LIMITS.castBurst <= LIMITS.msgBurst);
  for (let i = 0; i < LIMITS.castBurst; i++) h.send("a", AIM);
  const got = h.take("b");
  assert.equal(got.length, LIMITS.castBurst);
  assert.ok(got.every((f) => f.t === "cast" && f.d.t === "aim"));
  assert.deepEqual(h.take("a"), []);
});

test("a watcher's shout is refused observer with re cast, and nothing reaches anyone else", () => {
  const h = pitch();
  for (const [conn, f] of [
    ["o", PHRASE],
    ["o", EMOJI],
    ["p", PHRASE],
  ]) {
    h.send(conn, f, { dt: 2500 });
    const said = h.take(conn);
    assert.equal(said.length, 1);
    assert.deepEqual(
      { t: said[0].t, code: said[0].code, re: said[0].re, id: said[0].id },
      { t: "error", code: "observer", re: "cast", id: undefined },
    );
    for (const other of ["a", "b", "o", "p"].filter((c) => c !== conn))
      assert.deepEqual(h.take(other), [], `${other} hears nothing`);
  }
});

test("after shouting, a watcher and a player still emote and stay on the pitch", () => {
  const h = pitch();
  h.send("o", PHRASE);
  h.send("a", PHRASE);
  h.take("o");
  h.send("o", EMOTE, { dt: 1 });
  h.send("a", EMOTE, { dt: 1 });
  assert.deepEqual(h.take("o"), [{ t: "emote", m: id("anna"), id: EMOTE.id }]);
  assert.deepEqual(h.take("a"), [{ t: "emote", m: id("olga"), id: EMOTE.id }]);
  assert.equal(h.closed?.size ?? 0, 0);
});
