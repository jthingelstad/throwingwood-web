// A finished pitch match held to who sent its actions (backend/reels/senders.mjs): real
// matches played through the pitch server's core, their kept replays as the api keeps them,
// checked whole, for their facts and in sections.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { keptReplay } from "../../backend/api/push.mjs";
import { CARD, signCard } from "../../backend/pitch-server/card.mjs";
import { step } from "../../backend/pitch-server/core.mjs";
import { BY } from "../../backend/pitch-server/senders.mjs";
import { modeScene } from "../../backend/pitch-server/variants.mjs";
import { joinSections, sectionsOf } from "../../backend/reels/cuts.mjs";
import { checkSection } from "../../backend/reels/sections.mjs";
import { verifyMatch } from "../../backend/reels/verify.mjs";
import { carriedEngines, modesEngine } from "../../tools/lua-bundle.mjs";
import { devCarried, devReelEngines } from "../../tools/reels-dev.mjs";
import { Harness, id, start } from "../pitch-server/harness.mjs";

const carried = devCarried();
const engines = devReelEngines();
const newest = carriedEngines()[0].mm;
const [MIN, HOST, GUEST] = [60_000, "host", "guest"];
const KEY = "test-card-key-not-a-secret";
const FACTS = { date: "2026-12-23" };

// Swings the dial until the side to throw lets go: its action, or a blind baton held.
function release(e) {
  for (let i = 1; i < 2000; i++) {
    const k = i % 120;
    const arm = k <= 30 ? (-100 * k) / 30 : -100 + 19 * (k - 30);
    const r = e.frame({ dt: 1 / 60, ...(k > 40 || k === 0 ? {} : { arm }) });
    if (r.action || r.held) return r.action ?? null;
  }
  throw new Error(`no throw: ${JSON.stringify(e.need()).slice(0, 200)}`);
}

// A match on a pitch: `host` (side A) and `guest` (side B) with their members keyed as a
// client keys them. script({ h, e, put, turn }) plays it; answers its kept replay.
async function match(
  script,
  { options = {}, mm = newest, keyed = true, mates = null } = {},
) {
  const own = options.variant ? modesEngine() : null;
  const e = await Engine.create({
    sources: carried(own ? own.mm : mm).sources,
  });
  useRoomEngine(e);
  try {
    const h = new Harness({
      options: {
        cardKey: KEY,
        limits: { actsPerMinute: 6000, actsBurst: 1000 },
      },
    });
    if (options.variant)
      h.apply(
        step(h.state, {
          type: "record",
          now: h.now,
          record: {
            name: null,
            scene: modeScene(options.variant),
            open: false,
            fixed: true,
            quick: false,
            tag: "#K7QM3RXT",
            opened: null,
            faded: false,
            pin: null,
            variant: options.variant,
          },
        }).effects,
      );
    const join = (who) =>
      h.join(who, who, {
        rev: 3,
        card: signCard(
          {
            acct: who.repeat(16).slice(0, 16),
            name: "Brave Birch",
            king: "snow",
            iat: Math.floor(h.now / 1000),
            exp: Math.floor(h.now / 1000) + CARD.ttl,
            m: ["power", "baseball"],
          },
          KEY,
          (key, text) => createHmac("sha256", key).update(text).digest(),
        ),
        ...(options.variant ? { variant: options.variant } : {}),
      });
    for (const who of [HOST, GUEST]) assert.equal(join(who).t, "joined");
    const player = (name, who) => ({
      name,
      ...(keyed ? { key: id(who) } : {}),
    });
    e.call("new", {
      mode: "match",
      seed: 7,
      first: "A",
      teams: {
        A: { name: "Brave Birch", players: [player("Brave Birch", HOST)] },
        B: { name: "Calm Cedar", players: [player("Calm Cedar", GUEST)] },
      },
      ...options,
    });
    const setup = JSON.parse(e.snapshot()).opts;
    const two = !options.cpu;
    const players = {
      A: (two ? [HOST] : (mates ?? [HOST])).map((who) => ({ id: id(who) })),
      B: two ? [{ id: id(GUEST) }] : [],
    };
    h.send(
      HOST,
      start(h.state.doc.v, 1, {
        doc: {
          ...h.state.doc.value,
          teams: {},
          started: true,
          n: 1,
          match: { n: 1, players },
        },
        h: e.call("hash").hash,
        snap: e.snapshot(),
        meta: { engine: e.version, setup },
      }),
    );
    const positions = [];
    let seq = 0;
    // `a`, applied already, sent by `who`
    const put = (who, a, more = {}) => {
      seq += 1;
      const over = e.need().kind === "over";
      h.take(who);
      h.send(who, {
        t: "act",
        id: `a-${seq}`,
        n: 1,
        seq,
        a,
        h: e.call("hash").hash,
        snap: e.snapshot(),
        ...(over ? { over } : {}),
        ...more,
      });
      const said = h.take(who).find((f) => f.id === `a-${seq}`);
      assert.equal(said?.t, "ok", JSON.stringify(said));
      if (seq % 4 === 0 && !over) positions.push([seq, e.snapshot()]);
      h.now += MIN;
    };
    const owner = () => (e.need().side === "A" ? HOST : GUEST);
    // one action of whoever's it is, sent by `who`, or by its own side
    const turn = (who = owner()) => {
      const a = release(e);
      put(who, a);
    };
    const apply = (who, a, more) => {
      e.call("finish");
      assert.notEqual(e.call("apply", a).ok, false);
      put(who, a, more);
    };
    h.now += MIN;
    await script({ h, e, put, turn, apply, owner });
    const { body } = h.pushes.find((p) => p.topic === "keep");
    const kept = JSON.parse(keptReplay(body).text);
    return { r: { ...kept, snap: h.state.match.snap }, positions };
  } finally {
    e.lua.global.close();
  }
}

