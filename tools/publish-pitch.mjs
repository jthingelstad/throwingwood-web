// Run on the release machine from a clean, up-to-date main. No credentials in receipts.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const hosts = ["throwingwood-pitches", "pitch"].map(
  (name) => "https://" + name + ".throwingwood.workers.dev/health",
);
export async function publish({
  commit,
  version,
  install,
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
        } catch {
          receipt.health[host] = "unavailable";
        }
      }),
    );
    const ready = hosts.every((h) => receipt.health[h] === "ok " + version);
    receipt.passed = receipt.installed && ready;
    receipt.checked = new Date().toISOString();
    save(receipt);
    if (ready || attempt === 4) break;
    await pause(3000);
  }
  return receipt;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== "production") throw new Error("Expected production");
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  if (
    git("branch", "--show-current") !== "main" ||
    git("status", "--porcelain") ||
    git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0] !== commit
  )
    throw new Error("Requires clean current main");
  const cwd = "backend/pitch-server";
  const version = fs
    .readFileSync(path.join(cwd, "cloudflare.config.ts"), "utf8")
    .match(/const VERSION = "(\d+)";/)[1];
  const target = "build/pitch/" + commit + "-" + Date.now() + ".json";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const result = await publish({
    commit,
    version,
    install: () =>
      execFileSync("asm-exec", ["--", "sh", "deploy.sh", "production"], {
        cwd,
        stdio: "inherit",
        env: {
          ...process.env,
          PUSH_SECRET:
            "{{resolve:secretsmanager:throwing-wood/push-secret-production}}",
          CARD_KEY: "{{resolve:secretsmanager:throwing-wood/card-key}}",
        },
      }),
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
