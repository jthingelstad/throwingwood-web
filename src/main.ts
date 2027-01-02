// The game client's entry (docs/CLIENT.md). The game pages (/practice/ and
// /p/<code>) load it as a module: it shows the title while its Lua and the
// Lua load, then routes:
//
//   /                  the game's home (play.throwingwood.com; /play/ elsewhere):
//                      Pick a pitch, with the Park opening on a fresh visit
//   /practice/         the open practice pitch
//   /settings/         the device's settings, from the web game's page
//   /p/<code>?solo=1   a match against the computer on this pitch
//   /p/<code>?watch=1  the computer against itself, match after match
//   /p/<code>?kid=1    the same as ?solo=1 (KID MODE's old link; Kid is gone,
//                      src/game/kid-mode.ts)
//   /p/<code>?observe=1  a shared pitch watched without a seat (docs/OBSERVER.md)
//   /p/<code>          a shared pitch: the lobby, then a match with friends
//                      on the link (src/net/pitch.ts, docs/MULTIPLAYER.md),
//                      driving the same Game through its seam
//   /e/<code>          the embed: the pitch's replay, read only, in another
//                      site's frame (src/embed/embed.ts)
//   /signin/#t=<token> a sign-in link from the mail (accounts, while they are on:
//                      src/ui/signin.ts)
//   /t/<TAG>           what a tag names, a player, pitch or game (3.0, while accounts
//                      are on: src/ui/tag-page.ts); a game's WATCH plays its replay here
// first, so an error while the other modules load is reported too (src/net/errors.ts)
import "./net/errors-boot.ts";
import { localeFor, phrase, sentence } from "./game/translate.ts";
import { openingPark } from "./render/opening.ts";
import { bot, botName } from "./ui/bot-words.ts";
import { readConfig, pitchCode, homeOf } from "./site/config.ts";
import { Engine } from "./engine/index.ts";
import { makeRegistry, majorMinor } from "./engine/registry.ts";
import { gameInput } from "./game/game-input.ts";
import { Game } from "./game/game.ts";
import { errorDetailOf } from "./game/error-game.ts";
import { crumb, setDetail } from "./net/crumbs.ts";
import { timedTune } from "./game/timed.ts";
import { LocalEmotes } from "./game/local-emotes.ts";
import { Sound } from "./game/sound.ts";
import { prefs } from "./game/prefs.ts";
import {
  engineRow,
  pickEngine,
  pickedEngine,
  trialEngine,
} from "./game/engine-choice.ts";
import { nextOf, TARGET_SIZES } from "./game/hand-targets.ts";
import { Cards, FIRST_MATCH, soloKept, soloSaved } from "./ui/cards.ts";
import { Menu } from "./ui/menu.ts";
import { openSettingsPage, prefsDevice } from "./ui/settings.ts";
import { slide } from "./ui/push.ts";
import { firstVisit } from "./ui/welcome.ts";
import { namesOf } from "./game/names.ts";
import { showHowto, shouldShowHowto } from "./ui/howto.ts";
import { kidStart } from "./game/kid-mode.ts";
import { h, button } from "./ui/dom.ts";
import { type Pitch, startPitch, tune as pitchTune } from "./net/pitch.ts";
import { previewOptions } from "./net/pitch-lines.ts";
import { keepPosition } from "./net/positions.ts";
import { WatchView } from "./ui/watch-view.ts";
import { openReport } from "./ui/report.ts";
import { Share } from "./ui/share.ts";
import { shareable } from "./net/share.ts";
import { openSheet } from "./ui/sheet.ts";
import { recordMatch } from "./net/record.ts";
import { THROWS, THROW_WORD, throwEntry } from "./game/throw-level.ts";
import { lineupOf, matchTeams } from "./game/backyard.ts";
import { clientLabel, LOCATION } from "./net/sync.ts";
import {
  MATCH_OPTIONS,
  engineConstants,
  OPTION_DEFAULTS,
  useOlderEngine,
  useRoomEngine,
} from "./net/lobby.ts";
import { watchFreshness } from "./net/freshness.ts";
import { showUpdate } from "./ui/update.ts";
import { enginesChanged, releaseText } from "./site/release.ts";
import { startEmbed, embedCode } from "./embed/embed.ts";
import { gameInHash } from "./replay/games.ts";
import { mountYourGames } from "./ui/your-games.ts";
import { mountPickPitch, backyardLine } from "./ui/pick-pitch.ts";
import { PICK_WORDS } from "./net/pitch-list.ts";
import { openPitchCard } from "./ui/pitch-card.ts";
import { findingApi, houseNames } from "./net/finding.ts";
import {
  sceneFromQuery,
  sceneId,
  takesScene,
  sceneName,
} from "./render/scenes.ts";
import { startStamp } from "./game/clock.ts";
import {
  saveOf,
  keepSave,
  keptSave,
  newerKept,
  offeredSave,
  SAVE_KEY,
  readSave,
  clearSave,
  matchId,
  RESUME_WORDS,
  YIELD_WORDS,
  OLD_SAVE_WORDS,
  NEWER_SAVE_WORDS,
} from "./game/solo-save.ts";
import { holdMatch, matchHeld, takeSlot } from "./game/match-lock.ts";
import {
  goLater,
  goTo,
  guardLeave,
  inPlay,
  reload,
} from "./game/leave-guard.ts";
import { resendGame } from "./net/record.ts";
import {
  finishSolo,
  keepGuestMode,
  resendPending,
  settleGuests,
  sendGuestMode,
} from "./net/solo-recording.ts";
import { takeOldStorage } from "./net/handoff.ts";
import { takeServedLook } from "./render/look.ts";
import { loadBadgeList, badgeList } from "./net/badge-list.ts";
import { startSocial, socialReady, socialOn } from "./net/social.ts";
import { language } from "./game/language.ts";
import { reads } from "./net/read-cache.ts";
import { accountApi } from "./net/account.ts";
import { usePublicModes } from "./net/api.ts";
import { badgesApi, knownFrom } from "./net/badges.ts";
import { chipsApi, chipsShown } from "./net/chips.ts";
import { matchPayment } from "./ui/end-chips.tsx";
import {
  emoteCatalog,
  emotesApi,
  emotesBought,
  emotesFavSaved,
} from "./net/emotes.ts";
import { preloadGame } from "./net/preload.ts";
import {
  badgesOnCard,
  factsAhead,
  engineHasBadges,
  runBadgeMoment,
} from "./game/badge-flow.ts";
import { soloSides, startScene } from "./game/end-sides.ts";
import { END_TEXT } from "./ui/end-card.ts";
import { openBadges } from "./ui/badges-board.ts";
import { openPlayerSheet } from "./ui/player-sheet.ts";
import { loadName, saveName } from "./game/player-name.ts";
import { accountModel, openSignIn } from "./ui/account.ts";
import { badgesCaller } from "./engine/badges-host.ts";
import { bootSignIn } from "./ui/signin.ts";
import { bootSteamPair, steamCode } from "./ui/steam-pair.tsx";
import { bootTvSignIn } from "./ui/tv-signin.ts";
import { mountHomeAccount, whoFrom } from "./ui/home-account.ts";
import { mountShell, TAB_HASH } from "./ui/look/shell.tsx";
import { openYouTab } from "./ui/look/you.tsx";
import { openSettingsTab } from "./ui/look/settings.tsx";
import { openBadgesTab } from "./ui/look/badges.tsx";
import { openLockerTab } from "./ui/look/locker.tsx";
import { openGiftCard, whenQuiet } from "./ui/look/gift.tsx";
import { GamesScreen, KUBB_MODE } from "./ui/look/modes.tsx";
import { element } from "./ui/preact/bridge.ts";
import { loadMode } from "./modes/index.ts";
import { availability } from "./modes/availability.ts";
import { openDoor } from "./modes/door.ts";
import { openHow } from "./modes/how.ts";
import { allOptions, withOptions } from "./modes/options.ts";
import { gameRows, openOther, rowOf } from "./modes/other.ts";
import { teachHand } from "./game/hand-lesson.tsx";
import { lessonHref } from "./game/hand.ts";
import { startModeSolo } from "./modes/solo.ts";
import { guestLine, sentLine } from "./modes/paid.ts";
import { pitchHref, startModePitch } from "./modes/pitch.ts";
import { homeCall } from "./net/home.ts";
import {
  homeGames,
  homeOnline,
  loadOnline,
  onlineRows,
  underWay,
} from "./modes/online-games.ts";
import { noticesNow, setNotices } from "./modes/turn-notices.ts";
import { webPush } from "./net/web-push.ts";
import {
  finishedModeGames,
  keptModeGame,
  raceResult,
  modeLevel,
  modeOptions,
  modeOfRecord,
  pickMode,
  pickedMode,
  sentModeGame,
  setModeLevel,
  wholeRecord,
} from "./modes/saves.ts";
import { newsApi, giftsOf } from "./net/news.ts";
import { tabsFor } from "./ui/look/bars.tsx";
import { WIDE_QUERY } from "./ui/wide.ts";
import { makePitchCode } from "./net/pitch-client.ts";
import {
  loadProfile,
  onProfile,
  playedName,
  profileKing,
  profileModes,
  profileName,
  profileSignedIn,
  onSignedIn,
  profileId,
  setProfile,
} from "./game/profile.ts";
import { sendGuestGames, guestGamesToday } from "./net/guest-games.ts";
import { bootTagPage } from "./ui/tag-page.ts";
import { tagApi, tagInPath } from "./net/tags.ts";
import { kingChoices } from "./ui/king-picker.ts";
import { ReplayPlayer, startReplay, problemText } from "./replay/player.ts";
import { isReplay } from "./net/lobby.ts";
import {
  startCounts,
  counter,
  sceneAction,
  opponentAction,
} from "./net/counts.ts";

const config = readConfig();
usePublicModes(config.stage4);
// Consume a scanned code before any asynchronous startup or storage handoff.
const steamRequest =
  config.mode === "steam" ? steamCode(location.hash.slice(1)) : null;
if (config.mode === "steam" && location.hash)
  history.replaceState(null, "", location.pathname + location.search);
// Start Park before the storage handoff. A pitch link or sign-in is itself
// an entry into the game, so don't run the opening when coming home from it.
if (config.mode === "home") {
  const park = document.querySelector(".opening canvas");
  if (park) requestAnimationFrame(() => openingPark(park));
} else if (config.mode !== "embed") {
  try {
    sessionStorage.setItem("kubb:opened", "1");
  } catch {
    /* unavailable */
  }
}
// What a match needs of the emotes, fetched now with the opening's progress line, the
// rest on Wi-Fi behind (src/net/preload.ts). Never in the embed, which keeps nothing.
// The pictures wait until the engine is down (engineTried, below).
let engineTried = (_with?: any) => {};
if (config.mode !== "embed" && config.mode !== "steam")
  preloadGame({
    catalog: emoteCatalog(),
    first: new Promise<any>((done) => (engineTried = done)),
    sound: !prefs.get("muted", false),
  }).catch(() => {});
// On play.throwingwood.com, the first time: the settings this browser kept on
// throwingwood.com (src/net/handoff.ts), before anything here reads them. Never in
// another site's frame (the embed keeps nothing).
if (config.mode !== "embed") await takeOldStorage();
// The social release's switches (src/net/social.ts): one ask of /versions.json, every
// part off until it answers, and off on any failure. The embed asks too, for the one
// part it shows (a replay's emotes), and keeps nothing.
if (config.mode === "embed") startSocial({ keep: false });
else {
  startSocial();
  // the served badge list (/badges.json, src/net/badge-list.ts) once badges are on: the
  // board, a player's sheet (an observer's too) and the moment draw from it
  socialReady()
    .then(() => {
      if (socialOn("badges")) loadBadgeList();
    })
    .catch(() => {});
}
const ui = document.getElementById("ui")!;
const attachInput = config.mode !== "embed" ? gameInput(ui) : null;
const canvas = document.getElementById("pitch");
const params = new URLSearchParams(location.search);
const watching = params.get("watch") === "1";
// /p/<code>?observe=1: watch a shared pitch without taking a seat (docs/OBSERVER.md)
const observing = params.get("observe") === "1";
// The whole pitch in the thrower's view (src/game/pitch-view.ts; the default since web
// 1.39.0 on a computer and a tablet, the owner, 2026-12-04; a phone's default is the
// engine's aim camera since 1.41.2, his pick the same day): ?view=off keeps the engine's
// aim camera on this device, ?view=pitch the whole pitch, ?view=auto goes back to the
// default for the device.
{
  const asked = params.get("view");
  if (asked === "off") prefs.set("view", "off");
  else if (asked === "pitch") prefs.set("view", "whole");
  else if (asked === "auto") prefs.set("view", null);
}
// The throw drawn as a hand (render/throw-hand.ts), a trial: ?throw=hand turns it on for
// this device, ?throw=bar goes back to the bar.
if (!params.has("variant") && !config.stage4) {
  const asked = params.get("throw");
  if (asked === "hand") prefs.set("throwShow", "hand");
  else if (asked === "bar") prefs.set("throwShow", null);
}
// Watching the other side throw (engine 1.13.2's watch cameras): the director, "tv", cuts
// between three angles by default; ?cam=near, side or target holds one on this device,
// ?cam=off keeps the engine's end camera, ?cam=tv goes back to the default.
{
  const asked = params.get("cam");
  if (["near", "side", "target", "off"].includes(asked!))
    prefs.set("cam", asked);
  else if (asked === "tv") prefs.set("cam", null);
}
// The test hooks (window.__kubb, the ?pitchserver= and ?api= overrides, the testTogo,
// testMakePitch and testMoment prefs) are this machine's only: on 127.0.0.1 and localhost, where ?test=1 is implied.
// The production site never honours ?test=1, so nobody can turn them on there.
const testing =
  location.hostname === "127.0.0.1" || location.hostname === "localhost";
