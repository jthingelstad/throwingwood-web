// The words contract (contract/README.md): contract/words.json must be what
// tools/contract.mjs makes from the web's modules today, so the Apple apps and Android test
// their words against the web's real ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONTRACT_FILE,
  contract,
  MANIFEST,
  manifest,
} from "../../tools/contract.mjs";

test("contract/words.json is the web's words (node tools/contract.mjs write)", () => {
  assert.equal(readFileSync(MANIFEST, "utf8"), manifest());
  assert.equal(readFileSync(CONTRACT_FILE, "utf8"), contract());
});
