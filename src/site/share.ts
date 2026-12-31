// /share/: what someone needs to write about the game or show it to a friend (Jamie,
// 2026-12-31: "make it easier for others to talk about Throwing Wood and share about
// it"; no press release, it is a hobby project). It took the place of the press kit, and
// /press/ answers 301 here (infra/viewer-request.js).
//
// Each picture is a file to keep, public/share/<file>, and a small WebP the page shows,
// public/share/small/<name>.webp. How they are made: docs/AGENT-REFERENCE.md "Pictures to
// share".
import fs from "node:fs";
import { esc, page } from "./layout.ts";
import { webpSize } from "./media.ts";
import { signup } from "./newsletter.ts";
import {
  ANDROID_PREVIEW,
  APP_STORE_URL,
  APPLE_TV_IN_STORE,
  ORIGIN,
  SITE_TITLE,
  VISION_IN_STORE,
  appList,
} from "./site.ts";

const FOLDER = new URL("../../public/share/", import.meta.url);

// name: the small WebP's; file: the one to keep; label: under it; alt: what it shows
type Picture = { name: string; file: string; label: string; alt: string };

export const PHONE: Picture[] = [
  {
    name: "throw",
    file: "throwing-wood-throw.png",
    label: "The throw",
    alt: "A phone screen of a throw in the park. A hand swings a baton round a meter marked POWER and RELEASE.",
  },
  {
    name: "baseball",
    file: "throwing-wood-baseball.png",
    label: "Baseball Kubb",
    alt: "A phone screen of Baseball Kubb in a ballpark. A big yellow word reads RUN!",
  },
  {
    name: "speed",
    file: "throwing-wood-speed.png",
    label: "Speed Kubb",
    alt: "A phone screen of Speed Kubb on a race track. The clock reads 0.0 and a green word reads GO.",
  },
  {
    name: "power",
    file: "throwing-wood-power.png",
    label: "Power Kubb",
    alt: "A phone screen of Power Kubb by a castle at dusk. A baton blows up among the kubbs.",
  },
  {
    name: "beach",
    file: "throwing-wood-beach.png",
    label: "The beach",
    alt: "A phone screen of kubb on the beach. A baton hits a kubb, and a burst reads TOK!",
  },
  {
    name: "camping",
    file: "throwing-wood-camping.png",
    label: "Camping",
    alt: "A phone screen of kubb at night. A baton hits a glowing kubb, and a burst reads TOK!",
  },
  {
    name: "snow",
    file: "throwing-wood-snow.png",
    label: "Snow",
    alt: "A phone screen of kubb in the snow by birch trees. A baton hits a kubb, and a burst reads TOK!",
  },
  {
    name: "mars",
    file: "throwing-wood-mars.png",
    label: "Mars",
    alt: "A phone screen of kubb on Mars. A baton is about to hit a kubb on red ground with long shadows.",
  },
];

export const WIDE: Picture[] = [
  {
    name: "tv-join",
    file: "throwing-wood-tv-join.png",
    label: "Join on Apple TV",
    alt: "A TV screen of kubb on Mars. A card in the corner reads “Scan to join” over a code to scan with a phone.",
  },
  {
    name: "tv-baseball",
    file: "throwing-wood-tv-baseball.png",
    label: "Baseball Kubb on Apple TV",
    alt: "A TV screen of Baseball Kubb. Three field kubbs stand together, and a hand swings a baton round the meter.",
  },
  {
    name: "tv-speed",
    file: "throwing-wood-tv-speed.png",
    label: "Speed Kubb on Apple TV",
    alt: "A TV screen of King Race, a Speed Kubb game. One kubb is down behind the baseline and the clock reads 0:27.",
  },
  {
    name: "tv-power",
    file: "throwing-wood-tv-power.png",
    label: "Power Kubb on Apple TV",
    alt: "A TV screen of Power Kubb on dark ground. Five field kubbs stand by a golden king.",
  },
];

export const LOGOS: Picture[] = [
  {
    name: "logo",
    file: "throwing-wood-logo.png",
    label: "Logo",
    alt: "The Throwing Wood logo: the name in wooden letters, the king on the left and two kubbs on the right.",
  },
  {
    name: "icon",
    file: "throwing-wood-icon.png",
    label: "App icon",
    alt: "The Throwing Wood app icon.",
  },
];

export const VIDEO = {
  file: "throwing-wood-video.mp4",
  poster: "video",
  alt: "A short film without sound: a throw in the park, then Baseball Kubb, Speed Kubb and Power Kubb, then hits on the beach, at night, on Mars and in the snow.",
};

const size = (file: string) => {
  const bytes = fs.statSync(new URL(file, FOLDER)).size;
  return bytes < 950_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
};

const kind = (file: string) => file.split(".").pop()!.toUpperCase();

