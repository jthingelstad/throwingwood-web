// Kubb Stacking (engine 3.3) on a pitch that plays the older engine it carries (docs/ENGINES.md
// "A setting only the newer engine has"), against the real vendored 3.2: a 3.2 write keeps
// the document's top-level `stacking`, the 3.2 game plays without it, and the lobby says
// so (newerRows). Skipped when the checkout carries no older engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.ts";
import { bundleLua, carriedEngines } from "../../tools/lua-bundle.mjs";
import {
  optionRows,
  optionsOf,
  setOptions,
  useOlderEngine,
  useRoomEngine,
} from "../../src/net/lobby.ts";
import { newerRows } from "../../src/ui/lobby.ts";

const [current, kept] = carriedEngines();
const skip = !kept && "no older engine carried";

test(
  "a 3.2 write keeps Kubb Stacking for the next 3.3 game, and the lobby says it is off now",
  { skip },
  async () => {
    const newest = await Engine.create({ sources: bundleLua(current.dir) });
    const older = await Engine.create({ sources: bundleLua(kept.dir) });
    useRoomEngine(newest);
    const OLD = useOlderEngine(older);
    assert.equal(OLD, kept.mm);
    assert.ok(
      !optionRows("day", OLD).rows.some(([k]) => k === "stacking"),
      "3.2 has no row",
    );

    const doc = { v: 1, teams: { A: ["a"], B: ["b"] } };
    const on = setOptions(doc, { stacking: "on" });
    assert.equal(on.stacking, "on");
    // the host changes another option while the pitch plays 3.2: 3.2 writes the document
    const after = setOptions(on, { togo: "off" }, OLD);
    assert.equal(after.stacking, "on", "3.2 keeps the top-level key");
    assert.equal(optionsOf(after).stacking, "on");

    const rows = newerRows(after, "day", OLD, optionRows("day", OLD).rows);
    assert.deepEqual(
      rows.map(({ k, on }) => [k, on]),
      [["stacking", true]],
    );
    assert.deepEqual(
      newerRows(after, "day", current.mm, optionRows("day").rows),
      [],
    );
  },
);
