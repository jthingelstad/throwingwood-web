// A game mode's pitch (PROTOCOL.md section 4e): who may join it, its week for a match,
// the seat an account takes up again from any device, and its pushes and listing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Harness, act, id, start } from "./harness.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.ts";
import {
  MODES,
  VARIANTS,
  snapFacts,
} from "../../backend/pitch-server/variants.ts";
import {
  LIMITS,
  cleanRecord,
  listingEntry,
  step,
} from "../../backend/pitch-server/core.ts";

const KEY = "test-card-key-not-a-secret";
const DAY = 24 * 3600 * 1000;
const waits = (side) => JSON.stringify({ save: { game: { attacker: side } } });
const WEEK = 7 * DAY;
const ANNA = "AnnaAnnaAnnaAnna";
const BERT = "BertBertBertBert";
const nodeMac = (key, text) => createHmac("sha256", key).update(text).digest();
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

function pitch({ variant = "baseball", record = {}, ...options } = {}) {
  const h = new Harness({ options: { cardKey: KEY, ...options } });
  const given = { ...RECORD, ...(variant ? { variant } : {}), ...record };
  h.apply(step(h.state, { type: "record", record: given, now: h.now }).effects);
  return h;
}
const card = (h, acct, m = ["baseball"], extra = {}) =>
  signCard(
    {
      acct,
      name: "Brave Birch",
      king: "snow",
      iat: Math.floor(h.now / 1000),
      exp: Math.floor(h.now / 1000) + CARD.ttl,
      ...(m ? { m } : {}),
      ...extra,
    },
    KEY,
    nodeMac,
  );
const enter = (h, conn, name, acct, extra = {}) =>
  h.join(conn, name, {
    rev: 3,
    variant: "baseball",
    card: card(h, acct),
    ...extra,
  });

// Anna and Bert in a running match, one a side
function playing(options) {
  const h = pitch(options);
  const j = enter(h, "a", "anna", ANNA);
  assert.equal(j.t, "joined");
  enter(h, "b", "bert", BERT);
  const doc = {
    ...h.state.doc.value,
    teams: { A: [id("anna")], B: [id("bert")] },
    started: true,
    n: 1,
    match: {
      players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] },
    },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  assert.equal(h.take("a").find((f) => f.t === "ok")?.re, "start");
  h.send("a", act(1));
  h.take("a");
  h.take("b");
  return h;
}

test("a join that names no mode comes from an app before them: it is told to update", () => {
  const h = pitch();
  const none = {
    t: "error",
    code: "update",
    message: "This pitch plays a game mode. Update Throwing Wood to play it.",
    rev: 3,
    why: "variant",
    re: "join",
  };
  assert.deepEqual(h.join("a", "anna"), none);
  assert.deepEqual(h.join("b", "anna", { rev: 3 }), none);
  // an app without modes, signed in to an account that has them
  assert.deepEqual(h.join("c", "anna", { rev: 3, card: card(h, ANNA) }), none);
  assert.deepEqual(
    h.join("d", "olga", { rev: 3, role: "observer", card: card(h, ANNA) }),
    none,
  );
  assert.equal(h.state.fresh, true);
  // faded or not, it learns nothing
  const f = pitch({ record: { faded: true } });
  assert.deepEqual(f.join("a", "anna", { rev: 3 }), none);
});

test("a join that names the mode is taken from anybody, card or none", () => {
  const joins = (h, extra) => {
    const f = h.join("a", "anna", { rev: 3, variant: "baseball", ...extra });
    h.send("a", { t: "leave" });
    h.take("a");
    h.tick(60_000); // joins from one place are counted by the minute
    return f;
  };
  const h = pitch();
  const old = card(h, ANNA);
  h.now += (CARD.ttl + 1) * 1000;
  const cards = {
    none: undefined,
    invalid: "nonsense",
    expired: old,
    taken: card(h, ANNA, null),
    other: card(h, ANNA, ["power"]),
  };
  for (const role of ["player", "observer"]) {
    if (role === "observer")
      h.join("p", "paul", { rev: 3, variant: "baseball" });
    for (const [why, token] of Object.entries(cards)) {
      const f = joins(h, { role, ...(token ? { card: token } : {}) });
      assert.deepEqual([f.t, f.role], ["joined", role], why);
      assert.equal(f.doc.variant, "baseball");
      // one that fails says so, as on a pitch of Kubb, and the player is a guest
      const said = ["other", "taken"].includes(why)
        ? { taken: true }
        : token && { taken: false, why };
      assert.deepEqual(
        said && { taken: f.card.taken, ...(f.card.why && { why: f.card.why }) },
        said,
      );
      // which modes a card may play is nobody's to see
      assert.equal(JSON.stringify(f).includes('"m":'), false);
    }
    // another mode's link is told which this is
    const f = joins(h, { role, variant: "power", card: card(h, ANNA) });
    assert.deepEqual(
      [f.code, f.why, f.variant],
      ["variant", "other", "baseball"],
    );
    assert.ok(f.message.length > 10);
  }
});

