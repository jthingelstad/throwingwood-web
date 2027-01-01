# Agent reference

Detail moved out of [`AGENTS.md`](../AGENTS.md) so each session loads less. The rules are
in `AGENTS.md`; this page is the reference behind them. A code comment or doc citing
`AGENTS.md` "<section>" for a section `AGENTS.md` no longer has means the same heading
here. Read the section before working in the part it covers.

## Rules: engines carried

- **Two engines, 3.3 and 3.2, from 3.3 on** (Jamie, 2026-12-20; the December 17
  newest-only rule is over). A new minor is synced with `--keep` and the overlap
  procedure; dropping 3.2 is Jamie's call. A save, replay or shared link on an engine
  not carried gets a plain message and older clients are told to update. See
  docs/ENGINES.md and docs/VERSIONS.md.

## Build and check: the detail

`npm ci`, then `npm run check` and `npm run format:check`. With no `--part`, `check` runs
`vendor:check`, `shared:check`, the `infra/site.json` sync check, every
`tests/**/*.test.mjs` (the browser files too, so it needs Chromium), the deploy build
(`KUBB_PRODUCTION=true`) with `validate:site`, then the default build with `validate:site`
again, so the `dist/` it leaves points at this machine. CI splits it into parts, and no
single part runs every file: see "CI" below.

