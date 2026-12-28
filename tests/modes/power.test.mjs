// Power Kubb's page parts (src/modes/power/): what it works out from the engine's view,
// and that its place draws every piece from near and far. The rules are the engine's and
// are tested there.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import {
  byPrice,
  EARNS,
  MOVES as LOOKS,
  multiWord,
  nextUp,
  payout,
  NAMES,
  doesOf,
  reached,
  trayOrder,
  whyNot,
  whyWords,
} from "../../src/modes/power/moves.ts";
import { boulderArea, spotOk, targetsOf } from "../../src/modes/power/hud.ts";
import { bestWords, endWords, howWords } from "../../src/modes/power/pages.ts";
import power from "../../src/modes/power/index.ts";
import fixtures, { at, MOVES } from "../../src/modes/power/fixtures.ts";
import { PowerFx, ribbon, world } from "../../src/modes/power/fx.ts";
import { makeForge, sideAt } from "../../src/modes/power/forge.ts";
import { SCENES, Stage } from "../../src/render/scenes.ts";
import {
  drawMinimap,
  minimapGeometry,
  toMap,
} from "../../src/render/minimap.ts";

test("every move has a picture and a few words, and the engine's come first", () => {
  for (const m of MOVES) {
    assert.ok(LOOKS[m.id]?.icon.startsWith("<svg"), m.id);
    assert.ok(LOOKS[m.id].does.length <= 34, m.id);
    if (m.aim) assert.ok(LOOKS[m.id].aim, m.id);
    assert.ok(
      NAMES.some((n) => n.id === m.id && n.name === m.name),
      m.id,
    );
  }
  assert.equal(NAMES.length, MOVES.length);
  assert.equal(doesOf({ id: "bomb", words: "Boom" }), "Boom");
  assert.equal(doesOf({ id: "bomb" }), LOOKS.bomb.does);
  assert.equal(EARNS.length, 5);
});

test("the tray: what can be bought first, each part cheapest first", () => {
  const { moves } = at(150, 0);
  const order = trayOrder(moves);
  assert.deepEqual(
    order.map((m) => m.id),
    ["lowg", "bonus", "shield", "boulder", "giant", "bomb", "bandit", "heal"],
  );
  assert.equal(whyNot(order[0], 150), "");
  assert.equal(whyNot(order.at(-1), 150), "230 more");
  assert.equal(
    whyNot({ ok: false, cost: 60, why: "armed" }, 150),
    "One move a throw",
  );
  assert.equal(
    whyNot({ ok: false, cost: 60, why: "new" }, 150),
    "Not right now",
  );
  // a key keeps its move whatever can be bought
  assert.deepEqual(
    byPrice(moves),
    byPrice(at(0, 0).moves.map((m, i) => moves[i])),
  );
});

test("what an earning brings within reach, and what comes next", () => {
  const { moves } = at(0, 0);
  assert.deepEqual(
    reached(moves, 60, 150).map((m) => m.id),
    ["bonus", "shield", "boulder"],
  );
  assert.deepEqual(reached(moves, 150, 150), []);
  assert.equal(nextUp(moves, 220).id, "bandit");
  assert.equal(nextUp(moves, 600), null);
});

test("a baton's kubbs are counted from its earnings, never a lost one's", () => {
  const { view } = fixtures.steps.find((s) => s.label === "A double");
  const pay = payout(view.events);
  assert.equal(pay.felled, 2);
  assert.deepEqual(pay.bySide, { A: 130, B: 40 });
  assert.equal(multiWord(pay.felled), "DOUBLE");
  assert.equal(multiWord(1), "");
  assert.equal(multiWord(7), "7 DOWN");
});

test("a boulder's spot: the buyer's half, clear of the king and the kubbs", () => {
  const area = boulderArea(at(200, 0), [
    { id: "king", kind: "king", x: 0, y: 4 },
    { id: "a1", kind: "kubb", x: 1, y: 2 },
    { id: "b1", kind: "kubb", x: -1, y: 8 },
  ]);
  assert.equal(spotOk(area, { x: -1.5, y: 1.5 }), true);
  assert.equal(spotOk(area, { x: 1.1, y: 2.1 }), false, "on a kubb");
  assert.equal(spotOk(area, { x: 0.3, y: 3 }), false, "by the king");
  assert.equal(spotOk(area, { x: 0, y: 6 }), false, "their half");
  assert.equal(spotOk(area, null), false);
});

