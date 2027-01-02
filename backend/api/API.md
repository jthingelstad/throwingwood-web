# The api function: its contract

`throwing-wood-api` (the Lambda function in `infra/pitches.json`, stack
`throwing-wood-pitches`, code in this folder) is
what the pitch server reports to and what the apps call for everything that is not live
play. It replaces the old rooms function's non-play messages (`report`, `game`,
`replay`, `reel`, `share`) with plain HTTPS (`reel` is retired: it answers every
request `unavailable`). The design is `docs/PITCH-SERVER.md`; the
pitch server's side of a push is `backend/pitch-server/PROTOCOL.md`.

It is on: `"pitchesStack": true` in `infra/deployment.json` since 2026-11-21 (docs/PITCH-SERVER.md
"Step 3: turning it on").

## Addresses

| Who                       | Address                                                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The web and iPhone apps   | `https://throwingwood.com/api/<call>` (CloudFront, the site's web ACL, to `throwing-wood-site-api`, or once switched the Web Function `throwing-wood-web-api`: "The site api on Lambda Web Functions") |
| The pitch server's pushes | `<ApiUrl>push`, the function URL of `throwing-wood-api` (a pitches stack output)                                                                                                                       |

Every shipped client uses the first row: the web's `API_URL` is `/api` on its own origin
(`src/site/site.ts`), and the iPhone app's production base is
`https://throwingwood.com/api/` in every tagged build, the App Store's 1.1.0 and 1.0.0 before it among them.
No client has ever called the function URL for anything but `push`. So the function
can hold every other call to CloudFront ("The origin gate").

The function strips a leading `/api`, so `/api/report` and `/report` are the same call.
A trailing slash is ignored. Every answer is JSON with `cache-control: no-store` and
`x-content-type-options: nosniff`.

## Calls

| Call     | Method | Body or query                                                    |
| -------- | ------ | ---------------------------------------------------------------- |
| `push`   | POST   | a signed envelope (below); only the pitch server                 |
| `report` | POST   | `{ "r": <report> }`                                              |
| `game`   | POST   | `{ "g": <match played on one device> }`                          |
| `replay` | GET    | `?pitch=<code>`, or `?pitch=<code>&n=<match>`                    |
| `reel`   | POST   | `{ "pitch": <code>, "n"?: <game>, "v"?: <kept replay version> }` |
| `share`  | POST   | `{ "g": { "client"?, "engine", "start", "log", "end" } }`        |
| `health` | GET    | none ("health" below)                                            |
| `modes`  | GET    | none ("Modes" below)                                             |

The account calls (`account/...` and `places`) are in "Accounts" below, and the pitch
record's (`pitches`, `pitch/<code>`) in "The pitch record".

A request body from an app is at most 300 KB (`413 too-big` over it); each call has its
own, smaller limit below. The shapes are the old rooms messages' with the `t` field
dropped (the path says what it is) and `room` spelled `pitch`. Each call below is its
whole contract: nothing here needs the retired `docs/ROOMS.md`.

### report

`r` as the clients build it (`src/net/report.ts`): `kind` (`"throw"`, the default, or
`"feedback"`), `mode` (`practice`, `solo`, `watch`, `pitch`, or `settings` for feedback sent from Settings with no game open), `happened` and `should`
(throw: text, 1000 characters each, at least one not blank) or `text` (feedback: 2000
characters after trimming), optional `pitch` (a code), `client`, `engine`, `language` (two letters, the one the game was in), optional `paint`, and the game
as it stood. At most 64 KB. A game mode's match adds `variant`, the mode, and `game`, which
of its games where it has several ("Modes"); both are kept as sent, and absent for Kubb.

`paint` (either kind, optional) is where the player painted on a picture of the pitch, in
the same frame and units as the report's `pieces`, which with a `paint` are the pieces
its picture showed (the last throw's rest when there is one) and are never dropped to fit (the thrower's view frame, metres: x
across, y along the pitch): `{ "brush": <radius in metres>, "strokes": [ [ [x, y], ... ],
... ] }`. Numbers to 2 decimals; `brush` 0.05 to 1; at most 32 strokes and 800 points in
all, each stroke at least one point; x from -6 to 6 and y from -4 to 12. A `paint` out of
that shape is `400 bad-message`. New clients no longer send `selectedPieces` (pieces
marked by name); one from an older client is still accepted as it is. Answer `{ "ok": true }`. Kept gzipped under
`reports/<yyyy-mm-dd>/` in the private games bucket, for good. At most `ReportsPerDay`
reports and `ReportBytesPerDay` bytes a UTC day are kept, all devices together ("The
day's caps"); past them `429 too-many`.

**An error report** (`kind: "error"`, the web game's own uncaught errors and unhandled
rejections; `src/net/errors.ts` builds it and is the one source of its shape) carries
exactly these fields and no other (any other is `400 bad-message`): `source` (`error` or
`rejection`), `message` (1 to 300 characters), optional `stack` (at most 60 lines and 8000 characters), `version`
(the web's, `1.30.0`), `commit` (7 to 40 hex), `engine`, `client`, `mode` (`home`,
`practice`, `solo`, `watch`, `pitch`, `observe`, `settings`, `embed`, `other`; the embed sends none today), `os`
(`ios`, `android`, `mac`, `windows`, `chromeos`, `linux`, `tvos`, `visionos`, `steam`, `other`), `browser` (`safari`,
`chrome`, `firefox`, `edge`, `samsung`, `other`) and `installed` (a boolean), `build` (an app's build number, 1 to 6 digits); `client`, when
sent, is `web`, `ios`, `tvos`, `visionos`, `android` or `steam`; and from version 2 `v`, `context`,
`crumbs` and `game` (below). At most 200 KB (a web report up to 60 KB goes with `keepalive`,
so it is sent even as the page closes).
Its `mode` is optional and no game goes with it. The function scrubs the message and stack again
(every address cut to its path, a pitch's code taken out), writes one `client-error` line
to the log ("Logs") and keeps the report as checked, and nothing more, privately for good, as
a typed report is kept (Jamie, 2026-12-18: "keep them for good, like player reports"):
`{ t, error }` gzipped under `errors/<yyyy-mm-dd>/<ms>-<random>.json.gz` in the private
games bucket (`keepError`, records.ts), with no lifecycle rule. (Web 3.2.13 shipped them
with a one-year rule, `ErrorReportsExpire`; it was removed the same day, before any
report was a day old.) Never a name, member id, address, pitch code or user agent. A write that fails is logged
(`error keep`) and the report still answers `{ "ok": true }`. Each carries `fp`, its
fingerprint (16 hex): a hash of the `client`, the message with every number (and `0x`
run) made `#`, and the stack's top three frames with their origin, the bundle's content
hash and every number taken out, so one fault groups across builds, hosts and devices
of a client (`errorFingerprint`, checks.ts). `npm run errors:pull` copies them to
`build/errors/` as `cloud-engineer` and `npm run errors:show` groups them by `fp`, the
most reports first, with first and last seen, clients, versions, engines, modes and
devices (`tools/errors.mjs`); never into git. Its own day's caps are in the code (`LIMITS`
`errorsPerDay` 2000 and `errorBytesPerDay` 256 MiB, the checked report's bytes), counted on
`reports#<day> | errors`, apart from the typed reports; past them `429 too-many`, which
the game ignores. The game sends each distinct error once a page, at most 5 a page and 20
a day a device, and never retries.

**Version 2: enough to find the cause** (Jamie, 2026-12-18: "make sure the error reports
have enough information for Claude to be able to investigate and work on it"; web 3.2.15).
The bar: the kept report alone lets someone find the cause and, usually, play the game
again to the moment it failed. A version 2 report adds `v: 2` and three optional parts,
whose rules are `src/net/error-detail.ts` (the one source, the server's checks and the
web's builder alike). The privacy rule is the error report's: never a name (generated or
typed), member id, account id, email, address, pitch code or user agent, and nothing
linked to an account. A part that is not as the game makes it is left out, never kept,
and named in `dropped`; the error is kept without it.

The match's tags (`context.pitchTag`, `context.gameTag`, Jamie 2026-12-18: "matches have
tags that can be used to attach") are accepted, and no client sends them yet. A game's
tag looks up (`tag/<TAG>`) to its players' names and tags, so a report with one is
linked to an account: the clients send them once Jamie has decided the privacy page and
the stores' answers (throwingwood-apple `docs/DISTRIBUTION.md`, "Error reports and match
tags").

| Part      | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `context` | The moment, every field optional and no other: `since` (ms since the page loaded or the app launched), `hidden` (in the background), `online`, `conn` (the pitch connection: `none`, `connecting`, `open`, `reconnecting`, `closed`, `replaced`, `lobby`, `match`, `unreachable`), `screen` (the counts' screen name), `level` (`kid`, `beginner`, `club`, `pro`), `scene`, `phase`, `need`, `side` (`A`, `B`), `turn`, `actions` (in the match so far), `settings` (at most 16 settings that change play, each a number, a boolean or a short lower-case token), `osVersion` (an app's, `18.2`), `device` (`phone`, `tablet`, `desktop`, `tv`, `vision`, `other`: a class, never a model), `viewport` (`{ w, h }`), `dpr`, `memory` (GB, where the device says), `heap` (MB in use, where known), `pressure` (`normal`, `warning`, `critical`: the OS's memory warning), `pitchTag` and `gameTag` ("Tags": the pitch's on any pitch, the game's once the api keeps it, a pitch's game or a signed-in match after `game` answered `{ ok, tag }`; never a player's; `errors:show` looks a game's up for its replay). |
| `crumbs`  | The last 30 things that happened, oldest first, each `{ t, k, n }`: `t` the ms before the error (0 or less, at most a day), `k` one of `screen`, `tap` (a button's id in code: the web's `data-test`, never its words), `play` (an action's type), `count` (a counted action), `net` (the connection's state), `page` (`hidden`, `visible`, `online`, `offline`, `memory`), `error` (an error before this one), and `n` a short token from code (1 to 48 of letters, digits and `_./:#+-`, no space).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `game`    | The match or practice it happened in: `kind` (`match` or `practice`), `engine` (its full version), and for a match `now` (the snapshot at the error, its text), `start` (the first snapshot's text) with `actions` (every action since, at most 4000); for practice `opts` and `ops` (numbers, booleans and short lower-case tokens only). Every team's name is `Team A` or `Team B`, every player's `Player A1`, `Player B2`, ..., every player id `paa`, `pab`, `pba`, ... and every member id `member1`, ...: the client swaps each original for its placeholder wherever it stands (a key, a value, a word inside the score sheet's lines) and leaves out any part that still holds one, listed in `cut` (`now-names`, `start-names`, `actions`); the server checks every team, player, id and thrower action and drops a game that is not all placeholders. At most 180 KB: `start` and `actions` go first (`start-size`), then `now` (`now-size`).                                                                                                                                                            |

Over the report's size the web leaves out the game, then the crumbs, then the stack. The
`client-error` line stays small: it carries `screen`, `crumbs` (how many) and `game` (its
kind) and never the parts themselves, which only the kept report holds.

Reading them: `npm run errors:show` prints, for each fault, the latest report's stack with
each web frame on the game's hosts mapped to `src/<file>:<line>:<col>` through the
deploy's own source maps (the build links them, `tools/build.mjs`, they are served beside
the bundles and never removed; fetched once into `build/sourcemaps/`, `tools/sourcemap.mjs`;
`--no-map` skips it), then its context, crumbs and game. `npm run errors:replay -- <file>`
plays the game on this checkout's engine, its own when carried: a match from `start`
through each action, checked to reach `now`'s hash, or `now` alone restored; practice from
its options and steps (`replayError`, tools/errors.mjs). Its names are the placeholders.
`tests/net/error-detail.test.mjs` shows a report made, kept, shown and replayed.

**An error report from an app** (the owner, 2026-12-08: the apps' errors go "through the
existing feedback mechanism so it is one channel"). The iPhone and iPad, Apple TV and
Vision Pro apps send their own errors to the same `POST report`, the same `r` with
`kind: "error"`, under the same checks, scrubbing, caps and log line as the web's. What an
app sends, and nothing else:

```json
{
  "r": {
    "kind": "error",
    "source": "error",
    "message": "PitchError: the pitch closed before the match began",
    "stack": "KubbPitch/PitchController.swift:412\nKubbRenderer/OnlinePitch.swift:88",
    "version": "2.0.0",
    "build": "565",
    "engine": "1.13.10",
    "client": "ios",
    "mode": "pitch",
    "os": "ios"
  }
}
```

| Field                            | Required | What an app puts there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                           | yes      | `"error"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `source`                         | yes      | `"error"`: a thrown error caught where the app stops it (a task's top, the engine's call, a decode). (`"rejection"` is the web's unhandled promise.)                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `message`                        | yes      | The error's type and its description, `"PitchError: ..."`, 1 to 300 characters, not blank.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `stack`                          | no       | Where it happened, at most 60 lines and 8000 characters: `#fileID:#line` frames (`Module/File.swift:412`) of the throw and the catch, never `#filePath`; from version 2 also the call stack as `<binary> +0x<offset>` frames (`ThrowingWood +0x1a2b3c`: the binary's name and the address's offset into its text segment, MetricKit's `offsetIntoBinaryTextSegment`, always with `0x`), never a binary's UUID, which the build number already names ("Symbolicating an app's stack"). Android sends its `package/File.kt:line` frames (the release is not minified, so they are the source's). |
| `version`                        | no       | `CFBundleShortVersionString`, `"2.0.0"` (three parts of digits).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `build`                          | no       | `CFBundleVersion`, `"565"` (1 to 6 digits, as a string).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `engine`                         | no       | The engine the error happened on, its full version, `"1.13.10"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `client`                         | yes      | `"ios"` (iPhone and iPad), `"tvos"`, `"visionos"`, `"android"` or `"steam"` (the Steam desktop builds): the platform the app runs on.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `mode`                           | no       | `home`, `practice`, `solo`, `watch`, `pitch`, `observe`, `settings` or `other`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `os`                             | no       | The device: `ios` an iPhone, `ipados` an iPad, `mac` the Mac app, `tvos` an Apple TV, `visionos` a Vision Pro; `android` as its `client`; a Steam build the computer's own, `mac`, `windows` or `linux` (`steam` is still taken from older desktop builds). The list is `api.errorOses` in contract/words.json. An Apple build from before 2026-12-21 sends its `client` here (`ios` on an iPhone, iPad and Mac alike), and still passes. `ipados` comes only from the iPad app; the web's `mac` is a browser's.                                                                               |     |
| `v`, `context`, `crumbs`, `game` | no       | Version 2, as the web's above: `context.osVersion` is the OS's version (`18.2`), `context.device` its class, never its model; `context.pressure` the last memory warning; crumbs from the app's counted screens and actions and its button ids; `game` the session's trail with the same placeholders (the iPhone's `ReportTrail` already pseudonymises member ids).                                                                                                                                                                                                                           |

An app's report carries no `browser`, `installed` or `commit` (each `400 bad-message` from
an app's `client`), and no other field: never a name, member id, pitch code, device model,
locale, a file path from the device or anything typed (the OS's version only in
`context.osVersion`, from version 2). Before sending, the app
takes out of `message` and `stack` every URL's query and fragment and every pitch code
(the web's `scrubMessage`, src/net/errors.ts, is the reference); the function scrubs
again (also every UUID, such as an app container's in a path, and a home directory's
name) and adds `sig` and `fp`, and keeps it for good as the web's. The `client-error`
line's `front` is the `client`. An app sends
each distinct error (its source, message and first frame) once a launch, at most 5 a
launch and 20 a day a device (a count kept on the device by UTC day), never retries, only
from a release build, and only while `features.errorReports` in `/versions.json` is not
`false` (docs/VERSIONS.md). The request is the app's plain `report` call: POST to
`https://throwingwood.com/api/report`, `content-type: application/json`, no cookies, no
credentials; any answer, `429 too-many` included, is final.

**Symbolicating an app's stack.** A `<binary> +0x<offset>` frame names its build by the
report's `version` and `build`. `scripts/testflight.sh` in throwingwood-apple archives each
upload under `build/testflight/<version>-<build>/` (the Apple TV's and Vision Pro's under
`tvOS/` and `visionOS/`) and keeps it, its dSYMs in the `.xcarchive`'s `dSYMs/`, and uploads
them to App Store Connect too. On the Mac that made the upload (Otto): `dwarfdump --uuid`
on the dSYM shows the binary's UUID, and `atos -arch arm64 -o <Binary>.dSYM/Contents/Resources/DWARF/<Binary> -l <text> <text + offset>`,
`<text>` the binary's `__TEXT` address (`0x100000000` for an app's executable, `0` for a
framework; `otool -l` shows it), names the function, file and line (throwingwood-apple `docs/DISTRIBUTION.md` "Error
reports"). Android's frames need nothing: its release is not minified (`isMinifyEnabled =
false`), so there is no R8 mapping to keep; one is kept with the build if that changes.

### game

`g`: `mode` (`solo`; the computer against itself, `watch`, is answered `{ "ok": true }` for
older pages and not kept), `start` (the first snapshot), `actions` (at most 4000),
optional `hashes` (one an action), `file`, `client`, `engine`, and `final`, the match's
last snapshot once it is over (web 3.2.9 on; a signed-in match that has it is paid at once
and checked after, "Badges"), and `positions` (below). Nothing in it nests more than 16 deep
(`gameDepth`; a client's own is 3), and the start's seed is a whole number that can be read
exactly (a client's is under 2^31): else `400 bad-message`. At most 256 KB without `positions`; the web drops `final` first when a match
is over it. Answer
`{ "ok": true }` (and `tag`, the match's, when a signed-in match was kept for badges: "Tags"). Kept under `games/browser/<yyyy-mm-dd>/`. At most `GamesPerDay`
matches and `GameBytesPerDay` bytes a UTC day ("The day's caps"); past them
`429 too-many`, which the web takes as any failed send (the match waits on the device
and is tried once more on a later load). The iPhone app sends `game` too, for a signed-in
match against a bot (`BadgeMoment.soloGame`), with no `file`, and so does Android
(`SoloGame.message`). With a session, the kept
recording's key goes on the account's `device` log row as `record`, so its score sheet
can be read back ("A game's score sheet"). A game mode's match is answered and paid by its own
rules ("Modes", "Games from Home").
With badges on ("Badges"), a `game` sent with the session's cookie (the web sends it
`credentials: "same-origin"` only while its `badges` switch is on) also earns that account
Throws and Matches; a cookie that is not a session, or a badges job that fails, is logged
and the match is kept all the same.

**`final`, the client's side** (every client that sends `game`; the api's side is
"Badges", "Paid at once, checked after"):

- **What it is.** The engine's snapshot text after the match's last action, exactly as
  the engine wrote it (`snapshot()`; on the apps the save written as the match ended),
  never rebuilt or reformatted. Its engine hash is the last entry of `hashes`, which is
  how a client knows it has the right one: the web takes `engine.snapshot()` when
  `need.kind` is `over` (src/net/record.ts); the iPhone, Apple TV and Vision Pro keep the
  save on the finished match when its FNV hash is the last action's
  (`FinishedSoloMatch.final`, `game(client:)`); Android sends the track's `snap` when its
  `hash` is the last action's `h` (`SoloGame.message`). Nothing else is needed: `end`,
  `options` and `file` play no part in the payment.
- **Missing or `null`.** The match is played again in the request, as before: slower, but
  kept and paid the same. A client that cannot be sure it has the last snapshot leaves it
  out.
- **Not a string.** The whole `game` is refused, `400 bad-message` (checks.ts
  `checkGame`): a client sends a string or nothing.
- **A string the engine cannot read** (not over, not a snapshot, an engine the reel
  function does not carry): logged `badges` `final-<why>`, then played again in the
  request. Nothing is paid from it.
- **Another match's snapshot, or one edited.** Paid at once from what it says, then the
  check plays `start` and `actions` and pays what they earned (`differs`) or takes it all
  back (`refused`). Only the client's own engine output is ever paid for good.
- **Size.** It counts toward the 256 KB (about 11 KB for a match); a client leaves it out
  rather than go over, so the match is never lost to it.

**`positions`, the client's side** (optional; "Checked in sections"): what lets a long match
be checked in seconds. `[[i, delta], ...]`, `i` the actions before the position, rising, each
under the number of actions; `src/net/positions.ts` is the one source of its shape
(`packPositions`, `unpackPositions`).

- **What a position is.** The engine's `snapshot()` after action `i`, exactly as it wrote it.
  Of several actions made in one frame, only after the last. Never one after the match's last
  action. One every few throws is plenty: the api takes 64 and cuts at 31.
- **`delta`.** A list that builds the text from the position before it (the first from
  `start`): a string is itself, and two numbers `at, n` are `n` characters of that text from
  `at`, both counted in UTF-16 units. A list of one string, the whole snapshot, is a delta too.
- **Size.** Over and above the 256 KB, within a whole body's 300 KB. A client sends fewer, or
  none, rather than go over.
- **Missing, or wrong in any way.** The match is checked whole: slower, and nothing else.
  Nothing is refused or taken back for a position.

### The day's caps

The pitches stack's parameters, handed to the function as environment
(`GAMES_PER_DAY`, `GAME_BYTES_PER_DAY`, `REPORTS_PER_DAY`, `REPORT_BYTES_PER_DAY`;
`capsFromEnv` in `checks.ts`). Absent or 0 is no cap: so a function whose stack has
not been applied since they came in caps nothing.

| Cap                 | Default | Why that number                                                                                                        |
| ------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GamesPerDay`       | 5000    | a day of matches against the computer is some hundreds; every solo player fits                                         |
| `GameBytesPerDay`   | 256 MiB | a typical match is tens of KB as text; 5000 of them fit, and a day at the cap adds about $0.006 a month to S3 for good |
| `ReportsPerDay`     | 500     | a report is typed by a person; honest days are a handful                                                               |
| `ReportBytesPerDay` | 32 MiB  | 500 reports at the 64 KB limit                                                                                         |

The pitch server's pushes have a day's cap too, in the function itself (`LIMITS` in
`checks.ts`, so it holds from the deploy of the code with no stack change):
`pushesPerDay` 100 000 and `pushBytesPerDay` 2 GiB (the signed bodies' bytes), every
pitch together, counted on `games#<day> | pushes` (`n`, `b`) before the push is written.
About 1000 real matches a day fit (a match is tens to a few hundred pushes of about 5 to
20 KB). Past it:

- a `start`, an `act` that does not end its match, or an `open` is answered
  `200 { "ok": true, "kept": false, "why": "cap" }`: taken, so the pitch stops sending
  it, and nothing is kept or folded;
- a match's end (the `act` with `over`, and `keep`) and what a host picked (`game`) have `pushFinalReserve` (a quarter)
  more room, and past that is answered `429 too-many` with `retry-after` the seconds to
  the next UTC day (spread over its first ten minutes). The pitch tries it again then,
  and such a wait spends none of its tries, so a real match's kept replay waits for the
  next day's room rather than being lost.

Each pitch also has its own day of pushes on the pitch server (10 000 and 256 MiB;
PROTOCOL.md "Pushes"), so one pitch cannot spend the day's cap alone in under a day.
Worst case with both, a day at the cap (us-east-1 on-demand prices, December 2026):
2.5 GiB of push bodies (cap and reserve) written once to S3 (about 125 000 PUTs, $0.63,
and 2.5 GiB kept for good, $0.06 a month for each such day) and folded into DynamoDB
(the state item takes each snapshot, gzipped, so at most the bodies' bytes again, plus
the final halves: under 6 million write units, about $3.50), and the refused pushes past
it one failed conditional write each (at most what the function's 5 concurrent runs can
answer, about 40 a second: 3.5 million, about $2.20) and their invocations (about $1).
About $7 a day at most, against $200 to $350 a day and over 200 GB a day kept for good
without it (the security review of 2026-12-02). A counter that cannot be written lets
the push in and logs `error`, as for the other caps.

Counted on `games#<day>` and `reports#<day>` (`n` and `b`, the stored text's bytes
before gzip; error reports on `reports#<day> | errors`, their logged text's bytes), conditionally, before the record is written; a refused shape counts
nothing. Over a cap the answer is `429 { error: "too-many" }`: both clients read
`too-many` already ("Too many sent at once. Try again in a moment." on the feedback
card), and a match the web could not send stays on the device as any failed send does,
never disturbing play. A counter that cannot be written lets the record in (and logs
`error`): a lost record is worse than one over the count.

### Shares of the day's games

So that the day stays open to everyone, no one sender may use all of it. Each of these
may use a part of both `GamesPerDay` and `GameBytesPerDay` (`LIMITS.gameShares` in
`checks.ts`; at the default caps):

| Who                                       | Part | Games | Bytes   |
| ----------------------------------------- | ---- | ----- | ------- |
| one signed-in account                     | 1/8  | 625   | 32 MiB  |
| the guests of one network                 | 1/4  | 1250  | 64 MiB  |
| everyone on one network, signed in or not | 1/2  | 2500  | 128 MiB |
| all guests together                       | 1/2  | 2500  | 128 MiB |

At about 40 KB a match that is some 800 a day for one player and 3000 for a school or a
club on one network, so the count is what they would meet first. Past a share the answer is
the day's own, `429 too-many`, until the next UTC day; clients need nothing new. A player
sees the match end as always, without its chips and badges, as for a day that is full. The
narrowest share is counted first, and a game refused further on is taken off the shares that
had counted it, so what is refused uses up nobody's.
Counted on `games#<day> | share#<who>`, by hashes alone; a network is an IPv4 address's /24
or an IPv6 address's /48 (`wideNetworkOf`). A game mode's match from Home counts the same
way, once, when it is first kept.

One account may send 100 matches an hour (`accountGamesPerHour`), since each may be played
again to check it: a match every 36 seconds, or a week's play sent at once when a phone is
next online. Past it the answer is the same `429 too-many`, until the next hour. A guest's
matches are not checked, so they have no such limit.

### replay

A successful read for a well formed code answers 200:

```json
{ "pitch": "<code>", "v": 1764000000000, "at": 1764000000000, "sealed": false, "replay": { ... } }
```

`replay` is the engine's replay of the pitch's last finished match with its final
snapshot as `snap`, or `null` (and `v` 0) when there is none yet. `v` and `at` are when
the match ended. `sealed` is true for a shared match against the computer: such a pitch
never plays again. A replay is served only once both its halves are in (the pitch
server's `keep` and the snapshot from the action that ended the match); while a
rematch's halves arrive, the last whole replay is still the one served. If the store
cannot be read, the api answers 503 (`unavailable`). A match kept with emotes (Throwing
Wood 3.0, "Emotes") adds `emotes`, `[{ s, d, by, seat?, id }]`, beside `replay` and never
inside it; a match without any has no `emotes`.

With `n` (a match number, 1 to 9999; anything else is `400 bad-message`) the answer is
that match's replay, in the same shape: every match on a pitch keeps its own once it is
whole, so a series' or a rematch's earlier games keep a link
(`/p/<code>#<n>`, the fragment read by the page) after the next ends. When that match has no replay of its own (a
shared match, or one kept before 2026-12-04) the pitch's last replay is served if it is
match `n`; otherwise `replay` is `null` and `v` 0. A pitch made again under its code
replaces an older pitch's match `n`. The client can retry the read
before opening a live connection.

**The replay window** (the owner, 2026-12-04; `src/replay/window.ts`): a kept replay is
served for 28 days after its match ended (`v`). After that the answer carries no replay,
and says how the match ended instead:

```json
{
  "pitch": "<code>",
  "v": 1764000000000,
  "at": 1764000000000,
  "sealed": false,
  "expired": true,
  "n": 1,
  "result": {
    "teams": { "A": "Mighty Maple", "B": "Lucky Larch" },
    "winner": "B",
    "turn": 9,
    "how": "king",
    "computer": null
  },
  "replay": null
}
```

`n` is the match's number on the pitch; `result` is read from the kept final snapshot
here (`backend/pages/pitch.ts` `resultOf`), each team name checked against the
engine's word lists as the pitch's link card checks it (a name the game did not make is
`Team A` / `Team B`), `winner` `"A"`, `"B"` or null, `computer` `{ side, level }` or null,
and `result` itself null when the snapshot cannot be read. `winner`, `turn` and `how` are
null unless the match's result is verified ("Verified results"): the client then says
only that the match is over. The records are not shortened:
the state, the kept replay and its backup still live a year (Records), so the window is
the api's to apply, and the page's link shows the result for that year. A client shows
the winner and one sentence, "This match is no longer available for replay."; it never
plays one.

`games` lists the pitch's finished matches, one line each: `{ n, v, winner, turn,
names }`. A line's `winner` and `turn` are null until that match's result is verified
("Verified results").

### Verified results

A finished match's result (who won, on which turn, how, and where the pieces lay) is
read from its final snapshot, which the pitch server passes on from a player's device.
Its link shows that result only once the result is verified: the match has been played
again on the engine it was played on, from its kept replay, and ended on exactly that
snapshot (2026-12-08). Until then, and for good when the check refuses it, the link card,
the page's preview words, the embed's title and the expired replay's `result` say the
teams and that the match is over, and nothing from the snapshot. A shared match
(`sealed`) was checked before it was kept, and shows its result.

- The push that makes a match whole (its `keep`, or the act that ended it, whichever
  comes second) asks this function to verify it: an asynchronous invoke of the push
  function itself with `{ verify: { pitch, made, n } }`. The push is answered only once
  the ask is made; an ask that fails fails the push (`500 failed`), and the pitch sends
  it again. A push sent again asks again while the match has no verdict.
- That invocation reads the match's `game#<n>` item and asks the reel function, which
  carries the engines, with `{ verify: <the kept replay, with its final snapshot> }`,
  waiting at most 280 seconds, of which at most 50 for a free place. The reel function (`backend/reels/verify.ts`) loads the
  replay as a share is checked (from its setup, or from a start snapshot only when it is exactly a new match's, `checkStart`; every action taken in order, the hashes the log carries,
  the computer's throws its own, each person's throw one the dial could make, every
  name one the engine allows), requires the match over at its last action and its own
  final snapshot to be the kept one, every action whose log entry has `by` (who sent it:
  pitch server 65, its PROTOCOL.md "Who sent it") to be its sender's to send by the
  engine's own rule, a host standing in only for a side whose people were away
  (`step: "sender"`, `backend/reels/senders.ts`), and answers `{ ok: true }` or `{ ok: false, why,
step }`. It reads and writes nothing.
- A match the host took a player off during (`removed: true` in its `keep` and its kept
  replay; pitch server 65, its PROTOCOL.md "kick") is refused without asking (`verify`
  says `removed`): no winner is shown, no facts, badges or chips are kept, and a game
  mode's line has `won: null`, `how: null` and `chips: 0`.
- The verdict `checked: { v, ok }` (`v` the kept replay's) goes on `game#<n>` and, when
  it holds the same match, `replay`; the match's line in `games` gets `checked: ok`. A
  match on an engine the reel function does not carry is refused without asking
  (`why: "engine"`). The reel function busy (its places taken by other checks) is
  asked again in a fresh invocation, ten in all, about ten minutes; the reel function
  failing, a store that cannot be written, or a list of games without the
  match's line yet throws, and Lambda tries the invocation twice more.
- Readers show the result only when `sealed`, or `checked.ok` is true for the very
  version they read (`checked.v` equal to the item's `v`): the pitch pages
  (`backend/pages/pitch.ts` `verified`), the expired `result` and the `games` lines.
- A match kept before 2026-12-08 has no verdict and shows no winner.
- A game mode's match goes the same way with differences of its own ("Modes", "Chips and
  facts"): an engine the reel function does not carry is no verdict, and its players see
  the result before one.

It proves what the engine's own docs say a server can prove (the engine's
`docs/SESSION.md`): not that a person made the throws. The check takes a few seconds of
the reel function per finished match, in sections when it can ("Checked in sections"); it
shares that function's 40 at a time with shares, badges and score sheets.

### Checked in sections

Nearly all of a check is the physics of the throws, one after the other, so a long game of a
mode took 38 seconds of it (December 2026). A game that has its **positions**, the engine's
own snapshots every few actions, is instead cut at them, and its sections are played at the
same time, each by an invocation of the reel function of its own
(`backend/reels/cuts.ts`, `sections.ts`; asked for by `backend/api/sections.ts`).

- **What it proves.** The first section starts as the whole check does: from the setup, or
  from a start `checkStart` vouches for. Every other starts from a position, and each has to
  end on exactly the position the next starts from: the same text, byte for byte, never the
  same hash (the engine's is 32 bits, and a text with any hash is easily made). So when all
  of them hold, every position is one the engine reached itself from the game's own start,
  and the game is proved as if played in one go. Every action is in one section, and is held
  to what the whole check holds it to: hashes, names, the computer's throws, a person's
  bounds. The last ends on the game's final snapshot. The api makes the cuts and the
  sections from the one log, so nobody can leave one out, repeat it or put it elsewhere.
- **The facts** come out the same without a second playing: the score sheet is in the last
  position, and what is not (how far behind a side fell, a turn's tight drills) each section
  reads off its own positions, joined in order. A race's `close` is judged on the race as it
  stood just before it.
- **It only ever says yes.** A section that does not hold, is throttled for 4 seconds or
  fails, or 20 seconds gone: the whole check is made, as for a game without positions, and
  that one decides. A wrong position costs time and never a true match its result, whoever
  sent it; the only refusal is still the whole check's.
- **Where the positions come from.** On a pitch, from the pushes: every fourth action's
  `snap` is kept as `pos#<made>#<n>#<seq>` on the pitch, two days for Kubb and thirty for a
  game mode's; one that cannot be written fails nothing. From Home, from the device:
  `positions` in `game`. An older app or page sends none, and its games are checked whole.
- **How many.** At most 32 sections, cut so that the dearest has as few throws as can be,
  and at most 16 asked for at once.
- **Checked whole always:** a race on a pitch. It is held to the pitch server's stamps, every
  action's at once, which only the engine's own `verify` does; races are short.

### reel

Retired. The highlight reels, videos of a pitch's best throws made by the reel function,
went on 2026-12-14 (Jamie: "We are going to remove reels entirely and just focus on
replay on the web. No more making videos."), in web 3.0.24 (`docs/CHECKS.md` "What went
with the reels"). The call stays for the iPhone, Apple TV and Vision Pro apps already in
people's hands, which ask it after a share and when a player opens a pitch's reel card.

The request is as it was, `{ "pitch": <code>, "n"?: <game>, "v"?: <version> }`, and only
`pitch` is read. Every well formed request is answered, at once and the same:

```json
{ "pitch": "<code>", "v": 0, "reel": null, "why": "unavailable" }
```

Nothing is read, started, written or counted. A `pitch` that is not a code is still
`400 bad-pitch`. The apps already read `unavailable` as a final answer ("Reels cannot be
made right now.", with no TRY AGAIN) and go on showing the match's link with COPY LINK.
A client that does not ask is right: no new client asks.

The `product` line is `reel` with `outcome: "none"` and `why: "unavailable"`, one a
request ("Logs").

### health

`GET /api/health` says which build of the api answers (since 2026-12-21): `200`,
`{ "ok": true, "commit": <sha or null>, "bundle": <sha256 or null> }`, never cached.
`commit` is the newest commit on `main` that changed any file the bundle is made from
(`tools/api-bundle.mjs` `sourceCommit`, `+dirty` when a file differed from it, `null`
from a shallow clone), so a merge that leaves the api's code alone leaves its bundle
alone; `bundle` is the sha256 of the bundled file itself (`index.js` on the Web
Function), the `codeHash` the bundler prints. Both are `null` unbundled (tests, the dev
server). Only the site's routes answer it, behind the origin gate like every app call;
the push function does not. Its `request` log line has `route: "health"`.

`tools/deploy.mjs` asks it through `throwingwood.com` and `play.throwingwood.com` after
every deploy, until both answer the bundle the deploy built (the Web Function's while the
site sends `/api/*` there, else the site function's), and fails the deploy if they do not
within about 30 seconds. To see what is live: `curl -s https://throwingwood.com/api/health`.

### share

A match against the computer is played on one device and has no pitch. Sharing it sends
the finished match once, when the player asks; the reel function plays it again through
the engine, and a match that passes is kept as a **sealed** pitch under a fresh code,
for a year. From then on the code is a pitch like any other to look at (`/p/<code>`,
`replay`, the embed, the share tags), and one nobody plays on. The design, the
card and its words are `docs/CHECKS.md` "Sharing a match against the computer" and "The
share card"; this section is the whole contract for a client.

The request, `{ "g": { ... } }`:

```json
{
  "g": {
    "client": "ios",
    "engine": "1.0.0",
    "start": "<the match's first snapshot, renamed>",
    "log": [{ "a": { "type": "throw", "...": "..." } }],
    "end": { "winner": "A", "throws": 60 }
  }
}
```

| Field          | Required | What it is                                                                                                                                           |
| -------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `g.client`     | no       | the program (`web`, `ios`): 1 to 32 of `a-z`, `0-9`, `.`, `-`. Checked, then dropped: it is never stored or passed on                                |
| `g.engine`     | yes      | the full version of the engine that played the match (`engine.version`): 1 to 64 of `a-z`, `0-9`, `.`, `-`, `+`                                      |
| `g.start`      | yes      | the snapshot text the engine gave right after `newMatch`, renamed (below); a string, at most 16 KB                                                   |
| `g.log`        | yes      | every action applied, in order, each `{ "a": <the action object> }` as the engine produced it (throws, raises, punishment kubbs, the computer's too) |
| `g.end.winner` | yes      | `"A"` or `"B"`, the side the engine says won                                                                                                         |
| `g.end.throws` | yes      | the number of throw actions in `log`, both sides; a non-negative integer                                                                             |

The match must be:

- a person against the computer: the computer plays side B alone, as the web's and the
  iPhone's solo setups make it;
- side B's team and every one of its players named `Computer`;
- side A's team and every one of its players named with the name picked on the share
  card: a generated player name or one of the engine's defaults (`names.valid`'s `ok`
  or `default` on the match's own engine), or the signed-in sharer's own card name,
  typed (Throwing Wood 3.0, engine 3.0.1 on). A typed name passes only when the request
  carries the sign-in cookie of the account whose card has that name: the api reads the
  session and sends the reel function `vouched: ["<card name>"]` beside the match, and the
  reel function takes a typed name only from that list, in the engine's shape (`names.typed`)
  and free of the never-fine words (Jamie, 2026-12-10: only account holders have typed
  names; a guest's share, or a typed name that is not the sharer's own, is `why:
"name"`). Make it with the engine:
  the session call `renameStart` with `{ start, names: { A: "<name>" }, log }` returns
  `{ start, log }`;
  send both as it returns them (the log carries ids made from the name);
- finished: the last action ends the match.

Send the body as ASCII JSON (every character above `~` as a backslash-u escape), so
its length is its size. The whole body may be at most 256 KB, the log 1000 actions and
`start` 16 KB; past any of them the answer is `too-long`. Send no hashes: the check
works them out. The function waits up to 20 s for the check and itself runs 30 s at
most, so wait for the answer longer than that (the web and the iPhone: 45 s).

The answer, always 200 once the request is well formed, even when nothing was kept:

```json
{ "code": "k7mq2xh9pd", "v": 1 }
{ "code": null, "v": 0, "why": "busy" }
```

`code` is the pitch, `https://throwingwood.com/p/<code>`, live at once. `v` here says
only that the match was kept (1) or not (0); it is not the kept replay's version. The
match's replay is `replay` for the code; no reel is made (`reel` above).

| `why`             | Meaning                                                                                                                           | What the device does                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `unavailable`     | this function does not share matches (no reel function)                                                                           | keep the match; offer again later                    |
| `engine`          | the reel function does not carry this engine's major.minor                                                                        | keep the match; it may be shareable after an update  |
| `busy`            | the day's 200 checks are used (UTC days), or the reel function could not take the check within 20 s                               | keep the match; offer again later                    |
| `name`            | a name or line in the shared start that the engine's `names.check` refuses, or side A's name is not one the share card could give | "Pick a name for your side."; share again            |
| `too-long`        | the match is longer than a shared match may be                                                                                    | final for this match: it cannot be shared            |
| `does-not-replay` | the match does not play again to the same end through the engine, or is not a person against the computer                         | final for this match: something on the device is off |

The same match shared again (the same `start` and `log`, so the same name) is answered
the code it got the first time, at once, without a check and without counting against
the day. A device that lost an answer just sends the same request again. The same
match under another name is another share.

Refusals (`{ error, message }`, "Refusals" below), nothing kept:

| `error`       | When                                                                                                                                                                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bad-message` | the body is not a JSON object; `g` is not an object; `client` or `engine` is not a valid tag; `start` is not a non-empty string; `log` is not a list of `{ a: <object> }`; `end` is not `{ winner: "A" or "B", throws: integer at least 0 }` |
| `too-big`     | the body is over 300 KB                                                                                                                                                                                                                      |
| `failed`      | the records could not be read or written, or the reel function failed to answer (not a timeout); try again later. A share that could not be kept leaves nothing; its check still counts for the day                                          |

What is checked, in order. The function, which knows no Kubb, refuses on cheap signals
first:

1. the shape (`bad-message`), then the size (`too-long`);
2. no reel function: `unavailable`;
3. `engine`'s major.minor not among the reel function's (`REEL_ENGINES`, every engine the
   site carries; `docs/ENGINES.md`): `engine`;
4. what the reel function would refuse anyway, without spending the day's count or the
   reel function on it (`shareProblem` in `checks.ts`): an empty `log`, an action with no
   `type`, an `end.throws` that is not the log's own count of `throw` actions (the
   reel function's replay counts the same), or a `start` that is not a snapshot (JSON with
   its `opts`): `does-not-replay`. A finished match with no throw at all (a resignation)
   is not refused here; the reel function takes one;
5. shared before: the stored code, if its sealed state and its whole replay are there;
   an incomplete share is never answered, and is replaced;
6. the day's 200 checks (a conditional counter): `busy`;
7. then it invokes the reel function synchronously with `{ check: g }` (no `client`)
   and waits up to 20 s, asking again every 2 s while it is throttled. A reel function that
   does not answer in time is `busy`.

The reel function (`backend/reels/check.ts`) plays it through the engine of that
major.minor and answers; it writes nothing:

1. the engine is one it carries: else `engine`;
2. the engine's `names.check` passes every name and line of the start and the log:
   else `name`;
3. `start` is exactly what `newMatch` makes of its own options (`checkStart`): else
   `does-not-replay`; the sides and names are as above: else `name` for side A's name,
   `does-not-replay` for the rest;
4. the log, replayed from `start` with every check on (`replayLoad` with `checkCpu`,
   `checkThrows`, `document` and `names: "check"`): no action refused, each of the
   computer's throws the one the engine makes again from the snapshot before it, each
   of the person's throws one the dial could make, the match over at its last action
   with the winner and throw count claimed: else `does-not-replay`;
5. the finished document keeps its log: the engine drops a document's log past its
   log budget, and such a match has no replay, so it is `too-long`. The document and
   the replay must each fit 256 KB, or it is `too-long`.

What the check cannot prove is in the engine's docs/SESSION.md ("What a server can
prove"): that a person made the throws, among others. A client may know `too-long`
before it sends (the same three sizes, and the log as the document would hold it
against the engine's log budget) and then sends nothing.

**The sealed pitch.** What is kept, written in one transaction so all of it is kept or
none is, and expiring together a year on:

- `pitch#<code> | state`: the finished match, `over` and `sealed`, with its last
  snapshot, names, `cpu` and `level`;
- `pitch#<code> | replay`: the replay the check made (the engine's `replayOf`),
  `sealed`, its version the time it was shared;
- `share#<sha256> | share`: the code, keyed by the SHA-256 of the ASCII JSON of
  `[start, log]`, written only if there is none or it names an incomplete share.

The code is 10 characters of the pitch alphabet, made by the function with
`crypto.randomInt`. `replay`
answers it with `sealed: true`: a client that opens `/p/<code>` shows the finished
match from that replay and never joins, starts a rematch or plays on. A push for the
code is taken and ignored. The pitch pages read it as any finished pitch, with the
computer's title and description: "Mighty Maple vs Computer · Kubb: Throwing Wood",
"Final: Mighty Maple won, against the computer (club), in 9 turns. Watch the replay."

What is never kept: `client`, a user agent, or any id of the device or of a member. The
kept match does carry its setup, and with it the day and time the match began.

Locally (`npm run dev`) the api stand-in checks shares in its own process
(`devShareChecker` in `tools/reels-dev.mjs`), so a shared match's pitch and replay
work on a laptop.

## Accounts

Accounts are optional (Jamie, 2026-12-08): every mode works without one. An account is an
email address that no other player ever sees, and a player card (a generated name, one of
the nine scene kings and a city) that the players on a pitch with you will see. Nothing
about age is asked (Jamie, 2026-12-11; `over13` is ignored, "Signing in"). The code
is `accounts.ts` (the rules), `accounts-store.ts` (the table, in memory and on
DynamoDB) and `accounts-services.ts` (the mail, Turnstile, the newsletter and the city
search, each behind a function the tests and the stand-in replace). Only the client
function (`throwing-wood-site-api`, and the Web Function `throwing-wood-web-api` with the
same code) answers them; the push function answers 404.

They are closed (`503 accounts-off`, nothing read) while the function has no accounts
table or no sender (`ACCOUNTS_TABLE`, `MAIL_FROM`), so production is safe until the
pitches stack with the table is applied. The web shows nothing about accounts until
`/versions.json`'s `social.accounts` is `true` (the web's `src/net/social.ts`). The Apple
apps call none of them before 2.1.

| Call                   | Method | Body or query                                          | Answer                                                            |
| ---------------------- | ------ | ------------------------------------------------------ | ----------------------------------------------------------------- |
| `account/start`        | POST   | `{ email, turnstile, newsletter, intent?, language? }` | `202 { sent: true }`                                              |
| `account/link`         | GET    | `?t=<token>`                                           | `200 { email }`                                                   |
| `account/verify`       | POST   | `{ token }` or `{ email, code }`, `app?`               | `200 { account, made }` and the cookie                            |
| `account/create`       | POST   | `{ email, proof }`                                     | `200 { account, made: true }` and the cookie                      |
| `account`              | GET    |                                                        | `200 { account, here }`                                           |
| `account/home`         | GET    |                                                        | `200`, what Home shows ("Home in one call")                       |
| `account/card`         | PUT    | `{ name, king, city }`                                 | `200 { account }`                                                 |
| `account/card-token`   | POST   | (no body), or `{ pitch?, watch? }`                     | `200 { card, expires }`                                           |
| `account/use-here`     | POST   | (no body)                                              | `200 { here: true }`                                              |
| `account/language`     | PUT    | `{ account, language?, deviceLanguage? }`              | `200 { account }`                                                 |
| `account/newsletter`   | PUT    | `{ on }`                                               | `200 { account }`                                                 |
| `account/backyard`     | PUT    | `{ hidden }`                                           | `200 { backyard }`; `409 no-card` ("Backyards")                   |
| `account/turn-notices` | PUT    | `{ on }`                                               | `200 { account }`; `404` without a mode ("Your turn")             |
| `account/signout`      | POST   | `{ everywhere? }` (or no body)                         | `204`, the cookie cleared                                         |
| `account/tv`           | POST   | (no body)                                              | `201 { code, poll, expires, every }`                              |
| `account/tv/confirm`   | POST   | `{ code }`                                             | `200 { confirmed: true }`                                         |
| `account/tv/poll`      | POST   | `{ code, poll }`                                       | `200 { waiting: true }` or `200 { account, made }` and the cookie |
| `account/export`       | GET    |                                                        | `200`, everything kept, as JSON                                   |
| `account`              | DELETE |                                                        | `204`, the cookie cleared                                         |
| `places`               | GET    | `?q=<text>`                                            | `200 { places: [city] }`                                          |

The calls for places, near me and Watch a pitch are below ("Pitch places", "Pitches near
me", "Watch a pitch"); they are closed the same way.

`account` is `{ id, tag, email, newsletter, card, created }`: `id` 16 characters of
base64url, `tag` the player's tag ("Tags"), `newsletter` a boolean, `card` null until one is saved, else `{ name, king,
city }`, `created` the time it was made (epoch ms). A `city` is `{ name, region, country,
lat, lon }` with `lat` and `lon` rounded to 0.1 degree (about 10 km: enough for "near
me", not enough to find anyone). `king` is a scene id of the engine's catalogue (`day`,
`beach`, `night`, `tournament`, `court`, `snow`, `bw`, `neon`, `mars`: `KINGS`, held to
the vendored engine's `core/scenes.lua` by a test). A body is at most 4 KB.

### Language

Private account responses and the export can include `language` and
`deviceLanguage`. Each is a supported base code (`en`, `sv`, `de`, `es`, `da`, `fr` or `nl`). With no
`language`, Automatic follows each device's preferred languages in order,
matching regional tags to supported base codes and falling back to English.
Use the player's choice only while signed in. Keep guest choices local.

`PUT account/language` takes the expected `account` id and at least one change.
The session selects the account. Refuse a missing session with `401 signed-out`,
a different id with `409 account-changed`, and unknown fields, unsupported
codes and malformed changes with `400 bad-message`.

- Set `language` to save a choice on all devices or send `null` to clear it.
  Read the choice at sign-in and when refreshing the account.
- A separate `deviceLanguage` update records only the resolved system language.
  Send it with a choice, or by itself with the account id when Automatic learns
  of a different device language. Omitted fields are preserved, including across
  concurrent requests. A failed device update must never block play.
- Outbound sign-in and recovery mail, pitch arrivals and turn notifications
  use the recipient's explicit language, then the last reported device language,
  then English. A sign-in request may carry `language`, the language its screen is in:
  the mail to an address with neither kept is written in it. It is not kept, and one that
  is no supported code is ignored, never refused. The device language never sets another device's interface. The response
  to a sign-in request reveals neither the account nor the chosen language.

These fields stay off public cards, pitch traffic and game records. Deleting
the account removes both. The update leaves device control and sign-in methods
alone. See `contract/api-exchanges.json` for examples under `account-language-*`.

### Signing in

`account/start` checks the address (one plain address, at most 254 characters, kept in
lower case: else `400 bad-email`) and the Cloudflare Turnstile token, server side with the secret key (the widget's site key
is public and in the web code). There is no age question (Jamie, 2026-12-11: the 13+ box went with kid mode): `over13`, which
older clients send (App Store 3.0.0), is optional and ignored. `TURNSTILE_MODE` (the pitches stack's `TurnstileMode`,
given on every apply from `"turnstileMode"` in `infra/deployment.json`, so an apply never
falls back to the template's default) is `enforce` since 2026-12-21 (Jamie's approval, after
a week of `observe`, in which the answer was logged and nothing refused: five web starts,
all `pass`, each followed by a sign-in): a browser's token that does not pass, is missing
or could not be checked is `400 turnstile`. `observe` (log the answer, refuse nothing) is
the template's default and the way back.
Turnstile is the website's alone (Jamie, 2026-12-09: "We don't need bot check for iPhone
sign in. Only web."): a request with no `Origin` header is an app's (a browser always
sends one with a POST; the apps send none), is logged as `turnstile: "app"`, and is never
refused for want of a token, in either mode; a token it carries is not checked. Leaving
out `Origin` is something a script can do too, so an app's start is held only by the
limits below (per address, per network, mail a day); the apps need no change for
`enforce`. Then
the limits ("Limits", `429 slow-down`), and the mail. The answer is the same `202 {
sent: true }` whether the address has an account or not. That holds when the day's mail for
addresses with no player is used up ("Limits"): such an address is answered `202` and gets
no mail (`outcome: "day-full"` in the log), and one with a player gets its mail. A code sent
to it earlier still works.

The mail (from the stack's sender, play@ on throwingwood.com, through its configuration
set, which does not send to an address that bounced or complained) is plain text with an
HTML twin dressed as the game's home (`signin-mail.ts`, "The park": tables and inline
styles, a dark palette for readers that ask for one, the code copying as six digits). It
fetches one thing, the site's and the same for every mail, so it tells nobody who opened
which mail: the logo, `https://throwingwood.com/mail/logo.png` (`public/mail/logo.png`);
no web font, no other picture and no tracking. With pictures blocked the logo's alt text stands in. The mail carries a link,
`https://play.throwingwood.com/signin/#t=<token>`
(`SIGNIN_ORIGIN`), and a six-digit code, both good for 15 minutes and once. The token is
32 random bytes; it is in the fragment, so it never reaches a server's log. A new
`start` for the same address replaces its login: the last mail's link and code stop
working. A mail that SES did not take is `503 unavailable`. `newsletter` is kept with the
login and acted on only once the link or the code is used, so nobody can put an address
that is not theirs on the list.

`account/link` answers the address a link will sign in to, so the page can say "Sign in
as ..." before the tap, or `404 expired`. `account/verify` takes the token, or the
address and the code. A wrong code is `400 bad-code`; the fifth wrong code ends the login
(its link too), and after that it is `404 expired`. A used, replaced or old link or
code is `404 expired`. Two tries of one login at the same moment: one signs in. The
first sign-in of an address on a client without an intent makes its account, and its answer says so: `made` is `true`
for the sign-in that made the account and `false` for every later one (Throwing Wood
2.1.2, for the clients' anonymous `account_created` count, docs/ANALYTICS.md; an added
key, so a client that does not read it is unchanged). When the box was ticked the address goes
on the Buttondown list then (a list that does not answer is logged; the sign-in still
works and the box stays off). The answer sets the session cookie.

### Finding an existing player

The web sends `intent: "existing"` on `account/start`. Omit it for the original
sign-in or sign-up behavior. Other intents are `400 bad-message`. The mail and
the start reply are identical for all addresses. The login row binds this choice
to both the code and the link, even when the link opens on another device.
An optional `intent: "existing"` on `account/verify` refuses a replacement
login with no such intent. Omitting it never overrides the stored choice.

After proof of the email, a known player gets the normal session and `made: false`.
For an unknown address, both ways of verifying spend the login and answer
`409 no-player` with a one-use `proof`. There is no cookie, player, newsletter
change or reward. The web offers BACK and CREATE PLAYER. Only the latter sends
`account/create` with the same email and that proof. It spends the proof,
claims the address and creates the account in one transaction, then follows
the regular first sign-in path, including the original newsletter choice.
A mismatch, replay, newer mail, expired login or competing address claim
requires a fresh sign-in (`404 expired`). The proof is 32 random bytes, kept
only as a digest on the login row, with the original expiry. Never put it in
a URL or save it on the device. Creation shares the network verification limit.

### The session

`__Host-tw_session=<id>.<token>` (HttpOnly, Secure, SameSite=Lax, Path=/, a Max-Age of 90
days), an opaque random token of 32 bytes beside the account's id; the table keeps only
the token's hash. A session lasts 14 days from its last use (written at most once an
hour) and never more than 90 days from its making. A call that needs one and has none
(or one that ended, or is not ours) is `401 signed-out`, and clears the cookie the call
carried; a call that carried none is told nothing about cookies, since its answer may come
after a sign-in made meanwhile. The hourly
write is conditional on the session's row still being there, so a session that a sign-out
removed while a request was reading it stays signed out. Through
the function URL the cookie comes in the event's `cookies` and goes out in the answer's
`cookies` (payload 2.0); `fromEvent` and `toResult` in `handler.ts` carry it. The local
stand-in's cookie is `tw_session` without Secure, on http://127.0.0.1.

Signed in on any number of devices (Jamie, 2026-12-19, replacing "one sign-in at a time"
of 2026-12-10): a phone's or browser's sign-in (`account/verify`) ends no other session.
Each such session is kept with `multi: true` and the account's sign-out generation (`gen`,
the `active` row's, 0 before any), and is valid while that generation stands; one of them
is in use at a time ("The device in use"). An Apple TV's session (`account/tv/poll`, kept
with `tv: true`) is apart as before: a TV's sign-in ends only an earlier TV's. Kubb:
Pitchside has its own slot the same way (Jamie, 2026-12-12): `account/verify` with `app:
"pitchside"` keeps its session with `pitchside: true`, a Pitchside sign-in ends only an
earlier Pitchside session, and the others leave it. Any other `app` is `400 bad-message`,
before anything is counted or used; leaving it out is a phone's or browser's. A single
update to the account's `active` row replaces the TV or Pitchside session key. Signing out
everywhere ends every device's notifications (`account/device`: each registers again at its
next sign-in) and any TV code already confirmed ("Signing in a TV"), and ends every session in one write: it clears the three slots and moves `gen` on
(no session made before it has the new one), then deletes the session rows (one a delete
misses expires by TTL), and forgets the device in use. A phone's or browser's session from
before 2026-12-19 (named by the `active` row's `primary`, or from before the slots) stays
valid until signed out, everywhere or on its own. Unpublished and displaced sessions are
ignored, including by the export, even if cleanup is interrupted.

`account/signout` ends this session, or with `everywhere: true` every session of the
account, and answers 204 signed in or not. Signing out the device in use lets another
device act at once.

### The device in use

Jamie, 2026-12-19: "The login on one device only needs to be changed. A player can be
logged into any number of devices, however they cannot be logged into two devices
SIMULTANEOUSLY, with tvOS being an exception to that. But I shouldn't get logged out of
other devices. I just can't be actively using more than one at a time."

One phone's or browser's session holds the account at a time: the `active` row's `use`
(its session key), `useAt` (when it last acted on a pitch, seconds) and `usePitches` (the codes of
the pitches it asked cards for, newest first, at most `usePitchesMax`, 8). Every device stays signed in; only acting is held.

- **Acts**: `account/card-token` (a card is what joins and sits on a pitch, plays a match
  as a signed-in player and sends emotes there) and `account/emotes/buy` (chips spent).
  Everything else is open to every device: reads (the account, Locker, chips, badges,
  games, score sheets, the export, the lists of pitches), the card, the newsletter, a
  favorite emote, a match claimed, watching.
- **Who acts.** An act from the session in use keeps it. Another device's act takes the
  account when nobody holds it, when the holder has signed out or its session ended, or
  when the holder has not acted on a pitch for `useIdle` (75 minutes: a card is renewed
  about hourly while a client is on a pitch, so a device playing keeps it). Otherwise it is
  `409 active-elsewhere` ("You are playing on another device. Use this one to play
  here."), and the device is still signed in.
- **USE HERE**: `account/use-here` (POST, no body; at most `usesPerAccountHour`, 60, an
  hour) makes this session the one in use whatever the holder is doing, `200 { here: true
}`. Taking the account, by USE HERE or an idle holder, starts the new holder's
  `useIdle`, so the earlier device cannot take it straight back without USE HERE.
- **Where it was playing.** `account/card-token` takes an optional `{ pitch }`, the code of
  the pitch the card is for, and `{ watch: true }` for a watcher's card. A card for a pitch
  refreshes `useAt` and puts the pitch first in `usePitches`; a card without one (renewed off a pitch) changes
  nothing. A watcher's card is refused while another device is in use and never takes the
  account (watching is a read; without a card the device watches as a guest). When the
  account moves, every pitch in the earlier device's `usePitches` is told (a tab on each
  may still be playing) (PROTOCOL.md
  section 5 "release": the pitch server's signed POST `/release`, from the client function
  with the card key, at most 2.5 seconds, never failing the call): that device's players
  there get `elsewhere` and are closed, staying away members, so a seat in a running match
  is played as any away player's is (never handed over mid-match); its observers watch on
  without the card; its cards made before the move are refused a player's join there.
  Every card carries `d`, its device mark (16 hex characters of the session key's hash;
  PROTOCOL.md section 3b), a TV's and Pitchside's too.
- **`here`.** `GET account` answers `{ account, here }`: `here` false while another phone or
  browser holds the account (a client may say so before the player tries to play).
- **Apart.** An Apple TV's and Pitchside's sessions never hold the account and are never
  refused. So is any call without `x-throwing-wood-active: 1`: the clients send it on
  their signed-in calls from web 3.2.25; the 3.2 apps send none and work as before (their
  acts never take the account and are never refused). Once the apps that send it are out,
  an app without it may be refused the same way: that is a later switch.
- The `product` line `use-taken` (`{ force }`: USE HERE or an idle holder) counts moves;
  no line names an account or a device.

### Sign-in methods

Private account responses may include `account.linked`, the additional sign-in
methods (`apple`, `steam`) in that order. Missing means email alone. Settings
shows these names only to the player. The export includes `appleLinked` and
`steamLinked` when true. Provider identifiers, digests and session proofs stay
on the server. The public card is unchanged.

Each new session records its method. Only a primary session with email proof
less than ten minutes old can link Apple or link Steam directly. Future Steam
pairing may also accept fresh proof from the Apple identity still bound to
that player. Check the action, player, session, sign-out generation and deletion
guard at commit. TV, Pitchside and Steam sessions cannot add sign-in methods.

The internal Apple operations take a server-verified issuer and subject.
Their combined digest identifies the user. A new player must also have a verified
email. Claim the email, account and both Apple rows in a single transaction.
A claimed email requires fresh verification of the existing account. Linking
does not replace the account address or affect its card, rewards or newsletter.
Each provider has one owner per identity and one identity per owner. Repeating
the same link is safe. Account deletion removes both directions for each method.

### Steam sign-in

Steam is a second sign-in for one existing Throwing Wood account. The desktop app
uses the normal email code first. After the player chooses Link Steam, send
`POST account/steam/link` with `{ account, ticket }`. The account ID must match
the current session, with email verified less than ten minutes ago. Success returns
`{ linked: true }`. Each side can have one binding. Conflicts leave both accounts
unchanged. No games or balances are copied.

On a signed-out desktop, `POST account/steam` with `{ ticket }` returns the same
primary cookie and account as email verification, with `made: false`. An unlinked
player gets `409 steam-unlinked` and should sign in by email. A Steam session cannot
link another account. Both routes are for native clients without an Origin header.

Each attempt needs a fresh hexadecimal Steamworks web API ticket for the identity
`throwingwood`. Cancel it after the response. Only the server checks the Steam app ID
and publisher key with Valve. Both come from the existing runtime secret
(`STEAM_APP_ID`, `STEAM_PUBLISHER_KEY`). Missing configuration leaves Steam disabled.
The player ID belongs to the authenticated user even on a shared copy.

The table holds a one-way ID digest under `acct#<id>/steam` and the reverse
`steam#<digest>/acct` in one transaction, and spent ticket digests for one day.
Export includes `steamLinked` when linked. Deletion removes both sides. Sign out
everywhere ends sessions on both clients. The link survives signing out.
Review the privacy disclosure before enabling Steam in production.

### Pair Steam with a phone

Only with `social.steamPair`. POST JSON to `account/steam/pair/` plus the
operation below. Replies are uncached. None issues a session or takes the
device in use. Desktop calls use no Origin or account cookie. The direct
email path above stays available independently.

| Operation | Body                                                                         | Success                                        |
| --------- | ---------------------------------------------------------------------------- | ---------------------------------------------- |
| `start`   | `{ ticket }`                                                                 | `201 { code, poll, expires, every }`           |
| `approve` | `{ code, account }` and the phone's session                                  | `200 { approved: true, expires }`              |
| `poll`    | `{ code, poll }`                                                             | `200 { waiting: true }` or `200 { name, tag }` |
| `finish`  | `{ code, poll, confirm: tag, ticket }`                                       | `200 { linked: true }`                         |
| `cancel`  | desktop `{ code, poll }` or approving player `{ code, account }` and session | `200 { cancelled: true }`                      |

1. Start with a fresh ticket as above. Already linked gives `409 steam-linked`.
   Starting again replaces this Steam user's request. Show the current Steam
   user, the code (`STEAM-` and two groups of four tag characters separated by
   a dash), and a locally drawn QR of `https://play.throwingwood.com/steam/#<code>`.
   Keep `poll` (32 random bytes, base64url) only in desktop memory. Stop after
   ten minutes (`expires` in epoch ms), cancellation or a Steam user change.
2. The browser removes the fragment immediately. Manual entry also requires
   the Steam prefix. Show the code, name and player tag, offer Switch player
   and Cancel, and warn that this Steam user can sign in again. Only send
   approval after the player compares the screens. Require the confirmed
   account ID and primary Apple or email proof under ten minutes old. The
   approval lasts only until the earlier of code or proof expiry. A code
   accepts just one approval. A new approval by this player replaces their
   previous one. Neither scan nor approval links anything.
3. Poll every `every` seconds (5), backing off on `429 slow-down`. Show the
   public player name (nullable before card setup) and tag beside the current
   Steam user. Only on Link Steam, send that tag and a new ticket for the same
   Steam user. Completion checks both reservations, expiry, proof, session,
   generation, deletion and link ownership in the transaction that consumes
   the request and creates both links. Cancel before completion to withdraw
   approval. Afterwards use Disconnect.
4. After success or a lost finish response, sign in with `account/steam` and
   another fresh ticket. Verify the returned tag against the approved one
   before displaying success. Never use a poll response as a session.

Invalid or spent requests give `409 pair-expired`. Sign in again on
`403 email-required` or `401 signed-out`. Tickets are single use across
all Steam calls. Per network per hour allow 10 starts, 60 approval or
phone cancel attempts and 1,500 desktop checks. Also limit approvals to
10 per player per hour. Keep only digests of codes and secrets. No identifying
values in telemetry. Keep the code out of query strings and paths.

The request (`steam-pair#<code digest>/request`) holds a Steam identity
digest, polling secret digest, expiry and, after approval, the public tag.
The latest request for that Steam identity (`steam#<digest>/pair`) and
latest approval for that player (`acct#<id>/steam-pair`) must both match
the secret digest. The proof stays with the player. All three rows expire.
The direct email link also invalidates both reservations.

### Sign in with Apple

These POSTs are gated independently by the server's switches in
`src/site/versions.ts`. The public flags start off. Keep the account cookie
on all calls, use JSON and keep codes, proofs and tokens out of URLs and logs.
Browser requests (with Origin) also require `appleWeb`, including the later
steps of an existing flow. Cancellation and server notifications stay open.
The native flow verifies the app audience independently. The web uses the
Apple JS popup with the exact HTTPS return URL on the play host at
`/signin/apple/`. That static page never consumes an authorization response.

1. `account/apple/challenge` takes `{ intent: "sign-in" }` when signed out, or
   `{ intent: "link", account }` after fresh email proof. The answer has
   `state`, `nonce`, `verifier`, `expires` (epoch ms), `audience` and the web's
   `redirectUri`. Send the nonce unchanged and check the returned state.
   Keep the independent verifier on this device. Never send it to Apple.
   A browser's Origin selects the web client and must stay the same. The
   native app uses the app ID. Each attempt lasts five minutes in total.
2. `account/apple/verify` takes `{ state, verifier, identityToken, code }`.
   The server checks the signed identity, exchanges the one-time code and
   checks the returned token against the same issuer, audience, subject and
   nonce. A recognized sign-in returns the usual cookie and
   `{ account, made: false }`. Refuse a switch of player or linking session.
3. An unknown sign-in gets `{ unlinked: true, canCreate }`. Offer the existing
   email flow first. To attach Apple after that sign-in, start a new link
   challenge. Only an explicitly chosen `account/apple/create` with
   `{ state, verifier }` can create the account. This requires an Apple-verified
   email and the creation switch. An address that already has a player is
   409 `email-linked`: sign in by that email, then link Apple.
   `canCreate` is false for an address that already has a player, and for a
   relay whose forwarding Apple says is off.
   The answer includes the session and `{ account, made: true }`.
4. A link gets `{ confirm: true, account }`. Confirm the player before calling
   `account/apple/link` with `{ state, verifier, account }`. Success is
   `{ linked: true }`. To abandon either flow, POST `{ state, verifier }` to
   `account/apple/cancel`. A choice expires with its challenge and works once.

The server uses Apple's [verification](https://developer.apple.com/documentation/signinwithapple/verifying-a-user)
and [token exchange](https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens)
with `APPLE_APP_ID`, `APPLE_WEB_ID`, `APPLE_REDIRECT_URI`, `APPLE_TEAM_ID`,
`APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` in the API runtime secret.
`APPLE_TOKEN_KEY` is a separate 32-byte base64url key for encrypted choices
and refresh tokens. Keep this key available for existing credentials.
Only the API needs these values. Refresh tokens live outside the profile.
Disconnect and account deletion [revoke them](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)
before cleanup. A failure leaves cleanup retryable. No token is required
when one is missing.

`account/apple/notify` takes Apple's signed
[`{ payload }`](https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts)
and returns 204, including on redelivery. Keep notifications and deletion
working while new sign-ins are off. Disabling forwarding pauses relay mail.
Revoking consent invalidates Apple sessions, approvals and credentials.
Renewing consent for the same subject can reopen that sign-in. Permanent
Apple deletion removes the link and retires its relay. The Throwing Wood
player and independent ways back in survive both events.

**A relay's hold** (`email#<digest>/forwarding`, `disabled: true`) stops sign-in
mail to it. `account/start` still answers 202. There are two kinds:

- **Ours**, `by: "disconnect"`. Disconnecting Apple revokes the consent that the
  relay came with. The next verified Apple authorization of that relay (a link,
  a sign-in or a creation) removes this hold in its own transaction. It must be
  newer than the disconnect. The hold survives deleting the account, so a player
  who disconnected, deleted and came back can create a new one.
- **Apple's**, with no `by`, from `email-disabled` or a deleted Apple Account.
  Only Apple's `email-enabled` lifts it. An
  [identity token](https://developer.apple.com/documentation/signinwithapple/authenticating-users-with-sign-in-with-apple)
  says whose address it is (`email`, `email_verified`, `is_private_email`) and has
  no claim about forwarding. A valid one is therefore no evidence that mail gets
  through, and lifting the hold on it would override the player's choice at Apple.
  A disconnect leaves an Apple hold as it is, and an `email-disabled` that comes
  after a disconnect makes the hold Apple's.

### Recovery and disconnect

Disconnecting Apple is open whenever `appleLink`, `appleSignIn` or
`accountRecovery` is on, so no stage of the rollout leaves a player linked with no
way out. It never depends on `appleWeb`. Disconnecting Steam and the recovery
address need `accountRecovery`. The proof below is the same at every stage. A
player whose only address is a relay needs a recovery address first
(`independent-email`), so open `appleCreate` only together with `accountRecovery`.

With `accountRecovery` enabled, POST `{ account, email }` to
`account/recovery/start` after fresh email or linked Apple proof. A separate
non-relay address gets a six-digit code. POST the same fields plus `code` to
`account/recovery/verify` in the same session. The code lasts ten minutes
with five tries. Only one player can claim an address. Signing in with either
address returns the same ID. The original newsletter choice stays with the
original address. Private responses can include `account.recoveryEmail`,
`account.emailDisabled` and `account.appleInactive`. Account deletion releases
the recovery address and clears outstanding challenges.

Before offering Disconnect, POST `{ account, method }` to
`account/disconnect/check`. Only show confirmation on `{ ready: true }`.
Otherwise `{ ready: false, reason }` asks for a fresh sign-in
(`email-required`) or an address independent of Apple (`independent-email`).
After confirmation POST the same fields to `account/disconnect`, which
checks the proof again.
For `apple`, sign in by an independent email first. For `steam`, use fresh
email or linked Apple proof. Disconnect invalidates that provider's sessions.
Both verification and disconnect answer `{ account }`.

### Proposed Steam pairing

Steam pairing will use a separate one-use code, phone approval with fresh
account proof and desktop confirmation with a new ticket for the same
Steam user. A scan alone never grants a session. The TV slot stays separate.

### Signing in a TV

An Apple TV has no keyboard worth typing an address on, so it signs in by a code that a
signed-in phone confirms (Throwing Wood 3.0; Jamie, 2026-12-10: "bring accounts to Apple
TV which we should do", a code on the TV confirmed from a phone). `account/tv` (no
session) answers `201 { code, poll, expires, every }`: `code` is 8 characters of the
tags' alphabet (no 0, O, 1, I, L or U), shown on the TV and in its QR code of
`https://play.throwingwood.com/tv/#<code>`; `poll` is 32 random bytes the TV keeps to
itself; `expires` is ten minutes on (epoch ms, `deviceTtl`); `every` the seconds between
polls (5). The table keeps only the code's hash and the secret's (`device#<hash>`, `pair`,
gone at `exp`).

`account/tv/confirm` `{ code }` needs the phone's session (`401 signed-out`): the
code as typed, in either case, with spaces, dashes or a `#`. A code that is not one,
has run out, or was confirmed already is `404 expired`; else the TV's code is this
account's, `200 { confirmed: true }`. The web's `/tv/` page asks first, naming the
account's card: "Sign in the Apple TV as <name>?".

`account/tv/poll` `{ code, poll }` answers `200 { waiting: true }` until the code is
confirmed, then, once, `200 { account, made: false }` with a new session's cookie, as
`account/verify` does; the code is gone after. A wrong secret, an unknown or used code is
`404 expired`, and so is one confirmed before the account signed out everywhere (`gen` on the
code's row: the sign-out generation it was confirmed in). The TV's session is like any other: 14 days from its last use, 90 at
most, ended by SIGN OUT EVERYWHERE, by the account's next TV sign-in and by deleting the
account.

### The card

`account/card` saves `{ name, king, city }`. `name` must be a player name the engine's
word lists make (`backend/pitch-server/names.ts`, the pitch server's own check over
`names-words.json`, which `check` holds to the engine: the engine is not loaded here), or,
while typed names are on, a name the player typed, judged as "Typed names" says and kept
in its clean form; a default name ("Player 1") or anything else is `400 bad-name`. `king` is the card's avatar
(Throwing Wood 2.1.2; Jamie, 2026-12-09: any of the 28): one of the 28 ids in
`public/art/manifest.json`'s `avatars[].id` (`<scene>-<piece>` with an optional `-b`, such
as `day-king` or `neon-kubb-b`; `AVATARS` in `accounts.ts`, held to the manifest by a
test), or, as a card saved before the avatars says, one of the nine scene ids alone (that
scene's king: `mars` is `mars-king`). Anything else, a URL or an upload included, is
`400 bad-king`. `city` is optional (Throwing Wood 2.1.2, the profile's "city
optional"): left out, `null` or `""` saves a card without a city, and so without a
country or a point; `account`'s `card.city` is then `null`, the card token carries
neither, and `pitches/near` signed in with no point is `400 bad-place`. A city given must
be one the city search gives: the function asks the
search again for its name and the card is refused (`400 bad-city`) unless the same city,
region, country and rounded point come back, so nothing typed reaches another player.
The search not answering is `503 unavailable`. Change it as often as you like (within the
limits).

`places` is the city search: Open-Meteo's geocoding in production (no key), at most 8
cities, rounded; a search shorter than 2 or longer than 60 characters is `{ places: [] }`.
The tests and the stand-in search a fixed list (`FAKE_PLACES`).

### The card token

`account/card-token` (signed in, with a card) answers `200 { "card": "<token>",
"expires": <epoch ms> }`: the account's card signed for the pitch server, good for an
hour (`CARD.ttl`), which a client sends on its revision 3 `join` (PROTOCOL.md section
3b). The token is `tw1.<payload>.<mac>`: the payload is the JSON
`{ "v": 1, "acct": "<account id>", "name", "king", "country", "city": { "name",
"region" }, "iat", "exp" }` (times in seconds; `country` is the city's, and a card
without a city carries neither `country` nor `city`) in base64url
without padding, and the mac is HMAC-SHA256 of the text `tw1.<payload>` under the card
key, base64url without padding (`backend/pitch-server/card.ts`, shared by both sides).
The pitch shows others the name, king and country, and names the account only in its
signed pushes back here. No card saved yet is `409 no-card`; signed out `401
signed-out`; no card key (`CARD_KEY_ARN` unset, or it could not be read) `503
unavailable`. Each call makes a new token; a client keeps one until it has under five
minutes left. A card changed with `account/card` reaches the pitch with the next token.
With badges on ("Badges") the payload also carries `adorn` (the king's adornment step, 0
to 3) and `b`, the badges with a count: `{ "<badge id>": [count, level] }`, level 0 for
none to 3 for Pro, at most 40 (`CARD.badgesMax`). From pitch server 37 a card made for a call from a TestFlight app
(`x-throwing-wood-channel: testflight` and no `Origin`, as the Tester badge reads it)
carries `ch: "testflight"`; the pitch never shows it, and says in its `keep` push which
seats played from one (`beta`) for the beta bonus ("Chips"). A token is at most 1600 characters
(`CARD.maxChars`, raised from 1024 for these: the pitch server must take the larger cards
before the api's `Badges` is turned on). The pitch shows others `adorn` and `badges`
beside the name, king and country; a 2.0 app never reads either.
From Throwing Wood 3.0 the payload may also carry `p`: the names of the pitches the
player plays on most (their games there, then their last game), at most three
(`CARD.pitchesMax`), names only, never a code. Only Open and Open, nearby pitches are
named: an Invite only pitch is a private group's, and its name does not travel on a card.
A Quick Pitch, a faded one and a code with no record are never named. A player with none
gets a card without `p`. The pitch checks each name as it checks a pitch's own name and
shows the others `pitches` (PROTOCOL.md section 3b); a client reads a card without it as
before.
With emotes (Throwing Wood 3.0, "Emotes": wherever chips are) the payload also carries
`e`, the emotes the player owns, the free eight included, as a bit set over the catalog's
numbers: emote `n` is bit `n - 1`, byte `floor((n - 1) / 8)`, bit `(n - 1) % 8` with the
least significant bit first (emote 1 is byte 0's `0x01`, emote 9 byte 1's `0x01`), as many
bytes as the highest emote owned needs and at most 64, base64url without padding (a reader
takes a byte past the end as zero). It is the pitch server's `emoteBits` and `ownsEmote`
(`backend/pitch-server/card.ts`) byte for byte. The pitch lets the free eight through
whatever `e` says; the api sets their bits anyway. The free eight alone are `_QAAAAQ`; all 72 are 12 characters. `signCard`
keeps only the fields it knows, so the api adds `e` to its payload and signs it again with
the same key (`withCardBits` in `backend/api/emotes.ts`). After a purchase the client
asks for a new token.

From the game modes on ("Modes") the payload carries `m`, the modes the account may play
(`["baseball"]`), left off when it has none. The pitch never shows it.

### The newsletter, your data, leaving

`account/newsletter` `{ on: true | false }` adds the address to the Throwing Wood list on
Buttondown or marks it unsubscribed there, then answers the account; a list that does not
answer is `503 unavailable` and changes nothing. `account/export` and `DELETE account` are for
the player's own phone or browser: a TV's session and Pitchside's are answered `403
other-device`, and stay signed in. `account/export` is everything kept
about the account (the account and its sessions' times, never a hash), as a download.
`DELETE account` deletes every row of the account, its address row and any login in
flight, ends every session, and asks Buttondown to remove the address when this account
put it on the list (an address signed up on the website's own form stays, even when the
account later ticked the box: a subscribe that finds the address there already is not the
account's). A Buttondown
that does not answer is logged; the account is deleted anyway. It also deletes the
account's one-device recordings from the games bucket: every key a `device`
log row or a game mode's match from Home names as `record` ("Your games", "Modes"), and nothing else, before any row of the account
goes. The bucket is versioned, so each leaves a delete marker and its old version expires
30 days later (docs/PITCH-SERVER.md, `NoncurrentVersionsExpire`): a recording is gone from use at once and from the bucket within
30 days. A recording that cannot be deleted stops the deletion there (`500`; the log's
`error` line `account recordings`) with every row still in place, so the retry below asks
again; a key already gone deletes as nothing. Not found this way, and so kept: a signed-in
match sent before web 3.0.22 (2026-12-12; its log row has no `record`), one whose log row
was never written (`games log` failed, or the match came in after the deletion began),
and a guest's. Pitch matches (`games/pitch/`,
`replays/`), shared matches and reports stay, and can contain the names used during play.
Deletion first closes a one-way hash of the random account ID. This marker keeps
late game deliveries from recreating account rows. The original session can retry
an interrupted deletion until the last transaction removes the session and address.
If the session is lost, the next verified email sign-in completes that deletion
before creating a new account.

### Limits

In the accounts table, like the day's caps (`limit#<what>#<hash>`, a counter an hour or
a day, gone a little after its window). A limit reached is `429 slow-down`. A counter
that cannot be written lets the request in.

| Limit (`ACCOUNT_LIMITS`)                                                                             | Value        |
| ---------------------------------------------------------------------------------------------------- | ------------ |
| sign-in mails to one address                                                                         | 5 an hour    |
| sign-in mails asked for from one network                                                             | 20 an hour   |
| sign-in and recovery mails asked for from one wider network (an IPv6 address's /48)                  | 200 a day    |
| sign-in mails, every address together                                                                | 2000 a day   |
| of them, to addresses with no player: the rest is kept for players                                   | 1500 a day   |
| links and codes tried from one network (`link`, `verify`, and Apple's `verify`, `create` and `link`) | 60 an hour   |
| Apple challenges asked for from one network                                                          | 600 an hour  |
| Apple challenges cancelled from one network                                                          | 600 an hour  |
| city searches from one network                                                                       | 120 an hour  |
| language updates to one account                                                                      | 60 an hour   |
| card and newsletter changes to one account                                                           | 60 an hour   |
| typed names new to one account's card ("Typed names")                                                | 5 a day      |
| typed names one account has Claude Haiku judge                                                       | 20 a day     |
| card tokens made for one account                                                                     | 120 an hour  |
| TV codes asked for from one network (`account/tv`)                                                   | 10 an hour   |
| TV codes one account confirms or tries                                                               | 10 an hour   |
| TV polls from one network                                                                            | 1500 an hour |
| score sheets one account asks for (`account/sheet`)                                                  | 120 an hour  |
| `account/home` reads one account makes                                                               | 240 an hour  |
| one match one account asks for (`account/games/match`)                                               | 240 an hour  |
| gift news one account reads or marks seen (`account/news`)                                           | 120 an hour  |
| wrong codes a login takes                                                                            | 5            |

The apps ask for an Apple challenge whenever the sign-in card opens, so a challenge and
its cancel have limits of their own: one venue's network cannot use up the tries that
email codes need by opening the card.

A network is the device's IPv4 address's /24 or IPv6 address's /64, kept only as a hash
(for what is counted over a day, an IPv6 address's /48: `wideNetworkOf`).
The device's address is CloudFront's `CloudFront-Viewer-Address` when the origin request
policy passes it, else the last `X-Forwarded-For` entry that is not CloudFront's own (the
entries before it are the viewer's to write and are not believed): `viewerIp` in
`handler.ts`. A code's try is counted before the code is looked at, so codes sent
together share the five. With five tries a login and five logins an address an hour, a
code is guessed at most 25 times an hour in a million.

### The keys

The Turnstile secret key, the Buttondown key and the Anthropic key (`ANTHROPIC_API_KEY`,
"Typed names") are in the Secrets Manager secret
`throwing-wood/api-runtime` (made and filled by hand, never by the stack and never read by
a session: `RUNTIME_SECRET`), read when first needed and cached five minutes like the
push secret; a value is never logged. Its push keys are read by the push function alone,
for Watch a pitch ("Watch a pitch"): Apple's (`APNS_KEY_P8`, `APNS_KEY_ID`), Android's
(`FCM_SERVICE_ACCOUNT`, the service account's JSON as an object) and the browsers' VAPID
pair (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, base64url as `npx web-push
generate-vapid-keys` writes them; the client function reads the public half too, for
`account/device/web-key`). A key not there turns that platform off and nothing else.

## Modes

Every player has every game mode in a 4.x client. In code, on the wire and in storage
a mode is a **`variant`** (`mode` was taken: a pitch's is invite, open or nearby). The ids
are `VARIANTS` in `backend/pitch-server/variants.ts`: `baseball`, `power`, `speed`. Kubb is the
absence of the key: a client that names no mode is answered byte for byte as before.

**Availability.** `GET /modes` needs no session and returns only the public policy.
For example, `{"engine":"4.1","public":["baseball","power","speed"],"disabled":[],"beta":["power"]}`.
A 4.x client offers every mode it carries, to guests and signed-in players, online and
offline, from the first start. It takes away only the modes the last good answer lists as
`disabled`, which it keeps on the device and asks for again when back online. No answer, an
error or a server without this call hides nothing. It never reads an account's `modes` or
`modesEnded` to decide what to offer: those are for clients from before 4.0.
The Preview label (`beta` in this answer) describes Power's rules and balance, independent of access.

Clients on 4.1 send `x-throwing-wood-modes: 4.1` on sign-in and account calls, including
card requests. The service then answers with every public mode, whatever
the account's flag says, on `account` and in the card. Clients that send no header (web 3.x,
the 3.2 and 3.3 apps) see only the account's own flag, as before 4.0. Mode results use the
recorded engine.
A disabled mode is paused for everybody. Keep it in the public list when pausing it. The
pause timestamp in `backend/pitch-server/mode-policy.ts`
lets earlier matches finish under the same limits as a revoked flag. Publish the same
policy to both services: the api makes no pitch of a paused mode and the pitch starts nothing
in one.

**The flag.** For clients from before 4.0, until it is retired. An account that may play modes has them in every `account` answer,
`modes: ["baseball", "power"]`, with `turnNotices` ("Your turn" below); the key is absent for one with none, and so for every
account without access. Its card token carries the same list as `m` ("The card token"),
which a pitch server from before 71 read. The flag has no say in who makes a mode's pitch or
plays on one: since web 4.0.2 anybody may (Jamie, 2026-12-25: "Once live everyone should
engage with them the same."). No call of the api sets it: the operator
does, with the workstream's `./tw modes` (`backend/api/modes-flag.ts`: `grantModes`,
`revokeModes`, `listModes`). Which players hold it is in the table alone.

**A mode taken away.** A match that began before may finish, and is kept, checked, paid and
counted as any other. The flag's row keeps the time (`ended`) until the mode is given again,
and the `account` answer lists such modes as `modesEnded` (absent for none, `turnNotices` with
it): for a page to let its player back into a running match, never to offer the mode. The card's
`m` leaves them out. A match from Home is
taken when it began before that time, for 7 days after it; "Your turn" goes on for a match that
began before; and `account/chips` asks again for those modes' checks too. Everything else
answers as for an account that never had the mode.

**Engines on trial.** An account given an engine that is on trial (docs/ENGINES.md "An engine on
trial") has it in every `account` answer, `engines: ["4.4"]`, newest first; the key is absent for
one with none. The web offers it in Settings for games against bots, which are then not sent here.
No call of the api sets it: the operator does, with the workstream's `./tw engines`
(`backend/api/engines-flag.ts`). Who was given one is in the table alone.

**Pitches.** `POST pitches` with `variant: "<id>"` makes a mode's pitch, as a pitch of Kubb is
made ("The pitch record"): with a session a lasting one of the account's, Invite only (`mode`
absent or `invite`, else `400 bad-mode`), with a `name` and `pin` as any other; with `quick:
true` and no session a **Quick Pitch**, on the terms of Kubb's: no owner, name, place or PIN,
Invite only, on no list, in the same 120 an hour from one network, and over 24 hours after the
last person leaves. `{ "quick": true, "variant": "baseball" }` is a whole request.

`scene` is one of the mode's own, or left
out for its first; a scene belongs to one mode, so any other is `400 bad-scene`, a mode's on a
pitch of Kubb too (`MODES` in `variants.ts` lists them: `ballpark`; `forge`; `speedway`). It
cannot be changed by `scene` later (`409 fixed`). `game` names one of the mode's games where it has several
(`speed`: `kingrace`, `many`), else `400 bad-game`. The host picks another on the pitch ("What a pitch plays"). `400
bad-variant` for an id that is not one, `403 variant` for a paused mode. Its
record and every answer that shows it carry `variant`, and `game` when it was named. Making one earns nothing and is no `pitch-make` line. (An api from before web 4.0.2 answers
`quick` with a `variant` `400 bad-variant`.)

A client that says nothing about modes never learns of one. A mode's pitch is on no list,
map, profile or card, and the calls that take a code or a tag answer for it as for one
that names nothing, unless the request's query names it: `?variant=<id>`, or
`?variant=any` for a client that knows every mode and has only the code.

| Call                                                              | Without `variant`           | With it                                      |
| ----------------------------------------------------------------- | --------------------------- | -------------------------------------------- |
| `GET pitch/<code>`, its `players`, `scene`, `place`, `open-again` | `404 no-pitch` (`no-place`) | the pitch, `variant` on it                   |
| `GET tag/<TAG>` of a mode's pitch                                 | `404 no-tag`                | its card, `variant` on it, never its code    |
| `GET account/pitches`, `pitches/list`, `pitches/near`             | those where Kubb is played  | those where that mode is; `any`: all of them |
| `PUT account/watch/<code>`                                        | `403 variant`               | followed as any pitch                        |

**On the pitch.** The pitch server reads `variant` on the record and takes only a join that
names it, from a guest or an account, keeps a match for a week, lets an account take its
seat up from any device, and puts `variant` in the `body` of every push of that pitch
(PROTOCOL.md section 4e).

**What a pitch plays.** A pitch is where people play; the mode is what they play there. A
client that has every mode makes one with `any: true` in `POST pitches`: `mode` is `invite`,
`open` or `nearby` as on any pitch, no `scene` need be named, and a `variant`, `game` or
`scene` that is only says what is played there first. It earns what making a pitch earns.

The host picks what is played on the pitch itself, between games (PROTOCOL.md section 4f), and
the pitch server's `game` push writes it on the record: `variant`, `game`, `scene` and
`picked`, when. A pick with no scene takes the mode's first (`day` for Kubb). The newest pick stands. The record, the lists and the profile then say the
pitch's `variant` and `game`, to a client that names modes; to one that does not, a pitch
where a mode is played is not there, and is again once Kubb is.

A record read with `variant` in the query has `modes`, how many games of each were played
there, the most first: `{ "kubb": 12, "speed": 5 }`; absent before the first. A mode's players
count among the pitch's regulars and `players` as Kubb's do. Kubb's badges and cards still
count Kubb alone.

**Its matches.** A mode's pushes say `variant`, and its matches are kept apart from Kubb's:
the replay and the result as any other's, for a year (an unfinished one's state 30 days),
and a row for each player's account. A guest's seat has no row, is paid nothing and counts for
no badge; the account it plays has its own as against anybody, with the guest's name of the match and
no tag in `vs`. They are on no `account/games` page, game log, list of
friends or regulars, have no tag, no claim and no product line, and count toward no badge.
Their chips are their mode's own ("Chips and facts" below). The pitch counts its own games and takes the
time of the last, so it does not fade while it is played. Emotes sent on it count as on any
pitch. A mode's match played on one device is sent to `game` ("Games from Home" below), and one
sent to `share` is refused `why: "engine"`.

`GET account/games?variant=<id>` is the account's matches of that mode, on every device, by
when they started, newest first, 20 a page:

```json
{
  "games": [
    {
      "variant": "baseball",
      "game": null,
      "n": 2,
      "started": 1797962400000,
      "at": 1798048800000,
      "over": false,
      "side": "A",
      "turn": "B",
      "won": null,
      "how": null,
      "actions": 41,
      "chips": null,
      "badges": null,
      "checked": null,
      "id": null,
      "pitch": {
        "tag": "#K7QM3RXT",
        "name": null,
        "scene": "ballpark",
        "code": "…",
        "faded": false
      },
      "with": [],
      "vs": [
        {
          "name": "Brave Birch",
          "king": "snow",
          "tag": "#…",
          "bot": null,
          "gone": false
        }
      ]
    }
  ],
  "next": null
}
```

`over` false is a match still being played: `at` is its last throw, `turn` the side to throw
act next as its last snapshot says (PROTOCOL.md section 4e "Your turn"; null when it is
nobody's in particular). Over, `won` and
`how` are the match's own (`save.game.winner`, `how`), as its players' devices ended it, and
`chips` what it paid this account: null until it has been checked, 0 for nothing. `badges` the
mode badge levels it brought (`[{ id, level }]`), null until they have been counted, a moment after its chips. `checked` is
null until then, true when it played again the same and false when it did not. `id` is a match
from Home's ("Games from Home"), null for a pitch's. `time` is a race's: this account's own finish in
milliseconds as the check played it, absent until then and for a racer who did not finish. `game` is the one of the mode's games it was, from its options,
null for the first. `options` is what its players picked of the mode's options (`{ "innings": 9 }`), absent when
that was nothing: the names and values are the engine's (`modes`), and a client says only those its engine offers. A match that ended with no result (its pitch went on to another, or
nobody has thrown for 14 days, or for 48 hours on a Quick Pitch, which ends 24 hours after everyone has left) is left out, so a page may hold fewer than 20. A pitch with
no match yet is in `account/pitches?variant=<id>`, which also lists the ones the account has
played on. `replay?pitch=<code>&n=<n>&variant=<id>` (or `any`) gives the replay, with
`variant` in the answer and each line of `games`; without `variant` it answers as for a pitch
with nothing kept. Past the replay window its `result` still says how it ended. The link's preview page (`backend/pages`) names a mode's pitch by its mode
("Power Kubb (Preview)") and who made it, and nothing of its match. The export lists them as `modeGames`, absent when there are none.

**A game in lanes** (Kubb 99, `game: "many"`; PROTOCOL.md section 4e). One to twelve people play
at once, computers in the other lanes, and everything kept by side is kept by lane, `A` to `L`: the
row's `side`, the export's `seats`, the check's `seats`. `vs` is everybody else, the accounts, then
the guests, then the computers. `won` is the first place. It pays by Speed Kubb's numbers and day
limit: with somebody else in it, it is a game against people for each of them, whatever computers
filled the rest (their `facts` have no `vsBot`); alone, it is one against the computers, as at
Home. A player put out for being away has `resigned: true`, and earns nothing.

**Chips and facts.** A whole match of a mode is verified as Kubb's is ("Verified results"),
played again by the reel function on the modes' engine (`vendor/engine-modes`, packaged
beside the others and in no list of Kubb's engines, `REEL_ENGINES` among them) with the
engine's `modeFacts`. It answers `{ ok: true, engine, mode: { variant, engine, rev, seats: { A, B } } }`,
each side's seat as the mode's own rules say it. Then, once and in one write per account, the
match's row takes `checked: true`, its side's `facts`, the `rev` and `engine` that gave them,
and what it `paid`. A racer who won by the king takes one more fact, `rivalDown`: how many kubbs the
nearest rival still racing had down. In a race of two, the row of the racer who stayed says
`rivalResigned: true` when the other resigned, for the two badges that count finished games across the
modes ("Game night", "Best of friends"): a resigned game counts for neither. When the seats say nobody won (`how: "too-close"`), so does each
player's line: `won: null` and that `how`, whatever the last snapshot had. Then the account's mode badges are counted ("Mode badges" below). A match that does not play again the same gets `checked: false`,
pays nothing, and its winner is no longer said in `replay`'s `games`. One the reel function
cannot play (it has no such engine, or not that revision of the mode yet) gets no verdict, and is
asked for again ("Asked again" below). One played under an earlier `rev` than the engine's can never be
checked: its line says `old: true` with `checked` null and `chips` 0, it keeps the result its
players' devices gave, and it is not asked about again (a match from Home the same). A game that
counts its own rules (the engine's `modes`: `games[].rules`, kept in the match's
`variantOptions.rules`) is held the same way: a lower number is old, a higher one asks again.
A mode's match with a turn limit (`maxTurns`) is refused (`step: "options"`). No verdict
either on a race whose times the engine has not held to the pitch
server's stamps (`modeFacts` is given each action's `ts` and the match's `started`, and says
`stamped`): it is asked for again. A racer with a throw whose
message came more than 2 s after it has `ownClock: true` on their seat ("Games from Home"); one
later than 20 s refuses the match (`step: "stamps"`). A `leave` is held to neither: a racer away too long is
put out at their own last time, long after it (the pitch server's PROTOCOL.md, "Away in a race"). Until a verdict its result is shown as its players' devices
ended it.

**A race too close to call.** A race between people is judged by each racer's own times, and again
by when their last throw reached the pitch. When the two do not give the same winner, the line's delay
decided it and nobody wins: every seat's facts say `result: "tied"`, `how: "too-close"` and
`ownClock: true`, it pays `played` alone, and none of its times is a best. The computer's lanes have
no line, so a race of one person is never too close.

**Asked again.** A finished match with no verdict is asked for again when its account next reads
`account/games?variant=<id>` (the matches on that page) or `account/chips` (the newest 20 of each
mode it has, or of the `variant` asked for), a match from Home and a pitch's alike. The first time is ten minutes after it
ended, then an hour after that ask, two, four and so on to once a day; at most five in
one read and 20 an hour for an account. The row keeps `asked` and `asks`. The answer does not wait
for the verdict: it is on the row the next time.

Each mode pays by its own entry in `backend/api/mode-chips.json`: `played`, `win` by opponent
(from the facts' `vsBot`, a person without it), the run of wins, and `perDay`, how many of
its games pay in the player's day, or null for no limit. The arithmetic is Kubb's
("Chips"), without its baseline kubbs and beta bonus. A tie (`result` "tied", a dead heat) pays `played` and
leaves the run as it was. A side that resigned
earns nothing; a win by a resignation (the facts' `how` is "resigned", or every other seat's
`resigned` is true, as in a race) in fewer than `resign.minActions` actions pays
`played` alone; an account in seats on both sides is paid nothing. The day's count and the
run of wins are the mode's own (`mode-chips#<variant>`): no mode uses up another's day, nor
Kubb's. **A game with its own entry** (the mode's `games`; Kubb 99, `many`, since web 4.0.38) pays by
that one, with a day and a run of its own (`mode-chips#<variant>#<game>`). Kubb 99 pays by place too: `ahead`
for each player finished ahead of (the facts' `place` of `lanes`), by the opponent as a win is, listed in the
payment's `parts.standing`. The two level at the top of a dead heat are both paid as second; nobody is
paid for a place in a game of fewer than `resign.minActions` actions. The mode's `today` counts the days of all
its games together. All pay into the one `balance`, so `account/chips` shows it there, and its
`today`, `streak` and `recent` stay Kubb's alone.

`GET account/chips?variant=any` is that same answer with every mode's beside it, for an account
with no mode too:

- `modes`: `[{ variant, today: { paid, of, until }, streak }]`, one for each mode the account has.
- `payments`: the newest 20 payments of Kubb and the modes together, newest first. Kubb's are as
  in `recent`. A mode's is `{ at, kind: "match", variant, game?, amount, parts, opponent, won,
standing: null, pitch?, n? }`: `at` is when the match ended (a match from Home, when it was
  sent), `game` which of a mode's games, `opponent` as Kubb's, and a tie is `won: false`. They are
  read from the newest 20 matches of each mode by when each began, those of a mode since taken
  away too.

`GET account/chips?variant=<id>` (`403 variant` for an account without the mode) is
`{ variant, balance, today: { paid, of, until }, streak, zone }`: that mode's day, `of` null
for no limit. What each match paid is on its line in `account/games?variant=<id>`.

**Games from Home.** A mode's finished match against the computer on one device goes to `game`
as Kubb's does, with the session's cookie and `forAccount`: `g.mode` `solo`, `start`,
`actions`, and `hashes` and `final` when there is room. There is no field for the mode: it and
its revision are the start's own options (`opts.variant`, `opts.variantRev`). The answer is
`{ "ok": true, "id": "<32 hex>" }`, with no `tag` and no `reward`.

- **Refused for good:** `403 variant` signed out or for an account without the mode,
  `409 account-changed`, `400 bad-message` for anything but one side of people against one the
  computer plays, and `400 too-big`.
  `429 too-many`, `500 failed` and `503 unavailable` may be sent again.
- **Once.** `id` is the match's own, from what was played ("Badges", "A device match"), so the
  same match sent again, with or without `final`, answers the same `id` and is not kept or paid
  again (one kept before 2026-12-23 answers the id it had). While
  it has no verdict, sending it again asks for the check again, ten minutes or more after the
  last ask ("Asked again"); a send whose ask failed (`503`) may be sent again at once. A game is paid for once
  whoever sends it: the first account whose check comes back is paid, in the write that marks
  the recording paid (`first#game#<id>`), so a send or a check that failed marks nothing.
  Another row for it, on any account, is `checked: true` with `chips` 0, and counts for nothing.
- **In the list.** Its line in `account/games?variant=<id>` is there at once: the same `id`, `pitch`
  and `n` null, `over` true, `started` from the start's own date, `at` when it was sent, and the
  computer in `vs` by its level. `won` and `how` are what `final` said until the check, and the
  check's after it.
- **The check.** The push function's `deviceCheck` job plays it again from its start and its
  actions alone (`{ verify, home: true }` to the reel function, or in sections when it came
  with `positions`): the names, every throw the
  computer made, the bounds of every throw a person made and who may resign are held, and a
  match that is not over is refused. Of `hashes` only the last has to agree. Then it is paid
  as a pitch's match is, by the mode's own entry and day. The seats that were played have to be
  the start's: people on the account's side, the computer on the other. A match with more than
  two lanes (`opts.variantOptions.players`) is one person's lane among the computer's: every other
  lane has to be one the engine says it played (the facts' `cpu`), and from an engine that does not
  say it gets no verdict (`step: "seats"`). `side` is the person's lane, and `vs` every computer.
  Refused, it is `checked: false`,
  pays nothing and has no winner. Its `final` is never paid from.
- **A race** is checked and paid the same way, by its mode's own entry and the one day its
  races on a pitch count in. Its times have only the device's own clock behind them, where a
  pitch's are held to the server's stamps, so each seat's kept `facts` carry `ownClock: true`:
  a time from such a race never counts for a record, a best-time badge or anything another
  player sees. On a pitch only a racer whose throws came late has it (below).

Nothing of Kubb's is written for one: no badges, tag, log row, friend or `product` line.

A race, from Home or on a pitch, is closed only once every computer lane is done: a `close`
before a computer's throw that was due by the time the race was decided does not replay
(`step: "close"`). A throw due after that is not waited for.

**Your turn.** When a mode's match waits on a player who has been off the pitch for a
minute, the pitch server sends a `turn` push ("Pushes") and each account of that side is told
once for that turn: "It’s your turn on Driftwood Cove. Tap to play." It goes to the account's
browsers and native apps registered with `modeTurns: true` on `PUT /account/device`.
Omit the field on older builds to clear the capability when registering again.
The web push service keeps the message for a day (`turnTtl`). Its
payload is Watch a pitch's, `{ title, body, pitch }`, so a tap opens the pitch. Nothing goes to an
account without the mode (unless the match began before it was taken away), or when anybody has played since the push was made (`head`, the last action it knew of). `PUT account/turn-notices`
`{ on: false }` turns them off for the account (its `turn-notices` row; every device),
`{ on: true }` on again; `turnNotices` in the `account` answer, beside `modes` and absent
without it, says which. A match on an engine before 4.1 tells an account by its flag alone. They are on until turned off, and a browser gets them once it has
registered as for Watch a pitch.

On this machine every mode is public, as in `mode-policy.ts`; `KUBB_DEV_PUBLIC_MODES` names
fewer and `KUBB_DEV_DISABLED_MODES` pauses some. `KUBB_DEV_MODES=baseball,power npm run dev` flags every account for those
modes for a client before 4.0, and the local pitch server reads a mode pitch's record as the Worker does.

A Kubb pitch is answered the same whatever `variant` says. The account's own rows are
`mode-made#<code>` and `mode-played#<code>`, apart from `made#` and `played#`, so badges,
profiles and cards, which count those, cannot meet a mode's pitch. The export lists the
ones it made as `modePlaces`, absent when there are none.

**Mode badges.** The modes' badges are a list of their own, apart from Kubb's: never in
`/badges.json` or an engine's list, on a card or another player's page, or in
`account/badges`' own answer, and they pay no chips and count for nothing of Kubb's (the
king's band, levels, ranks, streaks, seasons). The list, its words, what each badge counts
and every level are `src/badges/mode-badges.json`; the counting is `backend/api/mode-badges.ts`.

- **`GET account/badges?variant=any`** (or one mode's id): `200 { "groups": [{ id, name,
variant?, game? }], "badges": [{ id, group, name, words, levels, icon, count, level, earned,
best?, unit? }], "levels" }`: the groups of the modes the account has, and `across`, which
  every one of them gets. `icon` is a path with `{level}` and `{size}` (64, 128, 256, 512) to
  fill in, `count` null for one not begun, `earned` when each level came (seconds). `best:
true` is the fewest of something (`unit`, its word for one and for many): its levels go
  down. `403 variant` for an account without the mode; without `variant` the call answers as it always has.
- **Counted** from the `facts` on the account's `mode-game#` rows: never one refused, settled
  as `old`, won by nobody, played against itself, or sent by a second account (it has no
  facts). The badges across the modes also read Kubb's checked matches (`match#`), Kubb
  being one mode of the four, and Speed's games together another. A fact an engine does not
  give counts nothing. A count is worked out from all of them each time, never added to, so a
  game counts once however often it is sent and a check that runs twice changes nothing. A
  level is never taken away. "One day" is the player's own (the `chips` row's `tz`).
- **Whose.** An account sees the groups of the modes it has now, and `across` with any one of
  them; nothing names a mode it does not have, though `across` counts up to four. A mode
  taken away keeps its rows, counts and dates, so its badges are as they were if it comes back.
- **Live or waiting.** Only a badge marked `live` in the list is counted, told or exported; a
  group with none is not named. A badge goes live there, by data alone, once it can really be
  earned, and the games already kept count for it from the first count after that.
- **When:** after a game's check, whose row takes the levels it brought (`badges`): those whose
  place in the games' order is its own, and any new with this count whose place is a game that
  has its `badges` already, as when an older game is checked last. Two counts at one moment
  never leave the lower one: the one that finds the row changed counts again. And when
  the list is read, which is when a match of Kubb's counts. Badges that cannot be
  counted never hold up the check or its chips: it is tried three times, then
  an `error` line `mode badges` says so, the game's line keeps `badges` null, and the
  account's counts come right the next time they are worked out.
- **Games from before the badges** have kept their facts since December 21, 2026, and count
  when the list is read. Only Photo finish needs more, `rivalDown` on races checked before
  it was kept, which the tool alone fills in:
  `node tools/mode-badges-backfill.mjs` says what it would change, and `--write` does it. It
  is safe to run again.
- `account/export` carries them as `modeBadges`, absent when there are none.
- **They pay no chips for now** (`pays` is false in the list, and nothing reads it yet).
  Every level keeps when it came (`earned`, seconds, on its `mode-badge#` row), so levels
  reached before can be paid if that changes. How it is to work, not built:
  - `payBadges` (chips.ts) reads the account's `mode-badge#` rows beside its `badge#` rows
    when `pays` is true, and takes each level up to the row's `level` that is not in the
    `chips` row's `badges` list under `mode.<badge>.<level>`.
  - The payment, its ledger rows and those keys go in the one conditional write a Kubb badge
    level is paid by, on the `chips` row's `rev`. So an account is paid once for a level
    however often it runs, when two runs meet, and when a write is tried again. A level is
    never taken away, so a key never has to come off the list.
  - It pays as `account/chips` is read, and a tool can run it for every flagged account with
    a dry run first. The amount is Kubb's for the level unless the list gives its own.

## Badges

Throwing Wood 2.1's badges (the plan's "Badges"; Jamie, 2026-12-08), built dark behind
the pitches stack's `Badges` parameter (`BADGES=on` on the api and reel functions, off by
default) and the site's `social.badges` switch (docs/VERSIONS.md). Off, `account/badges`
and `account/claim` answer `503 badges-off`, cards carry no badges and nothing below is
written. The rules are the engine's (its docs/BADGES.md): the api keeps facts and levels,
the engine says what they are worth.

- **The jobs.** The api carries no engine. It asks the reel function, which carries every
  engine, with `{ badges: job }` (synchronous, the share checker's key and its way of
  waiting: `backend/reels/badges.ts`). A `facts` job runs the engine's `badges.facts`
  over a kept replay or a device game and answers each seat's record; a `count` job runs
  `badges.count` on the newest engine with badges over an account's kept records and
  answers its badges, levels and adornment step. A `count` job lists each account's kept
  records in the order they were kept (each row's `at`, oldest first; rows kept in the
  same millisecond in their sort key's order), never the table's sort-key order: the
  engine counts in the list's order, and since engine 2.1.2 a streak (`winStreak`, most
  wins in a row) depends on it. Only engines 2.1 and later have badges;
  a match on an older engine is skipped, earning nothing, and a Kid match (a 2.0 app's,
  on 1.13) earns nothing either.
- **A pitch's match.** Once a kept match's result is verified ("Verified results"), each
  seat its `keep` push named an account for (`accounts`) keeps its record
  (`acct#<id>` / `match#<code>#<made>#<n>`), and those accounts are counted again. The
  seats' records also wait on the pitch eight days (`facts#<made>#<n>`, the member ids
  taken out) for a guest's claim.
- **A device match.** A signed-in `game` ("game") keeps the person's seat as
  `match#device#<id>`, the engine run with `where: "device"`: such a match earns
  Throws and Matches only. `<id>` comes from what was played (`game-id.ts`): 32 hex
  of a SHA-256 (a null field counts as absent) of the start's seed, its game mode and game, and the computer's first throw
  (not a race's), never the names, the date, the engine's patch or a field no engine reads.
  So the same match sent twice is kept, and earns, once. It is paid to one account: the
  mark `first#game#<id>` is written with the row and given up if the match is taken back,
  and the same match from another account answers `{ "ok": true }` alone and keeps nothing
  (`played` in the log). A pitch's match is each of its players' own and has no such mark.
  Until 2026-12-23 `<id>` was of the engine, the start and the actions as sent: a match
  kept then is still found under it.
  Without `final` (below), the `game` call answers only after the `facts` job, then the
  `count` job: the match played again on the reel function is about 85 ms an action
  (measured 2026-12-18: 31 actions 1.8 s, 102 actions 4.8 s, 158 actions 13.7 s; the
  checks, `checkCpu` and `checkThrows`, are about a twentieth of it, the engine's creation
  0.1 s, a cold start 0.15 s), and `count` about 0.15 s. The device's `reward` and its end
  card's badge row wait for that answer. A match whose replay outlasts the request (the
  site api's 30 seconds, near 350 actions) is not kept: each send of it waits as long
  again.
- **Paid at once, checked after** (Jamie, 2026-12-18: "Go ahead with the fast-pay,
  background-check approach"). Playing a device match again from its start takes about 85
  ms an action, as above, and the end card waited on it. A `game` that carries `final`
  (its last snapshot) is instead kept from that snapshot alone: a `facts` job with `final:
{ engine, snap }` (`badges.facts` from the snapshot with an empty log, about 10 ms; the
  same match and seat facts as the whole replay but `behind`, `comeback` and `tightDrills`,
  which only playing the match shows and no pay reads). The row
  is kept and paid at once, marked `unchecked: true`, and the answer (`tag`, `reward`)
  goes back without waiting. An unchecked row counts toward no badge: `count` jobs and the
  served badges read checked rows alone. The site function then asks the push function
  (`CHECK_FUNCTION`, an asynchronous invoke of `{ deviceCheck: { acct, record, beta, t,
tries } }`) to check it: the push function reads the recording back from `record`,
  plays it from its start with every check (`badges.deviceCheck`), and
  - agrees on what the pay reads (`result`, `resigned`, `opponent`, `standing`, the beta
    bonus): the checked record goes in place of the unchecked one, the pay as it was, and
    the account is counted (`ok`);
  - differs on any of them: the row and its pay are taken back, then kept and paid from
    the checked record (`differs`; an honest device never sees it);
  - refuses the match (it does not replay, or names no person's seat): the row, its
    ledger entry, its pay (the balance may go below zero), the run of wins, its place in
    the day's five and its season's counts are taken back (`refused`). Only a refusal, or a
    match the engine alone cannot play (below), takes anything back, and never from a match that has passed its check. The match's tag and its line in "Your games" stay.
  - is asked for once: the ask is claimed on the row (`checkAsked`), and a match sent again
    asks again only when an hour has passed with no verdict. A match the account has already,
    or that another was paid for, is never played again for being sent again; one that has
    passed its check has the account's badges counted again, in case that had failed.
  - cannot run (the reel function busy, an engine it does not carry, its own error, the
    engine throwing rather than answering, `engine-error`, logged as an `error` line
    `badges start`, `badges facts` or `badges job` with its message; the recording not
    there yet): asked again in a fresh invocation, `VERIFY_TRIES` (10) in
    all, then given up (`gave-up`) with the pay as it was. Anything else throws, and Lambda
    tries the invocation twice more.
  - fails in the engine itself on the tenth try too: a fault of ours fails every match, so
    nothing is taken back until the checker is shown to be well. Three more runs follow,
    each asked for by the one before (the job's `proof`): the last match that passed its
    check on that engine (`list#checked`), this match again, and that good match again. Only
    when the good one passes both times and this one fails between them are its row and its
    pay taken back as a refusal's are (`reversed`, `amount`). Otherwise the pay stands
    (`known` says how the good match did: `failed`, `busy`, or `none` when there is none to
    ask), and the match can be asked again.
  - An ask that fails makes the check in the request instead. A `game` without `final`
    (the 3.2 apps, a `final` the reel function cannot read) is played again in the request
    as before. Every step is logged ("Logs": `badges` `device-fast`, `device-check`,
    `chips` `reversed`). Since nothing waits on the replay any more, a match long enough to
    pass the site function's 30 s is paid too, where before it could not be kept.
- **Never taken away.** A badge's level is kept in `badge#<id>` and only ever goes up: a
  count that comes out lower (a rule changed, a match taken out) leaves a level shown
  where it was.
- **The served badges** (3.0; the owner, 2026-12-10: new badges with no App Store
  release). Besides the engine's, the api counts the badges of
  `src/badges/badges-over.json` (the site serves both at `/badges.json`, docs/VERSIONS.md
  "/badges.json") from the rows it keeps, settling an account's whenever it is counted
  again, makes an account, and answers `account/badges`. By kind:
  - `count`: levels at counts. `pitchesMade` counts the account's `made#` rows (every
    pitch it made, and every pre-3.0 place it made). `pitchesPlayed` counts the
    different pitches it played a kept match on: its `played#` rows and its pitch match
    rows' `rec.pitch`.
  - `event`: one level, a kept match on the badge's `scene` on one of its days. The day
    is the match's in US Central time: the row's `t` (when the match ended, ms: a pitch
    match's verdict time, a device match's arrival), else its `at`, as a date in
    `America/Chicago` (`centralDay`, `Intl.DateTimeFormat` `en-CA`). A match at 10 PM
    Central on July 11 is July 12 in UTC and still counts as the 11th.
  - `first`: one level, the first `n` of `accounts` (every account) or `pitchMakers`
    (accounts with a `made#` row). A place is one transaction (`store.takePlace`): the
    account's mark (`first#<badge>`), one more on the badge's line (`first#<badge>` /
    `line`, while `n` is under the badge's `n`) and the badge row, all or nothing. However
    many ask at once the line never passes `n`, one account never takes two places, and a
    failed write leaves nothing behind for the next settle to trip on. An account that
    finds the line full is marked late (`late: true`), and the line stays closed for
    good. Accounts from before the badge take their place the first time the api
    settles them (their badges read, a match counted), in that order: at deploy on 2026-12-10 the table held one account and one maker, so
    this is the backfill.
  - `build`: one level, a kept match after a build of the badge's `channel` said so. An
    app from TestFlight sends `x-throwing-wood-channel: testflight` on its signed-in
    calls, `POST /api/game` included; the api keeps it once (`channel#testflight`, `{ at }`) and ignores it from a
    browser (any request with `Origin`) or for a channel it does not know. Tester counts
    the account's kept matches from then on. It is the app's own word, not a proof: a
    thank-you badge, nothing rides on it. Earned from the first 3.0 TestFlight build;
    no backfill.
    A one-level badge's `level` is `"one"` (rank 1 in `levels` and on a card). A served
    badge's level is never lowered either.
- **`GET account/badges`** (signed in): `200 { "badges": [{ id, count, level, earned }],
"levels", "adornment" }`, `level` `null`, `"beginner"`, `"club"`, `"pro"` or `"one"`,
  `earned` when each level came (seconds; rows kept before 2026-12-10 hold ms, which the
  clients read too), `levels` every level earned summed, `adornment` the king's step 0 to
  3 (the engine's `badges.list` `adornments`, 10, 30 and 60 levels). `id` is any badge of
  `/badges.json`. A client takes its own counts from here and others' from their cards.
- `account/export` carries `matches` (each kept record, an opponent given as a count, never
  a member id) and `badges` (this answer).

### Claiming a match

A guest who signs in at the badge moment keeps the match just played (the plan's
"Guests and past games"): `POST account/claim { pitch, n, proof }`, signed in. The device
proves the seat it played without sending its member key. The pitch server's `keep` push
carries each person seat's commitment (`seats`, PROTOCOL.md "Pushes"):

    proof       = sha256 hex of "throwing-wood seat <code> <n> <member key>"
    commitment  = sha256 hex of the proof (its 64 hex characters, as ASCII)

The api keeps the commitments with the match (`badge` on its `half`, `replay` and `game`
rows) and compares the proof's hash with them in constant time. A proof is one match's
(its number is in it), and a seat is kept once: the claim row
(`pitch#<code>` / `claim#<made>#<n>#<side><seat>`) is written only if absent. A claim
sent from a TestFlight app marks the row `beta: true`, so a seat with no build of its own
earns the beta bonus when it is kept ("Chips").

- `200 { claimed: true, pending: false, badges, levels, adornment }`: kept and counted.
- `202 { claimed: true, pending: true }`: the seat is the account's, but the match is not
  verified yet; it is kept and counted when it is.
- `400 bad-proof` (not 64 hex), `400 bad-pitch`, `400 bad-message` (`n` not 1 to 9999),
  `403 not-yours` (no seat has that commitment), `404 expired` (more than seven days after
  the match ended, `BADGE_LIMITS.claimWindow`), `409 claimed` (the seat had an account, or
  is claimed, or this account keeps the match already), `409 not-yet` (the match is not
  kept whole yet: ask again shortly), `429 slow-down` (30 claims an account an hour).

A seat whose `keep` came from a pitch server without commitments cannot be claimed, nor a
seat in a game mode's match (`403 not-yours`): a guest who signs in keeps the games after it.

## Chips (Throwing Wood 3.0)

What a signed-in player earns by playing (Jamie, 2026-12-13), a balance that buys emotes
("Emotes"). The numbers are
`src/chips/chips.json`; `backend/api/chips.ts` keeps them. Chips ride on the badges
(above): with `BADGES` off nothing is paid. The api pays from `start` in that file (the
deploy), whatever the site's `social.chips` switch says. No match before it is paid, but
every badge level an account holds is, those reached before it too (Jamie, 2026-12-13). The switch only shows them (docs/VERSIONS.md).

- **A match.** Paid in the same transaction that keeps the seat's record ("Badges": a
  pitch match once verified or claimed, a device match when sent), so a match kept once is
  paid once. A device match paid at once and refused by its check is taken back in one
  transaction: its row, its ledger entry and its pay (the row keeps its ledger key,
  `ledger`, for that), the run of wins, and its place in the day's five when it is the
  same day ("Paid at once, checked after"). Bots, Kid matches and a seat with no win or loss earn nothing; a side that
  resigned earns nothing and its run of wins ends. A match pays 10 for playing; a win adds
  5 against a Beginner Bot, 10 against a Club Bot and 20 against a Pro Bot or a person
  (a person on the other team makes it a person's match; a device bot win counts like any
  other); a win by the king adds each of the winner's baseline kubbs still standing (five
  less those the other side knocked down) at 1, 2 or 4 by the same opponents; and each win
  in a row after the first adds 5 more, never more than that win's own bonus (5 against a
  Beginner Bot, 10 a Club Bot, 20 a Pro Bot or a person; `streak.capAtWin`, Jamie,
  2026-12-18) and never more than 25 (`streak.cap`). Example: a third win in a row against
  a Club Bot with three baseline kubbs standing is 10 + 10 + 6 + 10 = 36; a fifth win in a
  row against a Beginner Bot with none standing is 10 + 5 + 0 + 5 = 20.
- **A win the other side gave up early** (Jamie, 2026-12-18). When the other side
  resigned before the match's fourth turn (`resign.minTurns`), the win pays only the 10
  for playing (and its beta bonus), and the run of wins stays where it was: neither one
  more nor broken. The rule means "the side that resigned threw at least two turns of its
  own", but the engine's facts give the turn the match ended in (`turns`), not each side's
  turns, so the match's turn count stands in for it. `chipsFields` marks such a seat
  record `earlyResign: true` when it is kept, and the fast pay and its check compare it
  (`PAY_FIELDS`). Matches kept before 2026-12-18 are not paid again.
- **An account that earns none** (Jamie, 2026-12-23; badges 2026-12-24). The owner may stop
  an account earning chips from matches and badge levels, in every mode, on a pitch or from Home: its row `chips-stop`, written
  only by the operator's `./tw chips` (`backend/api/chips-stop.ts`), never by a call or by
  itself. Its matches end as they do past the day's paid matches: kept and counted, the run
  of wins going on, `paid` 0, and none of the day's five used. Its badges are earned and kept
  as before, but a level reached pays nothing: it joins the chips row's `badges` with no
  payment row. Allowed again, the account earns from then on, and nothing of the time
  between is paid later. Gifts and the balance stay as they are. A mark that cannot be
  read pays as normal.
- **A side with nobody on it that resigned.** The match was played, and nobody won it: it
  stays in "Your games" with no winner (`won` null), pays nothing, leaves the run of wins
  and the day's count alone, and counts toward no badge and no season. `whoResigned` keeps
  its record with `result` null and `counts` false, on a device or a pitch; a mode's match
  is kept `checked` with no `facts`. A person on the side, with bots or without, may
  resign as always. Matches kept before 2026-12-21 stay as they were.
- **The beta bonus** (Jamie, 2026-12-14: "I would like to give a 20% "bonus" chips for
  games that players play on the test flight or beta builds."). A match played on a
  TestFlight build of an app pays `betaPercent` (20) of its whole payment more, rounded up
  to a whole chip, as its own part, `parts.beta` (the example above from TestFlight is
  36 + 8 = 44). The build is the app's own word, `x-throwing-wood-channel: testflight`
  with no `Origin` (as the Tester badge reads it; a browser is never a test build), and
  a match is the build's that played it: a device match by the `POST /api/game` call
  that sends it; a pitch match by the `keep` push's `beta` (pitch server 37), from the
  card each seat's app was given (`ch`, "The card token"); a claimed seat by its own
  `beta` if the push says so, else by the app that claims it. A push from an older pitch
  server says nothing and pays none. It counts within the five a day (a match past them
  pays nothing, bonus included), never on badges, and nothing paid before it is paid
  again.
- **Five a day.** The first five matches a day that earn are paid (`perDay`); the rest of
  the day's matches still keep the run of wins going but pay nothing. The day is the
  player's: it runs from when its first paid match was kept to the next midnight in the
  player's time zone. A client sends the zone (an IANA name such as `America/Chicago`) as
  `x-throwing-wood-tz` on its signed-in calls, `POST /api/game` included; the api keeps it
  on the chips row when it changes (a name the runtime does not know is ignored) and uses
  `America/Chicago` until one is said. A zone said mid-day leaves the running day's end
  where it was; the next day ends at the new zone's midnight, but no sooner than 20 hours
  after the day before it ended, so after a flight a day may end some hours past midnight,
  each one nearer to it. A game mode's own day ("Modes") is the same. The day counts when the api
  keeps the match, not when it was played.
- **Badges.** Each badge level an account holds pays once, whenever it was reached:
  Beginner 25, Club 50, Pro 100, a one-level badge 50. A row holds every level up to its
  `level` and any its `earned` names, so a Pro badge from before chips pays all three. They sit outside the five a day. They are paid whenever
  the account's badges are settled (a match counted, `account/badges`, `account/chips`),
  each level's key (`<badge>.<level>`) kept on the chips row.
- **`POST account/chips/match`** accepts `{ forAccount, pitch, made, n }` from
  a signed-in player. Use the pitch instance time from `joined`. It reads only
  that account’s match and returns `{ status: "pending" }` for no row,
  `{ status: "unpaid" }` for a completed match with no payment, or
  `{ status: "paid", amount, balance, preview }`. No gifts or badges settle
  on this call. Stop after bounded retries or when the match or account changes.
  An unavailable service leaves the result unknown. Older servers without
  `joined.made` use the existing account read.
- **`GET account/chips`** (signed in; `503 badges-off` with badges off): pays any badge
  level due, then `200 { balance, today: { paid, of, until }, streak, zone, recent,
preview, news }`: `today.paid` matches paid in the running day of `of`, `until` when it ends (ms,
  `null` with no day running), `streak` the wins in a row, `zone` the day's zone,
  `recent` the newest 20 payments (`{ at, kind: "match", amount, parts: { played, won,
standing, streak, beta? }, opponent, won, standing, pitch?, n? }` (`pitch` and `n` name a
  pitch's match, from its ledger key, so its end card can find what that match paid; a
  device match has neither), `{ at, kind: "badge", amount, badge,
level }` or a spend, `{ at, kind: "emote", amount, emote }` with `amount` negative, `at`
  in ms), a gift `{ at, kind: "gift", amount, gift, emote }` ("Gifts"), and `preview` true when the account's tag is one of the file's
  `preview` tags: that account sees chips on the web before the switch is on. It pays
  any gift due first and carries `news`, the gifts not yet seen ("Gifts").
- `account/export` carries `chips`: `{ balance, zone, payments }`, every payment.
- Deleting an account deletes its chips with its other rows.

## Emotes (Throwing Wood 3.0)

Short animated reactions a signed-in player sends from the pitch, bought with chips (the
owner, 2026-12-14; the design is `docs/EMOTES.md`). The catalog is
`public/art/emotes/catalog.json`; the api carries a copy of what it needs,
`backend/api/emotes.json` (each emote's `id`, its number `n`, its `tier`, null for a flag,
`collection`, `defaultAvailable`, and the catalog's `catalogRevision`), written by
`node tools/emotes-catalog.mjs write` and held to the catalog by
`tests/api/emotes.test.mjs`. The prices are `emotes` in `src/chips/chips.json`, by tier:
Beginner 250, Club 1,000, Pro 2,500, a flag (no tier) 250. Emotes ride on chips: with
badges off every call here is `503 badges-off`. Signed out is `401 signed-out`.

- **The free eight.** Every account owns the catalog's `defaultAvailable` eight from the
  start. They are never bought and never written: `owned` adds them.
- **`GET account/emotes`**: `200 { catalogRevision, owned, fav, prices, balance, used }`.
  `owned` is every emote the player owns, the free eight included, in the catalog's order;
  `fav` the quick eight the player chose, in their order (`[]` until any are chosen: the
  client shows the free eight then); `prices` the price block; `balance` the chips; `used`
  the player's counts, `{ "<id>": count }`.
- **`POST account/emotes/buy`** `{ id }`: one transaction takes the price off the chips
  row (its version as read, so the balance read is the balance spent), adds the emote to
  the emotes row (likewise) and writes the ledger row `chips#<at>#e#<id>`
  `{ at, kind: "emote", amount: -price, emote }`; two buys against one balance cannot
  both spend it (the second is read again and refused). Answers `200 { bought, ...the GET
answer }`. One already owned, a free one included, is `200` with `bought: false` and
  charges nothing. An id the catalog does not have is `400 bad-emote`; too few chips
  `409 chips`. Buying is open while the site's `social.chips` switch is on
  (`src/site/versions.ts`), or for an account whose tag is one of `chips.json`'s
  `preview` tags; otherwise `403 chips-off`. Reading and favorites are not behind it.
- **`PUT account/emotes/fav`** `{ fav: [<id>] }`: at most eight, each one owned, none
  twice, else `400 bad-fav`. `[]` clears them. Answers as the GET.
- **The card.** The card token carries `e`, what the player owns ("The card token"); the
  pitch server lets a card send only what its `e` owns (the free eight always pass).
- **Counting.** A `keep` push may carry the match's `emotes` and a `tally`, and a tally due
  before any `keep` comes as a `tally` push of its own ("Pushes"; PROTOCOL.md section 5
  "emote"). Each kept emote counts one for its sender's `acct` and one for the pitch; a
  tally counts each account's sends (between matches, and the kept emotes of a match that
  kept no replay, which the pitch folds into its tally so each is counted once). A player's counts are `acct#<id>/emote-use`,
  a pitch's `pitch#<code>/emote-use`, beside its record and only for a pitch with a record,
  each `{ "<id>": count }`, counted for all time. Each account's part and the pitch's part
  is one write with a receipt (`pitch#<code>/emotes#<made>#<k>#<hash>`, 30 days), so a
  push sent again counts nothing twice and a part that failed is done by the next try. A
  deleted account counts nothing. A count that fails fails the push, and the pitch sends it
  again.
- **Most used.** The three most used, most first, ties in the catalog's order, as
  `emotes: [{ id, count }]` (`count`, not `n`: `n` is an emote's number in the catalog):
  on the player's own `GET account` (`account.emotes`), the profile by tag
  (`GET tag/<TAG>`, `player.emotes`), and a pitch's card (`GET pitch/<code>` and
  `GET tag/<TAG>`, `pitch.emotes`). `[]` when there are none.
- **The replay.** The kept `emotes` are served beside `replay` ("replay"), each
  `{ s, d, by, seat?, id }`: who sent each (`acct`) is taken out before it is kept with
  the match.
- `account/export` carries `emotes`: `{ owned, fav, used }`, and `chips.payments` the
  spends. Deleting an account deletes its emotes and counts with its other rows.
- The log says which emote was bought and how it went (`emote-buy`), never who
  ("Logs").

## Gifts (Throwing Wood 3.2)

Chips, and at most one emote, that we give a player rather than play earning them (Jamie,
2026-12-18: "a gift chip allocation to each registered player of 1,000 chips so that
they can get a free emote"). `backend/api/gifts.ts`. Gifts ride on chips: with badges
off nothing is paid and `account/news` is `503 badges-off`; signed out is
`401 signed-out`. Like badges' chips they are paid whatever the site's `social.chips`
switch says.

- **A gift for everyone** is an entry in `gifts` in `src/chips/chips.json`, merged and
  deployed like any change (`tests/api/gifts.test.mjs` holds the list: ids once, the
  fields below, known emotes, a window of at most 62 days). The file ships with
  `"gifts": []`. An entry:

  ```json
  {
    "id": "christmas-2026",
    "chips": 1000,
    "title": "Merry Christmas",
    "message": "A thousand chips from us. Pick yourself an emote.",
    "from": "2026-12-25T06:00:00Z",
    "until": "2027-02-01T06:00:00Z",
    "who": "all"
  }
  ```

  `id` a slug (`a-z`, `0-9`, `-`, at most 24; it is the log's `gift`, so never a
  person's name); `chips` a whole number from 0 to 100,000; `emote` optional, one catalog
  id; `title` at most 60 characters and `message` at most 280, the player's words; `from`
  and `until` ISO times with their zone (the example is Christmas 2026, Jamie's
  choice: midnight Central on December 25 to midnight Central on February 1, every
  account, new ones too; the words are placeholders). The window is when an account can receive it, not when it was meant
  for: an account that does not open the game (or play) before `until` never does, so a
  window of one day reaches only that day's players;
  `who` `"existing"` (accounts made before `from`, by the email row's `created`) or
  `"all"` (any account, those made during the window too). A gift gives chips, an emote
  or both. An entry that does not pass is left out, never half paid.

- **A gift for one account** (support, or a few people) is the row `acct#<id>` /
  `gift#<giftId>`, the same fields without `who` (`from` and `until` optional), written
  by `node tools/chips-gift.mjs` as `AWS_PROFILE=cloud-engineer`: `--tag <TAG> --id
<slug> --chips <n> [--emote <id>] --title "..." --message "..." [--from <ISO>]
[--until <ISO>]` is a dry run that finds the account by its player tag and prints the
  row (never an address or an account id); `--apply` writes it. It refuses an id a
  config gift has, or one the account has or received. `--report <giftId>` scans the
  table and prints how many accounts received that gift, their chips and how many have
  seen it: counts only.
- **Paid lazily, once.** An account receives each gift that is live (`from` <= now <
  `until`) and meant for it the next time its chips settle: a match counted,
  `account/badges`, `account/chips`, `account/news` (each settles badges, and gifts after
  them). One transaction: the chips row's balance (written over the version read, as
  every chips write is), the receipt `acct#<id>` / `gifted#<giftId>` written where
  absent, the ledger row `chips#<at>#g#<giftId>` `{ at, kind: "gift", amount, gift,
emote? }`, the emote added to the emotes row's `owned` (its version as read) when the
  account does not own it, and an account's own gift row marked `paid`. However many
  calls race, the receipt pays it once. An emote owned already (bought, or one of the
  free eight) gives nothing more; a gift of only such an emote is received with nothing
  to show. Gifts sit outside the five a day and the beta bonus. A gift that cannot be
  paid is logged and tried again at the next settle; it never fails the call that
  settled it. A deleted account receives nothing.
- The receipt keeps the gift's words, so the news reads the same after the gift leaves
  the config, until it is seen. The ledger's gift rows show in `account/chips`'s
  `recent` as `{ at, kind: "gift", amount, gift, emote }` (`emote` null when none was
  given).
- **`GET account/news`** (signed in; 120 an account an hour with `seen`, "Limits"): pays
  any gift due, then `200 { news: [{ id, kind: "gift", chips, emote, title, message, at
}], balance }`: the gifts received and not yet seen, oldest first, at most 20. `emote`
  is the emote given, or null; `at` when it was received (ms). A client shows them as it
  opens (the "you have a gift" screen), then says so.
- **`POST account/news/seen`** `{ ids: [<giftId>] }` (at most 50): marks those seen on
  the account, so no other device shows them again; an id the account never received is
  ignored. Answers as the GET (without paying). `400 bad-message` when `ids` is not a list
  of gift ids.
- **`GET account/chips`** carries `news` too, the same list, so a client that reads its
  chips as it opens needs no other call.
- `account/export` carries `gifts`: `{ received: [{ id, kind, chips, emote, title,
message, at, seen }], waiting }`, `waiting` the account's own gifts not yet paid.
  Deleting an account deletes its gift rows with its other rows.
- The log says which gift and how it went (`chips-gift`), never who ("Logs").

### The gift screen

What the web shows (web 3.2.12, `src/ui/look/gift.tsx`, docs/CLIENT.md "Gifts"); the
apps show the same. Signed in, the home asks `account/news` once as it opens, and again
when the player comes back to it (at most every five minutes, per account), and, when
it has gifts, shows one card over the home once nothing else is over it (the opening, a
sheet), never during a match; a guest never sees it. A paper card (3 px ink line, 8 px
corners, 5 px ink shadow) over the page dimmed with ink at 45%, a wood band in label
type: "A GIFT FROM THROWING WOOD", or "GIFTS FROM THROWING WOOD" for more than one.

- **One gift of chips:** the chip on a baton disc, the gift's `title`, "+1,000 chips"
  (display type, 48), its `message`, a baton row "YOUR CHIPS" with the `balance`, then
  LATER (quiet) and OPEN THE SHOP (the go button).
- **One emote** (one the catalog knows): the emote in a baton frame, played once with no
  sound (its still with reduced motion), the gift's `title`, its name with its tier, the `message` (and "+N chips" under the name when chips came with
  it, and the balance), then LATER and SEE IT IN THE LOCKER, which opens the Locker on
  the emote's own card (it plays, marked owned; its close leaves the Locker). It stars
  nothing: every player starts with the free eight as the favorites, the most there can
  be.
- **Several:** "While you were away" and a row each (the chip or the emote's still; the
  amount or the emote's name; the title and message, muted), the balance, then LATER and
  OPEN THE SHOP.

A gift with an emote waits for the catalog: until it is in, that gift is not on the card
and its id is not marked seen (one of an emote the catalog does not know and no chips
waits too; with chips it is a gift of chips).

Either button, Escape (LATER) or a tap on the dim posts `account/news/seen` with every
id the card showed, so no device shows them again. Where the Shop is not there, the go
button is GOT IT.

### On this machine

The local api stand-in (`npm run dev`, port 8798, or `node tools/pitch-dev.mjs
--api-only`) reads its config gifts from the file `KUBB_DEV_GIFTS` names, in place of
`chips.json`'s, again on every settle, so it can change while the stand-in runs: a list
of gifts, or `{ "gifts": [...] }`. Its log says how many it read, or what is wrong with
one (a gift that does not pass is left out). For a client building the gift screen:

```sh
cat > /tmp/tw-gifts.json <<'JSON'
[{ "id": "test-gift-1", "chips": 1000, "emote": "popcorn-kubb",
   "title": "A gift for you", "message": "A thousand chips. Pick an emote.",
   "from": "2026-12-01T00:00:00Z", "until": "2026-12-31T00:00:00Z", "who": "all" }]
JSON
KUBB_DEV_GIFTS=/tmp/tw-gifts.json npm run dev
```

Sign in on the stand-in (the code is in its log) and `GET /api/account/news` answers
the gift. Use `"who": "all"` (an account made on the stand-in is made after any `from`)
and a window around today, at most 62 days. A gift is received once an account: to see
the screen again, change the `id` in the file (no restart) or sign in with another
address; the stand-in's accounts are in memory and go when it stops.

## Typed names (Throwing Wood 3.0)

A signed-in player types their own name (`account/card`) and the name of each lasting
pitch they make (`POST pitches`), and names must stay family friendly with nobody
reviewing them (Jamie, 2026-12-10). Guests and Quick Pitches keep the names the game
makes. `backend/api/typed-names.ts` judges a name in three gates, cheapest first:

1. **The shape**, the engine's own rules (`names.typed`, kubb-engine `docs/NAMES.md`
   section 13): 3 to 24 letters (Latin scripts only), digits (at most 4), spaces and
   `' - . &` between them; no link, email or handle; nothing posing as a bot, as the
   people who run the game, as the game or as the engine's own names. The api runs a
   port of the rules over `typed-rules.json` (the engine's `names.typedRules`, written
   by `tools/names-words.mjs` at a vendor sync and held to the engine by `check`), and
   `tests/api/typed-names.test.mjs` holds the port to the engine's `names.typed` on a
   corpus. A name is checked and kept in its clean form (white space made one space and
   trimmed, curly apostrophes and dashes made plain), never as sent.
2. **A short word list** (`typed-words.json`): words never fine, found through
   look-alike spellings (accents, digits for letters, spaces, repeated letters). Roots
   that cannot hide inside an ordinary word are found anywhere; the rest only as a whole
   word, so Scunthorpe and Hancock pass.
3. **Claude Haiku** (`claude-haiku-5-5`, effort low, a JSON schema answer): is it
   family friendly, a reason of a few words, and, when it is not, three family-friendly
   names close to it. Each suggestion goes through all three gates again (the shape, the
   list, then one more ask for all of them together), and only those that pass are
   offered. The name is sent as data, alone: nothing about the player goes with it. A
   refusal by the model itself is a no. When Haiku cannot answer (no key, the network, a
   cut or odd answer), the name is refused and the client offers the picker. About
   $0.0002 an ask. A name that insults or targets a real person is refused; a famous
   person's name on its own is not, because it is often a real player's own name too, and
   the bar is family friendly, not who someone is.

A name the game makes passes without any of it. Each verdict is kept 30 days in the
accounts table (`typed#<kind>#<hash of the name>`, `verdict`, with the suggestions), so
saving a name again, or taking a suggestion, asks nothing. An account has at most 20
names judged a day, and a card takes at most 5 typed names new to it a day ("Limits").

**Refused** is `400 bad-name` with three more fields:

```json
{
  "error": "bad-name",
  "message": "Keep it friendly.",
  "why": "judged",
  "suggestions": ["Sunny Sam", "Happy Sam"],
  "picker": false
}
```

`why` is one of the engine's codes (`short`, `long`, `handle`, `link`, `character`,
`letter`, `digits`, `punctuation`, `clean`, `text`, `default`, `bot`, `staff`, `game`,
`house`, `never`), or `words` (the list), `judged` (Haiku), `unavailable` (Haiku could not
answer) or `off` (typed names are switched off). `message` says it in plain words for the
player. `suggestions` (0 to 3) are names this call has judged fine: a client shows them as
taps, and sending one back passes without another ask. `picker` true: offer the name
picker (the game's own names) instead.

**The switch** is `/versions.json`'s `social.typedNames` (docs/VERSIONS.md): the api
imports the same `SOCIAL` from `src/site/versions.ts`, so one merge turns typed names on
or off for the api and every client together. Off, only made names pass (`why: "off"`,
`picker: true`). It ships off.

**The privacy words are settled** (Jamie, 2026-12-10): "A name you type is checked by
Claude, an AI from Anthropic, to keep the game family friendly; only the name is sent."
They go on `/privacy/`, with `/support/`'s names answer changed to match, in the pull
request that turns the switch on, and not before.

**The private log.** Each judged name is a `name-check` line ("Logs"): the kind, the name,
the verdict (`ok`, `refused`, `words`, `error`) and the reason, for spot checks. Never the
account, its email or anything else that says who, and never a `product` line.

## The pitch record (Throwing Wood 3.0)

The plan "Throwing Wood 3.0: Players, Pitches, Games" (Jamie, 2026-12-10): a pitch is the
social connection, made by any player and lasting while it is used. Its name, mode and
PIN are fixed when it is made, and its scene is too, but for its owner, who may change it
(Jamie, 2026-12-11: "the owner of a pitch should be able to change its scene."); the game
options are the host's, before each START.
The record is the pitch's `place` row in the accounts table, grown (`social.ts` "the
pitch record"), so the regulars, the map, Watch a pitch, the export and deleting an
account read it as before.

| Call                      | Method | Body                                                                                                           | Answer                             |
| ------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `pitches`                 | POST   | `{ name, scene, mode, point?, pin? }` or `{ name, scene, quick: true }`; `variant` for a game mode's ("Modes") | `201 { pitch }`                    |
| `pitch/<code>`            | GET    |                                                                                                                | `200 { pitch }`                    |
| `pitch/<code>`            | DELETE |                                                                                                                | `204` (pull up stakes)             |
| `pitch/<code>/scene`      | PUT    | `{ scene }`                                                                                                    | `200 { pitch }`                    |
| `pitch/<code>/open-again` | POST   | `{}`                                                                                                           | `200 { pitch }`                    |
| `pitch/<code>/players`    | GET    | query `sort`, `cursor`                                                                                         | `200 { players: [], total, next }` |
| `account/pitches`         | GET    |                                                                                                                | `200 { pitches: [pitch] }`         |

`pitch` is `{ code, name, scene, mode, open, quick, listed, pin, pinCode?, point, made,
last, games, regulars, faded, mine }`:

- `mode` `invite` (Invite only), `open` (Open) or `nearby` (Open nearby: on the map), or
  null for a place from before 3.0 that is not listed (its lobby says); `open` is what the
  pitch server writes into the game document (false, true, or null for "leave it");
- `quick` true for a Quick Pitch; `listed` true when it is on the map;
- `pin` whether it has a PIN, and `pinCode` the four digits, for the owner's session only
  (Claude's call in the plan: "The owner sees their pitch's PIN on its card; nobody else
  does");
- `point` `{ lat, lon }` for the owner's session, null for anyone else;
- `made` and `last` (the last game's end) epoch ms or null, `games` the games played
  there, `regulars` the signed-in players who play there;
- `faded` when it faded (epoch ms) or null; `mine` true only for the owner's session.

`pitch` never carries its owner's account id. `GET pitch/<code>` adds (the 3.0 polish,
2026-12-11):

- `maker`, who made it, `{ name, king, tag }` from their card, to anyone who can open the
  pitch (Jamie, 2026-12-11), never their city; null for a Quick Pitch, a place nobody
  claimed and a maker whose account is deleted;
- `you` `{ games }`, the session's own games there (absent signed out);
- `on`, how many are on it now (players and watchers), from the pitch server's live
  read ("The list of pitches"), or null when the api has no live read;
- `players`, the regulars its card names: at most 12, most games first, each `{ name,
king, games, tag }` from their card (none for a Quick Pitch).

**Who played here.** `GET pitch/<code>/players?sort=games|last&cursor=` lists the
accounts that played on the pitch (its `player#` rows: a guest has no lasting id and a bot
is no one), 20 a page, each `{ name, king, tag, games, last, maker, you }`: the maker
first whatever the sort (with 0 games when they never played there), then by games (or
by the last game with `sort=last`), `you` true on the session's own row. `total` counts
them all, `next` is an opaque cursor for the next page, null on the last. No session is
needed. 120 an hour from one network (`429 slow-down`). A Quick Pitch lists nobody;
`404 no-pitch` for a code with no record, `400 bad-message` for another `sort`, `400
bad-cursor` for a cursor this call did not give. A code with no record is `404 no-pitch`: a pitch from before 3.0, or one a
2.0 app made itself, which keeps today's 30-day room. A pitch's games are the `replay`
call's (`?pitch=<code>`, then `&n=`), as before.

`last` is told only on the session's own row and on those of people it has shared a game
with (`with#`), and is null on any other; `sort=last` puts the rows without one after the
others, by games.

**Pitches with a PIN.** Who plays on a pitch with a PIN is told only to its maker and to
the signed-in players it let in (`pitch-door.ts`): those who finished a match there, who
followed it after being let in, or whom a `lobby` push named in the last day. For anyone
else `pitch/<code>` and `tag/<TAG>` have `playersHidden: true`, `players` empty and
`maker` null, and `pitch/<code>/players` is `{ players: [], total: 0, next: null,
hidden: true }`. The PIN is only ever tried at the pitch server: this api takes none.
Someone the host took off (the `removed` push) is not let in, whatever they did before.

**Making one.** The api makes the code: 12 of the code alphabet, one with no record, no
`open` item and no state, so a code is never used again (records are never deleted).
`name` is absent or null, or for a lasting pitch while typed names are on a name its maker
typed, judged once as "Typed names" says (`400 bad-name`; a Quick Pitch takes no typed
name); `scene` a scene id (`400 bad-scene`). A pitch is known by its tag or a name given
to it, never a spun one (Jamie, 2026-12-10: "Never the name generator"): one of the
engine's pitch names (an app from before) is taken and kept as none, and a pitch with no
name goes by its tag. Every answer's `name` follows the same rule
(`backend/pitch-shown.ts`): a name the game made, kept on a pitch from before, is
answered as null, so those pitches go by their tags with no migration.

- A lasting pitch needs a session (`401 signed-out`) and becomes the account's (`made#`
  row). `mode` is `invite`, `open` or `nearby` (`400 bad-mode`); `nearby` needs `point`
  `{ lat, lon }` (kept to 0.01 degree, as "Pitch places") and no other mode takes one
  (`400 bad-point`); `pin` is four digits as a string, or absent (`400 bad-pin`). Twenty
  a day an account (`429 slow-down`).
- A Quick Pitch (`quick: true`), Kubb's or a game mode's, needs no session: Invite only (`mode` absent or
  `invite`), no owner, no place, no PIN, never listed. 120 an hour from one network
  (`429 slow-down`). It ends 24 hours after the last person leaves it (the pitch server
  says so: PROTOCOL.md), and its games are kept. It is in nobody's `account/pitches`.

The PIN is kept as its digits (for the owner's card) and as a salted hash, sha256, hex, of
`throwing-wood pin <code> <salt> <pin>`, the pitch server's own (`pinHashOf`); only the
salt and hash go to the pitch server. A 3.0 pitch's place is fixed: `PUT
pitch/<code>/place` on it is `409 fixed`.

**Fading.** A pitch with no game for 90 days fades (`fadedAt`: 90 days from its last
game, or its making when it has none; a place from before 3.0 from its last change): it
leaves every list and the map, its link says it has faded (the pitch server refuses a
join with `faded`), and its games stay as history (a year, as replays). Pulling up
stakes (`DELETE pitch/<code>`, the owner's session only: `403 not-owner` for anyone else)
fades it at once, the same way; nobody's history changes (Jamie, 2026-12-10: "That
should not change any history for players that played on the pitch."). A Quick Pitch
does not fade this way.

**Opening it again** (the 3.0 polish, 2026-12-11). `POST pitch/<code>/open-again` is the
owner's alone (`401 signed-out`, `403 not-owner`), on a pitch that has faded (`409
not-faded`; `404 no-pitch` for a code with no record). It takes the fading away and
starts the 90 days again from now (`reopened` on the record, which `fadedAt` counts from
when it is later than the last game), puts an Open nearby pitch back on the map, and
keeps its name, mode, PIN, games and tag. The answer is the pitch as `GET` gives it to
its owner.

**Changing the scene.** `PUT pitch/<code>/scene` with `{ scene }`, a scene id, is the
owner's alone: it needs a session (`401 signed-out`) and the account that made the pitch
(`403 not-owner`; a Quick Pitch has no owner, so it is always that). `400 bad-scene` for
a scene that is not one, `404 no-pitch` for a code with no record, `409 not-made` for a
place from before 3.0 (its scene is its lobby's, `PUT pitch/<code>/place`) and where the host
has picked what is played (the scene is that game's, picked with it), and `409
faded` once it has faded. The same scene again is a `200` that changes nothing. The
answer is the pitch as `GET` gives it to its owner (`mine`, `pinCode`). Nothing else
changes: its name, mode, PIN, place, games and tag stay. It is not refused while a
match is played there: the pitch server reads the new scene from the record (the
`record` read) and puts it into the lobby once no match runs, so a match being played
keeps its scene and the next game is on the new one. After the change, a client that
is on the pitch sends the pitch server `{ "t": "record" }` so it reads the record at once
(PROTOCOL.md "The pitch record", section 5 `record`, server 32); with nobody on the
pitch, it reads it when it next opens.

**`account/pitches`** needs a session: the pitches the account made, plays on (a
`played#` row) and follows (a `watch#` row made by a tap: "Watch a pitch"), at most 50,
the most recent game first (a pitch with none by its making), each `pitch` with `played`
and `followed`, `mine` marking the ones it made, `plays`, the account's own games there
(0 for one it only made or follows), from which its profile shows the pitches it plays
on most, and `fadesAt`, when it will fade (epoch ms; null once it has, and for a Quick
Pitch). A pitch it played or followed that has faded, a Quick Pitch and a code with no
record are left out; the account's own pitches stay when they fade, with `faded`, so
their owner can open them again. Another player's pitches reach a
profile only on their card (`p`, "The card token"), Open pitches alone.

**Before 3.0.** A place with a maker is that account's pitch (Claude's call in the plan):
its record has `mode` `nearby` when listed and null otherwise (its lobby keeps saying
open or not), and it fades from its last game. A place with no maker, and a code with no
place, stay rooms from before 3.0.

## Backyards

Every player has a Backyard: a pitch named after them, made for them (Jamie, 2026-12-27:
"as long as the player exists on Throwing Wood their backyard pitch exists"). To play with
a friend is to have them come to it. `backyard.ts`.

- **It is a lasting pitch** in every way, with `backyard: true` on its answers and `here`,
  whether its player is in the game now. It has a code, a tag and a record, plays any mode
  and keeps who played there. It takes no PIN and no other name, and it never fades. It
  cannot be pulled up (`409 fixed`).
- **When.** It is made the first time an account with a player card asks for
  `account/home`, which only a client that knows Backyards (and can hide one) does. It
  follows the name on the card.
- **Open while its player is in the game.** `account/home`, asked for with the player's
  session, opens it, and `pitches/list` keeps it open. It is then on the list for anybody, until 10
  minutes after the last of those calls or a sign-out, and for as long as somebody is
  playing there. A Backyard nobody is in is on no list, but its link always works.
- **Hidden.** `PUT account/backyard { hidden: true }` makes it Invite only, for whoever has
  its link: on no profile and on nobody's list but its player's own, `account/pitches` and
  `account/watch` of those who played there or follow it among them, and a follower is told
  nothing. `{ hidden: false }` opens it again.
- **On the list** a row has `backyard` and `here`. `why` is `here` for one whose player has
  shared a game with the reader and is in the game: it comes after the pitches where friends
  are playing. A client from before this shows it as any Open pitch.
- **Its player is told** when somebody comes to it, as a follower is ("Watch a pitch"),
  with no follow of their own.
- `tag/<TAG>` of a player, for a client that names a `variant`, has `backyard`
  `{ code, tag, here }` unless it is hidden. The pitches on a card leave Backyards out.
- **Deleted with the account.** The pitch loses its name and is on no list, and its games
  stay with those who played them. The export has it as `backyard`.

## Home in one call

`GET account/home` answers what a client's Home shows. It takes the place of a call for each
part and each mode, which made 13 or more. Each part is what its own call answers, and is
null when it could not be read: a client then keeps what it had.

| Part              | As                                                                 |
| ----------------- | ------------------------------------------------------------------ |
| `account`, `here` | `account`                                                          |
| `modes`           | `modes`                                                            |
| `backyard`        | the pitch, with `hidden`; null without a player card               |
| `chips`           | `account/chips?variant=any`, with its `news`                       |
| `badges`          | `account/badges`                                                   |
| `modeBadges`      | `account/badges?variant=any`; null for an account with no mode     |
| `pitches`         | `account/pitches?variant=any`                                      |
| `games`           | `{ kubb, <mode>: { games, next } }`, the first page of each's list |

Signed out it is `200 { account: null, modes }`. A `next` goes to `account/games` with its
`variant`. The list of pitches is a call of its own.

**What one match paid.** `POST account/games/match` with `{ variant, pitch, n }`, or
`{ variant, id }` for a match from Home, answers `{ game }`: that match's row of
`account/games`, or null when it is not there yet. An end screen asks this and not for
pages of every game.

## Tags

The plan's "Tags" (Jamie, 2026-12-10: names "can be changed and are not unique", so each
player, pitch and game shows a tag that is "immutable and guaranteed unique"; "Tags become
the unique IDs"). A tag is `#` and 8 characters of `23456789ABCDEFGHJKMNPQRSTVWXYZ`
(`#K7QM3RXT`), the engine's one form (3.0.2, `names.tag`): the api keeps and answers
it so, `#` and capitals, and a link or a call's path carries the 8 characters alone. Players,
pitches and games share one pool, and a tag is never used again. The code is `tags.ts`.

- **Who gets one.** An account when it is made; a pitch when it is made, a Quick Pitch's
  too (2026-12-10: a pitch with no name goes by its tag); a game when the api keeps it:
  every game on a pitch (a Quick Pitch's too) and a signed-in player's match on one device
  kept for badges (`game`). A guest and a bot get none. A pitch's tag is written on its
  record too (`pitch#<code>` `place`, `tag`), where the link previews read it
  (`backend/pages`) with the read they already make. Things made before tags got theirs
  from the backfill (`tools/tags-backfill.mjs`), which also writes a record's `tag` where
  it is missing; run it again after this change to tag the Quick Pitches.
- **How.** A random tag, put to `tag#<TAG>` only if absent (another draw on a collision,
  at most 8), and to the thing's own row only if absent. Both writes commit together.
  Two makers racing keep the first tag. Primary keys do not change: a tag is how people see
  and find a thing, never a key, and a pitch's tag is not its code.
- **Where it travels.** `account`'s `tag`; `pitch`'s `tag` (`pitches`, `pitch/<code>`,
  `account/pitches`, `pitches/near`, `account/watch`; null only before the backfill reaches
  it); the pitch record push's `pitch.tag`, which the
  pitch server writes into the game document; `replay`'s `tag` (the match served) and each
  `games` line's; `game`'s answer `{ ok, tag }` when a signed-in match was kept; `share`'s
  `tag`; the export's account, pitches and each match. Deleting an account keeps its tags'
  rows as `{ kind, gone }`, with no account, so they are never used again and find nothing.

| Call        | Method | Query | Answer                                   |
| ----------- | ------ | ----- | ---------------------------------------- |
| `tag/<TAG>` | GET    |       | `200 { kind, tag, ... }` or `404 no-tag` |

The tag with or without `#` (`%23`), any case. No session is needed; with one, the answer
adds `withYou`, the games the session's account shared with a player (never otherwise
changed). 120 an hour from one network (`429 slow-down`). The answer by `kind`:

- `player`: `{ player: { tag, name, king, country, city?, adorn?, badges?, earned?,
pitches, pitchList, pitchesTotal, withYou? } }`, what the card already shows the
  players on a pitch (`pitches` its `p`), never the account id or address.
  `pitches` are each pitch's typed name, else its tag; the signed card (`card.ts`
  `pitchesOf`) takes only names the game makes until the pitch server takes these too.
  The 3.0 polish (2026-12-11) adds, beside the fields the 3.0 apps read unchanged:
  `city` `{ name, region }`, whenever the player's card has one, to anyone (the
  owner, 2026-12-23: a city is optional, and seen by everyone in the game); saving the card with `city` null removes it; `earned`, `{ <badge id>: ms }`,
  when each badge reached the level `badges` shows; `pitchList`, the same Open and Open
  nearby pitches whole, `{ tag, name, scene, games, made, code }` (`games` the player's
  there in every mode, `made` true for one they made), their most games first, at most 3,
  never one that faded and never a Backyard; `pitchesTotal`, how many there are; and `withYou` (absent signed out, for
  the player themself, or 0).
- `pitch`: `{ pitch }`, its card (`pitch/<code>`'s, without `code`, `point` and `mine`)
  with `join`, true for an Open or Open nearby pitch that has not faded, and `players`.
  Only then does it carry `code`: an Invite only pitch shows its name and mode, never its
  code, and nobody's PIN.
- `game`: `{ game: { tag, n, at, sealed, pitch, result, players, expired }, replay }`.
  `pitch` is `{ tag, name }` (null for a shared match), `result` the kept result
  (`replay`'s), `players` each seat `{ side, name, tag, bot, level?, gone?, withYou? }`
  (a guest has a null tag; a bot `bot: true`, `level` its level and the name "<Level>
  Bot", "Club Bot", or "Bot" when the level is not known; an account deleted since
  `gone: true` and a null name), and `replay` the kept replay while it is open ("The
  replay window"), else null with `expired` true. A device match has no replay and
  `expired` true. It never carries a pitch code.

An unknown tag, a deleted account's and a Quick Pitch's are `404 no-tag`; through
CloudFront that 404 arrives as the site's `/404.html` ("Refusals"), so a client reads the
status, not the body. Closed like the account calls (`503 accounts-off`).

## Pitch places

A pitch's maker can give it a place (Jamie, 2026-12-08; the plan's "Pitches near me"): a
generated name, its scene, where it is, and whether it is listed for "near me". A pitch
is unlisted by default. `social.ts` is the code.

Where it is is a point, not a town (Jamie, 2026-12-09: "for players having a city the way
we are doing it today works. For pitches though I think those need to be location based
using coordinates"). The web takes it from the device's location (USE MY LOCATION) or a
town from the city search, whose point it sends; the api keeps `[lat, lon]` rounded to
0.01 degree (about 1 km north to south, less east to west: which part of town, never a
house), and tells it only to the place's maker.

| Call                 | Method | Body or query                                          | Answer          |
| -------------------- | ------ | ------------------------------------------------------ | --------------- |
| `pitch/<code>/place` | GET    |                                                        | `200 { place }` |
| `pitch/<code>/place` | PUT    | `{ name, scene, point: { lat, lon }, listed, proof? }` | `200 { place }` |

`place` is `{ code, name, scene, point, listed, regulars, games, last, mine }`: `point`
`{ lat, lon }` to 0.01 degree for its maker's session and null for anyone else,
`regulars` the signed-in players who have played there,
`games` the matches finished there since it had a place, `last` when the last ended
(epoch ms, or null), `mine` true only for its maker's session. Anyone with the code reads
it (`404 no-place` before it has one), as anyone with the code can open the pitch; it
never names its maker.

`PUT` needs a session (`401 signed-out`). `name` must be one of the engine's pitch names
(2.1, themed to each scene: every name in `backend/pitch-server/pitch-names.json`, which
`tools/names-words.mjs` writes from the vendored engine and `check` holds to it), or a
team name a page from before 2.1 made (`pitchNameValid`), else `400 bad-name`. `scene` is
a scene id (`400 bad-scene`), `listed` a boolean (`400 bad-message`), and `point` an
object whose `lat` (-90 to 90) and `lon` (-180 to 180) are numbers (`400 bad-point`). A
body without `point` but with `town`, as the web sent before points (1.47 and earlier), is
taken when the town comes back from the city search as it is, as that town's point
(`400 bad-point` otherwise; the search not answering is `503 unavailable`). The account
limit on changes applies (`429 slow-down`).

**Who the maker is.** Until player cards ride on the pitch (protocol revision 3), the pitch
cannot tell the api which account made it, and a member id is not a credential. So the
pitch server's `open` push carries `maker`, a commitment to the key of the member whose
join made the pitch (PROTOCOL.md "Pushes"), kept on the pitch's `open` item. Only the
device that made the pitch holds that key (every client keeps its member key per pitch),
and it proves it without sending it:

- `proof` = sha256, hex, of `throwing-wood maker <code> <member key>` (UTF-8);
- the commitment = sha256, hex, of the proof's 64 hex characters.

The first signed-in account to send a `proof` whose sha256 is the commitment becomes the
place's maker (`makerProof` and `makerCommitment` in `social.ts`); from then on only that
account changes the place, with or without the proof (`403 not-maker` for anyone else,
and for a pitch whose `open` has no commitment: made before the pitch server sent one, or
its 30 days gone). The api keeps neither the key nor the proof. Once cards come, the pitch
can name the maker's account in a signed push and the proof is not needed.

A place stays with its code. Deleting the maker's account takes the place off the map and
leaves it without a maker; its name stays (it shows in the lobby), and the maker's device
can claim it again from a new account with the same proof.

## Pitches near me

| Call           | Method | Query        | Answer                    |
| -------------- | ------ | ------------ | ------------------------- |
| `pitches/near` | GET    | `?lat=&lon=` | `200 { pitches: [near] }` |

`lat` and `lon` are the device's location (the web asks for it only on USE MY LOCATION,
or when the browser already allows it), rounded to 0.01 degree, used for the search and
not kept. Without them the session's card's city is the point; with neither,
`400 bad-place`. A faded pitch is left out. `near` is `{ code, name, scene, km, regulars, games, last }`, listed
pitches only, nearest first, at most 50; `km` is rough: the caller's
point and the pitch's are each moved to a grid of 0.1 degree (about 10 km) and the
distance between them told in tens of kilometres, at least 10, so everyone in one town is
told the same. A pitch's place never says its town or its point to anyone but its
maker. The map is in cells of whole degrees (an area is
`<floor lat>:<floor lon>`, "44:-94"): a listed pitch has one row in its point's cell, and
a search reads the cell of the point and the eight around it, so it finds every listed
pitch within about 111 km (less east to west far from the equator), and some further.
Searches from one network: 120 an hour (`429 slow-down`). No session is needed: listing
needs an account, opening a pitch does not.

## The list of pitches

Pick a pitch (Jamie, 2026-12-11, "One list of pitches"): one list, ranked here, behind the
Backyard (the one-device matches, which the client draws itself).

| Call           | Method | Query                                                  | Answer                                          |
| -------------- | ------ | ------------------------------------------------------ | ----------------------------------------------- |
| `pitches/list` | GET    | `?filter=&q=&scene=&level=&variant=&lat=&lon=&cursor=` | `200 { pitches: [row], next, total, fallback }` |

No session is needed; a session makes the list personal. 600 calls an hour from one
network (`429 slow-down`).

- `filter`: `all` (the default), `playing` (someone playing now), `need` (an Open pitch
  with someone waiting and a seat free), `yours`, `following`, `played`, `house`, `near`,
  `new` (made in the last 7 days). `yours`, `following` and `played` need a session
  (`401 signed-out`); `near` needs `lat` and `lon`, or the session's card's city, as
  `pitches/near` does (`400 bad-place`). Anything else is `400 bad-filter`.
- `scene` narrows any filter to one scene. `q`, 40 characters at most (`400 bad-query`),
  narrows to names containing it, case and accents ignored ("cafe" finds "Café").
- `variant`: `any` for every pitch, a mode's id for those where it is played, `kubb` or none
  for those where Kubb is. A row where a mode is played has `variant`, and `game`. Who is on a
  pitch says what is played there now; with nobody on, its record does.
- `level`, `beginner`, `club` (the default) or `pro` (`400 bad-level`): the house ranked
  high.
- 20 rows a page; `next` is an opaque cursor for the next page, or null
  (`400 bad-cursor` for one this call did not give). The cursor tracks rows already
  shown across live ranking changes. Long continuations expire after 30 minutes.
  `total` is how many the filter
  found. `fallback` is the house at `level`, a row, given only when `need` found none;
  otherwise null.

What is listed: every lasting Open and Open, nearby pitch that has not faded; the three
houses, one row each; and, signed in, the viewer's own made, followed (by a tap) and
played pitches, Invite only among them (at most 200 of those, the most recent). Never a
Quick Pitch.

A `row` is `{ code, tag, name, scene, mode, house, level, pin, quick, players,
watchers, seats, free, state, score, friends, games, last, made, faded, fadesAt, km?,
mine, followed, played, playedAt?, why }`:

- `playedAt` is the signed-in viewer's last game on this pitch in epoch ms,
  or null when unknown. `last` remains the last game by anyone.

- `players`, `watchers`, `seats`, `free`, `state` (`waiting` or `playing`) and `score`
  are the pitch server's, now (below). A pitch nobody is on is 0 and 0, `waiting`, and
  `seats`, `free` and `score` null.
- `house` is true for a house: its `name` is the house's ("Sapling Meadow", "Clubhouse
  Green", "Baseline Grounds"), `level` its level, `code` the copy a newcomer should open
  (the pitch server's `houseFor`), and `players` and `watchers` everyone on any copy.
  Another pitch's `level` is the level of its bots now, or null.
- `friends`: up to 3 `{ name, tag }`, the accounts on the pitch now that the viewer has
  shared a game with (`with#`); empty for a guest.
- `km`, under `near` only: tens of kilometres, at least 10, as `pitches/near` tells it.
- `faded` is false (a faded pitch is not listed); `fadesAt` when it will fade, null for a
  house.
- `why` says where the row is ranked: `friends`, `yours`, `following`, `need`, `house`,
  `busy`, `played`, `new` or `open`.

The ranking, signed in: friends playing now; yours or followed with someone on; Open with
a free seat and someone waiting; the house at `level`; busy and watchable; played or
followed, most recent first; the other houses; the rest, the busiest then the most
recent. A guest: busy with a free seat; the house at `level`; busy and watchable; the
other houses; the rest. Ties go to the most recent game (then the houses Beginner, Club,
Pro).

**The index.** The list reads one partition of the accounts table, `list#open`: a row
for each lasting Open or Open, nearby pitch, `{ name, fold, scene, mode, made, last,
games, tag, pin, reopened? }` (`fold` the name as `q` matches it). It is written when the
pitch is made, refreshed at each kept game and scene change, rewritten when the pitch is
opened again and deleted when its stakes are pulled up; fading is worked out when it is
read. The client function reads the partition at most once every 30 seconds, so a new
pitch may take that long to show to others. `tools/list-backfill.mjs` wrote the rows for
the pitches made before it (a dry run by default, `--write` to write; it only adds rows).

**Who is on now.** The client function reads the pitch server's `GET /live` (PROTOCOL.md
"live"), signed with the card key (`x-live-at`, `x-live-signature`; pitch server 34 and later), at most
once every 5 seconds, waiting at most 2.5 seconds. A failed read (a 404, a timeout, no
key) is a `warn` line in the log and a list ranked without it; the call never fails for
it. The same read fills a pitch record's `on` (players and watchers now; 0 for a pitch
nobody is on, null without a read).

## Watch a pitch

The plan's "Watch a pitch" (Jamie, 2026-12-08), called Follow in the game: a signed-in
player follows pitches, and when a player comes to one, each of their devices says so.
Since 2026-12-19 (Jamie: "I could not see any way in the game to 'follow' a pitch and get
a push notification when a player comes to the pitch") the push names the player who
came, browsers get it too (Web Push), and the web's lobby has FOLLOW in its head. Naming
the player replaces the 2026-12-08 rule (the pitch, never a player); Jamie kept it on
2026-12-20: "Keep the player name in the push".

| Call                     | Method | Body                                   | Answer                        |
| ------------------------ | ------ | -------------------------------------- | ----------------------------- |
| `account/watch`          | GET    |                                        | `200 { watching: [watch] }`   |
| `account/watch/<code>`   | PUT    |                                        | `200 { watch: { code, at } }` |
| `account/watch/<code>`   | DELETE |                                        | `204`                         |
| `account/device`         | PUT    | `{ token, platform, sandbox?, keys? }` | `204`                         |
| `account/device`         | DELETE | `{ token, platform? }`                 | `204`                         |
| `account/device/web-key` | GET    |                                        | `200 { key }`                 |

All but `web-key` need a session. `watch` is `{ code, name, scene, at, auto }`, the name and scene from
the pitch's place (null without one). A faded pitch (90 days without a game, or its
stakes pulled) leaves the list and is not counted against the 50; its `watch#` row stays.

**Following only on a tap** (Jamie, 2026-12-11, the 3.0 polish). A pitch is followed only
by `PUT account/watch/<code>`: playing there follows nothing. From 2026-12-09 to 12-11
playing on a pitch watched it on its own (a `keep` push, or a seat claimed); those
`watch#` rows carry `auto: true` and stay as history, but they are "Played on", not
"Following": `account/watch` and `account/pitches`' `followed` leave them out, they are
not counted against the 50, and no lobby push goes to them (only the export lists them,
with `auto`). A tap on one makes it a follow. `DELETE account/watch/<code>` still leaves
an `unwatched#<code>` row; `PUT` takes it away. An account follows at most 50 pitches
(`400 too-many`); following one again changes nothing.

A pitch with a PIN is followed only by someone it let in ("Pitches with a PIN"), else
`403 pin`; a follow made before that rule is told nothing until the pitch lets them in.
Someone the host took off the pitch loses their follow and cannot follow it again
(`403 taken-off`). An app that knows neither code says it could not and to try again.

**Devices.** One call for every platform, `platform` one of (`400 bad-platform`):

- `ios`: an iPhone or iPad. `token` is its APNs token in hex (`400 bad-token`), `sandbox`
  true for a build Xcode signed for development. The Apple TV and Vision Pro get no pushes.
- `android`: an FCM registration token (`400 bad-token`).
- `web` (2026-12-19): a browser's Web Push subscription. `token` is its `endpoint`, an
  https URL on a browser vendor's push service (Google's `fcm.googleapis.com`, Mozilla's
  `updates.push.services.mozilla.com`, Apple's `*.push.apple.com`, Microsoft's
  `*.notify.windows.com`; anything else is `400 bad-token`, so the push function only ever
  calls those), and `keys` its `{ p256dh, auth }` (`PushSubscription.toJSON().keys`,
  base64url; `400 bad-token` without them).

A token belongs to one account: signed in to another, it moves. An account keeps 10; an
eleventh replaces the oldest. `DELETE` takes the token off (`platform` as it was put,
`ios` when left out); the web does it on SIGN OUT, before the session ends. Each is a
`device` product line (`platform`, `on`).

`GET account/device/web-key` is the VAPID public key a browser subscribes with
(`PushManager.subscribe`'s `applicationServerKey`), or `503 push-off` while the key pair
is not made ("The keys"): then the web follows without offering notifications.

**Asking.** Every client asks the device for permission on the first tap of FOLLOW, never
at launch, and follows whatever the answer: a player who said no still follows (the
pitch is under Following), and the web says how to turn them on. The web asks from the
tap itself, before any network call, as browsers require.

**The pushes.** The pitch server sends the push function a signed `lobby` push when a
player comes to a pitch's lobby (new to it, or back after ten minutes away, no match
running), at most one a pitch a minute ("Pushes", PROTOCOL.md "Watch a pitch"); `who`, the
player who came by the lobby's name for them (pitch server 41), is left out when it is not
a name the game shows. For each of the pitch's followers, the earliest 200, that follows
it by a tap (not an `auto` row) and has a device: one push on each of their devices,
unless they were pushed about this pitch in the last hour (a conditional write on the
follower's row, so two pushes at once push once) or are on the pitch. A follower with no
device is not counted as pushed and keeps its hour. Who is on the pitch is the push's
`accounts`: the accounts of the signed-in players connected to it, from their cards
(PROTOCOL.md section 3b); without cards it is empty and the hour is the only guard.

The words (`pushText` in `social.ts`), the pitch's name from its place ("a pitch you
follow" without one), its level the last match's bot played (Beginner, Club or Pro; left
out when none did):

| When                             | Text                                                                   |
| -------------------------------- | ---------------------------------------------------------------------- |
| `who`, one player on             | `Calm Cedar is on Driftwood Cove (Club). Tap to join.`                 |
| `who`, more on                   | `Calm Cedar came to Driftwood Cove (Club), 3 players on. Tap to join.` |
| no `who` (an older pitch server) | `2 players on Driftwood Cove (Club). Tap to join.`                     |

Each platform's push carries the text and the pitch's code, for the device to open the
pitch (`/p/<code>` on the web):

- **Apple**: an alert to `api.push.apple.com` (`api.sandbox.push.apple.com` for a sandbox
  token) over HTTP/2, token-based (a JWT signed ES256 with the push key, for the Team ID,
  made again every 50 minutes; the key is read however it was pasted, escaped line breaks
  and all), `apns-topic` the apps' bundle id, collapsed and grouped by the pitch, good for
  ten minutes, `{ aps: { alert: { body }, sound, thread-id }, pitch }`. A token Apple
  answers 410, or 400 `BadDeviceToken`, `Unregistered` or `DeviceTokenNotForTopic`, is
  deleted. Without the Team ID and topic no Apple push goes.
- **Android**: FCM HTTP v1, a data message `{ pitch, text }`, high priority, ten minutes,
  collapsed by the pitch (`fcm.ts`); the app shows it. A token FCM answers 404
  `UNREGISTERED` is deleted. Without `FCM_SERVICE_ACCOUNT` none goes (`unconfigured`).
- **Web**: Web Push (`webpush.ts`): the JSON `{ title: "Kubb: Throwing Wood", body, pitch }`
  encrypted for the subscription (RFC 8291, aes128gcm) and posted to its endpoint with a
  VAPID JWT (RFC 8292, ES256, subject `https://throwingwood.com/support/`), `TTL` ten
  minutes, `Urgency: high`, `Topic` the pitch's code (a newer push replaces one not yet
  shown). The service worker shows one notification a pitch and opens `/p/<code>` (or
  brings forward a window already there) on a tap. An endpoint answered 404 or 410 is
  deleted. Without the VAPID pair none goes.

Without the accounts table the push function takes a `lobby` push and sends nothing
(`kept: false, why: "off"`). The `watch-push` product line counts what happened, never
who ("Logs").

**Regulars.** A `keep` push (a match finished) adds one to its pitch's place's `games` and
sets `last`. For each signed-in player it names (`body.accounts`, the seats' accounts of
PROTOCOL.md section 3b, `{ A: [acct | null], B: [...] }`, read by `seatAccounts` in
`social.ts`: each account once, the empty seats left out), it counts that player's games
there, and their first match on a pitch with a place makes them a regular: one
transaction marks their `player#` row `counted` and adds one to the place's `regulars`,
so a player who played before the pitch had a place is counted at their next match
after it has one, and never twice. Deleting an account takes one off `regulars` only for
a row marked `counted`, and never below none. A match with no signed-in seat makes no
regulars. A keep sent again counts nothing twice; a failed count fails the delivery.
On redelivery each count and its receipt commit together. The two friend counts
share one transaction. Only matches marked for this scheme resume social writes,
so a duplicate from before this change cannot count again. Changing a place writes only the fields its maker edits
(an update, never the whole row), so a keep's counts made at the same time are kept.

The card key, `throwing-wood/card-key`, is the pitches stack's own (`CardKey`, generated
by Secrets Manager, never copied by anyone): the client function reads it
(`CARD_KEY_ARN`, cached five minutes like the push secret) to sign card tokens, and
`backend/pitch-server/deploy.sh` puts it on the pitch Worker as `CARD_KEY` to check
them. The push function has no grant to it. Rotating it ends every card in flight: the
pitch takes cards signed with the new key only once the Worker is deployed again, so
rotate it, deploy the Worker at once, and expect players who join in between to join as
guests (`why: "invalid"`) until their next token.

## Your games

The 3.0 polish (2026-12-11): a signed-in player's games, on any pitch and in the
Backyard, and the accounts they played with.

| Call            | Method | Query    | Answer                        |
| --------------- | ------ | -------- | ----------------------------- |
| `account/games` | GET    | `cursor` | `200 { games: [game], next }` |

A session is needed (`401 signed-out`). 20 a page, newest first; `next` is an opaque
cursor for the next page (`400 bad-cursor` for one this call did not give), null on the
last. 120 pages an hour an account (`429 slow-down`). `game` is `{ tag, at, kind, won,
pitch, with, vs }`:

- `kind` `pitch` (a seat in a game on a pitch), `device` (a signed-in match on one
  device: the Backyard, the `game` call) or `watched` (watched on a pitch to its end,
  signed in);
- `tag` the game's tag, `at` when it ended (epoch ms), `won` true or false once the
  result is verified, else null (always null for `watched`);
- `pitch` `{ tag, name, scene, code, faded }`, or null for a device game; `code` only
  while the pitch has not faded and is not a Quick Pitch that ended (taken as 24 hours
  with no game and no opening);
- `with` the players on the account's side but itself, `vs` the other side's (for
  `watched`, `with` is empty, `vs` is side A then B and `split` the number of side A's
  players at its start, since 2026-12-11). A player is `{ name, king, tag,
bot, gone }`: an account by its card (and `gone: true`, a null name and the tag it had
  once it is deleted); a bot `"<Level> Bot"` with `bot` its level and no tag; a guest by
  its generated name, no tag.

**Account-bound recordings and guest transfers.** For signed-in solo matches and guest games on sign-in, clients may include `forAccount` (the account id)
beside `g` in `POST game` or beside the proof in `POST account/claim`. The session
still determines the player. A mismatch returns `409 account-changed`. For these
transfers `game` succeeds only after the account log write, otherwise it returns
`503 unavailable` even if the private recording succeeded. A client may retry an
interrupted transfer later that day for the same account. A claim accepted with
202 already belongs to its player.

A bound game may also return `reward: {amount, balance, preview}`. The amount is
the match payment, including zero, stored as `paid` on the match row in the same
transaction as the balance. A retry returns that same amount with the current
balance. If absent (including older matches), omit the chips row on the end card.
Never infer the payment from ledger order or a device clock.

**The rows.** Each game is a row in each account's log (`acct#<id>` `log#<at>#<game>`),
written whole on its key, so writing it again changes nothing:

- a `keep` push (the push function's `watch.keep`, including a resumed delivery)
  writes a `pitch` row for each seat account and a `watched` row for each account in its
  `watched` (the signed-in members who watched the match at some point, at most 50
  account ids, else none; pitch server 33 to 42 named only the observers on as it ended), a Quick Pitch's games too.
  A seat account never gets a `watched` row for the same game. Each seat is `{ acct, tag }`,
  `{ bot }` (its level), `{ name }` (a guest's generated name) or `{}`.
- the verify (`verify`, once the result is checked) sets `won` on each seat account's
  row and each claimed seat's.
- a seat claimed (`account/claim`, 200 or 202) writes that account's row, with `won`
  when the match is verified already.
- a signed-in match on one device kept for badges (`game`) writes a `device` row, keyed
  on the match, so sending it again writes the same row.

**Friends** are the accounts you shared a game with, on any side (Jamie, 2026-12-11). At
each keep (and a claimed seat) every pair of distinct seat accounts adds one to both
`acct#<a>` `with#<b>` and `acct#<b>` `with#<a>` (`{ games, last }`). A watcher is not a
friend. They rank a pitch high on the list of pitches.

Verification can return the badge facts from the same replay (engine feature
`verifiedFacts`). Earlier reel function builds and retries with an existing verdict use the
separate facts call. Each match and its season counts commit together. Recounts
compare the match generation and badge revisions before replacing saved levels.
A claim interrupted before its log and friends are complete can resume with the
same proof and account.

## A game's score sheet

For Kubb: Pitchside (Jamie, 2026-12-12): a game in a signed-in player's own log ("Your
games") as Planet Kubb Notation, the text the match's own engine writes (`sheet()`).

| Call            | Method | Query        | Answer                    |
| --------------- | ------ | ------------ | ------------------------- |
| `account/sheet` | GET    | `game=<TAG>` | `200 { tag, name, text }` |

`game` is the game's tag ("Tags"), with or without its `#`, in any case (`400
bad-message` when it is missing). A session is needed (`401 signed-out`). Only a game in
the caller's own log answers: a pitch seat, a watched game or a device game; any other
tag, or one that is not a game, is `404 no-game`. `tag` is the game's (`#XXXXXXXX`),
`name` the engine's file name for it (`<date>-<time>-<a>-v-<b>.txt`) and `text` the
sheet. `404 no-sheet` when there is none to be had: a pitch game whose kept replay is gone
(a year) or on an engine no longer carried, a Kid match, a log that does not play again or a name the engine does not allow (it plays
with `names: "check"`, as the verify does),
or a device game kept before 2026-12-12 (its row has no `record`). The games bucket, the
table or the reel function failing is `503 unavailable`. 120 an hour an account (`429
slow-down`).

- **A pitch or watched game** is played again from its kept replay.
- **A device game** is read from its recording in the private games bucket (the log row's
  `record`, a key under `games/browser/`). The recording's own `file`, when the device
  sent one (the web does), is the sheet; otherwise the start and actions are played again.
- **Playing again** is the reel function's, which carries the engines: `{ sheet: <replay
or { engine, start, actions, hashes }> }`, synchronous like the share checker,
  answering `{ ok: true, engine, name, text }` or `{ ok: false, why }` (`shape`,
  `engine`, `kid`, `does-not-replay`, `no-sheet`, `engine-error`;
  `backend/reels/sheet.ts`). A refusal is `404 no-sheet` (an `engine-error` is logged
  too); no answer, or one the api does not know, is `503 unavailable`.
- **Kept privately**: an answer is cached on the account (`acct#<id>` `sheet#<TAG>`, at
  most 300 KB), so asking again plays nothing. It goes with the account and is never
  exported. Nothing is logged that says who asked, and there is no product line.

## The accounts table

`throwing-wood-accounts` (the pitches stack's `AccountsTable`), kept apart from the
pitches table: on demand, pk and sk, TTL on `exp` (seconds), point-in-time recovery on,
kept if the stack goes. The client function's role reads and writes it; the push
function's reads and writes only the rows Watch a pitch needs, a kept game's tag and its
pitch's row on the list (pk `pitch#`, `acct#`, `device#`, `tag#`, `list#`: never an
address, a login or a limit). A row
without `exp` never expires. Hashes are sha256, hex, of a kind and the value
(`hash("email", address)`).

| pk                    | sk                                                     | What                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acct#<id>`           | `email`                                                | `{ email, newsletter, listed, created }`: the address, the newsletter's box, whether this account put it on the list                                                                                                                                                    |
| `acct#<id>`           | `card`                                                 | `{ name, king, city, country, point, changed }`                                                                                                                                                                                                                         |
| `acct#<id>`           | `active`                                               | `{ primary?, tv?, pitchside?, gen?, use?, useAt?, usePitches? }`: TV and Pitchside session keys (and a primary one from before 2026-12-19), null when revoked; `gen` the sign-out generation; `use`, `useAt` and `usePitches` the device in use ("The device in use")   |
| `acct#<id>`           | `session#<hash>`                                       | `{ made, used, exp, tv?, pitchside?, slotted?, multi?, gen? }` (seconds): a session, by its token's hash; `multi` a phone's or browser's from 2026-12-19, valid while `gen` is the account's                                                                            |
| `email#<hash>`        | `acct`                                                 | `{ id }`: which account an address signs in to                                                                                                                                                                                                                          |
| `login#<hash>`        | `link`                                                 | `{ email, th, ch, newsletter, tries, exp, intent? }` for 15 minutes, or `{ th, createVia, proofAt, newsletter, exp }` while waiting for CREATE PLAYER. `th` hashes the token or creation proof, `ch` the code                                                           |
| `login#<hash>`        | `token`                                                | `{ eh, exp }`: a link's token, to its address's login                                                                                                                                                                                                                   |
| `limit#<what>#<hash>` | `<window>`                                             | `{ n, exp }`: a limit's counter                                                                                                                                                                                                                                         |
| `acct#<id>`           | `watch#<code>`                                         | `{ at, auto? }`: a pitch the account follows (`auto` when playing there added it, 2026-12-09 to 12-11: "Played on", not a follow)                                                                                                                                       |
| `acct#<id>`           | `with#<id>`                                            | `{ games, last, tag }`: an account it shared games with (a friend), the games and the last one's end, the other's tag when written ("Your games")                                                                                                                       |
| `acct#<id>`           | `log#<at>#<game>`                                      | `{ at, kind, pitch?, made?, n?, gtag, side, won, seats, rev? }`: a game in the account's log, `at` 13 digits, `<game>` `<code>#<made>#<n>` or `device#<match>` ("Your games"); a claim merges into the row by its `rev`; a device row's `record` is its recording's key |
| `acct#<id>`           | `sheet#<TAG>`                                          | `{ tag, name, text, at }`: a game's score sheet, cached ("A game's score sheet")                                                                                                                                                                                        |
| `acct#<id>`           | `unwatched#<code>`                                     | `{ at }`: a pitch the account stopped watching; playing there does not watch it again                                                                                                                                                                                   |
| `acct#<id>`           | `device#<hash>`                                        | `{ token, platform, sandbox, at }`: a device's push token, by its hash                                                                                                                                                                                                  |
| `acct#<id>`           | `backyard`                                             | `{ code, name, at }`: the account's Backyard, and the name it has ("Backyards")                                                                                                                                                                                         |
| `acct#<id>`           | `made#<code>`                                          | `{ at }`: a pitch the account made (3.0), or whose place it made                                                                                                                                                                                                        |
| `acct#<id>`           | `played#<code>`                                        | `{ at }`: a pitch the account is a regular on                                                                                                                                                                                                                           |
| `acct#<id>`           | `match#<code>#<made>#<n>`, `match#device#<id>`         | `{ rec, at, t }`: a kept match's seat record, `t` when the match ended (since 2026-12-10) (the engine's `badges.facts`, the member id taken out) ("Badges")                                                                                                             |
| `acct#<id>`           | `badge#<id>`                                           | `{ id, count, level, earned, changed }`: a badge, its level never lowered                                                                                                                                                                                               |
| `acct#<id>`           | `first#<badge>`                                        | `{ at, late? }`: the account's place in a first-N badge's line, or `late` when it came after the line was full                                                                                                                                                          |
| `acct#<id>`           | `modes`                                                | `{ modes, ended?, at }`: the game modes the account may play, and when each it had was taken away ("Modes")                                                                                                                                                             |
| `acct#<id>`           | `language`                                             | `{ language?, deviceLanguage? }` private choice and message fallback ("Language")                                                                                                                                                                                       |
| `acct#<id>`           | `turn-notices`                                         | `{ off: true }` on an account that turned "your turn" notices off ("Modes", "Your turn")                                                                                                                                                                                |
| `acct#<id>`           | `mode-made#<code>`, `mode-played#<code>`               | `{ at }`: a game mode's pitch the account made, or has played on ("Modes")                                                                                                                                                                                              |
| `acct#<id>`           | `mode-game#<variant>#<started>#<code>#<made>#<n>`      | `{ variant, game?, pitch, made, n, started, side, seats, over, at?, winner?, how?, actions?, asked?, asks?, checked?, facts?, rev?, engine?, paid?, parts?, badges? }`: a game mode's match the account has a seat in, from its start ("Modes")                         |
| `acct#<id>`           | `mode-game#<variant>#<started>#home#<id>`              | The same for a match from Home, written whole once it is sent: `pitch` and `n` null, `home` its id and `record` its recording ("Modes", "Games from Home")                                                                                                              |
| `acct#<id>`           | `mode-chips#<variant>`                                 | `{ streak, n, ends, rev }`: a game mode's own day of paid games and run of wins (`mode-chips#<variant>#<game>` for a game that pays by its own entry); the balance is the `chips` row's ("Modes")                                                                       |
| `acct#<id>`           | `chips-stop`                                           | `{ at, reason }`: this account earns no chips from matches or badge levels ("Chips", "An account that earns none"); `reason` is the operator's, and no call answers it                                                                                                  |
| `acct#<id>`           | `mode-badge#<id>`                                      | `{ id, count, level?, earned, told?, changed, rev }`: a game mode's badge the account has begun, apart from Kubb's `badge#` rows ("Mode badges")                                                                                                                        |
| `list#checked`        | `engine#<minor>`                                       | `{ record, at }`: the last match from Home to pass its check on that engine, by its recording's key alone ("Paid at once, checked after"); it names nobody                                                                                                              |
| `first#game#<id>`     | `paid`                                                 | `{ at }`: a match on one device, Kubb's or a game mode's, that has been paid for ("A device match"); it names no account                                                                                                                                                |
| `modes`               | `acct#<id>`                                            | `{ at }`: a flagged account, for the operator's list ("Modes")                                                                                                                                                                                                          |
| `first#<badge>`       | `line`                                                 | `{ n }`: how many have a first-N badge, never past its `n`                                                                                                                                                                                                              |
| `acct#<id>`           | `channel#<channel>`                                    | `{ at }`: when an app of that build channel (`testflight`) first said so                                                                                                                                                                                                |
| `acct#<id>`           | `badges`                                               | `{ levels, adornment, b, at }`: the summary the card token carries                                                                                                                                                                                                      |
| `acct#<id>`           | `chips`                                                | `{ balance, streak, n, ends, badges, tz, rev }`: the balance, the wins in a row, the running day's paid matches and its end (ms), the badge levels paid (or passed over while stopped), the player's zone ("Chips")                                                     |
| `acct#<id>`           | `chips#<at>#m#<match>`, `chips#<at>#b#<badge>.<level>` | `{ at, kind, amount, ... }`: a payment, `at` 13 digits (ms), `<match>` the kept match row's key after `match#` ("Chips")                                                                                                                                                |
| `acct#<id>`           | `chips#<at>#e#<emote>`                                 | `{ at, kind: "emote", amount, emote }`: an emote bought, `amount` negative ("Emotes")                                                                                                                                                                                   |
| `acct#<id>`           | `chips#<at>#g#<gift>`                                  | `{ at, kind: "gift", amount, gift, emote? }`: a gift received ("Gifts")                                                                                                                                                                                                 |
| `acct#<id>`           | `gift#<gift>`                                          | `{ id, chips, emote?, title, message, from?, until?, made, paid? }`: a gift for this account alone, `paid` when received (tools/chips-gift.mjs, "Gifts")                                                                                                                |
| `acct#<id>`           | `gifted#<gift>`                                        | `{ gift, at, chips, emote, title, message, own?, seen? }`: a gift received, once (a config gift's or the account's own), `seen` when a device said so ("Gifts")                                                                                                         |
| `acct#<id>`           | `emotes`                                               | `{ owned, fav, rev }`: the emotes bought (the free eight are not written) and the quick eight chosen ("Emotes")                                                                                                                                                         |
| `acct#<id>`           | `emote-use`                                            | `{ "<emote>": count }`: the emotes the player sent, for all time ("Emotes")                                                                                                                                                                                             |
| `acct#<id>`           | `season#<yyyy-mm>`                                     | a month's counts, added once a match (kept for the seasons to come)                                                                                                                                                                                                     |
| `pitch#<code>`        | `facts#<made>#<n>`                                     | `{ seats, ... }`: a verified match's seat records, waiting for a claim; eight days                                                                                                                                                                                      |
| `pitch#<code>`        | `claim#<made>#<n>#<side><seat>`                        | `{ acct, at, beta? }`: a claimed seat; eight days                                                                                                                                                                                                                       |
| `pitch#<code>`        | `pair#<made>#<n>#<hash>`                               | `{ exp }`: two accounts made friends by a claimed seat in that game (a hash of the pair, never an id), so claims at once count the pair once; eight days                                                                                                                |
| `device#<hash>`       | `acct`                                                 | `{ id }`: which account a push token is with                                                                                                                                                                                                                            |
| `pitch#<code>`        | `place`                                                | `{ name, scene, town, point, area, listed, maker, games, last, regulars, changed }` (`town` null since points; older rows keep theirs); the 3.0 record adds `made`, `mode`, `quick`, `pin`, `pinSalt`, `pinHash`, `faded`, `opened` (a Quick Pitch's first opening)     |
| `pitch#<code>`        | `emote-use`                                            | `{ "<emote>": count }`: the emotes sent on a pitch with a record, for all time ("Emotes")                                                                                                                                                                               |
| `pitch#<code>`        | `emotes#<made>#<k>#<hash>`                             | `{ exp }`: a push's emotes counted for one account or the pitch (a hash of which, never an id); 30 days                                                                                                                                                                 |
| `pitch#<code>`        | `turn#<made>#<n>#<seq>#<id>`                           | `{ exp }`: this account was told of this turn of a mode's match; gone in a day                                                                                                                                                                                          |
| `pitch#<code>`        | `watcher#<id>`                                         | `{ at, pushed }`: who watches the pitch, and when they were last pushed (seconds)                                                                                                                                                                                       |
| `pitch#<code>`        | `player#<id>`                                          | `{ games, first, last, counted }`: a regular (`counted` once the place's `regulars` holds them)                                                                                                                                                                         |
| `near#<area>`         | `pitch#<code>`                                         | `{ point }`: a listed pitch on the map                                                                                                                                                                                                                                  |
| `list#open`           | `pitch#<code>`                                         | `{ name, fold, scene, mode, made, last, games, tag, pin, reopened? }`: a lasting Open or Open, nearby pitch on the list of pitches ("The list of pitches")                                                                                                              |
| `tag#<TAG>`           | `tag`                                                  | `{ kind, acct?, code?, made?, n?, mk?, at }`: what a tag names ("Tags"); `{ kind, gone }` once its account is deleted                                                                                                                                                   |
| `acct#<id>`           | `tag`, `gtag#<match>`                                  | `{ tag, at }`: the account's tag; a device match's                                                                                                                                                                                                                      |
| `pitch#<code>`        | `tag`, `gtag#<made>#<n>`                               | `{ tag, at }`: the pitch's tag; a kept game's                                                                                                                                                                                                                           |

`account/export` carries the account's places (`places`), watched pitches (`watching`,
the `auto` rows too), the pitches it stopped watching (`unwatched`),
devices (`devices`, the tokens with them), the pitches it is a regular on (`regular`) and
the accounts it shared games with (`with`, `[{ tag, games, last }]`, never an id) and its
games log (`games`, `[{ at, kind, pitch, tag, side, won, seats }]`, each seat
`{ tag }`, `{ bot }` or `{ name }`, never an id).
`DELETE account` deletes the watcher rows, the tokens' rows and the regular rows (one
regular fewer on each place), its own `with#` and `log#` rows with the account's (a
partner's `with#` row naming it may stay: every read skips an account that is gone), and takes its places off the map ("Pitch places") before
the account's own rows, its kept matches, badges and seasons among them ("Badges").

## Refusals

`{ "error": <code>, "message": <text> }` with the status: `bad-message` and `bad-pitch`
400, `bad-signature` 401, `forbidden` 403 (an origin not allowed, or a call without the
origin key while the gate is on), `not-found` 404, `method` 405, `too-big` 413,
`too-many` 429 (a day's cap on `game` or `report`), `failed` 500, `unavailable` 503.
The account calls add `bad-email`, `turnstile`, `bad-code`, `bad-name`,
`bad-king` and `bad-city` 400, `signed-out` 401, `expired` 404, `active-elsewhere` 409
("The device in use"), `slow-down` 429 and `accounts-off` 503 ("Accounts"). Badges add `bad-proof` 400, `not-yours` 403, `claimed`
and `not-yet` 409 and `badges-off` 503 ("Badges"). The pitch record adds `bad-mode` and `bad-pin` 400,
`not-owner` 403, `no-pitch` 404 and `fixed` 409 ("The pitch record"). Tags add `no-tag`
404 ("Tags"). Emotes add `bad-emote` and `bad-fav` 400, `chips-off` 403 and `chips` 409
("Emotes"). Following adds `pin` and `taken-off` 403 ("Watch a pitch").
The message is for a person; clients branch on `error`.

Through CloudFront these arrive as the function wrote them: the distribution's error
page (`/404.html`) replaces only a 404 (since the edge change of 2026-12-02; it replaced
a 403 too, so an origin-gate refusal reached the apps as the site's HTML 404 page). An
unknown `/api/` path, the function's one 404, still gets that page: CloudFront's error
pages are the distribution's, not a behaviour's. `/api/*` responses carry the site's
security headers (HSTS, `nosniff`, the Permissions-Policy) like every page.

A 429 with no JSON of this function's comes from in front of it, when the function's 10
concurrent runs are all in use. The clients read either as `too-many` and say to try
again later.

## The origin gate

The function URL is public (it must be, for the pitch server's pushes), and its address
is in this repository. Without a gate anyone could call `report`, `game`, `reel` and
`share` there, round CloudFront and the site's web ACL. So CloudFront adds a key to
every request it forwards to the api origin, as the header `x-throwing-wood-edge`
(`ORIGIN_HEADER` in `checks.ts`), and with the gate on the function refuses every call
but `push` (signed already) that does not carry it: `403 forbidden`, nothing read or
kept. The key is compared in constant time (both sides hashed first). The same five-minute
cache as the push keys bounds rotation even when the old key still matches. An expired
key that cannot be refreshed is refused. The next read can retry after 30 seconds.

The key is the secret `throwing-wood/api-origin-key`, generated by Secrets Manager in
the pitches stack (`OriginKey`). Nobody copies it: the site stack puts it in the api
origin's custom header by a dynamic reference to its ARN (`ApiOriginKeyArn`, which
`tools/infra.mjs` takes from the pitches stack's `OriginKeyArn` output), and the
function reads it at run time with its role's exact-ARN grant (`ORIGIN_KEY_ARN`), only
while the gate is on. Its value is in CloudFront's distribution config, where those who
may read that config can see it.

It is on (`"apiOriginGate": true` in `infra/deployment.json`). It is off unless
configured: `ORIGIN_GATE` is the pitches stack's `OriginGate` (`off` by default), and a
function without it holds to nothing. While off, the `request` line
of every app call says whether the header came (`edge`, never its value). It rolls out
in an order with no outage whichever stack goes first:

1. this code merged (deployed as before: the gate is off, the caps not set);
2. `npm run infra:apply -- pitches` (the key, the grant, the caps; the gate
   still off), then `npm run infra:apply -- site` (CloudFront sends the key: the site
   stack's `ApiOriginHeader` output says `on`);
3. check that the app calls come with it: in Logs Insights on
   `/aws/lambda/throwing-wood-api`,
   `filter message.event = "request" and message.route != "push" | stats count() by message.edge`
   shows only `edge: true` over a day (a site, web or iPhone call is never `false` once
   CloudFront sends the key);
4. a pull request setting `"apiOriginGate": true` in `infra/deployment.json`, then
   `npm run infra:apply -- pitches`. The tool refuses this while the site stack does not
   send the key.

To turn it off: `"apiOriginGate": false` and apply pitches. A changed key reaches the
function on its own (it reads again); CloudFront takes it at the next site apply, so
change it only with the gate off.

## CORS

A request with an `Origin` header is answered only when that origin is in the function's
`ALLOWED_ORIGINS` (the pitches stack's `AllowedOrigins`: the site, `throwingwood.com`, and
the game's host, `play.throwingwood.com`; `http://localhost` and `http://127.0.0.1` were
taken out on 2026-12-04, since a local page talks only to the local api stand-in, which
its CSP holds it to, and `app.throwingwood.com` too, which no client sends), with `access-control-allow-origin: <origin>` and
`vary: origin`. Another origin gets `403 forbidden`. A request with no `Origin` (the
iPhone app, curl) is answered as it is. `OPTIONS` answers the preflight (204, the call's
method, `content-type`, a day's max age). `push` takes no CORS at all.

The site's pages call `/api/*` on their own origin, so the CSP's `connect-src 'self'`
already covers it.

## Pushes

The pitch server's contract (PROTOCOL.md "Pushes to AWS"): `POST` with

- `x-pitch-scope: production`, naming the production Worker's own key;
- `x-pitch-signature: sha256=<hex>`, the HMAC-SHA256 of the raw body under that key;
- `idempotency-key: <pitch>:<made>:<k>`;
- the body `{ "v": 1, "pitch", "made", "k", "topic", "sent", "body" }`, `topic` one of
  `start` (`k` `start:<n>`), `act` (`act:<n>:<seq>`), `keep` (`keep:<n>`), `open`
  (`k` `open`), `lobby` (`k` `lobby:<time>`), `record` (`k` `record:<time>`), `removed`
  (`k` `removed:<time>`), `game` (`k` `game:<time>`), `tally`
  (`k` `tally:<time>`) and `turn` (`k` `turn:<n>:<seq>`).

The function checks the signature over the raw bytes, in constant time, before it
parses anything. A wrong or missing signature is `401 bad-signature` and nothing is
kept. `production` is the only scope taken: a push with any other scope, or with none,
is `401 bad-signature` before its key is read. The dev Worker's `dev` scope and the
unscoped shared key were retired on 2026-12-02 (`docs/PITCH-SERVER.md`, "Signing
keys"), and an envelope that still carries the dev Worker's `"dev"` field is
`400 bad-message`. The push log records the scope.

Each key expires after five minutes even on uninterrupted successful requests.
Concurrent requests share the refresh. A missing or unreadable key returns
`503 unavailable`, including on expiry. A failed or empty read is retried after 30 seconds.

Then, with the envelope checked against its key and the header (`400 bad-message` when
it does not agree; the pitch keeps retrying such a push until a fixed receiver takes
it):

- any topic, with `variant` in its `body` (a game mode's pitch): taken, with what it writes
  kept apart ("Modes"). A `variant` that is not 1 to 16 lower case letters is
  `400 bad-message`.
- `start` and `act`: the signed body byte for byte, gzipped, to
  `games/pitch/<code>/<made, 13 digits>/<n, 4 digits>-<seq, 6 digits>.json.gz` (a start
  is seq 0), only if nothing is there (`If-None-Match: *`), and folded into the pitch's
  state item. An `act` with `over: true` keeps its snapshot as one half of the replay.
- `open` (the pitch was made: `{ pitch, host, maker? }`, `host` the maker's name or null,
  `maker` the commitment of its key, 64 hex, from pitch servers that send it: "Pitch
  places"): the `open` item, `{ made, host, maker? }`, 30 days (as long as the pitch server keeps a pitch nobody is on), unless one for a later `made` is there. Not a
  match: nothing goes to the games bucket. It is what the pitch link's preview shows
  before any match ("CHEERFUL CEDAR IS WAITING FOR PLAYERS"). This function must take
  `open` before a pitch server that sends it is deployed (an untaken push is retried
  for as long as the pitch lives).
- `keep`: the replay (`meta`, `n`, `h0`, `log`) backed up to `replays/` in the games
  bucket ("Records"), then kept as the other half, gzipped, a year on. Its `accounts`
  (PROTOCOL.md section 3b: `{ A: [acct | null], B: [...] }`, each seat's account in the
  match header's order) is kept beside it, on the half, `replay` and `game#<n>` items, for
  the badges to come; it is in no answer and not in the replay. A `start`'s `accounts`
  is in its recorded push and nothing else. Accounts that are not that shape are dropped
  and the push is taken. A backup that
  fails fails the push (`500 failed`), and the pitch sends it again.
  A replay over 640 KB is answered `200 { ok: true, kept: false, why: "too-long" }`, so
  the pitch stops sending it. The first time a keep is kept, its pitch's place counts it
  ("Watch a pitch", "Regulars").
  From Throwing Wood 3.0 a keep may carry `emotes`, the emotes sent during the match,
  `[{ s, d, by, seat?, id, acct? }]` (docs/EMOTES.md "Kept with the game": `s` the `seq`
  of the last stored action before it, `d` the ms after it, `by` `A`, `B` or `w` for a
  watcher, `seat` the place on that side), and `tally`, `{ "<acct>": { "<id>": count } }`,
  emotes sent since the last push that carried one. Both are checked and what does not
  pass is left out (an id the catalog does not have, an entry of another shape; past 300
  emotes, or past 256 (account, emote) counts in a tally); neither fails the push. They are
  counted ("Emotes"), and the emotes, `acct` taken out, are kept beside the replay.
- `game` (`k` `game:<at>`: `{ pitch, pick: { variant, game, scene }, at }`): the host picked what
  the pitch plays ("What a pitch plays"). A table that fails fails the push, and the pitch
  sends it again. This function must take `game` before a pitch server that sends it (77) is
  deployed.
- `turn` (game modes, `k` `turn:<n>:<seq>`: `{ pitch, n, seq, head, side, accounts, variant }`): the
  side a mode's match waits on is told ("Modes", "Your turn"), once an account by the row
  `pitch#<code>` / `turn#<made>#<n>#<seq>#<id>`, so one sent again tells nobody twice. `400`
  without `variant`. This function must take `turn` before a pitch server that sends it is
  deployed;
- `tally` (Throwing Wood 3.0, `k` `tally:<time>`: `{ pitch, tally }`): emotes sent while
  no match ran, when the tally is due before any `keep` carried it (PROTOCOL.md section 5
  "emote"). Checked as a keep's `tally` and counted once by `(pitch, made, k)` ("Emotes");
  nothing else is kept. A count that fails fails the push (`500 failed`), and the pitch
  sends it again. The answer is `200 { ok: true }`, or `kept: false, why: "off"` where
  nothing counts (no Watch a pitch). This function must take `tally` before a pitch server
  that sends it (server 36) is deployed: a refused push is given up, its counts with it.
- `removed` (`k` `removed:<time>`: `{ pitch, account }`): the host took a signed-in player
  off the pitch. Their follow goes and `acct#<id>` / `off#<code>` is kept ("Watch a
  pitch"). Sent again it changes nothing; a table that fails fails the push (`500
failed`), and the pitch sends it again. This function must take `removed` before a
  pitch server that sends it is deployed;
- `lobby` (players came to the lobby: `{ pitch, people, accounts? }`, `people` 1 to 64,
  `accounts` up to 64 account ids, the signed-in players connected, from their cards,
  revision 3): nothing is kept of it but, on a
  pitch with a PIN, that those accounts were let in, for a day; the
  watchers are pushed ("Watch a pitch"). It is sent once and never retried, so nothing
  in it fails the push. This function must take `lobby` before a pitch server with
  `WATCH_PUSH` on is deployed.
- `record` (a read, Throwing Wood 3.0: `{ pitch }`): the pitch server reads a pitch's
  record when it opens. Nothing is kept and the day's cap does not apply; the answer is
  `200 { ok: true, pitch: <record> }`, the record
  `{ name, scene, open, fixed, quick, opened, faded, pin }` (`open` true, false or null;
  `fixed` true for a 3.0 pitch, whose name, scene, mode and PIN are fixed, false for a
  place from before 3.0; `opened` a Quick Pitch's first opening,
  epoch ms, or null; `faded` a boolean; `pin` `{ salt, hash }` or null), or `pitch: null`
  for a code with no record (it opens as a pitch from before 3.0). A read that fails is
  `503 unavailable`. An `open` push also marks a Quick Pitch's first opening. This function
  must take `record` before a pitch server that sends it is deployed.

Every push that was taken answers `200 { "ok": true }`; one already had adds
`"duplicate": true`. Past the day's cap ("The day's caps") a push is answered
`200 { "ok": true, "kept": false, "why": "cap" }` and nothing is kept, or, for a match's
end past its reserve, `429 too-many`. Pushes may come in any order and any number of times:

- the state is folded by `(made, n, seq)`: a later `made` (the code wiped and opened
  again) or `n` (a rematch) starts it afresh, an older push changes nothing, a late
  `start` fills the names, `cpu` and `level`;
- the replay's halves meet in a half item of their own match (`half#<made>#<n>`, so
  the pushes of matches in a row may cross); the one that comes second makes the
  `replay` item whole, never over a later match's, the same match kept later, or a
  sealed pitch, and the half item goes. A half for a match the replay already holds,
  or one older, is not kept. The match's own `game#<n>` item is written then too
  (never over a later `made`'s), whatever became of `replay`.

### Dev pushes (retired)

Until 2026-12-02 a dev Worker marked every push `"dev": true`, and this function kept a
marked push's `start` and `act` under `games/dev/pitch/` (expired after 14 days by the
games bucket's lifecycle rule) and nothing else. The dev Worker is deleted and the
`dev` scope is refused. `games/dev/` held nothing on 2026-12-02; its lifecycle rule can
go in a later change to the bucket.
(2026-11-22: before the mark the dev Worker's pushes went in with live play's; a QA
pass's four pitches are there for good, listed in `tools/games.mjs` `TEST_PITCHES`.)

## Records

The pitches stack's table (`pk`, `sk`, TTL on `exp` in seconds; nothing else is in it):

| pk                             | sk                 | What                                                                                                                                                                                                    |
| ------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pitch#<code>`                 | `state`            | the latest match: `rev`, `made`, `n`, `seq`, `over`, `z` (the last snapshot, gzipped), `hash`, `names`, `cpu`, `level`, `sealed`? ; 48 hours after the last push, a year once over                      |
| `pitch#<code>`                 | `open`             | the pitch was made: `made`, `host` (a generated player name, or null); 30 days, the latest `made`                                                                                                       |
| `pitch#<code>`                 | `half#<made>#<n>`  | one match's replay being put together: `made`, `n`, `v`, `z`, `s`, `hash`, `cpu`, `level`, `accounts`? (the seats' accounts: "Pushes"), `badge`? (`{ host, series, seats }`: "Badges"); gone once whole |
| `pitch#<code>`                 | `replay`           | the last whole replay, the same fields, and `checked` once its result is verified or refused; a year from its end (served 28 days: "The replay window")                                                 |
| `pitch#<code>`                 | `game#<n>`         | match `n`'s own whole replay (`n` 4 digits), the same fields and `checked`, written with `replay`; the latest `made`'s; a year from its end (served 28 days: "The replay window")                       |
| `pitch#<code>`                 | `reel`, `reel#<n>` | left from the highlight reels (before web 3.0.24): read and written by nothing; gone with their replay                                                                                                  |
| `share#<hash>`                 | `share`            | a shared match's `code`, by the SHA-256 of its start and log; a year                                                                                                                                    |
| `shares#<day>`                 | `count`            | the day's shares (UTC days); 3 days. The `reels#<day>` counters left from the reels expire the same way                                                                                                 |
| `games#<day>`, `reports#<day>` | `count`            | the day's stored matches and reports: `n`, and `b` their bytes before gzip ("The day's caps"); 3 days                                                                                                   |
| `games#<day>`                  | `pushes`           | the day's pushes from the pitch server: `n`, and `b` their signed bytes ("The day's caps"); 3 days                                                                                                      |

The pitch pages (`backend/pages/`) read `state`, then (unless a match is in play) `open`
and `replay` (with its `checked`) together, a newer `open` winning over a retained finished match,
with `GetItem`; the reel function (`backend/reels/`) reads and writes nothing (the api
hands it what it checks). The old rooms table and
its `room#` items were deleted on 2026-11-21.

The pitches stack's private games bucket (`throwing-wood-pitches-games-<account>`): the
pushes above, `games/browser/` and `reports/` as the rooms function wrote them, and
`replays/`. Nothing in it is ever served. The client functions' roles may delete under
`games/browser/` alone (`EraseDeletedAccountsGames`: a deleted account's recordings,
"The newsletter, your data, leaving"); no role may delete an object's version.

`replays/<code>/<made, 13 digits>/<n, 4 digits>.json.gz` is the backup of every kept
replay (`backend/api/records.ts`): `{ code, made, n, v, hash, replay }`, `replay` the
engine's replay as the `replay` item holds it. A pitch's match is written from its `keep`
push, before the table's half; a shared match once its share is kept, under its code (a
backup that fails there is logged as `share backup` and the share still answers). Written
once (`If-None-Match: *`); the bucket's lifecycle rule deletes each a year and a day after
it was written, so it outlives the table's copy. A match taken out on request is deleted
from here as well as from the table.

## Logs

The function's log group is `/aws/lambda/throwing-wood-api` (30 days), in Lambda's JSON
format: each line the code writes is one record, `{ timestamp, level, requestId,
message }`, with the line itself as the object `message`, so a query reads its fields as
`message.event`, `message.route` and so on. Lambda's own lines are records too (the
`platform.report` one has the duration and memory). The lines are written by `logLine`
(`backend/log.ts`). The site api's Web Function (`throwing-wood-web-api`, "The site api
on Lambda Web Functions") writes to the same group, its lines the same objects under
`message` (each record also carries `requestId`, `endpointName` and `region`), but its own
records are a Web Function's: `platform.initStart` and `platform.initReport` (an
environment started, `record.metrics.totalDurationMs`), `platform.invokeSummary` every
minute an environment runs (`record.requests`, `record.concurrentRequests`,
`record.instanceId`) and `platform.spinDownStart`/`Report`; there is no `platform.report`
per request. A panel built on `platform.report` covers the Lambda functions only.
`node tools/api-latency.mjs` reads both kinds. Thirteen kinds, told apart by `event`:

| `event`        | When                                                                                   | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request`      | every call, once, as it is answered                                                    | `route` (the call's name, or `other`: a path that is no call is never written), `method` (`GET`, `POST`, `PUT`, `DELETE`, `OPTIONS` or `other`), `status`, `ms`, `code` when it was refused, and for an app's call (not `push`) `edge`, whether it carried the origin header ("The origin gate")                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `push`         | every push that was signed and read                                                    | `push` (its key), `topic`, `pitch`, `made`, `lag`, `wait`, `recorded` (`kept`, `had`), `scope` (`production`); a `lobby` push `kept` and the counts `watchers`, `pushed`, `devices`, `gone`, or `why: "off"`; a `tally` push `kept`, `senders` (the accounts whose counts it wrote) and `place` (whether it wrote the pitch's), or `why: "off"`; a `turn` push `kept`, `pushed` (accounts told), `devices`, `web`, `gone`, or `why: "off"`                                                                                                                                                                                                                                                                                                              |
| `product`      | a thing a player did that we count                                                     | `action` and that action's few fields: below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `verify`       | a finished match's result checked ("Verified results")                                 | `pitch`, `made`, `n`, `verify` (`ok`, `does-not-replay`, `removed`, `engine`, `had`, `busy`, `sealed`, `not-whole`, `bad-job`, `unavailable`), `step` when refused, `tries` when busy, `engine`, `ms`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `sections`     | a finished game that has its positions was checked in sections ("Checked in sections") | `sections` (`ok`, or `whole`: the whole check is made after it), `step` for `whole` (the step that failed, `busy`, `error`, `time`), `count` (how many), `ms`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `badges`       | an account's badges kept something ("Badges")                                          | `badges` (what: `kept`, `played` (another account was paid for it), `none`, `kid`, `engine`, `facts-<why>`, `failed`, `first-won`, `first-closed`, `claimed`, `claim-pending`), `kind` for a match: `pitch`, `device` (played again in the request) or `device-fast` (paid from `final`, with `ms`, the keep's time; `final-<why>` when the reel function could not read it, and the match is then played again: a `device` line follows)                                                                                                                                                                                                                                                                                                               |
| `mode-game`    | a game mode's match from Home was sent ("Games from Home")                             | `variant`, `kept` (`kept`, `had`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `mode-check`   | one was checked                                                                        | `variant`, `check` (`ok`, `refused`, `had`, `busy`: asked again, `gave-up`, `engine`: no verdict, `no-record`, `unavailable`), `step`, `engine`, `actions`, `tries`, `ageMs`, `ms`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `device-check` | a device match paid at once was checked ("Paid at once, checked after")                | `check` (`ok`, `differs`, `refused`, `kept`, `had`, `played` (another account was paid for it), `busy`: asked again, `gave-up`, `failed`, `bad-job`, `skip`), `why` (the refusal or what could not run: `does-not-replay`, `engine-error`, `engine`, `shape`, `busy`, `no-record`, ...), `reversed` and `amount` (the chips taken back) when it took anything back, `known` (how the known good match did, on the runs after the tenth try), `engine`, `actions`, `tries`, `ageMs` since the match was submitted when known, `inline` when it ran in the request, `ms`                                                                                                                                                                                  |
| `chips`        | chips moved                                                                            | `chips` (`match`, `match-unpaid`, `badges` with `levels`, `emote`, `gift`, `reversed` with `amount`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `name-check`   | a typed name was judged ("Typed names")                                                | `kind` (`player`, `pitch`), `name` (the clean text), `verdict` (`ok`, `refused`, `words`, `error`), `reason` (Haiku's few words, the word the list found, or the error's name). Never who asked                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `error`        | something of ours failed (level ERROR)                                                 | `error` (where: the call's part, or `unhandled`, `verify job`, `device-check job`, the reel function's `badges start`, `badges facts`, `badges job`, `unhandled rejection`, `uncaught exception`), `name`, `message`, `stack` (the first 8 frames, at most 1,500 characters); an email address in any of its text is written `<address>` (`logLine`)                                                                                                                                                                                                                                                                                                                                                                                                    |
| `client-error` | the web game or an Apple app hit an error (an error report, "report")                  | `source`, `message`, `stack`, `sig` (12 hex: a hash of the source, the message and the stack's first frame, the same for every report of one error), `fp` (16 hex: the fingerprint, "An error report", the same for one fault across builds; also the kept report's), `version`, `commit` (the web), `build` (an app), `engine` (the full version), `front` (`web`, `ios`, `tvos`, `visionos`, `android`, `steam`, or `unknown` when none was named), `mode`, `os`, `browser`, `installed`; from version 2 `v`, `screen` (the context's), `crumbs` (how many), `game` (its kind) and `dropped`, never the parts themselves (the kept report holds them); any of the optional ones may be absent. Level INFO: it is the game's error, not the function's |
| `warn`         | a read we could do without failed, and the call went on without it                     | `warn` (`live`: the pitch server's live list, for `pitches/list`), `status` or `name`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `listening`    | the site api's Web Function started and is taking requests                             | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

None of the `badges`, `device-check`, `mode-game`, `mode-check` or `chips` lines names the account, a pitch or a
player. A `device-check` of `refused` or `differs` is a device that sent a match the
engine does not agree with; `gave-up` is a check that never ran, with the pay standing unless it says `reversed`:
both are worth a panel.

A push's `lag` is the milliseconds from the pitch server's send to this function (the
network, and a cold start), and `wait` from the thing itself (the action's `ts`, the
match's end, the pitch's making) to that send: near nothing when the first try got
through, and as long as the retries took when it did not. A refused push (`bad-signature`,
`bad-push`, `unavailable`) is its `request` line's `code`. Together they are what AWS can
see of the pitch server, which keeps its own log at Cloudflare
(`backend/pitch-server/README.md` "Operate").

**A product line never says who.** It has no pitch code, name, member id, typed text or
address: only what happened and a few plain facts about it. The whole list is
`PRODUCT_FIELDS` in `backend/api/product.ts`; `productLine` drops any field that is not
on it and any value that is not the plain kind its field takes (a generated name has a
capital and a space, so it is never a value), and `tests/api/product.test.mjs` pins the
list. Adding a field is a decision made there.

| `action`         | When                                                | Fields                                                                                                                                                           |
| ---------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pitch-open`     | a pitch was made (its `open`, the first time)       | none                                                                                                                                                             |
| `match-start`    | a match started on a pitch (its `start`, once)      | `engine`, `scene`, `opening`, `raising`, `sides` ("2v1"), `people`, `computers`, `level`, `rematch`, `apps`, `watching`                                          |
| `match-over`     | a pitch's match ended and was kept (`keep`, once)   | `engine`, `actions`, `minutes`, `apps`, `watching`, `watchers`                                                                                                   |
| `game`           | a match on one device was kept (`game`)             | `mode`, `front`, `engine`, `scene`, `level`, `outcome` (`finished`, `left`), `how`, `winner` (`player`, `computer`), `actions`                                   |
| `report`         | a report was kept                                   | `kind`, `mode`, `front`, `engine`                                                                                                                                |
| `share`          | a match against the computer was shared, or not     | `front`, `engine`, `outcome` (`shared`, `again`, `refused`), `why`                                                                                               |
| `reel`           | an app asked for a highlight reel (retired)         | `outcome` (`none` only since web 3.0.24), `why` (`unavailable`)                                                                                                  |
| `replay`         | a kept replay was asked for                         | `outcome` (`found`, `expired`: past its 28 days, `none`)                                                                                                         |
| `account-start`  | a sign-in mail was asked for (`account/start`)      | `turnstile` (`pass`, `fail`, `missing`, `error`, `app`: from an app, which sends none), `outcome` (`sent`, `turnstile`, `slow-down`, `day-full`, `failed`)       |
| `account-verify` | a sign-in link or code was used                     | `via` (`link`, `code`), `outcome` (`ok`, `bad-code`, `killed`, `expired`), `created` (a new account)                                                             |
| `account-delete` | an account was deleted                              | none                                                                                                                                                             |
| `account-device` | a TV's code was asked for, confirmed or used        | `step` (`start`, `confirm`, `signed-in`), `outcome` (`ok`, `expired`)                                                                                            |
| `steam-pair`     | Steam phone pairing                                 | `step` (operation), `outcome` (`ok`, `refused`)                                                                                                                  |
| `use-taken`      | the account moved to another device                 | `force` (true: USE HERE; false: the device in use was idle, signed out or ended)                                                                                 |
| `pitch-place`    | a pitch's place was set (`PUT pitch/<code>/place`)  | `listed`, `first` (its maker's first claim)                                                                                                                      |
| `watch`          | a pitch was watched, or no longer                   | `on`                                                                                                                                                             |
| `pitch-make`     | a pitch was made (`POST pitches`)                   | `kind` (`quick`, `invite`, `open`, `nearby`), `pin`                                                                                                              |
| `backyard-make`  | a player's Backyard was made ("Backyards")          | none                                                                                                                                                             |
| `backyard-hide`  | a player hid their Backyard, or showed it again     | `hidden`                                                                                                                                                         |
| `pitch-stakes`   | an owner pulled up stakes (`DELETE pitch/<code>`)   | none                                                                                                                                                             |
| `pitch-reopen`   | an owner opened a faded pitch again                 | none                                                                                                                                                             |
| `pitches-list`   | the list of pitches was read (`pitches/list`)       | `filter`, `n` (the rows on the page)                                                                                                                             |
| `tag-lookup`     | a tag was looked up (`tag/<TAG>`)                   | `kind` (`player`, `pitch`, `game`, `none`)                                                                                                                       |
| `watch-push`     | a player came to a followed pitch's lobby (`lobby`) | `watchers`, `pushed` (followers pushed), `devices` (pushes the services took), `apple`, `android`, `web` (the same by platform), `gone` (tokens said to be gone) |
| `device`         | a device was put or taken off (`account/device`)    | `platform` (`ios`, `android`, `web`), `on`                                                                                                                       |
| `emote-buy`      | an emote was bought, or asked for                   | `tier` (`beginner`, `club`, `pro`, `flags`), `emote` (its id), `outcome` (`bought`, `owned`, `chips`, `off`)                                                     |
| `chips-gift`     | a gift was settled for an account ("Gifts")         | `gift` (its id), `outcome` (`paid`; `already`, another call paid it first; `ineligible`, once an instance; `failed`), `chips` (paid, else 0)                     |

`engine` is a major.minor, `front` the program that sent it (`web`, `ios`, `android`,
`tvos`, `visionos`, `steam` (the Steam desktop builds, any OS), `ipados` and `mac` (a
pitch member's `c` from the Apple app on an iPad or the Mac), `other` for any other
tag, `unknown` when it named none; the Apple TV and Vision Pro have been their own since
2026-12-18, the Steam builds, iPad and Mac since 2026-12-21, `other` before; an Apple
build before that says `ios` on an iPhone, iPad and Mac alike. Before 2026-12-21 a line
with a `steam` front or seat lost that field). A pitch's
match lines say which apps it was on (pitch server 39), as counts by the same fronts,
only those with one or more: `apps` the people's seats (`{ "web": 2, "ios": 1 }`, adding
up to the people seated), `watching` the members connected with no seat in it
(observers, and an Apple TV hosting), each as the match started (`match-start`) or
ended (`match-over`). `watchers` (`match-over` only, pitch server 43) counts everyone
who watched the match at some point, by front, including those who left before the end;
a line from before server 43 has none. A seat whose app joined without saying is the tag
on its own actions, else `unknown`; a line from before server 39 has neither field. Counts, never
a seat or who. `people` are the people seated and `computers` the computers playing: each
computer player in a team, and one more when a whole side is the computer's. `level` is
the level those computers play at (`mixed` when they play at several, absent when no
computer plays; a match that names none plays at `club`). A push sent again counts nothing twice. The account lines never carry an address, a token, a code, an account id, a name, a city or a network: they count sign-ins, not who signs in. What these lines cannot count: practice (never sent), a match against the
computer on the iPhone unless it is shared, and page views (Tinylytics has those).

The reel function (the site stack's `ReelsLogs` group, 30 days, the same format) writes
`{ event: "check", check, step, engine, played, actions, ms }` for each share it checks,
`{ event: "verify", verify, step, engine, played, actions, ms }` for each finished pitch
match it verifies, `{ event: "badges", kind, badges, engine, ms }` for each badges job
`{ event: "sheet", sheet, engine, bytes, ms }` for each score sheet it writes, and
`{ event: "section", section, step, engine, played, actions, ms }` for each section of a
game it checks ("Checked in sections"), never a name. A game checked in sections has no
`verify` line here, nor its `badges` `facts` one: the api's `verify`, `mode-check` and
`device-check` lines are one a check either way. The pitch pages function is not changed.

**Gone in web 3.0.24, with the reels** (a dashboard panel on them goes blank): the reel
function's `{ event: "reel", reel, v, tag, engine, step, ... }` lines for each step of a
render and its plain-text timing lines; the api's `error` lines `reel read`, `reel
write` and `reel start`; and the `product` line `reel` with `started`, `rendering`,
`done` or `failed` (only `none`, `unavailable` is left).

The owner's Grafana has two dashboards built on these lines and the site's access log,
"Throwing Wood" (health) and "Throwing Wood product" (use). A dashboard reads a field by
its name here, so renaming one is a change to both.

## No budget, no alarms

No alert in this stack mails anyone. (The stack's one mail sender, `MailSender`, is
throwingwood.com's for players' sign-in mail; the client function sends only the sign-in mail with it, "Accounts".)

From 2026-11-28 to 11-30 it made a monthly cost budget, `throwing-wood-account-monthly`:
50 USD, mailed at 80% spent and at 100% forecast. It counted the whole account, not this
product's share, and the account spends more than twice that on everything else, so it
mailed twice every month whatever Throwing Wood did. The owner removed it on 2026-11-30.
A budget that could tell this product's cost from the rest would need a cost allocation
tag, and is the owner's to ask for.

The stack has no CloudWatch alarm and gets none. From 2026-11-28 to 11-30 it had three,
mailed through the SNS topic `throwing-wood-alerts`: invocations in an hour, throttles in
five minutes and the games bucket's size. The owner removed them with the topic on
2026-11-30: "I do not want to pay for additional cloudwatch alarms. They are expensive
and we can do the same with Dagu when it is really needed." What limits the cost is
below ("Limits that are not here": the caps, the 10 concurrent runs, the web ACL, the
origin gate). What watches it is the owner's own scheduled checks on Otto: the hourly
cloud check reads `throwing-wood-api`'s errors and throttles, and the Monday cost review
reads Lambda's and S3's lines of the bill. A new watch goes there, never into this
stack as an alarm.

## Limits that are not here

The old rooms function held 3 reports, renders and shares a connection. There is no
connection now: what is left is the day's caps (200 shares, and the stored
matches' and reports' above), the request sizes, the function's 10 concurrent runs and,
on `/api/*`, the site's shared `edge` web ACL. Until the origin gate is on, a caller who
learns the function URL can reach `report`, `game`, `reel` and `share` without
CloudFront; the same checks and caps apply there.

## The client routes' own function

The pitches template adds `throwing-wood-site-api` for CloudFront (`API_ROUTES` `site`),
and CloudFront's `/api/*` goes to it: with the origin gate on, `tools/infra.mjs` points
the site stack's api origin at its URL (`pitches.siteDomain` in `infra/deployment.json`).
Its role can read the edge key, store browser games and reports, serve replays and
ask the reel function for checks, and (since the 3.0 polish) read the production push key, only to sign its
read of the pitch server's `GET /live` ("The list of pitches"); it takes no pushes. Its router serves the five client calls. The Worker keeps its existing
`ApiUrl` and signing keys. Both functions write to the existing API log group.
Each reserves five concurrent executions. `throwing-wood-api` is `API_ROUTES` `push` since
2026-12-04 (the security scan: its logs showed no client call on its own URL after
2026-12-02, only pushes and a scanner's refused tries): it answers the Worker's pushes
alone, and its role lost the browser games, reports and edge key grants.

Both run with 1024 MB (web 3.1.11; 256 MB before): Lambda gives CPU in step with
memory, and at 256 MB a cold start (about half a second of start and a second more for
its first call, the TLS handshakes and the keys' first reads) and the signed-in calls'
many small DynamoDB requests were slow. At this volume the cost stays well under a dollar
a month. The site function reads its two keys (the origin gate's and the card key) side
by side as it starts, and a signed-in call reads its session, the account's active
sessions, its closed flag and the account together.

How the move was made:

Apply the merged templates from Otto with the repository's deployment profile.
Plan and apply `pitches` to create the client origin, then `delivery` to allow
code updates to both functions. Plan and apply `site` to move CloudFront. The
site uses the new domain only when the origin header is enabled. Check a replay
through the site and a subsequent acknowledged Worker push before retiring
the combined handler on the old URL. Keep the generated deployment metadata in
version control. During this transition the old endpoint still serves the
previous client routes behind the same edge key. A site stack update pointing
the origin back to the original domain restores that route.

## The site api on Lambda Web Functions

Jamie, 2026-12-14: "Yes I think we will get better performance from a lambda web
function." The client routes move from the Lambda function `throwing-wood-site-api` to
the Web Function `throwing-wood-web-api` in the same stack: the same code
(`handler.ts` `apiFromEnv` builds the api for both), served by an ordinary Node HTTP
server (`main.ts`, `web.ts`). An environment keeps running between requests and
answers up to 16 at once, so a burst of a player's calls finds it warm, and the api, its
clients and its keys' first reads are made as the environment starts, before its first
request.

What it keeps, held by `tests/site/pitches.test.mjs`:

- the site function's environment (`API_ROUTES` `site`, `ORIGIN_GATE` `on`, the day caps,
  the tables, the keys, the mail) but `NODE_OPTIONS`, which only turned on source maps the
  bundle does not have; its 30 second timeout; and its role's grants, statement for
  statement, but for the logs it may write: the api's group and the Web Function's
  `.local` group beside it (`/aws/lambda/throwing-wood-api.local`, 30 days), where Lambda
  writes before it copies the lines on;
- the origin gate: CloudFront still adds `x-throwing-wood-edge`, and the endpoint is
  `IamAuth` besides, signed by CloudFront's origin access control
  (`throwing-wood-web-api`, the site stack's `ApiOriginAccess`), with a resource policy
  that lets only the site's distribution call it. Its address answers nobody else;
- the request sizes: a body past 6 MB (a function URL's own limit) is refused `413
too-big` before the api reads it, with its `request` line (`route` `other`); each route
  keeps its own limit below that;
- the logs: the same `request`, `product` and other lines, as objects (`logLine` passes
  the object when `AWS_LAMBDA_HTTP_ENDPOINT` is set, which only a Web Function sets), so
  `message.event` and the rest still read.

Settings (`infra/pitches.json`): `MaxConcurrencyPerEnvironment` 16 (the api waits on
DynamoDB, S3, Secrets Manager, the reel function and Haiku far more than it computes; the
pages function, which draws images, takes 8), `MaxEnvironments` 8, `RateLimit` 100 a
second (the least above none). Each environment has 2 vCPUs and 2 GB.

The 16 is only an upper bound: Lambda sets its own limit below it, and in the first 11 days
no environment had more than 2 calls in flight (`platform.invokeSummary`
`concurrentRequests`). So two environments, the first ceiling, had room for about 4 calls at once,
not 32, and a page that opens with about 24 calls had some answered 429 with no code
(`EndpointActiveEnvironmentThrottles`, 8 of 24 at 3:57pm Central on 2026-12-25). The
client asks again (`src/net/api.ts`), so the page only waited. Below the ceiling Lambda holds
a call while an environment starts; at the ceiling it refuses at once.

**Code.** The package is `tools/api-bundle.mjs` `bundleWebApi`: `index.js` with the AWS
SDK inside (the Web Functions runtime has none) and `package.json`, named
`api-web/<sha256 of its contents>.zip` in the code bucket. A merge's deploy makes a new
revision of a new package (`tools/web-api-deploy.mjs`: the live revision's settings, only
the code changed) and moves the endpoint to it whole once it is active; the stack's own
revision is kept (`Retain`) and an `infra:apply` from the same commit builds the same key,
so it leaves the endpoint alone. The delivery role's `WebApiCodeDelivery` allows exactly
that: read and write `api-web/*`, get the endpoint and revisions, create a revision,
update the endpoint, and pass the function's role to Lambda.

**The move**, with no gap (run from an up-to-date main, as `AWS_PROFILE=cloud-engineer`;
`npm run infra:plan` before each apply):

1. `npm run infra:apply -- site`: the code bucket lets Lambda read `api-web/*` for this
   function (and the site's `ApiOrigin` output says `url`).
2. `npm run infra:apply -- pitches`: the Web Function beside the old function, with no
   traffic. Its first environment's lines show in the api's log group.
3. `npm run infra:apply -- delivery`: a merge may now make new revisions.
4. Set `"apiWebFunction": true` in `infra/deployment.json`, then
   `npm run infra:apply -- site`: `/api/*` goes to the endpoint, signed (`ApiOrigin`
   `web`). CloudFront's change takes a few minutes, the old origin answering until it is
   done.
5. Check with reads: a replay or `pitches/list` through `https://throwingwood.com/api/`,
   and `node tools/api-latency.mjs --since <the switch>` shows the routes' lines under
   the Web Function. Commit `infra/deployment.json` in a pull request.
6. Later, in its own pull request: remove `SiteApiFunction`, its URL, permissions and role
   and the delivery role's grant for it, once a week of traffic has been served.

To go back before step 6: `"apiWebFunction": false` and `npm run infra:apply -- site`.

**Cost.** A Web Function is billed for the memory an environment holds for as long as it
runs, idle time between requests included, plus its active CPU and $0.30 a million
requests. The bill says the memory counted is what the api uses (about 240 MB), not the
environment's whole 2 GB: about 4 cents a day from December 21 to 24, CPU and requests
included, some $1.30 a month. That was with a ceiling of two; eight environments could at
most make it four times as much, some $5.20. The Lambda function cost a few cents a month.

## Android

The Android app uses the primary session with the same email code and cookie as
the iPhone. It sends `android` as its client and OS. A Play test build sends
`x-throwing-wood-channel: play-beta`. The API and pitch server accept this channel
for the beta bonus. The Tester badge keeps the earliest qualifying date in its
existing row across both stores. Requests from browsers cannot set this channel.

For followed pitch alerts, PUT and DELETE on `account/device` carry
`{ platform: "android", token }`. Preserve the FCM registration's case. Android
and Apple device keys have separate namespaces. The push function sends a data
message with `pitch` and `text` using FCM HTTP v1. Only an explicit UNREGISTERED
response retires a device. Follow rules, the hourly limit and leave behavior are
unchanged. Production delivery needs the Firebase service account object in
`FCM_SERVICE_ACCOUNT` in the existing runtime configuration. Never commit it.
