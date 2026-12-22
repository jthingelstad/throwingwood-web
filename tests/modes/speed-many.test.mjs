// Speed Kubb's second game on the page (src/modes/speed/many-hud.js, many-end.js) and its
// start at Home (src/modes/solo.js): what the HUD reads from the engine's view, and the
// choice of games with the name the engine gives. The rules are the engine's.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  downNow,
  lastHit,
  lanesOf,
  manyLaneWords,
  nextLanding,
  ordinal,
  placeOut,
  pressureWords,
  stillIn,
} from "../../src/modes/speed/many-view.js";
import {
  finishOrder,
  manyHead,
  outHead,
  outWord,
} from "../../src/modes/speed/many-end.js";
import { manyPlayers } from "../../src/modes/speed/many-players.js";
import speed from "../../src/modes/speed/index.js";
import { gameLevelKey, gamesOf, soloMatch } from "../../src/modes/solo.js";

const view = {
  lane: "C",
  many: {
    name: "Game Two",
    pressure: 2,
    pressureNext: 150000,
    cracksOut: 3,
    attacks: [
      { from: "A", to: "C", n: 2, at: 1000 },
      { from: "C", to: "B", n: 1, at: 2000 },
      { from: "B", to: "C", n: 3, at: 5200 },
      { from: "C", to: "A", n: 2, at: 5600 },
      { from: "A", to: "C", n: 1, at: 6100 },
    ],
  },
  lanes: {
    A: { left: 2, cracks: 1, incoming: 0 },
    B: { left: 5, cracks: 3, out: "cracked" },
    C: { left: 4, cracks: 2, incoming: 4, splits: [1, 2, 3, 4, 5, 6, 7] },
  },
};

test("your lane first, then the rest in their order", () => {
  assert.deepEqual(lanesOf(view), ["C", "A", "B"]);
  assert.equal(stillIn(view), 2);
  assert.equal(placeOut(view), 3);
});

test("the kubbs down are the pitch's own, not the splits run on across clears", () => {
  assert.equal(downNow(view.lanes.C), 1);
  assert.equal(downNow(view.lanes.A), 3);
  assert.equal(downNow({}), 0);
});

test("what lands on you next, and who you hit last", () => {
  assert.deepEqual(nextLanding(view, "C", 5000), { n: 3, at: 5200, from: "B" });
  assert.deepEqual(nextLanding(view, "C", 5300), { n: 1, at: 6100, from: "A" });
  assert.equal(nextLanding(view, "C", 7000), null);
  assert.equal(lastHit(view, "C").to, "A");
  assert.equal(lastHit(view, "B").to, "C");
  assert.equal(lastHit(view, "Z"), null);
});

test("the pressure, and when it next rises", () => {
  // (counted only in its last ten seconds)
  assert.deepEqual(pressureWords(view.many, 120500), { now: "x2", next: "" });
  assert.deepEqual(pressureWords(view.many, 140500), {
    now: "x2",
    next: "x3 in 10 s",
  });
  assert.deepEqual(
    pressureWords({ ...view.many, pressureNext: null }, 149500).next,
    "",
  );
  assert.deepEqual(pressureWords(null, 0), { now: "", next: "" });
});

test("a lane in words for a screen reader", () => {
  assert.equal(
    manyLaneWords("You", view.lanes.C),
    "You: 1 of 5 kubbs down, 2 of 3 cracks, 4 coming",
  );
  assert.equal(
    manyLaneWords("You", { ...view.lanes.A, field: [{}, {}] }),
    "You: 3 of 5 kubbs down, 2 in the field, 1 of 3 cracks",
  );
  assert.equal(manyLaneWords("Club Bot", view.lanes.B), "Club Bot: out");
});

test("the end: the last one in wins, and your place", () => {
  const over = {
    ...view,
    winner: "A",
    order: ["A", "C", "B"],
  };
  const nameOf = (X) => (X === "C" ? "You" : `Bot ${X}`);
  assert.deepEqual(manyHead(over, "C", nameOf), {
    won: false,
    title: "Bot A wins",
    why: "You came 2nd of 3",
  });
  assert.equal(manyHead(over, "A", nameOf).title, "You win");
  // with no order from the engine: the winner, then who is in, then who is out
  assert.deepEqual(finishOrder({ ...view, winner: "A" }), ["A", "C", "B"]);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), [
    "1st",
    "2nd",
    "3rd",
    "4th",
    "11th",
    "12th",
    "13th",
    "21st",
    "22nd",
  ]);
});

