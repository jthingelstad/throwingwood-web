// The game's tabs (play.throwingwood.com/; the canvas's GHome, GPitches, GYou and WHome
// boards; docs/CLIENT.md "The tabs"). The home is five tabs: Pitches, Locker, PLAY,
// Badges and You (Pitches and PLAY signed out). On a phone the top bar and the game bar
// stay put and only the middle scrolls; on a wide screen (src/ui/wide.ts WIDE_QUERY) one
// bar at the top carries the tabs. PLAY is first: the Park the opening shows, now at
// rest behind the Backyard card. The other tabs show the screens the game already has:
// Pitches is Pick a pitch (src/ui/pick-pitch.ts), You the profile page, Badges the
// badges board, Locker the emote shop; the gear opens Settings over the tab.
//
//   const shell = mountShell(ui, {
//     pick,          the Pick a pitch element, moved into the Pitches tab
//     start,         the first tab: "pitches" or "play"
//     wideQuery,     a media query string for the wide bar
//     pitchHref,     (query) => a fresh pitch's link, "/p/<code>?<query>..."
//     open,          { you, badges, locker }: (host, { onClose, ...extra }) => a screen
//                    { close(why) } (or a promise of one, or null), drawn as a tab in host
//     openSettings,  (host, { onClose }) => Settings' page
//     signIn,        () => the sign-in sheet
//     park,          (canvas) => the Park drawn at rest
//   })
//   shell.set({ who, chips, today, tabs, solo })   what the bars and Play show
//   shell.show(id, extra)                          a tab, as if tapped
//   shell.tab()                                    the tab shown
//
//   who    { state: "unknown" | "out" | "in" | "no-card", name, king } (src/ui/look/bars.tsx)
//   chips  the balance, or null; today { paid, of } from the chips call, or null (Kubb's);
//          modesToday the same of each mode, by its id
//   tabs   the tabs there are (tabsFor(state) less any switched off)
//   modes  the game modes this account has, Kubb first ([], nearly everybody: no sign of
//          any), and mode the one picked (null: Kubb); modeLevel its computer's level,
//          toFinish the games waiting in it (docs/MODES.md "Home")
//   solo   { line, level }: the Backyard's line ("Park · You vs Club Bot") and its bot
import { phrase, sentence, wordTable } from "../../game/translate.ts";
import { render } from "preact";
import { TopBar, GameBar, WideBar, tabsFor } from "./bars.tsx";
import { BigButton, PopTitle } from "./parts.tsx";
import {
  LevelCard,
  LockedCard,
  ModeCard,
  ModeCarousel,
  ModePicker,
  MODES_TEXT,
} from "./modes.tsx";
import { mountScenery } from "./scenery.ts";
import { ART_LIST } from "../art.ts";
import { chipArt } from "../chip-art.ts";

export const PLAY_TEXT = wordTable({
  // `name`: a signed-in player who has played before; none for anybody else
  hello: (name: any) =>
    name ? sentence`Back for more, ${name}?` : phrase("Hej! Want a game?"),
  backyard: "Backyard",
  change: "CHANGE",
  changeLabel: "Change the Backyard's game",
  play: "PLAY",
  playLabel: "Play the Backyard",
  chipsLeft: (n: number) =>
    n === 1
      ? phrase("1 more chip game today")
      : sentence`${n} more chip games today`,
  chipsDone: "No more chip games today",
  signIn: "Sign in to earn chips and badges",
  friend: "Play a friend",
  friendLine: "Make a pitch, send the link",
  // signed in: the player's own pitch is there already
  friendHere: "Invite them to your Backyard",
  practice: "Practice",
  practiceLine: "Throw at the King alone",
  watch: "Watch bots",
  watchLine: "Sit back and watch a match",
  more: "More ways to play",
});

// The line under the Backyard's PLAY: today's chip games left, signed in; a guest is
// asked to sign in; nothing while it is not known.
export function chipLine(who: Record<string, any>, today: Record<string, any>) {
  if (who?.state === "out") return PLAY_TEXT.signIn;
  if (!today || !(today.of > 0)) return null;
  const left = Math.max(0, today.of - (today.paid ?? 0));
  return left > 0 ? PLAY_TEXT.chipsLeft(left) : PLAY_TEXT.chipsDone;
}

