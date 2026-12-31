// The landing pages: the game as a whole at / (home.ts), the iPhone app at /ios/, the
// Playdate game at /playdate/, the Kubb Engine at /engine/ and the Kubb sites we
// love at /love/ (Jamie, 2026-11-20: "We need to separately land the
// throwingwood.com website as a real landing page for the game, not just the
// game."). The web game's own page, /web/, is part of / since the 1.0 design.
//
// Every picture is a real capture: the web game in Playwright, the iPhone app's
// App Store screenshots (throwingwood-apple docs/store), the Playdate game's
// launcher card (throwingwood-playdate source/launcher/card.png) and a frame of a
// gameplay clip (public/landing/video/, fixed files made before web 3.0.24). They live in
// public/landing/ as WebP; img() reads each one's size from the file, so the
// page holds its place before it loads.
import fs from "node:fs";
import { esc, gamePage, page } from "./layout.ts";
import { signup } from "./newsletter.ts";
import { iosData } from "./structured.ts";
import { CHANGELOG } from "./changelog.ts";
import { ONLINE_NOTE } from "./versions.ts";
import {
  ANDROID_REPO,
  APP_STORE_ID,
  APP_STORE_URL,
  APPLE_TV_IN_STORE,
  ENGINE_REPO,
  IOS_REPO,
  PLAYDATE_REPO,
  SITE_TITLE,
  TESTFLIGHT_URL,
  VISION_IN_STORE,
  WEB_REPO,
  appList,
  appOn,
} from "./site.ts";

import { img } from "./media.ts";
import { laws, selfPlay, throwFigure, throwStage } from "./engine-show.ts";
import { landing } from "./home.ts";
import { external, playNow, storeLink } from "./links.ts";

// The engine's golden corpus, as vendored: /engine/ counts it, never a number
// typed by hand (it said 505 after 0.9.0 made it 523).
const GOLDEN = JSON.parse(
  fs.readFileSync(
    new URL("../../vendor/engine/golden/hashes.json", import.meta.url),
    "utf8",
  ),
).matches;
export const GOLDEN_COUNT = {
  matches: GOLDEN.length,
  hashes: GOLDEN.reduce(
    (n: number, m: Record<string, any>) => n + m.actions.length,
    0,
  ),
};

// /ios/: the iPhone and iPad app, in the App Store. The hero's way in comes from
// the switches in src/site/site.ts: APP_STORE_URL puts Apple's badge there
// (storeLink) and moves the TestFlight to its own section further down (iosBeta);
// without it the hero has TESTFLIGHT_URL's button, and no button if that is
// emptied too.
export function iosJoin(url = TESTFLIGHT_URL, appStore = APP_STORE_URL) {
  if (appStore)
    return `<p class="actions">${storeLink({ appStore })}</p>
<p class="actions__note">Free, for iPhone and iPad.</p>`;
  if (url)
    return `<p class="actions"><a class="button button--start" href="${esc(url)}" rel="noopener" data-test="testflight">Join the TestFlight</a></p>
<p class="actions__note">TestFlight is Apple’s app for trying apps early. Get it, then open the link on your iPhone or iPad.</p>`;
  return `<p class="notice" data-test="testflight-invite">The beta is by invitation for now.</p>
<p class="actions__note">You can play the same game in your browser.</p>
<p><a class="button" href="/#play">Play on the web</a></p>`;
}

// /ios/'s second way in, once the App Store is the first: the TestFlight, for
// people who want to test new versions (the owner, 2026-11-24). A plain button:
// the badge above is the page's highlight. Nothing without both links: with no
// App Store link the hero already carries the TestFlight (iosJoin).
export function iosBeta(url = TESTFLIGHT_URL, appStore = APP_STORE_URL) {
  if (!url || !appStore) return "";
  return `<section class="frame prose" aria-labelledby="beta">
  <h2 class="display" id="beta">Test new versions</h2>
  <p>New versions come out in TestFlight first. You can try them early and tell Jamie if something is wrong.</p>${ONLINE_NOTE ? `\n  <p data-test="online-note">Playing online with friends on the web needs the newest version, which is in TestFlight and not yet on the App Store.</p>` : ""}
  <p><a class="button" href="${esc(url)}" rel="noopener" data-test="testflight">Join the TestFlight</a></p>
  <p class="actions__note">TestFlight is Apple’s app for trying apps early. Get it, then open the link on your iPhone or iPad.</p>
</section>`;
}

// The two sections of /ios/ for someone who came from the App Store listing (the
// 1.0 build list, "The iPhone page for the store"): #support and #privacy. Each
// is a pointer, never a second copy of the words: Support links the support page
// (/support/, the listing's Support URL and the site's one support text), Privacy
// the privacy page.
export function storeSections() {
  return `<section class="band band--baton" aria-label="Support and privacy">
  <div class="frame help">
    <div class="help__one" id="support">
      <h2 class="display">Support</h2>
      <p>Something broken, or got an idea? The support page says how to reach Jamie, and has a few quick answers.</p>
      <p><a class="more" href="/support/">The support page</a></p>
    </div>
    <div class="help__one" id="privacy">
      <h2 class="display">Privacy</h2>
      <p>Accounts are optional. There are no ads, and nothing is ever sold. The privacy page says what the game keeps, on the web and in the app.</p>
      <p><a class="more" href="/privacy/">The privacy page</a></p>
    </div>
  </div>
</section>`;
}

