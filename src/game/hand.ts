import type { Stroke } from "./types.ts";
import { HAND_EN, localize } from "./messages.ts";
export { HAND_EN };

export function handWords(translations: any = {}) {
  return (key: string) =>
    translations[key] ?? (HAND_EN as Record<string, string>)[key];
}
export const say = (key: string) =>
  Object.hasOwn(HAND_EN, key) ? localize("timedHand." + key) : undefined;

export function lessonHref(id: string | null) {
  return id
    ? "/practice/?variant=" + encodeURIComponent(id)
    : "/practice/?lesson=hand";
}

// Preserve the attempted line only as long as it describes this same shot.
export function handLine(aim: Record<string, any>) {
  const { marker: m, thrower: p } = aim;
  if (!m || !p || m.shown === false) return null;
  return {
    key: [aim.projectile, m.on, m.x, m.y, p.x, p.y].join("/"),
    to: m,
  };
}

export function correction(
  line: Record<string, any>,
  result: Record<string, any>,
) {
  const v = result?.verdicts;
  if (!v || result.down || result.togo || result.legal === false) return null;
  if (line?.to.blocker && result.hit === line.to.blocker.id) return "blocked";
  if (!line?.to.on || result.hit) return null;
  if (v.powerV === 0) {
    if (v.releaseV < 0 && v.sideV > 0) return "right";
    if (v.releaseV > 0 && v.sideV < 0) return "left";
    if (v.releaseV === 0) return "aimAgain";
  } else if (v.releaseV === 0) {
    if (v.powerV < 0) return "short";
    if (v.powerV > 0) return "long";
  }
  return null;
}

export function handCue(game: Record<string, any>, now: number) {
  const { timedSwing: stroke, timedLast: last, lesson } = game;
  if (stroke) {
    const back = stroke.phase === "descent";
    if (stroke.guide) {
      const ready = atMark(stroke, now);
      return back
        ? ready
          ? "set"
          : "waitWhite"
        : ready
          ? "letGo"
          : "waitGold";
    }
    return game.activeThrowLevel === "hard" ? null : back ? "white" : "gold";
  }
  if (last?.letDown && now - last.at / 1000 < 3) {
    return (
      {
        power: "missedPower",
        release: "missedRelease",
        start: "start",
        soon: "soon",
      } as Record<string, string>
    )[last.miss];
  }
  if (lesson === "guided") return "ready";
  if (game.activeThrowLevel === "hard") return null;
  if (game.comparison?.hint) return game.comparison.hint;
  if (lesson === "field") return "moving";
  if (game.mode === "practice" && !last) return "aim";
  return null;
}

export function atMark(stroke: Stroke, t: number) {
  return stroke.phase === "descent"
    ? t >= stroke.t0 + stroke.guide.back / stroke.descent!
    : t >= stroke.swingAt! + (stroke.back + stroke.guide.stop) / stroke.sweep;
}
