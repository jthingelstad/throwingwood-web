// The engine the pitch server plays shared matches with, for the tests and the local pitch
// server (pitch-dev.mjs): the Worker's own files and pool (src/engine.ts), read from
// this checkout. And a phone in such a match: its own engine, its own hand on the dial.
import fs from "node:fs";
import path from "node:path";
import {
  createLua,
  ENGINE,
} from "../vendor/engine-served/native/web/runtime.mjs";
import { bootEngine, sharedGames } from "../backend/pitch-server/engines.ts";
import { bundleLua, servedEngine } from "./lua-bundle.mjs";

const { dir } = servedEngine();
let parts = null;
const load = () =>
  (parts ??= {
    module: new WebAssembly.Module(
      fs.readFileSync(path.join(dir, "native/web/kubb.wasm")),
    ),
    sources: bundleLua(dir),
  });
const make = () => bootEngine(createLua(load().module), load().sources);

export const SERVES = ENGINE;
export const servedGames = (max) => sharedGames(ENGINE, make, max);

// An engine as an app holds one: call(method, arg) with JSON both ways.
export function appEngine() {
  const lua = make();
  return {
    call(method, arg) {
      const out = JSON.parse(
        lua.call(method, arg === undefined ? "" : JSON.stringify(arg)),
      );
      if (out?.error) throw new Error(`${method}: ${out.error}`);
      return out;
    },
    close: () => lua.close(),
  };
}

// A person's hand: wound back into the power, forward to the release, held there.
export function arms({ powerLo, powerHi, releaseLo, releaseHi }) {
  const back = (powerLo + powerHi) / 2;
  const stop = (releaseLo + releaseHi) / 2;
  const out = [0, -5];
  for (let a = -5 - 7; a > -back; a -= 7) out.push(a);
  out.push(-back);
  for (let a = -back + 40; a < stop; a += 40) out.push(a);
  for (let i = 0; i < 12; i++) out.push(stop);
  return out;
}