test("targets take the place of the piece shown; one off the pitch has none", () => {
  const items = [{ id: "a2", kind: "kubb", x: -1, y: 0 }];
  assert.deepEqual(targetsOf({ targets: ["a2", { kubb: "a9" }] }, items), [
    { kubb: "a2", x: -1, y: 0 },
    { kubb: "a9" },
  ]);
});

test("the best move is said of a person", () => {
  const name = (X) => ({ A: "Mighty Maple", B: "Computer" })[X];
  const best = { side: "A", move: "bomb", felled: 4 };
  assert.equal(bestWords(best, "A", name), "Your best move took 4 kubbs");
  assert.equal(
    bestWords({ ...best, felled: 2 }, "B", name),
    "Mighty Maple's best move took 2 kubbs",
  );
  assert.equal(bestWords({ ...best, felled: 1 }, "A", name), null);
  assert.equal(bestWords(null, "A", name), null);
});

test("the end says how a game ended when it was not the plain way", () => {
  const names = ["Ole", "Club Bot"];
  const totals = ["Ole: 380 power, 2 moves", "Club Bot: 180 power, 1 move"];
  const best = "Best move: Ole's Bomb Baton, 4 kubbs";
  assert.equal(howWords([best, ...totals], names), null);
  assert.equal(howWords(undefined, names), null);
  const bomb = "Ole's bomb took the king too soon";
  assert.equal(howWords([bomb, best, ...totals], names), bomb);
  assert.equal(
    howWords(["Club Bot resigned", ...totals], names),
    "Club Bot resigned",
  );
  // the engine's name for the bot's side is never shown
  const own = ["Ole: 380 power, 2 moves", "Computer: 180 power, 1 move"];
  assert.equal(howWords(own, names, "Club Bot"), null);
  assert.equal(
    howWords(["Computer's bomb took the king", ...own], names, "Club Bot"),
    "Club Bot's bomb took the king",
  );
});

test("a fixture's purchase spends and arms; one out of reach is refused", () => {
  const { view } = fixtures.steps.find((s) => s.label === "Some power");
  const next = fixtures.act({ act: "buy", move: "bomb" }, view);
  assert.equal(next.power.A, view.power.A - 220);
  assert.equal(next.armed, "bomb");
  assert.equal(fixtures.act({ act: "buy", move: "heal" }, view).ok, false);
});

test("what the recording showed in the air is played at its time, once", () => {
  const fx = new PowerFx({ reduced: true, clock: () => 1 });
  fx.sync({ armed: "bomb", effects: [] });
  fx.watch({
    projectile: { id: "bt" },
    result: { blast: { t: 0.8, x: 1, y: 7, r: 0.5 } },
  });
  assert.equal(fx.flight.move, "bomb");
  assert.equal(fx.thrown, true);
  fx.observe([], 0.5);
  assert.equal(fx.moments.length, 0);
  fx.observe([], 0.9);
  fx.observe([], 1);
  assert.equal(fx.moments.length, 1);
  assert.ok(fx.cued.has("blast"));
  fx.tick();
  assert.equal(fx.thrown, true, "until the next view comes");
  fx.sync({ armed: null });
  assert.equal(fx.thrown, false);
});

test("the engine's places are turned to the end they are seen from", () => {
  const fx = new PowerFx({ reduced: true, clock: () => 1 });
  fx.sync({
    boulder: { r: 0.354 },
    effects: [{ id: 1, move: "boulder", side: "B", x: 1, y: 6 }],
  });
  const rock = (pitchFrame) => {
    const scene = { items: [], pitchFrame };
    fx.stand(scene);
    const { x, y, kind, hx } = scene.items[0];
    return [kind, x, y, Math.round(hx * 100) / 100];
  };
  assert.deepEqual(rock("A"), ["rock", 1, 6, 0.25]);
  assert.deepEqual(rock("B"), ["rock", -1, 2, 0.25]);
  const spot = { x: -1, y: 2 };
  assert.deepEqual(fx.turn(spot, { pitchFrame: "B" }), { x: 1, y: 6 });
  assert.deepEqual(
    fx.place(
      { kubb: "b1", ...spot },
      { items: [{ id: "b1", x: 0, y: 0 }], pitchFrame: "B" },
    ),
    { id: "b1", x: 0, y: 0 },
  );
  fx.sync({ effects: [] });
  const bare = { items: [] };
  fx.stand(bare);
  assert.equal(bare.items.length, 0);
});