// a local browser test that is not about the throw to go starts its matches without
// it (the `testTogo` pref, set by tests/game/browser.mjs; honoured only where
// `testing` is)
const togoOff = testing && prefs.get("testTogo", null) === "off";
// and one not about making a pitch makes a new one without the card that asks its
// scene, who can find it and a PIN (2.1.2; the `testMakePitch` pref, likewise)
const makeOff = testing && prefs.get("testMakePitch", null) === "off";
// and one not about badges ends its matches on the winner card, with no badge moment
// before it (the `testMoment` pref, likewise)
const momentOff = testing && prefs.get("testMoment", null) === "off";

// The anonymous counts (src/net/counts.ts, docs/ANALYTICS.md): sent only by the deploy
// build on the game's own host; a local test reads what would have gone in `counted`.
// The embed counts nothing (another site's readers).
const counted: any[] = [];
if (config.mode !== "embed")
  startCounts(config.counts, {
    onCount: (kind: string, name: string) => {
      // an error report's breadcrumbs (src/net/crumbs.ts) are the counts' names too
      crumb(kind === "screen" ? "screen" : "count", name);
      if (testing) counted.push(`${kind}:${name}`);
    },
  });
const count = counter();
// the page carries the loading card from its first paint (src/site/layout.ts LOADING);
// the game's home has none (its menu is up from the first paint), so a card that is
// never shown stands in for it
const loading =
  ui.querySelector("[data-test=loading]") ??
  (config.mode === "home" ? h("div") : null) ??
  ui.appendChild(
    h(
      "div.loading",
      { "data-test": "loading", role: "status" },
      h("h1.display.loading-title", "Kubb", h("span", "Throwing Wood")),
      h("p.loading-text", "Setting out the pitch..."),
    ),
  );

function fail(
  err: Record<string, any>,
  begun = document.body.dataset.ready === "1",
) {
  console.error(err);
  loading.remove();
  const box = h(
    "div.card.error",
    { role: "alert", "data-test": "error" },
    h(
      "h2.display",
      begun ? phrase("The game stopped") : phrase("The pitch didn't load"),
    ),
    h(
      "p",
      begun
        ? phrase(
            "Something went wrong in this browser. Reload the page to go on.",
          )
        : phrase(
            "Something went wrong starting the game in this browser. Reload the page to try again.",
          ),
    ),
    h("p.detail", String(err && err.message ? err.message : err)),
    h(
      "div.row",
      button(phrase("RELOAD"), reload, "go"),
      // (nowhere else to go from the home itself)
      config.mode === "home"
        ? null
        : button(phrase("HOME"), home, "quiet", { "data-test": "error-home" }),
    ),
  );
  ui.append(h("div.scrim", box));
}

// A shared pitch (or watching one) with no network: the installed game opened offline
// (docs/CLIENT.md "Installed and offline"). The match against the computer and
// practice play from the cache; a pitch needs the pitch server. TRY AGAIN reloads (no
// reload of its own on "online": Chromium fires it on a page that loads offline).
function offlinePitch() {
  const box = h(
    "div.card",
    { role: "alert", "data-test": "offline" },
    h("h2.display", phrase("You are offline")),
    h(
      "p",
      bot(
        "A pitch with friends needs the internet. You can still play the computer or practice.",
      ),
    ),
    h(
      "div.row",
      h(
        "a.btn.go",
        { href: `${location.pathname}?solo=1` },
        bot("PLAY THE COMPUTER"),
      ),
      h("a.btn", { href: "/practice/" }, phrase("PRACTICE")),
      button(phrase("TRY AGAIN"), reload, "quiet", {
        "data-test": "offline-retry",
      }),
    ),
  );
  ui.append(h("div.scrim", box));
}

const home = () => {
  goTo(homeOf(config));
};
// a game mode's Games on the game's home (/play/ where the home page is not it)
const modeGamesUrl = () =>
  `${homeOf(config) === "/" ? "/" : "/play/"}${TAB_HASH.games}`;

// Every engine the site carries, each made the first time it is asked for
// (docs/ENGINES.md). The page plays on the newest.
// The preview has its own engine. On a staged build the newest bundle serves Kubb and
// modes, an older 4.x one a mode's pitch with an app that has only it, while the old
// preview remains separate from Kubb.
const lessonPage =
  config.mode === "practice" &&
  (!!params.get("variant") ||
    (config.stage4 && params.get("lesson") === "hand"));
const variant =
  (pitchCode() || lessonPage) && !watching ? params.get("variant") : null;
const modeMinor = majorMinor(config.modeEngine?.version);
const previewMinor = config.stage4 && majorMinor(config.modePreview?.version);
const modeEngines = {
  ...(modeMinor ? { [modeMinor]: config.modeEngine } : {}),
  ...(config.stage4
    ? Object.fromEntries(
        Object.entries(config.engines ?? {}).filter(
          ([mm]) => mm !== modeMinor && mm.startsWith("4."),
        ),
      )
    : {}),
  ...(previewMinor
    ? { [previewMinor]: { ...config.modePreview, live: true } }
    : {}),
};
// the home's one call answers the modes too, once it is asked (bootHome)
let modesFirst = (own: () => Promise<any>) => own();
const access = availability({
  stage4: config.stage4,
  base: apiUrl,
  first: (own) => modesFirst(own),
});
const modesHere = (account: Record<string, any> | null) =>
  access
    .visible(account)
    .filter((id) => config.modeEngine?.modes?.includes(id));
const engines = makeRegistry({
  engines: variant ? modeEngines : config.engines,
  // on trial (docs/ENGINES.md): a bot's game for the accounts given one, and no other
  extra: variant ? null : config.experimental,
  newest: variant ? modeMinor : config.engine,
  create: ({
    luaUrl,
    wasmUrl = config.wasmUrl,
    runtimeUrl = null,
  }: Record<string, any>) =>
    Engine.create({
      sources: luaUrl,
      wasmUrl,
      runtimeUrl,
      client: clientLabel(config.version),
      location: LOCATION,
    }),
});
// the room's logic (a shared pitch's document, seats, staying in step) is the
// engine's too: src/net/lobby.ts, seats.ts and sync.ts call it, on the newest
// unless a call names another (a match on a live older engine, docs/ENGINES.md)
engines.onLoad((engine, mm) => {
  if (mm !== engines.newest) return useOlderEngine(engine);
  useRoomEngine(engine);
  // the site's served look (src/render/look.ts): the engine checks it, and only a look
  // it takes recolours the renderer; anything else keeps the build's colours
  takeServedLook({ engine });
});
// A mode and its lesson must wait for the account door before fetching Lua.
if (!variant && config.mode !== "embed" && config.mode !== "steam")
  engines.loadEngine(engines.newest).then(engineTried, engineTried);

// The Tournament's live neighbours (src/game/neighbours.ts): their worker, and the
// bundle it loads, the newest engine's, as the page's own engine does.
const neighbours = config.neighboursUrl
  ? {
      workerUrl: config.neighboursUrl,
      luaUrl: config.engines?.[engines.newest]?.luaUrl ?? config.luaUrl,
      wasmUrl: config.wasmUrl,
    }
  : null;

// The badge moment (socialOn("badges"); src/game/badge-flow.ts, docs/CLIENT.md
// "Badges"), or null when badges are off: the engine's work in a worker of its own on
// the newest engine's bundle (or on the page, `engine`, without one), the api's badge
// calls, and signing in from a guest's card.
let badgesCall: any = null;
function badgesEnv(engine: any) {
  if (!socialOn("badges") || !socialOn("accounts") || !apiUrl()) return null;
  // a local browser test not about badges plays its matches without the moment
  if (momentOff) return null;
  badgesCall ??= badgesCaller({
    workerUrl: config.badgesUrl ?? null,
    luaUrl: config.engines?.[engines.newest]?.luaUrl ?? config.luaUrl,
    wasmUrl: config.wasmUrl,
    engine,
  });
  const accounts = accountApi({ base: apiUrl() });
  return {
    call: badgesCall,
    api: badgesApi({ base: apiUrl() }),
    // what a pitch's match paid, asked after its end (src/net/pitch-chips.ts)
    chips: chipsApi({ base: apiUrl() }),
    accounts,
    // the sign-in sheet over the moment; resolves true once signed in
    signIn: () =>
      new Promise((resolve) => {
        openSignIn(ui, {
          api: accounts,
          turnstile: config.turnstile ?? null,
          // signing in closes the sheet first: the first answer is the one kept;
          // the page knows who it is now (and today's guest games go with them)
          onSignedIn: (acc: Record<string, any> | null) => {
            if (acc) setProfile(acc);
            resolve(true);
          },
          onClose: () => setTimeout(() => resolve(false), 0),
        });
      }),
  };
}

async function makeEngine() {
  if (!engines.newest) throw new Error("this build has no Lua sources");
  const [engine] = await Promise.all([
    engines.loadEngine(engines.newest),
    document.fonts?.load('900 40px "Londrina Solid"').catch(() => null),
  ]);
  return engine;
}

// The embed: no menu, no sound but the emotes' (src/game/emote-sound.ts: no knocks),
// no how-to, nothing sent; the engine only when there is a replay to play.
async function bootEmbed() {
  const made = await startEmbed({
    ui,
    code: embedCode(),
    n: gameInHash(location.hash),
    apiUrl: apiUrl(),
    engines,
    sound: new Sound(config.sounds || "/sounds/", { knocks: false }),
    makeGame: async () => {
      const engine = await makeEngine();
      const cards = new Cards(ui);
      const game = new Game({
        engine,
        canvas,
        ui,
        sound: null,
        cards,
        neighbours,
      });
      game.onError = fail;
      game.start();
      return game;
    },
  });
  loading.remove();
  if (testing) window.__kubb = { config, engines, embed: made };
  document.body.dataset.ready = "1";
}

// /settings/: the device's settings (src/ui/settings.ts) from the web game's page,
// the same rows as MENU's. No game: the engine is loaded for the name row only (its
// names.* calls, src/game/names.ts).
async function bootSettings() {
  const engine = await makeEngine();
  const names = namesOf(engine);
  await socialReady();
  // signed in with a profile, Settings has no name row (src/game/profile.ts): asked
  // first, for a moment at most, so the guest's name row does not show and then go
  loadProfileOnce();
  await Promise.race([
    profileAsked,
    new Promise((done) => setTimeout(done, switchWaitMs)),
  ]);
  loading.remove();
  openSettingsPage(ui, {
    hand4: config.stage4,
    home,
    names,
    release: config.release,
    onWrong: apiUrl() ? translationReport : null,
    engine: engineChoice,
  });
  count.screen("/settings");
  if (testing) window.__kubb = { config, engine, names, counted };
  document.body.dataset.ready = "1";
}

// Settings, "Using engine" (src/game/engine-choice.ts)
const engineChoice = {
  row: () => engineRow(engines, config),
  pick: pickEngine,
};

// Settings, "Does a translation sound wrong?": the feedback card, with no game open
const translationReport = () =>
  openReport(ui, { translation: true, config, url: apiUrl() });

// The account the You and Settings tabs show (src/ui/account.ts accountModel), made
// each time one of them opens, while accounts are on (socialOn("accounts")); else null.
// The account's calls go to the page's own /api, with its cookie (src/net/account.ts).
// onAccount(account|null) hears each change besides the page's profile name.
// backyard: { load(id), changed(b) }, the home's own copy of it (else the api is asked).
function accountRows(
  engine: any,
  names: any,
  onAccount: any = null,
  backyard: any = null,
) {
  return (dev: any) =>
    socialOn("accounts") && config.apiUrl
      ? accountModel({
          root: ui,
          api: accountApi({ base: config.apiUrl }),
          names,
          engine,
          turnstile: config.turnstile ?? null,
          device: dev,
          backyard,
          // the page's profile name follows what the account shows
          onAccount: (a: Record<string, any> | null) => {
            setProfile(a);
            onAccount?.(a ?? null);
          },
          badges: socialOn("badges")
            ? badgesApi({ base: config.apiUrl })
            : null,
          pitches: socialOn("pitches")
            ? findingApi({ base: config.apiUrl })
            : null,
          chips: socialOn("badges") ? chipsApi({ base: config.apiUrl }) : null,
          pitchHref: (code) => `/p/${code}${carryLocal()}`,
        })
      : null;
}

// /signin/: the link in a sign-in mail (src/ui/signin.ts). The engine only for the
// player card a first sign-in makes.
async function bootSignInPage() {
  await socialReady();
  loading.remove();
  await bootSignIn(ui, {
    on: socialOn("accounts") && !!config.apiUrl,
    api: config.apiUrl ? accountApi({ base: config.apiUrl }) : null,
    engine: () => makeEngine(),
    names: namesOf,
    deviceName: (names: any) => loadName(prefs, names),
    setDeviceName: (names: any, t: string) => saveName(prefs, names, t),
    home,
  });
  if (testing) window.__kubb = { config, counted };
  document.body.dataset.ready = "1";
}

// /tv/#<code>: a phone signs in an Apple TV (src/ui/tv-signin.ts). No engine.
async function bootTvPage() {
  await socialReady();
  loading.remove();
  await bootTvSignIn(ui, {
    on: socialOn("accounts") && !!config.apiUrl,
    api: config.apiUrl ? accountApi({ base: config.apiUrl }) : null,
    turnstile: config.turnstile ?? null,
    home,
  });
  if (testing) window.__kubb = { config };
  document.body.dataset.ready = "1";
}

