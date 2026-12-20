// Approximate runner seconds for the slow files. All others get one unit.
// Weights only influence placement. Discover the actual files on every run.
const seconds = {
  "tests/reel/check.test.mjs": 89,
  "tests/reel/verify.test.mjs": 67,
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
};

export function testShard(files, spec) {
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
  const weight = (name) => seconds[name.replaceAll("\\", "/")] ?? 1;
  for (const name of [...files].sort().sort((a, b) => weight(b) - weight(a))) {
    const next = bins.reduce((a, b) => (a.seconds <= b.seconds ? a : b));
    next.files.push(name);
    next.seconds += weight(name);
  }
  return bins[index - 1].files;
}