// What every way of checking it answers: whole, with its facts, and in sections.
async function verdicts({ r, positions }) {
  const whole = await verifyMatch({ replay: r, carried, engines });
  const facts = await verifyMatch({
    replay: r,
    facts: FACTS,
    carried,
    engines,
  });
  const parts = sectionsOf({ replay: r, positions });
  const outs = [];
  for (const section of parts ?? [])
    outs.push(
      await checkSection({
        section: JSON.parse(JSON.stringify(section)),
        carried,
        engines,
      }),
    );
  const all = [whole, facts, ...(parts ? [joinSections(outs)] : [])];
  return [...new Set(all.map((x) => (x.ok ? "ok" : x.step)))].join();
}

// some turns, then the side throwing gives up
const gives = ({ e, apply, owner }) =>
  apply(owner(), { type: "resign", side: e.need().side });

test("a match each side played its own part of holds, on every engine carried", async () => {
  for (const { mm } of carriedEngines()) {
    if (!engines.includes(mm)) continue;
    const m = await match(
      (x) => {
        for (let i = 0; i < 9; i++) x.turn();
        gives(x);
      },
      { mm },
    );
    assert.ok(m.r.log.every((x) => x.by & (BY.A + BY.B)));
    assert.equal(await verdicts(m), "ok", mm);
    // the same one from before the log said who acted, and one that began before it did
    for (const from of [m.r.log.length, 5]) {
      const old = structuredClone(m);
      for (const x of old.r.log.slice(0, from)) delete x.by;
      assert.equal(await verdicts(old), "ok", `${mm} ${from}`);
    }
  }
});

test("a throw for a side that was there to make it does not hold", async () => {
  // by the host, once, in the middle of a match
  const host = await match((x) => {
    for (let i = 0; i < 9; i++) {
      const guests = x.owner() === GUEST && !x.done;
      x.done ||= guests;
      x.turn(guests ? HOST : undefined);
    }
    assert.ok(x.done);
    gives(x);
  });
  assert.equal(await verdicts(host), "sender");
  // or by a player who has never been host
  const guest = await match((x) => {
    x.turn(GUEST);
    gives(x);
  });
  assert.equal(await verdicts(guest), "sender");
});

test("the host stands in for a side that is away, keyed by its members or not", async () => {
  for (const keyed of [true, false]) {
    const m = await match(
      (x) => {
        for (let i = 0; i < 3; i++) x.turn();
        x.h.close(GUEST);
        x.h.now += MIN;
        for (let i = 0; i < 9; i++) x.turn(HOST);
        x.h.join(GUEST, GUEST);
        while (x.owner() === HOST) x.turn();
        gives(x);
      },
      { keyed },
    );
    assert.ok(m.r.log.some((x) => x.by & BY.AWAY_B));
    assert.equal(await verdicts(m), "ok");
  }
});

test("a stand-in's throw that comes in as the player comes back holds", async () => {
  const m = await match((x) => {
    while (x.owner() === HOST) x.turn();
    x.h.close(GUEST);
    x.turn(HOST);
    // the player is back while the next is in the air
    x.h.join(GUEST, GUEST);
    x.h.now += 500;
    if (x.owner() === GUEST) x.turn(HOST);
    gives(x);
  });
  assert.equal(await verdicts(m), "ok");
});