// /t/<TAG>: what a tag names (src/ui/tag-page.ts), from GET /api/tag/<TAG>. The engine
// only for a player's badges and avatar names, or for WATCH, which plays a kept game's
// replay on this page over a Game made then (as the embed does).
async function bootTag() {
  await socialReady();
  loading.remove();
  let game: any = null;
  let player: any = null;
  let emoteSound: any = null;
  const shown = await bootTagPage(ui, {
    on: socialOn("accounts") && !!apiUrl(),
    // the viewer's sign-in goes along: "5 games with you" is theirs
    api: apiUrl()
      ? tagApi({ base: apiUrl(), credentials: "same-origin" })
      : null,
    tag: tagInPath(location.pathname),
    engine: () => makeEngine(),
    sceneNames: (engine) => kingChoices(engine),
    // the served list, as everywhere (it has badges the engine does not: First 100)
    badgeList: async (engine) => {
      await loadBadgeList().catch(() => null);
      const r = engine.call("badges.list", {}) ?? null;
      return badgeList(r?.badges ? r : (r?.value ?? null));
    },
    watch: async (data: any, back: () => void) => {
      const engine = await makeEngine();
      if (!isReplay(data)) return { problem: problemText("old") };
      if (!game) {
        game = new Game({
          engine,
          canvas,
          ui,
          sound: null,
          cards: new Cards(ui),
          neighbours,
        });
        game.onError = fail;
        game.start();
      }
      const p: any = await startReplay({
        data,
        engines,
        game,
        // the emotes' sounds only, as the embed (no knocks)
        sound: (emoteSound ??= new Sound(config.sounds || "/sounds/", {
          knocks: false,
        })),
        root: ui,
        close: () => {
          player?.destroy();
          player = null;
          back();
        },
      });
      if (!p) return { problem: problemText("old") };
      if (p.problem) return { problem: problemText(p.problem) };
      player = p;
      count.screen("/replay");
      if (testing) (window.__kubb ??= {}).replay = p;
      return { ok: true };
    },
    home,
    go: (code) => location.assign(`/t/${code}${carryLocal()}`),
  });
  if (testing) window.__kubb = { config, counted, tag: shown };
  document.body.dataset.ready = "1";
}

// A link's query: `query`, and the local test overrides this page carries on (127.0.0.1 and localhost).
function carryLocal(query = "") {
  const carry = [
    query,
    ...["pitchserver", "api", "social"]
      .filter((k) => testing && params.get(k))
      .map((k) => `${k}=${encodeURIComponent(params.get(k)!)}`),
  ]
    .filter(Boolean)
    .join("&");
  return carry ? `?${carry}` : "";
}

// ---------- the game's home ----------