// /ios/'s Apple TV and Apple Vision Pro, the same App Store record as the iPhone app.
// Their words are their App Store listings' (throwingwood-apple docs/store/LISTING.md,
// tvOS and visionOS 1.9.0). Until App Review releases one (APPLE_TV_IN_STORE,
// VISION_IN_STORE) its section says it is in beta and points at the TestFlight
// section below; once released, at the App Store.
export function appleTvVision(inStore: any = {}, testflight = TESTFLIGHT_URL) {
  const tv = inStore.tv ?? APPLE_TV_IN_STORE;
  const vision = inStore.vision ?? VISION_IN_STORE;
  const way = (live: boolean) =>
    live
      ? `<p class="actions">${storeLink()}</p>`
      : testflight
        ? `<p data-test="beta-note">It is in beta. Join the TestFlight below to try it now.</p>`
        : `<p data-test="beta-note">It is in beta, by invitation for now.</p>`;
  return `<section class="band band--baton" aria-label="Apple TV and Apple Vision Pro">
  <div class="frame screens">
    <div class="screens__one" id="tv">
      <h2 class="display">On Apple TV</h2>
      <p>Play kubb on your TV with everyone in the room. Start a pitch with the remote, and each person joins and throws from their own phone.</p>
      <p>When nobody is playing, two bots play each other and a code sits in the corner. Scan it with a phone and pick a team to start a match.</p>
      ${way(tv)}
    </div>
    <div class="screens__one" id="vision">
      <h2 class="display">On Apple Vision Pro</h2>
      <p>A full-size kubb pitch, 5 by 8 meters, lies on your own floor. Pinch the baton at your hip, swing underhand and open your fingers.</p>
      <p>Play a bot from Beginner to Pro, or practice. If you don’t have the space, you can put the pitch on a table.</p>
      ${way(vision)}
    </div>
  </div>
</section>`;
}

// The apps have the modes from 4.0: /ios/ says so once the App Store does
// (the newest iPhone entry in changelog.json, added the day Apple releases it; versions.ts
// IOS.appStore can stay behind it, since the Mac reads the same entry and may come later).
const IN_THE_STORE = CHANGELOG.find(
  (e: any) => e.part === "iphone" && e.channel === "app-store",
)?.version;
export const modesInApp = (appStore: string | null = IN_THE_STORE) =>
  Number(String(appStore).split(".")[0]) >= 4;

function ios({ tinylytics, config = {} }: { tinylytics?: any; config?: any }) {
  const body = `<section class="hero">
  <div class="frame hero__inner hero__split">
    <div class="hero__text">
      ${APP_STORE_URL ? "" : `<p class="label kicker">In beta on TestFlight</p>`}
      <h1 class="display">On ${appOn()}</h1>
      <p class="lede">Play kubb on your iPhone or iPad. ${modesInApp() ? "Tap to swing, tap for power and tap to let go." : "Wind up with your thumb and feel the meter tick."} There is also an app for <a href="#tv">Apple TV</a> and one for <a href="#vision">Apple Vision Pro</a>.</p>
      ${iosJoin()}
    </div>
    <div class="phones">
      ${img("ios-aim", "The iPhone app during a throw. A hand swings a baton round the meter, past marks for POWER and RELEASE.", { eager: true, cls: "shot shot--tall" })}
      ${img("ios-flight", "The iPhone app on the beach. A baton hits a kubb, and a burst reads TOK!", { cls: "shot shot--tall" })}
    </div>
  </div>
</section>
<section class="frame" aria-labelledby="app">
  <h2 class="display" id="app">In the app</h2>
  <ul class="features">
    <li><h3>Play online</h3><p>Join a pitch with a link or a code. Phones and browsers can join the same pitch.</p></li>
    <li><h3>Play a bot</h3><p>Play a full match against a bot. Stop partway and pick it up later.</p></li>
    ${
      modesInApp()
        ? `<li><h3>Four games</h3><p>Kubb, Baseball Kubb, Speed Kubb and Power Kubb, which is a preview. <a href="/modes/">How each one plays</a>.</p></li>
    `
        : ""
    }<li><h3>Practice</h3><p>Pick a scene, tap a kubb and throw. Nothing counts.</p></li>
    <li><h3>Sound</h3><p>You hear every hit. You can turn off the sound or the buzz in Settings.</p></li>
    <li><h3>Replays</h3><p>Watch a finished match again, throw by throw. Share its link.</p></li>
    <li><h3>The score sheet</h3><p>Every match is written down in Planet Kubb Notation. Copy it at the end.</p></li>
  </ul>
</section>
<section class="band band--wood" aria-labelledby="same">
  <div class="frame">
    <h2 class="display" id="same">Phones and browsers play together</h2>
    <p class="section__lede">You can play on an iPhone while a friend plays in a browser. You both see every throw land in the same place.</p>
    <p><a class="more" href="/engine/">How the Kubb Engine does it</a></p>
  </div>
</section>
${appleTvVision()}
${iosBeta()}
<section class="frame prose" aria-labelledby="source">
  <h2 class="display" id="source">Open source</h2>
  <p>The app is open source under the MIT license. Its code is ${external(IOS_REPO, "on GitHub")}. The <a href="/privacy/">privacy page</a> says what the game keeps, on the web and in the app.</p>
</section>
${storeSections()}
${signup()}`;
  return page({
    path: "/ios/",
    title: `${appList()}, Apple TV and Vision Pro · ${SITE_TITLE}`,
    description: `Kubb: Throwing Wood for ${appOn()}${APP_STORE_URL ? ", free on the App Store" : ", in beta on TestFlight"}. Throw with your thumb and play friends on the web.`,
    body,
    tinylytics,
    ld: iosData(),
    app: APP_STORE_URL ? APP_STORE_ID : null,
    release: config.release?.text,
  });
}

