// Who played a match on this device, as the end card shows them (src/ui/end-card.ts):
// the sides from the match's start (the trail's first snapshot, its `opts.teams` and
// `opts.cpu`), the person (the Backyard is you and bots alone) by the name they played
// under, each bot as "<Level> Bot" with its level's face.
//
//   soloSides(start, { name, face, open })
//     -> { A: [who], B: [who], names: { A, B }, me: "A" | "B" | null }
import { sentence } from "./translate.ts";
import { botName, saysBot, seatLabel, sideNamesOf } from "../ui/bot-words.ts";

const LEVELS = new Set(["beginner", "club", "pro"]);

export function soloSides(
  start: any,
  {
    name,
    short = null,
    face = {},
    open = null,
  }: { name?: any; short?: any; face?: any; open?: any },
) {
  let s = start;
  if (typeof s === "string")
    try {
      s = JSON.parse(s);
    } catch {
      s = null;
    }
  const o = s?.opts && typeof s.opts === "object" ? s.opts : (s ?? {});
  const cpu = new Set(Array.isArray(o.cpu) ? o.cpu : []);
  const out: Record<string, any> = { A: [], B: [], names: {}, me: null };
  const joined = sideNamesOf(s);
  for (const side of ["A", "B"]) {
    const t = o.teams?.[side] ?? {};
    const ps = Array.isArray(t.players) ? t.players : [];
    for (const p of ps) {
      const bot =
        cpu.has(side) ||
        p?.cpu === true ||
        p?.name === "Computer" ||
        saysBot(p?.name);
      if (bot) {
        const level = LEVELS.has(p?.level) ? p.level : "club";
        const n = saysBot(p?.name) ? seatLabel(p.name) : botName(level);
        out[side].push({
          name: n,
          face: { bot: level },
          bot: level,
          open: open ? () => open({ kind: "bot", level }) : null,
        });
      } else {
        out.me ??= side;
        out[side].push({
          name,
          short,
          face,
          open: open ? () => open({ kind: "me", name }) : null,
        });
      }
    }
    // The engine and the joined names map both use "Team A" and "Team B".
    // Only the fallback shown to the player is translated.
    const key = `Team ${side}`;
    out.names[side] =
      t.name === "Computer"
        ? botName(ps[0]?.level)
        : typeof t.name === "string" && t.name && t.name !== key
          ? t.name
          : (joined?.[key] ?? sentence`Team ${side}`);
  }
  return out;
}

// The scene a match was played in, from its start ("day" when it names none).
export function startScene(start: any) {
  try {
    const s = typeof start === "string" ? JSON.parse(start) : start;
    const o = s?.opts && typeof s.opts === "object" ? s.opts : s;
    return typeof o?.scene === "string" && o.scene ? o.scene : "day";
  } catch {
    return "day";
  }
}
