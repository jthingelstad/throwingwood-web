// The engine calls the web makes, read from its sources, and the check against an engine's
// list (engine.json "calls", { name, since }, from kubb-engine 3.3.1 on). Every call the
// web makes must be one the engine answers; a call the web only makes after asking the
// engine whether it has it (`has("name")`) may be missing from an older engine.
//
//   node tools/engine-calls.mjs          print the web's calls and check every carried engine
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// How a call is written in the web's sources, and the engine's name for it.
const FORMS = [
  // the room's rules (src/net/room-engine.ts roomCall): pitch.<name>
  { re: /\broomCall\(\s*"([A-Za-z.]+)"/g, name: (n) => `pitch.${n}` },
  // the names door (src/game/names.ts Names.call): names.<name>
  {
    re: /\bthis\.call\(\s*"([A-Za-z.]+)"/g,
    file: "src/game/names.ts",
    name: (n) => `names.${n}`,
  },
  // the lobby's reducers (src/net/lobby.ts write, which forwards to roomCall): pitch.<name>
  {
    re: /\bwrite\(\s*"([A-Za-z.]+)"/g,
    file: "src/net/lobby.ts",
    name: (n) => `pitch.${n}`,
  },
  // the badges' caller (src/net/badges.ts, a call from badgesCaller): the name as it is
  {
    re: /(?<![\w$.])call\(\s*"([A-Za-z.]+)"/g,
    file: "src/net/badges.ts",
    name: (n) => n,
  },
  // the names door from a card (src/ui/name-row.ts): names.call("<name>")
  { re: /\bnames\.call\(\s*"([A-Za-z.]+)"/g, name: (n) => `names.${n}` },
  // a call the engine may answer in slices (src/engine/index.ts sliced)
  { re: /\.sliced\(\s*"([A-Za-z.]+)"/g, name: (n) => n },
  // every other call: engine.call("<name>") or callText, the wrapper's this.call, a caller's
  {
    re: /(?<!\bnames)\.call(?:Text)?\(\s*"([A-Za-z.]+)"/g,
    skip: "src/game/names.ts",
    name: (n) => n,
  },
];
// what the web asks before an optional call (engine.has("name"))
const ASKED = /\.has\(\s*"([A-Za-z.]+)"/g;

function sources(dir = "src") {
  const out = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), {
    withFileTypes: true,
  })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(rel));
    else if (/\.(tsx?|m?js)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

// { calls: Map name -> [files], asked: Set of names the web asks for first }
export function webCalls() {
  const calls = new Map();
  const asked = new Set();
  for (const file of sources()) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const form of FORMS) {
      if (form.file && form.file !== file) continue;
      if (form.skip === file) continue;
      for (const m of text.matchAll(form.re)) {
        const name = form.name(m[1]);
        if (!calls.has(name)) calls.set(name, new Set());
        calls.get(name).add(file);
      }
    }
    for (const m of text.matchAll(ASKED)) asked.add(m[1]);
  }
  return {
    calls: new Map([...calls].map(([k, v]) => [k, [...v].sort()])),
    asked,
  };
}

// The web's calls against one engine.json. { checked: false } when the engine lists no
// calls (before 3.3.1); else the calls it lacks: `missing` (a failure) and `optional`
// (asked for first, so the web goes on without them). A call only the game modes make
// (src/modes/, docs/MODES.md "The engine") is their own engine's to answer, never Kubb's:
// with `modes`, for that engine, it is checked like any other.
const MODES = "src/modes/";
// Calls made only from the engine that has them, by name and that engine: `take` in a match
// the pitch server plays (docs/MULTIPLAYER.md), `pitch.setGame` on a page that plays every
// mode, which only a build with the 4.3 engine is (docs/MODES.md). Optional on one before
// it, which never gets there. The engine does not name these among its features, so has()
// is no way to ask.
const FROM = new Map([
  ["take", 4.2],
  ["pitch.setGame", 4.3],
]);
export function checkCalls(
  engineJson,
  web = webCalls(),
  { modes = false } = {},
) {
  if (!Array.isArray(engineJson.calls))
    return { checked: false, version: engineJson.version };
  const listed = new Set(engineJson.calls.map((c) => c.name));
  const missing = [];
  const optional = [];
  for (const [name, files] of web.calls) {
    if (listed.has(name)) continue;
    if (!modes && files.every((f) => f.startsWith(MODES))) continue;
    const early =
      FROM.has(name) && !(parseFloat(engineJson.version) >= FROM.get(name));
    (early || web.asked.has(name) ? optional : missing).push({ name, files });
  }
  return { checked: true, version: engineJson.version, missing, optional };
}

// Each carried engine's engine.json: vendor/engine (the newest), vendor/engines/<mm>, and
// the game modes' own (`modes`), once it is vendored.
export function carriedEngineJsons() {
  const out = [{ dir: "vendor/engine" }];
  const older = path.join(ROOT, "vendor/engines");
  if (fs.existsSync(older))
    for (const mm of fs.readdirSync(older).sort())
      out.push({ dir: `vendor/engines/${mm}` });
  if (fs.existsSync(path.join(ROOT, "vendor/engine-modes/engine.json")))
    out.push({ dir: "vendor/engine-modes", modes: true });
  for (const dir of ["vendor/engine-staged", "vendor/engine-served"])
    if (fs.existsSync(path.join(ROOT, dir, "engine.json")))
      out.push({ dir, modes: true });
  return out.map(({ dir, modes = false }) => ({
    dir,
    modes,
    json: JSON.parse(
      fs.readFileSync(path.join(ROOT, dir, "engine.json"), "utf8"),
    ),
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const web = webCalls();
  console.log(`the web makes ${web.calls.size} engine calls`);
  let failed = false;
  for (const { dir, json, modes } of carriedEngineJsons()) {
    const r = checkCalls(json, web, { modes });
    if (!r.checked) {
      console.log(
        `${dir} (${r.version}): no calls in engine.json, not checked`,
      );
      continue;
    }
    for (const m of r.missing)
      console.log(
        `${dir}: ${m.name} is not in its calls (${m.files.join(", ")})`,
      );
    for (const m of r.optional)
      console.log(`${dir}: ${m.name} is not there; the web asks first`);
    if (r.missing.length) failed = true;
    else console.log(`${dir} (${r.version}): every call is in its list`);
  }
  if (failed) process.exit(1);
}