test("the computer's throws are the host's to send, and it plays on", async () => {
  const m = await match(
    ({ e, turn, apply }) => {
      let theirs = 0;
      for (let i = 0; i < 12; i++) {
        if (e.need().cpu) theirs += 1;
        turn(HOST);
      }
      assert.ok(theirs);
      apply(HOST, { type: "resign", side: "A" });
    },
    {
      options: {
        cpu: "B",
        teams: {
          A: {
            name: "Brave Birch",
            players: [{ name: "Brave Birch", key: id(HOST) }],
          },
          B: {
            name: "Calm Cedar",
            players: [{ name: "Calm Cedar", level: "club" }],
          },
        },
      },
    },
  );
  assert.equal(await verdicts(m), "ok");
});

// (session/trust.lua: another player may pass on the throw the engine made)
for (const { mm } of carriedEngines())
  test(`a computer's throw passed on by a player who is not the host holds, on ${mm}`, async () => {
    let passed = 0;
    const m = await match(
      ({ e, turn, apply }) => {
        for (let i = 0; i < 12; i++) {
          const { cpu } = e.need();
          if (cpu) passed += 1;
          turn(cpu ? GUEST : HOST);
        }
        apply(HOST, { type: "resign", side: "A" });
      },
      {
        mm,
        mates: [HOST, GUEST],
        options: {
          cpu: "B",
          teams: {
            A: {
              name: "Team A",
              players: [
                { name: "Brave Birch", key: id(HOST) },
                { name: "Calm Cedar", key: id(GUEST) },
              ],
            },
            B: {
              name: "Calm Birch",
              players: [{ name: "Calm Birch", level: "club" }],
            },
          },
        },
      },
    );
    assert.ok(passed);
    assert.equal(await verdicts(m), "ok");
  });

// both sides throw to go, blind: side B's by `who`; the reveals come `later`
const blind = (who, { away = false } = {}) =>
  match(
    (x) => {
      const reveals = [];
      if (away) x.h.close(GUEST);
      x.h.now += MIN;
      for (const [side, by] of [
        ["A", HOST],
        ["B", who],
      ]) {
        x.e.call("setControl", { sides: [side], togo: [side], cpu: false });
        assert.equal(release(x.e), null);
        const r = x.e.call("togoSeal", { salt: side.toLowerCase().repeat(32) });
        assert.notEqual(r.ok, false, r.why);
        x.put(by, r.action);
        reveals.push([by, r.reveal]);
      }
      // the player is back before the batons are shown
      if (away) x.h.join(GUEST, GUEST);
      x.h.now += MIN;
      for (const [by, a] of reveals) x.apply(by, a);
      gives(x);
    },
    { options: { togo: "on", togoBlind: true } },
  );

test("a blind throw to go: each side's own, or a stand-in's to its end", async () => {
  assert.equal(await verdicts(await blind(GUEST)), "ok");
  assert.equal(await verdicts(await blind(HOST, { away: true })), "ok");
  assert.equal(await verdicts(await blind(HOST)), "sender");
});

test("a mode's match is held to it too", async () => {
  const options = { variant: "power" };
  const plays = (by) => (x) => {
    for (let i = 0; i < 3; i++) x.turn(x.owner() === HOST ? HOST : by);
    while (x.owner() === HOST) x.turn();
    x.turn(by);
    gives(x);
  };
  assert.equal(await verdicts(await match(plays(GUEST), { options })), "ok");
  assert.equal(await verdicts(await match(plays(HOST), { options })), "sender");
});

test("a mode's opening throw ended after a week, its other baton never shown", async () => {
  const m = await match(
    (x) => {
      let shown;
      for (const [side, who] of [
        ["B", GUEST],
        ["A", HOST],
      ]) {
        x.e.call("setControl", { sides: [side], togo: [side], cpu: false });
        assert.equal(release(x.e), null);
        const r = x.e.call("togoSeal", { salt: side.toLowerCase().repeat(32) });
        assert.notEqual(r.ok, false, r.why);
        x.put(who, r.action);
        if (side === "B") x.h.close(GUEST);
        shown = r.reveal;
      }
      x.apply(HOST, shown);
      x.h.now += x.h.state.opts.limits.claimAfterMs;
      x.apply(HOST, { type: "resign", side: "B", now: true }, { claim: true });
    },
    { options: { variant: "baseball", togo: "on", togoBlind: true } },
  );
  assert.equal(JSON.parse(m.r.snap).save.game.winner, "A");
  assert.equal(await verdicts(m), "ok");
});
