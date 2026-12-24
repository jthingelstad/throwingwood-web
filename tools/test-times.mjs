// A second reporter for node --test (tools/check.mjs): after the tests, each file's
// seconds, slowest first, and how many tests it ran. tools/test-shard.mjs is balanced by
// these numbers, taken from a run on GitHub's runners.
export default async function* times(source) {
  const files = [];
  for await (const { type, data } of source)
    if (type === "test:summary" && data.file)
      files.push([data.duration_ms / 1000, data.counts.tests, data.file]);
  if (!files.length) return;
  yield "\nfile seconds (tests):\n";
  for (const [seconds, tests, file] of files.sort((a, b) => b[0] - a[0]))
    yield `file ${seconds.toFixed(1)} (${tests}) ${file.slice(file.lastIndexOf("/tests/") + 1)}\n`;
}