test("a bought boulder is marked, then drops as the other side's turn begins", () => {
  let now = 5;
  const fx = new PowerFx({ clock: () => now });
  const view = {
    effects: [{ id: 1, move: "boulder", side: "A", x: 1, y: 2, starts: 4 }],
  };
  const pieces = () => {
    const scene = { items: [], pitchFrame: "A" };
    fx.stand(scene);
    return scene.items;
  };
  fx.sync({ effects: [] }, { turn: 3 });
  fx.sync(view, { turn: 3 });
  assert.equal(pieces().length, 0, "only its place is marked");
  assert.equal(fx.moments.length, 0);
  fx.sync(view, { turn: 4 });
  assert.ok(pieces()[0].z > 2, "it comes from above");
  now += 1;
  assert.equal(pieces()[0].z, 0.22);
  fx.sync(view, { turn: 4 });
  assert.equal(pieces()[0].z, 0.22, "and drops once");
  assert.equal(fx.moments.length, 1);
  const late = new PowerFx({ clock: () => now });
  late.sync(view, { turn: 4 });
  assert.equal(late.moments.length, 0, "it stood when the page opened");
});

test("a view that says its places are Team B's is read so, and aimed so", () => {
  assert.deepEqual(world({ x: 1, y: 2 }, "B"), { x: -1, y: 6 });
  for (const f of ["A", "world", undefined])
    assert.deepEqual(world({ x: 1, y: 2 }, f), { x: 1, y: 2 });
  const m = {
    targets: {
      x0: -2,
      y0: 5,
      x1: 2,
      y1: 7.5,
      r: 0.35,
      keep: [{ x: 1, y: 7, r: 0.1 }],
    },
  };
  const area = boulderArea({}, [], m, (p) => world(p, "B"));
  assert.deepEqual([area.x0, area.x1, area.y0, area.y1], [-2, 2, 0.5, 3]);
  assert.equal(spotOk(area, { x: 1, y: 1 }), true);
  assert.equal(spotOk(area, { x: -1, y: 1.4 }), false, "by the turned kubb");
  assert.deepEqual(
    targetsOf({ targets: [{ kubb: "b9", x: 1, y: 8 }] }, [], (p) =>
      world(p, "B"),
    ),
    [{ kubb: "b9", x: -1, y: 0 }],
  );
});

test("the Forge is in no list of Kubb's scenes, and its ends follow the frame", () => {
  assert.ok(!JSON.stringify(SCENES).includes("forge"));
  assert.equal(sideAt(-3, "A"), "A");
  assert.equal(sideAt(11, undefined), "B");
  assert.equal(sideAt(11, "B"), "A");
});

// The thrower's aim camera on a wide screen, and one close behind a kubb: a piece's
// grain, bands and marks are drawn only near.
const CAM = {
  cx: 200,
  cy: 110,
  f: 1000,
  fx: 0,
  fy: 0.951366440234242,
  fz: -0.30806151398061166,
  px: 0,
  py: -3,
  pz: 3.4,
  rx: 1,
  ry: 0,
  rz: 0,
  ux: 0,
  uy: 0.30806151398061166,
  uz: 0.951366440234242,
};
const NEAR = { ...CAM, py: 6, pz: 0.6 };
const VIEW = { width: 800, height: 600, dpr: 1 };
const piece = (id, kind, x, y, z, team) => ({
  id,
  kind,
  team,
  x,
  y,
  z,
  qw: 1,
  qx: 0,
  qy: 0,
  qz: 0,
});
const PIECES = [
  piece("b1", "kubb", -1, 8, 0.075, "B"),
  piece("b2", "kubb", 0, 8, 0.075, "B"),
  piece("a1", "kubb", 0.4, 7, 0.075, "A"),
  // turned, so that a side away from the light shows too
  { ...piece("a2", "kubb", 0.1, 7, 0.075, "A"), qw: 0.92, qz: 0.39 },
  piece("king", "king", 0.2, 7.4, 0.15),
  piece("bt", "baton", -0.3, 7, 0.4),
];

