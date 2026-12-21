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
  - words: the lobby (`lobby`, `sides`: `src/ui/lobby-words.js`), `active` (one device in
    use, `src/ui/active-words.js`), Your games (`games`, `src/ui/your-games.js`),
    `update` (`src/net/update-words.js`), and since 2026-12-21 the tables the Apple app
    cites most: `away` (`AWAY_WORDS`, `src/net/away-words.js`), `pin` (`PIN_WORDS`),
    `chips` (`CHIPS_TEXT`, `src/ui/chips.js`), `pitchCard` (`PITCH_CARD_TEXT`), `you`
    (`YOU_TEXT`), `end` (`END_TEXT`), `outOfStep` (`OUT_OF_STEP_WORDS`) and `scene`
    (`SCENE_TEXT`, `src/ui/scene-tiles.js`). More word lists join the same way.
  - `analytics`: the only screen and action names a client may count, the Kid match's
    two, and every client's platform label (`src/net/counts.js`, docs/ANALYTICS.md),
    the Steam builds by OS and CPU (`Steam macOS arm64`, `Steam Windows x64`,
    `Steam Linux x64`).
  - `api`: the names the api takes, a device's `platform` (API.md "Devices") and the
    `front` its product lines and error reports name (anything else is `other`). A
    Steam build is `other` there until the api names it.
  - `numbers`: the timings both native clients must share, as the web's own tunes: the
    aim on the wire (`aim`: samples a second, how far behind a watcher draws, how long
    an action waits for its aim, a silent sender), the socket (`pitch`: keep-alive,
    reconnect with backoff and jitter, the pace of a client's own actions) and emotes
    (`emotes`: play time, the button's rest, the replay's wait, how many a match keeps,
    the picker's page, favorites, Most used). Milliseconds unless the name says
    otherwise.
- Nothing in the game reads it, and it changes nothing a player sees: a pull request that
  only writes it needs no version bump.

## Platform checks

The same write and check commands produce `contract/platforms.json`. It records
controller actions, rollout examples (including malformed settings), the words
digest, hashes of all conformance fixtures and the API, protocol, saved-game and
replay references. Review the changed examples when a hash moves. The switch examples keep the file’s
values. The browser applies its own Apple gate when reading them.

Both native clients also test a copy of `tests/fixtures/pitch-transition.json`.
It contains the first two throws of golden match m01 on each supported minor.
When the supported pair changes, use the reference engine to record those
actions at 60 Hz and compare each hash with the tagged corpus. Keep the
initial setup, next side and turn with the actions. Sync the file to the
Apple pitch test fixtures and Kotlin desktop test resources. The workstream
compares the copies. Transport tests exercise disconnect and watcher behavior
separately from the shared engine checks.
