// The Durable Object tests run on backend/pitch-server/wrangler.jsonc; the deployed
// Workers on cloudflare.config.ts. This holds the two alike: the same entry point,
// compatibility date, objects, limits and switches, but for the differences listed in
// INTENDED, each with its reason. A new binding on one side and not the other fails
// here until it is added to both or listed.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const DIR = "backend/pitch-server";

// JSON with // and /* */ comments and trailing commas, as wrangler reads it.
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

// cloudflare.config.ts run for one mode, with cf/config's helpers standing in as plain
// records (Node strips the types); the real `cf deploy --dry-run` lists the same.
async function deployed(mode) {
  const source = await fs.readFile(
    path.join(DIR, "cloudflare.config.ts"),
    "utf8",
  );
  const stub = `const bindings = {
    text: (value) => ({ kind: "text", value }),
    rateLimit: (o) => ({ kind: "ratelimit", ...o }),
    durableObject: (o) => ({ kind: "durableObject", ...o }),
  };
  const exports = { durableObject: (o) => ({ kind: "class", ...o }) };
  const defineConfig = (f) => f;`;
  const replaced = source.replace(
    /^import \{[^}]*\} from "cf\/config";$/m,
    stub,
  );
  assert.notEqual(replaced, source, "cloudflare.config.ts imports cf/config");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "worker-config-"));
  try {
    const file = path.join(dir, "config.ts");
    await fs.writeFile(file, replaced);
    const { default: config } = await import(pathToFileURL(file).href);
    return config({ mode }).worker;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// What the tests' Worker has and the deployed one does not, or has otherwise.
const INTENDED = {
  // the version and commit a deploy stamps; "dev" here
  VERSION: "set at deploy",
  COMMIT: "set at deploy",
  // the deployed owner pushes to the AWS receiver; a local server never pushes
  // (vitest.config.mjs points it at a fake receiver)
  PUSH_URL: "never pushes to AWS from here",
  // local only: write-first pitch codes, and pitch codes that push lobby updates
  DEV_WRITE_FIRST_PREFIX: "local only",
  DEV_WATCH_PREFIX: "local only",
  // on when deployed; the push tests count pushes exactly (wrangler.jsonc)
  WATCH_PUSH: "off in tests",
  // the lines that are not failures (src/log.mjs) are written when deployed; in the
  // Workers test pool their console lines outlive a test file and fail vitest's
  // teardown ("Closing rpc while onUserConsoleLog was pending"), so the tests leave
  // them out
  LOG: "deployed only",
  // the deployed origins, and the local pages' too
  ALLOWED_ORIGINS: "adds localhost",
};

test("the tests' Worker is the deployed one, but for the listed differences", async () => {
  const local = parseJsonc(
    await fs.readFile(path.join(DIR, "wrangler.jsonc"), "utf8"),
  );
  for (const mode of ["production", "pitch"]) {
    const w = await deployed(mode);
    assert.equal(local.main, w.entrypoint, mode);
    assert.equal(local.compatibility_date, w.compatibilityDate, mode);
    assert.equal(local.workers_dev, w.workersDev, mode);
    assert.equal(local.preview_urls, w.previewUrls, mode);

    const env = w.env;
    const of = (kind) => Object.entries(env).filter(([, b]) => b.kind === kind);

    // the two objects, by the same names and classes
    assert.deepEqual(
      local.durable_objects.bindings.map((b) => [b.name, b.class_name]).sort(),
      of("durableObject")
        .map(([name, b]) => [name, b.exportName])
        .sort(),
      mode,
    );
    // the same limits; the namespaces are the tests' own on purpose
    assert.deepEqual(
      local.ratelimits.map((r) => [r.name, r.simple]).sort(),
      of("ratelimit")
        .map(([name, r]) => [name, r.simple])
        .sort(),
      mode,
    );
    for (const r of local.ratelimits)
      assert.notEqual(
        r.namespace_id,
        env[r.name].namespace,
        `${r.name} must not count with the deployed Workers`,
      );

    // every text binding alike, but for INTENDED
    const vars = Object.fromEntries(
      of("text").map(([name, b]) => [name, b.value]),
    );
    const names = new Set([...Object.keys(vars), ...Object.keys(local.vars)]);
    for (const name of names) {
      if (name in INTENDED) continue;
      assert.equal(
        local.vars[name],
        vars[name],
        `${name} differs between wrangler.jsonc and cloudflare.config.ts (${mode}): make them alike or list it in INTENDED`,
      );
    }
    // the deployed origins are all allowed in the tests too
    for (const origin of vars.ALLOWED_ORIGINS.split(","))
      assert.ok(local.vars.ALLOWED_ORIGINS.split(",").includes(origin), origin);
    // no binding of another kind slips past this test
    assert.deepEqual(
      [...new Set(Object.values(env).map((b) => b.kind))].sort(),
      ["durableObject", "ratelimit", "text"],
    );
  }
});

test("each listed difference is still a difference", async () => {
  const local = parseJsonc(
    await fs.readFile(path.join(DIR, "wrangler.jsonc"), "utf8"),
  );
  const env = (await deployed("production")).env;
  for (const name of Object.keys(INTENDED)) {
    const there = env[name]?.value;
    assert.ok(
      name === "VERSION" || name === "COMMIT" || local.vars[name] !== there,
      `${name} is alike now: take it out of INTENDED`,
    );
  }
});
