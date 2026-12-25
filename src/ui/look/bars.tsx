// The bars of the game's tabs (the canvas's GTopBar, GBar and GWideBar parts;
// docs/CLIENT.md "The tabs"). On a phone two bars stay put and only the middle scrolls:
// the top bar (the logo, your chips, the gear) and the game bar (five tabs, each the
// game's own art, PLAY the King medallion in the middle). On a wide screen
// (src/ui/wide.ts WIDE_QUERY) they are one top bar: the logo, the tabs in an ink pill,
// your chips and the gear. Signed out there are two tabs, Pitches and PLAY, and SIGN IN
// where the chips go.
//
//   <TopBar who chips onSignIn onSettings onChips />
//   <GameBar active who tabs onTab />
//   <WideBar active who chips tabs onTab onSignIn onSettings onChips />
//
//   who    { state, name, king }: state "unknown" (not heard yet, or accounts off),
//          "out", "in" (with a profile) or "no-card" (signed in, no profile yet)
//   chips  the balance, or null (not shown)
//   active the tab shown: pitches, locker, play, badges, you (or none)
//   tabs   the tabs to show, in TAB_IDS order (tabsFor(state) when not given; the shell
//          leaves out Locker and Badges while their switches are off)
//
// Test hooks kept from the head they replace: home-signin (SIGN IN), home-settings (the
// gear), home-account-card and home-account-name (your face and name, the You tab).
import { localeFor, sentence, wordTable } from "../../game/translate.ts";
import { GearIcon, PitchArt } from "./parts.tsx";
import { avatarId, ART_LIST } from "../art.ts";
import { chipArt } from "../chip-art.ts";
import { CountUp } from "./count-up.tsx";
import { MODES_TEXT } from "./modes.tsx";

export const BAR_TEXT = wordTable({
  pitches: "Pitches",
  games: "Games",
  locker: "Locker",
  play: "PLAY",
  badges: "Badges",
  you: "You",
  // drawn in capitals by the style (SIGN IN); the words are the head's, as Settings says them
  signIn: "Sign in",
  settings: "Settings",
  logo: "Throwing Wood",
  main: "Main",
  chips: (n: any) => sentence`${chipsWords(n)} chips. Open the Locker`,
  // emotes off: the balance stays, the Locker (and its Shop) does not (Jamie, 2026-12-15)
  chipsOnly: (n: any) => sentence`${chipsWords(n)} chips`,
  youLabel: (name: any) => sentence`${name}. Your profile`,
  makeProfile: "Make your profile",
});

export const TAB_IDS = ["pitches", "locker", "play", "badges", "you"];

// The tabs a player has: all five signed in, Pitches and PLAY otherwise.
export const tabsFor = (state: string) =>
  state === "in" || state === "no-card" ? TAB_IDS : ["pitches", "play"];

export const chipsWords = (n: number) =>
  Number(n || 0).toLocaleString(localeFor("en-US"));

export const LOGO = "/art/opening.png";
export const KING_ART = "/art/avatars/day-king-256.png";
export const BADGE_ART = "/art/badges/winner-club-128.png";

const sizes = ART_LIST.sizes;
const sizeFor = (px: number) =>
  sizes.find((s) => s >= px) ?? sizes[sizes.length - 1];

// Your face: your profile's avatar, the guest's grey king otherwise.
export function faceSrc(who: Record<string, any>, px: number) {
  const id = who?.state === "in" ? avatarId(who.king) : "day-king";
  return `/art/avatars/${id}-${sizeFor(px * 2)}.png`;
}

const isGuestFace = (who: Record<string, any>) => who?.state !== "in";

function youName(who: Record<string, any>) {
  return who?.state === "in" && who.name ? who.name : BAR_TEXT.you;
}

function youTest(who: Record<string, any>) {
  if (who?.state === "in") return "home-account-card";
  if (who?.state === "no-card") return "home-make-card";
  return "tab-you";
}

