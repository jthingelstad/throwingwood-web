// A game in a mode against the computer (docs/MODES.md "Against the computer"): the mode's
// own page state in place of Kubb's Backyard (main.js startSolo). It starts at once at the
// level picked on the home, is kept on this device after every action under the mode's own
// key (saves.ts), and offers a game left unfinished back. A finished one is sent for the
// signed-in account by Kubb's own path (src/net/solo-recording.ts), so it is listed and paid
// like one on a pitch. No badges and no share.
import type { Engine } from "../engine/index.ts";
import { phrase, sentence, wordRows, wordTable } from "../game/translate.ts";
import { matchTeams, lineupOf } from "../game/backyard.ts";
import { holdMatch, matchHeld, takeSlot } from "../game/match-lock.ts";
import { matchId } from "../game/solo-save.ts";
import { startStamp } from "../game/clock.ts";
import { majorMinor } from "../engine/registry.ts";
import { clear, h, button } from "../ui/dom.ts";
import {
  dropModeGame,
  finishModeGame,
  keepModeGame,
  keptModeGame,
  modeLevel,
  modeOptions,
  raceResult,
  showRaceResult,
  sentModeGame,
  setModeLevel,
  setModeOption,
} from "./saves.ts";
import {
  optionRows,
  optionsIn,
  pickedOptions,
  withOptions,
} from "./options.ts";

export const SOLO_WORDS = wordTable({
  waiting: "Your game is waiting",
  resume: "RESUME",
  fresh: "NEW GAME",
  changed: "This game can't go on",
  // the rules move while a mode is tried out (its `rev`), or the engine did
  changedText: (name: string) =>
    sentence`${name} has changed since you started it. Start a new one to play by the rules as they are now.`,
  // the kept game's record on this device is damaged
  unread: "This game can't go on",
  unreadText:
    "The game you had going couldn't be read on this device. Start a new one.",
  // it is being played in another tab
  elsewhere: "Your game is open in another tab",
  elsewhereText:
    "Go on with it there, or close that tab and pick it up here. A new game takes its place.",
  retry: "TRY AGAIN",
  again: "PLAY AGAIN",
  games: "GAMES",
  home: "HOME",
  over: "Game over",
  pick: "Pick a game",
  setup: "Set up your game",
  start: "PLAY",
  levels: wordRows([
    ["beginner", "Beginner"],
    ["club", "Club"],
    ["pro", "Pro"],
  ]),
  against: (game: any) => sentence`${game}: how well the computer plays`,
});

// The computer level of a mode's game: the mode's own for its first game (the home's
// choice), each other game's kept apart (a level picked for one is not the other's).
export const gameLevelKey = (
  mod: Record<string, any>,
  gameId: string | null,
  first: string | undefined,
) => (gameId && gameId !== first ? `${mod.id}.${gameId}` : mod.id);

// The card that asks which game: each with its line (the mode's `gameLines`), the first
// the default, in a box of its own with the level of the computers in it (the first game's is
// the home's own choice). choose(id) is called once; home() leaves.
// `levels` false: no computer to pick a level for (a friend's pitch).
export function gamesCard(
  mod: Record<string, any>,
  offered: any,
  {
    choose,
    home,
    store,
    levels = true,
  }: { choose?: any; home?: any; store?: any; levels?: boolean },
) {
  const first = offered[0]?.id;
  const lines = mod.gameLines ?? {};
  const rows = offered.map((g: Record<string, any>, i: number) => {
    const key = gameLevelKey(mod, g.id, first);
    const now = modeLevel({ id: key, home: mod.home }, store);
    const chips = SOLO_WORDS.levels.map(([id, word]: any[]) =>
      h(
        "button.mode-games-level",
        {
          type: "button",
          "aria-pressed": String(id === now),
          "data-level": id,
          onclick: () => {
            setModeLevel(key, id, store);
            for (const b of chips)
              b.setAttribute("aria-pressed", String(b.dataset.level === id));
          },
        },
        word,
      ),
    );
    const levelRow = h(
      "div.mode-games-levels",
      { role: "group", "aria-label": SOLO_WORDS.against(g.name) },
      ...chips,
    );
    return h(
      "div.mode-games-row",
      { "data-game": g.id },
      button(g.name, () => choose(g.id), i === 0 ? "go" : "", {
        "data-test": `game-${g.id}`,
        ...(i === 0 ? { "data-default": true } : {}),
      }),
      lines[g.id] ? h("p.mode-games-line", lines[g.id]) : null,
      levels ? levelRow : null,
    );
  });
  return beforeCard(mod, {
    title: SOLO_WORDS.pick,
    test: "mode-pick",
    rows,
    foot: button(SOLO_WORDS.home, home, "quiet by-back", {
      "data-test": "games-home",
    }),
  });
}

