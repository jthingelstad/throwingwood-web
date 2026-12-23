// The private modes and their practice share a vocabulary. Keep complete
// sentences in the catalog so another language can reorder the words.
export const HAND_EN = {
  guided: "Guided throw",
  field: "Field · 4.25 m",
  skip: "Skip",
  again: "Guide me",
  throw: "THROW",
  power: "POWER",
  release: "RELEASE",
  ready: "Press THROW. Watch the tip.",
  moving: "This time the hand keeps moving.",
  aim: "Pick a target, then press THROW.",
  white: "Press POWER at the white stripes.",
  gold: "Press RELEASE at gold.",
  waitWhite: "Watch the tip move to white.",
  waitGold: "Watch the tip move to gold.",
  set: "Press POWER to start the forward swing.",
  letGo: "Press RELEASE to let go.",
  start: "Too soon. Wait for white.",
  soon: "Too soon. Wait for gold.",
  missedPower: "Missed POWER. Press at white.",
  missedRelease: "Missed RELEASE. Press at gold.",
  short: "Short. Press white a little later.",
  long: "Long. Press white a little earlier.",
  right: "Right. Press gold a little later.",
  left: "Left. Press gold a little earlier.",
  aimAgain: "Good timing. Check your aim.",
  blocked: "Clipped fallen wood. Step sideways.",
  race: "Races use Standard timing.",
};

export function handWords(translations = {}) {
  return (key) => translations[key] ?? HAND_EN[key];
}
// Locale packs can be registered by language or region. Missing entries
// fall back individually, including canvas labels and spoken instructions.
const locales = { en: HAND_EN };
const language = globalThis.document?.documentElement?.lang || "en";
export const say = handWords(
  locales[language] ?? locales[language.split("-")[0]],
);

export function lessonHref(id) {
  return "/practice/?variant=" + encodeURIComponent(id);
}

// Preserve the attempted line only as long as it describes this same shot.
export function handLine(aim) {
  const { marker: m, thrower: p } = aim;
  if (!m || !p || m.shown === false) return null;
  return {
    key: [aim.projectile, m.on, m.x, m.y, p.x, p.y].join("/"),
    to: m,
  };
}

export function correction(line, result) {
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

export function handCue(game, now) {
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
    return {
      power: "missedPower",
      release: "missedRelease",
      start: "start",
      soon: "soon",
    }[last.miss];
  }
  if (lesson === "guided") return "ready";
  if (game.activeThrowLevel === "hard") return null;
  if (game.comparison?.hint) return game.comparison.hint;
  if (lesson === "field") return "moving";
  if (game.mode === "practice" && !last) return "aim";
  return null;
}

export function atMark(stroke, t) {
  return stroke.phase === "descent"
    ? t >= stroke.t0 + stroke.guide.back / stroke.descent
    : t >= stroke.swingAt + (stroke.back + stroke.guide.stop) / stroke.sweep;
}
