// Power Kubb's moves as a player sees them: the picture, a few words, and what to ask
// for while one is aimed. The engine's view says which moves there are, what each costs
// and whether it may be bought now; nothing here decides a rule. A move this page does
// not know still shows, with the engine's name and a plain bolt.
import { phrase, sentence, wordRows, wordTable } from "../../game/translate.ts";
const INK = "#16130f",
  PAPER = "#fbf6ea",
  WOOD = "#ecd2a0",
  GOLD = "#f2b705";
const wrap = (inner: string) =>
  `<svg viewBox="0 0 48 48" aria-hidden="true" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`;
const baton = (
  x: number,
  y: number,
  w: number,
  h: number,
  turn: number,
  fill = WOOD,
) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${w / 2.6}" fill="${fill}" transform="rotate(${turn} ${x + w / 2} ${y + h / 2})"/>`;

export const BOLT = "M27 3 9 27h12l-3 18 21-26H26z";
export const boltSvg = (fill = GOLD) =>
  wrap(`<path d="${BOLT}" fill="${fill}"/>`);

export const MOVES = {
  bonus: wordTable(
    {
      does: "One more baton this turn",
      icon: wrap(
        baton(13, 5, 9, 36, 24) +
          `<path d="M32 21h7v7h7v7h-7v7h-7v-7h-7v-7h7z" fill="${GOLD}"/>`,
      ),
    },
    ["does", "aim"],
  ),
  giant: wordTable(
    {
      does: "Twice as long, for one throw",
      icon: wrap(
        baton(15, -1, 17, 48, 38) +
          `<path d="M13 31l9 7M29 8l8 6" fill="none" stroke-width="2"/>`,
      ),
    },
    ["does", "aim"],
  ),
  lowg: wordTable(
    {
      does: "This throw floats at half gravity",
      icon: wrap(
        `<path d="M3 45a30 22 0 0 1 42 0z" fill="#cfd8e6"/><circle cx="17" cy="40" r="2.4" fill="#9fb0c9" stroke-width="1.6"/><circle cx="30" cy="41" r="1.8" fill="#9fb0c9" stroke-width="1.6"/>` +
          baton(19.5, 3, 8, 27, 62) +
          `<path d="M10 27v-6M38 29v-6" fill="none"/>`,
      ),
    },
    ["does", "aim"],
  ),
  boulder: wordTable(
    {
      does: "Blocks their next turn",
      aim: "Tap the pitch to set the boulder",
      icon: wrap(
        `<path d="M4 41 8 22 19 8l14 2 11 14-1 17z" fill="#b98a6c"/><path d="M19 8l5 13-16 1M24 21l20 3M24 21l-3 20" fill="none" stroke-width="2"/>`,
      ),
    },
    ["does", "aim"],
  ),
  bomb: wordTable(
    {
      does: "Blows up where it stops",
      icon: wrap(
        baton(16, 10, 13, 35, 32, "#e5482d") +
          `<path d="M33 13c1-6 6-7 9-4" fill="none"/><path d="M42 3l1.4 4 3.6-.6-2.4 3 2 3-3.8-.6-1.8 3-.8-3.8-3.6-1.4 3.4-1.8z" fill="${GOLD}" stroke-width="1.6"/>`,
      ),
    },
    ["does", "aim"],
  ),
  shield: wordTable(
    {
      does: "Saves one of your kubbs once",
      aim: "Tap one of your kubbs to shield it",
      icon: wrap(
        `<path d="M24 3 42 9v14c0 12-8 19-18 22C14 42 6 35 6 23V9z" fill="#7fd0ee"/><rect x="17.5" y="14" width="13" height="19" rx="1.5" fill="${WOOD}"/>`,
      ),
    },
    ["does", "aim"],
  ),
  bandit: wordTable(
    {
      does: "Take a baton from their next turn",
      icon: wrap(
        baton(20, 1, 9, 46, 48) +
          `<path d="M4 19c6-4 13-3 20 1 7-4 14-5 20-1 1 9-3 14-9 14-5 0-8-3-11-7-3 4-6 7-11 7C7 33 3 28 4 19z" fill="${INK}"/><path d="M11 22.5l8 3M37 22.5l-8 3" stroke="${PAPER}" stroke-width="3.6"/>`,
      ),
    },
    ["does", "aim"],
  ),
  heal: wordTable(
    {
      does: "Stand a fallen kubb back up",
      aim: "Tap where it should stand",
      icon: wrap(
        `<rect x="13" y="6" width="22" height="38" rx="2.5" fill="${WOOD}"/><g transform="rotate(-28 24 25)"><rect x="6" y="19" width="36" height="12" rx="6" fill="${PAPER}"/><path d="M24 21.5v7M20.5 25h7" stroke="#e5482d" stroke-width="3"/></g>`,
      ),
    },
    ["does", "aim"],
  ),
};

