import { test } from "node:test";
import assert from "node:assert/strict";
import { scope, plan } from "../../tools/delivery-scope.mjs";
import { slowFirst, testShard } from "../../tools/test-shard.mjs";
import {
  codeOnly,
  keepBindings,
  publish,
  rotation,
  withoutKeys,
} from "../../tools/publish-pitch.mjs";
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
  // the slow ones play first, and every file still plays
  const [slow, rest] = slowFirst(files);
  assert.ok(slow.includes("tests/reel/verify.test.mjs"));
  assert.ok(rest.includes("unknown"));
  assert.deepEqual([...slow, ...rest].sort(), [...files].sort());
  assert.deepEqual(slowFirst(["unknown"]), [["unknown"]]);
});
test("both endpoints must converge and a failed installer is never green", async () => {
  for (const mode of ["good", "partial", "failed", "stale-commit"]) {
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
          {
            headers: {
              "x-pitch-commit":
                mode === "stale-commit" && url.includes("://pitch.")
                  ? "older"
                  : "sample",
            },
          },
        ),
      save: (value) => {
        saved = structuredClone(value);
      },
      pause: async () => {},
    });
    assert.equal(receipt.passed, mode === "good");
    assert.equal(Object.keys(receipt.health).length, 2);
    assert.equal(Object.keys(receipt.commits).length, 2);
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

test("preserving Worker bindings requires an explicit production option", () => {
  assert.equal(keepBindings(["production"]), false);
  assert.equal(keepBindings(["production", "--keep-bindings"]), true);
  for (const args of [
    [],
    ["pitch"],
    ["production", "--keep"],
    ["production", "--keep-bindings", "oops"],
  ])
    assert.throws(() => keepBindings(args));
});

function fakeCloudflare(change = () => {}) {
  const deployments = [];
  const commands = [];
  const run = (...args) => {
    commands.push(args);
    if (args[0] === "deploy") {
      deployments.push(args[2]);
      return;
    }
    const [, resource, , flag, name, modeFlag, mode] = args;
    assert.equal(flag, "--worker");
    assert.equal(modeFlag, "--mode");
    assert.equal(
      name,
      mode === "production" ? "throwingwood-pitches" : "pitch",
    );
    const created_on = "2026-12-11T00:00:00Z";
    const id = deployments.includes(mode) ? "next" : "previous";
    const data = {
      secrets: (mode === "production" ? ["PUSH_SECRET", "CARD_KEY"] : []).map(
        (name) => ({ name, type: "secret_text" }),
      ),
      versions: [
        { id, number: 2, created_on },
        { id: "old", number: 1, created_on: "2026-12-10T00:00:00Z" },
      ],
      deployments: {
        deployments: [
          { created_on, versions: [{ version_id: id, percentage: 100 }] },
        ],
      },
    };
    change(data, mode, id);
    return JSON.stringify(data[resource]);
  };
  return { ...codeOnly(run), run, deployments, commands };
}

test("code updates check both addresses before any deployment and preserve the signing keys", () => {
  const worker = fakeCloudflare();
  worker.install();
  assert.deepEqual(worker.commands.slice(6), [
    ["deploy", "--mode", "production"],
    ["deploy", "--mode", "pitch"],
  ]);
  assert.ok(worker.verify());
  for (const change of [
    (d, m) => {
      if (m === "production") d.secrets.pop();
    },
    (d, m) => {
      if (m === "production") d.secrets[0].type = "text";
    },
    (d, m) => {
      if (m === "pitch")
        d.secrets.push({ name: "DEV_KEY", type: "secret_text" });
    },
    (d) => {
      d.deployments.deployments[0].versions[0].version_id = "old";
    },
    (d) => {
      d.deployments.deployments[0].versions[0].percentage = 90;
    },
    (d) => {
      d.versions[1].created_on = d.versions[0].created_on;
    },
    (d) => {
      d.versions = [];
    },
  ]) {
    const blocked = fakeCloudflare(change);
    assert.throws(() => blocked.install());
    assert.deepEqual(blocked.deployments, []);
  }
});

test("green health cannot hide unchanged versions or lost bindings after a code update", async () => {
  for (const change of [
    (data, mode, id) => {
      if (id === "next" && mode === "production") data.secrets.pop();
    },
    (data, mode) => {
      if (mode === "pitch") {
        data.versions[0].id = "previous";
        data.deployments.deployments[0].versions[0].version_id = "previous";
      }
    },
  ]) {
    const worker = fakeCloudflare(change);
    const receipt = await publish({
      ...worker,
      commit: "sample",
      version: "5",
      health: async () =>
        new Response("ok 5", { headers: { "x-pitch-commit": "sample" } }),
      pause: async () => {},
      save: () => {},
    });
    assert.deepEqual(worker.deployments, ["production", "pitch"]);
    assert.equal(receipt.bindingsVerified, false);
    assert.equal(receipt.passed, false);
  }
});

// A rotated key (backend/pitch-server/README.md "Rotating a pitch server key"): deploy.sh run directly,
// never through asm-exec, with no signing key and no reference to one in its
// environment, so its own `take` reads them; PITCH_COMMIT and the rest pass through.
// The binding checks stand before and after it, as for a code update.
test("a rotation runs deploy.sh directly with the keys stripped, between the binding checks", async () => {
  const env = {
    PATH: "/usr/bin",
    AWS_PROFILE: "cloud-engineer",
    PITCH_COMMIT: "sample",
    CLOUDFLARE_API_TOKEN: "token",
    PUSH_SECRET:
      "{{resolve:secretsmanager:throwing-wood/push-secret-production}}",
    CARD_KEY: "a-local-card-key",
    DEV_KEY: "a-dev-key",
  };
  const worker = fakeCloudflare();
  const ran = [];
  const rotate = rotation(
    (...args) => {
      // the deploy is deploy.sh's, never cf's own from here
      assert.notEqual(args[0], "deploy");
      return worker.run(...args);
    },
    (file, args, options) => {
      ran.push({ file, args, cwd: options.cwd, env: options.env });
      // deploy.sh's two cf deploys, as the fake sees them
      worker.deployments.push("production", "pitch");
    },
    env,
  );
  const receipt = await publish({
    ...rotate,
    commit: "sample",
    version: "5",
    health: async () =>
      new Response("ok 5", { headers: { "x-pitch-commit": "sample" } }),
    pause: async () => {},
    save: () => {},
  });
  assert.deepEqual(ran, [
    {
      file: "sh",
      args: ["deploy.sh", "production"],
      cwd: "backend/pitch-server",
      env: {
        PATH: "/usr/bin",
        AWS_PROFILE: "cloud-engineer",
        PITCH_COMMIT: "sample",
        CLOUDFLARE_API_TOKEN: "token",
      },
    },
  ]);
  assert.deepEqual(withoutKeys(env), ran[0].env);
  assert.equal(receipt.bindingsVerified, true);
  assert.equal(receipt.passed, true);
  // the caller's environment is left as it was
  assert.equal(env.CARD_KEY, "a-local-card-key");
  // bindings that are not what they should be: deploy.sh never runs
  const blocked = fakeCloudflare((d, m) => {
    if (m === "production") d.secrets.pop();
  });
  const none = [];
  assert.throws(() =>
    rotation(blocked.run, (...a) => none.push(a), env).install(),
  );
  assert.deepEqual(none, []);
  // and no path left in the tool goes through asm-exec
  const source = await import("node:fs").then((fs) =>
    fs.readFileSync("tools/publish-pitch.mjs", "utf8"),
  );
  assert.doesNotMatch(source, /asm-exec|\{\{resolve:/);
});
