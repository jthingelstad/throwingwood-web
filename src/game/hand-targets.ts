// Larger targets for the hand's trial (render/throw-hand.ts), in practice only: the marks
// drawn `size` times as wide and a tap brought in toward the middle by the same measure, so
// a tap at the drawn mark's edge is the throw a tap at the real one's edge makes. The engine
// and its bands are unchanged. A band already wide (a near throw) grows no wider than `most`.
export const TARGET_SIZES = [1, 1.5, 2];
export const targetTune = { power: 14, release: 28 };

const known = (v: any) => (TARGET_SIZES.includes(v) ? v : null);
export const loadTargets = (prefs: Record<string, any>) =>
  known(prefs.get("throwTargets", null)) ?? 1.5;
export const nextOf = (list: any[], v: any) =>
  list[(list.indexOf(v) + 1) % list.length];

// How many times as wide a band is drawn.
const grow = (lo: number, hi: number, size: number, most: number) => {
  const w = hi - lo;
  return w > 0 ? Math.max(1, Math.min(size, most / w)) : 1;
};
const wide = (lo: number, hi: number, by: number) => {
  const mid = (lo + hi) / 2;
  return [mid + (lo - mid) * by, mid + (hi - mid) * by];
};
const near = (v: number, lo: number, hi: number, by: number) => {
  const mid = (lo + hi) / 2;
  return mid + (v - mid) / by;
};

// The bands ({ powerLo, powerHi, releaseLo, releaseHi }) as they are drawn.
export function widerBands(b: Record<string, any>, size: number) {
  const out: Record<string, any> = {};
  const t = targetTune;
  if (b?.powerLo != null)
    [out.powerLo, out.powerHi] = wide(
      b.powerLo,
      b.powerHi,
      grow(b.powerLo, b.powerHi, size, t.power),
    );
  if (b?.releaseLo != null)
    [out.releaseLo, out.releaseHi] = wide(
      b.releaseLo,
      b.releaseHi,
      grow(b.releaseLo, b.releaseHi, size, t.release),
    );
  return out;
}

// The throw { back, stop } the taps make against the real bands `b`.
export function nearerTaps(
  { back, stop }: { back?: any; stop?: any },
  b: Record<string, any>,
  size: number,
) {
  const t = targetTune;
  return {
    back:
      b?.powerLo == null
        ? back
        : near(
            back,
            b.powerLo,
            b.powerHi,
            grow(b.powerLo, b.powerHi, size, t.power),
          ),
    stop:
      b?.releaseLo == null
        ? stop
        : near(
            stop,
            b.releaseLo,
            b.releaseHi,
            grow(b.releaseLo, b.releaseHi, size, t.release),
          ),
  };
}
