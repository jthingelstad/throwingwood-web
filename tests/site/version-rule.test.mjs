// The version rule (tools/version-rule.mjs) and the rebump helper (tools/bump.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { compareVersions, judge } from "../../tools/version-rule.mjs";
import {
  chicagoDay,
  nextPatch,
  rebump,
  shippedEngine,
} from "../../tools/bump.mjs";

test("versions compare by number, not by text", () => {
  assert.ok(compareVersions("3.2.10", "3.2.9") > 0);
  assert.equal(compareVersions("3.2.9", "3.2.9"), 0);
  assert.ok(compareVersions("3.3.0", "3.2.40") > 0);
  assert.throws(() => compareVersions("3.2", "3.2.0"));
});

test("a change a player gets must bump above the base", () => {
  const files = ["src/main.js", "tests/game/x.test.mjs"];
  assert.equal(judge({ files, base: "3.2.37", head: "3.2.37" }).ok, false);
  assert.equal(judge({ files, base: "3.2.37", head: "3.2.38" }).ok, true);
  // a rebase that left the version under main's
  assert.equal(judge({ files, base: "3.2.38", head: "3.2.37" }).ok, false);
  for (const f of [
    "public/game.css",
    "content/x.md",
    "vendor/engine.json",
    "backend/api/handler.mjs",
  ])
    assert.equal(
      judge({ files: [f], base: "3.2.37", head: "3.2.37" }).ok,
      false,
      f,
    );
});

test("docs, tests, tooling, infra and the pitch server need no bump", () => {
  for (const files of [
    ["docs/CLIENT.md"],
    ["tests/game/x.test.mjs", "contract/words.json"],
    ["tools/check.mjs", ".github/workflows/check.yml"],
    ["infra/pitches.json"],
    ["backend/pitch-server/core.mjs"],
    ["backend/api/API.md"],
  ]) {
    const r = judge({ files, base: "3.2.37", head: "3.2.37" });
    assert.equal(r.ok, true, files.join());
    assert.equal(r.needed, false, files.join());
  }
});

// what a content-only emote pull request touches (tools/catalog-release.mjs catalogInput)
const EMOTES = [
  "art/emotes/source/roster.json",
  "backend/api/emotes.json",
  "backend/pitch-server/cloudflare.config.ts",
  "backend/pitch-server/emotes.json",
  "backend/pitch-server/version-sources.json",
  "public/art/emotes/catalog.json",
  "public/art/emotes/sound-index.json",
  "public/art/emotes/stills/safe.731e6debcfbf.png",
];
const BADGES = [
  "src/badges/badges-over.json",
  "src/ui/art-list.json",
  "tools/art/art.json",
  "public/badges.json",
  "public/art/manifest.json",
];

test("a catalog-only change needs no bump, with its docs and tests", () => {
  for (const files of [
    EMOTES,
    BADGES,
    [...EMOTES, ...BADGES],
    [...EMOTES, "docs/EMOTES.md", "tests/api/emotes.test.mjs"],
    [...EMOTES, "contract/api-exchanges.json"],
  ]) {
    const r = judge({ files, base: "3.2.55", head: "3.2.55" });
    assert.equal(r.ok, true, files.join());
    assert.equal(r.needed, false, files.join());
    assert.match(r.message, /catalog-only/);
  }
});

test("anything beyond the catalog's own files still needs the bump", () => {
  for (const extra of [
    "src/ui/emotes.js",
    "src/styles/game/look.css",
    "src/site/changelog.json",
    "src/badges/served.js",
    "public/game.css",
    "public/art/emotes/button.png",
    "public/art/badges/winner-club-128.png", // its checksum is in the installed worker
    "backend/api/handler.mjs",
    "vendor/engine.json",
    "content/x.md",
    "tools/build.mjs", // a full deploy, with the catalog's files in it
    "package-lock.json",
  ]) {
    const files = [...EMOTES, extra];
    const same = judge({ files, base: "3.2.55", head: "3.2.55" });
    assert.equal(same.ok, false, extra);
    assert.equal(same.needed, true, extra);
    assert.equal(judge({ files, base: "3.2.55", head: "3.2.56" }).ok, true);
  }
  // and a branch behind main's version is still told to rebase
  assert.equal(
    judge({ files: EMOTES, base: "3.2.56", head: "3.2.55" }).ok,
    false,
  );
});

test("a commit's No-Version-Bump trailer excuses a change a player does not see", () => {
  const r = judge({
    files: ["src/net/social.js"],
    base: "3.2.37",
    head: "3.2.37",
    reasons: ["behind a switch that is off"],
  });
  assert.equal(r.ok, true);
  assert.match(r.message, /behind a switch/);
});

test("rebump puts the branch's own entry on top with the next version", () => {
  const base = [
    { part: "web", version: "3.2.38", date: "2026-12-21", notes: ["main's"] },
    { part: "web", version: "3.2.37", date: "2026-12-20", notes: ["older"] },
  ];
  const current = [
    { part: "web", version: "3.2.38", date: "2026-12-20", notes: ["mine"] },
    ...base,
  ];
  const next = rebump({
    current,
    base,
    version: nextPatch("3.2.38"),
    day: "2026-12-21",
    engine: "3.3.0",
  });
  assert.deepEqual(next[0], {
    part: "web",
    version: "3.2.39",
    date: "2026-12-21",
    engine: "3.3.0",
    notes: ["mine"],
  });
  assert.deepEqual(next.slice(1), base);
  // a conflicted changelog takes the base's, with the notes given
  const fresh = rebump({
    current: null,
    base,
    version: "3.2.39",
    day: "2026-12-21",
    engine: "3.3.0",
    notes: ["given"],
  });
  assert.deepEqual(fresh[0].notes, ["given"]);
  assert.throws(() =>
    rebump({ current: null, base, version: "3.2.39", day: "x", engine: "y" }),
  );
});

test("rebump finds the branch's entry even when its notes repeat an older one", () => {
  const base = [
    { part: "web", version: "3.2.38", date: "2026-12-21", notes: ["Fixes."] },
    { part: "web", version: "3.2.37", date: "2026-12-20", notes: ["Fixes."] },
  ];
  const current = [
    { part: "web", version: "3.2.39", date: "2026-12-21", notes: ["Fixes."] },
    ...base,
  ];
  for (const notes of [undefined, ["Other words."]]) {
    const next = rebump({
      current,
      base,
      version: "3.2.39",
      day: "2026-12-21",
      engine: "3.3.0",
      notes,
    });
    assert.equal(next.filter((e) => e.version === "3.2.39").length, 1);
    assert.deepEqual(next.slice(1), base);
    assert.deepEqual(next[0].notes, notes ?? ["Fixes."]);
  }
});

test("today is the day in US Central", () => {
  assert.equal(chicagoDay(new Date("2026-12-22T03:00:00Z")), "2026-12-21");
});

test("CI checks the rule on every pull request", () => {
  const ci = fs.readFileSync(".github/workflows/check.yml", "utf8");
  assert.match(ci, /node tools\/version-rule\.mjs HEAD\^1 HEAD\^2/);
});

test("a 4.x web's entry names the staged engine, an older one's the pinned", () => {
  const pins = { tag: "v3.3.4", staged: { tag: "v4.1.3" } };
  assert.equal(shippedEngine(pins, "4.0.1"), "4.1.3");
  assert.equal(shippedEngine(pins, "3.3.5"), "3.3.4");
});
