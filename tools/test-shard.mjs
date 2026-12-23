// Approximate runner seconds for the slow files. All others get one unit.
// Weights only influence placement. Discover the actual files on every run.
const seconds = {
  "tests/reel/check.test.mjs": 89,
  "tests/reel/verify.test.mjs": 67,
  "tests/reel/sections.test.mjs": 45,
  "tests/reel/mode-verify.test.mjs": 45,
  "tests/reel/scene.test.mjs": 66,
  "tests/net/share-client.test.mjs": 54,
  "tests/engine/king-line.test.mjs": 52,
  "tests/reel/sheet.test.mjs": 43,
  "tests/net/badges.test.mjs": 41,
  "tests/reel/badges.test.mjs": 41,
  "tests/engine/pitch-frame.test.mjs": 38,
  "tests/engine/slices.test.mjs": 30,
  "tests/engine/engine.test.mjs": 23,
  "tests/reel/engines.test.mjs": 23,
  "tests/game/lift.test.mjs": 20,
  "tests/engine/fixtures.test.mjs": 19,
  "tests/net/record.test.mjs": 15,
  "tests/net/error-detail.test.mjs": 7,
  "tests/engine/vendor.test.mjs": 7,
  "tests/net/engines-replay.test.mjs": 6,
  "tests/net/pitch-client.test.mjs": 5,
  "tests/api/api.test.mjs": 4,
  // the browser files (--part=browser-all), measured locally 2026-12-21: their tests'
  // seconds and about 8 for the build and page each file starts with
  "tests/game/client.test.mjs": 280,
  "tests/game/computer-seats-client.test.mjs": 233,
  "tests/game/multiplayer.test.mjs": 123,
  "tests/game/staged-hand-client.test.mjs": 65,
  "tests/game/shared-modes-client.test.mjs": 42,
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

export function testShard(files, spec, fallback = 1) {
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
  const weight = (name) => seconds[name.replaceAll("\\", "/")] ?? fallback;
  for (const name of [...files].sort().sort((a, b) => weight(b) - weight(a))) {
    const next = bins.reduce((a, b) => (a.seconds <= b.seconds ? a : b));
    next.files.push(name);
    next.seconds += weight(name);
  }
  return bins[index - 1].files;
}