function small(name: string, alt: string) {
  const src = `small/${name}.webp`;
  const { width, height } = webpSize(fs.readFileSync(new URL(src, FOLDER)));
  return `<img src="/share/${src}" width="${width}" height="${height}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
}

const pictures = (list: Picture[], cls: string) =>
  `<ul class="keep ${cls}">${list
    .map(
      ({ name, file, label, alt }) =>
        `<li><a href="/share/${file}" download>${small(name, alt)}<span class="keep__label">${esc(label)}</span><span class="keep__size">${kind(file)}, ${size(file)}</span></a></li>`,
    )
    .join("")}</ul>`;

const row = (label: string, href: string) =>
  `<tr><th scope="row">${esc(label)}</th><td><a href="${esc(href)}" rel="noopener">${esc(href.replace(/^https:\/\//, ""))}</a></td></tr>`;

function share({
  tinylytics,
  config = {},
}: {
  tinylytics?: any;
  config?: any;
}) {
  const store = [
    appList(),
    APPLE_TV_IN_STORE && "Apple TV",
    VISION_IN_STORE && "Apple Vision Pro",
  ]
    .filter(Boolean)
    .join(", ");
  const poster = webpSize(
    fs.readFileSync(new URL(`small/${VIDEO.poster}.webp`, FOLDER)),
  );
  const body = `<section class="frame intro">
  <h1 class="display">Share Throwing Wood</h1>
  <p class="lede">Pictures, a video, the logo and a few facts, for writing about the game or showing it to your club. Use anything here. You don’t have to ask.</p>
</section>
<section class="frame prose" aria-labelledby="about-the-game">
  <h2 class="display" id="about-the-game">About the game</h2>
  <p>Kubb: Throwing Wood is a free kubb game for phones, computers and TVs. You can play against bots or with your friends, and there are no ads.</p>
  <p>It has four games. Kubb follows the U.S. championship rules. Baseball Kubb is played in innings and was created by Andy Terveer. Speed Kubb is a race where everyone throws at the same time. In Power Kubb, good throws earn power to spend on special moves. Power Kubb is still a preview.</p>
  <p>Jamie Thingelstad makes it as a hobby.</p>
</section>
<section class="frame" aria-labelledby="phone-pictures">
  <h2 class="display" id="phone-pictures">Phone pictures</h2>
  <p>Pick a picture to save the full size.</p>
  ${pictures(PHONE, "keep--phone")}
</section>
<section class="frame" aria-labelledby="wide-pictures">
  <h2 class="display" id="wide-pictures">Wide pictures</h2>
  ${pictures(WIDE, "keep--wide")}
</section>
<section class="frame" aria-labelledby="video">
  <h2 class="display" id="video">Video</h2>
  <figure class="keep-video"><video src="/share/${VIDEO.file}" poster="/share/small/${VIDEO.poster}.webp" width="${poster.width}" height="${poster.height}" controls playsinline preload="none" aria-label="${esc(VIDEO.alt)}"></video>
  <figcaption><a href="/share/${VIDEO.file}" download>Save the video</a> <span class="keep__size">${kind(VIDEO.file)}, ${size(VIDEO.file)}</span></figcaption></figure>
</section>
<section class="frame" aria-labelledby="logo">
  <h2 class="display" id="logo">Logo and icon</h2>
  <p>The logo has a clear background.</p>
  ${pictures(LOGOS, "keep--logo")}
</section>
<section class="frame prose" aria-labelledby="links">
  <h2 class="display" id="links">Links</h2>
  <table>
    <tbody>
      ${row("Website", `${ORIGIN}/`)}
      ${row("Play in a browser", "https://play.throwingwood.com/")}
      ${APP_STORE_URL ? row(store, APP_STORE_URL) : ""}
      ${row("Android preview", ANDROID_PREVIEW.instructions)}
      ${row("Playdate", `${ORIGIN}/playdate/`)}
    </tbody>
  </table>
  <p>Coming soon to Steam.</p>
</section>
<section class="frame prose" aria-labelledby="your-page">
  <h2 class="display" id="your-page">Put a game on your page</h2>
  <p>You can put a game you played on your own website, and people can watch it there. Play a game on a pitch in your browser. When it ends, choose SHARE, then EMBED, and copy the code into your page. The game can be watched for 28 days.</p>
</section>
<section class="frame prose" aria-labelledby="more">
  <h2 class="display" id="more">More about the game</h2>
  <ul>
    <li><a href="/modes/">Game modes</a>: how each game is played.</li>
    <li><a href="/play-together/">Play together</a>: how to play with friends, up to twelve on a pitch.</li>
    <li><a href="/engine/">The Kubb Engine</a>: how the throws are worked out. It is open source.</li>
    <li><a href="/about/">About</a>: who helped make it.</li>
    <li><a href="/changelog/">What’s new</a>: every release.</li>
  </ul>
  <p>Have a question, or need a picture that isn’t here? The <a href="/support/">support page</a> says how to reach Jamie.</p>
</section>
${signup()}`;
  return page({
    path: "/share/",
    title: `Share · ${SITE_TITLE}`,
    description:
      "Pictures, a video, the logo and a few facts about Kubb: Throwing Wood, for anyone who wants to write about the game or show it to a friend.",
    body,
    tinylytics,
    release: config.release?.text,
  });
}

export const SHARE_PAGES = [
  {
    path: "/share/",
    file: "share/index.html",
    render: share,
    sources: ["src/site", "public/share"],
  },
];
