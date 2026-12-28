// The game modes' engine in the page config (tools/build.mjs modeEngineConfig).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { reelEngines } from "../../tools/reels-bundle.mjs";
import {
  modeEngineConfig,
  stagingEngines,
  releaseEngines,
} from "../../tools/build.mjs";
import { NOT_OPEN, hasMode } from "../../src/modes/index.ts";

// (an engine asked for its options, in place of a real one)
const options = async () => ({});
const asset = async (file, name) => `/assets/${name}.json`;

test("the page is told which modes the engine plays", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "modes-"));
  const file = path.join(dir, "sources.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 'tw.version = "4.0.9"',
      "session/api": "return",
      "modes/list": "",
      "modes/one/mode": "",
      "modes/one/rules": "",
      "modes/two/mode": "",
    }),
  );
  const env = { KUBB_MODES_SOURCES: file };
  assert.deepEqual(await modeEngineConfig(asset, { env, options }), {
    version: "4.0.9",
    luaUrl: "/assets/lua-sources-modes.json",
    modes: ["one", "two"],
  });
  const some = async () => ({ two: [{ id: "x" }], three: [{ id: "y" }] });
  assert.deepEqual(
    (await modeEngineConfig(asset, { env, options: some })).options,
    { two: [{ id: "x" }] },
    "what a player picks, of the modes it plays",
  );
  await assert.rejects(modeEngineConfig(asset, { env, production: true }));
  assert.equal(await modeEngineConfig(asset, { env: {} }), null);
  fs.rmSync(dir, { recursive: true });
});

test("a deploy build leaves out the modes that are not open yet; a local one has them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "modes-"));
  const file = path.join(dir, "bundle.json");
  fs.writeFileSync(
    file,
    JSON.stringify({ "modes/one/mode": "", "modes/two/mode": "" }),
  );
  const opts = { env: {}, options, vendored: { version: "4.0.9" }, file };
  const modes = async (more) =>
    (await modeEngineConfig(asset, { ...opts, ...more })).modes;
  assert.deepEqual(await modes({ production: true, closed: ["two"] }), ["one"]);
  assert.deepEqual(await modes({ closed: ["two"] }), ["one", "two"]);
  for (const id of NOT_OPEN) assert.ok(hasMode(id), `${id} is a mode here`);
  fs.rmSync(dir, { recursive: true });
});

test("only an explicit local build can select the tagged 4.x client", () => {
  const stage = { stage4: true, env: {} };
  const minors = (opts) => stagingEngines(opts).map((e) => e.mm);
  assert.deepEqual(minors({ production: true }), ["3.3", "3.2"]);
  assert.deepEqual(minors({ production: false }), ["3.3", "3.2"]);
  assert.deepEqual(minors(stage), ["4.3", "4.1", "3.3", "3.2"]);
  assert.throws(
    () => minors({ ...stage, production: true }),
    /local builds only/,
  );
  assert.throws(
    () => minors({ ...stage, env: { KUBB_MODES_SOURCES: "other" } }),
    /not both/,
  );
});

test("a production 4.x client follows checker promotion and keeps the overlap", () => {
  assert.equal(releaseEngines("3.3.0", reelEngines()), null);
  assert.throws(
    () => releaseEngines("4.0.0", reelEngines()),
    /requires the checker/,
  );
  assert.throws(
    () => releaseEngines("4.0.0", "4.1,3.3,3.2"),
    /requires the checker/,
  );
  const checked = reelEngines(undefined, { stage4: true });
  // the pitch server's engine first: the checker may be ahead of the page
  assert.equal(checked, "4.3,4.1,3.3,3.2");
  assert.deepEqual(
    releaseEngines("4.0.0", checked),
    stagingEngines({ stage4: true }),
  );
});
