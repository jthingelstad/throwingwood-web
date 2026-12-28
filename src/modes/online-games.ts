// A mode's games with other people, for its Games (docs/MODES.md "Games"): the api's list
// of the account's matches in the mode, on every device, and its pitches nobody else has
// come to yet (backend/api/API.md "Modes").
import { phrase, sentence, wordTable } from "../game/translate.ts";
import type { GamesPage } from "../net/api-answers.ts";
import type { HomeCall } from "../net/home.ts";
export const ONLINE_WORDS = wordTable({
  vs: (name: string) => sentence`You vs ${name}`,
  somebody: "somebody",
  yours: "Your turn",
  theirs: (name: string) => sentence`${name}'s turn`,
  going: "Under way",
  won: "You won",
  lost: "You lost",
  over: "Finished",
  waiting: "Waiting for a friend",
  waitingLine: "Send the link again, or play when they come.",
  play: "PLAY",
  get open() {
    return phrase("OPEN", "action");
  },
  // a finished game the mode's rules changed under (the api's `old: true`): no chips
  old: (line: string) => sentence`${line} · Old rules, no chips`,
});
const T = ONLINE_WORDS;
// "You vs Kai", and in a game of more than two "You vs Kai and 2 more": the people in it, or
// the computers when nobody else was there.
const versus = (vs: any[] = [], bot: (level: any) => string) => {
  const people = vs.filter((x) => x?.name && x.bot == null);
  const [first] = people;
  const name = first?.name ?? (vs[0]?.bot ? bot(vs[0].bot) : T.somebody);
  const more = (people.length || vs.length) - 1;
  return more > 0 ? `${T.vs(name)} ${sentence`and ${more} more`}` : T.vs(name);
};
const endLine = (g: Record<string, any>) => {
  const line = g.won == null ? T.over : g.won ? T.won : T.lost;
  return g.old === true ? T.old(line) : line;
};

// Rows as the Games screen draws them, newest first: { key, at, open, yours, href, name,
// line, go }. `href(code)` is a pitch's page. Only a pitch's newest match can be opened. A
// `words(line, options)` adds what was picked for a game (options.ts) to its line. A
// game against the computer is on no pitch; one in `here`, the ids of those this device
// lists itself, is left to it. `bot(level)` is the computer's name.
export function onlineRows({
  games = [],
  pitches = [],
  href,
  here: listed = [],
  bot = () => T.somebody,
  words = (line) => line,
}: {
  games?: any[];
  pitches?: any[];
  href?: any;
  here?: any[];
  bot?: (...args: any[]) => any;
  words?: (...args: any[]) => any;
}) {
  const newest = new Map<any, any>();
  for (const g of games) {
    const code = g?.pitch?.code;
    if (code && !(newest.get(code) >= g.n)) newest.set(code, g.n);
  }
  const rows = games
    .filter((g) => g?.pitch && Number.isFinite(g.at ?? g.started))
    .map((g) => {
      const { code } = g.pitch;
      const name = g.vs?.[0]?.name ?? T.somebody;
      const here = !g.pitch.faded && newest.get(code) === g.n;
      const yours = !g.over && g.turn != null && g.turn === g.side;
      return {
        key: `${code}:${g.n}`,
        at: g.at ?? g.started,
        open: !g.over && here,
        yours,
        href: here ? href(code) : null,
        name: versus(g.vs, bot),
        line: words(
          g.over
            ? endLine(g)
            : yours
              ? T.yours
              : g.turn
                ? T.theirs(name)
                : T.going,
          g.options,
        ),
        go: yours ? T.play : T.open,
      };
    });
  for (const g of games)
    if (g && !g.pitch && g.id && !listed.includes(g.id))
      rows.push({
        key: g.id,
        at: g.at ?? g.started,
        open: false,
        yours: false,
        href: null,
        name: versus(g.vs, bot),
        line: words(endLine(g), g.options),
        go: T.open,
      });
  for (const p of pitches)
    if (p?.code && p.faded == null && !newest.has(p.code) && !p.games)
      rows.push({
        key: p.code,
        at: Number(p.made) || 0,
        open: true,
        yours: false,
        href: href(p.code),
        name: T.waiting,
        line: T.waitingLine,
        go: T.open,
      });
  return rows.sort((a, b) => b.at - a.at);
}

// The address of a game under way with somebody else to go back to, or null: one that
// waits for this player before one that does not.
export function underWay(
  { games = [] }: { games?: any[] } = {},
  href: (...args: any[]) => any,
) {
  const open = onlineRows({ games, href }).filter((r) => r.open);
  return (open.find((r) => r.yours) ?? open[0])?.href ?? null;
}

// A page of games out of the home's one call (src/net/home.ts), or null when it has none
// to give: one of `mode` ("kubb" too) this account has not played is an empty page.
export async function homeGames(
  home: HomeCall,
  mode: string,
  whose: string,
): Promise<GamesPage | null> {
  const games = await home.part("games", async () => null, { whose });
  return games && (games[mode] ?? { games: [], next: null });
}
// Both of a mode's lists out of it, as loadOnline() answers them, or null: the newest page
// of the games, or, `whole`, only when that is all of them.
export async function homeOnline(
  home: HomeCall,
  mode: string,
  whose: string,
  { whole = false }: { whole?: boolean } = {},
) {
  const page = await homeGames(home, mode, whose);
  if (!page || (whole && page.next)) return null;
  const pitches = await home.part("pitches", async () => null, { whose });
  return (
    pitches && {
      games: page.games,
      pitches: pitches.filter((p) => p.variant === mode),
    }
  );
}

// Both lists, or what of them answered: null when neither did.
export async function loadOnline(api: Record<string, any>, variant: string) {
  const [games, pitches] = await Promise.allSettled([
    api.modeGames(variant),
    api.modePitches(variant),
  ]);
  if (games.status === "rejected") return null;
  return {
    games: games.value,
    pitches: pitches.status === "fulfilled" ? pitches.value : [],
  };
}
