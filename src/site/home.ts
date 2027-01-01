// The home page, /: the design of 2026-12-31 ("Games first", the third of three; Jamie:
// "The rest looks solid"). Its four jobs, in Jamie's words: "market the game and get
// people playing", make "multiplayer, modes, localization land", "create hype and
// reputation for the Kubb engine" and "help people share the game". The order: the four
// games, what 4.3 brought, playing with friends (the TV and the languages with it), the
// Kubb Engine, the ways to start and every place it runs, sharing, real kubb and the
// newsletter.
//
// The words are plain full sentences about the game, never "I" or "we", and never a
// slogan. Batons and kubbs, never sticks and blocks (Jamie, 2026-12-04). PLAY is the
// page's one marigold button. Nothing is announced before it is live but Steam's "coming
// soon", which Jamie asked for (2026-12-31).
import fs from "node:fs";
import { esc, page } from "./layout.ts";
import { signup } from "./newsletter.ts";
import { homeData } from "./structured.ts";
import { img } from "./media.ts";
import { laws, selfPlay, throwFigure, throwStage } from "./engine-show.ts";
import {
  androidLink,
  external,
  gameHome,
  openGames,
  playNow,
  storeLink,
} from "./links.ts";
import {
  ANDROID_PREVIEW,
  APP_STORE_ID,
  APP_STORE_URL,
  APPLE_TV_IN_STORE,
  ENGINE_REPO,
  GAME_READY,
  HOME_TITLE,
  MAC_IN_STORE,
  SITE_TITLE,
  appList,
  appOn,
} from "./site.ts";

// Everything the page promises is playable once the game is in place: a
// pitch link with friends, the bots and practice. No notice then.
const BUILDING = GAME_READY
  ? ""
  : `<p class="notice">The game is still being built. Until it is, a pitch only says so.</p>`;

