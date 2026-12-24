// The browser files are named, not skipped: tools/browser-tests.mjs picks them by their
// Playwright import, the pull request's smoke is a subset of them, the quarantine names
// only real browser files with a reason, and the CI jobs call the parts that play them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  NO_BROWSER,
  QUARANTINE,
  SMOKE,
  SMOKE_LOBBY,
  isBrowserTest,
  smokeFiles,
} from "../../tools/browser-tests.mjs";
import { testShard } from "../../tools/test-shard.mjs";

const all = fs
  .readdirSync("tests", { recursive: true })
  .filter((f) => f.endsWith(".test.mjs"))
  .map((f) => path.join("tests", f).replaceAll("\\", "/"))
  .sort();
const browser = all.filter(isBrowserTest);

test("every file that skips without Chromium is a browser file", () => {
  for (const file of all) {
    if (file === "tests/site/browser-tests.test.mjs") continue; // quotes the notice
    const text = fs.readFileSync(file, "utf8");
    if (/chromium\.executablePath\(\)/.test(text) || NO_BROWSER.test(text))
      assert.ok(
        browser.includes(file),
        `${file} is not picked as a browser file`,
      );
  }
  // a file that only borrows browser.mjs's address checks is not one
  assert.ok(!browser.includes("tests/game/local-only.test.mjs"));
  assert.ok(browser.length > 40, `${browser.length} browser files`);
});

test("the smoke and the quarantine name browser files", () => {
  for (const file of [...SMOKE, SMOKE_LOBBY])
    assert.ok(browser.includes(file), `${file} is not a browser file`);
  for (const [file, reason] of Object.entries(QUARANTINE)) {
    assert.ok(browser.includes(file), `${file} is not a browser file`);
    assert.match(reason, /\d{4}-\d{2}-\d{2}/, `${file}: a reason with a date`);
  }
});

test("the shards of browser-all play every browser file once", () => {
  const dealt = [1, 2, 3, 4].flatMap((i) => testShard(browser, `${i}/4`));
  assert.deepEqual([...dealt].sort(), browser);
});

test("the smoke's two shards play its files and the lobby's once", () => {
  assert.deepEqual(
    [1, 2].flatMap((i) => smokeFiles(`${i}/2`)).sort(),
    [...SMOKE, SMOKE_LOBBY].sort(),
  );
});

test("the notice a browser file prints is the one a browser part fails on", () => {
  for (const line of [
    "# tests/game/a.test.mjs SKIPPED: no Playwright Chromium (npx playwright install chromium)",
    "# tests/game/b.test.mjs SKIPPED, no Playwright Chromium",
  ])
    assert.match(line, NO_BROWSER);
});

test("CI plays the smoke on a pull request and the whole suite on main", () => {
  const check = fs.readFileSync(".github/workflows/check.yml", "utf8");
  assert.match(check, /--part=browser --shard=\$\{\{ matrix\.shard \}\}\/2\n/);
  assert.match(check, /shard: \[1, 2\]\n/);
  assert.match(check, /--part=tests --shard=\$\{\{ matrix\.shard \}\}\/5\n/);
  assert.match(check, /shard: \[1, 2, 3, 4, 5\]\n/);
  const suite = fs.readFileSync(".github/workflows/browser.yml", "utf8");
  // eight shards, one file at a time (two side by side missed their waits, #603)
  assert.match(
    suite,
    /--part=browser-all --shard=\$\{\{ matrix\.shard \}\}\/8 --concurrency=1/,
  );
  assert.match(suite, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  assert.match(suite, /branches: \[main\]/);
  assert.match(suite, /schedule:/);
  assert.match(suite, /playwright install/);
  assert.doesNotMatch(suite, /pull_request/);
  // a push cancels only an older push's run, never the nightly or one by hand
  assert.match(suite, /group: kubb-browser-suite-.*github\.event_name/);
  assert.match(
    suite,
    /cancel-in-progress: \$\{\{ github\.event_name == 'push' \}\}/,
  );
  // the next release's branch, once a night, started by main's nightly
  assert.match(suite, /next:\n    if: github\.event_name == 'schedule'/);
  assert.match(suite, /gh workflow run browser\.yml --ref "\$BRANCH"/);
});