test("a guest plays a mode's match as anybody: starts, acts, comes back by their key", () => {
  const h = pitch();
  const guest = { rev: 3, variant: "baseball" };
  assert.equal(h.join("a", "anna", guest).host, id("anna"));
  enter(h, "b", "bert", BERT);
  h.send(
    "a",
    start(h.state.doc.v, 1, {
      snap: waits("A"),
      doc: {
        ...h.state.doc.value,
        teams: { A: [id("anna")], B: [id("bert")] },
        started: true,
        n: 1,
        match: {
          players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] },
        },
      },
    }),
  );
  assert.equal(h.take("a").find((f) => f.t === "ok")?.re, "start");
  h.send("a", act(1, { snap: waits("A") }));
  // away for days, and nobody to tell: the turn is a guest's
  h.close("a");
  h.close("b");
  h.tick(2 * DAY);
  assert.equal(
    h.pushes.some((p) => p.topic === "turn"),
    false,
  );
  // the seat is the member's and its key's, on no other device and with no other card
  assert.equal(h.join("x", "anna", { ...guest, key: "wrong" }).code, "bad-key");
  const other = enter(h, "y", "anna-phone", ANNA);
  assert.equal(other.you, id("anna-phone"));
  const back = h.join("a", "anna", guest);
  assert.deepEqual([back.t, back.you], ["joined", id("anna")]);
  h.send("a", act(2, { over: true, snap: won("A", "nine") }));
  assert.equal(h.take("a").at(-1).t, "ok");
  // the result: an account for its own seat, nobody for the guest's
  const keep = h.pushes.find((p) => p.topic === "keep").body;
  assert.equal(keep.variant, "baseball");
  assert.deepEqual(keep.accounts, { A: [null], B: [BERT] });
});

test("Kubb's pitch is the same whether a join names a mode or not", () => {
  const plain = pitch({ variant: null });
  const named = pitch({ variant: null });
  const a = plain.join("a", "anna", { rev: 3 });
  const b = named.join("a", "anna", { rev: 3, variant: "baseball" });
  assert.equal("variant" in a.doc, false);
  assert.deepEqual({ ...b, key: "" }, { ...a, key: "" });
  assert.equal("variant" in cleanRecord(RECORD), false);
});

test("the lobby keeps its mode", () => {
  const h = pitch();
  const j = enter(h, "a", "anna", ANNA);
  // on the mode's own scene, or none named for its first
  const at = pitch({ record: { scene: "ballpark" } });
  const doc = enter(at, "a", "anna", ANNA).doc;
  assert.deepEqual(doc.settings, { scene: "ballpark" });
  const first = pitch({ record: { scene: null } });
  assert.deepEqual(enter(first, "a", "anna", ANNA).doc.settings, {
    scene: "ballpark",
  });
  // never one of Kubb's, nor another mode's
  for (const scene of ["day", "forge"])
    assert.equal(
      cleanRecord({ ...RECORD, variant: "baseball", scene }).scene,
      "ballpark",
    );
  h.send("a", {
    t: "set",
    id: 1,
    base: h.state.doc.v,
    doc: { ...j.doc, settings: { scene: "mars" } },
  });
  assert.equal(h.take("a").at(-1).code, "fixed");
  const { variant, ...bare } = j.doc;
  for (const doc of [bare, { ...j.doc, variant: "power" }]) {
    h.send("a", { t: "set", id: 1, base: h.state.doc.v, doc });
    assert.equal(h.take("a").at(-1).code, "fixed");
  }
});

test("no pitch of Kubb takes a mode's scene, whoever made it", () => {
  assert.equal(cleanRecord({ ...RECORD, scene: "forge" }).scene, null);
  // a lasting pitch and one with no record, as the apps before 3.0 make
  for (const h of [pitch({ variant: null }), new Harness()]) {
    const j = h.join("a", "anna");
    const write = (scene) => {
      h.send("a", {
        t: "set",
        id: 1,
        base: h.state.doc.v,
        doc: { ...(j.doc ?? { v: 1 }), settings: { scene } },
      });
      return h.take("a").at(-1);
    };
    for (const scene of VARIANTS.flatMap((v) => MODES[v].scenes))
      assert.equal(write(scene).code, "fixed");
    assert.equal(write("day").t, "ok");
  }
});

test("a mode's game is the lobby's first, and the host's to change", () => {
  const h = pitch({ variant: "speed", record: { game: "kingrace" } });
  const j = h.join("a", "anna", {
    rev: 3,
    variant: "speed",
    card: card(h, ANNA, ["speed"]),
  });
  assert.equal(j.doc.game, "kingrace");
  const { game, ...doc } = j.doc;
  h.send("a", { t: "set", id: 1, base: h.state.doc.v, doc });
  assert.equal(h.take("a").at(-1).t, "ok");
  // a game the mode has not is dropped
  assert.equal(
    "game" in cleanRecord({ ...RECORD, variant: "baseball", game: "kingrace" }),
    false,
  );
});

// A race: both throw at once, so every other commit names a `seq` already taken, is
// refused and goes again unchanged. Five minutes of it at a baton each two seconds.
test("a race of five minutes is inside every budget, refusals and all", () => {
  const h = playing();
  h.now += 60_000;
  let seq = 1;
  let refused = 0;
  const throwing = { a: 0, b: 0 };
  for (let round = 0; round < 150; round++) {
    h.now += 2000;
    const next = seq + 1;
    for (const conn of ["a", "b"]) {
      const msg = act(next, { id: `${conn}-${++throwing[conn]}` });
      h.send(conn, msg);
      const got = h.take(conn).find((f) => f.t === "ok" || f.t === "refused");
      if (got.t === "ok") {
        seq = got.seq;
        continue;
      }
      assert.deepEqual([got.why, got.head.seq], ["seq", next]);
      refused++;
      // the same action, sent again on the head it was told
      h.send(conn, { ...msg, seq: got.head.seq + 1 });
      const again = h.take(conn).find((f) => f.t === "ok" || f.t === "refused");
      assert.equal(again.t, "ok", JSON.stringify(again));
      seq = again.seq;
    }
  }
  assert.deepEqual([refused, seq], [150, 301]);
  // nothing said of any of it, and every action kept
  assert.deepEqual(h.notes, []);
  assert.equal(h.pushes.filter((p) => p.topic === "act").length, 301);
});