// The game's home (play.throwingwood.com/), Pick a pitch since 3.0 polish (Jamie,
// 2026-12-11: "the first screen is Pick a pitch, one ranked list with the Backyard
// first"): the page draws the title, NEW PITCH, the field, the filters and the Backyard
// row from its first paint (src/site/landing.ts homeScreen); src/ui/pick-pitch.ts fills
// in the list from the api. No match plays behind it any more. The engine is loaded in
// the background only for the house pitches' names and the names in Your games.
async function bootHome() {
  count.screen("/home");
  const root = document.querySelector("[data-test=home]");
  const carry = carryLocal().replace(/^\?/, "");
  const solo = (() => {
    try {
      if (!soloKept(prefs.get("solo", null))) return FIRST_MATCH;
      return soloSaved();
    } catch {
      return prefs.get("solo", null);
    }
  })();
  let accountsOn = false;
  let gamesShow = (_account?: any) => {};
  // the engine, for the house pitches' names and the profile's name checks
  const engineReady = makeEngine().catch((err) => {
    console.warn("The engine didn't load on the home:", err);
    return null;
  });
  const pick = root
    ? mountPickPitch(root, {
        base: apiUrl(),
        carry,
        // asked, and asked again every half minute, only while its tab shows
        shown: false,
        modes: !!config.modeEngine?.modes?.length,
        sceneName: (id) => sceneName(id) ?? id,
        saved: solo,
        level: solo?.computer ?? null,
        onSignIn: () => acct?.signIn(),
        openCard: (row: Record<string, any>) =>
          openPitchCard(ui, {
            code: row.code,
            api: apiUrl() ? findingApi({ base: apiUrl() }) : null,
            href: `/p/${row.code}${carryLocal()}`,
            onFaded: () => pick?.refresh(),
            onChanged: () => pick?.refresh(),
          }),
      })
    : null;
  // The tabs (src/ui/look/shell.tsx; web 3.1.1, Jamie 2026-12-14: "Just build it for
  // everyone."): PLAY first, over the Park at rest; Pick a pitch is the Pitches tab, and
  // #pitches (or #games, Your games over it) opens on it. The bars carry who is signed
  // in, the chips and the gear.
  const pitchQuery = (q: string) => `?${q}${carry ? `&${carry}` : ""}`;
  let acct: any = null;
  let account: any; // undefined until the api answers
  // settled once the account is heard, or there is none to hear (accounts off, no
  // answer): Settings opened at its own address waits for it to draw the account's rows
  let knowAccount = (_account?: any) => {};
  const accountKnown = new Promise<any>((r) => (knowAccount = r));
  let earned: any = null; // the chips call's answer
  let locker: any = null; // the Locker tab while it is open
  // the Shop card's emote sounds (no knocks): one audio context for the page; the sound
  // setting (Settings writes it to prefs, even over an open Locker) is read again before
  // each play (the Locker's `muted`)
  let shopSound: any = null;
  const lockerSound = () =>
    (shopSound ??= new Sound(config.sounds || "/sounds/", { knocks: false }));
  // the account for the You tab and Settings, a fresh one each time either opens
  const accountFor = async () => {
    const eng = await engineReady;
    const names = eng ? namesOf(eng) : null;
    return accountRows(eng, names, (a: any) => acct?.set(a), {
      load: (whose: string) =>
        home.part("backyard", accountApi({ base: apiUrl() }).backyard, {
          whose,
        }),
      changed: (b: any) => home.setBackyard(b),
    })(prefsDevice(prefs, names, config.stage4));
  };
  // Home's calls are one (src/net/home.ts): the parts below read its answer
  const home = homeCall({ base: apiUrl() });
  modesFirst = home.modes;
  const shell = mountShell(ui, {
    pick: root,
    onTab: (id: string) => pick?.setShown(id === "pitches"),
    wideQuery: WIDE_QUERY,
    pitchHref: (q) => `/p/${makePitchCode()}${pitchQuery(q)}`,
    park: (canvas: any) =>
      requestAnimationFrame(() => {
        openingPark(canvas, { still: true });
      }),
    // the game modes (docs/MODES.md "Home")
    onMode: (id: any) => {
      looking = modes.find((m) => m.id === id)?.locked ? id : null;
      if (!looking) pickMode(id);
      showModes();
    },
    onModeLevel: (id: string, level: string) => {
      setModeLevel(id, level);
      showModes();
    },
    onHow: (mode: Record<string, any>) =>
      openHow(
        mode.mod,
        ui,
        allOptions(optionsOfMode(mode.id), modeOptions(mode.id)),
      ),
    signIn: () => acct?.signIn(),
    // Settings over the tabs (src/ui/look/settings.tsx): the device's settings, and the
    // account's rows while signed in
    openSettings: (
      host: any,
      { onBack, onClose }: { onBack?: any; onClose?: any },
    ) => {
      let page: any = null;
      let closed = false;
      Promise.all([engineReady, accountKnown])
        .then(([eng]) => Promise.all([eng, account ? accountFor() : null]))
        .then(([eng, model]) => {
          if (closed) return;
          page = openSettingsTab(host, {
            dev: prefsDevice(prefs, eng ? namesOf(eng) : null, config.stage4),
            model,
            release: config.release?.text
              ? { text: config.release.text }
              : null,
            engine: engineChoice,
            onBack,
            onWrong: apiUrl() ? translationReport : null,
            onClose: (why: string) => {
              closed = true;
              if (why !== "tab" && why !== "back") onClose?.(why);
            },
          });
        });
      return {
        close: (why: any) => {
          closed = true;
          page?.close(why);
        },
      };
    },
    open: {
      you: async (
        host: any,
        {
          onClose,
          first = false,
          show,
          settings,
        }: { onClose?: any; first?: boolean; show?: any; settings?: any },
      ) => {
        const model = await accountFor();
        if (!model) return null;
        return openYouTab(host, {
          model,
          first,
          onClose,
          onBadges: () => show("badges"),
          onGames: () => {
            show("pitches");
            location.hash = "#games";
          },
          onSettings: settings,
        });
      },
      games: async (host: any) => {
        const mode = modes.find((m) => m.id === pickedMode());
        if (!mode?.id || mode.locked) return null;
        // the newest, waited for a moment: else what the page already has
        let page: any = null;
        const asked = askOnline(mode.id);
        await Promise.race([
          asked,
          new Promise((done) => setTimeout(done, 2500)),
        ]);
        const push = webPush({ base: apiUrl() });
        const props: Record<string, any> = {
          mode,
          games: gamesOf(mode.id),
          playHref: `/p/${makePitchCode()}${pitchQuery(`solo=1&variant=${mode.id}&play=1`)}`,
          notices: {
            state: apiUrl() ? noticesNow(account, push) : null,
            onSet: async (on: boolean) => {
              let got;
              try {
                got = await setNotices(on, {
                  push,
                  api: accountApi({ base: apiUrl() }),
                  account,
                });
                if (got.account) account = got.account;
              } catch {
                got = null;
              }
              props.notices = {
                ...props.notices,
                state: got?.state ?? props.notices.state,
                failed: !got,
              };
              page?.update({ ...props });
            },
          },
        };
        // allowed here before: this browser may have been taken off the account since
        if (props.notices.state === "on") push.enable();
        page = element(GamesScreen, props);
        const { el } = page;
        host.append(el);
        // an answer later than that comes into the open page
        asked.then(() => {
          props.games = gamesOf(mode.id);
          page?.update({ ...props });
        });
        return {
          close: () => {
            page.unmount();
            page = null;
            el.remove();
          },
        };
      },
      badges: async (host: any, { onClose }: { onClose?: any }) => {
        let tab: any = null;
        // a newer answer heard before the tab is drawn is the one it opens with
        let latest: any = null;
        const [kept, eng] = await Promise.all([
          // the kept badges at once; a newer answer redraws the tab
          badgesApi({ base: apiUrl() }).mine({
            cached: true,
            onFresh: (m: any) => {
              if (!m) return;
              latest = m;
              tab?.update(m);
            },
          }),
          engineReady,
          loadBadgeList(),
        ]);
        let defs: any = null;
        try {
          const r = eng?.call("badges.list", {}) ?? null;
          defs = r?.badges ? r : (r?.value ?? null);
        } catch {
          defs = null;
        }
        const list = badgeList(defs);
        const mine = latest ?? kept;
        if (!mine || !list) return null;
        // the game modes' badges, for who has a mode: they come in under Kubb's, or, with a
        // mode picked on the home, its own first. Those are waited for a moment, so the page
        // does not open on Kubb's and then move
        const has = modesHere(account);
        const first = has.includes(pickedMode()) ? pickedMode() : null;
        const asked = has.length
          ? home
              .part(
                "modeBadges",
                () => findingApi({ base: apiUrl() }).modeBadges(),
                { whose: account?.id },
              )
              .catch((err) => {
                console.warn("The modes' badges didn't load:", err);
                return null;
              })
          : null;
        const modes = first
          ? await Promise.race([
              asked,
              new Promise((done) => setTimeout(done, 1500, null)),
            ])
          : null;
        const opened = openBadgesTab(host, {
          list,
          mine: latest ?? mine,
          first,
          modes,
          onClose,
        });
        tab = opened;
        if (!modes) asked?.then((answer) => answer && opened.setModes(answer));
        return opened;
      },
      // shop: open on the whole shop; emote: an emote to open on its card (both from
      // the gift card; not `show`, which is the shell's own)
      locker: async (
        host: any,
        {
          onClose,
          shop = false,
          emote = null,
        }: { onClose?: any; shop?: boolean; emote?: any },
      ) => {
        // the served list too: the first 100 players' badge and its like are only there
        const [eng] = await Promise.all([
          engineReady.catch(() => null),
          loadBadgeList(),
        ]);
        let defs: any = null;
        try {
          const r = eng?.call("badges.list", {}) ?? null;
          defs = r?.badges ? r : (r?.value ?? null);
        } catch {
          defs = null;
        }
        const named = new Map(
          (badgeList(defs)?.badges ?? []).map((b: Record<string, any>) => [
            b.id,
            b.name,
          ]),
        );
        locker = openLockerTab(host, {
          api: emotesApi({ base: apiUrl() }),
          useHere: () => findingApi({ base: apiUrl() }).useHere(),
          shop,
          show: emote,
          sound: lockerSound(),
          muted: () => !!prefs.get("muted", false),
          chips: earned,
          mostUsed: account?.emotes ?? null,
          badgeName: (id) => named.get(id),
          onClose: (why: any) => {
            locker = null;
            onClose?.(why);
          },
          onChanged: (mine: Record<string, any>, { id }: { id?: any } = {}) => {
            if (!id) return emotesFavSaved(mine);
            emotesBought(id);
            // the top bar's balance is the page's one: it counts down at once from
            // the purchase's own answer, then the chips call settles it
            if (earned && Number.isFinite(mine?.balance)) {
              earned = { ...earned, balance: mine.balance };
              showWho();
            }
            loadChips();
          },
        });
        return locker;
      },
    },
  });
  // Visiting a pitch by invitation is independent of the first-game Home menu.
  let modes: any[] = [];
  let modesKey: any = null; // whose they are
  let modesTries = 0; // asked again after a failure, this many times
  // A locked mode the player looks at. It is not picked: Home comes back to Kubb.
  let looking: any = null;
  const shownMode = () => looking ?? pickedMode();
  // the games with other people the api last listed, by mode, and asking again
  let online: Record<string, any> = {};
  async function askOnline(id: string) {
    if (!account || !apiUrl()) return;
    const whose = account.id;
    const got = await loadOnline(findingApi({ base: apiUrl() }), id);
    if (!got || whose !== account?.id) return;
    online[id] = got;
    showModes();
  }
  // The same for the home itself: the first page of them, out of its one call. The Games
  // tab asks for the rest.
  async function readOnline(id: string) {
    if (!account || !apiUrl()) return;
    const whose = account.id;
    const got =
      (await homeOnline(home, id, whose)) ??
      (await loadOnline(findingApi({ base: apiUrl() }), id));
    if (!got || whose !== account?.id || online[id]) return;
    online[id] = got;
    showModes();
  }
  // what a mode's engine lets a player pick before a game, from the build (the home runs
  // no modes' engine)
  const optionsOfMode = (id: string | number | null) =>
    config.modeEngine?.options?.[id!] ?? [];
  const botsName = ({ level, rivals }: { level?: any; rivals?: any }) =>
    rivals > 1
      ? sentence`You vs ${rivals} ${botName(level)}s`
      : sentence`You vs ${botName(level)}`;
  // the games of a mode for its Games tab, newest first
  const gamesOf = (id: string | null) => {
    const at = (t: any) =>
      new Date(t).toLocaleDateString(localeFor("en-US"), {
        month: "short",
        day: "numeric",
      });
    const row = (
      g: Record<string, any>,
      open: boolean,
    ): Record<string, any> => ({
      key: g.id,
      at: g.at,
      open,
      href: open
        ? `/p/${makePitchCode()}${pitchQuery(`solo=1&variant=${id}&play=1&resume=1`)}`
        : null,
      name: botsName(g),
      line: withOptions(g.brief, optionsOfMode(id), g.options),
      when: at(g.at),
    });
    const kept = keptModeGame(id);
    const others = onlineRows({
      ...online[id!],
      here: finishedModeGames(id).map((g) => g.sent),
      bot: botName,
      words: (line, picked) => withOptions(line, optionsOfMode(id), picked),
      href: modeHref(id),
    }).map((g) => ({ ...g, when: at(g.at) }));
    return [
      ...(kept ? [row(kept, true)] : []),
      ...finishedModeGames(id).map((g) => row(g, false)),
      ...others,
    ].sort((a, b) => b.at - a.at);
  };
  function showModes() {
    // one that opened while it was looked at is picked now
    if (looking && modes.some((m) => m.id === looking && !m.locked)) {
      pickMode(looking);
      looking = null;
    }
    const now = modes.find((m) => m.id === shownMode()) ?? null;
    if (now && !now.locked && now.id)
      pick?.setMode(
        now.id,
        `${now.home?.place ?? now.name} · ${now.home?.line ?? PICK_WORDS.youVs(botName(modeLevel(now.mod)) ?? "")}`,
      );
    else pick?.setMode(null);
    shell.set({
      modes,
      mode: now?.id ?? null,
      modeLevel: modeLevel(now?.mod),
      // those that wait for this player
      toFinish:
        now?.id && !now.locked
          ? gamesOf(now.id).filter((g) => g.open && g.yours !== false).length
          : 0,
    });
  }
  const modesRetryMs = [2000, 8000, 30000];
  addEventListener("online", () => loadModes(false));
  if (config.stage4) addEventListener("offline", () => loadModes());
  let checkingHistory: any = null;
  // at once with what the device knows, and again once the api has said what is paused
  function loadModes(kept = true) {
    access.refresh({ kept }).then(drawModes);
    return drawModes();
  }
  // The paused modes with a game under way with somebody else, and its address: a game
  // that was started can always be finished. Asked once for each set of paused modes.
  let waiting: Record<string, any> = { key: null, whose: null, games: {} };
  const modeHref = (id: any) => (code: any) =>
    `/p/${code}${pitchQuery(`variant=${id}`)}`;
  async function askPaused(whose: any) {
    const paused = config.stage4
      ? (config.modeEngine?.modes ?? []).filter((id: string | null) =>
          access.disabled(id),
        )
      : [];
    const key = `${whose}:${paused.join()}`;
    if (key === waiting.key) return;
    const mine: Record<string, any> = (waiting = {
      key,
      whose,
      games: whose === waiting.whose ? waiting.games : {},
    });
    if (!whose || !apiUrl() || !paused.length) return;
    const got = await Promise.all(
      paused.map((id: string) =>
        homeOnline(home, id, whose, { whole: true })
          .then(
            (page) => page ?? loadOnline(findingApi({ base: apiUrl() }), id),
          )
          .catch(() => null),
      ),
    );
    if (mine !== waiting) return;
    mine.games = Object.fromEntries(
      paused
        .map((id: any, i: number) => [
          id,
          (got as Record<string, any>)[i] &&
            underWay((got as Record<string, any>)[i], modeHref(id)),
        ])
        .filter(([, href]: any[]) => href),
    );
    if (Object.keys(mine.games).length) drawModes();
    // one that did not answer is asked for again the next time the modes are drawn
    if (got.some((g) => !g)) mine.key = null;
  }
  async function drawModes() {
    const whose = account?.id ?? null;
    askPaused(whose).catch(() => {});
    if (!access.returning() && whose && apiUrl() && checkingHistory !== whose) {
      checkingHistory = whose;
      // Kubb's games and the modes', one under way too: a friend's link may have been
      // this player's first game, and Home is the way back to it
      const found = (games: any) => {
        if (account?.id !== whose || !games?.length || access.returning())
          return;
        prefs.set("playedMatch", true);
        loadModes();
      };
      const finding = findingApi({ base: apiUrl() });
      const first = (id: string, own: () => Promise<any>) =>
        homeGames(home, id, whose).then(async (page) =>
          found(page ? page.games : await own()),
        );
      Promise.all([
        first("kubb", async () => {
          const own = await accountApi({ base: apiUrl() }).games();
          return own.games;
        }),
        ...(config.modeEngine?.modes ?? []).map((id: string) =>
          first(id, () => finding.modeGames(id, { pages: 1 })),
        ),
      ]).catch(() => {
        if (checkingHistory === whose) checkingHistory = null;
      });
    }
    // (a game found on another device makes a returning player of one new to this one)
    shell.set({ returning: access.returning() });
    const here = modesHere(account);
    const active = access.returning() ? here : [];
    // A rollout can stop new games without stranding a game in progress.
    // Its card only opens the saved game; it cannot create a new pitch.
    const resumeOnly = config.stage4
      ? (config.modeEngine?.modes ?? []).filter(
          (id: string) =>
            !active.includes(id) &&
            (!!keptModeGame(id) || !!waiting.games[id!]),
        )
      : [];
    // a brand-new player sees the others too, locked (docs/MODES.md "Who may open one")
    const locked = here.filter(
      (id) => !active.includes(id) && !resumeOnly.includes(id),
    );
    const ids = [...active, ...locked, ...resumeOnly];
    const key = `${whose}:${active.join()}:${locked.join()}:${resumeOnly.join()}`;
    if (key === modesKey) return;
    modesKey = key;
    online = {};
    const mods = await Promise.all(
      ids.map((id) =>
        loadMode(id).catch((err: any) => {
          console.warn("A game mode didn't load:", err);
          return null;
        }),
      ),
    );
    if (key !== modesKey) return;
    // one whose code could not be fetched is asked for again: soon, then less soon, and
    // when the network is back
    if (mods.every(Boolean)) modesTries = 0;
    else {
      modesKey = null;
      if (modesTries < modesRetryMs.length)
        setTimeout(loadModes, modesRetryMs[modesTries++]);
    }
    const had = modes.length;
    modes = mods.some(Boolean)
      ? [
          KUBB_MODE,
          ...mods
            .filter(Boolean)
            .map(access.present)
            .map((mod) => ({
              beta: mod.beta,
              resumeOnly: resumeOnly.includes(mod.id),
              locked: locked.includes(mod.id),
              // (a game against the computer is the card's own to resume)
              resumeHref: keptModeGame(mod.id) ? null : waiting.games[mod.id],
              id: mod.id,
              name: mod.name,
              get line() {
                return mod.line;
              },
              get about() {
                return mod.about;
              },
              art: mod.art,
              home: mod.home,
              how: !!mod.how,
              mod,
            })),
        ]
      : [];
    if (!modes.length && !had) return;
    showModes();
    for (const m of modes)
      if (m.id && !m.locked) readOnline(m.id).catch(() => {});
  }
  const who = () => whoFrom(account);
  // the tabs there are: Locker and Badges with their switches (chips shown as the
  // profile shows them, src/net/chips.ts chipsShown)
  const tabsNow = () =>
    tabsFor(who().state).filter(
      (id) =>
        (id !== "badges" || socialOn("badges")) &&
        (id !== "locker" ||
          (socialOn("badges") &&
            chipsShown(earned, socialOn("chips")) &&
            (socialOn("emotes") || earned?.preview === true))),
    );
  const showWho = () =>
    shell.set({
      who: who(),
      returning: access.returning(),
      chips: chipsShown(earned, socialOn("chips"))
        ? (earned.balance ?? 0)
        : null,
      today: chipsShown(earned, socialOn("chips"))
        ? (earned.today ?? null)
        : null,
      modesToday: chipsShown(earned, socialOn("chips"))
        ? Object.fromEntries(
            (earned.modes ?? []).map((m: Record<string, any>) => [
              m.variant,
              m.today,
            ]),
          )
        : null,
      tabs: tabsNow(),
    });
  let chipsAsked = 0;
  let chipsHeard = false; // the chips call has answered (or failed): the tabs are known
  async function loadChips() {
    const asked = ++chipsAsked;
    if (!account || !socialOn("badges")) {
      earned = null;
      showWho();
      return;
    }
    try {
      // the kept chips at once, asked again behind them (src/net/read-cache.ts)
      const answer = await chipsApi({ base: apiUrl() }).mine({
        cached: true,
        onFresh: (fresh: any) => {
          if (asked !== chipsAsked) return;
          earned = fresh ?? null;
          showWho();
          locker?.update({ chips: earned });
        },
      });
      if (asked === chipsAsked) earned = answer ?? null;
    } catch {
      /* no answer: the bars show no chips */
    }
    if (asked === chipsAsked) {
      chipsHeard = true;
      showWho();
      locker?.update({ chips: earned });
    }
  }
  // The gift card (web 3.2; src/ui/look/gift.tsx, API.md "Gifts"): the gifts of chips
  // and emotes paid to the account and not seen yet, asked once the account is heard and
  // again when the page comes back into view (at most every five minutes: a home left
  // open for days still hears of a gift), shown over the home once nothing else is over
  // it (the opening, a sheet, Your games). A gift whose emote has no catalog yet waits,
  // unseen, for the next ask. Either button marks every gift shown seen, on every device; OPEN THE
  // SHOP opens the Locker on the shop, SEE IT IN THE LOCKER the Locker on the emote's card.
  const GIFTS_AGAIN_MS = 5 * 60_000;
  let giftsAsked = { id: null, at: 0 }; // the account last asked for, and when
  let giftsBusy: any = null; // the account being asked for, or whose card waits or shows
  async function offerGifts() {
    // (asked at most every five minutes, and it keeps the player's Backyard open)
    if (account) home.start();
    if (!account || !socialOn("badges") || !apiUrl()) return;
    const whose = account.id;
    if (giftsBusy === whose) return;
    if (giftsAsked.id === whose && Date.now() - giftsAsked.at < GIFTS_AGAIN_MS)
      return;
    giftsBusy = whose;
    giftsAsked = { id: whose, at: Date.now() };
    const again = () => {
      if (giftsAsked.id === whose) giftsAsked = { id: null, at: 0 };
    };
    const done = () => {
      if (giftsBusy === whose) giftsBusy = null;
    };
    try {
      await askGifts(whose, again, done);
    } catch (err) {
      done();
      throw err;
    }
  }
  // again(): ask at the next chance, not in five minutes; done(): no card waits or shows
  async function askGifts(
    whose: any,
    again: (...args: any[]) => any,
    done: (...args: any[]) => any,
  ) {
    const api = newsApi({ base: apiUrl() });
    let answer: any = null;
    try {
      // the chips' answer has them; an api from before that has its own call
      answer = await home.part("chips", () => api.mine(), { whose });
      if (answer && !Array.isArray(answer.news)) answer = await api.mine();
    } catch {
      again(); /* no answer: the gifts wait for the next look */
      return done();
    }
    const gifts = giftsOf(answer);
    if (!gifts.length || account?.id !== whose) return done();
    const cat = gifts.some((g) => g.emote)
      ? await emoteCatalog()
          .load()
          .catch(() => null)
      : null;
    // once the chips call has answered, so the Locker's tab, and so the go button, is
    // known
    const shown = await whenQuiet(
      () =>
        chipsHeard &&
        location.hash !== "#games" &&
        ["play", "pitches"].includes(shell.tab()),
      { stop: () => account?.id !== whose },
    );
    if (!shown) return done();
    if (!cat && gifts.some((g) => g.emote)) again();
    const lockerOn = tabsNow().includes("locker");
    const card = openGiftCard(ui, {
      gifts,
      balance: Number.isFinite(answer?.balance) ? answer.balance : null,
      cat,
      shop: lockerOn,
      locker: lockerOn,
      onChoose: (why: string, view: Record<string, any>) => {
        done();
        api
          .seen(view.ids)
          .then(() => loadChips())
          .catch(() => {
            /* not marked: the card shows again on the next load */
          });
        if (why === "shop") shell.show("locker", { shop: true });
        else if (why === "locker")
          shell.show("locker", { emote: view.items[0].emote.id });
      },
    });
    if (!card) done();
  }
  const lookAgain = () => {
    if (document.visibilityState === "visible") offerGifts();
  };
  document.addEventListener("visibilitychange", lookAgain);
  setInterval(lookAgain, GIFTS_AGAIN_MS + 1000);
  // Locked modes open as soon as this device has a finished game: one played in another
  // tab, or before the browser's back shows this page as it was.
  const unlockModes = () => {
    if (access.returning() && modes.some((m) => m.locked)) drawModes();
  };
  addEventListener("storage", unlockModes);
  addEventListener("pageshow", unlockModes);
  const backyard = () => ({
    line: backyardLine(solo, (id) => sceneName(id) ?? id),
    level: solo?.computer ?? "beginner",
  });
  shell.set({ solo: backyard() });
  let homeLanguage = language.code;
  language.subscribe(() => {
    if (homeLanguage === language.code) return;
    homeLanguage = language.code;
    shell.set({ solo: backyard() });
  });
  // who is signed in (src/ui/home-account.ts), while accounts are on; signed out,
  // Yours, Following and Played on ask to sign in
  socialReady().then(() => {
    accountsOn = socialOn("accounts") && !!apiUrl();
    // before anything of the account's is asked for: those reads wait for this answer
    if (accountsOn) home.start();
    if (config.stage4) loadModes();
    if (!accountsOn) {
      pick?.setSignedIn(false);
      knowAccount();
      return;
    }
    const heard = (a: any) => {
      const was = account;
      account = a ?? null;
      home.follow(account?.id ?? null);
      setProfile(account);
      pick?.setSignedIn(!!account);
      void showBackyard();
      gamesShow(account);
      if (!was !== !account || was?.id !== account?.id) earned = null;
      showWho();
      loadChips();
      loadModes();
      knowAccount();
      if (account) prefetchTabs();
      offerGifts();
    };
    // The player's own pitch: Play a friend and the list's first row go to it. It is the
    // same pitch for as long as the account is, so one that is known is not asked for again
    let yardOf: { whose: string; code: string } | null = null;
    const showBackyard = async () => {
      const whose = account?.id;
      let yard = whose && yardOf?.whose === whose ? yardOf : null;
      if (account?.card && !yard) {
        const { backyard } = accountApi({ base: apiUrl() });
        const got = await home
          .part("backyard", backyard, { whose })
          .catch(() => null);
        if (whose && got?.code) yard = { whose, code: got.code };
      }
      if (whose !== account?.id) return;
      yardOf = yard;
      pick?.setBackyard(yard?.code ?? null);
      shell.set({
        backyard: yard ? `/p/${yard.code}${carryLocal("pick=1")}` : null,
      });
    };
    // The You and Badges tabs' answers, asked once the home has drawn and the
    // browser is idle, one after another, so a tab opens on them at once
    // (src/net/read-cache.ts: an answer kept and fresh is not asked again).
    let prefetched: any = null;
    const prefetchTabs = () => {
      if (prefetched === account?.id) return;
      prefetched = account?.id;
      const idle = (fn: any) =>
        typeof requestIdleCallback === "function"
          ? requestIdleCallback(fn, { timeout: 3000 })
          : setTimeout(fn, 1500);
      idle(async () => {
        const base = apiUrl();
        if (!base || !account) return;
        try {
          if (socialOn("badges"))
            await badgesApi({ base }).mine({ cached: true });
          if (socialOn("pitches"))
            await findingApi({ base }).myPitches({ cached: true });
        } catch {
          /* the tab asks again when it opens */
        }
      });
    };
    mountHomeAccount({
      api: accountApi({ base: apiUrl() }),
      turnstile: config.turnstile ?? null,
      root: ui,
      // a first sign-in goes on to the You tab and the profile's editor
      openProfile: (_a: any, { first = false }: { first?: boolean } = {}) =>
        shell.show("you", { first }),
      onAccount: heard,
    })
      .then((a) => {
        acct = a;
      })
      .catch((err) => console.warn("The account status didn't show:", err))
      .finally(() => knowAccount());
  });
  // Your games (#games, src/ui/your-games.ts): signed in, the account's log; a guest,
  // this device's games of today
  let homeAccount: any = null;
  const openCard = (code: any) =>
    openPitchCard(ui, {
      code,
      api: apiUrl() ? findingApi({ base: apiUrl() }) : null,
      href: `/p/${code}${carryLocal()}`,
    });
  const games = mountYourGames(
    document.querySelector<HTMLElement>("[data-your-games]"),
    {
      api: apiUrl() ? accountApi({ base: apiUrl() }) : null,
      // the viewer's sign-in goes along: "14 games with you" is theirs
      tags: apiUrl()
        ? tagApi({ base: apiUrl(), credentials: "same-origin" })
        : null,
      finding: apiUrl() ? findingApi({ base: apiUrl() }) : null,
      me: () => ({
        signedIn: accountsOn ? profileSignedIn() : null,
        tag: homeAccount?.tag ?? null,
        king: profileKing(),
      }),
      guest: () => guestGamesToday(),
      onSignIn: () => acct?.signIn(),
      openPitch: ({ code }: { code?: any }) => openCard(code),
      sceneName: (id) => sceneName(id) ?? id,
      backyard: {
        href: `/p/?solo=1&play=1${carry ? `&${carry}` : ""}`,
        scene: solo?.scene ?? "day",
        line: backyard().line,
      },
    },
  );
  const showGames = () => {
    if (location.hash === "#games") games?.show();
  };
  // Your games is pushed as a page (src/ui/push.ts): it slides in from the right when
  // the address turns to #games and back out when it leaves, by its BACK or the
  // browser's. A class, not :target, shows it, so the list is still there to slide
  // from when the browser's back has already changed the address.
  const gamesEl = document.querySelector<HTMLElement>("[data-your-games]");
  // The page it covers is out of the keyboard's and a screen reader's reach meanwhile.
  const gamesOpen = (on: any) => {
    gamesEl?.classList.toggle("games-open", on);
    for (const el of gamesEl?.parentElement?.children ?? [])
      if (el !== gamesEl) (el as HTMLElement).inert = on;
  };
  let gamesFromList = false;
  gamesOpen(location.hash === "#games");
  addEventListener("hashchange", () => {
    const on = location.hash === "#games";
    if (!gamesEl || on === gamesEl.classList.contains("games-open")) {
      showGames();
      return;
    }
    if (on) gamesFromList = true;
    slide(
      () => {
        gamesOpen(on);
        if (on) {
          showGames();
          gamesEl.focus({ preventScroll: true });
        }
      },
      { back: !on },
    );
  });
  // its BACK goes back in the browser's history when the list opened it, so the
  // browser's back after it does not open it again
  gamesEl?.addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.("a.games-back");
    if (!a) return;
    e.preventDefault();
    if (gamesFromList) {
      gamesFromList = false;
      history.back();
    } else location.replace("#pitches");
  });
  onProfile(() => showGames());
  gamesShow = (account) => {
    homeAccount = account;
    showGames();
  };
  gamesAgain = showGames;
  showGames();
  const engine = await engineReady;
  if (engine) pick?.setHouse(houseNames(engine));
  if (testing) window.__kubb = { config, engine, pick, counted };
  document.body.dataset.ready = "1";
}

