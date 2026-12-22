// The version rule (AGENTS.md "The version and What's new"): a pull request that deploys
// a change a player gets bumps package.json's patch above the base branch's. This holds
// it in CI (check.yml's `static` job, on a pull request) and locally:
//
//   node tools/version-rule.mjs [<base> [<head>]]   default origin/main and HEAD
//
// What deploys is tools/delivery-scope.mjs's scope (which already leaves out the docs
// tools/docs-only.mjs names, tests/ and contract/); of that, a change "a player gets"
// is one under PLAYER_PATHS. Tooling, infra and the pitch server (not deployed by a
// merge) need no bump. A player-path change with nothing a player sees (a switch kept
// off, a log field) says so with a trailer on any of its commits:
//
//   No-Version-Bump: <why nothing a player sees changes>
//
// and the check passes, printing the reason. A catalog-only change (delivery-scope's
// "catalog": emotes and badges added through the served lists, docs/EMOTES.md "Publishing
// additions between client releases") needs neither: its delivery publishes no page, client
// code, service worker or version marker, so the version must stay. Anything beside the
// catalog's own files makes it an ordinary change, and the bump is needed. After a
// rebase onto a newer main, redo the bump and the changelog entry with tools/bump.mjs.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scope } from "./delivery-scope.mjs";

export const PLAYER_PATHS = [
  "src/",
  "public/",
  "content/",
  "vendor/",
  "backend/api/",
];

export const TRAILER = "No-Version-Bump";

export function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? "");
  if (!m) throw new Error(`not a version: ${v}`);
  return m.slice(1).map(Number);
}

export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

// files: the paths the change touches; base, head: package.json versions; reasons: the
// No-Version-Bump trailers on its commits. Returns { ok, needed, message }.
export function judge({ files, base, head, reasons = [] }) {
  const delivery = scope(files);
  const player = files.filter(
    (f) =>
      PLAYER_PATHS.some((p) => f.startsWith(p)) && f !== "backend/api/API.md",
  );
  const catalog = delivery === "catalog";
  const needed = delivery !== "none" && !catalog && player.length > 0;
  const above = compareVersions(head, base) > 0;
  if (compareVersions(head, base) < 0)
    return {
      ok: false,
      needed,
      message: `package.json's version ${head} is below the base's ${base}: rebase, then node tools/bump.mjs`,
    };
  if (catalog)
    return {
      ok: true,
      needed,
      message: `no bump needed: a catalog-only delivery leaves the version as it is (${head})`,
    };
  if (!needed)
    return {
      ok: true,
      needed,
      message: `no bump needed: nothing here deploys a change a player gets (${head})`,
    };
  if (above) return { ok: true, needed, message: `bumped: ${base} to ${head}` };
  if (reasons.length)
    return {
      ok: true,
      needed,
      message: `no bump, as the commits say (${TRAILER}): ${reasons.join("; ")}`,
    };
  return {
    ok: false,
    needed,
    message:
      `this change deploys what a player gets (${player.slice(0, 5).join(", ")}${player.length > 5 ? ", …" : ""}) ` +
      `but package.json's version ${head} is not above the base's ${base}. ` +
      `Bump the patch and add the web's entry to src/site/changelog.json (node tools/bump.mjs does both), ` +
      `or, if a player sees nothing, add a "${TRAILER}: <why>" trailer to a commit.`,
  };
}

function git(...args) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  if (r.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${r.stderr.trim()}`);
  return r.stdout;
}

export function trailers(base, head) {
  return git(
    "log",
    "--format=%(trailers:key=" + TRAILER + ",valueonly,separator=%x00)",
    `${base}..${head}`,
  )
    .split(/[\0\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function check(base = "origin/main", head = "HEAD") {
  const mergeBase = git("merge-base", base, head).trim();
  const files = git("diff", "--name-only", "--no-renames", mergeBase, head)
    .split("\n")
    .filter(Boolean);
  const version = (ref) =>
    JSON.parse(git("show", `${ref}:package.json`)).version;
  return judge({
    files,
    base: version(base),
    head: version(head),
    reasons: trailers(mergeBase, head),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, head] = process.argv.slice(2);
  const result = check(base, head);
  console.log(`version rule: ${result.message}`);
  process.exit(result.ok ? 0 : 1);
}
