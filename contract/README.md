# The words contract

The web is the reference client: its words change here first and the other clients follow
(`docs/MULTIPLAYER.md` "What the iPhone app mirrors"). Until now they followed by copying by
hand. `words.json` writes the words the other clients mirror out as data, from the web's own
modules, so each client can test its copy against them.

- **Made, never edited.** `node tools/contract.mjs write` makes it from `src/ui/lobby-words.js`
  (`LOBBY_TEXT`, `SIDE_WORD`), `src/ui/active-words.js` (`ACTIVE_TEXT`) and `src/ui/your-games.js` (`GAMES_TEXT`); `tests/contract/words.test.mjs` fails when it is stale. A pull
  request that changes one of those words writes the file again in the same pull request.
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
- **What it holds today:** the lobby (phase 1), `active`, the words of one device in use
  (`src/ui/active-words.js`, backend/api/API.md "The device in use"), and Your games
  (`games`, 2026-12-19: the log, with a game watched as "Watched · Ana vs Lukas"). More
  word lists join it the same way.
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
