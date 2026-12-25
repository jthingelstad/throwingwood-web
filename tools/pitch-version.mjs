// The pitch server's VERSION follows its code (backend/pitch-server/README.md
// "Configuration"): /health answers `ok <VERSION>`, and the publish, ./tw status and
// otto-ops judge "is the live Worker main's?" by that number alone. So a change to what
// `cf deploy` uploads needs a new VERSION, or a stale Worker would look current.
//
// backend/pitch-server/version-sources.json records the VERSION and a hash of the
// Worker's sources at it; tests/pitch-server/version.test.mjs fails when they disagree.
//
//   node tools/pitch-version.mjs   record the sources for the VERSION in cloudflare.config.ts
//
// It refuses to record changed sources under the VERSION already recorded: bump VERSION
// first.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = "backend/pitch-server";
export const RECORD = path.join(ROOT, "version-sources.json");
const CONFIG = path.join(ROOT, "cloudflare.config.ts");
const VERSION_LINE = /^const VERSION = "(\d+)";$/m;

// What the Worker is built from: src/ and the modules, data and config beside it. Not
// the tests, docs, driver, local config (wrangler.jsonc) or the npm files.
export async function sourceFiles(root = ROOT) {
  const top = (await fs.readdir(root, { withFileTypes: true }))
    .filter(
      (e) =>
        e.isFile() &&
        /\.(mjs|ts|json)$/.test(e.name) &&
        !/^package(-lock)?\.json$/.test(e.name) &&
        e.name !== path.basename(RECORD),
    )
    .map((e) => e.name);
  const src = (await fs.readdir(path.join(root, "src"), { recursive: true }))
    .filter((name) => /\.(ts|mjs|js|json)$/.test(name))
    .map((name) => path.join("src", name));
  return [...top, ...src].sort();
}

export async function current(root = ROOT) {
  const config = await fs.readFile(
    path.join(root, "cloudflare.config.ts"),
    "utf8",
  );
  const version = config.match(VERSION_LINE)?.[1];
  if (!version) throw new Error("No VERSION in cloudflare.config.ts");
  const hash = createHash("sha256");
  for (const name of await sourceFiles(root)) {
    let bytes = await fs.readFile(path.join(root, name));
    // the number itself is not a source
    if (name === "cloudflare.config.ts")
      bytes = Buffer.from(bytes.toString("utf8").replace(VERSION_LINE, ""));
    hash
      .update(`${name.split(path.sep).join("/")}\0${bytes.length}\0`)
      .update(bytes);
  }
  return { version, sources: hash.digest("hex") };
}

// null when the record matches, else what is wrong and what to do.
export function verdict(recorded, now) {
  if (recorded.version === now.version && recorded.sources === now.sources)
    return null;
  if (recorded.version === now.version)
    return `The pitch server's sources changed under VERSION ${now.version}: bump VERSION in ${CONFIG}, then run node tools/pitch-version.mjs`;
  return `VERSION is ${now.version} but ${RECORD} records ${recorded.version}: run node tools/pitch-version.mjs`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const now = await current();
  const recorded = JSON.parse(
    await fs.readFile(RECORD, "utf8").catch(() => "{}"),
  );
  if (recorded.version === now.version && recorded.sources !== now.sources)
    throw new Error(verdict(recorded, now));
  await fs.writeFile(RECORD, JSON.stringify(now, null, 2) + "\n");
  console.log(`${RECORD}: VERSION ${now.version}, sources ${now.sources}`);
}