test("a mode that takes turns starts without the other player", () => {
  const h = pitch();
  enter(h, "a", "anna", ANNA);
  enter(h, "b", "bert", BERT);
  h.close("b");
  const doc = {
    ...h.state.doc.value,
    started: true,
    n: 1,
    match: {
      players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] },
    },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  assert.equal(h.take("a").find((f) => f.t === "ok")?.re, "start");
});

test("a host starts a game only with the options its client knows", () => {
  const h = pitch();
  const FEATURE = "variant:baseball:2";
  enter(h, "a", "anna", ANNA, { me: { features: [FEATURE] } });
  enter(h, "b", "bert", BERT);
  const doc = {
    ...h.state.doc.value,
    variantOptions: { innings: 9 },
    started: true,
    n: 1,
    match: {
      players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] },
    },
  };
  h.take("a");
  h.send("a", start(h.state.doc.v, 1, { doc }));
  const no = h.take("a").at(-1);
  assert.deepEqual([no.t, no.code, no.re], ["error", "options", "start"]);
  assert.deepEqual(no.options, ["innings"]);
  assert.equal(h.state.match, null);
  h.send("a", {
    t: "me",
    me: { features: [FEATURE, `${FEATURE}:innings`] },
  });
  h.take("a");
  h.send("a", start(h.state.doc.v, 1, { doc }));
  assert.equal(h.take("a").at(-1).re, "start");
  assert.equal(h.state.match.n, 1);
});

test("the next game starts from the lobby, never over one being played", () => {
  const h = playing();
  const doc = { ...h.state.doc.value, n: 2 };
  h.send("a", start(h.state.doc.v, 2, { doc }));
  const no = h.take("a").at(-1);
  assert.deepEqual([no.code, no.re], ["playing", "start"]);
  assert.equal(h.state.match.n, 1);
  // back to the lobby, then the next
  const lobby = { ...doc, started: false, match: null };
  h.send("a", { t: "set", id: "lobby", base: h.state.doc.v, doc: lobby });
  h.send("a", start(h.state.doc.v, 2, { doc }));
  assert.equal(h.take("a").at(-1).re, "start");
  assert.equal(h.state.match.n, 2);
});

test("a mode's match waits a week for its people", () => {
  const h = playing();
  h.close("a");
  h.close("b");
  const gone = h.now;
  assert.ok(LIMITS.variantAbandonMs === WEEK);
  h.tick(LIMITS.hostGraceMs);
  assert.equal(h.alarm, gone + WEEK);
  h.tick(WEEK - LIMITS.hostGraceMs - 1);
  h.wake();
  assert.equal(h.state.match.over, false);
  // back the next moment, on the same device, to the running match
  const j = enter(h, "a", "anna", ANNA);
  assert.deepEqual([j.t, j.match.seq, j.doc.started], ["joined", 1, true]);
  h.close("a");
  h.tick(WEEK);
  assert.equal(h.state.match.over, true);
});

// a mode paused for everybody (a deploy), with this pitch in use
const pause = (h, mode = "baseball") => {
  h.options = { ...h.options, disabledModes: [mode] };
  h.wake();
};
test("a paused mode: a running match is finished by who has a seat in it, and nobody else comes in", () => {
  const guest = { rev: 3, variant: "baseball" };
  const why = (f) => [f.t, f.code, f.why];
  const refused = ["error", "variant", "account"];
  const h = pitch();
  h.join("a", "anna", guest);
  enter(h, "b", "bert", BERT);
  const match = {
    players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] },
  };
  const next = (n) =>
    start(h.state.doc.v, n, {
      doc: { ...h.state.doc.value, started: true, n, match },
    });
  h.send("a", next(1));
  h.close("a");
  h.close("b");
  pause(h);
  // to play: an account on any device, a guest as their own member; not to watch it
  assert.deepEqual(
    why(enter(h, "o", "olga", BERT, { role: "observer" })),
    refused,
  );
  assert.equal(h.join("x", "anna", { ...guest, key: "wrong" }).code, "bad-key");
  assert.equal(h.join("a", "anna", guest).t, "joined");
  assert.equal(enter(h, "b", "bert-phone", BERT).you, id("bert"));
  h.send("b", act(1));
  assert.equal(h.take("b").at(-1).t, "ok");
  // nobody else, signed in or not
  assert.deepEqual(why(h.join("c", "cleo", guest)), refused);
  assert.deepEqual(why(enter(h, "c", "cleo", "CleoCleoCleoCleo")), refused);
  h.send("b", act(2, { over: true }));
  h.take("a");
  h.send("a", next(2));
  const no = h.take("a").at(-1);
  assert.deepEqual([no.code, no.re, no.why], ["variant", "start", "account"]);
  assert.equal(h.state.match.n, 1);
  // and with the match over they do not come back
  h.close("a");
  h.close("b");
  assert.deepEqual(why(h.join("a", "anna", guest)), refused);
  assert.deepEqual(why(enter(h, "b", "bert-phone", BERT)), refused);
});

const won = (winner, how = "resigned") =>
  JSON.stringify({ save: { game: { phase: "over", winner, how } } });
const claim = (seq, extra = {}) =>
  act(seq, {
    a: { type: "resign", side: "B" },
    snap: won("A"),
    over: true,
    claim: true,
    ...extra,
  });

