// Approximate runner seconds for the slow files. All others get one unit.
// Weights only influence placement. Discover the actual files on every run.
const seconds = {
  "tests/reel/scene.test.mjs": 140,
  "tests/reel/verify.test.mjs": 120,
  "tests/engine/king-line.test.mjs": 78,
  "tests/reel/check.test.mjs": 65,
  "tests/reel/sheet.test.mjs": 44,
  "tests/engine/pitch-frame.test.mjs": 44,
  "tests/engine/slices.test.mjs": 39,
  "tests/api/api.test.mjs": 25,
  "tests/game/share-client.test.mjs": 24,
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
