// Run on the release machine from a clean, up-to-date main. No credentials in receipts.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const targets = [
  {
    name: "throwingwood-pitches",
    mode: "production",
    keys: ["CARD_KEY", "PUSH_SECRET"],
  },
  { name: "pitch", mode: "pitch", keys: [] },
];
const hosts = targets.map(
  ({ name }) => "https://" + name + ".throwingwood.workers.dev/health",
);
const cwd = "backend/pitch-server";

export function keepBindings(args) {
  if (
    args[0] !== "production" ||
    args.length > 2 ||
    (args.length === 2 && args[1] !== "--keep-bindings")
  )
    throw new Error("Expected production [--keep-bindings]");
  return args.length === 2;
}

// The environment with no signing key in it, the development key included: a key
// set on this machine, or a Secrets Manager reference to one, never reaches a Worker.
export const KEYS = ["DEV_KEY", "CARD_KEY", "PUSH_SECRET"];
export function withoutKeys(env) {
  const out = { ...env };
  for (const key of KEYS) delete out[key];
  return out;
}

// The pinned cf deploy keeps existing secret bindings when no secrets file is
// supplied. Never inherit a local signing key, including the development key.
function cf(...args) {
  return execFileSync("node_modules/.bin/cf", args, {
    cwd,
    env: withoutKeys(process.env),
    encoding: "utf8",
    timeout: 120000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function newest(rows) {
  const times = rows.map((row) => Date.parse(row.created_on));
  const time = Math.max(...times);
  if (!Number.isFinite(time) || times.filter((t) => t === time).length !== 1)
    throw new Error("Cannot identify the latest Worker version or deployment");
  return rows[times.indexOf(time)];
}

// Cloudflare inherits from the latest upload. A rollback or staged version
// could otherwise promote bindings that are not serving live traffic.
function activeVersion({ name, mode, keys }, run) {
  const list = (resource, ...args) =>
    JSON.parse(
      run(
        "workers",
        resource,
        "list",
        "--worker",
        name,
        "--mode",
        mode,
        ...args,
      ),
    );
  const secrets = list("secrets");
  if (
    !Array.isArray(secrets) ||
    secrets.length !== keys.length ||
    !keys.every((key) =>
      secrets.some((s) => s.name === key && s.type === "secret_text"),
    )
  )
    throw new Error("Unexpected Worker secret bindings");
  const versions = list("versions", "--page", "1", "--per-page", "100");
  const latest = newest(versions);
  const active = newest(list("deployments").deployments).versions;
  if (
    !latest.id ||
    !Number.isInteger(latest.number) ||
    versions.some((v) => v !== latest && !(v.number < latest.number)) ||
    active.length !== 1 ||
    active[0].percentage !== 100 ||
    active[0].version_id !== latest.id
  )
    throw new Error("Latest Worker upload is not fully active");
  return latest.id;
}

// The engine's Lua as the Worker imports it, made from this checkout's vendor/.
const buildEngine = () =>
  execFileSync(process.execPath, ["tools/pitch-engine.mjs"], {
    stdio: "inherit",
  });

export function codeOnly(run = cf, engine = buildEngine) {
  let previous;
  const before = () => {
    previous = targets.map((target) => activeVersion(target, run));
  };
  return {
    before,
    install() {
      before();
      engine();
      for (const { mode } of targets) run("deploy", "--mode", mode);
    },
    verify() {
      return targets.every(
        (target, i) => activeVersion(target, run) !== previous[i],
      );
    },
  };
}

// A rotated key (backend/pitch-server/README.md "Rotating a pitch server key"): the full path, run by
// Jamie or by an agent with his "Approved:" line naming the rotation. deploy.sh is run
// directly, with no signing key in its environment, so its own `take` reads each key
// from Secrets Manager (as AWS_PROFILE, default cloud-engineer) into its environment
// alone and hands cf a secrets file of references. The same checks as a code update
// stand around it: both Workers' bindings and fully active latest uploads before, and
// after, a new active version on each with the same bindings.
export const ROTATE = ["sh", ["deploy.sh", "production"]];
export function rotation(
  run = cf,
  exec = execFileSync,
  env = process.env,
  engine = buildEngine,
) {
  const checks = codeOnly(run);
  return {
    install() {
      checks.before();
      engine();
      exec(ROTATE[0], ROTATE[1], {
        cwd,
        stdio: "inherit",
        env: withoutKeys(env),
      });
    },
    verify: checks.verify,
  };
}

export async function publish({
  commit,
  version,
  install,
  verify,
  health,
  save,
  pause,
}) {
  const receipt = {
    commit,
    version,
    started: new Date().toISOString(),
    installed: false,
    health: {},
    commits: {},
    passed: false,
  };
  save(receipt);
  try {
    install();
    receipt.installed = true;
  } catch {
    console.error(
      "Worker installation failed. Check both addresses before retrying.",
    );
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    await Promise.all(
      hosts.map(async (host) => {
        try {
          const response = await health(host);
          const body = (await response.text()).trim();
          receipt.health[host] =
            response.ok && /^ok [0-9]+$/.test(body) ? body : "invalid response";
          // cloudflare.config.ts COMMIT, from PITCH_COMMIT below
          receipt.commits[host] =
            response.headers.get("x-pitch-commit") || "none";
        } catch {
          receipt.health[host] = "unavailable";
          receipt.commits[host] = "unavailable";
        }
      }),
    );
    const ready = hosts.every(
      (h) =>
        receipt.health[h] === "ok " + version && receipt.commits[h] === commit,
    );
    if (verify && receipt.installed && ready) {
      try {
        receipt.bindingsVerified = verify();
      } catch {
        receipt.bindingsVerified = false;
      }
    }
    receipt.passed =
      receipt.installed &&
      ready &&
      (!verify || receipt.bindingsVerified === true);
    receipt.checked = new Date().toISOString();
    save(receipt);
    if (receipt.passed || (ready && !receipt.installed) || attempt === 4) break;
    await pause(3000);
  }
  return receipt;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const preserve = keepBindings(process.argv.slice(2));
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  if (
    git("branch", "--show-current") !== "main" ||
    git("status", "--porcelain") ||
    git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0] !== commit
  )
    throw new Error("Requires clean current main");
  // both paths: deploy.sh runs the same pinned cf (npx --no)
  if (
    JSON.parse(
      fs.readFileSync(path.join(cwd, "node_modules/cf/package.json"), "utf8"),
    ).version !== "1.0.0-rc.2"
  )
    throw new Error(
      "Check binding retention before changing the pinned cf CLI",
    );
  const version = fs
    .readFileSync(path.join(cwd, "cloudflare.config.ts"), "utf8")
    .match(/const VERSION = "(\d+)";/)[1];
  // cloudflare.config.ts reads it: /health's X-Pitch-Commit on both Workers
  process.env.PITCH_COMMIT = commit;
  const target = "build/pitch/" + commit + "-" + Date.now() + ".json";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const result = await publish({
    commit,
    version,
    ...(preserve ? codeOnly() : rotation()),
    health: (host) =>
      fetch(host, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      }),
    pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    save: (record) => {
      fs.writeFileSync(target + ".tmp", JSON.stringify(record, null, 2) + "\n");
      fs.renameSync(target + ".tmp", target);
    },
  });
  console.log(target, result.health);
  if (!result.passed) process.exitCode = 1;
}