test("a side that has not thrown for a week: the other ends the match, as its resignation", () => {
  const h = playing();
  h.send("a", act(2, { snap: waits("B") }));
  const since = h.now;
  h.close("b");
  h.take("a");
  const last = (extra) => {
    h.send("a", claim(3, extra));
    return h.take("a").at(-1);
  };
  h.tick(WEEK - 1000);
  assert.equal(last().why, "sender"); // too soon
  // the waiting player's visits move nothing, and only they are told when
  h.close("a");
  const j = enter(h, "a", "anna", ANNA);
  assert.equal(j.match.claim, since + WEEK);
  const watcher = enter(h, "o", "olga", "OlgaOlgaOlgaOlga", {
    role: "observer",
  });
  assert.equal("claim" in watcher.match, false);
  h.tick(1000);
  h.take("a");
  // that side's resignation, which wins the match, and nothing else
  for (const no of [
    { a: { type: "resign", side: "A" } },
    { a: { type: "throw", side: "B" } },
    { a: { type: "resign", side: "B", more: 1 } },
    { snap: won("B") },
    { snap: won("A", "king") },
    { snap: waits("B") },
    { over: undefined },
  ])
    assert.equal(last(no).why, "sender", JSON.stringify(no));
  h.take("o");
  assert.equal(last().t, "ok");
  assert.equal(h.state.match.over, true);
  // everyone, and the kept replay, has it from the one who resigned
  const told = h.take("o").find((f) => f.t === "act");
  assert.deepEqual([told.m, told.over], [id("bert"), true]);
  const keep = h.pushes.find((p) => p.topic === "keep");
  assert.equal(JSON.stringify(keep.body).includes('"claim"'), false);
});

test("the week starts again with a throw of the absent side's, and nobody else ends it", () => {
  const h = playing();
  h.send("a", act(2, { snap: waits("B") }));
  h.tick(6 * DAY);
  h.send("b", act(3, { snap: waits("B") }));
  h.take("b");
  const from = h.now;
  h.send("a", { t: "resync" });
  assert.equal(
    h.take("a").findLast((f) => f.t === "state").match.claim,
    from + WEEK,
  );
  h.tick(WEEK);
  // the absent side itself
  h.send("b", claim(4));
  assert.equal(h.take("b").at(-1).why, "sender");
  h.send("a", claim(4));
  assert.equal(h.take("a").at(-1).t, "ok");
});

test("a match that waits on one side is kept a week past the week, for the other to end", () => {
  const h = playing();
  h.send("a", act(2, { snap: waits("B") }));
  h.close("a");
  h.close("b");
  h.tick(2 * WEEK - 1);
  h.wake();
  assert.equal(h.state.match.over, false);
  assert.ok(enter(h, "a", "anna", ANNA).match.claim <= h.now);
  h.close("a");
  h.tick(2 * WEEK);
  assert.equal(h.state.match.over, true);
});

const turns = (h) =>
  h.pushes.filter((p) => p.topic === "turn").map((p) => [p.k, p.body]);

test("whose turn it is, from the engine's own snapshot", () => {
  const turn = (s) => snapFacts(JSON.stringify(s)).turn;
  const game = (g) => ({ save: { game: { phase: "batons", ...g } } });
  assert.equal(turn(game({ attacker: "A" })), "A");
  // the side that owes the mode an action comes first
  assert.equal(turn(game({ attacker: "A", variant: { wait: "B" } })), "B");
  assert.equal(turn(game({ attacker: "A", phase: "over" })), null);
  // raising and punishing are the defender's
  for (const phase of ["raise", "punish"])
    assert.equal(
      turn(
        game({ attacker: "A", defender: "B", phase, variant: { wait: "A" } }),
      ),
      "B",
    );
  // a computer's side owes no baton to go
  const alone = { ...game({ attacker: "B" }), togo: { round: 1 } };
  assert.equal(turn({ ...alone, opts: { cpu: ["B"] } }), "A");
  const teams = { A: { players: [{ cpu: true }] }, B: { players: [{}] } };
  assert.equal(turn({ ...alone, opts: { teams } }), "B");
  // the throw to go is both sides' until one is in, open or sealed
  const togo = (t) => turn({ ...game({ attacker: "A" }), togo: t });
  assert.equal(togo({ round: 1 }), null);
  assert.equal(togo({ round: 1, A: {} }), "B");
  assert.equal(togo({ round: 1, commits: { B: "c" } }), "A");
  // both sealed: the one side whose baton is still to be shown, which only its own device can
  const both = { A: "a", B: "b" };
  assert.equal(togo({ round: 1, commits: both }), null);
  assert.equal(togo({ round: 1, commits: both, A: {} }), "B");
  assert.equal(togo({ round: 1, commits: both, B: {} }), "A");
  assert.equal(togo({ round: 1, commits: both, A: {}, B: {} }), null);
  // a race is everyone's
  assert.equal(turn({ race: { phase: "race" }, lanes: {} }), null);
  assert.deepEqual(
    snapFacts(JSON.stringify({ race: { winner: "B", how: "king" } })),
    { winner: "B", how: "king", turn: null },
  );
  for (const s of ["", "snap", "null", "7"])
    assert.deepEqual(snapFacts(s), { winner: null, how: null, turn: null });
});

