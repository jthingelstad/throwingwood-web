# The words contract

The web is the reference client: its words change here first and the other clients follow
(`docs/MULTIPLAYER.md` "What the iPhone app mirrors"). Until now they followed by copying by
hand. `words.json` writes the words the other clients mirror out as data, from the web's own
modules, so each client can test its copy against them.

- **Made, never edited.** `node tools/contract.mjs write` makes it from the web's own
  modules (the list below); `tests/contract/words.test.mjs` fails when it is stale. A pull
  request that changes one of those words, names or numbers writes the file again in the
  same pull request.
- **The shape.** A plain word is its text. A word made by a function is its `cases`: the
  arguments it was called with and the text it gave (plural forms, names passed through as
  placeholders such as `{host}`). A function word with no samples in `tools/contract.mjs`
  fails the write. `{ "engine": true }` marks a word the engine makes, which every client
  already carries.
- **How a client uses it.** It vendors `contract/words.json` at a web commit with its hash,
  as it vendors the engine at a tag, and a test compares each of its own words with the
  file. A word the client leaves out on purpose is listed in that test with the reason. When
  the client moves to a newer commit, a new or changed word fails its test until the client
  follows.
- **What it holds today:**
  - words: the lobby (`lobby`, `sides`: `src/ui/lobby-words.ts`), `active` (one device in
    use, `src/ui/active-words.ts`), Your games (`games`, `src/ui/your-games.ts`),
    `update` (`src/net/update-words.ts`), and since 2026-12-21 the tables the Apple app
    cites most: `away` (`AWAY_WORDS`, `src/net/away-words.ts`), `pin` (`PIN_WORDS`),
    `chips` (`CHIPS_TEXT`, `src/ui/chips.ts`), `pitchCard` (`PITCH_CARD_TEXT`), `you`
    (`YOU_TEXT`), `end` (`END_TEXT`), `outOfStep` (`OUT_OF_STEP_WORDS`) and `scene`
    (`SCENE_TEXT`, `src/ui/scene-tiles.ts`). More word lists join the same way.
  - `analytics`: the only screen and action names a client may count, the Kid match's
    two, and every client's platform label (`src/net/counts.ts`, docs/ANALYTICS.md),
    the Steam builds by OS and CPU (`Steam macOS arm64`, `Steam Windows x64`,
    `Steam Linux x64`).
  - `api`: the names the api takes, a device's `platform` (API.md "Devices") and the
    `front` its product lines and error reports name (anything else is `other`). A
    Steam build's front is `steam`, whatever its OS and CPU. The Apple app's pitch
    member `c` names its device (`ios` an iPhone, `ipados` an iPad, `mac` the Mac,
    `tvos` an Apple TV), and so does its error report's `os`; its `client` stays the app.
    `errorOses` is every `os` an error report may name (`ERROR_OSES` in
    `src/net/errors.ts`): a Steam build sends `mac`, `windows` or `linux`, and `steam` is
    still taken from older desktop builds.
  - `numbers`: the timings both native clients must share, as the web's own tunes: the
    aim on the wire (`aim`: samples a second, how far behind a watcher draws, how long
    an action waits for its aim, a silent sender), the socket (`pitch`: keep-alive,
    reconnect with backoff and jitter, the pace of a client's own actions) and emotes
    (`emotes`: play time, the button's rest, the replay's wait, how many a match keeps,
    the picker's page, favorites, Most used). Milliseconds unless the name says
    otherwise.
- Nothing in the game reads it, and it changes nothing a player sees: a pull request that
  only writes it needs no version bump.

## About

`contract/about.json` is what every app's About says, in every language: the website's
credits (`content/credits/<language>.md`, the English ones on /about/) as blocks. A block is
a `kind` (`lede`, `heading`, `text` or `item`) and its `parts`, each a `text` with an `href`
when it is a link. An app draws the blocks in order and adds only its version. A client that
cannot open a web page (Apple TV) draws the text without the links. Names, links and wording
change in `content/credits/`, in all languages at once, and the same write command makes the
file. The words are Jamie's (2026-12-26).

## Platform checks

The same write and check commands produce `contract/platforms.json`. It records
controller actions and keyboard keys (`input`), rollout examples (including malformed settings), the words
digest, hashes of all conformance fixtures and the API, protocol, saved-game and
replay references. Review the changed examples when a hash moves. The switch examples keep the file’s
values. The browser applies its own Apple gate when reading them.

`input.keys` is the web's keyboard map, `keyRows` in `src/game/inputs.ts`: one row an
action, `[action, codes, only]`, each code a `KeyboardEvent.code` (the key's place,
whatever the layout prints on it). The workstream's INPUTS.md lists every row.
`only` is `null` where every client with a keyboard has the action, or names the only
fronts that have it: `["web"]` for a part only the web has (Shift or B held for the side
view, Home and End, Space to pause a replay, a watcher's camera keys; INPUTS.md "Web
keys"). An Apple or Kotlin keyboard map has every action whose `only` is `null` with
these keys, and may leave out one whose `only` does not name it.

Both native clients also test a copy of `tests/fixtures/pitch-transition.json`.
It contains the first two throws of golden match m01 on each supported minor.
When the supported pair changes, use the reference engine to record those
actions at 60 Hz and compare each hash with the tagged corpus. Keep the
initial setup, next side and turn with the actions. Sync the file to the
Apple pitch test fixtures and Kotlin desktop test resources. The workstream
compares the copies. Transport tests exercise disconnect and watcher behavior
separately from the shared engine checks.

## Api exchanges

`api-exchanges.json` holds a request and the api's answer for every route the api takes
(`routes`, from `ROUTES` in `backend/api/core.ts`, `ACCOUNT_ROUTES` in `accounts.ts` and
the templates `social.ts` answers, a pitch code written `{code}` and a tag `{tag}`): at least
one that succeeds for each, and the main refusals (signed out, a bad body, the route's own
error codes such as `bad-pitch`, `expired` or `not-owner`).

- **Made, never edited.** `node tools/contract.mjs write` makes it with the words, by running
  the api's own handlers (`createApi`) in one process over the in-memory stores, every outside
  service a stub (mail, the bot check, the newsletter, Steam, Apple, the reel function). One
  made-up world plays one story in order: made-up players at `@example.test`, names the game
  makes, made-up pitch codes, a fixed clock moved on by hand and every random draw from one
  seeded stream, so the file is the same bytes on every run (`tools/api-exchanges.mjs`).
- **How a client reads it.** It vendors the file at a web commit, as it vendors `words.json`.
  For each exchange it sends nothing: it decodes `response.body` with its own model for
  `route` and checks `status`. `request` is exactly what a client sends (method, path, query,
  the headers that matter, the body), with the cookie an earlier step set written in, so each
  exchange stands alone; `response.headers` keeps only `set-cookie`, `retry-after`,
  `location` and a `content-type` that is not JSON. An exchange the client has no model for
  is listed in its test with the reason.
- **What fails.** `tests/contract/api-exchanges.test.mjs` records the story again and fails
  when an answer's status or shape (its keys and their types) moves from the file, naming the
  exchange and where; when the file is stale; when a route has no answer that succeeds; or
  when a route API.md names in its tables has no recording. A pull request that changes an
  answer writes the file again in the same pull request.

## Baseball hand reference

Run `node tools/contract.mjs write` to regenerate
[baseball-hand.json](../tests/fixtures/baseball-hand.json) on the local modes
engine and update its hash in `platforms.json`. The fixture names the engine
version. Run `node tools/contract.mjs check` to check for drift.

- Start `practice` on the field, play the guided stroke, start the same
  practice again and compare `reset`. An early release spends no throw. The
  repeat is live. The last stroke opens a new Baseball match using `setup`.
- Each `strokes` row has THROW, POWER and RELEASE in `pressesMs`, absolute
  milliseconds on a single monotonic clock. Only POWER and RELEASE subtract
  `lagMs`. Use `deadDeg` and `dial.timing` from the engine. The guided hand
  waits at each mark. Compare unrounded `hand` angles within 1e-9 degrees.
  A null hand means let down and rearm in 500 ms. Otherwise pass the pair to
  the next engine frame. The resulting action's swing is quantized.
- `start` and `save.snap` are opaque engine snapshot strings. `h0` is the
  starting hash. Apply each `log[].a` and check `log[].h`. The first action
  is the opening stroke. Side A wins the lag and chooses to bat last. Resume
  from `save.snap` after `save.after` actions, including the first bot reply.
  Let the bot finish its half, then resign as A. Compare `facts` with
  `modeFacts` on the original start and whole log. Resignation keeps the
  example short and gives the local replay checker a finished game.
- The browser test in `tests/game/hand-lesson-client.test.mjs` feeds the
  same presses through the real controls with a local pitch and a test
  account. The fixtures use invented teams and deterministic game time.

## Message catalog

`words.json` keeps the original English entries. Its additional `messages`
table uses stable IDs like `timedHand.release`, which is both the button text
and its accessible label. Each entry carries translator context, named
integer or string placeholders and language forms. For a count choose the locale's
cardinal plural form, falling back to `other`. Other entries use `other`.
Format integer values for display only. Resolve each message by region,
then language, then English. Cues in the Baseball fixture are message IDs.

`platforms.json` has rendered `messageCases` including regional lookup and
English fallback. The `phrases` table adds the shared screen copy from
`src/game/phrases.json`. Each key is an exact English label, sentence or
template, including case and spacing. Each value has a form for each language but English.
Select the translation before inserting values. Substitute numbered arguments
such as `{0}` once, in the order of the translated template. Treat values as
literal data. Never look up a player name, a user-created pitch name or an
identifier as a phrase. Keep platform-specific messages with the platform.
Use contextual messages when a word has several meanings.
A language is added by `docs/LANGUAGES.md`: its words then join `messages` and `phrases`
under its code. The kubb terms, the form of address and their sources are in `docs/GLOSSARY.md`.

Run `node tools/contract.mjs write` after changing shared copy. Both native
clients generate their language resources from the resulting words file.
Only translate visible text. Keep links, PINs, saved actions, replay names
and wire payloads unchanged.

Automatic follows the first supported system locale
and falls back to English. Guest choices are local. Account choices are kept
separate from the guest setting. The `privateModes` cases record the current
account filter for a build that carries all three modes. They describe the
private build only.

### The same game on 4.1.6

[baseball-hand-4.1.json](../tests/fixtures/baseball-hand-4.1.json) carries the
start, starting hash, action hashes and saved position from kubb-engine v4.1.6.
Check `referenceSha256` against the bytes of `baseball-hand.json`. Keep that
file's setup, four strokes, nine actions and facts, with the companion's `rev` as
`facts.rev`. Use its `engine`, `start`, `h0` and `save` and pair each action at index `i` with
`hashes[i]`. Each engine needs its own snapshot and hashes.

With an unpacked kubb-engine v4.1.6 source tree, run from this repo's root

```sh
TW_BASEBALL_41_DIR=/path/to/kubb-engine-4.1.6 node --test tests/contract/baseball-hand.test.mjs
```

The test checks the Lua bundle against the tag's `engine.json` digest
recorded in the companion. It then regenerates the game and checks both
replays in memory, including final hash changes and games labelled with the
other minor. The regular suite checks the fixture pairing and runs the
vendored 4.0 replay checks without an external engine.