// /playdate/: the Playdate game, watched and installed right here (Jamie,
// 2026-11-20: "do not require people to go to the playdate site to download
// and install… reference the same file on that page… pull the video that we
// are using into the throwing wood.com page so folks can see the game before
// doing the work"). The reel, its poster, the screens and the build are the
// ones the Playdate games site shows (its src/pages.mjs and src/games.mjs),
// by their URLs there: one copy of each. The CSP allows that one origin for
// images and media (src/site/csp.ts). When the Playdate site moves to a new
// build, change PLAYDATE_BUILD to its URL, size and notes. The version shown
// is read from the file's own name (`make release` in throwingwood-playdate names it
// from the game's pdxinfo), so the page never names another.
export const PLAYDATE_MEDIA = "https://playdate.thingelstad.xyz/throwing-wood";
export const PLAYDATE_REEL = `${PLAYDATE_MEDIA}/reel/throwing-wood-3.2.0`;
export const PLAYDATE_BUILD = {
  url: "https://playdate.thingelstad.xyz/throwing-wood/downloads/ThrowingWood-4.0.0.pdx.zip",
  size: "1286 KB", // 1,316,599 bytes
  notes: [
    "Play Baseball Kubb against the Playdate, for 6 to 9 innings. Andy Terveer created Baseball Kubb.",
    "Turn on Stacking, and kubbs that touch stand as one stack.",
    "Throws run smoother, with no long pause at the end.",
    "A dot shows where your drilled kubb will land.",
  ],
};
export const playdateBuildFile = (url = PLAYDATE_BUILD.url) =>
  new URL(url).pathname.split("/").pop();
export const playdateBuildVersion = (url = PLAYDATE_BUILD.url) =>
  playdateBuildFile(url)!.match(/^ThrowingWood-(\d+\.\d+\.\d+)\.pdx\.zip$/)![1];

// Simulator captures from the Playdate site (800 x 480).
const PLAYDATE_SCREENS = [
  [
    "wind-up",
    "Aiming at the middle kubb with the prompt PRESS ON THE MARK beside the timing bar.",
  ],
  ["flight", "A baton turns in the air on its way to the far baseline."],
  ["hit", "A burst reading TOK! marks the instant a baton hits a kubb."],
  [
    "result",
    "One kubb down. The throw reads POWER ON, ON TIME, STEADY and STRAIGHT.",
  ],
  [
    "hand-off",
    "Team B takes the Playdate to throw two kubbs followed by four batons.",
  ],
  [
    "baseball",
    "Baseball Kubb in the bottom of the first. The Playdate leads 1 to 0, with six batons left to throw.",
  ],
  [
    "winner",
    "Team B wins by toppling the king in six turns with a 79% baton hit rate.",
  ],
];

const SIDELOAD_HELP = "https://help.play.date/games/sideloading/";