test("the one whose sealed baton is still to be shown is told, and may be waited out", () => {
  const h = playing();
  const togo = (t) =>
    JSON.stringify({
      save: { game: { phase: "batons", attacker: "A" } },
      togo: { round: 1, ...t },
    });
  const commits = { A: "a", B: "b" };
  h.send("b", act(2, { snap: togo({ commits: { B: "b" } }) }));
  h.close("b");
  h.send("a", act(3, { snap: togo({ commits }) }));
  h.send("a", act(4, { snap: togo({ commits, A: {} }) }));
  const since = h.now;
  h.tick(LIMITS.turnAwayMs);
  assert.deepEqual(
    turns(h).map(([k, b]) => [k, b.accounts]),
    [["turn:1:4", [BERT]]],
  );
  h.send("a", { t: "resync" });
  assert.equal(
    h.take("a").findLast((f) => f.t === "state").match.claim,
    since + WEEK,
  );
  // in the opening throw only a resignation that counts at once ends the match
  h.tick(WEEK);
  const at = (now) =>
    claim(5, { a: { type: "resign", side: "B", now }, snap: won("A") });
  h.send("a", at("yes"));
  assert.equal(h.take("a").at(-1).why, "sender");
  h.send("a", at(true));
  assert.equal(h.take("a").at(-1).t, "ok");
  assert.equal(h.state.match.over, true);
});

test("a player the match waits on is told once, when they have been away a while", () => {
  const wait = LIMITS.turnAwayMs;
  const h = playing();
  h.send("a", act(2, { snap: waits("B") }));
  // on the pitch: never
  h.tick(DAY);
  assert.deepEqual(turns(h), []);
  // gone, and back before long
  h.close("b");
  h.tick(wait - 1);
  enter(h, "b", "bert", BERT);
  h.tick(wait);
  assert.deepEqual(turns(h), []);
  // watching it on another device is there too
  h.close("b");
  enter(h, "o", "olga", BERT, { role: "observer" });
  h.tick(wait);
  assert.deepEqual(turns(h), []);
  h.close("o");
  const due = h.now + wait;
  h.wake();
  assert.equal(h.alarm, due);
  h.tick(wait);
  const told = [
    "turn:1:2",
    {
      pitch: h.code,
      n: 1,
      seq: 2,
      head: 2,
      side: "B",
      accounts: [BERT],
      variant: "baseball",
    },
  ];
  assert.deepEqual(turns(h), [told]);
  // once a turn, asleep or awake, whoever comes and goes
  h.wake();
  h.tick(DAY);
  enter(h, "b", "bert", BERT);
  h.close("b");
  h.tick(wait);
  assert.equal(turns(h).length, 1);
  // back and throwing, they know: leaving in the middle of their turn tells nobody
  enter(h, "b", "bert", BERT);
  h.send("b", act(3, { snap: waits("A") }));
  h.send("a", act(4, { snap: waits("B") }));
  h.send("b", act(5, { snap: waits("B") }));
  h.close("b");
  h.tick(wait);
  assert.equal(turns(h).length, 1);
  // the next turn is news again
  enter(h, "b", "bert", BERT);
  h.send("b", act(6, { snap: waits("A") }));
  h.close("b");
  h.send("a", act(7, { snap: waits("B") }));
  h.tick(wait);
  assert.deepEqual(
    turns(h).map(([k]) => k),
    ["turn:1:2", "turn:1:7"],
  );
});

test("nobody is told of a turn that is nobody's, over, or Kubb's", () => {
  const told = (snap, { over = false, ...options } = {}) => {
    const h = playing(options);
    h.send("a", act(2, { snap, over }));
    h.close("a");
    h.close("b");
    h.tick(DAY);
    return turns(h).length;
  };
  assert.equal(told(waits("B")), 1);
  assert.equal(told(JSON.stringify({ race: { phase: "race" } })), 0);
  assert.equal(told("not json"), 0);
  assert.equal(told(waits("B"), { over: true }), 0);
  assert.equal(told(waits("B"), { variant: null }), 0);
});

test("the host moves everyone who follows to a pitch in another mode, guests too", () => {
  const h = pitch();
  const on = (conn, name, extra) =>
    h.join(conn, name, { rev: 3, variant: "baseball", moves: 1, ...extra });
  on("a", "anna"); // the host is a guest
  on("b", "bert", { card: card(h, BERT) });
  on("c", "cara");
  on("d", "dora", { card: card(h, "DoraDoraDoraDora"), moves: undefined });
  on("o", "olga", { role: "observer" });
  on("e", "edda");
  h.close("e");
  h.wake();
  const all = ["a", "b", "c", "d", "o"];
  const move = (conn, extra = {}) => {
    for (const x of all) h.take(x);
    h.send(conn, {
      t: "move",
      id: "m1",
      to: "zz9mpq2rstw",
      variant: "power",
      ...extra,
    });
    return Object.fromEntries(all.map((x) => [x, h.take(x)]));
  };
  const goes = {
    t: "move",
    m: id("anna"),
    to: "zz9mpq2rstw",
    variant: "power",
  };
  // an app that knows no `move` is told in the words it has, with no mode named
  const older = {
    t: "error",
    code: "update",
    message:
      "The others went to a game that needs a newer version. Update to join them.",
    rev: 3,
    why: "variant",
  };
  // who would stay, before anybody goes
  assert.deepEqual(move("a", { to: undefined, ask: true }), {
    a: [
      { t: "ok", re: "move", id: "m1", moved: 3, stayed: 1, who: [id("dora")] },
    ],
    b: [],
    c: [],
    d: [],
    o: [],
  });
  assert.deepEqual(move("a"), {
    a: [{ t: "ok", re: "move", id: "m1", moved: 3, stayed: 1 }],
    b: [goes],
    c: [goes],
    d: [older],
    o: [goes],
  });
  // to Kubb the same, and nobody needs a newer version for that
  const kubb = move("a", { variant: undefined });
  assert.deepEqual(kubb.c, [{ ...goes, variant: null }]);
  assert.deepEqual([kubb.a[0].moved, kubb.d], [3, []]);
  const refused = (conn, extra) => {
    const got = move(conn, extra);
    for (const x of all) if (x !== conn) assert.deepEqual(got[x], []);
    return got[conn][0].code;
  };
  assert.equal(refused("b"), "not-host");
  assert.equal(refused("o"), "not-host");
  for (const bad of [
    { to: h.code },
    { to: "https://example.com" },
    { to: null },
    { variant: "baseball" },
    { variant: "Bad Id" },
  ])
    assert.equal(refused("a", bad), "bad-message");
  // nor to a paused one, asked or done
  pause(h, "speed");
  assert.equal(refused("a", { variant: "speed" }), "variant");
  assert.equal(refused("a", { variant: "speed", ask: true }), "variant");
  // not out of a running match
  const p = playing();
  p.send("a", { t: "move", to: "zz9mpq2rstw" });
  assert.equal(p.take("a").at(-1).code, "playing");
});

