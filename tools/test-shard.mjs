// Each slow file's seconds on GitHub's runner, as the job's log ends with them ("file
// seconds", tools/test-times.mjs; the mean of two runs, 2026-12-24). All others get one unit. A file
// near a whole shard's time is split, since no dealing can shorten it.
// Weights only influence placement. Discover the actual files on every run.
const seconds = {
  "tests/reel/check.test.mjs": 80,
  "tests/reel/check-names.test.mjs": 55,
  "tests/reel/sections.test.mjs": 123,
  "tests/reel/verify.test.mjs": 114,
  "tests/reel/mode-verify-race.test.mjs": 99,
  "tests/reel/senders.test.mjs": 88,
  "tests/reel/mode-verify-race-pitch.test.mjs": 80,
  "tests/reel/sheet.test.mjs": 73,
  "tests/reel/scene.test.mjs": 73,
  "tests/net/share-client.test.mjs": 70,
  "tests/engine/king-line.test.mjs": 61,
  "tests/reel/mode-verify-home.test.mjs": 51,
  "tests/reel/engines.test.mjs": 49,
  "tests/net/badges.test.mjs": 41,
  "tests/engine/fixtures.test.mjs": 38,
  "tests/engine/pitch-frame.test.mjs": 37,
  "tests/engine/slices.test.mjs": 33,
  "tests/reel/badges.test.mjs": 27,
  "tests/game/lift.test.mjs": 26,
  "tests/engine/engine.test.mjs": 26,
  "tests/engine/vendor.test.mjs": 18,
  "tests/modes/lanes.test.mjs": 17,
  "tests/contract/baseball-hand.test.mjs": 15,
  "tests/net/record.test.mjs": 14,
  "tests/reel/mode-verify.test.mjs": 11,
  "tests/net/error-detail.test.mjs": 10,
  "tests/api/api.test.mjs": 9,
  "tests/modes/mode-host.test.mjs": 8,
  "tests/net/engines-replay.test.mjs": 7,
  "tests/net/pitch-client.test.mjs": 6,
  "tests/api/chips.test.mjs": 6,
  "tests/net/reports.test.mjs": 5,
  "tests/game/clock.test.mjs": 5,
  "tests/modes/kept-rules.test.mjs": 4,
  "tests/api/web-deploy.test.mjs": 3,
  "tests/ui/emote-shop.test.mjs": 2,
  "tests/net/blind-kept.test.mjs": 2,
  "tests/site/pieces.test.mjs": 2,
  "tests/site/throws.test.mjs": 2,
  "tests/net/pitch-shuffle.test.mjs": 2,
  "tests/game/timed.test.mjs": 2,
  "tests/net/trust.test.mjs": 2,
  "tests/modes/speed-rivals.test.mjs": 2,
  "tests/game/timed-power.test.mjs": 2,
  "tests/api/badges.test.mjs": 2,
  "tests/engine/neighbours.test.mjs": 2,
  "tests/pitch-server/names.test.mjs": 2,
  "tests/ui/tag-page.test.mjs": 2,
  "tests/ui/gift.test.mjs": 2,
  "tests/render/scenes-0.15.test.mjs": 2,
  "tests/site/reels.test.mjs": 2,
  "tests/game/drive.test.mjs": 2,
  // the browser files (--part=browser-all), measured locally 2026-12-21: their tests'
  // seconds and about 8 for the build and page each file starts with
  "tests/game/client.test.mjs": 280,
  "tests/game/computer-seats-client.test.mjs": 233,
  "tests/game/multiplayer.test.mjs": 123,
  "tests/game/staged-hand-client.test.mjs": 105,
  "tests/game/shared-modes-client.test.mjs": 65,
  "tests/game/candidate-recovery-client.test.mjs": 25,
  "tests/game/finding-client.test.mjs": 52,
  "tests/game/resign-client.test.mjs": 49,
  "tests/game/observer.test.mjs": 48,
  "tests/game/held-end-client.test.mjs": 44,
  "tests/game/home-client.test.mjs": 37,
  "tests/game/togo-replay.test.mjs": 35,
  "tests/game/scenes-client.test.mjs": 35,
  "tests/game/accounts-client.test.mjs": 33,
  "tests/game/badges-client.test.mjs": 31,
  "tests/game/watch-catch-up.test.mjs": 29,
  "tests/game/plan-client.test.mjs": 29,
  "tests/game/neighbours-client.test.mjs": 29,
  "tests/game/trust-pitch.test.mjs": 28,
  "tests/game/feedback-client.test.mjs": 27,
  "tests/game/togo-pitch.test.mjs": 27,
  "tests/game/emotes-client.test.mjs": 24,
  "tests/game/room-engines.test.mjs": 22,
  "tests/game/offline-client.test.mjs": 21,
  "tests/game/browser-smoke.test.mjs": 21,
  "tests/game/controllers-client.test.mjs": 21,
  "tests/game/nudge-client.test.mjs": 21,
  "tests/game/slices-client.test.mjs": 20,
  "tests/game/pitch-e2e.test.mjs": 20,
  "tests/game/stand-client.test.mjs": 19,
  "tests/game/tray-slide-client.test.mjs": 18,
  "tests/game/king-line-client.test.mjs": 18,
  "tests/game/pitch-view-client.test.mjs": 18,
};
// A browser file not named above: its build and page and a few tests.
export const BROWSER_DEFAULT = 12;

// The slow files first, then the rest: node --test plays its files by name whatever order
// it is given, so a slow one late in the alphabet would run on alone at the end.
export const slowFirst = (files) => {
  const slow = (f) => (seconds[f.replaceAll("\\", "/")] ?? 0) >= 20;
  return [files.filter(slow), files.filter((f) => !slow(f))].filter(
    (some) => some.length,
  );
};

export function testShard(files, spec, fallback = 1, times = seconds) {
  const [index, count] = spec.split("/").map(Number);
  if (
    !Number.isInteger(index) ||
    !Number.isInteger(count) ||
    index < 1 ||
    index > count ||
    count > 256
  )
    throw new Error("Invalid shard " + spec);
  const bins = Array.from({ length: count }, () => ({ seconds: 0, files: [] }));
  const weight = (name) => times[name.replaceAll("\\", "/")] ?? fallback;
  for (const name of [...files].sort().sort((a, b) => weight(b) - weight(a))) {
    const next = bins.reduce((a, b) => (a.seconds <= b.seconds ? a : b));
    next.files.push(name);
    next.seconds += weight(name);
  }
  return bins[index - 1].files;
}
