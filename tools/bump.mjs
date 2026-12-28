// Redo the web's version bump and its changelog entry, for a branch rebased onto a newer
// main (AGENTS.md "The version and What's new"; tools/version-rule.mjs checks it):
//
//   node tools/bump.mjs [--base <ref>] [--note "<sentence>"]...
//
// package.json and package-lock.json get the base's version with the patch one up. The
// branch's own web entries in src/site/changelog.json (those the base does not have)
// become one entry on top with that version, today's date (US Central) and the newest
// carried engine; --note replaces their notes. If the changelog does not parse (a
// rebase left conflict markers in it), the base's file is taken and --note is needed.
// Run it after `git rebase`, then check the diff and commit.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { parseVersion } from "./version-rule.mjs";

const CHANGELOG = "src/site/changelog.json";

export function nextPatch(version) {
  const [a, b, c] = parseVersion(version);
  return `${a}.${b}.${c + 1}`;
}

// The engine the site ships new games on: a 4.x web plays the pins' staged one, as
// tests/site/changelog.test.mjs holds the entry to.
export function shippedEngine(pins, version) {
  const pin = version.startsWith("4.") ? (pins.served ?? pins.staged) : pins;
  return pin.tag.replace(/^v/, "");
}

export function chicagoDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// current: the branch's changelog (or null when it does not parse); base: the base's.
// An entry the branch added is a web entry the base does not have whole: its version,
// date, engine and notes together (notes alone repeat across releases).
const entryKey = (e) =>
  JSON.stringify([e.part, e.version, e.date, e.engine ?? null, e.notes]);
export function rebump({ current, base, version, day, engine, notes }) {
  const known = new Set(base.map(entryKey));
  const list = current ?? base;
  const own = list.filter((e) => e.part === "web" && !known.has(entryKey(e)));
  const carried = own.flatMap((e) => e.notes);
  const words = notes?.length ? notes : carried;
  if (!words.length)
    throw new Error(
      current
        ? "the branch adds no web entry to the changelog: pass --note"
        : "the changelog did not parse, so the base's is taken: pass --note",
    );
  const rest = list.filter((e) => !own.includes(e));
  const entry = { part: "web", version, date: day, engine, notes: words };
  return [entry, ...rest];
}

function setLockVersion(text, version) {
  const lock = JSON.parse(text);
  lock.version = version;
  if (lock.packages?.[""]) lock.packages[""].version = version;
  return JSON.stringify(lock, null, 2) + "\n";
}

function main(argv) {
  let baseRef = "origin/main";
  const notes = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--base") baseRef = argv[++i];
    else if (argv[i] === "--note") notes.push(argv[++i]);
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  const show = (path) =>
    execFileSync("git", ["show", `${baseRef}:${path}`], { encoding: "utf8" });
  const baseVersion = JSON.parse(show("package.json")).version;
  const version = nextPatch(baseVersion);

  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  pkg.version = version;
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
  fs.writeFileSync(
    "package-lock.json",
    setLockVersion(fs.readFileSync("package-lock.json", "utf8"), version),
  );

  let current = null;
  try {
    current = JSON.parse(fs.readFileSync(CHANGELOG, "utf8"));
  } catch {
    console.log(`${CHANGELOG} does not parse: starting from ${baseRef}'s`);
  }
  const engine = shippedEngine(
    JSON.parse(fs.readFileSync("vendor/engine.json", "utf8")),
    version,
  );
  const next = rebump({
    current,
    base: JSON.parse(show(CHANGELOG)),
    version,
    day: chicagoDay(),
    engine,
    notes,
  });
  fs.writeFileSync(CHANGELOG, JSON.stringify(next, null, 2) + "\n");
  execFileSync(
    process.execPath,
    [
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "package.json",
      "package-lock.json",
      CHANGELOG,
    ],
    { stdio: "ignore" },
  );
  console.log(
    `web ${baseVersion} (${baseRef}) to ${version}; the changelog's entry: ${next[0].notes.join(" ")}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));