test("from Kubb, everyone who follows goes to a mode, and an app is told to update", () => {
  const h = pitch({ variant: null });
  const on = (conn, name, extra) => h.join(conn, name, { rev: 3, ...extra });
  on("a", "anna", { moves: 1 });
  on("b", "bert", { moves: 1, card: card(h, BERT, null) });
  h.join("d", "dora", { rev: 2, moves: 1 });
  on("e", "edda", { card: card(h, "EddaEddaEddaEdda") });
  for (const x of ["a", "b", "d", "e"]) h.take(x);
  h.send("a", { t: "move", to: "zz9mpq2rstw", variant: "baseball" });
  assert.deepEqual(h.take("b"), [
    { t: "move", m: id("anna"), to: "zz9mpq2rstw", variant: "baseball" },
  ]);
  const [d] = h.take("d");
  assert.deepEqual([d.code, d.why], ["update", "variant"]);
  assert.equal(h.take("e")[0].why, "variant");
  assert.equal(h.take("a")[0].stayed, 2);
  // and an app's `move` is the unknown message it always was
  h.send("d", { t: "move", to: "zz9mpq2rstw" });
  assert.equal(h.take("d")[0].code, "bad-message");
});

test("an account takes its seat up from another device", () => {
  for (const how of ["away", "left", "connected"]) {
    const h = playing({ pin: true });
    if (how === "away") h.close("a");
    if (how === "left") h.send("a", { t: "leave" });
    const j = enter(h, "phone", "phone", ANNA, { dt: DAY });
    assert.deepEqual([j.t, j.you], ["joined", id("anna")], how);
    assert.equal(typeof j.key, "string");
    if (how === "connected") assert.equal(h.take("a").at(-1).code, "replaced");
    assert.equal(h.state.members.has(id("phone")), false);
    h.send("phone", act(2));
    assert.equal(h.take("phone").at(-1).t, "ok", how);
    // its reconnect, by its own member id or by the seat's
    h.close("phone");
    assert.equal(enter(h, "phone2", "phone", ANNA).you, id("anna"));
    h.close("phone2");
    const again = enter(h, "phone3", "anna", ANNA, { key: j.key });
    assert.equal(again.you, id("anna"));
  }
});

// the lobby's people, and its match's
const sides = (h) => h.state.doc.value.teams;
const lobbied = (h, teams, more = {}) => {
  h.send("a", {
    t: "set",
    id: 1,
    base: h.state.doc.v,
    doc: { ...h.state.doc.value, teams, ...more },
  });
  assert.equal(h.take("a").at(-1).t, "ok");
};
const HOUR = LIMITS.freshGapMs;

test("before a game too, the place in the lobby is the account's on any device", () => {
  for (const how of ["away", "connected"]) {
    const h = pitch({ pin: true });
    enter(h, "a", "anna", ANNA);
    lobbied(h, { A: [id("anna")], B: [] });
    if (how === "away") h.close("a");
    h.tick(10 * 60 * 1000);
    const j = enter(h, "l", "laptop", ANNA);
    assert.deepEqual([j.t, j.you], ["joined", id("anna")], how);
    assert.deepEqual(sides(h), { A: [id("anna")], B: [] });
    assert.deepEqual([...h.state.members.keys()], [id("anna")]);
    assert.equal(h.state.host, id("anna"));
    // the friend's side is the friend's
    assert.equal(enter(h, "b", "bert", BERT).you, id("bert"));
  }
  // and after a game, whose lobby still names them
  const h = playing();
  h.send("a", act(2, { over: true }));
  h.close("a");
  assert.equal(enter(h, "l", "laptop", ANNA).you, id("anna"));
  // a device with a place of its own keeps it
  const two = pitch();
  const j = enter(two, "a", "anna", ANNA);
  enter(two, "t", "tab", ANNA);
  lobbied(two, { A: [id("tab")], B: [id("anna")] });
  two.close("a");
  assert.equal(enter(two, "a", "anna", ANNA, { key: j.key }).you, id("anna"));
});