function playdate({
  tinylytics,
  config = {},
}: {
  tinylytics?: any;
  config?: any;
}) {
  const version = playdateBuildVersion();
  const body = `<section class="hero">
  <div class="frame hero__inner hero__split">
    <div class="hero__text">
      <p class="label kicker">In development</p>
      <h1 class="display">On Playdate</h1>
      <p class="lede">This is where the game began. Kubb in black and white on the little yellow handheld. The crank is your throwing arm.</p>
      <p>It isn’t in a store yet, but you can put the test build on your own Playdate today. It is free.</p>
      <p class="actions"><a class="button button--start" href="#get">Get the test build</a></p>
    </div>
    <figure class="hero__shot reel">
      <video class="shot shot--pixel reel__video" data-reel src="${PLAYDATE_REEL}.mp4" poster="${PLAYDATE_REEL}-poster.png" width="800" height="480" controls playsinline preload="metadata" aria-label="Kubb: Throwing Wood on Playdate, 21 seconds with no sound" aria-describedby="reel-about">
        <a href="${PLAYDATE_REEL}.mp4" rel="noopener">Watch the game in play (MP4, 21 seconds)</a>
      </video>
      <p id="reel-about" hidden>Team A takes the Playdate, throws two batons and passes it to Team B.</p>
      <figcaption>The game in the Playdate Simulator. 21 seconds, no sound.</figcaption>
    </figure>
  </div>
</section>
<section class="frame prose" aria-labelledby="what">
  <h2 class="display" id="what">What it is</h2>
  <p>Kubb is a lawn game from Sweden. You throw batons at the other side’s kubbs. Knock them all down, then topple the king to win.</p>
  <p>On Playdate you play offline, against the computer or by passing one handheld between teams. The game fits on the Playdate’s tiny black and white screen. The pitch is 5 meters by 8, seen from behind the thrower. Every baton and kubb is its real size, and real physics decides what falls. A baton can tumble, skid, or knock one kubb into the next. Throw it sideways like a helicopter and it doesn’t count.</p>
  <p>You play by the U.S. National Kubb Championship rules, with a 2-4-6 start. Every finished match is written down in Planet Kubb Notation, and you can read it back as a score sheet.</p>
</section>
<section class="frame prose" aria-labelledby="crank">
  <h2 class="display" id="crank">Crank to throw</h2>
  <p class="section__lede">The crank is your arm, and the throw is all timing.</p>
  <ol class="steps">
    <li><strong>Wind it back.</strong> Turn the crank back. The further back, the further the throw, and the arm stays where you leave it.</li>
    <li><strong>Start the swing.</strong> Press the d-pad, A or B, and the arm swings forward by itself.</li>
    <li><strong>Let it fly.</strong> Press again as it crosses the solid mark. An early release flies low and a late one flies high. If you miss the timing window, try again.</li>
  </ol>
  <p>Just want to throw? The aim circle starts on a kubb and the arc is picked for you. All you do is wind and time the swing. HOW TO PLAY teaches the rules on six short cards, and HOW TO THROW walks you through a throw with the real crank.</p>
  <table class="controls">
    <caption class="label">Before the throw</caption>
    <tbody>
      <tr><th scope="row">D-pad</th><td>Move the aim circle, before you wind. It doesn’t stick to a kubb, so you can aim off one for the wind.</td></tr>
      <tr><th scope="row">Hold A and the d-pad</th><td>Walk along the throwing line, step back, or come up to the advantage line</td></tr>
      <tr><th scope="row">Hold B, up and down</th><td>Plan the arc. You see the pitch over your shoulder.</td></tr>
      <tr><th scope="row">Hold B, left and right</th><td>Tilt the baton, or spin a drilled kubb</td></tr>
      <tr><th scope="row">Crank back</th><td>Wind the arm for distance</td></tr>
      <tr><th scope="row">D-pad, A or B</th><td>Start the swing, then press again on the mark to let go</td></tr>
    </tbody>
  </table>
</section>
<section class="frame" aria-labelledby="modes">
  <h2 class="display" id="modes">What you can play</h2>
  <ul class="features">
    <li><h3>Play the Playdate</h3><p>Choose Beginner, Club or Pro. Watch the computer’s throws from the side.</p></li>
    <li><h3>Baseball Kubb</h3><p>Innings and runs, against the Playdate.</p></li>
    <li><h3>Pass and play</h3><p>Pass the Playdate around. One to six can play on each side.</p></li>
    <li><h3>Saved players</h3><p>Each player keeps their own throw level, games and drill records. Easy slows the swing. Hard narrows the mark.</p></li>
    <li><h3>Seven drills</h3><p>8 Meters, The House, King Shots, Blast, The Wall, Around the Pitch and Doubles. Or just throw on an open pitch.</p></li>
    <li><h3>Wind</h3><p>Play on grass, and add wind if you dare.</p></li>
    <li><h3>Real wood sounds</h3><p>The knock of wood on wood, recorded from a real set.</p></li>
    <li><h3>Pick it up later</h3><p>Stop a match partway and finish it later.</p></li>
    <li><h3>Score sheets</h3><p>Every finished game is saved as a Planet Kubb score sheet you can read back.</p></li>
  </ul>
</section>
<section class="frame" aria-labelledby="screens">
  <h2 class="display" id="screens">Screens</h2>
  <p class="section__lede">Captured in the Playdate Simulator from build ${esc(version)} at twice the Playdate’s size.</p>
  <ul class="pd-screens">
    ${PLAYDATE_SCREENS.map(
      ([name, alt]) =>
        `<li><img class="shot shot--pixel" src="${PLAYDATE_MEDIA}/screens/${version}/${name}.png" width="800" height="480" alt="${esc(alt)}" loading="lazy" decoding="async"></li>`,
    ).join("\n    ")}
  </ul>
</section>
<section class="band band--wood" aria-labelledby="get">
  <div class="frame prose">
    <h2 class="display" id="get">Put it on your Playdate</h2>
    <p class="section__lede">This is test build ${esc(version)}. It is free. It may still change, and a thing or two may break.</p>
    <p><strong>Finish your match before updating.</strong> You can’t resume a match started in 3.2.0. Your players, histories, finished games and drill records carry over.</p>
    <p class="actions"><a class="button button--start" href="${esc(PLAYDATE_BUILD.url)}" rel="noopener" data-test="playdate-download">Download the game</a></p>
    <p class="actions__note">${esc(playdateBuildFile())}, ${esc(PLAYDATE_BUILD.size)}. A zipped Playdate game.</p>
    <ol class="steps pd-install">
      <li>Download the file and keep it zipped.</li>
      <li>Sign in at ${external("https://play.date/account/sideload/", "play.date")} and open your account’s Sideload page. Upload the file there. Your Playdate must be registered to your account.</li>
      <li>On your Playdate, open the Game Library (Settings, then Games, on older system versions). Refresh the list if it hasn’t, then download Kubb: Throwing Wood.</li>
    </ol>
    <p>A newer build goes on the same way and replaces this one. Panic’s ${external(SIDELOAD_HELP, "sideloading help")} shows other ways, like over USB.</p>
    <h3>New in ${esc(version)}</h3>
    <ul class="pd-notes">
      ${PLAYDATE_BUILD.notes.map((n) => `<li>${esc(n)}</li>`).join("\n      ")}
    </ul>
  </div>
</section>
<section class="frame prose" aria-labelledby="open">
  <h2 class="display" id="open">The same game, in color</h2>
  <p>No Playdate? The same game plays <a href="/#play">in your browser</a> and <a href="/ios/">on ${appList()}, Apple TV and Apple Vision Pro</a>, in color. They grew from this one, and all of them run the same <a href="/engine/">Kubb Engine</a>.</p>
  <p>The Playdate game is open source. Its code is ${external(PLAYDATE_REPO, "on GitHub")}.</p>
</section>
${signup()}`;
  return page({
    path: "/playdate/",
    title: `Playdate · ${SITE_TITLE}`,
    description:
      "Kubb: Throwing Wood for Playdate. Watch it play, then put the free test build on your Playdate. The crank is your throwing arm.",
    body,
    tinylytics,
    scripts: ["/js/reel.js"],
    release: config.release?.text,
  });
}