test("the Forge draws every piece and every effect, near and far, from both ends", () => {
  for (const reduced of [false, true])
    for (const move of ["lowg", "bonus", "giant", "bomb"])
      for (const camera of [CAM, NEAR])
        for (const pitchFrame of ["A", "B"]) {
          let now = 10;
          const fx = new PowerFx({ reduced, clock: () => now });
          const stage = new Stage({ reduced });
          stage.useLook(makeForge({ reduced, fx }));
          const ctx = createCanvas(VIEW.width, VIEW.height).getContext("2d");
          fx.sync({
            armed: move,
            effects: [
              { id: 1, move: "shield", side: "B", kubb: "b1" },
              { id: 2, move: "boulder", side: "B", x: 0.6, y: 6.6, r: 0.354 },
            ],
          });
          stage.watch({ projectile: { id: "bt" } });
          for (const [i, at] of [7, 7.2, 7.4].entries())
            stage.observe(
              PIECES.map((p) => (p.id === "bt" ? { ...p, y: at } : p)),
              i / 60,
            );
          for (const side of ["A", "B"]) {
            fx.fire(side, 0.7, 0);
            fx.flare(side, 1);
            fx.roar(side, 1);
          }
          const spot = { x: 0, y: 7.8, r: 0.5 };
          for (const k of ["blast", "broke", "stood", "landed"]) fx[k](spot);
          now += 0.2;
          fx.targets = {
            list: [{ kubb: "b2", x: 0, y: 8 }],
            area: boulderArea(at(200, 0), PIECES),
            at: { x: 0, y: 2, ok: true },
          };
          stage.draw(ctx, VIEW, camera, { items: PIECES, pitchFrame }, 1);
          assert.equal(fx.moments.length, 4);
          const px = ctx.getImageData(400, 500, 1, 1).data;
          assert.equal(px[3], 255, "the floor is drawn");
        }
});

// The rules open with no game, so their page has its own copy of a few of the engine's
// numbers and names.
const NUMBERS = "vendor/engine-modes/modes/power/numbers.lua";
test(
  "the rules page says what the engine pays, holds and calls its moves",
  { skip: fs.existsSync(NUMBERS) ? false : "the engine carried has no power" },
  () => {
    const lua = fs.readFileSync(NUMBERS, "utf8");
    const pay = (k) =>
      Number(new RegExp(`^\\t${k} = (\\d+)`, "m").exec(lua)[1]);
    assert.deepEqual(
      EARNS.map(([, n]) => n),
      ["baton", "field", "base", "extra", "lost"].map(pay),
    );
    const pages = fs.readFileSync("src/modes/power/pages.ts", "utf8");
    assert.ok(pages.includes(`?.cap ?? ${pay("cap")}}`));
    const named = [...lua.matchAll(/id = "(\w+)", name = "([^"]+)"/g)].map(
      ([, id, name]) => `${id}: ${name}`,
    );
    assert.ok(named.length > 0);
    assert.deepEqual(
      NAMES.map((m) => `${m.id}: ${m.name}`).sort(),
      named.sort(),
    );
  },
);

test("the small map marks a boulder and a shield from either end, and no other scene marks it", () => {
  const rect = { x: 0, y: 0, width: 150, height: 250 };
  const g = minimapGeometry(rect, false);
  const kubb = { id: "a1", kind: "kubb", team: "A" };
  const view = {
    frame: "A",
    boulder: { r: 0.354, hx: 0.25, hy: 0.25, hz: 0.22 },
    effects: [
      { id: 1, move: "shield", side: "A", kubb: "a1", starts: 2, ends: 2 },
      { id: 2, move: "boulder", side: "A", x: 1, y: 2, starts: 2, ends: 2 },
    ],
  };
  const map = (pitchFrame, fx) => {
    const ctx = createCanvas(150, 250).getContext("2d");
    // the map's pieces come turned to the end the pitch is shown from
    const items = [
      pitchFrame === "B" ? { ...kubb, x: 2, y: 8 } : { ...kubb, x: -2, y: 0 },
    ];
    if (fx) fx.shown = { scene: { pitchFrame } };
    drawMinimap(ctx, rect, {
      items,
      surface: "grass",
      ...(fx && { marks: makeForge({ fx }).mapMarks }),
    });
    return (x, y, dx = 0) => {
      const [px, py] = toMap(g, x, y);
      const d = ctx.getImageData(Math.round(px + dx), Math.round(py), 1, 1);
      return [...d.data].join();
    };
  };
  const fx = new PowerFx({ reduced: true });
  fx.sync(view, { turn: 2 });
  for (const [frame, rock, held] of [
    ["A", [1, 2], [-2, 0.15]],
    ["B", [-1, 6], [2, 7.85]],
  ]) {
    const plain = map(frame),
      marked = map(frame, fx);
    assert.notEqual(marked(...rock), plain(...rock), `${frame}: the boulder`);
    assert.equal(marked(-rock[0], rock[1]), plain(-rock[0], rock[1]));
    // round the kubb's own dot
    assert.notEqual(
      marked(...held, 6),
      plain(...held, 6),
      `${frame}: the shield`,
    );
  }
  // used, it goes
  fx.sync({ ...view, effects: [] }, { turn: 3 });
  assert.equal(map("A", fx)(-2, 0.15, 6), map("A")(-2, 0.15, 6));
  for (const make of Object.values(SCENES))
    assert.equal(
      typeof make === "function" ? make({})?.mapMarks : make?.mapMarks,
      undefined,
    );
});

