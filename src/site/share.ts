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
import { PARAGRAPH, QUESTIONS, SENTENCE, STORY } from "./share-words.ts";
import {
  ANDROID_PREVIEW,
  APP_STORE_URL,
  APPLE_TV_IN_STORE,
  ENGINE_REPO,
  ORIGIN,
  SITE_TITLE,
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

// Jamie's own photos, from Jamie's blog, their camera data taken out
export const PEOPLE: Picture[] = [
  {
    name: "kubbchucks-2012",
    file: "kubbchucks-2012.jpg",
    label: "The Kubbchucks, U.S. National Kubb Championship, 2012",
    alt: "Three men in white Kubbchucks 2012 shirts on a grass field. One holds a blue and yellow flag with a king on it.",
  },
  {
    name: "kubbchucks-2017",
    file: "kubbchucks-2017.jpg",
    label: "The Kubbchucks, Loppet kubb tournament, 2017",
    alt: "Three men in winter coats and hats on a snowy field, with a game of kubb behind them.",
  },
  {
    name: "planet-kubb-sign",
    file: "planet-kubb-sign.jpg",
    label: "Planet Kubb, U.S. National Kubb Championship, 2012",
    alt: "A Planet Kubb sign with score sheets clipped to it, in the grass beside the pitches.",
  },
];

// every picture above in one file, made again when one changes (docs/AGENT-REFERENCE.md
// "Pictures to share"; tests/site/share.test.mjs holds the two together)
export const ALL_PICTURES = "throwing-wood-pictures.zip";

const BLOG = "https://www.thingelstad.com";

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

const copy = (from: string, what: string) =>
  `<button type="button" class="button copy" data-copy="${from}" aria-label="Copy ${what}" hidden>Copy</button>`;

const paragraphs = (list: string[]) =>
  list.map((p) => `<p>${esc(p)}</p>`).join("");

const words = (id: string, heading: string, what: string, list: string[]) =>
  `<div class="words"><div class="words__head"><h3>${heading}</h3>${copy(id, what)}</div><div id="${id}">${paragraphs(list)}</div></div>`;

const row = (label: string, href: string) =>
  `<tr><th scope="row">${esc(label)}</th><td><a href="${esc(href)}" rel="noopener">${esc(href.replace(/^https:\/\//, ""))}</a></td></tr>`;

function share({
  tinylytics,
  config = {},
}: {
  tinylytics?: any;
  config?: any;
}) {
  const store = [appList(), APPLE_TV_IN_STORE && "Apple TV"]
    .filter(Boolean)
    .join(", ");
  const poster = webpSize(
    fs.readFileSync(new URL(`small/${VIDEO.poster}.webp`, FOLDER)),
  );
  const body = `<section class="frame intro">
  <h1 class="display">Share Throwing Wood</h1>
  <p class="lede">Words, pictures and a video for writing about the game or showing it to your club. Use anything here. You don’t have to ask.</p>
  <nav aria-label="On this page"><ul class="jump">
    <li><a href="#words">Words to copy</a></li>
    <li><a href="#questions">Five questions with Jamie</a></li>
    <li><a href="#ideas">Ideas for a story</a></li>
    <li><a href="#phone-pictures">Pictures</a></li>
    <li><a href="#video">Video</a></li>
    <li><a href="#logo">Logo</a></li>
    <li><a href="#links">Links</a></li>
  </ul></nav>
</section>
<section class="frame prose" aria-labelledby="words">
  <h2 class="display" id="words">Words to copy</h2>
  <p>Use these as they are, or change them to fit.</p>
  ${words("one-sentence", "One sentence", "the sentence", [SENTENCE])}
  ${words("one-paragraph", "One paragraph", "the paragraph", [PARAGRAPH])}
  ${words("the-story", "The story", "the story", STORY)}
</section>
<section class="frame prose" aria-labelledby="questions">
  <h2 class="display" id="questions">Five questions with Jamie</h2>
  <div class="words words__head"><p>Jamie Thingelstad makes Throwing Wood. Quote any of this, or run the whole thing as an interview.</p>${copy("answers", "all five answers")}</div>
  <div class="answers" id="answers">${QUESTIONS.map(({ q, a }) => `<h3>${esc(q)}</h3>${paragraphs(a)}`).join("")}</div>
</section>
<section class="frame prose" aria-labelledby="ideas">
  <h2 class="display" id="ideas">Ideas for a story</h2>
  <ul>
    <li><a href="/modes/#baseball-kubb">Baseball Kubb</a>: a kubb player made up a new game, and now anyone can play it online.</li>
    <li><a href="/engine/">How good are the bots?</a> They are measured against 150 real tournament games.</li>
    <li><a href="/play-together/">Kubb night indoors</a>: put the pitch on a TV, and everyone throws from their own phone.</li>
  </ul>
</section>
<section class="frame" aria-labelledby="people">
  <h2 class="display" id="people">Jamie and kubb</h2>
  <p>The Kubbchucks are Jamie Thingelstad, Garrick van Buren and Jim Bernard.</p>
  ${pictures(PEOPLE, "keep--wide")}
</section>
<section class="frame" aria-labelledby="phone-pictures">
  <h2 class="display" id="phone-pictures">Phone pictures</h2>
  <p>Pick a picture to save the full size, or <a href="/share/${ALL_PICTURES}" download>save all the pictures</a> at once (${kind(ALL_PICTURES)}, ${size(ALL_PICTURES)}).</p>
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
  <table class="places">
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
  <h2 class="display" id="more">Read more</h2>
  <ul>
    <li><a href="${BLOG}/2026/11/25/introducing-kubb-throwing-wood.html" rel="noopener">Introducing Kubb: Throwing Wood</a>: what Jamie wrote when the game came out in November 2026. Some of it has changed since.</li>
    <li><a href="${BLOG}/categories/throwing-wood/" rel="noopener">Throwing Wood on Jamie’s blog</a>: every post about the game.</li>
    <li><a href="https://thingelstad.xyz/things/kubb-throwing-wood/" rel="noopener">Things I’ve built</a>: the long history of how it was made.</li>
    <li><a href="${ENGINE_REPO}" rel="noopener">The Kubb Engine on GitHub</a>: the code is open source. The <a href="/engine/">engine page</a> explains it without the code.</li>
    <li><a href="/modes/">Game modes</a>: how each game is played.</li>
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
      "Words to copy, an interview, pictures, a video and the logo of Kubb: Throwing Wood, for anyone who wants to write about the game or show it to a friend.",
    body,
    scripts: ["/js/copy.js"],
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