// /engine/'s pieces in 3D (Jamie, 2026-12-05: "put a 3D inspector like this on the Kubb
// Engine page"; the sets only): the build's file of the engine's models
// (tools/pieces.mjs) drawn by public/js/pieces.js. Its words are kubb-engine's
// docs/SESSION.md "Wood": the chamfer, the rounded baton ends,
// the carved crown, the paint a picture on the wood; the Vision Pro draws these models
// (throwingwood-apple docs/VISIONOS.md). Without a build's file there is no section.
function piecesSection(pieces: Record<string, any> | undefined) {
  if (!pieces?.url || !pieces.sets?.length) return "";
  const sets = pieces.sets
    .map(
      ({ id, name }: { id?: any; name?: any }) =>
        `<button type="button" class="chip" data-set="${esc(id)}" aria-pressed="${id === "usa"}">${esc(name)}</button>`,
    )
    .join("");
  return `<section class="frame pieces" aria-labelledby="pieces" data-pieces="${esc(pieces.url)}">
  <h2 class="display" id="pieces">The pieces up close</h2>
  <div class="prose">
    <p>The engine knows the exact shape of every piece. A kubb’s long edges are slightly rounded, a baton’s ends are rounded, and the king’s crown is cut into its top.</p>
    <p>Pick a set, then drag to turn it.</p>
  </div>
  <div class="pieces__stage">
    <canvas class="pieces__canvas" tabindex="0" aria-label="The kubb, king and baton of the set chosen below, in 3D. Drag or use the arrow keys to turn them."></canvas>
    <p class="pieces__status" data-pieces-status>Loading the pieces…</p>
  </div>
  <div class="chips pieces__chips" data-pieces-sets role="group" aria-label="Kubb set"><span class="label">Set</span>${sets}</div>
  <div class="chips pieces__chips" data-pieces-views role="group" aria-label="What to show"><span class="label">Show</span><button type="button" class="chip" data-view="three" aria-pressed="true">Kubb, king, baton</button><button type="button" class="chip" data-view="set" aria-pressed="false">The whole set</button></div>
</section>`;
}

// How often a throw works: the average of 150 tournament games and the Pro Bot over 150
// games of its own (kubb-engine docs/notes/real-games.md; run again on 4.3.5, 2026-12-31).
const VERSUS: [string, number, number][] = [
  ["A baseline kubb from 8 meters", 33, 58],
  ["The king", 84, 96],
  ["Two field kubbs with one baton", 16, 25],
];
const bar = (n: number, who: string) =>
  `<span class="bar bar--${who}"><span class="bar__fill" style="width:${n}%"></span><b>${n}%</b></span>`;

