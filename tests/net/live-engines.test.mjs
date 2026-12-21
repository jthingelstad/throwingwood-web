// A live older engine (docs/ENGINES.md "Play on the newest and the live, replays for 28
// days"): the page announces the newest and every live older engine, so a pitch with a
// player whose client carries only the older one (the App Store's iPhone, a minor
// behind) plays on that one, and a pitch of current clients on the newest. The older
// engine is the checkout's live older one, or, when it carries none, made at test time
// (tests/engine/engine-fixture.mjs): the vendored sources with only the version
// changed, one minor below, so the two play alike but name themselves apart. This file registers it as the room's second engine, so it keeps
// its own module state apart from tests/net/room-engines.test.mjs (the one engine).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine } from "../../src/engine/index.js";
import { makeRegistry } from "../../src/engine/registry.js";
import { bundleLua, carriedEngines } from "../../tools/lua-bundle.mjs";
import {
  ENGINE,
  announce,
  carriedBy,
  commitAction,
  mayPlay,
  roomEngineFor,
  speakAs,
  startCheck,
  startMatch,
  useOlderEngine,
  useRoomEngine,
} from "../../src/net/lobby.js";
import { roomMinor } from "../../src/net/room-engine.js";
import { writeEngineTree } from "../engine/engine-fixture.mjs";

// The older engine: the checkout's own live older engine when it carries one (2.1
// beside 3.0), else one made a minor below the newest (a minor of 0 has none below).
const [current, kept] = carriedEngines();
const [major, minor] = current.mm.split(".").map(Number);
const OLD = kept?.mm ?? `${major}.${minor - 1}`;
let dir = kept?.dir;
if (!dir) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "kubb-live-engine-"));
  writeEngineTree(dir, `${OLD}.9`);
  const made = dir;
  test.after(() => fs.rmSync(made, { recursive: true, force: true }));
}

const newest = await Engine.create({ sources: bundleLua(current.dir) });
const older = await Engine.create({ sources: bundleLua(dir) });
useRoomEngine(newest);
assert.equal(useOlderEngine(older), OLD);

const doc = { v: 1, teams: { A: ["a"], B: ["b"] } };
const member = (id, me) => ({ id, connected: true, me });
// a web page with the older engine live beside the newest
const page = announce([ENGINE, OLD]);
// an App Store iPhone a minor behind: the older engine alone
const iphone = { engine: `${OLD}+engines`, engines: [OLD] };
const players = {
  A: [{ id: "a", name: "Mighty Maple" }],
  B: [{ id: "b", name: "Lucky Larch" }],
};

test("the registry's live set: the newest and the older engines marked live", () => {
  const reg = makeRegistry({
    engines: {
      [ENGINE]: { version: current.version },
      [OLD]: { version: `${OLD}.9`, live: true },
      0.7: { version: "0.7.4" },
    },
    newest: current.version,
    create: async () => null,
  });
  assert.deepEqual(reg.carried(), [ENGINE, OLD, "0.7"]);
  // 0.7 is kept for replays alone: never announced, never played on
  assert.deepEqual(reg.live(), [ENGINE, OLD]);
  const one = makeRegistry({
    engines: { [ENGINE]: { version: current.version } },
    newest: current.version,
    create: async () => null,
  });
  assert.deepEqual(one.live(), [ENGINE]);
});

test("a page announces the newest and the live older engine", () => {
  // the whole version and the features (engine 3.0.3: "3.0.3+engines", botNames)
  assert.deepEqual(page, {
    engine: `${newest.call("engineVersion").version}+engines`,
    engines: [ENGINE, OLD],
    features: ["botNames"],
  });
  assert.deepEqual(carriedBy(page), [ENGINE, OLD]);
});

test("two current pages play the newest", () => {
  const two = [member("a", page), member("b", page)];
  assert.equal(roomEngineFor(doc, two, "a").engine, ENGINE);
  // and a watcher on the older engine holds nothing back
  const watched = [...two, member("w", iphone)];
  assert.equal(roomEngineFor(doc, watched, "a").engine, ENGINE);
});

