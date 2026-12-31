// The ways into the game that more than one page offers: PLAY, the App Store, the
// Android preview, the open games and a link to another site.
import { esc } from "./layout.ts";
import {
  ANDROID_PREVIEW,
  APP_STORE_BADGE,
  APP_STORE_URL,
  TESTFLIGHT_URL,
} from "./site.ts";

export const external = (href: string, text: string) =>
  `<a href="${esc(href)}" rel="noopener">${text}</a>`;

// PLAY (the Throwing Wood 1.0 build list, "The website" 1, as PLAY NOW): a match against
// a bot on a pitch of its own (public/js/start.js makes the code; without
// scripts /p/ does). `play=1` asks the game to start at once on a device with no
// kept match options, and to open the options card on one that has played
// (src/main.ts startSolo, src/ui/cards.ts soloKept).
export const PLAY_NOW = "?solo=1&play=1";
// base: where the game is (config.gameBase: the game's host in the deploy build once
// it is live, else "" for this host; gameBase in src/site/site.ts).
export const playNow = (base = "") =>
  `<a class="button button--start" href="${esc(base)}/p/${esc(PLAY_NOW)}" data-pitch="${esc(PLAY_NOW)}" data-test="play-now">Play</a>`;

// The iPhone app's way in, wherever a page offers it: Apple's badge while
// APP_STORE_URL is set (src/site/site.ts, the one switch), without it the
// TestFlight wording, and the /ios/ page if neither link is there.
export function storeLink({
  appStore = APP_STORE_URL,
  testflight = TESTFLIGHT_URL,
}: { appStore?: string; testflight?: string } = {}) {
  if (appStore)
    return `<a class="store-badge" href="${esc(appStore)}" rel="noopener" data-test="app-store"><img src="${APP_STORE_BADGE}" width="144" height="48" alt="Download on the App Store"></a>`;
  if (testflight)
    return `<a class="button" href="${esc(testflight)}" rel="noopener" data-test="testflight">Join the TestFlight</a>`;
  return `<a class="button" href="/ios/">iPhone and iPad</a>`;
}

// The Android preview beside the App Store's badge (Jamie, 2026-12-31): our own words on
// a plain black button of the badge's height, never a store's badge. It opens the
// install steps, further down the home page.
export const androidLink = () =>
  `<a class="android-get" href="/#on-android" aria-label="Get the preview for Android, ${ANDROID_PREVIEW.label}"><span>Get the preview for</span><b>Android</b></a>`;

// The list of open games (public/js/open-games.js reads the pitch server's
// GET /open): only when this build has a pitch server. `quiet` (the home page) keeps
// it hidden while no game is listed; the game's own home says there are none.
export function openGames(
  pitchUrl: string | undefined,
  base = "",
  { quiet = false }: { quiet?: boolean } = {},
) {
  if (!pitchUrl) return "";
  return `<div class="open-games" aria-labelledby="open-games" role="region" data-pitchserver="${esc(pitchUrl)}" data-game="${esc(base)}"${quiet ? " data-quiet" : ""} hidden>
      <h3 class="display" id="open-games">Open games</h3>
      <p>These pitches are open to anyone. Join one and pick a side, or watch a match.</p>
      <ul class="open-list" data-open-list></ul>
      <p class="open-status" data-open-status role="status">Looking for open games...</p>
    </div>`;
}

// The game's own home on the reading pages' links: play.throwingwood.com's root where it
// is live, else /play/ on this host. Signing in, chips and badges live there.
export const gameHome = (base = "") => (base ? `${base}/` : "/play/");
