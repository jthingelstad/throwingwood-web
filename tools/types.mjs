// The type check (npm run types; docs/TYPES.md): everything as tsconfig.json has it, and the
// folders below with `noImplicitAny` too. The compiler checks a whole program at once, so
// the second pass reads everything and only what it says of these folders counts.

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOCKED = [
  "backend/api/",
  "backend/pitch-server/",
  "src/game/",
  "src/net/",
];

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsc = (...args) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      path.join(ROOT, "node_modules/.bin/tsc"),
      ["-p", ".", "--pretty", "false", ...args],
      { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"] },
    );
    let text = "";
    child.stdout.on("data", (chunk) => (text += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, text }));
  });

// each finding starts a line at its file; the lines indented under it are its reasons
const inLocked = (text) =>
  text
    .split(/\n(?=\S)/)
    .filter((finding) => LOCKED.some((dir) => finding.startsWith(dir)))
    .join("\n");

const [all, strict] = await Promise.all([tsc(), tsc("--noImplicitAny")]);
// 2 is findings; anything else that is not 0 is the compiler failing to run
if (![0, 2].includes(strict.status)) {
  console.error(strict.text || `tsc exited ${strict.status}`);
  process.exit(1);
}
const locked = all.status === 0 ? inLocked(strict.text) : "";
if (all.status !== 0 || locked) {
  console.error((all.text || locked || `tsc exited ${all.status}`).trimEnd());
  process.exit(1);
}