export const iconOf = (id: string) =>
  (MOVES as Record<string, any>)[id]?.icon ?? boltSvg();
// What a move does: the engine's own line for it, else this page's.
export const doesOf = (m: Record<string, any>) =>
  phrase(m.words) ?? (MOVES as Record<string, any>)[m.id]?.does ?? "";
export const aimWords = (m: Record<string, any>) =>
  (MOVES as Record<string, any>)[m.id]?.aim ??
  (m.aim === "point"
    ? phrase("Tap a spot on the pitch")
    : phrase("Tap a kubb"));

// Why a move cannot be bought now, in words; short of power says how much more.
const WHY = wordTable({
  turn: "Not at this point",
  armed: "One move a throw",
  used: "Used up for this game",
  usedTurn: "Used up for this turn",
  out: "Yours is still in play",
  full: "No more batons fit",
  none: "Nothing to use it on",
  own: "Only in your own half",
  king: "Too close to the king",
  blocked: "A kubb is in the way",
  target: "Not there",
});
// (the engine's one `used` is a turn's limit for Bonus Baton, a game's for the rest)
export const whyWords = (why: string, id: any = null) =>
  WHY[why === "used" && id === "bonus" ? "usedTurn" : why] ??
  phrase("Not right now");
export function whyNot(m: Record<string, any>, have: number) {
  if (m.ok) return "";
  if (m.cost > have) return sentence`${m.cost - have} more`;
  return whyWords(m.why, m.id);
}

// The tray's order: what can be bought first, then the rest, each cheapest first.
export function trayOrder(moves: any[] = []) {
  return [...moves].sort(
    (a, b) => Number(b.ok) - Number(a.ok) || a.cost - b.cost,
  );
}

// The moves whose cost lies in (was, now]: what an earning just brought within reach.
export function reached(moves: any[] = [], was: number, now: number) {
  return moves
    .filter((m) => m.cost > was && m.cost <= now)
    .sort((a, b) => a.cost - b.cost);
}

// The next move to save for: the cheapest one still out of reach.
export function nextUp(moves: any[] = [], have: number) {
  let best: any = null;
  for (const m of moves)
    if (m.cost > have && (!best || m.cost < best.cost)) best = m;
  return best;
}

// A throw's earnings as they are shown: one flight a kubb and one for the baton, the
// sum said once more, large, when a baton took two or more.
export function payout(events: any[] = []) {
  const earns = events.filter((e) => e.kind === "earn" && e.amount > 0);
  const kubbs = earns.filter((e) =>
    ["field", "base", "baseline"].includes(e.why),
  );
  const bySide: Record<string, any> = {};
  for (const e of earns) bySide[e.side] = (bySide[e.side] ?? 0) + e.amount;
  return { earns, felled: kubbs.length, bySide };
}
export const MULTI = wordTable([
  "",
  "",
  "DOUBLE",
  "TRIPLE",
  "FOUR DOWN",
  "FIVE DOWN",
]);
export const multiWord = (n: number) =>
  n < 2 ? "" : (MULTI[n] ?? sentence`${n} DOWN`);

// The rules page's order.
export const byPrice = (moves: any[] = []) =>
  [...moves].sort((a, b) => a.cost - b.cost);

// The rules page with no game under it: the moves' names, and no price or order of price,
// since only a view knows those (tests/modes/power.test.mjs holds the names to the engine).
export const NAMES = [
  ["lowg", "Low G's"],
  ["giant", "Giant Baton"],
  ["bonus", "Bonus Baton"],
  ["shield", "Kubb Shield"],
  ["boulder", "Boulder"],
  ["bomb", "Bomb Baton"],
  ["bandit", "Baton Bandit"],
  ["heal", "Heal a Kubb"],
].map(([id, name]) => ({
  id,
  get name() {
    return phrase(name);
  },
}));
// What earns, as modes/power/numbers.lua pays it.
export const EARNS = wordRows(
  [
    ["Throw a baton", 10],
    ["Topple a field kubb", 20],
    ["Topple a baseline kubb", 50],
    ["Each extra kubb with one baton", 20],
    ["Lose a baseline kubb", 20],
  ],
  [0],
);