function ChipsPill({
  chips,
  onChips,
  wide = false,
}: {
  chips?: any;
  onChips?: any;
  wide?: boolean;
}) {
  // with no Locker to open (emotes off) the pill is the balance alone, not a button
  const Tag: any = onChips ? "button" : "span";
  return (
    <Tag
      type={onChips ? "button" : undefined}
      role={onChips ? undefined : "img"}
      class={`lk-chips${wide ? " lk-chips-wide" : ""}`}
      aria-label={onChips ? BAR_TEXT.chips(chips) : BAR_TEXT.chipsOnly(chips)}
      onClick={onChips || undefined}
      data-test="look-chips"
    >
      <img {...chipArt(wide ? 38 : 34)} />
      <CountUp value={Number(chips) || 0} format={chipsWords} />
    </Tag>
  );
}

function SignIn({ onSignIn }: { onSignIn?: any }) {
  return (
    <button
      type="button"
      class="lk-signin"
      onClick={onSignIn}
      data-test="home-signin"
    >
      {BAR_TEXT.signIn}
    </button>
  );
}

function Gear({
  onSettings,
  wide = false,
}: {
  onSettings?: any;
  wide?: boolean;
}) {
  return (
    <a
      class={`lk-round${wide ? " lk-round-lg" : ""}`}
      href="/settings/"
      aria-label={BAR_TEXT.settings}
      data-test="home-settings"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
        e.preventDefault();
        onSettings?.();
      }}
    >
      <GearIcon />
    </a>
  );
}

function Logo({ wide }: { wide?: any }) {
  return (
    <img
      class="lk-logo"
      src={LOGO}
      alt={BAR_TEXT.logo}
      width={wide ? 112 : 100}
      height={wide ? 56 : 50}
    />
  );
}

export function TopBar({
  who,
  chips = null,
  onSignIn,
  onSettings,
  onChips,
}: {
  who?: any;
  chips?: any;
  onSignIn?: any;
  onSettings?: any;
  onChips?: any;
}) {
  const state = who?.state ?? "unknown";
  return (
    <header class="lk-topbar" data-test="look-topbar">
      <Logo />
      <span class="lk-grow" />
      {(state === "in" || state === "no-card") && chips != null ? (
        <ChipsPill chips={chips} onChips={onChips} />
      ) : null}
      {state === "out" ? <SignIn onSignIn={onSignIn} /> : null}
      <Gear onSettings={onSettings} />
    </header>
  );
}

function tabArt(id: string, who: any, on: boolean, wide: boolean) {
  if (id === "play")
    return (
      <img
        class="lk-tab-king"
        src={KING_ART}
        alt=""
        width={wide ? 44 : 76}
        height={wide ? 44 : 76}
      />
    );
  if (id === "pitches") return <PitchArt h={wide ? 36 : on ? 44 : 36} />;
  if (id === "games") return <GamesArt h={wide ? 32 : 36} />;
  const px = wide ? 36 : on ? 44 : 36;
  if (id === "you")
    return (
      <img
        class={`lk-tab-face${isGuestFace(who) ? " guest-face" : ""}`}
        src={faceSrc(who, px)}
        alt=""
        width={px}
        height={px}
      />
    );
  if (id === "locker") return <img class="lk-tab-art" {...chipArt(px)} />;
  return (
    <img class="lk-tab-art" src={BADGE_ART} alt="" width={px} height={px} />
  );
}

// The Games tab, in Pitches' place while a game mode is picked: a score board, and how
// many games are waiting.
function GamesArt({ h }: { h?: any }) {
  return (
    <svg
      class="lk-games-art"
      width={(h * 30) / 36}
      height={h}
      viewBox="0 0 30 36"
      aria-hidden="true"
    >
      <rect
        x="2"
        y="4"
        width="26"
        height="28"
        rx="3"
        fill="#16130f"
        stroke="#fbf6ea"
        stroke-width="2"
      />
      <path
        d="M2 14h26M2 23h26M12 4v28M20 4v28"
        stroke="#fbf6ea"
        stroke-width="1.5"
      />
      <rect x="20.5" y="14.5" width="7" height="8" fill="#f2b705" />
    </svg>
  );
}