// A card before a game stands over the mode's own picture, the home's (its `home.scenery`).
export function overScenery(
  mod: Record<string, any>,
  card: Record<string, any>,
) {
  const at = mod.home?.scenery;
  const scrim = card.parentNode;
  if (!at || !scrim) return;
  scrim.style.setProperty("--scenery", `url("${at.src}")`);
  scrim.style.setProperty("--base", at.base);
}

// A card before a game, in the mode's name: what there is to pick, and the way out.
const beforeCard = (
  mod: Record<string, any>,
  {
    title,
    test,
    rows,
    foot,
  }: { title?: any; test?: any; rows?: any; foot?: any },
) =>
  h(
    "div.card.mode-games-card",
    { "data-test": test, role: "dialog", "aria-label": title },
    h("p.kicker", mod.name, mod.beta ? " · " + phrase("Preview") : ""),
    h("h2.display", title),
    ...rows,
    h("div.mode-games-foot", foot),
  );

// The card that sets a game up: a row an option of the mode's (options.ts), open on what
// was picked last, and the button that begins. Each pick is kept as it is made.
export function setupCard(
  mod: Record<string, any>,
  options: Record<string, any>[],
  { start, home, store }: { start?: any; home?: any; store?: any },
) {
  const rows = h("div.mode-options", { "data-test": "mode-options" });
  const draw = (at?: (number | string)[]) => {
    clear(rows).append(
      ...optionRows(
        options,
        modeOptions(mod.id, store),
        (id: string, value: number) => {
          setModeOption(mod.id, id, value, store);
          draw([id, value]);
        },
      ),
    );
    if (at)
      rows
        .querySelector(`[data-option="${at[0]}"] [data-value="${at[1]}"]`)
        ?.focus();
  };
  draw();
  return beforeCard(mod, {
    title: SOLO_WORDS.setup,
    test: "mode-setup",
    rows: [
      mod.beta
        ? h("p.mode-games-line", phrase("Moves and balance may change."))
        : null,
      rows,
      button(mod.home?.go ?? SOLO_WORDS.start, start, "go big", {
        "data-test": "setup-go",
        "data-default": true,
      }),
    ],
    foot: button(SOLO_WORDS.home, home, "quiet by-back", {
      "data-test": "setup-back",
    }),
  });
}

// The games a mode's Home start offers (the mode's `games`, its first the one it had
// alone), each with the name the engine gives it: [{ id, name }]. One or none: [].
export function gamesOf(engine: Engine, mod: Record<string, any>) {
  const ids = Array.isArray(mod?.games) ? mod.games : [];
  if (ids.length < 2) return [];
  const list = engine.call("modes", {})?.modes;
  const def = (Array.isArray(list) ? list : []).find((m) => m.id === mod.id);
  const named = new Map(
    (def?.games ?? []).map((g: Record<string, any>) => [g.id, g.name]),
  );
  const out = ids
    .filter((id: string) => named.has(id))
    .map((id: string) => ({ id, name: named.get(id) }));
  // (an engine with one of them only: nothing to choose)
  return out.length > 1 ? out : [];
}

// The revision of mode `id`'s rules on this engine, or null when it has no such mode.
export function revOf(engine: Engine, id: string) {
  const list = engine.call("modes", {})?.modes;
  return (
    (Array.isArray(list) ? list : []).find((m) => m.id === id)?.rev ?? null
  );
}

// Whether this engine refuses a kept game for its rules: a mode's one game may change its own
// (Speed's second, engine 4.0.11) while its `rev`, and its other games, stay as they were.
// Asked of the engine by its code, never by its words, with nothing set up.
export function rulesRefused(engine: Engine, save: Record<string, any>) {
  try {
    const { start } = save;
    return engine.call("modeFacts", { start, log: [] })?.code === "rules";
  } catch (err) {
    return err?.code === "rules";
  }
}

// Which of a mode's games a kept one is (its start's), or null.
export function gameOfSave(save: Record<string, any>) {
  try {
    const s = JSON.parse(save.start);
    return (s.opts ?? s).game ?? null;
  } catch {
    return null;
  }
}

