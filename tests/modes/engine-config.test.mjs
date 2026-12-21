// The game modes' engine in the page config (tools/build.mjs modeEngineConfig).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { modeEngineConfig } from "../../tools/build.mjs";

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
  assert.deepEqual(await modeEngineConfig(asset, { env }), {
    version: "4.0.9",
    luaUrl: "/assets/lua-sources-modes.json",
    modes: ["one", "two"],
  });
  await assert.rejects(modeEngineConfig(asset, { env, production: true }));
  assert.equal(await modeEngineConfig(asset, { env: {} }), null);
  fs.rmSync(dir, { recursive: true });
});