// /engine/ (published 2026-11-19; Jamie, 2026-11-20: "brag about how amazing our
// Kubb engine is"). Every claim is from kubb-engine's docs or the clients':
// docs/notes/real-games.md, docs/reference (REALCLIPS) and reference-engine.md for
// the checks, DETERMINISM.md and VERSIONING.md for the hashes and versions,
// throwingwood-apple docs/ROOMS-CLIENT.md for the cross-play matches.
function engine({
  tinylytics,
  config = {},
}: {
  tinylytics?: any;
  config?: any;
}) {
  const body = `<section class="engine engine--page">
  <div class="frame engine__inner">
    <div class="engine__head">
      <h1 class="engine__title">The Kubb Engine</h1>
      <div>
        <p>This is the physics inside Throwing Wood. It works out where every kubb and baton goes, from the moment a baton leaves the hand until the last piece stops moving. It makes Throwing Wood the most advanced kubb game there is.</p>
        <p class="actions">${playNow(config.gameBase)}</p>
      </div>
    </div>
    ${throwStage(config)}
    ${throwFigure()}
    ${laws()}
    ${selfPlay()}
  </div>
</section>
<section class="frame" aria-labelledby="checks">
  <h2 class="display big" id="checks">Compared with real kubb</h2>
  <p class="section__lede">Volunteers scored 150 tournament games by hand, throw by throw. The Pro Bot played 150 games of its own, and the two were compared.</p>
  <table class="versus">
    <caption class="visually-hidden">How often a throw works, for tournament players and for the Pro Bot</caption>
    <thead><tr><th scope="col">Throw</th><th scope="col">Tournament players</th><th scope="col">Pro Bot</th></tr></thead>
    <tbody>
    ${VERSUS.map(([name, people, bot]) => `<tr><th scope="row">${name}</th><td>${bar(people, "people")}</td><td>${bar(bot, "bot")}</td></tr>`).join("\n    ")}
    </tbody>
  </table>
  <p class="section__lede">The Pro Bot throws better than the average tournament player. Two people who play often will have closer games with the Club Bot.</p>
  <div class="checks">
    <div>
      <h3>220 moments on video</h3>
      <p>In videos of real games, 220 moments were marked frame by frame, with the painted lines on the pitch as a ruler. In 73 of them a kubb was thrown back over to the other side. Those showed how far a kubb rolls on grass.</p>
    </div>
    <div>
      <h3>1,063 physics tests</h3>
      <p>MuJoCo is a physics engine used in robotics research. The same kubbs and batons were built in it, and 1,063 hits and falls were run in both. One test showed a baton sliding too far after a bounce, so its friction was fixed.</p>
    </div>
  </div>
</section>
${piecesSection(config.pieces)}
<section class="frame prose" aria-labelledby="hashes">
  <h2 class="display" id="hashes">The same on every device</h2>
  <p>A throw lands in exactly the same place on an iPhone, in a browser and on the game server. That keeps everyone on a pitch in the same game.</p>
  <p>To check this, each device turns the whole game into a short code called a hash. If two devices ever disagreed about a throw, their codes would be different. The engine is checked against ${GOLDEN_COUNT.hashes.toLocaleString("en-US")} hashes from ${GOLDEN_COUNT.matches} test matches, and every change must match them all.</p>
  <p>The Playdate does its math in its own way, so its games stay on the Playdate.</p>
</section>
<section class="frame prose" aria-labelledby="versions">
  <h2 class="display" id="versions">Every match keeps its engine</h2>
  <p>A change that could move a throw gets a new engine version. A match belongs to the version it started on for its whole life: its play, its replay and its score sheet.</p>
  <p>New matches start on the newest version. A pitch plays on the version before it when one of its players doesn’t have the newest yet. When a version is replaced, the site keeps the old one for a while, so matches played on it can still be watched again. Once it is gone, such a match says it was made on an older version and can no longer be replayed.</p>
</section>
<section class="frame prose" aria-labelledby="notation">
  <h2 class="display" id="notation">It keeps the score sheet</h2>
  <p>Planet Kubb Notation writes each throw in a mark or two. A dash is a miss. <code>2F</code> means one baton took two field kubbs. <code>K</code> means the king fell. Read the marks in order and you can follow a whole turn.</p>
  <p>The engine writes the same marks as you play.</p>
</section>
<section class="frame prose" aria-labelledby="open">
  <h2 class="display" id="open">Open source</h2>
  <p>The engine is on GitHub as ${external(ENGINE_REPO, "kubb-engine")}, under the MIT license. Anyone can read it or use it in their own game. ${external(WEB_REPO, "The web game")}, ${external(IOS_REPO, "the iPhone app")}, ${external(ANDROID_REPO, "the Android app")} and ${external(PLAYDATE_REPO, "the Playdate game")} are open source too.</p>
</section>
${signup()}`;
  return page({
    path: "/engine/",
    title: `The Kubb Engine · ${SITE_TITLE}`,
    description:
      "The physics inside Throwing Wood: how a baton flies, hits and falls. Compared with 150 tournament games and video of real throws, and the same on every device.",
    body,
    bodyClass: "wide",
    tinylytics,
    release: config.release?.text,
    scripts: [
      "/js/start.js",
      "/js/wood3d.js",
      "/js/throw3d.js",
      "/js/pieces.js",
    ],
  });
}

