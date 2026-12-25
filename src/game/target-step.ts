// As on the TV, step across the picture, including from an unsnapped
// ground point. Leave snapping and the limits of the pitch to setTarget.
export function stepTarget(
  {
    items,
    aim,
    kingShot,
    screenOf,
  }: { items?: any; aim?: any; kingShot?: any; screenOf?: any },
  step: number,
) {
  const m = aim.marker;
  if (!m) return null;
  const x = screenOf(m)?.x;
  if (x == null) return null;
  if (aim.projectile === "kubb") {
    const across = screenOf({ x: m.x + 1, y: m.y });
    return [m.x + (across?.x < x ? -1 : 1) * 0.5 * step, m.y, false];
  }
  const targets = items
    .filter(
      (it: Record<string, any>) =>
        it.kind === (kingShot ? "king" : "kubb") &&
        it.y > Math.max(0.5, aim.forwardY ?? 0) &&
        !it.toppled &&
        1 - 2 * ((it.qx ?? 0) ** 2 + (it.qy ?? 0) ** 2) > 0.9,
    )
    .map((it: { kind: string; x: number; y: number }) => ({
      ...it,
      screen: screenOf(it)?.x,
      dist: Math.hypot(it.x - m.x, it.y - m.y),
    }))
    .filter((it: Record<string, any>) => it.screen != null)
    .sort(
      (a: Record<string, any>, b: Record<string, any>) => a.screen - b.screen,
    );
  const n = targets.length;
  if (!n) return null;
  const near = targets.reduce(
    (a: Record<string, any>, b: Record<string, any>) =>
      a.dist < b.dist ? a : b,
  );
  const next =
    near.dist < 0.3
      ? targets[(targets.indexOf(near) + step + n) % n]
      : step > 0
        ? (targets.find((t: Record<string, any>) => t.screen > x) ?? targets[0])
        : (targets.findLast((t: Record<string, any>) => t.screen < x) ??
          targets.at(-1));
  return [next.x, next.y, true];
}
