// GET /api/health (API.md "GET /api/health"): which build of the api answers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { createApi } from "../../backend/api/core.mjs";
import { buildInfo } from "../../backend/api/build.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import { sourceCommit } from "../../tools/api-bundle.mjs";

const call = (api, method, p) =>
  api.handle({
    method,
    path: p,
    query: new URLSearchParams(),
    headers: {},
    body: Buffer.alloc(0),
  });

test("GET /api/health answers the build, uncached, and only on the site routes", async () => {
  const build = async () => ({
    commit: "a".repeat(40),
    bundle: "b".repeat(64),
  });
  const api = createApi({ store: memoryStore(), routes: "site", build });
  const res = await call(api, "GET", "/api/health");
  assert.equal(res.status, 200);
  assert.match(res.headers["cache-control"], /no-store/);
  assert.deepEqual(JSON.parse(res.body), {
    ok: true,
    commit: "a".repeat(40),
    bundle: "b".repeat(64),
  });
  assert.equal((await call(api, "POST", "/api/health")).status, 405);
  const push = createApi({ store: memoryStore(), routes: "push", build });
  assert.equal((await call(push, "GET", "/api/health")).status, 404);
});

test("unbundled, the api names no build", async () => {
  assert.deepEqual(await buildInfo(), { commit: null, bundle: null });
  const api = createApi({ store: memoryStore(), routes: "site" });
  assert.deepEqual(JSON.parse((await call(api, "GET", "/health")).body), {
    ok: true,
    commit: null,
    bundle: null,
  });
});

test("bundled, the api names the commit it was given and hashes its own file", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "api-build-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "index.mjs");
  await build({
    stdin: {
      contents:
        'import { buildInfo } from "./backend/api/build.mjs"; export default buildInfo;',
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    define: { __API_COMMIT__: JSON.stringify("c".repeat(40)) },
    logLevel: "silent",
  });
  const { default: info } = await import(file);
  const hash = createHash("sha256")
    .update(await fs.readFile(file))
    .digest("hex");
  assert.deepEqual(await info(), { commit: "c".repeat(40), bundle: hash });
});

test("the source commit: the newest commit of the inputs, dirty or unknown", () => {
  const sha = "d".repeat(40);
  const calls = [];
  const git =
    ({ shallow = "false", log = sha, status = "" } = {}) =>
    (...args) => {
      calls.push(args);
      if (args[0] === "rev-parse") return shallow;
      if (args[0] === "log") return log;
      if (args[0] === "status") return status;
      throw new Error("unexpected");
    };
  const files = [
    "backend/api/core.mjs",
    "node_modules/x/index.js",
    "backend/log.mjs",
  ];
  assert.equal(sourceCommit(files, git()), sha);
  // node_modules is named by the lock file; paths sorted, so every build agrees
  assert.deepEqual(calls[1], [
    "log",
    "-1",
    "--format=%H",
    "--",
    "backend/api/core.mjs",
    "backend/log.mjs",
    "package-lock.json",
  ]);
  assert.equal(
    sourceCommit(files, git({ status: " M backend/log.mjs" })),
    `${sha}+dirty`,
  );
  assert.equal(sourceCommit(files, git({ shallow: "true" })), null);
  assert.equal(sourceCommit(files, git({ log: "" })), null);
  assert.equal(
    sourceCommit(files, () => {
      throw new Error("no git");
    }),
    null,
  );
});