// /love/: the Kubb sites Jamie named (2026-11-20), in his order, with his names
// and addresses, then Kubb World, which he added on 2026-12-23. Each line is from
// what the site says about itself.
export const LOVE = [
  {
    name: "USA Kubb",
    url: "https://www.usakubb.org",
    text: "Home of the U.S. National Kubb Championship. They call it the oldest and biggest kubb tournament outside Europe. This game plays its rules.",
  },
  {
    name: "Kubb World Championship",
    url: "https://www.kubbvm.com",
    text: "The world championship, on the island of Gotland in Sweden. Its motto says kubb unites people and creates peace on earth.",
  },
  {
    name: "Minnesota Kubb",
    url: "http://minnesotakubb.com",
    text: "Home of the world’s biggest winter kubb tournament. It has leagues too, and a guide to the game.",
  },
  {
    name: "Planet Kubb",
    url: "https://planetkubb.com",
    text: "Home of Planet Kubb Notation, the way this game writes down every match. The Kubb Engine was tuned with 150 games scored in it.",
  },
  {
    name: "JP's Backyard Games",
    url: "https://www.jpsbackyardgames.com/",
    text: "Lawn games for fun with friends, family and neighbors. Buy or rent a set, or get help making your own.",
  },
  {
    name: "Kubb World",
    url: "https://www.kubb.world/",
    text: "A guide to the game of kubb, made in Belgium. It brings together the rules, tournaments around the world, associations and where to find a set.",
  },
];

function love({ tinylytics, config = {} }: { tinylytics?: any; config?: any }) {
  const body = `<section class="frame intro">
  <h1 class="display">Kubb Creates Peace and Unites People</h1>
  <p class="lede">Real kubb is played on grass, and even in the snow. Go say hi to the people who keep it going.</p>
</section>
<section class="frame" aria-labelledby="sites">
  <h2 class="display visually-hidden" id="sites">Kubb sites</h2>
  <ul class="love">
  ${LOVE.map(
    (s) => `<li class="card love__site">
    <h3 class="card__title"><a href="${esc(s.url)}" rel="noopener">${esc(s.name)}</a></h3>
    <p>${esc(s.text)}</p>
    <p class="love__host">${esc(new URL(s.url).hostname.replace(/^www\./, ""))}</p>
  </li>`,
  ).join("\n  ")}
  </ul>
</section>`;
  return page({
    path: "/love/",
    title: `Other kubb sites · ${SITE_TITLE}`,
    description:
      "Kubb creates peace and unites people. Visit USA Kubb, the Kubb World Championship, Minnesota Kubb, Planet Kubb, JP's Backyard Games and Kubb World.",
    body,
    tinylytics,
    release: config.release?.text,
  });
}

// The game's home (the owner, 2026-12-04: "should we have play.throwingwood.com for the
// game and pwa?", then "it still looks like a website. That should take us directly to
// the game ... like I was loading the game in any other platform"): /play/, which
// play.throwingwood.com serves at its root (infra/viewer-request.js); throwingwood.com/play/
// sends a browser there. It is a game page, the iPhone's home in the browser: the title
// card at the top, PLAY ONLINE, PRACTICE and PLAY THE COMPUTER at the foot (bootHome
// relabels these two with the bot words while the switch `bots` is on, src/ui/bot-words.ts), a match of
// the computer against itself behind (src/main.ts bootHome). The menu is the page's own
// HTML, so it is up at the first paint and its links work before (or without) the
// client. PLAY ONLINE opens the online card in place (#online, by CSS :target alone):
// START A PITCH with who can join, and the open games; on a wide screen the two cards
// stand side by side (game.css, the Desktop board). The reading pages stay on
// throwingwood.com; nothing here is the website's.
// The filters under the field on Pick a pitch, in the board's order (src/net/pitch-list.ts
// FILTERS holds the same; a site test keeps them equal).
// the three in the segmented bar (the Pitches board: All / Playing / Yours), then the
// rest in MORE's card (web 3.1.2)
// (src/net/pitch-list.ts FILTERS; tests/net/pitch-list.test.mjs holds them the same)
const PICK_FILTERS = [
  ["all", "All"],
  ["playing", "Playing"],
  ["yours", "Yours"],
];
const PICK_MORE_FILTERS = [
  ["need", "Need players"],
  ["following", "Following"],
  ["played", "Played on"],
  ["house", "House"],
  ["near", "Near me"],
  ["new", "New"],
  ["scene", "By scene"],
];
// Lucide 1.91.0 x (ISC licence), as the new look's close
const CLOSE_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`;
const SEARCH_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6" stroke-linecap="round"/></svg>`;

