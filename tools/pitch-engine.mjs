// The Lua the pitch server's Worker carries: vendor/engine-served/ as one module map
// (tools/lua-bundle.mjs), written to backend/pitch-server/build/engine.json, which
// src/engine.ts imports. Never in git: `npm run dev`, `npm run test:do` and the publish
// write it first.
//
//   node tools/pitch-engine.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundleText, servedEngine } from "./lua-bundle.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = path.join(root, "backend/pitch-server/build/engine.json");

export function writePitchEngine(out = OUT) {
  const served = servedEngine();
  if (!served) throw new Error("no served engine pinned (tools/vendor.mjs)");
  const { text, sha256 } = bundleText(served.dir);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  return { version: served.version, sha256, out };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { version, sha256, out } = writePitchEngine();
  console.log(
    `pitch-engine: kubb-engine ${version}, sha256 ${sha256.slice(0, 12)} -> ${path.relative(root, out)}`,
  );
}