function Badge({ n }: { n?: any }) {
  return n > 0 ? (
    <span class="lk-count" aria-hidden="true">
      {n > 9 ? "9+" : n}
    </span>
  ) : null;
}

function tabWords(id: string, who: any) {
  return id === "you" ? youName(who) : BAR_TEXT[id];
}

export function GameBar({
  active = "play",
  who,
  tabs = null,
  toFinish = 0,
  onTab,
}: {
  active?: string;
  who?: any;
  tabs?: any;
  toFinish?: number;
  onTab?: any;
}) {
  tabs ??= tabsFor(who?.state);
  return (
    <nav
      class="lk-gamebar"
      aria-label={BAR_TEXT.main}
      data-test="look-gamebar"
      data-tabs={tabs.length}
    >
      <div class="lk-gamebar-ink">
        {tabs.map((id: any) => {
          const on = id === active;
          const words = tabWords(id, who);
          return (
            <button
              type="button"
              key={id}
              class={`lk-tab lk-tab-${id}${on ? " lk-on" : ""}`}
              aria-current={on ? "page" : undefined}
              aria-label={
                id === "you" && who?.state === "in"
                  ? BAR_TEXT.youLabel(words)
                  : id === "games"
                    ? MODES_TEXT.gamesOpen(toFinish)
                    : words
              }
              data-tab={id}
              data-test={id === "you" ? youTest(who) : `tab-${id}`}
              onClick={() => onTab?.(id)}
            >
              <span class="lk-tab-plate">
                {tabArt(id, who, on, false)}
                {id === "games" ? <Badge n={toFinish} /> : null}
                {id === "play" ? null : (
                  <span
                    class="lk-tab-word"
                    data-test={
                      id === "you" && who?.state === "in"
                        ? "home-account-name"
                        : undefined
                    }
                  >
                    {words}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function WideBar({
  active = "play",
  who,
  chips = null,
  tabs = null,
  toFinish = 0,
  onTab,
  onSignIn,
  onSettings,
  onChips,
}: {
  active?: string;
  who?: any;
  chips?: any;
  tabs?: any;
  toFinish?: number;
  onTab?: any;
  onSignIn?: any;
  onSettings?: any;
  onChips?: any;
}) {
  const state = who?.state ?? "unknown";
  tabs ??= tabsFor(state);
  return (
    <header class="lk-widebar" data-test="look-widebar">
      {/* the two sides share what the pill leaves, so the pill stands in the
          middle of the bar whatever each side holds */}
      <span class="lk-wide-side">
        <Logo wide />
      </span>
      <nav class="lk-pill" aria-label={BAR_TEXT.main}>
        {tabs.map((id: any) => {
          const on = id === active;
          const words = tabWords(id, who);
          return (
            <button
              type="button"
              key={id}
              class={`lk-wtab lk-wtab-${id}${on ? " lk-on" : ""}`}
              aria-current={on ? "page" : undefined}
              aria-label={
                id === "you" && state === "in"
                  ? BAR_TEXT.youLabel(words)
                  : id === "games"
                    ? MODES_TEXT.gamesOpen(toFinish)
                    : undefined
              }
              data-tab={id}
              data-test={id === "you" ? youTest(who) : `tab-${id}`}
              onClick={() => onTab?.(id)}
            >
              {tabArt(id, who, on, true)}
              <span
                data-test={
                  id === "you" && state === "in"
                    ? "home-account-name"
                    : undefined
                }
              >
                {words}
              </span>
              {id === "games" ? <Badge n={toFinish} /> : null}
            </button>
          );
        })}
      </nav>
      <span class="lk-wide-side lk-wide-end">
        {(state === "in" || state === "no-card") && chips != null ? (
          <ChipsPill chips={chips} onChips={onChips} wide />
        ) : null}
        {state === "out" ? <SignIn onSignIn={onSignIn} /> : null}
        <Gear onSettings={onSettings} wide />
      </span>
    </header>
  );
}