test("a lobby keeps its people however long they are away", () => {
  const h = pitch();
  enter(h, "a", "anna", ANNA);
  lobbied(h, { A: [id("anna")], B: [] });
  h.close("a");
  h.tick(3 * DAY);
  enter(h, "b", "bert", BERT);
  assert.deepEqual(sides(h), { A: [id("anna")], B: [] });
  // but nobody who has left for good
  const left = pitch();
  enter(left, "a", "anna", ANNA);
  lobbied(left, { A: [id("anna")], B: [] });
  left.send("a", { t: "leave" });
  left.tick(HOUR);
  enter(left, "b", "bert", BERT);
  assert.deepEqual(sides(left), { A: [], B: [] });
});

test("a finished game stands until somebody plays again", () => {
  const h = playing();
  h.close("b");
  h.send("a", act(2, { over: true, snap: won("A", "king") }));
  h.close("a");
  h.tick(3 * DAY);
  const j = enter(h, "b", "bert", BERT);
  assert.equal(j.doc.started, true);
  assert.deepEqual(j.doc.teams, { A: [id("anna")], B: [id("bert")] });
  assert.equal(j.match.over, true);
});

test("in Kubb too, for an app that plays every mode on its pitch", () => {
  const any = { variant: "any" };
  const h = pitch({ variant: null });
  enter(h, "a", "anna", ANNA, any);
  lobbied(h, { A: [id("anna")], B: [] });
  h.close("a");
  // the app started again: a new member id, the same account
  assert.equal(enter(h, "l", "laptop", ANNA, any).you, id("anna"));
  assert.deepEqual([...h.state.members.keys()], [id("anna")]);
  const k = playing({ variant: null });
  k.close("a");
  assert.equal(enter(k, "l", "laptop", ANNA, any).you, id("anna"));
});

test("Kubb's lobby is as it was: fresh after an hour, a place its device's", () => {
  const h = pitch({ variant: null });
  enter(h, "a", "anna", ANNA);
  lobbied(h, { A: [id("anna")], B: [] });
  h.close("a");
  h.tick(HOUR - 1);
  // another device of the account is another member, and the place stays the old one's
  assert.equal(enter(h, "l", "laptop", ANNA).you, id("laptop"));
  assert.deepEqual(sides(h), { A: [id("anna")], B: [] });
  h.close("l");
  h.tick(HOUR);
  enter(h, "b", "bert", BERT);
  assert.deepEqual(sides(h), { A: [], B: [] });
  const k = playing({ variant: null });
  k.send("a", act(2, { over: true }));
  k.close("a");
  k.close("b");
  k.tick(HOUR);
  const j = enter(k, "b", "bert", BERT);
  assert.equal(j.doc.started, false);
  assert.deepEqual(j.doc.teams, { A: [], B: [id("bert")] });
});

test("nobody else takes a seat, and Kubb's seats stay with their device", () => {
  const h = playing();
  h.close("a");
  const j = enter(h, "c", "cara", "CaraCaraCaraCara");
  assert.equal(j.you, id("cara"));
  const f = enter(h, "d", "anna", "CaraCaraCaraCara", { key: null });
  assert.equal(f.code, "bad-key");
  // to watch, it is another member
  const o = enter(h, "o", "olga", ANNA, { role: "observer" });
  assert.equal(o.you, id("olga"));
  const k = playing({ variant: null });
  k.close("a");
  assert.equal(enter(k, "phone", "phone", ANNA).you, id("phone"));
  k.tick(LIMITS.abandonMs);
  k.close("b");
  k.close("phone");
  k.tick(LIMITS.abandonMs);
  assert.equal(k.state.match.over, true);
});

test("its pushes say the mode, and it is on no open list", () => {
  const h = playing({ watchPush: true });
  h.send("a", act(2, { over: true }));
  const topics = h.pushes.map((p) => p.topic);
  for (const t of ["open", "start", "act", "keep"])
    assert.ok(topics.includes(t), t);
  assert.ok(h.pushes.every((p) => p.body.variant === "baseball"));
  // people coming to its lobby are told of as on Kubb's (server 77)
  assert.deepEqual(
    h.lobbies.map((l) => l.people),
    [1, 2],
  );
  h.state.open = { state: "lobby", seats: 6 };
  const e = listingEntry(h.state);
  assert.ok(!e || e.listed === false || e.lasting);
  const k = playing({ variant: null });
  assert.ok(k.pushes.every((p) => !("variant" in p.body)));
});

test("emotes go round a mode's pitch and are kept with its match as Kubb's are", () => {
  const h = playing();
  const o = enter(h, "o", "olga", "OlgaOlgaOlgaOlga", {
    role: "observer",
    emotes: 1,
  });
  assert.equal(o.t, "joined");
  h.now += 3000;
  h.send("a", { t: "emote", id: "crying-baton" });
  assert.equal(h.take("o").find((f) => f.t === "emote").id, "crying-baton");
  h.send("a", act(2, { over: true }));
  const { body } = h.pushes.find((p) => p.topic === "keep");
  assert.deepEqual(
    [body.variant, body.emotes.map((e) => [e.id, e.by, e.acct])],
    ["baseball", [["crying-baton", "A", ANNA]]],
  );
});

test("a pause refuses a new start on a pitch already in use", () => {
  const h = pitch();
  enter(h, "a", "anna", ANNA);
  h.join("b", "bert", { rev: 3, variant: "baseball" });
  pause(h);
  const doc = {
    ...h.state.doc.value,
    started: true,
    n: 1,
    match: { players: { A: [{ id: id("anna") }], B: [{ id: id("bert") }] } },
  };
  h.send("a", start(h.state.doc.v, 1, { doc }));
  assert.equal(h.take("a").find((f) => f.t === "error")?.code, "variant");
  assert.equal(h.state.match, null);
});