// The signed-in player's profile name (src/game/profile.ts), asked of the api once a
// page, while accounts are on; a match waits a moment for it at most (boot). Signed
// out, no profile or no answer: the guest's view.
let profileAsked = Promise.resolve(null);
let profileAsking = false;
function loadProfileOnce() {
  if (profileAsking || !socialOn("accounts") || !apiUrl()) return profileAsked;
  profileAsking = true;
  profileAsked = loadProfile(accountApi({ base: apiUrl() }));
  // matches that ended before anyone was known (an account's go in onSignedIn)
  profileAsked.then(() => {
    if (profileSignedIn() === false) settleGuests(apiUrl());
  });
  return profileAsked;
}

// Whether nobody here has played before: not on this device, nor the account signed in,
// which is asked once and only where the device knows of no throw. No answer in time is no
// reason to teach: it may be somebody who has played for a year.
async function newPlayer() {
  // (a build without the 4.0 modes calls everybody returning)
  if (!firstVisit(prefs) || (config.stage4 && access.returning())) return false;
  const soon = <T>(asked: Promise<T>) =>
    Promise.race([
      asked.catch(() => undefined),
      new Promise<undefined>((done) =>
        setTimeout(() => done(undefined), switchWaitMs),
      ),
    ]);
  if (!socialOn("accounts") || !apiUrl()) return true;
  await soon(loadProfileOnce());
  const signedIn = profileSignedIn();
  if (signedIn !== true) return signedIn === false;
  const games = await soon(accountApi({ base: apiUrl() }).everPlayed());
  if (games === false) return true;
  if (games) prefs.set("playedMatch", true);
  return false;
}

// A code that is no Kubb pitch: a mode's pitch whose link lost its `variant` opens in the
// mode. True when the page is on its way there.
async function openMode(code: string) {
  if (!config.stage4) {
    // The socket can answer before the signed-in profile names its modes.
    await Promise.race([
      loadProfileOnce(),
      new Promise((done) => setTimeout(done, switchWaitMs)),
    ]);
    if (!profileModes().length) return false;
  }
  if (!apiUrl()) return false;
  try {
    const rec = await findingApi({ base: apiUrl() }).pitchRecord(code);
    if (!rec?.variant) return false;
    goTo(pitchHref(code, rec.variant, { game: rec.game ?? null }));
    return true;
  } catch {
    return false;
  }
}

// "Play something else" on a pitch (src/modes/other.ts): the modes this build plays, and
// Kubb.
const others = {
  ids: () => (apiUrl() ? modesHere({ modes: profileModes() }) : []),
  // whether this build plays whatever a pitch may play: it carries the game modes
  any: () => !!apiUrl() && !!config.modeEngine?.modes?.length,
  // `after`: ms to wait first (Pitch.followTo)
  go: (code: string, id: string | null, { after = 0, ...opts } = {}) =>
    after
      ? goLater(pitchHref(code, id, opts), after)
      : goTo(pitchHref(code, id, opts)),
  async open(pitch: Pitch) {
    const here = { variant: pitch.variant, game: pitch.gameId };
    const mods = await Promise.all(
      others.ids().map((id) => loadMode(id).catch(() => null)),
    );
    const games = mods
      .filter(Boolean)
      .map(access.present)
      .flatMap((mod) => gameRows(mod, here));
    openOther(ui, [...(here.variant ? [KUBB_MODE] : []), ...games], {
      // a row is Kubb, a mode, or one of its games
      play: (id: any) =>
        pitch.playNext(
          id === KUBB_MODE.id
            ? {
                variant: "kubb",
                scene: previewOptions(prefs.get("pitchOptions", {})).scene,
              }
            : rowOf(id),
        ),
      staying: () => pitch.leftBehind(),
    });
  },
};

// A mode opens for everybody, a paused one only for what was begun before the pause: a game
// kept on this device, or a pitch's own link.
async function modeDoor(cards: any) {
  await switches();
  await Promise.all([loadProfileOnce(), access.refresh({ kept: true })]);
  const solo = params.get("solo") === "1" || lessonPage;
  loading.hidden = true;
  const mod = await openDoor(variant, {
    engine: !!config.modeEngine?.modes?.includes(variant),
    disabled: () => access.disabled(variant),
    returning: () =>
      solo
        ? !!keptModeGame(variant) || !!raceResult(variant)
        : params.get("make") !== "1",
    cards,
    home,
  });
  loading.hidden = false;
  return access.present(mod);
}

// Your games shown again (bootHome sets it; elsewhere nothing to show)
let gamesAgain = () => {};
// A guest's games of today go with them once they sign in (the Games board; src/net/
// guest-games.ts): each time the page learns someone is signed in.
onSignedIn((account) => {
  if (!socialOn("accounts") || !apiUrl()) return;
  if (account.id)
    resendPending(apiUrl(), account.id, {
      // a game mode's: Games lists it once
      onId: (
        id: string | null,
        apiId: string | undefined,
        message: Record<string, any>,
      ) => sentModeGame(modeOfRecord(message), id, apiId),
    });
  sendGuestGames({
    forAccount: account.id,
    url: apiUrl(),
    claim: (b: Record<string, any>) => badgesApi({ base: apiUrl() }).claim(b),
    onId: (g: Record<string, any>, apiId: string | undefined) =>
      sentModeGame(g.variant, g.game, apiId),
  })
    // Your games, open while they went, loads the log again with them in it
    .then((kept: number) => {
      if (kept > 0) gamesAgain();
    })
    .catch(() => {});
});

// The social switches, waited for at most switchWaitMs (src/net/social.ts).
const switchWaitMs = 1500;
const trialWaitMs = 5000; // for the account, on a device that picked an engine on trial

// the engine on trial this account picked (src/game/engine-choice.ts), loaded, or null:
// asked once the page knows who is signed in, or has waited its moment for it
const onTrial = async () => {
  if (!pickedEngine()) return null;
  await Promise.race([
    profileAsked,
    new Promise((done) => setTimeout(done, trialWaitMs)),
  ]);
  const mm = trialEngine(engines);
  return mm ? await engines.loadEngine(mm) : null;
};
const switches = () =>
  Promise.race([
    socialReady(),
    new Promise((done) => setTimeout(done, switchWaitMs)),
  ]);