function ChipLine({
  who,
  today,
  onSignIn,
}: {
  who?: any;
  today?: any;
  onSignIn?: any;
}) {
  const line = chipLine(who, today);
  if (!line) return null;
  return (
    <p class="lk-chipline" data-test="look-chipline">
      {who?.state === "out" ? (
        <button type="button" class="lk-link" onClick={onSignIn}>
          {line}
        </button>
      ) : (
        <>
          <img {...chipArt(22)} />
          {line}
        </>
      )}
    </p>
  );
}

export const BOT_ART = (level: any) => {
  const id = (ART_LIST.bots ?? []).includes(`bot-${level}`)
    ? `bot-${level}`
    : "bot-club";
  return `/art/bots/${id}-128.png`;
};

// Lucide 1.91.0 (ISC licence): users, target, eye, scroll-text
const ICONS = {
  friend: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  practice: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  how: (
    <>
      <path d="M15 12h-5" />
      <path d="M15 8h-5" />
      <path d="M19 17V5a2 2 0 0 0-2-2H4" />
      <path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" />
    </>
  ),
  watch: (
    <>
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
};

function Icon({ id }: { id?: any }) {
  return (
    <svg
      class="lk-tile-icon"
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.25"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {(ICONS as Record<string, any>)[id]}
    </svg>
  );
}

// A link to a pitch of its own: a fresh code each time it is drawn and again as it is
// pressed (as public/js/start.js does for the page's own links)
function PitchLink({
  query,
  pitchHref,
  children,
  ...rest
}: {
  query?: any;
  pitchHref?: any;
  children?: any;
  [key: string]: any;
}) {
  return (
    <a
      href={pitchHref(query)}
      onPointerDown={(e) => {
        e.currentTarget.href = pitchHref(query);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

// A mode's ways to play: its game with a friend, and its rules.
function ModeTiles({
  mode,
  here = false,
  pitchHref,
  onHow,
}: {
  mode?: any;
  here?: boolean; // the player has a pitch of their own for it
  pitchHref?: any;
  onHow?: any;
}) {
  return (
    <nav class="lk-tiles lk-tiles-two" aria-label={PLAY_TEXT.more}>
      <Tile
        id="friend"
        query={`make=1&friend=1&variant=${mode.id}`}
        pitchHref={pitchHref}
        line={here ? PLAY_TEXT.friendHere : undefined}
        test="mode-friend"
      />
      {mode.how ? (
        <button
          type="button"
          class="lk-tile"
          data-test="mode-how"
          onClick={() => onHow(mode)}
        >
          <Icon id="how" />
          <span class="lk-tile-text">
            <b>{MODES_TEXT.how}</b>
            <span class="lk-tile-line">{MODES_TEXT.howLine}</span>
          </span>
        </button>
      ) : null}
    </nav>
  );
}

function Tile({
  id,
  href,
  query,
  pitchHref,
  test,
  line,
}: {
  id?: any;
  href?: any; // goes here, and not to a pitch of its own
  query?: any;
  pitchHref?: any;
  test?: any;
  line?: string;
}) {
  const inner = (
    <>
      <Icon id={id} />
      <span class="lk-tile-text">
        <b>{PLAY_TEXT[id]}</b>
        <span class="lk-tile-line">{line ?? PLAY_TEXT[`${id}Line`]}</span>
      </span>
    </>
  );
  return query && !href ? (
    <PitchLink
      class="lk-tile"
      query={query}
      pitchHref={pitchHref}
      data-test={test}
    >
      {inner}
    </PitchLink>
  ) : (
    <a class="lk-tile" href={href} data-test={test}>
      {inner}
    </a>
  );
}

export function PlayScreen({
  who,
  returning = false,
  today = null,
  modesToday = null,
  solo = null,
  backyard = null,
  wide = false,
  pitchHref,
  onSignIn,
  modes = [],
  mode = null,
  modeDir = 0,
  modeLevel = "beginner",
  onMode,
  onModes,
  onModeLevel,
  onHow,
}: {
  who?: any;
  returning?: boolean;
  today?: any;
  modesToday?: any;
  solo?: any;
  backyard?: string | null;
  wide?: boolean;
  pitchHref?: any;
  onSignIn?: any;
  modes?: any[];
  mode?: any;
  modeDir?: number;
  modeLevel?: string;
  onMode?: any;
  onModes?: any;
  onModeLevel?: any;
  onHow?: any;
}) {
  const now = mode ? modes.find((m) => m.id === mode) : null;
  const name = returning && who?.state === "in" ? who.name : null;
  const hello = (!now?.locked && now?.home?.hello) || PLAY_TEXT.hello(name);
  return (
    <section class="lk-play" data-test="look-play" aria-label={PLAY_TEXT.play}>
      {wide ? (
        <PopTitle as="h1" size={44} test="look-hello">
          {hello}
        </PopTitle>
      ) : modes.length ? null : (
        <p class="lk-bubble" data-test="look-hello">
          {hello}
        </p>
      )}
      {modes.length ? (
        <ModeCarousel
          modes={modes}
          mode={mode}
          dir={modeDir}
          onMode={onMode}
          onAll={onModes}
        />
      ) : null}
      {now?.locked ? (
        <div class="lk-play-main">
          <LockedCard key={now.id} mode={now} />
        </div>
      ) : now ? (
        <div class="lk-play-main">
          <ModeCard
            mode={now}
            level={modeLevel}
            botArt={BOT_ART}
            href={
              (now.resumeOnly && now.resumeHref) ||
              pitchHref(
                `solo=1&variant=${now.id}&play=1${now.resumeOnly ? "&resume=1" : ""}`,
              )
            }
            change={PLAY_TEXT.change}
            onLevel={onModeLevel}
            chips={
              <ChipLine
                who={who}
                today={modesToday?.[now.id] ?? null}
                onSignIn={onSignIn}
              />
            }
          />
          {!now.resumeOnly ? (
            <ModeTiles
              mode={now}
              here={!!backyard}
              pitchHref={pitchHref}
              onHow={onHow}
            />
          ) : null}
        </div>
      ) : null}
      <div class="lk-play-main" hidden={!!now}>
        <section class="lk-backyard" data-test="look-backyard">
          <div class="lk-backyard-head">
            <img
              class="lk-backyard-bot"
              src={BOT_ART(solo?.level ?? "beginner")}
              alt=""
              width="52"
              height="52"
            />
            <div class="lk-backyard-words">
              <h2>{PLAY_TEXT.backyard}</h2>
              <p data-test="look-backyard-line">{solo?.line ?? ""}</p>
            </div>
            <PitchLink
              class="lk-change"
              query="solo=1"
              pitchHref={pitchHref}
              aria-label={PLAY_TEXT.changeLabel}
              data-test="look-backyard-change"
            >
              {PLAY_TEXT.change}
            </PitchLink>
          </div>
          <PitchLink
            class="lk-big lk-big-go lk-big-xl"
            query="solo=1&play=1"
            pitchHref={pitchHref}
            aria-label={PLAY_TEXT.playLabel}
            data-test="look-backyard-play"
          >
            {PLAY_TEXT.play}
          </PitchLink>
          <ChipLine who={who} today={today} onSignIn={onSignIn} />
        </section>
        <nav class="lk-tiles" aria-label={PLAY_TEXT.more}>
          <Tile
            id="friend"
            query="make=1&friend=1"
            pitchHref={pitchHref}
            href={backyard ?? undefined}
            line={backyard ? PLAY_TEXT.friendHere : undefined}
            test="look-friend"
          />
          <Tile id="practice" href="/practice/" test="look-practice" />
          <Tile
            id="watch"
            query="watch=1"
            pitchHref={pitchHref}
            test="look-watch"
          />
        </nav>
      </div>
    </section>
  );
}

// BigButton is re-exported for the tab screens
export { BigButton };

// The computer's levels in a mode that names none of its own.
const MODE_LEVELS = ["beginner", "club", "pro"];

// Each tab has its own address, so the browser's back moves between them and never
// leaves the game from a tab (web 3.1.3): PLAY is the page's own address, the others a
// hash. #games is Your games over Pitches; #settings is Settings over the tab it was
// opened from.
export const TAB_HASH = {
  play: "",
  pitches: "#pitches",
  locker: "#locker",
  badges: "#badges",
  you: "#you",
  // a game mode's Games, a screen of the Pitches tab
  games: "#mode-games",
};
export const SETTINGS_HASH = "#settings";

// The tab an address shows: "#games" is Pitches' (Your games over it), anything else
// unknown is PLAY.
export function tabFromHash(hash: string) {
  if (hash === "#games") return "pitches";
  for (const [id, h] of Object.entries(TAB_HASH))
    if (h && h === hash) return id;
  return "play";
}

export function mountShell(
  ui: any,
  {
    pick = null,
    start = null,
    wideQuery = null,
    pitchHref = (q) => `/p/?${q}`,
    open = {},
    openSettings = null,
    signIn = null,
    park = null,
    onMode = null,
    onModeLevel = null,
    onHow = null,
    onTab = null,
  }: {
    pick?: any;
    start?: any;
    wideQuery?: any;
    pitchHref?: (...args: any[]) => any;
    open?: any;
    openSettings?: any;
    signIn?: any;
    park?: any;
    onMode?: any;
    onModeLevel?: any;
    onHow?: any;
    // the tab shown, at the start and each time it is another
    onTab?: ((id: string) => void) | null;
  } = {},
) {
  let told: string | null = null;
  const make = (tag: string, cls: string, test?: string | undefined) => {
    const el = document.createElement(tag);
    el.className = cls;
    if (test) el.setAttribute("data-test", test);
    return el;
  };
  const shell = make("div", "lk-shell", "look-shell");
  const canvas = make("canvas", "lk-park");
  canvas.setAttribute("aria-hidden", "true");
  const behind = make("div", "lk-scenery", "look-scenery");
  behind.setAttribute("aria-hidden", "true");
  const scenery = mountScenery(behind);
  const top = make("div", "lk-top");
  const host = make("div", "lk-host", "look-host");
  const play = make("div", "lk-play-host");
  const bottom = make("div", "lk-bottom");
  host.append(play);
  if (pick) host.append(pick);
  const overHost = make("div", "lk-over");
  shell.append(canvas, behind, top, host, bottom, overHost);
  ui.insertBefore(shell, ui.firstChild);

  const here = () => globalThis.location?.hash ?? "";
  const wideMedia = wideQuery ? globalThis.matchMedia?.(wideQuery) : null;
  // the tab the address asks for; one not there yet (You before the account is heard)
  // is waited for while the tab shown is still the first one
  const asked = start ?? tabFromHash(here());
  const state: Record<string, any> = {
    tab: asked === "pitches" ? "pitches" : "play",
    who: { state: "unknown" },
    returning: false,
    chips: null,
    today: null,
    modesToday: null,
    tabs: null,
    solo: null,
    backyard: null, // the link to the player's own pitch, signed in
    modes: [],
    mode: null,
    modeDir: 0,
    modeLevel: "beginner",
    toFinish: 0,
    over: null, // "modes" (every mode) or "levels", over the home
  };
  let want = asked !== state.tab ? asked : null;
  let screen: any = null; // the tab's screen: { close(why) }
  let settings: any = null; // Settings over the tab
  let settingsPushed = false; // Settings has a history entry of its own
  let opening = 0; // the newest tab asked for, so a late screen is dropped

  // the bar's tabs, the same in every mode
  const tabs = (): string[] => state.tabs ?? tabsFor(state.who.state);
  // what an address may show: a mode's Games are a screen of the Pitches tab
  const screens = () =>
    state.mode && !lockedNow() ? [...tabs(), "games"] : tabs();
  const lockedNow = () =>
    !!state.modes.find((m: Record<string, any>) => m.id === state.mode)?.locked;
  // a tab not shown yet that may still come: the account not heard, or this player has
  // it and its switches (chips, Locker) have not answered yet
  const mayCome = (id: string) =>
    state.who.state === "unknown" ||
    tabsFor(state.who.state).includes(id) ||
    // the mode picked last is not heard of yet (a guest has the modes too)
    (id === "games" && !state.modes.length);
  const wide = () => !!wideMedia?.matches;

  // the address: pushed for a tab the player picks, so back returns to the one before;
  // replaced where no new step should be kept
  function address(hash: string, { push = true }: { push?: boolean } = {}) {
    try {
      const loc = globalThis.location;
      const url = `${loc.pathname}${loc.search}${hash}`;
      if (here() === hash) return;
      if (push) history.pushState({ gameTab: true }, "", url);
      else history.replaceState(null, "", url);
    } catch {
      /* no history: the tab still shows */
    }
  }

  function draw() {
    const w = wide();
    if (w) shell.classList.add("lk-wide");
    else shell.classList.remove("lk-wide");
    shell.dataset.shown = state.tab;
    if (settings) shell.dataset.page = "settings";
    else delete shell.dataset.page;
    const bar = {
      active: state.tab === "games" ? "pitches" : state.tab,
      who: state.who,
      chips: state.chips,
      tabs: tabs(),
      toFinish: state.toFinish,
      onTab: (id: string) => {
        // Your games lies over Pitches: its tab goes back to the list, as its BACK does
        if (id === "pitches" && here() === "#games")
          globalThis.location.hash = TAB_HASH.pitches;
        else show(id);
      },
      onSignIn: () => signIn?.(),
      onSettings: () => showSettings(),
      onChips: tabs().includes("locker") ? () => show("locker") : null,
    };
    render(w ? <WideBar {...bar} /> : <TopBar {...bar} />, top);
    render(w ? null : <GameBar {...bar} />, bottom);
    render(
      <PlayScreen
        who={state.who}
        returning={state.returning}
        today={state.today}
        modesToday={state.modesToday}
        solo={state.solo}
        backyard={state.backyard}
        wide={w}
        pitchHref={pitchHref}
        onSignIn={() => signIn?.()}
        modes={state.modes}
        mode={state.mode}
        modeDir={state.modeDir}
        modeLevel={state.modeLevel}
        onMode={(id: any, dir: number | undefined) => pickMode(id, dir)}
        onModes={() => openOver("modes")}
        onModeLevel={() => openOver("levels")}
        onHow={onHow}
      />,
      play,
    );
    const now = state.modes.find(
      (m: Record<string, any>) => m.id === state.mode,
    );
    render(
      state.over === "modes" && state.modes.length ? (
        <ModePicker
          modes={state.modes}
          mode={state.mode}
          onMode={(id: any) => {
            state.over = null;
            pickMode(id);
          }}
          onClose={closeOver}
        />
      ) : state.over === "levels" && now?.id && !now.locked ? (
        <LevelCard
          title={MODES_TEXT.levels}
          levels={now.home?.levels ?? MODE_LEVELS}
          level={state.modeLevel}
          botArt={BOT_ART}
          onPick={(level: any) => {
            state.over = null;
            state.modeLevel = level;
            onModeLevel?.(state.mode, level);
            draw();
          }}
          onClose={closeOver}
        />
      ) : null,
      overHost,
    );
    // with no modes there is nothing here, and the Park is the home's as it was
    const place = state.modes.find(
      (m: Record<string, any>) => m.id === state.mode,
    )?.home?.scenery;
    scenery.show(place ?? null);
    scenery.warm(
      state.modes
        .flatMap((m: Record<string, any>) => [m.home?.scenery?.src, m.art])
        .filter(Boolean),
    );
    if (pick) pick.hidden = state.tab !== "pitches";
    play.hidden = state.tab !== "play";
    if (told !== state.tab) {
      told = state.tab;
      onTab?.(state.tab);
    }
  }

  const openOver = (what: string) => {
    state.over = what;
    draw();
  };
  const closeOver = () => {
    state.over = null;
    draw();
  };
  // Another mode: `dir` the way it comes in from (1 the right, -1 the left, 0 at once)
  function pickMode(id: any, dir = 0) {
    if (id === state.mode) return draw();
    state.modeDir = dir;
    state.mode = id;
    onMode?.(id, dir);
    draw();
  }

  // Settings goes: `why` "tab" when a tab was picked over it, "back" when the browser's
  // back took it, "close" by its own back button
  function closeSettings(why = "tab") {
    const s = settings;
    if (!s) return;
    settings = null;
    s.close?.(why);
    draw();
  }

  function closeScreen() {
    const s = screen;
    screen = null;
    s?.close?.("tab");
  }

  // `stepped`: Settings' address is a step in this page's history (pushed here, or
  // reached by back or forward), so its back button steps back; opened at the page's
  // first address it has none, and its back button stays in the game
  function showSettings({
    push = true,
    stepped = push,
  }: { push?: boolean; stepped?: any } = {}) {
    if (settings || !openSettings) return;
    settingsPushed = stepped;
    if (push) address(SETTINGS_HASH);
    settings = openSettings(host, {
      // its own back: the step back in history when it has one, else to the tab
      onBack: () => {
        if (settingsPushed && here() === SETTINGS_HASH) history.back();
        else {
          address((TAB_HASH as Record<string, any>)[state.tab], {
            push: false,
          });
          closeSettings("close");
        }
      },
      onClose: () => {
        if (!settings) return;
        settings = null;
        draw();
      },
      show: (id: any) => show(id),
    });
    draw();
  }

  async function show(
    id: string,
    extra: any = {},
    { push = true }: { push?: boolean } = {},
  ) {
    if (!screens().includes(id)) id = "play";
    want = null;
    const over = !!settings;
    closeSettings("tab");
    // the address follows the tab; over Settings the tab takes Settings' step
    if (tabFromHash(here()) !== id || here() === SETTINGS_HASH)
      address((TAB_HASH as Record<string, any>)[id], { push: push && !over });
    if (id === state.tab && (screen || !open[id])) {
      draw();
      return;
    }
    closeScreen();
    state.tab = id;
    const asked = ++opening;
    draw();
    const opener = open[id];
    if (!opener) return;
    let s: any = null;
    const onClose = (why: string) => {
      if (screen !== s) return;
      screen = null;
      // closed from inside (signed out, deleted): back to PLAY, in the same step
      if (why !== "tab" && state.tab === id) show("play", {}, { push: false });
    };
    try {
      s = await opener(host, {
        ...extra,
        onClose,
        show: (next: any, more: any) => show(next, more),
        settings: () => showSettings(),
      });
    } catch (err) {
      console.warn(`The ${id} tab did not open:`, err);
      s = null;
    }
    if (asked !== opening || state.tab !== id) {
      s?.close?.("tab");
      return;
    }
    screen = s;
    if (!s) {
      // nothing to show (signed out meanwhile, no answer): PLAY
      show("play", {}, { push: false });
    }
  }

  // the browser's back and forward: the tab (and Settings) the address names
  function followAddress() {
    const hash = here();
    if (hash === SETTINGS_HASH) {
      if (!settings) showSettings({ push: false, stepped: true });
      return;
    }
    if (settings) closeSettings("back");
    const id = tabFromHash(hash);
    if (!screens().includes(id)) {
      // not there yet (the account or its switches not heard): wait for it; never
      // there (signed out): PLAY, in this same step
      if (mayCome(id)) want = id;
      else show("play", {}, { push: false });
      return;
    }
    if (id !== state.tab || !screen) show(id, {}, { push: false });
  }

  function set(next: any) {
    Object.assign(state, next);
    if (want && screens().includes(want)) {
      const id = want;
      want = null;
      show(id, {}, { push: false });
      return;
    }
    if (want && !mayCome(want)) {
      // signed out: the tab asked for will not come; PLAY in its place
      want = null;
      address((TAB_HASH as Record<string, any>)[state.tab], { push: false });
    }
    if (!screens().includes(state.tab)) {
      if (settings) {
        // signed out from Settings: Settings stays, PLAY goes under it
        closeScreen();
        state.tab = "play";
        draw();
        return;
      }
      show("play", {}, { push: false });
      return;
    }
    draw();
  }

  globalThis.addEventListener?.("popstate", followAddress);
  wideMedia?.addEventListener?.("change", draw);
  draw();
  if (here() === SETTINGS_HASH) showSettings({ push: false });
  if (park) park(canvas);
  return {
    el: shell,
    host,
    set,
    show,
    tab: () => state.tab,
    stop: () => globalThis.removeEventListener?.("popstate", followAddress),
  };
}
