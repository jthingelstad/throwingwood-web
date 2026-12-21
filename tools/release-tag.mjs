// The release tag (.github/workflows/check.yml, the `tag` job): once a deploy has put
// the web live and its live check passed, the commit that went live is tagged
// `v<package.json version>`. Only when that version is new: no tag of it exists and it
// is above every `v` tag there is (a revert to an older version tags nothing).
// The job holds only `contents: write` and makes the tag through the API; the deploy's
// own job, which holds the AWS role, never can.
//
//   node tools/release-tag.mjs           prints the tag it would make, or why none
//   node tools/release-tag.mjs --apply   makes it (GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

function parts(v) {
  const m = VERSION.exec(v);
  return m ? m.slice(1).map(Number) : null;
}

function above(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// version: package.json's; tags: every tag name in the repository.
// Returns { tag } or { tag: null, why }.
export function releaseTag({ version, tags }) {
  const mine = parts(version);
  if (!mine) return { tag: null, why: `version ${version} is not X.Y.Z` };
  const tag = `v${version}`;
  if (tags.includes(tag)) return { tag: null, why: `${tag} exists` };
  const newer = tags
    .map((t) => (t.startsWith("v") ? parts(t.slice(1)) : null))
    .filter(Boolean)
    .find((p) => !above(mine, p));
  if (newer)
    return { tag: null, why: `v${newer.join(".")} is not below ${version}` };
  return { tag };
}

function remoteTags() {
  return execFileSync("git", ["ls-remote", "--tags", "--refs", "origin"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("refs/tags/")[1]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const { tag, why } = releaseTag({ version, tags: remoteTags() });
  if (!tag) {
    console.log(`No release tag: ${why}`);
    process.exit(0);
  }
  if (!process.argv.includes("--apply")) {
    console.log(`Would tag ${tag}`);
    process.exit(0);
  }
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha } = process.env;
  if (!repo || !/^[0-9a-f]{40}$/.test(sha ?? ""))
    throw new Error("GITHUB_REPOSITORY and GITHUB_SHA are needed to tag");
  execFileSync(
    "gh",
    [
      "api",
      `repos/${repo}/git/refs`,
      "-f",
      `ref=refs/tags/${tag}`,
      "-f",
      `sha=${sha}`,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  console.log(`Tagged ${tag} at ${sha}`);
}