const engine = (games, bots = 7) => ({
  call(name, a) {
    if (name === "modes")
      return { modes: [{ id: "speed", rev: 1, games }, { id: "power" }] };
    if (name === "names.botName") {
      if (a.n > bots) throw new Error("names.botName: n");
      return { name: a.n === 1 ? "Club Bot" : `Club Bot ${a.n}` };
    }
    return null;
  },
});

test("a mode's games at Home, named by the engine, King Race first", () => {
  const two = [
    { id: "kingrace", name: "King Race" },
    { id: "many", name: "Game Two" },
  ];
  const mod = { id: "speed", games: ["kingrace", "many"] };
  assert.deepEqual(gamesOf(engine(two), mod), two);
  // one game, or none named: no choice
  assert.deepEqual(gamesOf(engine(two), { id: "speed" }), []);
  assert.deepEqual(gamesOf(engine(two.slice(0, 1)), mod), []);
});

test("the second game's lanes: you, then seven computers at the level picked", () => {
  const p = manyPlayers(engine([]), { name: "Ada Birch", level: "club" });
  assert.equal(p.length, 8);
  assert.deepEqual(p[0], { name: "Ada Birch" });
  assert.deepEqual(p[1], { name: "Club Bot", level: "club", cpu: true });
  assert.equal(p[6].name, "Club Bot 6");
  // the engine's seventh name (4.0.8): no name of the page's own
  assert.equal(p[7].name, "Club Bot 7");
  assert.throws(() => manyPlayers(engine([], 6), { name: "A", level: "club" }));
  assert.ok(p.slice(1).every((x) => x.cpu && x.level === "club"));

  const o = soloMatch({
    mod: { id: "speed" },
    name: "Ada Birch",
    level: "club",
    variantOptions: { game: "many", players: p },
  });
  assert.equal(o.game, "many");
  assert.equal(o.variantOptions.players.length, 8);
  // King Race's start is as it was
  const k = soloMatch({
    mod: { id: "speed" },
    name: "Ada Birch",
    level: "club",
  });
  assert.equal("game" in k, false);
  assert.equal("variantOptions" in k, false);
});

test("the engine's place and when each went out, where it gives them (4.0.8)", () => {
  const v = {
    lane: "C",
    winner: "A",
    lanes: {
      A: { place: 1 },
      B: { out: "cracked", outAt: 90000, place: 2 },
      C: { out: "cracked", outAt: 60000, place: 3 },
      D: { out: "cracked", outAt: 60000, place: 3 },
    },
  };
  assert.equal(placeOut(v), 3);
  assert.deepEqual(finishOrder(v).slice(0, 2), ["A", "B"]);
  assert.equal(manyHead(v, "C", (X) => X).why, "You came 3rd of 4");
});

test("the second game's computers keep a level of their own, apart from King Race's", () => {
  const mod = { id: "speed" };
  assert.equal(gameLevelKey(mod, "kingrace", "kingrace"), "speed");
  assert.equal(gameLevelKey(mod, null, "kingrace"), "speed");
  assert.equal(gameLevelKey(mod, "many", "kingrace"), "speed.many");
});

test("out is done at Home in the second game, never in King Race", () => {
  const done = speed.doneEarly;
  assert.equal(
    done({ many: {}, lane: "A", lanes: { A: { out: "cracked" } } }),
    true,
  );
  assert.equal(done({ many: {}, lane: "A", lanes: { A: {} } }), false);
  assert.equal(done({ lane: "A", lanes: { A: { out: "early" } } }), false);
  // King Race's photo finish: only computers racing, and its end waits for the result
  assert.equal(
    done({ computersOnly: true, lane: "A", lanes: { A: { done: true } } }),
    false,
  );
  assert.equal(
    done({ many: {}, computersOnly: true, lane: "A", lanes: { A: {} } }),
    true,
  );
});

test("the end as you go out: your place is final", () => {
  const v = {
    lanes: Object.fromEntries(
      [..."ABCDEFGH"].map((L) => [
        L,
        L === "A" ? { out: "cracked", place: 6 } : {},
      ]),
    ),
  };
  assert.deepEqual(outHead(v, "A"), {
    won: false,
    title: "You're out",
    why: "You came 6th of 8",
  });
});

test("the end's table says why a lane went out, when it was not its cracks", () => {
  assert.equal(outWord({ out: "early", cracks: 0 }), "Early king");
  assert.equal(outWord({ out: "left", cracks: 1 }), "Left");
  assert.equal(outWord({ out: "cracked", cracks: 3 }), null);
  assert.equal(outWord({ cracks: 1 }), null);
});
