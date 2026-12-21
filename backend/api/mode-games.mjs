// The game modes' matches (API.md "Modes"): what the push function writes on each
// player's account for one, kept apart from everything Kubb's calls, badges, chips and
// cards read. Nothing here knows which mode it is, or a mode's rules: the winner is the
// match's own (`save.game.winner` in its last snapshot).
//
//   acct#<id>  mode-game#<variant>#<started>#<code>#<made>#<n>
//                 one match the account has a seat in, from its start; `over` once it is
//                 whole. By the time it started, so a page is the newest first.
//   acct#<id>  mode-played#<code>   { at }   a pitch it has played on, for
//                 `account/pitches?variant=<id>`
//
// Every write is whole on its key, so a push sent again changes nothing.
import { isObject } from "./checks.mjs";
import { ACCT, pad, seatsOfMatch } from "./game-log.mjs";
import { countGame, openGate, receipt } from "./social-writes.mjs";
import { playerTarget } from "./tags.mjs";

export const modeGamesOf = (variant) => `mode-game#${variant}#`;
const rowKey = ({ variant, started, pitch, made, n }) =>
  `${modeGamesOf(variant)}${pad(started, 13)}#${pitch}#${pad(made, 13)}#${pad(n, 4)}`;

// a mode of several games names one in its match's options
const GAME_ID = /^[a-z0-9-]{1,24}$/;
const gameOf = (meta) =>
  GAME_ID.test(meta?.setup?.game ?? "") ? meta.setup.game : null;

// The side to throw next and how it ended, from a snapshot; nulls when unreadable.
export function snapFacts(snap) {
  let g = null;
  try {
    g = JSON.parse(snap)?.save?.game;
  } catch {}
  const side = (x) => (x === "A" || x === "B" ? x : null);
  return {
    winner: side(g?.winner),
    how: typeof g?.how === "string" ? g.how.slice(0, 40) : null,
    turn: g?.phase === "over" ? null : side(g?.attacker),
  };
}

export function createModeGames({ store, tags }) {
  async function write(match, meta, accounts, more, ifAbsent) {
    const seats = seatsOfMatch(meta, accounts);
    const kept = { A: [], B: [] };
    const sideOf = new Map();
    for (const side of ["A", "B"])
      for (const seat of seats[side]) {
        if (!ACCT.test(seat.acct ?? "")) {
          kept[side].push(seat);
          continue;
        }
        const tag = (await tags.tagFor(playerTarget(seat.acct))) ?? null;
        kept[side].push({ acct: seat.acct, tag });
        if (!sideOf.has(seat.acct)) sideOf.set(seat.acct, side);
      }
    const { variant, pitch, made, n, started } = match;
    const game = gameOf(meta);
    for (const [id, side] of sideOf) {
      const guard = openGate(id);
      const pk = `acct#${id}`;
      await store.put(
        {
          pk,
          sk: rowKey(match),
          variant,
          ...(game ? { game } : {}),
          pitch,
          made,
          n,
          started,
          side,
          seats: kept,
          ...more,
        },
        { ifAbsent, guard },
      );
      await store.put(
        { pk, sk: `mode-played#${pitch}`, at: started },
        { ifAbsent: true, guard },
      );
    }
  }

  // A mode's match started (its `start` push). One that comes after the match's end
  // leaves the finished row.
  const started = ({ meta, accounts, ...match }) =>
    write(match, meta, accounts, { over: false }, true);

  // A mode's match whole: its kept replay and its last snapshot are both in (`item`,
  // dynamo-store.mjs getGame). The pitch's own count and time go on (its time is what
  // keeps it from fading); nothing is counted for an account.
  async function finished(pitch, item) {
    let replay = null;
    try {
      replay = JSON.parse(item.data);
    } catch {}
    const { variant, made, n, v: at } = item;
    const { winner, how } = snapFacts(replay?.snap);
    await countGame(store, receipt(pitch, made, n, at), at, pitch);
    await write(
      { variant, pitch, made, n, started: item.started ?? at },
      isObject(replay) ? replay : {},
      item.accounts,
      {
        over: true,
        at,
        winner,
        how,
        actions: Array.isArray(replay?.log) ? replay.log.length : 0,
      },
      false,
    );
  }

  return { started, finished };
}

// One account's match as its Games screen lists it, or null for one that ended with no
// result: the pitch went on to another match, or nobody has thrown for `waitMs`.
// `state` is the pitch's latest match (getState), read only for one not over.
export function modeGameLine(row, state, now, waitMs) {
  let { over, at, winner = null, how = null, actions = 0 } = row;
  let turn = null;
  if (!over) {
    if (!state || state.made !== row.made || state.n !== row.n) return null;
    over = state.over === true;
    at = state.at ?? row.started;
    actions = state.seq;
    if (!over && now - at > waitMs) return null;
    const facts = snapFacts(state.snap);
    if (over) ({ winner, how } = facts);
    else turn = facts.turn;
  }
  return {
    variant: row.variant,
    game: row.game ?? null,
    n: row.n,
    started: row.started,
    at,
    over,
    side: row.side,
    turn,
    won: over && winner ? winner === row.side : null,
    how,
    actions,
  };
}
