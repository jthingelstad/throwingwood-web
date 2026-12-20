// The production job holds the deployment lock here. A narrow diff is safe only
// immediately after a successful delivery of the push's exact starting point.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { catalogInput } from "./catalog-release.mjs";
import { isDocsOnly } from "./docs-only.mjs";
export function scope(files) {
  if (!files.length) return "full";
  const changed = files.filter(
    (f) =>
      !isDocsOnly([f]) &&
      f !== "backend/api/API.md" &&
      f !== "backend/pitch-server/PROTOCOL.md" &&
      !f.startsWith("tests/") &&
      !f.startsWith("contract/"),
  );
  if (!changed.length) return "none";
  if (changed.every(catalogInput)) return "catalog";
  if (
    !changed.includes("backend/api/emotes.json") &&
    changed.every((f) => f.startsWith("backend/api/"))
  )
    return "api";
  return "full";
}
export function plan({ sha, event, before, api, diff }) {
  const main = api("git/ref/heads/main").object.sha;
  if (!/^[0-9a-f]{40}$/.test(main)) throw new Error("Invalid branch response");
  if (main !== sha) return "superseded";
  if (event !== "push" || !/^[0-9a-f]{40}$/.test(before)) return "full";
  try {
    const runs = api(
      "actions/workflows/check.yml/runs?branch=main&per_page=20",
    ).workflow_runs;
    const index = runs.findIndex(
      (r) => r.head_sha === sha && r.event === "push",
    );
    if (
      index < 0 ||
      runs
        .slice(0, index)
        .some((r) => ["push", "workflow_dispatch"].includes(r.event))
    )
      return "full";
    const prior = runs
      .slice(index + 1)
      .find((r) => ["push", "workflow_dispatch"].includes(r.event));
    if (!prior || prior.head_sha !== before || prior.conclusion !== "success")
      return "full";
    const jobs = api("actions/runs/" + prior.id + "/jobs?per_page=100").jobs;
    if (
      !jobs.some(
        (j) =>
          j.name === "Deploy" &&
          j.conclusion === "success" &&
          j.steps.some(
            (s) =>
              s.name === "Delivery confirmed" && s.conclusion === "success",
          ),
      )
    )
      return "full";
    return scope(diff(before));
  } catch {
    return "full";
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  const exec = (cmd, ...args) =>
    execFileSync(cmd, args, { encoding: "utf8", timeout: 20000 });
  const value = plan({
    sha: env.GITHUB_SHA,
    event: env.GITHUB_EVENT_NAME,
    before: JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH)).before,
    api: (path) =>
      JSON.parse(
        exec("gh", "api", "repos/" + env.GITHUB_REPOSITORY + "/" + path),
      ),
    diff: (base) => {
      exec("git", "merge-base", "--is-ancestor", base, "HEAD");
      return exec(
        "git",
        "diff",
        "--name-only",
        "--no-renames",
        "-z",
        base,
        "HEAD",
      )
        .split("\0")
        .filter(Boolean);
    },
  });
  console.log("Delivery scope", value);
  fs.appendFileSync(env.GITHUB_OUTPUT, "scope=" + value + "\n");
}
