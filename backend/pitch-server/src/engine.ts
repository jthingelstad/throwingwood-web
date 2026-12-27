// The Kubb Engine in the Worker (docs/SERVER-GAMES.md): the engine's own Lua runtime, with
// its physics in C, and its Lua, both of vendor/engine-served/ (tools/vendor.mjs sync
// --served). A Worker compiles no wasm of its own: the module is part of the upload.
import module from "../../../vendor/engine-served/native/web/kubb.wasm";
import {
  createLua,
  ENGINE,
} from "../../../vendor/engine-served/native/web/runtime.mjs";
// written by tools/pitch-engine.mjs before a dev server, a test run or a publish
// @ts-ignore: not there until then
import sources from "../build/engine.json";
import { bootEngine, sharedGames } from "../engines.ts";

// The release, by name: this file is one of the sources VERSION answers for
// (tools/pitch-version.mjs), so a new engine asks for a new VERSION
// (tests/pitch-server/engines.test.mjs holds it to the pin).
export const SERVES = "4.2.0";
if (ENGINE !== SERVES)
  throw new Error(`the Worker has engine ${ENGINE}, not ${SERVES}`);

export const games = sharedGames(SERVES, () =>
  bootEngine(createLua(module), sources),
);