async function boot() {
  if (config.mode === "home") return bootHome();
  if (config.mode === "embed") return bootEmbed();
  if (config.mode === "settings") return bootSettings();
  if (config.mode === "signin") return bootSignInPage();
  if (config.mode === "tag") return bootTag();
  if (config.mode === "steam") {
    await socialReady();
    loading.remove();
    const on = socialOn("accounts") && socialOn("steamPair") && config.apiUrl;
    bootSteamPair(ui, {
      code: steamRequest,
      home,
      turnstile: config.turnstile,
      api: on ? accountApi({ base: config.apiUrl }) : null,
    });
    document.body.dataset.ready = "1";
    return;
  }
  if (config.mode === "tv") return bootTvPage();
  const cards = new Cards(ui);
  // a game mode's page: the door first (src/modes/door.ts), then its engine
  const opened = variant ? await modeDoor(cards) : null;
  const mod = lessonPage ? null : opened;
  if (opened) engines.loadEngine(engines.newest).then(engineTried, engineTried);
  // the social switches (src/net/social.ts), which have almost always answered by the
  // time the engine is in: waited for a moment at most, then read as the device last
  // saw them. Then who is signed in (src/game/profile.ts), in the background.
  const switched = switches().then(() => {
    loadProfileOnce();
  });
  const engine = await makeEngine();
  await switched;
  // again: switches that answered late, while the engine loaded, may have turned
  // accounts on since (asked once a page)
  loadProfileOnce();
  // PLAY starts its match at once (?play=1, startSolo), under the name of whoever is
  // signed in: their answer too has a moment, or the match has the device's name
  if (params.get("solo") === "1" && params.get("play") === "1")
    await Promise.race([
      profileAsked,
      new Promise((done) => setTimeout(done, switchWaitMs)),
    ]);
  const sound = new Sound(config.sounds || "/sounds/");
  const game = new Game({
    hand4: !!opened || !!config.stage4,
    standardOnly: mod?.pace === "race",
    engine,
    canvas,
    ui,
    sound,
    cards,
    neighbours,
  });
  game.onError = fail;
  // closing the tab mid-match asks first (src/game/leave-guard.ts)
  guardLeave(() => inPlay(game));
  attachInput!(game);
  const howto = (onDone?: any) => {
    if (!game.handLook) return showHowto(ui, game, onDone);
    if (lessonPage) reload();
    else window.open(lessonHref(variant), "_blank", "noopener");
    onDone?.();
  };
  const code = pitchCode();
  const mode =
    config.mode === "practice" || !code
      ? "practice"
      : params.get("solo") === "1" || params.get("kid") === "1"
        ? "solo"
        : watching
          ? "watch"
          : "pitch";
  // ?scene=night (neon, day) on practice, solo and watch, over the saved Scene;
  // never on a shared pitch, whose scene is the host's (src/render/scenes.ts)
  const asked =
    mode !== "pitch" ? sceneFromQuery(location.search, MATCH_OPTIONS) : null;
  let pitch: any = null;
  // an error report carries the game at that moment, every name a placeholder, and
  // the match's tags (never a player's)
  setDetail(() =>
    errorDetailOf(game, {
      pitchTag: pitch?.pitchTag?.() ?? null,
      gameTag: pitch?.gameTag?.() ?? null,
    }),
  );
  // Feedback goes to the api: none in this build, no SEND FEEDBACK.
  const report = apiUrl()
    ? ({ translation = false }: { translation?: boolean } = {}) =>
        openReport(ui, {
          translation,
          game,
          mode,
          config,
          pitch,
          url: apiUrl(),
        })
    : null;
  // a shared pitch's finished match is read from its own engine (docs/ENGINES.md)
  const sheet = () =>
    pitch?.openSheet ? pitch.openSheet() : openSheet(ui, { game });
  // A solo match, when it ends, goes to the api to be kept
  // (src/net/record.ts); a shared pitch's server records it.
  const record = (opts: any = {}) =>
    apiUrl()
      ? recordMatch({ game, mode, config, url: apiUrl(), ...opts })
      : Promise.resolve(false);
  const menu = new Menu(ui, {
    game,
    sound,
    howto: () => howto(),
    home,
    resign: () => {
      // at once, as in the apps: a mode's opening throw, and a mode's game with others
      // whoever's turn it is (Baseball's other half can be a long wait)
      const now =
        !!mod &&
        (game.need?.kind === "togo" || (!!pitch && mod.pace !== "race")) &&
        game.engine.has("resignNow");
      const r = game.resign(game.localSide || "A", { now });
      if (r?.ok !== false) count.action("match_resigned");
      return r;
    },
    // the practice pitch's Scene (the solo card has its own row)
    scene:
      mode === "practice" && !lessonPage
        ? (s: string) => {
            prefs.set("practiceScene", s);
            game.practiceScene(s);
            const scene = sceneAction(currentScene(s));
            if (scene) count.action(scene);
          }
        : null,
    // Kubb's notation is Kubb's alone; a mode has its rules instead
    sheet: mod ? null : sheet,
    rules: mod?.how ? () => game.modeHost?.showHow() : null,
    report,
    // watching: WIDE VIEW or THROWER'S VIEW (startWatch sets it)
    view: null,
    // the release label at the foot of the menu, "0.2.0 (0.8.1)"
    // (in a mode's game, with the engine that plays it)
    release: !config.release?.text
      ? null
      : {
          get text() {
            return opened || config.stage4
              ? releaseText({ ...config.release, engine: game.engine.version })
              : config.release.text;
          },
        },
  });

  // A new deploy while this tab is open: say so, never reload on our own. On a
  // shared pitch the button waits for the match to end (src/ui/update.ts).
  const canReload = () =>
    mode !== "pitch" ||
    !(game.mode === "match" && game.need && game.need.kind !== "over");
  const freshness = watchFreshness({
    release: config.release,
    onStale: (deployed: Record<string, any> | null) =>
      showUpdate(ui, {
        canReload,
        changed: enginesChanged(config.release, deployed),
      }),
  });

  if (testing) {
    window.__kubb = {
      engine,
      engines,
      game,
      sound,
      cards,
      menu,
      config,
      pitch: null,
      watchTune,
      // the throw's timings: a browser test slows the descent so its scripted THROW
      // and POWER tap fit inside it (tests/game/browser.mjs swing)
      timedTune,
      // a shared pitch's timings (the host's absence, an observer's step back)
      pitchTune,
      report,
      sheet,
      freshness,
      recorded: [],
      counted,
    };
  }
  loading.remove();

  // Emotes off a pitch (web 3.0.28; src/game/local-emotes.ts, docs/EMOTES.md "Off a
  // pitch"): a signed-in player sends them in practice, against bots and while watching
  // the computer. They play here only: at your place when you play, with the crowd when
  // you watch. A shared pitch has its own (src/net/pitch.ts).
  const emotes =
    mode === "pitch"
      ? null
      : new LocalEmotes({
          game,
          ui,
          base: apiUrl(),
          place: () => (mode === "watch" ? "crowd" : "near"),
          // practice's pitch, or a match (the Backyard's own pitch behind its card is
          // practice, and the card covers it)
          when: () =>
            game.mode === (mode === "practice" ? "practice" : "match"),
        }).start();
  if (testing) window.__kubb.emotes = emotes;

  // The lesson opens by itself only before a new player's first game on their own, or
  // their first practice (Jamie, 2026-12-27): never on a pitch, made or joined, nor for
  // anybody who has thrown before or has games on their account.
  const newGame = !observing && !params.has("resume") && mode === "solo";
  // A plain Backyard link may offer a kept game without a resume query.
  // Never delay its recovery, a live join or a spectator behind a lesson.
  const kept =
    game.hand4 &&
    newGame &&
    (mod
      ? (keptModeGame(mod.id) ?? raceResult(mod.id))
      : prefs.get(SAVE_KEY, null));
  if (
    game.hand4 &&
    !params.has("nohowto") &&
    (lessonPage ||
      ((newGame || mode === "practice") &&
        !kept &&
        !prefs.get("handTaught", false) &&
        (await newPlayer())))
  ) {
    await teachHand(game, ui);
  }
  if (mode === "practice") {
    startPractice(game, cards, lessonPage ? "day" : asked);
  } else if (mod && mode === "solo") {
    // (a mode's record names the engine that plays it)
    const recordMode = (opts: any) =>
      record({ config: { ...config, engines: modeEngines }, ...opts });
    const line = (kept: any) =>
      sentLine(findingApi({ base: apiUrl() }), mod.id, kept);
    await startModeSolo({
      game,
      engines,
      cards,
      mod,
      you: () => ({
        name: playedName(game.names, profileName(), game.playerName),
        throwEntry: throwEntry(game.throwLevel, takesThrow()),
      }),
      resume: params.get("resume") === "1",
      account: config.stage4 ? profileId : undefined,
      accountAsked: config.stage4 ? profileAsked : undefined,
      // no answer is not a guest: the game waits until one comes
      known: config.stage4
        ? () => profileSignedIn() !== null || !socialOn("accounts") || !apiUrl()
        : undefined,
      allowNew: async () => {
        if (!config.stage4) return true;
        await access.refresh();
        return !access.disabled(mod.id);
      },
      // a mode with more than one game: the one the link names, else a card asks
      pick: params.get("game"),
      // a finished game goes to the signed-in account (src/net/solo-recording.ts); the api
      // decides on one begun after its mode was paused
      send: ({
        id,
        owner,
        release,
      }: {
        id?: any;
        owner?: any;
        release?: any;
      }) =>
        apiUrl() &&
        (config.stage4
          ? profileSignedIn() !== false
          : profileSignedIn() && profileModes().includes(mod.id))
          ? finishSolo({
              id,
              owner,
              record: recordMode,
              badges: null,
              mine: true,
              usable: wholeRecord,
              profileAsked,
              guest: (message: any) => ({
                kind: "device",
                at: Date.now(),
                variant: mod.id,
                game: id,
                message,
              }),
              release,
            }).kept
          : null,
      // a guest is asked to sign in, as after a match of Kubb, and the game goes with them
      guest: ({ id }: { id?: any }) => {
        const env = profileSignedIn() === false ? badgesEnv(game.engine) : null;
        if (!env) return null;
        const message = keepGuestMode({
          record: recordMode,
          usable: wholeRecord,
          ref: { variant: mod.id, game: id },
        });
        return guestLine({
          signIn: env.signIn,
          send: message
            ? async () => {
                const kept = await sendGuestMode({
                  url: apiUrl(),
                  id,
                  message,
                  owner: profileId(),
                });
                sentModeGame(mod.id, id, kept.id);
                return kept;
              }
            : null,
          line,
        });
      },
      paid: line,
      home,
      games: () => goTo(modeGamesUrl()),
    });
  } else if (mode === "solo" || mode === "watch") {
    const env = {
      sheet,
      // the test hook keeps each send's outcome
      record: (opts: any) => {
        const sent = record(opts);
        if (testing) window.__kubb.recorded.push(sent);
        return sent;
      },
      // whether this page can send a record at all (an api address)
      recording: !!apiUrl(),
    };
    if (mode === "solo")
      startSolo(game, cards, {
        ...env,
        menu,
        asked,
        emotes,
      });
    else startWatch(game, cards, { sheet, menu, asked });
  } else if (navigator.onLine === false) {
    offlinePitch();
  } else {
    pitch = (mod ? startModePitch : startPitch)({
      ...(mod
        ? {
            mod,
            games: () => goTo(modeGamesUrl()),
          }
        : { openMode }),
      game,
      togoOff,
      makeOff,
      cards,
      ui,
      code,
      home,
      others,
      pitchUrl: pitchUrl(),
      apiUrl: apiUrl(),
      // 2.1, finding a game (docs/MULTIPLAYER.md "Finding a game"): revision 3, cards,
      // house pitches, a pitch's place and Watch a pitch, while the switch is on
      pitches: socialOn("pitches"),
      accounts: socialOn("accounts"),
      accountUrl: config.apiUrl ?? null,
      // making a pitch needs an account (3.0): the sign-in sheet, true once signed in
      signIn: socialOn("accounts")
        ? () =>
            new Promise((resolve) => {
              openSignIn(ui, {
                api: accountApi({ base: apiUrl() }),
                turnstile: config.turnstile ?? null,
                onSignedIn: (acc: Record<string, any> | null) => {
                  // a mode's pitch takes the new card from here (ModePitch)
                  if (mod && acc) setProfile(acc);
                  resolve(true);
                },
                onClose: () => setTimeout(() => resolve(false), 0),
              });
            })
        : null,
      sheet: () => openSheet(ui, { game }),
      menu,
      engines,
      observe: observing,
      // the lobby asks whether this tab is behind when its players share no version
      freshness,
      // the welcome's HOW TO THROW (src/ui/welcome.ts)
      howto: (onDone: any) => howto(onDone),
      // the badge moment at a match's end, while badges are on
      badges: observing ? null : badgesEnv(game.engine),
    });
    if (testing) window.__kubb.pitch = pitch;
  }
  game.start();
  document.body.dataset.ready = "1";
  // a device new to the game on a pitch link has the welcome card, which offers
  // HOW TO THROW itself (src/ui/welcome.ts); and a device that has thrown has
  // learnt (it came in by a pitch's welcome and never saw the guide): reloading a
  // shared pitch mid-match must not put the guide over its turn
  const welcomed = mode === "pitch" && firstVisit(prefs);
  if (
    !game.handLook &&
    shouldShowHowto() &&
    firstVisit(prefs) &&
    !params.has("nohowto") &&
    !watching &&
    !observing &&
    !welcomed
  )
    howto();
}

// ---------- practice ----------

// The scene the engine takes on this page's newest engine (0.9 on), as an option for
// newPractice and newMatch: none on an older one, which draws the day.
const sceneOpt = (id: any) =>
  takesScene({ OPTION_DEFAULTS }) ? { scene: currentScene(id) } : {};
const currentScene = (id: string | null | undefined) =>
  MATCH_OPTIONS?.find(([k]) => k === "scene")?.[2]?.some(
    ([v]: any[]) => v === id,
  )
    ? sceneId(id)
    : "day";

// The hand's trial (?throw=hand): its marks' size and the swing's speed, each a press away.
function handTrial(game: Record<string, any>) {
  const size = button(
    "",
    () => {
      game.setHandTargets(nextOf(TARGET_SIZES, game.handTargets));
      say();
    },
    "small",
    { "data-test": "hand-targets" },
  );
  const speeds = THROWS.map(([k]) => k);
  const speed = button(
    "",
    () => {
      game.setThrowLevel(nextOf(speeds, game.throwLevel));
      say();
    },
    "small",
    { "data-test": "hand-speed" },
  );
  const say = () => {
    size.textContent = sentence`TARGETS ${game.handTargets}X`;
    speed.textContent = THROW_WORD[game.throwLevel].toUpperCase();
    speed.setAttribute(
      "aria-label",
      sentence`Throw: ${THROW_WORD[game.throwLevel]}`,
    );
  };
  game.throwWatch.add(say);
  say();
  return h("div.tray-trial", {}, size, speed);
}