- **The linter** (`npm run lint`, in CI's `static`) is oxlint with its type-aware half
  (`oxlint-tsgolint`), both pinned exactly in `package.json`; typescript-eslint does not
  support this repository's TypeScript yet. `.oxlintrc.json` names every rule: unhandled
  promises, unused and unreachable code, loose `==` (except against `null`), undefined
  names, stale hook dependencies and list keys in `.tsx`, and constants or comparisons that
  cannot be meant. `tools/lint-baseline.json` holds the findings that were there when it
  came, by file, rule and line text, so old ones pass and an edited or new line does not. A
  fire-and-forget call says so with `void`. An exception goes on the line above, with its
  reason: `// oxlint-disable-next-line <rule> -- <why>`. When a known finding goes, run
  `npm run lint -- baseline`; never to let a new one in. Off on purpose: every rule about
  `any` (docs/TYPES.md); `no-shadow` (125 outside the tests, nearly all short names reused
  in a callback); the void-return half of `no-misused-promises` (an async event handler is
  how this code listens); `unbound-method` (our stores and services are closures); and
  the rules that prefer one spelling over another.
- **The script linters** (`npm run lint:scripts`, in CI's `static`): ruff over the Python and
  shellcheck over the shell, for mistakes and nothing about style. Both are pinned in
  `tools/lint-scripts.sh` and fetched by `pipx`; the Python rules are `ruff.toml`.
- **The golden corpus** (`tests/engine/golden.test.mjs`) plays only when something it
  depends on changed (`GOLDEN_INPUTS` in `tools/golden-due.mjs`: `vendor/`, `src/engine/`,
  the Lua bundle, `.nvmrc`); in doubt it plays. Force it with `npm run golden` or
  `tools/check.mjs --golden`.
- **CI** (`.github/workflows/check.yml`) runs `static`, `tests` (five shards), `golden`
  (when due, three shards), `browser` (two shards) and `pitch-server` side by side; the required check
  `check` passes when all did. `tests` leaves out the browser files (those that import
  Playwright, `tools/browser-tests.mjs`) and lists them by name; `browser` plays only the
  pull request's smoke set. **The whole browser suite** (`--part=browser-all`, eight
  shards of one file at a time: two files side by side on a runner's four cores missed
  their waits) runs in `.github/workflows/browser.yml` nightly and on every push to main, apart
  from the deploy; a failure opens or comments on the issue "Browser suite failing on
  main", closed by the next passing run. On a branch, by hand:
  `gh workflow run browser.yml --ref <branch>`, about ten minutes. A browser part fails when Chromium is missing or
  a file it ran skipped for want of it. A file failing for a reason outside the change
  at hand goes in `QUARANTINE` there with a dated reason, never deleted. A pull request changing only Markdown no
  test reads (`tools/docs-only.mjs`, `READ_BY_TESTS`) runs `static` alone. Budget: 5
  minutes wall clock for a full run; a change that adds tests stays inside it or reshards.
  Each test job's log ends with every file's seconds: put them in `tools/test-shard.mjs`,
  and split a file that takes most of a shard by itself.
  Full local release checks need Chromium and the local emote assets
  (`node tools/emotes.mjs pull`). A changed nightly or manual run plays the
  full suite. A push reuses a successful PR only with a matching base and tree.
  If proof is missing, validation runs again.
- **The version rule** (AGENTS.md "The version and What's new") is checked on every pull
  request by `tools/version-rule.mjs` in `static`: a change that deploys (the delivery
  scope, `tools/delivery-scope.mjs`) under `src/`, `public/`, `content/`, `vendor/` or
  `backend/api/` must carry a `package.json` version above the base branch's, unless a
  commit says why a player sees nothing with a `No-Version-Bump: <why>` trailer. A
  catalog-only change (the scope `catalog`: docs/EMOTES.md "Publishing additions between
  client releases") needs no bump: its delivery leaves the version as it is. After a
  rebase onto a newer main, `node tools/bump.mjs` redoes the bump and moves the branch's
  changelog entry to the new version (`--note` to give its words when the changelog
  conflicted). Run the rule locally with `node tools/version-rule.mjs`.
- `npm run build` writes `dist/` (esbuild bundle, the two stylesheets from `src/styles/`
  (`tools/build.mjs` `buildStyles`: a reading page's `site-<hash>.css` and a game page's
  `game-<hash>.css`, each the shared tokens and the site's rules, the game's adding its
  areas; one request a page), `glue.wasm`, one Lua bundle per carried
  engine, the pages from `src/site/`). Game pages carry their settings as a JSON block read
  by `readConfig()` (`src/site/config.ts`); no inline scripts (the CSP allows none).
- New UI is Preact in `.jsx` (automatic runtime, `JSX` in `tools/jsx.mjs`), beside the
  `h()` cards through `src/ui/preact/bridge.ts`; tests load `.jsx` through
  `node --import ./tools/jsx-register.mjs` (docs/CLIENT.md "Preact").
- `npm run preview` serves `dist/` on 127.0.0.1:4322 through `infra/viewer-request.js`.
  `npm run dev` rebuilds on change and runs the pitch server (`wrangler dev`, port 8797;
  `npm ci --prefix backend/pitch-server` first) and the api stand-in (port 8798).
- `infra/site.json` carries copies of `infra/viewer-request.js`, the embed response
  function and the CSP from `src/site/csp.ts`; edit the sources and run
  `node tools/site-template.mjs` (the check fails on drift).
- `npm run images` redraws the link card (the game's home screen, its logo and the four
  games' characters), Pitchside's and the favicon (`src/site/art.ts`), and scales
  the app icons from `art/app-icon.png`, a copy of the iPhone app's default icon; the
  PNGs are committed. Prettier formats everything but `vendor/`, `dist/` and `build/`.
- The test hooks (`window.__kubb`, `?pitchserver=`, `?api=`, the `testTogo` pref) exist on
  127.0.0.1 and localhost only.

## Hosting and deploys: the detail

- **Delivery on main.** The production job checks the current head under the lock.
  With a confirmed previous delivery it skips docs, tests and contracts, and an
  API-only change avoids the site build and CloudFront. A gap, failed deploy or manual
  run reconciles everything. A full publish keeps the wildcard invalidation because
  page rewrites and aliases share output. The API must remain compatible with existing
  clients. It updates before publishing pages. Delivery targets include `throwing-wood-api` and `throwing-wood-site-api` (Lambda functions), and a new
  revision of the Web Function `throwing-wood-web-api` (`tools/web-api-deploy.mjs`). Roll back by reverting. Jamie's standing approval covers deploys for
  authorized work.
- **Release tags.** After a full publish passes its live check on main's head, the
  `tag` job tags that commit `v<package.json version>` when the version is new: no such
  tag, and above every `v` tag (`tools/release-tag.mjs`). The job holds only
  `contents: write`; the deploy job, which holds the AWS role, cannot write to the
  repository. A tag marks what went live; "What's new" stays the players' record.
- **Not deployed by a merge:** the pitch server
  (`node tools/publish-pitch.mjs production --keep-bindings` for code; without the flag only for a key rotation, which reads the keys and is Jamie's or needs his "Approved:" line: `backend/pitch-server/README.md` "Rotating a pitch server key"; both check both addresses, `/health` says which build runs), the pitch pages function and anything
  in a stack
  (`npm run infra:plan` then `npm run infra:apply -- <site|pitches|delivery>` as
  `AWS_PROFILE=cloud-engineer`, through change sets).
- Stacks: `kubb-xyz-site` (S3, CloudFront with the shared web ACL, certificate, DNS
  records in the `throwingwood.com` zone, the viewer request function, the pitch pages
  function `kubb-xyz-site-pages`, the reel function that checks matches on their own
  engines, docs/CHECKS.md); `throwing-wood-pitches` (the push
  function `throwing-wood-api`, the site api: the function `throwing-wood-site-api` and the
  Web Function `throwing-wood-web-api` that replaces it once `"apiWebFunction"` is on
  (API.md "The site api on Lambda Web Functions"), its table and private games bucket); `kubb-xyz-delivery`
  (the GitHub OIDC role `main` deploys with). Never edit their records in the console.
  The old kubb.thingelstad.xyz and www answer 301 to throwingwood.com.
- **The game on its own host**, play.throwingwood.com (the owner, 2026-12-04; live since
  web 1.27.0): one switch, `"playHost"` in `infra/deployment.json`, on. The site stack's
  `PlayHost` adds the name to the certificate, aliases and zone, and the viewer request
  function (`PLAY`, written in by `tools/site-template.mjs`) sends the game's pages
  (`/p/`, `/e/`, `/practice/`, `/settings/`, `/pitch/`, `/embed/`) there; play.'s `/` is
  the game's home (`/play/`, a game page: the menu over a computer match, docs/CLIENT.md), its reading pages go home, and files, `/og/`, `/api/*` and
  `/pitchside/stats/` are served on both. A pitch's link is play.'s,
  `https://play.throwingwood.com/p/<code>` (the owner, 2026-12-04; `linkOrigin`,
  `EMBED_ORIGIN`, the pages function's `PLAY_ORIGIN`), play.'s
  robots.txt is `/robots-play.txt` (no crawler, previews allowed), and an older
  throwingwood.com link takes the 301. The Smart App Banner's argument stays on
  throwingwood.com until the apps in people's hands read play. links; a game mode's pitch
  carries the banner once `/versions.json`'s `ios.appStore` is 4.0.0 or later. A browser's `kubb:`
  and `kubb.` keys come over once through a hidden frame of throwingwood.com's `/handoff/` (`src/net/handoff.ts`). The pitch server stays on
  workers.dev (a delegated Cloudflare subzone is Enterprise only; the zone stays on Route
  53): `wss://pitch.throwingwood.workers.dev`, with the older
  `throwingwood-pitches` address kept for builds that carry it
  (`backend/pitch-server/README.md` "Two addresses").
- Live play is the pitch server on Cloudflare Durable Objects (`docs/PITCH-SERVER.md`,
  wire `backend/pitch-server/PROTOCOL.md`); everything else is AWS (`backend/api/API.md`).
  The api has day caps and an origin gate (API.md), no CloudWatch alarms and no budget, by
  Jamie's choice (2026-11-30). Recorded games and reports are kept for good; a pitch's
  state and replays are kept a year and served for 28 days (API.md "The replay window").
- Logs: the api and reel functions log JSON through `logLine` (`backend/log.ts`); the
  `product` lines never say who (`PRODUCT_FIELDS`, pinned by a test). Those fields and the
  pitch server's `log.ts` events feed Jamie's three Grafana dashboards: treat them as a
  contract (API.md "Logs").

## The site

`/` is the one landing page and the web game's page (`src/site/home.ts`, the design of
2026-12-31, "Games first"). It has four jobs: get people playing; show the four games, play
with friends and the languages; make the Kubb Engine known; help people share the game. In
order: the game's own home screen with PLAY and the App Store and Android beside it; the
four games; what is new; play with friends, with the Apple TV and the languages; the Kubb
Engine, with a throw in 3D; `#play`, the ways to play and `#platforms` (Steam as "coming
soon", Jamie, 2026-12-31); Share; the newsletter. PLAY is its one marigold button; every
other button is plain. Its words are plain full sentences, never "we". It is a reading page,
never the game or its lobby (a site check holds that).
The other pages: `/ios/`, `/playdate/`, `/engine/`, `/love/`, `/pitchside/` (with its own
`support/`, `privacy/` and `stats/`), `/rules/`, `/privacy/`, `/support/`, `/changelog/`,
`/share/`, `/settings/` (`src/site/`). Rules that pages keep:

- Announce nothing that is not live: no dates, no features in progress. Every claim on
  `/engine/` has a source in the engine's docs or tests; every `/pitchside/` claim one in
  Pitchside's `main` (`src/site/pitchside.ts` lists them). `/support/`'s answers are held
  to the game's own words and to `/privacy/`: change them together.
- `/privacy/` says what the game keeps and sends, and changes in step with the
  analytics lists (site tests pin both). Two Tinylytics sites, deploy build only
  (docs/ANALYTICS.md): the website's counter on throwingwood.com's reading pages, and
  the game's anonymous counts on play.throwingwood.com, the same App analytics site,
  names and rules as the apps with the platform `Web` (`src/net/counts.ts`). A name is
  defined there first, then the apps take it. Never a page's address, never the embed.
- The App Store badge is Apple's artwork, never redrawn (`APP_STORE_URL`,
  `APP_STORE_BADGE`); `TESTFLIGHT_URL` is the second way in, on `/ios/` only. The Smart App
  Banner is a meta tag (`appBanner`), on the pages a site test lists.
- `/playdate/` uses the Playdate games site's own files by URL (`PLAYDATE_BUILD`,
  `PLAYDATE_REEL`); the CSP allows that origin for images and media only.
- The newsletter is one plain form posting to Buttondown (`signup()`,
  `NEWSLETTER_LIST`), no script.
- Gameplay clips are fixed files, 960 by 540 and 32 s, in `public/landing/video/` with a
  poster each: a match against a bot on each pitch, recorded from the iPhone simulator on its
  side (2026-12-31). A page loads only the poster until a clip is played (`clip()` in
  `src/site/landing.ts`, a `.mp4` "image" line in Markdown).
- **A throw in 3D** (`throwStage()` in `src/site/engine-show.ts`, on `/` and `/engine/`). The
  build plays nine throws on the engine new games use (`tools/throws.mjs`) and writes where
  every piece is, sixty times a second; `public/js/throw3d.js` only draws them. Hidden without
  WebGL, and still until asked where less motion is wanted. `tests/site/throws.test.mjs` holds
  that each throw knocks something down.
- **Pictures to share** (`/share/`, `src/site/share.ts`; /press/ answers 301 there). Each is
  a file in `public/share/` at the size the app draws it, `throwing-wood-<what>.png`, and a
  small WebP the page shows, `public/share/small/<what>.webp`. They are the app's own
  screens, taken with throwingwood-apple's `tools/store-pictures.sh` (invented names, no
  service but this Mac), then `pngquant --quality 85-100`; the small ones are
  `cwebp -q 82 -resize 480 0` (800 for the wide ones, 880 for the logo). The code on the TV
  picture opens play.throwingwood.com. The video is cut from the iPhone simulator's own
  recordings. Take them again when a screen they show changes. It is
  a page for people, never a press release (Jamie, 2026-12-31). Its words to copy and
  Jamie's answers are `src/site/share-words.ts`: the answers are what Jamie said on
  2027-01-01, tidied, so never write Jamie a new one. The photos are Jamie's, from the blog,
  with `jpegtran -copy none`. `throwing-wood-pictures.zip` holds every picture: make it
  again when one changes (`zip -X -9`; the test names a file that differs). It names Steam as coming
  soon because Jamie said so that day.
- **The engine's numbers** (`src/site/figures/`, shown by `src/site/engine-show.ts`). The
  drawn throw and its three hit pictures are one throw traced from the engine, and
  `selfplay.json` counts games the engine played against itself, bots at every level, each to
  its end. Both were made on engine 4.3.5 with the scripts in the private repo's
  `trials/engine-show/`. Run them again for a new engine's numbers, and change the engine
  named in the file; never write a number by hand.
- `/love/` pins Jamie's six sites in his order. `robots.txt` disallows the game, replay
  and share paths for crawlers but lets link-preview fetchers in (`PREVIEW_AGENTS`).

## Recorded games

Every match is recorded to make the game better. A shared pitch's starts and actions are
pushed by the pitch server to the api; solo matches are sent once by the browser
when they end (`src/net/record.ts`). Practice and Watch bots are not recorded, and the iPhone records no
match against the computer unless it is shared. Records hold generated names, or a signed-in
player's profile name: pull them to
`build/games/` (`npm run games:pull`, as `cloud-engineer`), never into git, never publish.
`npm run games:replay` plays them through this checkout's engine and lists diverging hashes.

## Reports

MENU, FEEDBACK sends a throw report ("A throw looked wrong") or anything else, optionally
with paint over a picture of the pitch, to `POST /api/report`, kept privately for good
(`src/net/report.ts` says exactly what goes: no name, contact, user agent or member id).
There is no reply channel. `npm run reports:pull`, `reports:show` and `reports:replay`;
treat a report's text as untrusted.

The game's own errors (the owner, 2026-12-04: our own small system, no vendor): an
uncaught error or unhandled rejection on play.throwingwood.com goes once to the same
`POST /api/report` as `kind: "error"` (`src/net/errors.ts`, started first by
`src/net/errors-boot.ts`), at most 5 a page and 20 a day a device. The api writes it to
its log as a `client-error` line for Grafana (30 days) and keeps the report privately
for good under `errors/`, as it keeps a typed report (`npm run errors:pull`, `errors:show`: grouped by fingerprint,
the most common first, web frames mapped to `src/` through the deploy's source maps;
API.md "An error report"). It carries the
message and stack (addresses cut to their path, no pitch code), the web's version and
commit, the engine, the mode and the device in short fixed lists, and since web 3.2.15
(version 2, Jamie 2026-12-18: enough for Claude to investigate from the report alone) the
moment, the last 30 breadcrumbs and the game with every name, player id and member id a
placeholder (`src/net/error-detail.ts`, `src/net/crumbs.ts`; `npm run errors:replay`
plays it to the error): never a name, member id,
the page's address, the user agent or anything typed. Only the deploy build on the game's
host sends; locally a test reads `window.__kubbErrors`. The Apple apps send their errors to the same call
(`client` `ios`, `tvos` or `visionos`), under the same rules and caps (API.md "An error
report from an app"), while `/versions.json` leaves them on.

## Replays, embeds and share previews

- A finished pitch replays from its start on its own engine (`session/replay.lua`,
  `src/replay/`); the pitch server pushes the log, the api keeps it a year and serves it
  for 28 days, and nobody acts in a replay. After 28 days, or on an engine no longer
  carried, the link says so in one sentence beside the result.
- `/e/<code>` is the replay alone, the one framable path (`embedSecurityPolicy`, the embed
  response function); it never joins, acts, reports or counts.
- A pitch's link previews that pitch (the pitch pages function, `pitchCardImage`): team
  names checked as the pitch server checks them, never players' names or member ids;
  anything that fails gives the static card. Who won shows only once the api has played
  the match again and reached its kept final snapshot (`backend/api/API.md` "Verified
  results"); until then the link says the match is over.
- A match against the computer gets a link once shared: the reel function plays it again
  on its own engine and the api keeps it as a sealed pitch (docs/CHECKS.md). Stats are
  per game, never across a pitch. Never point a test at production.
- There are no highlight reels (Jamie, 2026-12-14: "We are going to remove reels
  entirely and just focus on replay on the web. No more making videos."; gone in web
  3.0.24). The api's `reel` call answers every app that still asks `unavailable`
  (API.md "reel"); the reel function keeps its name and its checks (docs/CHECKS.md).

## Names

Without an account no name is typed: every player and team name is generated from the engine's word
lists (`src/game/names.ts`, `src/game/player-name.ts`, the name row
`src/ui/name-row.ts`). Names from outside are judged by the engine, never by reading a
snapshot's fields: the lobby with `names.check({ document, members })`, every snapshot
through the strict `restore`, every replay with `names: "check"`. The pitch server checks
too (`backend/pitch-server/names.ts`, from `names-words.json`, which
`tools/names-words.mjs` writes and `check` holds to the engine). docs/CLIENT.md "Names",
docs/MULTIPLAYER.md "Names". From 3.0, behind `/versions.json`'s `social.typedNames`
(on since web 1.80.0), a signed-in player may type their own name and a lasting pitch's name; the
api judges each (`backend/api/typed-names.ts`: the engine's shape rules, a word list,
Claude Haiku) before it is kept (API.md "Typed names"). Signed in with a profile, the
player's own name in this page is the profile's, with no name picker anywhere
(`src/game/profile.ts`; docs/CLIENT.md "Your name, signed in"); the device's generated
name is the guest's. Your profile and Settings are two pages (web 3.0.8): the You tab
opens the profile, the gear in the top bar Settings, for every player (web 3.1.1).

## The game in the browser

Where the detail is (read the section before changing the part):

- **The throw** (since web 1.26.0 the one throw, the timed release: pull for distance, let
  go to swing, tap on the solid mark; `src/game/timed.ts`, `src/render/throw-hud.ts`, a
  light bar summoned beside the finger, an idle ghost of the gesture; STAND by two fingers
  or a sideways scroll): docs/CLIENT.md "The throw". Clock, Linear and Direct are gone;
  their geometry stays for layout only.
- Layout, the tray (ARC, TILT/SPIN), the minimap, the verdict, raising by touch and
  watched raises, the drive, Kid matches, the throw to go, views and the free camera:
  docs/CLIENT.md, numbers in docs/SYSTEM.md.
- Online play, the lobby, computer seats, open games, observers, the welcome card:
  docs/MULTIPLAYER.md, docs/OBSERVER.md.
- Scenes, the Tournament's live neighbours, ground impacts: docs/SCENES.md.
- Settings by scope: device settings in Settings; game options on the solo card, the
  practice menu and the lobby (scene first, from `pitch.optionRows`); turn and throw
  settings on the throw controls.
- **Installed and offline**: play.throwingwood.com is a PWA (`src/site/pwa.ts`, the
  worker `src/sw/service-worker.js`, registered on the game's host only). Practice, solo
  and watch play offline; a shared pitch says it needs the internet. One cache per
  build, replaced by the next deploy's worker: docs/CLIENT.md "Installed and offline".
- The thrower's view shows the whole pitch on a computer or tablet (web 1.39.0); a phone
  opens on the engine's closer aim camera, as the iPhone app does (web 1.41.2;
  `?view=pitch` asks for the whole pitch, `?view=off` the aim camera anywhere):
  docs/CLIENT.md "The whole pitch".
- A scene's colours and the pieces' models are the engine's data since 1.13.5 to 1.13.7
  (`wood.palette`, `wood.piece`, `wood.sets`), taken from this renderer; the Apple apps
  draw from them. Vendor sync generates the renderer's painted sets and, since engine
  1.13.13, every scene's colours (grounds, the pieces' paint, skies, cones, scenery, Night's
  and Techno's lights: `src/render/scene-paints.json`). Each site build checks both tables.
  Both come from the look the site serves at `/look.json` (the engine's look with
  `src/render/look-over.json` laid over it), which every client's engine takes with
  `look.apply` and the page lays over the tables at start (`src/render/look.ts`,
  docs/VERSIONS.md "/look.json"): recolour there, not in the app. The colours still the
  renderer's own (the controls' skins, sand and snow on the day minimap, Black & White and
  the colours written into the drawing code) change in the engine first, then here.
- Pitch lines are thin on purpose (`src/render/world.ts` `tune.lineWidth`, 1.2 cm).

## Docs

| File                                                       | What it covers                                                         |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| `docs/DESIGN.md`                                           | the web game's design; read first                                      |
| `docs/CLIENT.md`                                           | the client: modules, the loop, the throw, layout, match flow, settings |
| `docs/SYSTEM.md`                                           | the design system's numbers and words                                  |
| `docs/MULTIPLAYER.md`                                      | online play and what the iPhone mirrors (read by a test)               |
| `docs/OBSERVER.md`                                         | observers and the free camera                                          |
| `docs/SCENES.md`                                           | the nine scenes                                                        |
| `docs/RENDER.md`                                           | the renderer                                                           |
| `docs/MODES.md`                                            | a game mode's module, its seam in the game, its development page       |
| `docs/ENGINE.md`, `docs/ENGINES.md`                        | the engine in the page; which engines are carried                      |
| `docs/LANGUAGES.md`, `docs/GLOSSARY.md`                    | adding a language, and the kubb words in each                          |
| `docs/VERSIONS.md`                                         | `/versions.json`: the apps' remote settings, telling them to update    |
| `docs/PITCH-SERVER.md`, `backend/pitch-server/PROTOCOL.md` | the pitch server and its wire                                          |
| `backend/api/API.md`                                       | the api, caps, logs                                                    |
| `docs/CHECKS.md`                                           | the reel function's checks, sharing a match against the computer       |
| `docs/EMOTES.md`                                           | emotes: the catalog, buying, the pitch, the replay (3.0)               |
| `docs/ROOMS.md`                                            | the retired AWS rooms stack (record only)                              |
| `docs/ANALYTICS.md`                                        | the two Tinylytics sites, and the game's counts on every client        |
