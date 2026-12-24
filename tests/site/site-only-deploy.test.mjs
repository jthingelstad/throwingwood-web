// KUBB_SITE_ONLY (tools/delivery-plan.mjs deployConfig): pages put up by hand, the live
// api left alone. Off, and in the deploy job whatever is set, a deploy is as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { deployConfig } from "../../tools/delivery-plan.mjs";

const live = JSON.parse(await fs.readFile("infra/deployment.json", "utf8"));

test("the deploy job uses infra/deployment.json as it is, whatever is set", () => {
  assert.equal(live.pitchesStack, true);
  for (const env of [{}, { KUBB_SITE_ONLY: "true" }])
    assert.equal(deployConfig(live, { ci: true, env }), live);
});

test("so does a deploy by hand, unless it says exactly true", () => {
  for (const value of [undefined, "", "false", "1", "TRUE"])
    assert.equal(
      deployConfig(live, { ci: false, env: { KUBB_SITE_ONLY: value } }),
      live,
    );
});

test("pages only: the api's switch is off and nothing else changes", () => {
  const before = structuredClone(live);
  assert.deepEqual(
    deployConfig(live, { ci: false, env: { KUBB_SITE_ONLY: "true" } }),
    { ...live, pitchesStack: false },
  );
  assert.deepEqual(live, before);
});

test("every api step of a deploy waits on that switch", async () => {
  const source = await fs.readFile("tools/deploy.mjs", "utf8");
  assert.match(source, /const apiFunctions = config\.pitchesStack\s+\?/);
  assert.match(source, /const apiBundle = apiFunctions\.length \?/);
  assert.match(source, /const webBundle =\s+config\.pitchesStack &&/);
  assert.match(source, /if \(apiFunctions\.length\) \{/);
  assert.match(source, /if \(webBundle\) \{/);
  assert.match(source, /if \(answering\) \{/);
  // the only calls that change an api are inside those steps
  assert.equal(source.match(/new UpdateFunctionCodeCommand\(/g).length, 1);
  assert.equal(source.match(/await deployWebApi\(/g).length, 1);
});