// The game's home (play.throwingwood.com): since web 3.1.1 five tabs (src/ui/look/
// shell.tsx; Jamie, 2026-12-14: "Just build it for everyone."), drawn by the script
// around this markup, which is the Pitches tab: Pick a pitch (3.0 polish; Jamie,
// 2026-12-11), the title, one row of the one field (a name, a #tag or a code) and NEW
// PITCH, the filters, the list: your Backyard first, then the api's ranked pitches
// (src/ui/pick-pitch.ts fills it), and at the foot YOUR GAMES and the version. Your face,
// Sign in and the gear are in the bars. With no script the list is the page, and the
// Backyard, NEW PITCH and the /settings/ link at its foot still work.
export function homeScreen(config: any = {}) {
  const release = config.release?.text;
  const filter = ([id, label]: any[]) =>
    `<button class="pick-filter" type="button" data-filter="${id}" aria-pressed="${id === "all"}" data-test="pick-filter-${id}">${label}</button>`;
  const filters = PICK_FILTERS.map(filter).join("");
  const more = PICK_MORE_FILTERS.map(filter).join("");
  return `<div class="pick" data-test="home">
  <header class="pick-head">
    <h1 class="pick-title">Pitches</h1>
    <a class="btn pick-new" href="/p/?make=1" data-pitch="?make=1" data-start data-test="pick-new">New pitch</a>
  </header>
  <div class="pick-find-row" data-test="pick-find-row">
    <form class="pick-find" role="search" data-pick-find data-test="pick-find">
      <label class="pick-field">${SEARCH_ICON}<input type="search" name="q" placeholder="Name, code or #tag" aria-label="Name, code or #tag" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" data-test="pick-field"></label>
    </form>
  </div>
  <div class="pick-filters" role="toolbar" aria-label="Filters" data-pick-filters>
    <div class="pick-seg">${filters}</div>
    <button class="pick-filter pick-filter-more" type="button" aria-haspopup="dialog" aria-expanded="false" data-pick-more-open data-test="pick-filters-more">More</button>
    <div class="pick-more-scrim" data-pick-more-card data-test="pick-filters-card" hidden>
      <div class="pick-more-card" role="dialog" aria-modal="true" aria-labelledby="pick-more-title">
        <button class="lk-close" type="button" aria-label="Close" data-pick-more-close data-test="pick-filters-close">${CLOSE_ICON}</button>
        <h2 class="lk-card-title" id="pick-more-title">More filters</h2>
        <div class="pick-more-list">${more}</div>
      </div>
    </div>
  </div>
  <div class="pick-scenes" data-pick-scenes data-test="pick-scenes" hidden></div>
  <ul class="pick-list" data-pick-list data-test="pick-list" aria-live="polite">
    <li class="pick-row pick-backyard" data-backyard data-test="pick-backyard">
      <a class="pick-row-main" href="/p/?solo=1" data-pitch="?solo=1" data-test="pick-backyard-open">
        <span class="pick-pic scene-pic" data-scene="day" data-backyard-pic aria-hidden="true"></span>
        <span class="pick-row-text"><b class="pick-row-name">Backyard</b><span class="pick-row-line" data-backyard-line>Park · you vs a bot</span></span>
      </a>
      <a class="pick-act" href="/p/?solo=1&amp;play=1" data-pitch="?solo=1&amp;play=1" data-test="pick-backyard-play">Play</a>
    </li>
  </ul>
  <div class="pick-status" data-pick-status data-test="pick-status" role="status"></div>
  <button class="btn pick-more" type="button" data-pick-more data-test="pick-more" hidden>Show 20 more</button>
  <div class="pick-foot">
    <a class="pick-games" href="#games" data-test="home-games">Your games</a>
    <noscript><a class="pick-games" href="/settings/">Settings</a></noscript>
    <div class="home-install" data-install hidden>
      <button class="btn quiet" type="button" data-install-button hidden>Install</button>
      <p class="home-ios" data-install-ios hidden>To install the game, tap Share, then Add to Home Screen.</p>
    </div>
    ${release ? `<p class="pick-version" data-test="home-version">Throwing Wood ${esc(release)}</p>` : ""}
  </div>
  <section class="home-games" id="games" aria-labelledby="games-title" tabindex="-1" data-your-games data-test="your-games">
    <a class="games-back" href="#" data-test="games-back">Back</a>
    <h2 class="display games-title" id="games-title">Your games</h2>
  </section>
</div>`;
}

function launcher({
  config = {},
  assets = {},
}: {
  config?: any;
  assets?: any;
}) {
  return gamePage({
    path: "/play/",
    title: SITE_TITLE,
    description:
      "Play kubb in your browser: against a bot, with friends on a link, or on the practice pitch.",
    // the client's home (src/main.ts bootHome): Pick a pitch; the game's host counts it
    // with the apps as "/home", never with the website's counter
    config: { ...config, mode: "home" },
    script: assets.main,
    noindex: true,
    tinylytics: false,
    bodyClass: "game home",
    origin: config.gameBase || undefined,
    // the installed game's start (src/site/pwa.ts)
    pwa: true,
    first: `<script src="/js/opening.js"></script>${homeScreen(config)}`,
    scripts: ["/js/start.js"],
  });
}

export const LANDING_PAGES = [
  { path: "/", file: "index.html", render: landing, sources: ["src/site"] },
  {
    path: "/play/",
    file: "play/index.html",
    render: launcher,
    noindex: true,
    // the game's host: the apps' counts, not the website's (docs/ANALYTICS.md)
    analytics: false,
    counts: true,
    // the game's home, a game page
    game: true,
    sources: ["src/site"],
  },
  { path: "/ios/", file: "ios/index.html", render: ios, sources: ["src/site"] },
  {
    path: "/playdate/",
    file: "playdate/index.html",
    render: playdate,
    sources: ["src/site"],
  },
  {
    path: "/engine/",
    file: "engine/index.html",
    render: engine,
    sources: ["src/site"],
  },
  {
    path: "/love/",
    file: "love/index.html",
    render: love,
    sources: ["src/site"],
  },
];
