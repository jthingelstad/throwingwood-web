// The engines the pitches of one process share (backend/pitch-server/engines.ts), and the
// Worker's engine by name.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { sharedGames } from "../../backend/pitch-server/engines.ts";

function pool(max = 2) {
  const made = [];
  const games = sharedGames(
    "4.2.0",
    () => {
      const lua = {
        total: 1,
        closed: false,
        call(method, arg) {
          if (method === "bad") return '{"error":"no"}';
          return JSON.stringify({ n: made.indexOf(lua), method, arg });
        },
        memory: () => ({ lua: 0, total: lua.total }),
        close: () => (lua.closed = true),
      };
      made.push(lua);
      return lua;
    },
    max,
  );
  return { games, made };
}

test("the Worker's engine is the pinned one", () => {
  const source = fs.readFileSync("backend/pitch-server/src/engine.ts", "utf8");
  const [, version] = source.match(/^export const SERVES = "([^"]+)";$/m);
  const pin = JSON.parse(fs.readFileSync("vendor/engine.json", "utf8"));
  assert.equal(`v${version}`, pin.served.tag);
});

test("a match's minor alone says whether it is carried", () => {
  const { games, made } = pool();
  assert.equal(games.carries("4.2.7"), true);
  for (const v of ["4.1.8", "4.3.0", "3.2.0"])
    assert.equal(games.carries(v), false);
  assert.equal(made.length, 0, "no engine starts until a match asks");
});

test("a third pitch is given the engine used longest ago; its owner is told", () => {
  const { games, made } = pool();
  const a = games.open("4.2.0");
  const b = games.open("4.2.0");
  a.call("need");
  const c = games.open("4.2.0");
  assert.equal(made.length, 2);
  assert.deepEqual([a.lost, b.lost, c.lost], [false, true, false]);
  assert.throws(() => b.call("need"), /another pitch/);
  b.close(); // the loser's close takes nothing from the new owner
  assert.equal(c.call("need").n, 1);
});

test("an engine given back is used again, one that failed or grew too big is not", () => {
  const { games, made } = pool();
  games.open("4.2.0").close();
  const a = games.open("4.2.0");
  assert.equal(made.length, 1);
  assert.throws(() => a.call("bad"), /bad: no/);
  assert.equal(a.lost, true);
  assert.equal(made[0].closed, true);
  const b = games.open("4.2.0");
  assert.equal(b.call("need").n, 1);
  made[1].total = 41 * 1024 * 1024;
  b.close();
  assert.equal(games.open("4.2.0").call("need").n, 2);
  assert.equal(made[1].closed, true);
});
