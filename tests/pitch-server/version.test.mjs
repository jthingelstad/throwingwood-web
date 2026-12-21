// The pitch server's VERSION moves with its code (tools/pitch-version.mjs).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  RECORD,
  current,
  sourceFiles,
  verdict,
} from "../../tools/pitch-version.mjs";

test("the pitch server's sources are recorded under its VERSION", async () => {
  const recorded = JSON.parse(await fs.readFile(RECORD, "utf8"));
  assert.equal(verdict(recorded, await current()), null);
});

test("what counts as a source, and that a change needs a new VERSION", async (t) => {
  const files = await sourceFiles();
  for (const name of [
    "cloudflare.config.ts",
    "core.mjs",
    "emotes.json",
    "src/worker.mjs",
  ])
    assert.ok(files.includes(name), name);
  for (const name of [
    "wrangler.jsonc",
    "package.json",
    "README.md",
    "version-sources.json",
  ])
    assert.ok(!files.includes(name), name);
  assert.ok(!files.some((f) => f.startsWith("test")));

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pitch-version-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, "src"));
  await fs.writeFile(
    path.join(dir, "cloudflare.config.ts"),
    'const VERSION = "7";\n',
  );
  await fs.writeFile(path.join(dir, "src/worker.mjs"), "export default 1;\n");
  const before = await current(dir);
  assert.equal(before.version, "7");
  // a test or doc beside it changes nothing
  await fs.writeFile(path.join(dir, "README.md"), "notes");
  assert.equal(verdict(before, await current(dir)), null);
  // the code changes: refused under the same VERSION
  await fs.writeFile(path.join(dir, "src/worker.mjs"), "export default 2;\n");
  const changed = await current(dir);
  assert.match(verdict(before, changed), /bump VERSION/);
  // the bump alone does not move the sources' hash; the record then follows
  await fs.writeFile(
    path.join(dir, "cloudflare.config.ts"),
    'const VERSION = "8";\n',
  );
  const bumped = await current(dir);
  assert.equal(bumped.sources, changed.sources);
  assert.match(verdict(before, bumped), /run node tools\/pitch-version.mjs/);
  assert.equal(verdict(bumped, bumped), null);
});