// ---------- the display that made the pitch (PROTOCOL.md "Who may watch") ----------

const QUICK = { quick: true, scene: "ballpark" };
const TV = { role: "observer", rev: 3, create: true };
for (const variant of ["baseball", null]) {
  const named = variant ? { variant } : {};
  const what = variant ? "a mode's" : "Kubb's";
  const quick = (more) =>
    pitch({
      variant,
      unknownPitch: "refuse",
      ...more,
      record: {
        ...QUICK,
        ...(variant ? {} : { scene: "day" }),
        ...more?.record,
      },
    });
  const tv = (h, extra) => h.join("tv", "tv", { ...TV, ...named, ...extra });

  test(`${what} Quick Pitch is opened by its own display, and the first player hosts`, () => {
    const h = quick();
    const j = tv(h, { me: { name: "Brave Birch" } });
    assert.deepEqual(
      [j.t, j.role, j.host, j.doc, j.v, j.match],
      ["joined", "observer", null, null, 0, null],
    );
    assert.deepEqual(
      j.members.map((m) => m.id),
      [id("tv")],
    );
    // opened, by nobody who plays: no host to name
    const open = h.pushes.filter((p) => p.topic === "open");
    assert.equal(open.length, 1);
    assert.equal(open[0].body.host, null);
    // it may come back with nobody on, after a restart too
    h.close("tv");
    h.wake({ dt: 5 * 60_000 });
    assert.equal(tv(h).t, "joined");
    // it starts and writes nothing
    h.send("tv", { t: "set", id: "w", base: 0, doc: { v: 1 } });
    assert.equal(h.take("tv").at(-1).t, "error");
    assert.equal(h.state.doc.v, 0);

    // hours later somebody scans the code
    h.tick(3 * 3600 * 1000);
    h.take("tv");
    const a = h.join("a", "anna", { rev: 3, ...named });
    assert.deepEqual([a.t, a.host], ["joined", id("anna")]);
    assert.equal(a.doc.settings.scene, variant ? "ballpark" : "day");
    assert.equal(a.doc.pitchTag, RECORD.tag);
    assert.equal(a.doc.variant ?? null, variant);
    assert.deepEqual(a.doc.teams, { A: [], B: [] });
    const told = h.take("tv");
    assert.deepEqual(told.find((f) => f.t === "doc").doc, a.doc);
    const member = told.find((f) => f.t === "member");
    assert.deepEqual([member.member.id, member.host], [id("anna"), id("anna")]);
    // the host gone, nobody hosts; the next player does
    h.send("a", { t: "leave" });
    assert.equal(h.take("tv").at(-1).host, null);
    assert.equal(h.join("b", "bert", { rev: 3, ...named }).host, id("bert"));
    // still one opening
    assert.equal(h.pushes.filter((p) => p.topic === "open").length, 1);
  });

  test(`${what} Quick Pitch with only its display ends a day after that leaves`, () => {
    const h = quick();
    tv(h);
    h.tick(3 * DAY);
    assert.equal(h.wiped, 0, "not while it is on");
    h.close("tv");
    h.tick(LIMITS.quickIdleMs - 1000);
    assert.equal(h.wiped, 0);
    h.tick(1000);
    assert.equal(h.wiped, 1);
  });

  test(`an observer that does not ask to open ${what} pitch comes to none nobody plays on`, () => {
    const no = (h, conn, extra) => {
      const f = h.join(conn, conn, { ...TV, ...named, ...extra });
      assert.equal(f.code, "no-pitch");
      assert.equal(h.state.members.has(id(conn)), false);
      return f;
    };
    const h = quick();
    no(h, "o1", { create: undefined });
    no(h, "o2", { create: 1 });
    if (!variant) no(h, "o3", { rev: 2 });
    assert.equal(h.state.fresh, true);
    // one that has ended says so
    const ended = quick({ record: { opened: 1 } });
    assert.equal(tv(ended).code, "faded");
  });
}

test("a screen keeps to a lasting pitch with nobody on it, and its followers hear of players only", () => {
  const h = pitch({
    unknownPitch: "refuse",
    record: { quick: false, scene: "day" },
  });
  const j = h.join("tv", "tv", { ...TV, variant: "any" });
  assert.deepEqual([j.t, j.host], ["joined", null]);
  const lobby = () => h.pushes.filter((p) => p.topic === "lobby").length;
  assert.equal(lobby(), 0);
  const a = h.join("a", "anna", { rev: 3, variant: "any" });
  assert.equal(a.host, id("anna"));
  // everybody home: another screen comes to the same pitch, and the first may come back
  h.close("a");
  h.close("tv");
  h.tick(10 * 60_000);
  assert.equal(h.join("tv2", "tv2", { ...TV, variant: "any" }).t, "joined");
  assert.equal(h.join("tv", "tv", { ...TV, variant: "any" }).t, "joined");
  assert.equal(
    h.join("a", "anna", { rev: 3, variant: "any" }).host,
    id("anna"),
  );
  // one that does not say so still learns nothing
  h.close("a");
  h.tick(60_000);
  const no = h.join("o", "o", { role: "observer", rev: 3, variant: "any" });
  assert.equal(no.code, "no-pitch");
});

test("a code the api never made is not a display's to open", () => {
  for (const unknownPitch of ["open", "refuse"]) {
    const h = new Harness({ options: { unknownPitch } });
    assert.equal(h.join("tv", "tv", TV).code, "no-pitch");
    assert.equal(h.state.fresh, true);
  }
});
