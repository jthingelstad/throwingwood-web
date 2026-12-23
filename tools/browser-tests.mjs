// Which test files need a real browser, and the short set a pull request plays.
//
// A browser test file imports Playwright (`from "playwright"`) and drives Chromium
// through tests/game/browser.mjs. Each one skips itself with a notice when Chromium
// is not installed, which is right on a laptop and wrong in CI: a CI job meant to
// play it must fail instead (tools/check.mjs reads the notice). So the browser files
// are named here once, by what they import:
//
//   --part=tests        every other file; the browser files are listed by name and left
//                       to the browser jobs, never skipped silently
//   --part=browser      SMOKE below, on every pull request (inside the 5-minute budget)
//   --part=browser-all  every browser file, sharded with --shard=<i>/<n>: the nightly
//                       and every push to main (.github/workflows/browser.yml)
import fs from "node:fs";

const IMPORTS_PLAYWRIGHT = /^\s*import\s[^;]*?\sfrom\s+["']playwright["']/m;

export function isBrowserTest(file) {
  return IMPORTS_PLAYWRIGHT.test(fs.readFileSync(file, "utf8"));
}

// The pull request's browser smoke: quick flows that catch a page that does not open.
// The full multiplayer matches and the rest play in browser-all.
export const SMOKE = [
  "tests/game/badges-client.test.mjs",
  "tests/game/home-client.test.mjs",
  "tests/game/controllers-client.test.mjs",
  "tests/game/browser-smoke.test.mjs",
  "tests/game/share-client.test.mjs",
  "tests/game/staged-hand-client.test.mjs",
  "tests/game/offline-client.test.mjs",
];
// and the lobby's tests from this file (--test-name-pattern=^the lobby:)
export const SMOKE_LOBBY = "tests/game/computer-seats-client.test.mjs";

// Files that are browser tests but are held out of browser-all, each with the reason
// and the date. Quarantine is for a test that fails for a reason outside the change
// that found it; fix it and take it off this list. Never delete a test to go green.
export const QUARANTINE = {};

// What a browser test prints when it skipped for want of Chromium.
export const NO_BROWSER = /SKIPPED[:,] no Playwright Chromium/;