// The options of a new game: the person on side A, the computer on side B.
export function soloMatch({
  mod,
  name,
  level,
  throwEntry = {},
  pro,
  now,
  variantOptions = null,
}: {
  mod?: any;
  name?: any;
  level?: any;
  throwEntry?: any;
  pro?: any;
  now?: any;
  variantOptions?: any;
}) {
  const side = matchTeams(lineupOf({ computer: level }), {
    name,
    level: pro,
    ...throwEntry,
  });
  return {
    // a mode's own say in the match's settings (its raising, its options)
    ...(mod.match ?? {}),
    variant: mod.id,
    // a game other than the mode's first (Speed's second: its lanes)
    // (the engine takes the game at the top, beside the variant: session.lua new)
    ...(variantOptions?.game ? { game: variantOptions.game } : {}),
    // (and what was picked of the mode's options: options.ts)
    ...(Object.keys(variantOptions ?? {}).length ? { variantOptions } : {}),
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
//   account()  the signed-in account's id, null for a guest or one not known yet
//   accountAsked   settles once the page has asked who is signed in. A game begun before
//              that answer is given to the account it names
//   known()    whether the page has an answer: false when the api could not be asked, and a
//              game then waits for one, over a reload too (the save's `unsure`)
//   send({ id, owner, release })   a finished game on its way to the account, once: a promise of
//              { ok, id, code } (solo-recording.ts), or null when it goes nowhere
//   guest({ id })   a finished game nobody was signed in for: the end screen's line that asks
//              them to (paid.ts guestLine), or null
//   paid(kept)   the end screen's line of what it paid (paid.ts sentLine)
//   home(), games()   the ways out
export async function startModeSolo({
  game,
  cards,
  mod,
  you,
  resume = false,
  allowNew = () => true,
  account = () => undefined,
  accountAsked = null,
  known = () => true,
  engines = null,
  pick: named = null,
  send = () => null,
  guest = () => null,
  paid = () => null,
  home,
  games,
}: {
  game?: any;
  cards?: any;
  mod?: any;
  you?: any;
  resume?: boolean;
  allowNew?: (...args: any[]) => any;
  account?: (...args: any[]) => any;
  accountAsked?: any;
  known?: (...args: any[]) => any;
  engines?: any;
  pick?: any;
  send?: (...args: any[]) => any;
  guest?: (...args: any[]) => any;
  paid?: (...args: any[]) => any;
  home?: any;
  games?: any;
}) {
  const newest = game.engine;
  const engine = majorMinor(newest.version);
  const rev = revOf(game.engine, mod.id);
  if (rev == null) throw new Error(`engine ${engine} has no mode ${mod.id}`);
  let level = modeLevel(mod);
  let releaseSlot: any = null;
  let offeredSave: any = null;
  const unlock = () => {
    releaseSlot?.();
    releaseSlot = null;
  };
  const reserve = async (expected: Record<string, any> | null) => {
    if (releaseSlot) return true;
    const granted = await takeSlot(mod.id, expected, () =>
      keptModeGame(mod.id),
    );
    if (!granted) return false;
    releaseSlot = granted;
    return true;
  };
  let ownerId: any; // null for an offline or guest start, undefined for older games
  let unsure: any = null; // the game whose player the page does not know yet, signed in or not
  let answered = !accountAsked;
  const isKnown = () => answered && known();
  // the first answer says whose that game is; none (offline) leaves it open
  const claim = () => {
    if (!unsure || !isKnown() || unsure !== matchId(game.trail?.start))
      return false;
    ownerId = account();
    unsure = null;
    return true;
  };
  accountAsked?.then(() => {
    answered = true;
    if (sent?.id !== unsure && claim()) keep();
  });
  let release: any = null; // the lock on the game this tab plays (match-lock.ts)
  // the mode's options, and what this page's games play with: what was picked on the card
  // before the first of them, or the resumed game's. A rematch keeps it.
  const options = optionsIn(game.engine, mod.id);
  let picked: any = null;

  game.seat = { sides: ["A"], cpu: true };
  game.localSide = "A";
  game.fastCpu = true;

  const keep = (claim = false) => {
    if (!release) return;
    const need = game.engine.need();
    keepModeGame(mod.id, game, majorMinor(game.engine.version), {
      owner: ownerId,
      unsure: !!unsure,
      rev: game.engine === newest ? rev : revOf(game.engine, mod.id),
      level,
      brief: mod.brief?.(need.variant, need) ?? null,
      rivals: mod.rivals?.(need.variant) ?? null,
      options: picked,
      claim,
    });
  };
  game.onTracked = () => keep();
  const own = async (id: string) => {
    release?.();
    release = await holdMatch(id);
    return !!release;
  };

  // a mode with more than one game: picked on a card, then the same again on a rematch
  const offered = gamesOf(game.engine, mod);
  let which = offered.some((g: any) => g.id === named) ? named : null;
  const pick = () =>
    new Promise<void>((resolve) => {
      const card = gamesCard(mod, offered, {
        choose: (id: any) => (close(), resolve(id)),
        home,
      });
      const close = cards.show(card, null, { scrim: "mode-games-scrim" });
      overScenery(mod, card);
    });
  const setUp = () =>
    new Promise<void>((resolve) => {
      const start = () => (close(), resolve());
      const card = setupCard(mod, options, { start, home });
      const close = cards.show(card, null, { scrim: "mode-games-scrim" });
      overScenery(mod, card);
    });
  const fresh = async () => {
    if (game.engine !== newest) game.useEngine(newest);
    if (offered.length && !which) which = await pick();
    const second = which && which !== offered[0]?.id;
    if ((options.length || mod.beta) && !second && !picked) {
      cards.close();
      await setUp();
    }
    if (!(await allowNew()))
      return cards.notice({
        kicker: mod.name,
        title: phrase("This mode is currently unavailable."),
        actions: [[SOLO_WORDS.home, home, "go"]],
        test: "mode-disabled",
      });
    if (!(await reserve(offeredSave))) return elsewhere();
    offeredSave = null;
    cards.close();
    level = modeLevel({
      id: gameLevelKey(mod, which, offered[0]?.id),
      home: mod.home,
    });
    const { name, throwEntry } = you();
    picked = second
      ? null
      : pickedOptions(options, picked ?? modeOptions(mod.id));
    const variantOptions = second
      ? {
          game: which,
          ...mod.gameOptions?.(which, { engine: game.engine, name, level }),
        }
      : picked;
    if (raceResult(mod.id)) showRaceResult(null);
    ownerId = account();
    game.newMatch({
      ...soloMatch({
        mod,
        name,
        level,
        throwEntry,
        pro: game.level,
        variantOptions,
      }),
      // (a mode that opens with a throw to go: both throw at once, on a count)
      ...(game.engine.has("togoTogether") ? { togoTogether: true } : {}),
    });
    const id = matchId(game.trail?.start);
    unsure = isKnown() ? null : id;
    if (!id) return unlock();
    if (await own(id)) keep(true);
    else {
      unlock();
      elsewhere();
    }
  };
  // A kept game that cannot go on (rules this page does not play, or a record it cannot
  // read): said, then gone. A new one is the same game of the mode's.
  const refuse = (
    save: Record<string, any>,
    {
      title,
      text,
      test,
      drop = true,
    }: { title?: any; text?: any; test?: any; drop?: boolean },
  ) => {
    which =
      offered.find((g: any) => g.id === gameOfSave(save))?.id ?? which ?? null;
    if (drop) {
      if (keptModeGame(mod.id)?.id === save.id) dropModeGame(mod.id);
      offeredSave = null;
    }
    unlock();
    release?.();
    release = null;
    game.newPractice({});
    cards.notice({
      kicker: mod.name,
      title,
      text:
        text ??
        SOLO_WORDS.changedText(
          offered.find((g: any) => g.id === which)?.name ?? mod.name,
        ),
      actions: [
        [SOLO_WORDS.fresh, fresh, "go"],
        [SOLO_WORDS.home, home, "quiet by-back"],
      ],
      test,
    });
  };
  const changed = (
    save: Record<string, any>,
    { drop }: { drop?: any } = {},
  ) => {
    // a mode may say in its own words what one revision of its rules changed
    // (docs/MODES.md `changed`); any other change has the shared words
    const own = mod.changed?.rev === rev && save.rev < rev ? mod.changed : null;
    refuse(save, {
      title: own?.title ?? SOLO_WORDS.changed,
      text: own?.text,
      test: "mode-changed",
      drop,
    });
  };
  // One being played in another tab is that tab's: it goes on there, or here once that
  // tab lets it go. A stale page can never replace the current game.
  const elsewhere = () => {
    game.newPractice({});
    cards.notice({
      kicker: mod.name,
      title: SOLO_WORDS.elsewhere,
      text: phrase("Resume the newer game to keep playing."),
      actions: [
        [SOLO_WORDS.retry, () => (cards.close(), open()), "go"],
        [SOLO_WORDS.home, home, "quiet by-back"],
      ],
      test: "mode-elsewhere",
    });
  };
  const goOn = async (save: Record<string, any>, owner: any) => {
    cards.close();
    if (!(await reserve(save))) return elsewhere();
    if (!(await own(save.id))) {
      unlock();
      return elsewhere();
    }
    offeredSave = null;
    try {
      unsure = save.unsure ? save.id : null;
      ownerId = save.owner;
      level = save.level ?? level;
      picked = save.options ?? {};
      if (owner !== game.engine) game.useEngine(owner);
      game.resumeMatch(save);
      claim();
      // a rematch plays the game resumed
      if (offered.length)
        // (whatever the link that opened this page named)
        which =
          offered.find((g) => g.id === gameOfSave(save))?.id ?? offered[0].id;
      keep(true);
    } catch (err) {
      picked = null;
      if (err?.code === "rules") return changed(save);
      console.warn("The kept game couldn't be resumed:", err);
      refuse(save, {
        title: SOLO_WORDS.unread,
        text: SOLO_WORDS.unreadText,
        test: "mode-unread",
      });
    }
  };

  // The finished game sent, once: by the end screen's asking for its line or by the need,
  // whichever is first. Its lock is held until the send is settled, so no other tab sends
  // it meanwhile (resendPending), and the next game takes a lock of its own.
  let sent: any = null; // { id, kept, line }: `line` a guest's
  const finish = () => {
    const id = matchId(game.trail?.start);
    if (sent?.id === id) return sent;
    const held = release;
    // another tab's game by now: that tab sends it
    if (!held) return null;
    release = null;
    if (game.racing && game.trail?.now)
      showRaceResult({
        variant: mod.id,
        engine: majorMinor(game.engine.version),
        snap: game.trail.now,
        which,
        options: picked,
      });
    const need = game.engine.need();
    finishModeGame(mod.id, id, undefined, {
      over: need.kind === "over",
      brief: mod.brief?.(need.variant, need) ?? null,
    });
    unlock();
    claim();
    // an account's goes to it, or waits for it while the page cannot tell who is here; one
    // whose player is not known waits for the answer
    const open = ownerId === undefined || unsure === id;
    const theirs = ownerId && (account() === ownerId || !isKnown());
    const kept =
      open || theirs
        ? send({ id, owner: ownerId ?? null, release: () => held() })
        : null;
    if (!kept) held();
    kept?.then((r: Record<string, any>) => sentModeGame(mod.id, id, r?.id));
    sent = { id, kept, line: !kept && ownerId == null ? guest({ id }) : null };
    return sent;
  };

  game.useMode(mod, {
    actions: {
      again: fresh,
      paid: () => {
        const s = finish();
        return s?.kept ? paid(s.kept) : (s?.line ?? null);
      },
      home,
      games,
    },
  });
  game.onNeed = (need: Record<string, any>) => {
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
          [SOLO_WORDS.home, home, "quiet by-back"],
        ],
        test: "mode-over",
      });
  };

  const engineFor = (minor: string) =>
    minor === engine
      ? newest
      : engines?.has(minor)
        ? engines.loadEngine(minor)
        : null;

  // the game kept, if there is one and it can go on, else a new one
  async function open() {
    const save = keptModeGame(mod.id);
    offeredSave = save;
    if (!save) {
      const result = raceResult(mod.id);
      if (result) {
        const owner = await engineFor(result.engine);
        if (owner) {
          try {
            if (owner !== game.engine) game.useEngine(owner);
            which = result.which;
            picked = result.options;
            // The result has already entered history and been submitted.
            // No match lock or trail from that attempt may be claimed.
            game.adopt(result.snap);
            if (game.need?.kind === "over") return;
          } catch {
            // An incompatible snapshot is never offered as a playable save.
          }
        }
        showRaceResult(null);
      }
      return fresh();
    }
    // A game being finished in a different tab must settle there first.
    if (await matchHeld(save.id)) return elsewhere();
    // Decide compatibility on the save's own engine. A staged page can
    // reopen a preview game, but a fresh game always uses the new default.
    const owner = await engineFor(save.engine);
    const refused =
      !owner || save.rev !== (owner === newest ? rev : revOf(owner, mod.id));
    // one that ended as its page closed: its end, now
    if (save.over && refused) {
      finishModeGame(mod.id, save.id);
      offeredSave = null;
      return fresh();
    }
    if (!refused && rulesRefused(owner, save)) {
      if (save.over) {
        finishModeGame(mod.id, save.id);
        offeredSave = null;
      }
      return save.over ? fresh() : changed(save);
    }
    if (refused) return changed(save, { drop: false });
    if (resume || save.over) return goOn(save, owner);
    // something behind the card: the mode's place, with nothing thrown
    game.newPractice({});
    cards.notice({
      kicker: mod.name,
      title: SOLO_WORDS.waiting,
      text: withOptions(save.brief, options, save.options),
      actions: [
        [SOLO_WORDS.resume, () => goOn(save, owner), "go"],
        [SOLO_WORDS.fresh, fresh],
        [SOLO_WORDS.home, home, "quiet by-back"],
      ],
      test: "mode-resume",
    });
  }
  return open();
}