test("a page and a player on the older engine alone play the older one, host either side", () => {
  const mixed = [member("a", page), member("b", iphone)];
  assert.deepEqual(roomEngineFor(doc, mixed, "a"), {
    engine: OLD,
    missing: [],
    unknown: [],
  });
  assert.equal(roomEngineFor(doc, mixed, "b").engine, OLD);
  // the page speaks down to it (the engine's docs/ROOM.md "Speaking down")
  assert.deepEqual(announce([ENGINE, OLD], OLD), {
    engine: `${OLD}+engines`,
    engines: [ENGINE, OLD],
    features: ["botNames"],
  });
  // START on the older engine lets everyone in; on the newest it would not
  const spoken = speakAs(mixed, OLD);
  assert.equal(startCheck(players, spoken, "a", OLD).ok, true);
  assert.equal(
    startCheck(players, speakAs(mixed, ENGINE), "a", ENGINE).ok,
    false,
  );
});

test("a match started on the older engine is stamped with it, and its calls go to it", () => {
  const mixed = [member("a", page), member("b", iphone)];
  older.newMatch({ seed: 6, cpu: null });
  const snap = older.snapshot();
  const hash = older.hash().hash;
  const d = startMatch(
    { ...doc },
    { snap, hash, players, cpu: null, host: "a", members: mixed },
    OLD,
  );
  assert.equal(d.match.engine, OLD);
  assert.equal(roomMinor(d.match.engine), OLD);
  assert.equal(roomMinor(ENGINE), ENGINE);
  assert.equal(mayPlay(OLD, d.match, OLD).ok, true);
  assert.equal(mayPlay(ENGINE, d.match, OLD).ok, false);

  const asked = [];
  const call = older.call.bind(older);
  older.call = (name, args) => (asked.push(name), call(name, args));
  try {
    const next = commitAction(
      { ...d },
      { n: 1, seq: 1, snap, hash, action: { type: "x" }, over: false },
      roomMinor(d.match.engine),
    );
    assert.equal(next.match.seq, 1);
    assert.deepEqual(asked, ["pitch.commitAction"]);
  } finally {
    older.call = call;
  }
});

import { Harness, act, start } from "../pitch-server/harness.mjs";

test("a lost acknowledgement, a watcher and a rematch on the current engine", async () => {
  const fixture = JSON.parse(
    fs.readFileSync(
      new URL("../fixtures/pitch-transition.json", import.meta.url),
    ),
  );
  const h = new Harness();
  h.join("a", "anna");
  h.join("b", "bert");
  for (const [i, game] of fixture.games.entries()) {
    const n = i + 1;
    const members = [member("a", page), member("b", i ? page : iphone)];
    const mm = roomEngineFor(doc, members, "a").engine;
    assert.equal(mm, game.minor);
    const engine = mm === OLD ? older : newest;
    const watcher = await Engine.create({
      sources: bundleLua(mm === OLD ? dir : current.dir),
    });
    engine.newMatch(fixture.start);
    watcher.newMatch(fixture.start);
    assert.equal(engine.hash().hash, game.initial);
    h.send(
      "a",
      start(h.state.doc.v, n, {
        meta: { engine: mm, setup: fixture.start },
        h: game.initial,
        snap: engine.snapshot(),
      }),
    );
    assert.ok(h.take("a").some((x) => x.t === "ok"));
    for (const [index, step] of game.actions.entries()) {
      const seq = index + 1;
      const { need } = engine.apply(step.action);
      assert.deepEqual(
        [need.turn, need.side, engine.hash().hash],
        [step.turn, step.side, step.hash],
      );
      const msg = act(seq, {
        n,
        id: "throw-" + n + "-" + seq,
        a: step.action,
        h: step.hash,
        snap: engine.snapshot(),
        over: seq === 2,
      });
      h.send("a", msg, { dt: 50 });
      if (seq === 1) {
        h.take("a");
        h.close("a");
        const back = h.join("a", "anna", { n, seq: 0, v: h.state.doc.v });
        assert.equal(back.match.seq, 1);
        h.send("a", msg, { dt: 50 });
        assert.ok(h.take("a").some((x) => x.dup));
        const watch = h.join("w", "wren", { role: "observer" });
        assert.deepEqual(
          [watch.match.n, watch.match.seq, watch.match.h],
          [n, seq, step.hash],
        );
        watcher.restore(watch.match.snap);
      } else {
        const frame = h.take("w").find((x) => x.t === "act");
        assert.equal(frame.seq, seq);
        watcher.apply(frame.a);
        h.close("w");
      }
      assert.equal(watcher.hash().hash, step.hash);
      assert.equal(h.state.match.acts.length, seq);
    }
  }
});