function startPractice(game: any, cards: any, asked: string | null) {
  // the scene decides the surface (engine 1.10.0: a scene, its surface and its set
  // are one unit)
  const scene = asked ?? prefs.get("practiceScene", "day");
  game.newPractice(sceneOpt(scene));
  const ends = game.aimAtEnd();
  if (ends) game.enter(ends);
  count.screen("/practice");
  count.action("practice_started");
  const sceneCount = sceneAction(currentScene(scene));
  if (sceneCount) count.action(sceneCount);
  // What practice throws: BATONS or KUBBS, both shown, the one in use
  // pressed. It was one DRILL button labelled with the mode it switched to
  // (BATONS while drilling), a Playdate menu toggle; the rail says the same
  // word as the pressed button.
  const pick = (kubbs: boolean) => {
    if (!!game.need?.drill !== kubbs)
      game.practiceDo(
        () => game.engine.setDrill(kubbs),
        { type: "drill", on: kubbs },
        mark,
      );
    mark();
  };
  const batons = button(phrase("BATONS"), () => pick(false), "small", {
    "aria-pressed": "true",
    "data-test": "batons",
  });
  const kubbs = button(phrase("KUBBS"), () => pick(true), "small", {
    "aria-pressed": "false",
    "data-test": "drill",
  });
  const mark = () => {
    const on = !!game.need?.drill;
    batons.setAttribute("aria-pressed", String(!on));
    kubbs.setAttribute("aria-pressed", String(on));
  };
  const tray = h(
    "div.tray",
    { "data-test": "tray" },
    h(
      "div.tray-pair",
      { role: "group", "aria-label": phrase("Throw", "noun") },
      batons,
      kubbs,
    ),
    button(
      phrase("RESET"),
      () => {
        game.practiceDo(() => game.engine.reset(), { type: "reset" }, mark);
        mark();
      },
      "small",
      { "data-test": "reset" },
    ),
  );
  if (game.handLook) tray.classList.add("hand-tray");
  else if (game.throwHand) tray.append(handTrial(game));
  document.getElementById("ui")!.append(tray);
  game.setHeader("practice");
  cards.root.dataset.mode = "practice";
}

// ---------- a match against the computer ----------

// The computer's level is a match option since engine 0.9 (`computer`, recorded in
// the match's setup); the computer's player entry names it too, which is how an
// older engine is told.
const takesComputer = () => MATCH_OPTIONS.some(([k]) => k === "computer");
// engine 1.4's throw to go, and engine 1.3's throw levels, by what the newest engine has
const takesTogo = () => MATCH_OPTIONS.some(([k]) => k === "togo");
// Kubb Stacking (engine 3.3): only an engine with the row takes it
const takesStacking = () => MATCH_OPTIONS.some(([k]) => k === "stacking");
const takesThrow = () => {
  try {
    return Array.isArray(engineConstants()?.THROW_LEVELS);
  } catch {
    return false;
  }
};

function startSolo(
  game: any,
  cards: any,
  {
    sheet,
    record,
    recording,
    menu,
    asked,
    emotes = null,
  }: {
    sheet?: any;
    record?: any;
    recording?: any;
    menu?: any;
    asked?: any;
    emotes?: any;
  },
) {
  game.seat = { sides: ["A"], cpu: true };
  game.localSide = "A";
  // the computer's turn at 1x, 2x or 4x, or skipped (engine 1.4; Game.cpuFactor)
  game.fastCpu = true;
  // the match is kept on the device after every action (src/game/solo-save.ts): it
  // claims the slot when it starts or is resumed, then writes while the slot is its own;
  // a newer match in another tab takes it, and this one is told once
  let told = false;
  const tab = Math.random().toString(36).slice(2, 10);
  const keep = (claim = false) => {
    // the engine the match plays on: the newest, or the carried one a kept match
    // was made on (resume)
    const s = saveOf(game, majorMinor(game.engine?.version) ?? engines.newest);
    if (!s || !locks.has(s.id)) return;
    const wrote = keepSave(s, {
      claim,
      tab,
      engines: keeps(engines.carried()),
    });
    // the slot stays a newer version's match: no other tab's, so nothing to tell
    if (wrote === "unkept") told = true;
    if (wrote || told) return;
    told = true;
    let close: any;
    close = cards.notice({
      kicker: bot(YIELD_WORDS.kicker),
      title: YIELD_WORDS.title,
      text: YIELD_WORDS.text,
      actions: [[YIELD_WORDS.back, () => close(), "go"]],
      test: "kept-elsewhere",
    });
  };
  // a match on one is this device's alone: not sent, no badges, no chips, no link
  const trying = () =>
    engines.extra().includes(majorMinor(game.engine?.version) ?? "");
  // every engine a kept match can go on on here
  const keeps = (own: string[]) => [...engines.extra(), ...own];
  game.onTracked = () => {
    keepPosition(game.trail, game.engine); // for the api's check (src/net/positions.ts)
    keep(false);
  };
  // the lock on the match this tab plays (match-lock.ts), and its id
  const locks = new Map<any, any>();
  const own = async (id: string | null) => {
    const release = await holdMatch(id);
    if (!release) return false;
    locks.set(id, release);
    told = false;
    return true;
  };
  const letGo = (id: any) => {
    locks.get(id)?.();
    locks.delete(id);
  };
  const playingId = () => matchId(game.trail?.start);
  // the counts of a match starting and ending (docs/ANALYTICS.md): the screen, its
  // scene and the computer's level
  let finished: any = null;
  const countStart = (o: Record<string, any> | null) => {
    count.screen("/solo");
    count.action("match_started_solo");
    const scene = sceneAction(currentScene(o!.scene));
    if (scene) count.action(scene);
    const level = opponentAction(o!.computer);
    if (level) count.action(level);
  };
  // SHARE on the end card: the match is shared (with the name picked on the share card)
  // only when that card's GET THE LINK is pressed (src/ui/share.ts). Not while watching
  // the computer against itself (docs/CHECKS.md), nor in practice.
  let share: any = null;
  // the Backyard lobby (3.0 polish, src/ui/backyard.ts): you and bots, this device
  const options = () =>
    cards.options((o: any) => play(o), {
      home,
      // your name: signed in with a profile, the profile's, with its face; else the
      // device's generated one (it changes in Settings)
      name: game.playerName,
      onName: (f: any) => game.onPlayerName(f),
      profile: profileName(),
      king: profileKing(),
      onProfile,
      // ?scene= over the saved one; the pitch behind shows the pick
      scene: asked,
      onScene: (id: any) => game.showScene(id),
      game,
      takesThrow: takesThrow(),
    });
  let releaseSlot: any;
  const occupied = () => {
    releaseSlot?.();
    releaseSlot = null;
    cards.notice({
      title: phrase("A newer game was saved in another tab."),
      text: phrase("Resume the newer game to keep playing."),
      actions: [
        [phrase("TRY AGAIN"), reload, "go"],
        [phrase("HOME"), home, "quiet"],
      ],
      test: "solo-elsewhere",
    });
  };
  const play = async (o: Record<string, any> | null) => {
    if (config.stage4) {
      if (releaseSlot) return;
      // a newer version's match in the slot stops no other match (NEWER_SAVE_WORDS)
      releaseSlot = await takeSlot("kubb", null, () =>
        newerKept(keeps(engines.carried())) ? null : prefs.get(SAVE_KEY),
      );
      if (!releaseSlot) return occupied();
    }
    let trial: any = null;
    try {
      trial = await onTrial();
    } catch (err) {
      releaseSlot?.();
      releaseSlot = null;
      return fail(err, false);
    }
    share?.destroy();
    share = null;
    // a new match plays on the newest engine, after a kept one on an older (resume), or
    // on the one on trial the player picked
    const newest = trial ?? engines.loaded(engines.newest);
    if (newest && game.engine !== newest) game.useEngine(newest);
    game.showScene(null); // the match's own view carries it now
    // signed in with a profile, the match is played under the profile's name, typed
    // (engine 3.0.1 on) or made; else the device's (src/game/profile.ts playedName)
    const you = playedName(game.names, profileName(), o!.name);
    const now = new Date();
    // the Backyard's lineup (src/game/backyard.ts): 1 v 1 is the match against the
    // computer as it always was; bigger sides seat each bot as a computer player
    const side = matchTeams(o!.lineup ?? lineupOf(o), {
      name: you,
      level: game.level,
      // the person's throw (engine 1.3 on): this game's, from the Backyard, else the
      // device's
      ...throwEntry(o!.throw ?? game.throwLevel, takesThrow()),
    });
    game.newMatch({
      seed: Math.floor(Math.random() * 2 ** 31),
      teams: side.teams,
      ...(side.cpu ? { cpu: side.cpu } : {}),
      ...(takesComputer() ? { computer: side.computer } : {}),
      ...sceneOpt(o!.scene),
      first: "A",
      opening: o!.opening,
      raising: o!.raising,
      wind: o!.wind,
      surface: o!.surface,
      set: o!.set,
      // the throw to go (engine 1.4): on unless the card turned it off
      ...(takesTogo() ? { togo: o!.togo !== "off" && !togoOff } : {}),
      // both throw at once, on a count (engine 4.3: src/game/togo-count.ts)
      ...(game.engine.has("togoTogether") ? { togoTogether: true } : {}),
      // Kubb Stacking (engine 3.3): off unless the card turned it on
      ...(takesStacking() && o!.stacking === "on" ? { stacking: true } : {}),
      start: startStamp(now),
    });
    countStart(o);
    if (await own(playingId()))
      keep(!config.stage4 || newerKept(keeps(engines.carried())));
    else if (config.stage4) occupied();
  };
  game.onNeed = (need: Record<string, any>) => {
    cards.tick(game);
    if (need.kind === "over") {
      // sent once (the trail is marked), kept apart until the api has kept it; the
      // finished match leaves the slot, if it is still its own (solo-save.ts)
      const id = playingId();
      releaseSlot?.();
      releaseSlot = null;
      // the winner card of a match this device played, once a match
      if (finished !== id) {
        finished = id;
        count.action("match_finished_solo");
      }
      // the badge moment (docs/CLIENT.md "Badges"): never on an engine before badges;
      // the match goes with the sign-in cookie, so a signed-in player's earns
      const badges =
        engineHasBadges(game.engine?.version) && !trying()
          ? badgesEnv(game.engine)
          : null;
      const trail = game.trail;
      const { message, recorded, baseline } = finishSolo({
        id,
        record: recording && !trying() ? record : null,
        badges: trail?.kind === "match" ? badges : null,
        profileAsked,
        guest: (msg: any) => soloGuest(need, msg),
        release: letGo,
      });
      share?.destroy();
      share =
        apiUrl() && !trying() && shareable({ trail: game.trail, need })
          ? new Share({
              root: ui,
              game,
              url: apiUrl(),
              // a guest's name changes in Settings, not on the share card
              settings: menu ? () => menu.settingsAlone() : null,
            })
          : null;
      if (testing && window.__kubb) window.__kubb.share = share;
      // the end card (the MatchEnd board, 3.0 polish: one card in place of three);
      // the badge levels this game earned fill its row when the facts are in
      const overSnap = game.engine.snapshot();
      const overTrail = game.trail;
      // what the badges call put on the card (its row, or the guest's strip), kept so
      // the card made again after REPLAY's BACK TO THE PITCH shows it too
      const extras: Record<string, any> = {
        guest: null,
        badges: null,
        chips: null,
        card: null,
      };
      soloEnd(need, { share, overSnap, overTrail, extras });
      if (badges && trail?.kind === "match") {
        // a guest: the wood strip at once when the account is known, else once the
        // badges call says so
        const strip = () => {
          if (extras.guest) return;
          extras.guest = () => keepSolo(badges, () => message);
          extras.card?.setGuest(extras.guest);
        };
        if (profileSignedIn() === false) strip();
        recorded.then((reward: Record<string, any> | null) => {
          if (!chipsShown(reward, socialOn("chips"))) return;
          extras.chips = matchPayment(reward);
          if (extras.chips) extras.card?.setChips(extras.chips);
        });
        // the match's facts begun now, on this page's engine, while the api keeps the
        // match: the row waits for the longer of the two, not one after the other
        const inputs = soloInputs(trail);
        const facts = factsAhead({
          call: badges.call,
          inputs,
          where: "device",
        });
        badgesOnCard(
          async ({ open }: { open?: any }) => {
            const self = await baseline;
            if (!self) return null;
            return soloMoment(badges, inputs, facts, () => message, open, self);
          },
          (changes, list, me) => {
            if (me.guest) return strip();
            extras.badges = [
              changes,
              {
                open: (id: any) =>
                  openBadges(ui, { list, mine: me.after ?? {}, start: id }),
              },
            ];
            extras.card?.setBadges(...extras.badges);
          },
        );
      }
    }
  };
  // The end card of a match on this device (src/ui/end-card.ts): the Backyard's head,
  // the sides from the match's start, SHARE (the share card, which makes the match's
  // link), REPLAY (the match played again here, src/replay/player.ts) and
  // PLAY AGAIN (the Backyard). A face opens that player's sheet.
  const soloEnd = (
    need: any,
    {
      share: sh,
      overSnap,
      overTrail,
      extras,
    }: { share?: any; overSnap?: any; overTrail?: any; extras?: any },
  ) => {
    const signed = profileSignedIn() === true;
    const name = playedName(game.names, profileName(), game.playerName);
    const sides: any = soloSides(game.trail?.start, {
      name,
      face: signed ? { card: { king: profileKing() } } : {},
      open: (who: Record<string, any>) => {
        let list: any = null;
        try {
          list = game.engine.call("badges.list", {});
        } catch {
          list = null;
        }
        openPlayerSheet(ui, {
          who:
            who.kind === "bot"
              ? who
              : signed
                ? { kind: "player", name, card: { king: profileKing() } }
                : { kind: "guest", name },
          list: list?.badges ? list : null,
        });
      },
    });
    const card = cards.end({
      need,
      me: sides.me,
      sides,
      head: { label: END_TEXT.backyard },
      share: sh ? () => sh.open() : null,
      replay: () => soloReplay(overSnap, overTrail, extras),
      again: { run: () => options() },
      home,
    });
    // Late replies target the current card of this match, even after a replay.
    extras.card = card;
    // a card made again (REPLAY, then BACK TO THE PITCH) keeps the row or the strip
    if (extras?.badges) card.setBadges(...extras.badges);
    else if (extras?.guest && profileSignedIn() !== true)
      card.setGuest(extras.guest);
    if (extras?.chips) card.setChips(extras.chips);
    return card;
  };
  // REPLAY on the end card: the match played again from its start on this pitch, then
  // BACK TO THE PITCH puts the finished match and its end card back.
  const soloReplay = (
    overSnap: any,
    overTrail: Record<string, any>,
    extras: Record<string, any>,
  ) => {
    extras.card = null;
    cards.close();
    const p = new ReplayPlayer({
      game,
      root: ui,
      data: {
        start: overTrail.start,
        log: overTrail.actions.map((a: any, i: number) => ({
          a,
          h: overTrail.hashes?.[i] ?? undefined,
        })),
        engine: game.engine.version,
        // the emotes sent in this match play again at their moments (kept here only:
        // never in the match's record or its share)
        ...(emotes?.keptFor(overTrail)
          ? { emotes: emotes.keptFor(overTrail) }
          : {}),
      },
      menu,
      home,
      close: () => {
        p.destroy();
        const back = game.onNeed;
        let shown = false;
        game.onNeed = (n: Record<string, any>) => {
          if (n?.kind !== "over" || shown) return;
          shown = true;
          soloEnd(n, { share, overSnap, overTrail, extras });
        };
        try {
          game.adopt(overSnap, overTrail);
        } finally {
          game.onNeed = back;
        }
        if (!shown && game.need?.kind === "over")
          soloEnd(game.need, { share, overSnap, overTrail, extras });
      },
    });
    p.start();
  };
  // A guest's game on this device, for Your games and to send again at sign-in
  // (src/net/guest-games.ts): the result from the person's side, the bots by name.
  const soloGuest = (need: Record<string, any>, message: any) => {
    const sides: any = soloSides(game.trail?.start, { name: game.playerName });
    const me = sides.me ?? "A";
    const them = me === "A" ? "B" : "A";
    const w = need?.winner?.winner;
    return {
      kind: "device",
      won: w === "A" || w === "B" ? w === me : null,
      vs: sides[them].map((p: Record<string, any>) => p.name),
      with: sides[me]
        .filter((p: Record<string, any>) => p.bot)
        .map((p: Record<string, any>) => p.name),
      scene: startScene(game.trail?.start),
      message,
    };
  };
  // A guest's SIGN IN on the end card: signed in, the match goes again with the cookie
  // for the api to keep and count.
  const keepSolo = async (b: Record<string, any>, message: any) => {
    if (!(await b.signIn())) return null;
    if (!message() || !apiUrl() || !profileId()) return null;
    const ok = await resendGame({
      url: apiUrl(),
      message: { ...message(), forAccount: profileId() },
      credentials: "same-origin",
    });
    return ok ? phrase("Saved to your account.") : null;
  };
  // The badge moment of a match on this device: the person's card, with what they
  // have from the api (a guest's faded, "Sign in to keep these": signing in sends the
  // match again, with the cookie, for the api to count).
  // Guest or not comes from the account (profileSignedIn), never from a badges call that
  // failed: a call that fails twice shows no moment (momentSelf).
  const soloInputs = (trail: Record<string, any>) => ({
    start: trail.start,
    log: trail.actions.map((a: any, i: number) => ({
      a,
      h: trail.hashes?.[i] ?? undefined,
    })),
  });
  const soloMoment = async (
    b: Record<string, any>,
    inputs: any,
    facts: any,
    message: any,
    open: any,
    self: any,
  ) => {
    const { guest, mine } = self;
    return runBadgeMoment({
      root: ui,
      call: b.call,
      open,
      inputs,
      facts,
      where: "device",
      players: [
        {
          name: playedName(game.names, profileName(), game.playerName),
          // the player's own king (avatar), signed in; a guest's is the moment's own
          king: guest ? null : profileKing(),
          me: true,
          guest,
          known: knownFrom(mine),
        },
      ],
      keep: async () => {
        if (!(await b.signIn())) return null;
        if (!message() || !apiUrl() || !profileId()) return null;
        const ok = await resendGame({
          url: apiUrl(),
          message: { ...message(), forAccount: profileId() },
          credentials: "same-origin",
        });
        return ok ? phrase("Saved!") : null;
      },
    });
  };
  const begin = () => {
    // PLAY on the Backyard's row (?play=1, Pick a pitch): at once, on the lineup and
    // options kept last time; a device with none plays FIRST_MATCH, kept as the lobby
    // keeps its options, so the next open of the Backyard shows them
    if (params.get("play") === "1") {
      const first = !soloKept(prefs.get("solo", null));
      if (first) prefs.set("solo", FIRST_MATCH);
      const o = first
        ? FIRST_MATCH
        : soloSaved(asked ? { scene: asked } : null);
      play({ ...o, name: game.playerName });
      return;
    }
    // the pitch behind the Backyard
    const kept = soloSaved(asked ? { scene: asked } : null);
    game.newPractice({ surface: kept.surface, ...sceneOpt(kept.scene) });
    options();
  };
  const resume = async (offered: Record<string, any> | null) => {
    if (config.stage4) {
      releaseSlot = await takeSlot("kubb", offered, offeredSave);
      if (!releaseSlot) return occupied();
    }
    if (!(await own(offered!.id))) return config.stage4 ? occupied() : begin();
    // The card may have stayed open while another tab played and closed.
    const save = readSave(keeps(engines.carried()));
    if (save?.id !== offered!.id) {
      letGo(offered!.id);
      return config.stage4 ? occupied() : begin();
    }
    // a match kept on an older engine the page carries goes on on that engine
    // (docs/ENGINES.md): it is loaded first. One that does not come says nothing about
    // the match, which stays kept: a reload offers it again.
    let older: any = null;
    if (save.engine !== engines.newest)
      try {
        older = await engines.loadEngine(save.engine);
      } catch (err) {
        letGo(save.id);
        releaseSlot?.();
        releaseSlot = null;
        return fail(err, false);
      }
    try {
      if (older) game.useEngine(older);
      // the slot holds this save already; a match that is over records itself as it
      // is entered and leaves the slot (onNeed), so nothing is written here
      game.resumeMatch(save);
      // a match carried on is the same match: the screen again, no new start
      count.screen("/solo");
    } catch (err) {
      console.warn("The kept match couldn't be resumed:", err);
      letGo(save.id);
      releaseSlot?.();
      releaseSlot = null;
      clearSave(save.id);
      begin();
    }
  };
  // records a finished match left unsent (a closed tab, a failed send), not live in
  // another tab: tried once more, in the background
  if (recording) resendPending(apiUrl());
  // a match in progress kept on this device: RESUME or NEW MATCH (PLAY NOW too); never
  // one being played in another tab
  // (the newest engine or a live older one: one kept for replays alone is not played on)
  const found = keptSave(keeps(engines.live()));
  const { old, newer, save } = found;
  // one made on an older engine than the page carries: told once, plainly, then the
  // normal start (the save is gone, so a reload does not tell it again); one made on a
  // newer engine is told the same way, and stays
  if (old || newer) {
    const words = old ? OLD_SAVE_WORDS : NEWER_SAVE_WORDS;
    const kept = soloSaved(asked ? { scene: asked } : null);
    game.newPractice({ surface: kept.surface, ...sceneOpt(kept.scene) });
    let close: any;
    close = cards.notice({
      kicker: bot(words.kicker),
      title: words.title,
      text: words.text,
      actions: [
        [
          words.ok,
          () => {
            close();
            begin();
          },
          "go",
        ],
      ],
      test: old ? "solo-old" : "solo-newer",
    });
    if (old) count.action("old_data_refused");
    return;
  }
  if (!save) return begin();
  matchHeld(save.id).then(async (held) => {
    if (held) return config.stage4 ? occupied() : begin();
    // a Kid match KID MODE kept before Kid was taken out (src/game/kid-mode.ts): let go
    // without a word, never offered, never recorded
    if (kidStart(save.start)) {
      if (await own(save.id)) {
        clearSave(save.id);
        letGo(save.id);
      }
      return begin();
    }
    // one that is already over (the page went during its last throw): straight to its
    // winner card, which records it; never offered
    if (save.over) return resume(save);
    game.newPractice({ ...sceneOpt(save.scene) });
    cards.resume(save, RESUME_WORDS, sceneName(save.scene) ?? null, {
      home,
      resume: () => resume(save),
      fresh: async () => {
        const drop = config.stage4
          ? await takeSlot("kubb", save, offeredSave)
          : null;
        if (config.stage4 && !drop) return occupied();
        if (await own(save.id)) {
          clearSave(save.id);
          letGo(save.id);
        }
        await drop?.();
        begin();
      },
    });
  });
}

