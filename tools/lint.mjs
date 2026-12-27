// npm run lint: oxlint with the type checker's knowledge (.oxlintrc.json says which
// rules), for mistakes rather than style. docs/AGENT-REFERENCE.md "The linter".
//
//   node tools/lint.mjs            fails on a finding tools/lint-baseline.json does not hold
//   node tools/lint.mjs baseline   writes what is there now as the baseline
//
// The baseline is what was there when the linter came: file, rule, the line's own text and
// how many times. A line that moves stays known; one that is edited, or copied, is new. A
// known finding that is gone must leave the baseline too, so it only shrinks.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const BASELINE = "tools/lint-baseline.json";
const read = (file) => readFileSync(root + file, "utf8");

const r = spawnSync(
  root + "node_modules/.bin/oxlint",
  ["--type-aware", "-f", "json"],
  { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 },
);
let found;
try {
  found = JSON.parse(r.stdout);
} catch {
  console.error(
    `oxlint did not run:\n${r.error ?? ""}${r.stdout}${r.stderr}\nHas npm ci run?`,
  );
  process.exit(1);
}
// oxlint without its type-aware half would pass quietly: a run over nothing is a failure
if (!found.number_of_files || r.stderr.trim()) {
  console.error(`oxlint did not check everything:\n${r.stderr}`);
  process.exit(1);
}

const texts = new Map();
function textAt(file, line) {
  if (!texts.has(file)) texts.set(file, read(file).split("\n"));
  return (texts.get(file)[line - 1] ?? "").trim();
}

const now = {};
const lines = new Map();
for (const d of found.diagnostics) {
  const line = d.labels[0]?.span.line ?? 1;
  // a file oxlint could not read has no rule: never one to write into the baseline
  const rule = d.code ?? "unreadable";
  const text = textAt(d.filename, line);
  const of = ((now[d.filename] ??= {})[rule] ??= {});
  of[text] = (of[text] ?? 0) + 1;
  const key = JSON.stringify([d.filename, rule, text]);
  if (!lines.has(key)) lines.set(key, []);
  lines.get(key).push(`${d.filename}:${line}  ${rule}  ${d.message}`);
}

const flat = (tree) =>
  new Map(
    Object.entries(tree).flatMap(([file, rules]) =>
      Object.entries(rules).flatMap(([rule, of]) =>
        Object.entries(of).map(([text, n]) => [
          JSON.stringify([file, rule, text]),
          n,
        ]),
      ),
    ),
  );
const sorted = (x) =>
  typeof x === "object"
    ? Object.fromEntries(
        Object.keys(x)
          .sort()
          .map((k) => [k, sorted(x[k])]),
      )
    : x;

if (process.argv[2] === "baseline") {
  const unread = [...lines.keys()].filter(
    (key) => JSON.parse(key)[1] === "unreadable",
  );
  if (unread.length) {
    for (const key of unread) console.error(lines.get(key).join("\n"));
    process.exit(1);
  }
  writeFileSync(root + BASELINE, JSON.stringify(sorted(now), null, 2) + "\n");
  console.log(`${BASELINE}: ${found.diagnostics.length} findings`);
  process.exit(0);
}

const known = flat(JSON.parse(read(BASELINE)));
const seen = flat(now);
let bad = 0;
for (const [key, n] of seen) {
  const was = known.get(key) ?? 0;
  if (n <= was) continue;
  bad += n - was;
  // the same line more often than before: which one is new cannot be told, so all show
  for (const line of lines.get(key)) console.error(line);
}
const gone = [...known].filter(([key, n]) => (seen.get(key) ?? 0) < n);
for (const [key] of gone) {
  const [file, rule, text] = JSON.parse(key);
  console.error(`${file}  ${rule}  is fixed or changed: ${text}`);
}
if (bad)
  console.error(
    `\nlint: ${bad} new. Fix each one, or say why on the line above it:\n` +
      `  // oxlint-disable-next-line <rule> -- <why>`,
  );
if (gone.length)
  console.error(
    `\nlint: the baseline holds ${gone.length} no longer there: npm run lint -- baseline`,
  );
if (bad || gone.length) process.exit(1);
console.log(
  `lint: nothing new in ${found.number_of_files} files (${found.diagnostics.length} known)`,
);
