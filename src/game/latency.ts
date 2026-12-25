import { sweepFor } from "./timed.ts";

// CouchThrow.swift LatencyCheck, in milliseconds on performance.now's clock.
const sweep = sweepFor("standard") / 1000;
const passes = 8,
  travel = 240 / sweep,
  period = travel + 900;
const median = (values: number[]) => {
  const a = [...values].sort((a, b) => a - b);
  return (a[2] + a[3]) / 2;
};

export function latencyResult(clicks: number[]) {
  if (clicks.length < 6) return null;
  const used = clicks.slice(-6);
  const mid = median(used);
  return {
    correction: Math.max(0, Math.min(250, mid)),
    wide: median(used.map((n: number) => Math.abs(n - mid))) > 15,
  };
}

export function latencyCheck(start: number) {
  const marks = Array.from(
    { length: passes },
    (_, i) => start + 1000 + 120 / sweep + i * period,
  );
  const offsets = new Map<any, any>();
  return {
    click(t: number) {
      const mark = marks.find((m) => Math.abs(t - m) <= 400);
      if (mark === undefined || offsets.has(mark)) return false;
      offsets.set(mark, t - mark);
      return true;
    },
    at(t: number) {
      const pass = Math.floor((t - start - 1000) / period);
      const elapsed = t - marks[pass];
      return {
        pass: Math.max(0, Math.min(passes - 1, pass)),
        arm: Math.abs(elapsed) <= travel / 2 ? 60 + elapsed * sweep : null,
        clicks: offsets.size,
        done: t > marks.at(-1)! + 400,
      };
    },
    result: () => latencyResult([...offsets.values()]),
  };
}
