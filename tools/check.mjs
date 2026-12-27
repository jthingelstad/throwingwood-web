// npm run check: everything CI runs before a merge, in order, stopping at the
// first failure.
//
//   1. vendor:check   vendor/engine is kubb-engine's tagged release byte for byte,
//                     and the pitch server's names-words.json is its names.words,
//                     and its emotes.json the emote catalog's (tools/pitch-emotes.mjs)
//   2. types          the type check (npm run types, docs/TYPES.md), lint (npm run lint,
//                     tools/lint.mjs), and shared:check: the vendored shared type and
//                     sites.json are current
//   3. infra/site.json carries infra/viewer-request.js and the CSP, and the avatars
//      and badge icons in public/art/ are a fresh drawing (tools/render-art.mjs,
//      tools/render-mode-art.mjs)
//   4. node --test    every *.test.mjs under tests/. The engine's whole golden
//                     corpus under wasmoon (tests/engine/golden.test.mjs, minutes)
//                     is among them only when the engine, wasmoon or their host
//                     changed, or with --golden (tools/golden-due.mjs)
//   5. the deploy build and validate:site against it (KUBB_PRODUCTION=true, as the
//      Deploy job runs them: the production pitch server's address and analytics on
//      the pages; nothing is deployed or contacted), so a failure only that build has
//      shows before a merge
//   6. build          dist/ again, the default build, so dist/ is left local
//   7. validate:site  the built site and the repository's Markdown
//
// The engine's Lua tests are the engine's (kubb-engine, make test); this
// repository has no Lua of its own.
//
// CI runs the same steps as parts, side by side (.github/workflows/check.yml), and
// its `check` job passes only when every part passed:
//
//   --part=static          1-3, 5-7: everything but node --test
//   --part=tests           4 without the golden corpus and without the browser files
//                          (tools/browser-tests.mjs names them); --shard=<i>/<n> runs
//                          every shard by estimated time, so n jobs run them all
//   --part=golden          the golden corpus alone, when it is due (as 4 decides)
//   --part=browser         the pull request's browser smoke (tools/browser-tests.mjs),
//                          --shard=<i>/<n> as for tests
//   --part=browser-all     every browser file, --shard=<i>/<n> as for tests; the nightly
//                          and each push to main (.github/workflows/browser.yml);
//                          --concurrency=<n> files at once (2 unless given; the runner
//                          gives 1: see browser.yml)
//
// A browser part fails before it starts without Chromium, and fails after if any file
// it ran still printed that it skipped for want of a browser.
//
// With no --part it is the whole check, in order, as before.
import { BROWSER_DEFAULT, slowFirst, testShard } from "./test-shard.mjs";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { GOLDEN_TEST, goldenDue } from "./golden-due.mjs";
import {
  NO_BROWSER,
  QUARANTINE,
  SMOKE_LOBBY,
  isBrowserTest,
  smokeFiles,
} from "./browser-tests.mjs";

function run(label, command, args, env = process.env) {
  console.log(`\n> ${label}`);
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) {
    console.error(`\n${label} failed`);
    process.exit(result.status || 1);
  }
}
const node = (label, ...args) => run(label, process.execPath, args);
// node --test with .jsx modules loadable (tools/jsx.mjs); its test files inherit it
const TEST = [
  "--import",
  "./tools/jsx-register.mjs",
  "--test",
  "--test-reporter=spec",
  "--test-reporter-destination=stdout",
  "--test-reporter=./tools/test-times.mjs",
  "--test-reporter-destination=stdout",
];
const nodeTest = (label, ...args) => node(label, ...TEST, ...args);

function testFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".test.mjs"))
    .map((e) => path.join(e.parentPath, e.name))
    .sort();
}
const arg = (name) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
// Run an explicit set of files with the same loader as the full suite.
if (process.argv[2] === "--files") {
  const files = process.argv.slice(3);
  if (
    !files.length ||
    files.some(
      (file) => !file.startsWith("tests/") || !file.endsWith(".test.mjs"),
    )
  )
    throw new Error("Pass test files under tests/ to --files");
  nodeTest("focused tests", ...files);
  process.exit(0);
}
const part = arg("part");
const shard = arg("shard");
const browserPart = part === "browser" || part === "browser-all";
if ((!part || browserPart) && !fs.existsSync(chromium.executablePath())) {
  throw new Error(
    "Install the release browser with npx playwright install chromium",
  );
}
// node --test in a browser part: its output passes through as it comes, and a file
// that still skipped for want of Chromium fails the part.
async function browserTest(label, ...args) {
  console.log(`\n> ${label}`);
  const child = spawn(process.execPath, [...TEST, ...args], {
    stdio: ["inherit", "pipe", "inherit"],
  });
  const skipped = [];
  let rest = "";
  child.stdout.on("data", (chunk) => {
    process.stdout.write(chunk);
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    skipped.push(...lines.filter((line) => NO_BROWSER.test(line)));
  });
  const status = await new Promise((resolve) => child.on("close", resolve));
  if (NO_BROWSER.test(rest)) skipped.push(rest);
  if (status !== 0) {
    console.error(`\n${label} failed`);
    process.exit(status || 1);
  }
  if (skipped.length) {
    console.error(
      `\n${label}: ${skipped.length} file(s) skipped for want of a browser, which this part was meant to run:\n${skipped.join("\n")}`,
    );
    process.exit(1);
  }
}
if (
  part &&
  !["static", "tests", "golden", "browser", "browser-all"].includes(part)
) {
  console.error(
    `unknown --part=${part} (static, tests, golden, browser or browser-all)`,
  );
  process.exit(2);
}
if (
  shard &&
  (!["tests", "browser", "browser-all"].includes(part) ||
    !/^[1-9]\d*\/[1-9]\d*$/.test(shard))
) {
  console.error(
    `--shard=${shard} goes with --part=tests, browser or browser-all, as <i>/<n>`,
  );
  process.exit(2);
}
if (part === "browser") {
  const files = smokeFiles(shard);
  const whole = files.filter((f) => f !== SMOKE_LOBBY);
  if (whole.length)
    await browserTest("browser smoke", "--test-concurrency=2", ...whole);
  // The two full multiplayer matches belong in browser-all.
  if (files.includes(SMOKE_LOBBY))
    await browserTest(
      "lobby browser smoke",
      "--test-name-pattern=^the lobby:",
      SMOKE_LOBBY,
    );
  process.exit(0);
}
const concurrency = arg("concurrency") ?? "2";
if (
  !/^[1-8]$/.test(concurrency) ||
  (arg("concurrency") && part !== "browser-all")
) {
  console.error(
    `--concurrency=${concurrency} goes with --part=browser-all, 1 to 8`,
  );
  process.exit(2);
}
if (part === "browser-all") {
  const all = testFiles("tests").filter(isBrowserTest);
  const held = all.filter((f) => QUARANTINE[f.replaceAll("\\", "/")]);
  for (const f of held)
    console.log(`quarantined: ${f} (${QUARANTINE[f.replaceAll("\\", "/")]})`);
  const files = all.filter((f) => !held.includes(f));
  const selected = shard ? testShard(files, shard, BROWSER_DEFAULT) : files;
  if (selected.length)
    await browserTest(
      `browser suite (${selected.length} of ${files.length} files${shard ? `, shard ${shard}` : ""})`,
      `--test-concurrency=${concurrency}`,
      ...selected,
    );
  console.log(
    `\nAll checks passed (--part=browser-all${shard ? ` --shard=${shard}` : ""})`,
  );
  process.exit(0);
}
const runs = (p) => !part || part === p;

if (runs("static")) {
  node("vendor:check", "tools/vendor.mjs", "check");
  node("names-words", "tools/names-words.mjs", "check");
  node("pitch emotes", "tools/pitch-emotes.mjs", "check");
  run("types", "node_modules/.bin/tsc", ["-p", "."]);
  node("lint", "tools/lint.mjs");
  node("shared:check", "tools/shared.mjs", "check");
  node("infra/site.json", "tools/site-template.mjs", "check");
  node("art", "tools/render-art.mjs", "--check");
  node("art:modes", "tools/render-mode-art.mjs", "--check");
  // only a warning: a language no player can choose holds nobody's change up
  node("draft languages", "tools/languages.mjs", "drafts");
}
if (runs("tests") || runs("golden")) {
  const golden = part === "tests" ? null : goldenDue();
  if (part !== "tests")
    console.log(
      golden
        ? `\ngolden corpus: played (${golden})`
        : "\ngolden corpus: not played, nothing it depends on changed (npm run golden plays it)",
    );
  const isGolden = (f) => f === path.normalize(GOLDEN_TEST);
  let tests = testFiles("tests").filter((f) =>
    part === "golden" ? golden && isGolden(f) : golden || !isGolden(f),
  );
  if (part === "tests") {
    // The browser files play in the browser jobs, by name, never skipped here.
    const browser = tests.filter(isBrowserTest);
    tests = tests.filter((f) => !browser.includes(f));
    if (!shard || shard.startsWith("1/"))
      console.log(
        `\n${browser.length} browser files are left to --part=browser and browser-all: ${browser.join(", ")}`,
      );
  }
  const selected = shard ? testShard(tests, shard) : tests;
  // every file plays, whatever failed before it
  let failed = 0;
  for (const some of slowFirst(selected)) {
    console.log(
      `\n> node --test (${some.length} of ${selected.length} files${shard ? `, shard ${shard}` : ""})`,
    );
    const { status } = spawnSync(process.execPath, [...TEST, ...some], {
      stdio: "inherit",
    });
    if (status !== 0) failed ||= status || 1;
  }
  if (failed) {
    console.error("\nnode --test failed");
    process.exit(failed);
  }
}
if (part && part !== "static") {
  console.log(
    `\nAll checks passed (--part=${part}${shard ? ` --shard=${shard}` : ""})`,
  );
  process.exit(0);
}
// The deploy build first, then the default one, so the dist/ a check leaves behind
// (for npm run preview, or anything else that reads it) points at this machine.
const deploy = { ...process.env, KUBB_PRODUCTION: "true" };
// Validate the candidate against the checker list that its own bundle
// produces. A real production build still requires the promoted stack.
const { buildSite } = await import("./build.mjs");
const { reelEngines } = await import("./reels-bundle.mjs");
console.log("\n> build (deploy check)");
await buildSite({
  production: true,
  checkerEngines: reelEngines(undefined, { stage4: true }),
});
run(
  "validate:site (deploy)",
  process.execPath,
  ["tools/validate-site.mjs"],
  deploy,
);
const local = { ...process.env };
delete local.KUBB_PRODUCTION;
run("build", process.execPath, ["tools/build.mjs"], local);
run("validate:site", process.execPath, ["tools/validate-site.mjs"], local);
console.log("\nAll checks passed");