// ---------- the computer against itself ----------

export const watchTune = {
  nextMs: 20000, // the winner card stays up this long before the next match
  // The pace (Jamie, 2026-11-16: "slow it down. Think more like Zen
  // screensaver ... more natural player like pauses"): seconds, each a range
  // drawn from evenly. Shown only; a hidden tab plays at the match's pace.
  zen: {
    before: [1.5, 4], // the thrower stands before every throw
    turn: [4, 7], // more when the other team steps up
    change: [2, 4], // more between the kubbs and the batons
    holdAfter: 2.4, // the pitch rests after a throw (a match: 0.8)
  },
  maxTurns: 60, // a safety net: matches end in 5 to 30 turns
};

// Nobody touches it. The computer throws for both teams and raises and places
// its own punishment kubbs (the session shows no cards for a computer's
// side). When a match ends the winner card stays up for watchTune.nextMs and
// the next match starts by itself, the other team throwing first; STOP on
// the card holds it there. The options are the solo card's, as last saved.
// The Game runs unattended: a timer steps it while the tab is hidden. No
// match is sent or kept (Jamie, 2026-12-24).
function startWatch(
  game: any,
  cards: any,
  { sheet, menu, asked }: { sheet?: any; menu?: any; asked?: any },
) {
  game.seat = { sides: [], cpu: true };
  game.localSide = null;
  game.fastCpu = false;
  game.unattended = true;
  game.zen = watchTune.zen;
  watchView(game, menu);
  count.screen("/watch");
  count.action("watch_started");
  let first = "A";
  let timer: any = null;
  const play = () => {
    clearTimeout(timer);
    timer = null;
    cards.close();
    const o = soloSaved();
    const now = new Date();
    const team = (name: string) => ({
      name,
      players: [{ name, level: o.computer }],
    });
    game.newMatch({
      seed: Math.floor(Math.random() * 2 ** 31),
      teams: { A: team("North"), B: team("South") },
      cpu: "both",
      // the card's Computer level for both
      ...(takesComputer() ? { computer: o.computer } : {}),
      first,
      opening: o.opening,
      raising: "auto",
      wind: o.wind,
      surface: o.surface,
      set: o.set,
      // the solo card's Scene, or the address's
      ...sceneOpt(asked ?? o.scene),
      maxTurns: watchTune.maxTurns,
      start: startStamp(now),
    });
    first = first === "A" ? "B" : "A";
  };
  game.onNeed = (need: Record<string, any>) => {
    cards.tick(game);
    if (need.kind !== "over") return;
    cards.winner(need, {
      rematch: play,
      again: phrase("NEXT MATCH"),
      sheet,
      note: sentence`The next match starts in ${Math.round(watchTune.nextMs / 1000)} seconds.`,
      stop: () => {
        clearTimeout(timer);
        timer = null;
      },
      home,
    });
    timer = setTimeout(play, watchTune.nextMs);
  };
  // on the engine on trial the player picked, when there is one
  if (!pickedEngine()) return play();
  onTrial().then(
    (trial) => {
      if (trial) game.useEngine(trial);
      play();
    },
    (err) => fail(err, false),
  );
}

// The view while watching: the wide view (the default) or the thrower's, and the
// free camera in the wide view (src/ui/watch-view.ts, docs/OBSERVER.md).
function watchView(game: any, menu: any) {
  new WatchView({ game, ui, menu }).on();
}

// ---------- a shared pitch ----------

// The pitch server's address and the api's: the build's, or, only when testing
// (127.0.0.1 or localhost), ?pitchserver= and ?api= overrides so a test (or
// `npm run dev`) can run its own (tools/pitch-dev.mjs).
function pitchUrl() {
  const o = params.get("pitchserver");
  if (testing && o && /^wss?:\/\//.test(o)) return o;
  return config.pitchUrl;
}

function apiUrl() {
  const o = params.get("api");
  if (testing && o && /^https?:\/\//.test(o)) return o;
  return config.apiUrl;
}

// A public embed follows only the browser. It never starts an account or reads
// the host's guest preferences to choose its language.
const preferred = () =>
  navigator.languages?.length ? navigator.languages : [navigator.language];
if (config.mode === "embed") language.deviceChanged(preferred());
else {
  language.start({
    cache: reads(),
    store: prefs,
    languages: preferred(),
    save: (body: Record<string, any>) =>
      accountApi({ base: apiUrl() }).setLanguage(body),
  });
}
const documentLanguage = () => {
  document.documentElement.lang = language.code;
  const caption = loading.querySelector(".loading-text");
  if (caption) caption.textContent = phrase("Setting out the pitch...");
};
documentLanguage();
language.subscribe(documentLanguage);
window.addEventListener("languagechange", () =>
  language.deviceChanged(preferred()),
);
window.addEventListener("online", () => language.online());
// (a player reading English waits for nothing here)
language.ready().then(boot).catch(fail);
