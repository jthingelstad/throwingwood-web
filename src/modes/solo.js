// A game in a mode against the computer (docs/MODES.md "Against the computer"): the mode's
// own page state in place of Kubb's Backyard (main.js startSolo). It starts at once at the
// level picked on the home, is kept on this device after every action under the mode's own
// key (saves.js), and offers a game left unfinished back. A finished one is sent for the
// signed-in account by Kubb's own path (src/net/solo-recording.js), so it is listed and paid
// like one on a pitch. No badges and no share.
import { matchTeams, lineupOf } from "../game/backyard.js";
import { holdMatch, matchHeld } from "../game/match-lock.js";
import { matchId } from "../game/solo-save.js";
import { startStamp } from "../game/clock.js";
import { majorMinor } from "../engine/registry.js";
import {
  dropModeGame,
  finishModeGame,
  keepModeGame,
  keptModeGame,
  modeLevel,
  sentModeGame,
} from "./saves.js";

export const SOLO_WORDS = {
  waiting: "Your game is waiting",
  resume: "RESUME",
  fresh: "NEW GAME",
  changed: "This game cannot go on",
  // the rules move while a mode is tried out (its `rev`), or the engine did
  changedText: (name) =>
    `${name} has changed since you started it. Start a new one to play by the rules as they are now.`,
  again: "PLAY AGAIN",
  games: "GAMES",
  home: "HOME",
  over: "Game over",
};

// The revision of mode `id`'s rules on this engine, or null when it has no such mode.
export function revOf(engine, id) {
  const list = engine.call("modes", {})?.modes;
  return (
    (Array.isArray(list) ? list : []).find((m) => m.id === id)?.rev ?? null
  );
}

// The options of a new game: the person on side A, the computer on side B.
export function soloMatch({ mod, name, level, throwEntry = {}, pro, now }) {
  const side = matchTeams(lineupOf({ computer: level }), {
    name,
    level: pro,
    ...throwEntry,
  });
  return {
    // a mode's own say in the match's settings (its raising, its options)
    ...(mod.match ?? {}),
    variant: mod.id,
    seed: Math.floor(Math.random() * 2 ** 31),
    teams: side.teams,
    ...(side.cpu ? { cpu: side.cpu } : {}),
    computer: side.computer,
    first: "A",
    start: startStamp(now ?? new Date()),
  };
}

//   you()      { name, throwEntry }: the person, as Kubb's match against the computer
//   resume     the link asked for the game left unfinished (Games)
//   send({ id, release })   a finished game on its way to the account, once: a promise of
//              { ok, id, code } (solo-recording.js), or null when it goes nowhere
//   paid(kept)   the end screen's line of what it paid (paid.js sentLine)
//   home(), games()   the ways out
export async function startModeSolo({
  game,
  cards,
  mod,
  you,
  resume = false,
  send = () => null,
  paid = () => null,
  home,
  games,
}) {
  const engine = majorMinor(game.engine.version);
  const rev = revOf(game.engine, mod.id);
  if (rev == null) throw new Error(`engine ${engine} has no mode ${mod.id}`);
  let level = modeLevel(mod);
  let release = null; // the lock on the game this tab plays (match-lock.js)

  game.seat = { sides: ["A"], cpu: true };
  game.localSide = "A";
  game.fastCpu = true;

  const keep = (claim = false) => {
    if (!release) return;
    const need = game.engine.need();
    keepModeGame(mod.id, game, engine, {
      rev,
      level,
      brief: mod.brief?.(need.variant, need) ?? null,
      claim,
    });
  };
  game.onTracked = () => keep();
  const own = async (id) => {
    release?.();
    release = await holdMatch(id);
    return !!release;
  };

  const fresh = async () => {
    cards.close();
    level = modeLevel(mod);
    const { name, throwEntry } = you();
    game.newMatch(soloMatch({ mod, name, level, throwEntry, pro: game.level }));
    if (await own(matchId(game.trail?.start))) keep(true);
  };
  const goOn = async (save) => {
    cards.close();
    if (!(await own(save.id))) return fresh();
    try {
      level = save.level ?? level;
      game.resumeMatch(save);
      keep(true);
    } catch (err) {
      console.warn("The kept game could not be resumed:", err);
      dropModeGame(mod.id);
      await fresh();
    }
  };

  // The finished game sent, once: by the end screen's asking for its line or by the need,
  // whichever is first. Its lock is held until the send is settled, so no other tab sends
  // it meanwhile (resendPending), and the next game takes a lock of its own.
  let sent = null; // { id, kept }
  const finish = () => {
    const id = matchId(game.trail?.start);
    if (sent?.id === id) return sent;
    const held = release;
    // another tab's game by now: that tab sends it
    if (!held) return null;
    release = null;
    finishModeGame(mod.id, id);
    const kept = send({ id, release: () => held() });
    if (!kept) held();
    kept?.then((r) => sentModeGame(mod.id, id, r?.id));
    sent = { id, kept };
    return sent;
  };

  game.useMode(mod, {
    actions: {
      again: fresh,
      paid: () => {
        const s = finish();
        return s?.kept ? paid(s.kept) : null;
      },
      home,
      games,
    },
  });
  game.onNeed = (need) => {
    cards.tick(game);
    if (need.kind === "over") finish();
    // a mode with no end screen of its own yet
    if (need.kind === "over" && !mod.end)
      cards.notice({
        kicker: mod.name,
        title: need.title ?? SOLO_WORDS.over,
        text: need.text ?? null,
        actions: [
          [SOLO_WORDS.again, fresh, "go"],
          [SOLO_WORDS.games, games],
          [SOLO_WORDS.home, home, "quiet"],
        ],
        test: "mode-over",
      });
  };

  const save = keptModeGame(mod.id, { engine, rev });
  // one being played in another tab is that tab's
  if (!save || (await matchHeld(save.id))) return fresh();
  // one that ended as its page closed: its end, now
  if (save.over && save.refused) {
    finishModeGame(mod.id, save.id);
    return fresh();
  }
  if ((resume || save.over) && !save.refused) return goOn(save);
  // something behind the card: the mode's place, with nothing thrown
  game.newPractice({});
  cards.notice(
    save.refused
      ? {
          kicker: mod.name,
          // a mode may say in its own words what changed (docs/MODES.md `changed`)
          title: mod.changed?.title ?? SOLO_WORDS.changed,
          text: mod.changed?.text ?? SOLO_WORDS.changedText(mod.name),
          actions: [
            [SOLO_WORDS.fresh, fresh, "go"],
            [SOLO_WORDS.home, home, "quiet"],
          ],
          test: "mode-changed",
        }
      : {
          kicker: mod.name,
          title: SOLO_WORDS.waiting,
          text: save.brief,
          actions: [
            [SOLO_WORDS.resume, () => goOn(save), "go"],
            [SOLO_WORDS.fresh, fresh],
            [SOLO_WORDS.home, home, "quiet"],
          ],
          test: "mode-resume",
        },
  );
}