test("a finished game's line in Games says who won, one under way its power", () => {
  const view = { power: { A: 600, B: 120 } };
  assert.equal(power.brief(view, { kind: "throw" }), "Power 600 to 120");
  assert.equal(
    power.brief(view, { kind: "over", winner: { winner: "A" } }),
    "You won",
  );
  assert.equal(power.brief(view, { kind: "over", winner: "B" }), "You lost");
});

test("the end says how the king fell, as Kubb's end card does", () => {
  const names = { A: "Mighty Maple", B: "Club Bot" };
  const lines = [
    "Mighty Maple: 40 power, 0 moves",
    "Computer: 0 power, 0 moves",
  ];
  const end = (how, winner, more = {}) =>
    endWords(
      { how, winner: { winner, turns: 1 }, lines, ...more },
      names,
      "A",
      "Club Bot",
    );
  assert.equal(
    end("Mighty Maple hit the king too soon", "B"),
    "You hit the king too soon on turn 1.",
  );
  assert.equal(
    end("Computer hit the king too soon", "A"),
    "Club Bot hit the king too soon on turn 1.",
  );
  // the plain win needs no line
  assert.equal(end("Mighty Maple toppled the king", "A"), null);
  // what the engine's own lines say of a bomb or a resignation still comes first
  assert.equal(
    end("Computer resigned", "A", { lines: ["Computer resigned", ...lines] }),
    "Club Bot resigned",
  );
});

test("sides of several end in words for a side, not the engine's team names", () => {
  const teams = { A: "Team A", B: "Team B" };
  const names = { A: "Your side", B: "The other side" };
  const end = (how, line) =>
    endWords(
      {
        how,
        teams,
        winner: { winner: "A", turns: 3 },
        lines: [
          ...(line ? [line] : []),
          "Team A: 40 power, 0 moves",
          "Team B: 0 power, 0 moves",
        ],
      },
      names,
      "A",
    );
  assert.equal(end("resigned", "Team B resigned"), "The other side resigned");
  assert.equal(end("Team A toppled the king"), null);
  assert.equal(
    end("Team B hit the king too soon"),
    "The other side hit the king too soon on turn 3.",
  );
});

test("a move used up says for how long: Bonus Baton is back next turn, Heal is not", () => {
  const used = (id) => whyNot({ id, ok: false, cost: 60, why: "used" }, 150);
  assert.equal(used("bonus"), "Used up for this turn");
  assert.equal(used("heal"), "Used up for this game");
  assert.equal(whyWords("used", "bonus"), "Used up for this turn");
});

test("a powered baton's trail is one ribbon: stretches share an edge, none overlap", () => {
  const at = (x, y) => ({ x, y, half: 2 });
  const ages = [0.5, 0.4, 0.3, 0.2, 0.1];
  const line = [at(0, 0), at(10, 0), at(20, 5), at(20, 5), at(30, 20)];
  const parts = ribbon(line, (i) => ages[i]);
  assert.equal(parts.length, 4);
  for (let i = 1; i < parts.length; i++) {
    const [was, is] = [parts[i - 1][0], parts[i][0]];
    assert.deepEqual([is[0], is[3]], [was[1], was[2]]);
  }
  // the old end goes, and a point behind the camera leaves a gap
  assert.equal(ribbon(line, (i) => ages[i] + 0.1).length, 3);
  assert.equal(
    ribbon([at(0, 0), null, at(9, 9), at(12, 9)], () => 0).length,
    1,
  );
});
