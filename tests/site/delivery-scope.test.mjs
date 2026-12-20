import { test } from "node:test";
import assert from "node:assert/strict";
import { scope, plan } from "../../tools/delivery-scope.mjs";
import { testShard } from "../../tools/test-shard.mjs";
import { publish } from "../../tools/publish-pitch.mjs";
test("delivery scopes and recovery", () => {
  assert.equal(scope(["docs/notes.md"]), "none");
  assert.equal(
    scope(["backend/api/API.md", "contract/platforms.json"]),
    "none",
  );
  assert.equal(scope(["content/marketing.md"]), "full");
  assert.equal(
    scope(["backend/api/social.mjs", "tests/api/s.test.mjs"]),
    "api",
  );
  assert.equal(scope(["backend/api/a.mjs", "src/main.js"]), "full");
  const sha = "a".repeat(40),
    before = "b".repeat(40);
  const prior = {
    event: "push",
    id: 42,
    head_sha: before,
    conclusion: "success",
  };
  const step = { name: "Delivery confirmed", conclusion: "success" };
  const opts = {
    sha,
    event: "push",
    before,
    api: (p) =>
      p.startsWith("git/")
        ? { object: { sha } }
        : p.includes("jobs")
          ? { jobs: [{ name: "Deploy", conclusion: "success", steps: [step] }] }
          : { workflow_runs: [{ event: "push", head_sha: sha }, prior] },
    diff: () => ["README.md"],
  };
  assert.equal(plan(opts), "none");
  assert.equal(plan({ ...opts, sha: before }), "superseded");
  assert.equal(plan({ ...opts, event: "workflow_dispatch" }), "full");
  assert.equal(
    plan({
      ...opts,
      diff: () => {
        throw Error();
      },
    }),
    "full",
  );
  prior.conclusion = "failure";
  assert.equal(plan(opts), "full");
  prior.conclusion = "success";
  step.conclusion = "skipped";
  assert.equal(plan(opts), "full");
});
test("shards cover new and timed files once regardless of input order", () => {
  const files = [
    "unknown",
    "tests/reel/scene.test.mjs",
    "tests/reel/verify.test.mjs",
    ...Array.from({ length: 100 }, (_, n) => "test" + n),
  ];
  const shards = [1, 2, 3, 4].map((n) =>
    testShard(n % 2 ? files : [...files].reverse(), n + "/4"),
  );
  assert.deepEqual(shards.flat().sort(), [...files].sort());
  assert.ok(
    shards.every((s) => s.filter((f) => f.startsWith("tests/")).length <= 1),
  );
  assert.throws(() => testShard(files, "5/4"));
});
test("both endpoints must converge and a failed installer is never green", async () => {
  for (const mode of ["good", "partial", "failed"]) {
    let saved;
    const receipt = await publish({
      commit: "sample",
      version: "5",
      install() {
        if (mode === "failed") throw Error();
      },
      health: async (url) =>
        new Response(
          mode === "partial" && url.includes("://pitch.") ? "ok 4" : "ok 5",
        ),
      save: (value) => {
        saved = structuredClone(value);
      },
      pause: async () => {},
    });
    assert.equal(receipt.passed, mode === "good");
    assert.equal(Object.keys(receipt.health).length, 2);
    assert.deepEqual(saved, receipt);
  }
});

test("content publication leaves the client, pages and release markers alone", async () => {
  assert.equal(scope(["public/art/badges/winner-club-128.png"]), "full");
  const { media, lists, compatible, checkPitch } =
    await import("../../tools/catalog-release.mjs");
  assert.equal(
    scope([
      "backend/api/emotes.json",
      "backend/pitch-server/emotes.json",
      "public/art/emotes/catalog.json",
      "public/art/emotes/sound-index.json",
      "public/art/emotes/stills/next.000000000000.png",
    ]),
    "catalog",
  );
  assert.equal(
    scope([
      "src/badges/badges-over.json",
      "tools/art/art.json",
      "docs/art/contact-sheet.png",
      "public/art/badges/next-one-256.png",
      "src/ui/art-list.json",
      "public/art/manifest.json",
    ]),
    "catalog",
  );
  assert.equal(scope(["src/badges/badges-over.json", "src/main.js"]), "full");
  assert.equal(
    scope(["src/badges/badges-over.json", "src/site/versions.mjs"]),
    "full",
  );
  for (const k of [
    "sw.js",
    "docs/art/contact-sheet.png",
    "versions.json",
    "version.json",
    "index.html",
    "assets/main.js",
    "revision.json",
  ])
    assert(!media(k) && !lists.includes(k));
  const previous = { emotes: [{ id: "old", n: 1, defaultAvailable: true }] };
  compatible(previous, { emotes: [...previous.emotes, { id: "new", n: 2 }] });
  assert.throws(() =>
    compatible(previous, {
      emotes: [{ id: "old", n: 2, defaultAvailable: true }],
    }),
  );
  const expected = { emotes: { old: 1, new: 2 }, free: ["old"] };
  const bytes = Buffer.from(JSON.stringify(expected));
  await checkPitch(bytes, async () => Response.json(expected));
  let i = 0;
  await assert.rejects(
    checkPitch(bytes, async () =>
      ++i === 1 ? Response.json(expected) : new Response("ok 43"),
    ),
    /pitch server/,
  );
  assert.equal(i, 2);
});