// "iPhone, iPad and Apple TV", from the store switches (site.ts)
const inTheStore = () => {
  const names = [
    "iPhone",
    "iPad",
    MAC_IN_STORE && "Mac",
    APPLE_TV_IN_STORE && "Apple TV",
  ].filter(Boolean);
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

function hero(base: string) {
  return `<section class="frame top">
  <h1 class="top__title">Play four kinds of kubb</h1>
  <div class="top__side">
    <p class="top__lede">Throwing Wood is a free kubb game for your phone, computer and TV. Play against bots or with your friends. There are no ads.</p>
    <div class="top__go">
      ${playNow(base)}
      <div class="top__stores">${storeLink()}${androidLink()}</div>
    </div>
    <p class="top__on">On ${inTheStore()}. <a class="nowrap" href="#steam">Coming soon to Steam.</a></p>
    ${BUILDING}
  </div>
</section>`;
}

// The four games, each with the face the game's own home gives it (src/modes/,
// src/ui/look/kubb-mode.svg), a picture from the 4.3.5 app and a link to its part of
// /modes/. A fact may carry a link of its own.
const face = (file: string) =>
  fs
    .readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
    .replace("<svg ", '<svg class="mode__face" aria-hidden="true" ');
type Mode = {
  id: string;
  name: string;
  art: string;
  picture: string;
  alt: string;
  line: string;
  facts: string[];
  tag?: string;
};
export const MODES: Mode[] = [
  {
    id: "kubb",
    name: "Kubb",
    art: "ui/look/kubb-mode.svg",
    picture: "mode-kubb",
    alt: "A baton hits a kubb on the park pitch, and a burst reads TOK!",
    line: "Knock down the other team’s kubbs, then the king.",
    facts: [
      '<a href="/rules/">U.S. championship rules</a>',
      '<a href="/scenes/">Nine places to play</a>',
      "Up to six a side",
    ],
  },
  {
    id: "baseball-kubb",
    name: "Baseball Kubb",
    art: "modes/baseball/art.svg",
    picture: "mode-baseball",
    alt: "A run in Baseball Kubb, in a ballpark full of people",
    line: "Kubb played in innings. Every baseline kubb is a run.",
    facts: [
      "Six batons, three strikes",
      "Six to nine innings",
      "Created by Andy Terveer",
    ],
  },
  {
    id: "speed-kubb",
    name: "Speed Kubb",
    art: "modes/speed/art.svg",
    picture: "mode-speed",
    alt: "The start of a King Race on the race track",
    line: "A race where everyone throws at the same time.",
    facts: [
      "King Race: knock down your king first",
      "Kubb 99: be the last one left",
      "Up to twelve players",
    ],
  },
  {
    id: "power-kubb-preview",
    name: "Power Kubb",
    art: "modes/power/art.svg",
    picture: "mode-power",
    alt: "A Bomb Baton blows up in Power Kubb",
    line: "Good throws earn power to spend on special moves.",
    facts: ["Giant Baton", "Boulder", "Bomb Baton"],
    tag: "Preview",
  },
];
function modes() {
  return `<section class="frame modes" id="modes" aria-label="The games">
  ${MODES.map(
    (m, i) => `<article class="mode">
    <div class="mode__shot">${img(m.picture, m.alt, { cls: "mode__picture", eager: i === 0 })}${m.tag ? `<span class="mode__tag">${m.tag}</span>` : ""}</div>
    <div class="mode__name">${face(m.art)}<h2>${m.name}</h2></div>
    <p class="mode__line">${m.line}</p>
    <ul class="mode__facts">${m.facts.map((f) => `<li>${f}</li>`).join("")}</ul>
    <p class="mode__more"><a class="more" href="/modes/#${m.id}">How it plays<span class="visually-hidden">: ${m.name}</span></a></p>
  </article>`,
  ).join("\n  ")}
</section>`;
}

// For players coming back: what the newest release changed. What's new has the rest.
function whatsNew() {
  return `<section class="frame new" id="new" aria-labelledby="new-title">
  <div class="new__inner">
    <h2 id="new-title">New in 4.3</h2>
    <ul>
      <li>You can play all four games on any pitch.</li>
      <li>The game runs smoother and uses less battery.</li>
      <li>Games with friends run on a server, so one slow phone doesn’t slow down everyone else.</li>
    </ul>
    <a class="more" href="/changelog/">What’s new</a>
  </div>
</section>`;
}

// The languages the game speaks, each in its own (src/i18n)
export const LANGUAGES = [
  ["en", "English"],
  ["sv", "Svenska"],
  ["de", "Deutsch"],
  ["es", "Español"],
  ["da", "Dansk"],
  ["fr", "Français"],
  ["nl", "Nederlands"],
];

function friends() {
  return `<section class="friends" id="together" aria-labelledby="together-title">
  <div class="frame">
    <div class="friends__inner">
      <div class="friends__text">
        <h2 class="display big" id="together-title">Play with your friends</h2>
        <p>Send your friends a link and they can play in their browser. They don’t need the app or an account. Up to twelve people can play on the same pitch.</p>
        <p><a class="more" href="/play-together/">How to play together</a></p>
        <div class="friends__tv">
          <h3>On Apple TV</h3>
          <p>Put the pitch on your TV. Everyone in the room scans the code and throws from their own phone.</p>
          <p><a class="more" href="/ios/#tv">Get it for Apple TV</a></p>
        </div>
      </div>
      <div class="friends__screen">${img("tv", "A kubb pitch on a TV, with a code in the corner to scan with a phone", { cls: "friends__picture" })}</div>
    </div>
    <div class="tongues">
      <p>Each player can use their own language.</p>
      <ul aria-label="Languages">${LANGUAGES.map(([code, name]) => `<li lang="${code}">${name}</li>`).join("")}</ul>
    </div>
  </div>
</section>`;
}

const FACTS = [
  [
    "The same on every device",
    "A throw lands in exactly the same place on an iPhone, in a browser and on the game server. That keeps everyone on a pitch in the same game.",
  ],
  [
    "Compared with MuJoCo",
    "MuJoCo is a physics engine used in robotics research. The same hits and falls are run in both engines and compared.",
  ],
  [
    "Compared with real games",
    "The bots and the physics are compared with scores from real tournaments and videos of real throws.",
  ],
  [
    "Open source",
    "The code is on GitHub. Anyone can read it or use it in their own game.",
  ],
];
function engineSection(config: any = {}) {
  return `<section class="engine" id="engine" aria-labelledby="engine-title">
  <div class="frame engine__inner">
    <div class="engine__head">
      <h2 class="engine__title" id="engine-title">The Kubb Engine does the math on every throw</h2>
      <p>This is the physics inside Throwing Wood. It uses the size and weight of real kubbs and batons to work out how they fly, hit and fall. It makes Throwing Wood the most advanced kubb game there is.</p>
    </div>
    ${throwStage(config)}
    ${throwFigure()}
    ${laws()}
    ${selfPlay()}
    <ul class="engine__facts">
      ${FACTS.map(([name, words]) => `<li><h3>${name}</h3><p>${words}</p></li>`).join("\n      ")}
    </ul>
    <p class="engine__more"><a class="more" href="/engine/">More about the Kubb Engine</a> <a class="more" href="${esc(ENGINE_REPO)}" rel="noopener">See the code</a></p>
  </div>
</section>`;
}

// The ways to start (#play, where /web/ lands): a bot, a pitch for friends, practice and
// watching, then the open games. Its links go to the game's host where it is live
// (config.gameBase). One go button per page, the hero's: these are plain.
function start(config: any = {}) {
  const base = esc(config.gameBase || "");
  return `<div class="start" id="play">
      <h2 class="display big" id="play-title">Start a game</h2>
      <ul class="start__list">
        <li><a class="button" href="${base}/p/?solo=1" data-pitch="?solo=1">Play a bot</a></li>
        <li><a class="button" href="${base}/p/?make=1" data-pitch="?make=1" data-start>New pitch</a></li>
        <li><a class="button" href="${base}/practice/">Practice</a></li>
        <li><a class="button" href="${base}/p/?watch=1" data-pitch="?watch=1">Watch the bots</a></li>
      </ul>
      <p>You don’t need an account to play. <a href="${esc(gameHome(config.gameBase))}">Sign in</a> with your email to make pitches for your friends and keep your chips and badges.</p>
      <p>Your name, your throw and the sound are in <a href="${base}/settings/">Settings</a>. Matches are recorded to help make the game better, and practice isn’t. The <a href="/privacy/">privacy page</a> says what the game keeps.</p>
      ${openGames(config.pitchUrl, base, { quiet: true })}
    </div>`;
}

// Every place the game runs (Jamie, 2026-12-04: the site "doesn't do an adequate job
// of showing the different 'platforms'"), one line each. The TV says "in
// beta" and points at /ios/ until App Review releases it; the TestFlight link itself
// stays on /ios/ alone.
export function platforms(config: any = {}, inStore: any = {}) {
  const tv = inStore.tv ?? APPLE_TV_IN_STORE;
  const store = external(APP_STORE_URL, "App Store");
  const get = (live: boolean, href: string) =>
    live ? store : `<a href="${href}">In beta: how to try it</a>`;
  const list = [
    [
      "web",
      "Your browser",
      "On a computer, a phone or a tablet. Nothing to install.",
      `<a href="${esc(gameHome(config.gameBase))}">Open the game</a>`,
    ],
    [
      "iphone",
      appOn(),
      "The app plays on the same pitches as the browser.",
      `<a href="/ios/">About the app</a> ${store}`,
    ],
    [
      "tv",
      "Apple TV",
      "One big pitch for everyone in the room.",
      get(tv, "/ios/#tv"),
    ],
    [
      "android",
      `Android <span class="tag">${ANDROID_PREVIEW.label}</span>`,
      "Play the bots or practice. It needs a 64-bit device running Android 10 or newer.",
      `<a href="${ANDROID_PREVIEW.apk}" rel="noopener">Download APK (${ANDROID_PREVIEW.size})</a> ${external(ANDROID_PREVIEW.instructions, "How to install")}`,
    ],
    [
      "playdate",
      "Playdate",
      "A kubb game of its own, in black and white. You throw with the crank.",
      `<a href="/playdate/">The Playdate game</a>`,
    ],
    ["steam", "Steam", "Coming soon.", ""],
  ];
  return `<div class="places" id="platforms">
      <h2 class="display big" id="platforms-title">Where you can play</h2>
      <ul>
        ${list
          .map(
            ([id, name, words, go]) =>
              `<li id="on-${id}"><h3>${name}</h3><p>${words}</p>${go ? `<p class="places__go">${go}</p>` : ""}</li>`,
          )
          .join("\n        ")}
      </ul>
    </div>`;
}

// The desktop game, before it is on Steam (Jamie, 2027-01-01: "tease a 'Steam coming
// soon' section"). It has no store page yet: when it does, the link goes here, in
// platforms() and in the hero. The picture is the real desktop game with a controller
// (throwingwood-kotlin docs/DESKTOP.md "Playing it from a terminal").
function steam() {
  return `<section class="friends steam" id="steam" aria-labelledby="steam-title">
  <div class="frame friends__inner">
    <div class="friends__text">
      <h2 class="display big" id="steam-title">Coming soon to Steam</h2>
      <p>Play Throwing Wood full screen on your computer. Plug in a controller and throw, or use your mouse and keyboard.</p>
      <p><a class="more" href="#news">Get an email when it’s out</a></p>
    </div>
    <div class="friends__screen">${img("steam", "A game of kubb on a computer, in the middle of a throw, with a controller’s buttons on the screen", { cls: "friends__picture" })}</div>
  </div>
</section>`;
}

// What /share/ has, for the people who write about the game or show it to their club.
const SHARE_TILES = [
  [
    `${img("share-picture", "", { cls: "tile__picture" })}`,
    "Pictures",
    "Phone and TV",
  ],
  [
    `<img class="tile__logo" src="/share/small/logo.webp" width="880" height="440" alt="" loading="lazy" decoding="async">`,
    "Logo",
    "With the app icon",
  ],
  [
    `<svg class="tile__play" viewBox="0 0 74 74" width="52" height="52" aria-hidden="true"><circle cx="37" cy="37" r="34" fill="none" stroke="currentColor" stroke-width="4"/><path d="M30 23 54 37 30 51Z" fill="currentColor"/></svg>`,
    "Video",
    "To post or put on your site",
  ],
  [
    `${img("share-replay", "", { cls: "tile__picture" })}`,
    "Replays",
    "Post any game you finish",
  ],
];
function share() {
  return `<section class="frame sharing" id="share" aria-labelledby="share-title">
  <div class="sharing__head">
    <h2 class="display big" id="share-title">Share Throwing Wood</h2>
    <p>Writing about the game or making a video? You can use these pictures, logos and videos.</p>
  </div>
  <ul class="tiles">
    ${SHARE_TILES.map(([art, name, words]) => `<li><div class="tile__art">${art}</div><h3>${name}</h3><p>${words}</p></li>`).join("\n    ")}
  </ul>
  <p><a class="more" href="/share/">Get the pictures and logo</a></p>
</section>`;
}

function outside() {
  return `<div class="outside">
    <h2 class="display" id="outside-title">Play kubb outside</h2>
    <p>Kubb is a lawn game you play with real wood. Learn the rules, get a set and invite some friends.</p>
    <p><a class="more" href="/kubb/">How to start playing</a></p>
    <p>To keep score at a real game, use <a href="/pitchside/">Kubb: Pitchside</a> on your iPhone.</p>
  </div>`;
}

export function landing({
  tinylytics,
  config = {},
}: {
  tinylytics?: any;
  config?: any;
}) {
  const base = config.gameBase || "";
  const body = `${hero(base)}
${modes()}
${whatsNew()}
${friends()}
${engineSection(config)}
<section class="frame ways" aria-label="Start a game">
  <div class="ways__inner">
    ${start(config)}
    ${platforms(config)}
  </div>
</section>
${steam()}
${share()}
<div class="last">
  <div class="frame last__inner">
  ${outside()}
  ${signup({ size: "big" })}
  </div>
</div>`;
  return page({
    path: "/",
    title: HOME_TITLE,
    shareTitle: SITE_TITLE,
    description: `Play kubb free in your browser with friends or a bot: Kubb, Baseball Kubb, Speed Kubb and Power Kubb. Also on ${appList()} and Apple TV, with a preview for Android.`,
    body,
    bodyClass: "wide",
    tinylytics,
    app: APP_STORE_URL ? APP_STORE_ID : null,
    ld: homeData(config.gameBase),
    release: config.release?.text,
    scripts: [
      "/js/start.js",
      "/js/wood3d.js",
      "/js/throw3d.js",
      ...(config.pitchUrl ? ["/js/open-games.js"] : []),
    ],
  });
}
