// The release tag after a deploy (tools/release-tag.mjs): only a new version, above
// every tag there is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { releaseTag } from "../../tools/release-tag.mjs";

const tags = ["v1.0.0", "v3.2.17", "engine-x"];

test("a new version above every tag is tagged", () => {
  assert.deepEqual(releaseTag({ version: "3.2.38", tags }), {
    tag: "v3.2.38",
  });
  assert.deepEqual(releaseTag({ version: "3.3.0", tags }), { tag: "v3.3.0" });
});

test("a version already tagged is not tagged again", () => {
  const r = releaseTag({ version: "3.2.17", tags });
  assert.equal(r.tag, null);
  assert.match(r.why, /v3\.2\.17 exists/);
});

test("a version below the newest tag (a revert) is not tagged", () => {
  const r = releaseTag({ version: "3.2.16", tags });
  assert.equal(r.tag, null);
  assert.match(r.why, /v3\.2\.17 is not below 3\.2\.16/);
  // compared as numbers, not text
  assert.equal(
    releaseTag({ version: "3.10.0", tags: ["v3.9.0"] }).tag,
    "v3.10.0",
  );
});

test("a version that is not X.Y.Z is not tagged", () => {
  assert.equal(releaseTag({ version: "3.2.38-beta", tags }).tag, null);
});
