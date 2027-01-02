# Engines the site carries

A match belongs to the engine it was started on: its `match.engine` major.minor, for its
whole life (the engine's `docs/VERSIONING.md`). A new minor can change how a throw goes,
so a match from an older minor only plays as it was played on that minor's engine.

In the shipping build, game modes (docs/MODES.md) are apart from all of this: they play on an engine of their
own, 4.0, vendored and pinned by itself (`vendor/engine-modes/`), which only a page opened in
a mode loads. It is none of the engines below, no Kubb game or pitch is ever played on it,
and adding, retiring or dropping one of Kubb's engines does not touch it.

## The rule: App Store versions only

(Jamie, 2026-12-26: "only app store versions", and "make the version rule official with 4.0".)
In force from the day 4.0 is in the App Store. Until then the site plays 3.3 and 3.2 as
"Engines 3.2 and 3.3 together" says.

- **An app carries one engine, its own.** Playing the computer and practice work on any
  version for good.
- **Playing online needs the current App Store version.** Each platform's `onlinePlay`
  follows its `appStore` once the new version is in the store: an older app then shows
  "update to play online" (docs/VERSIONS.md).
- **The web alone may keep one older engine, and only on evidence**: when somebody played
  online on it in the 14 days before a store release (`./tw played --days 14` in the
  workstream), it stays for replays (`retire`) for 28 days, then goes (`drop`). With no
  such play it goes on release day. No new match starts on it in either case.
- **A new engine minor comes with a store release**, since each one splits who can play
  with whom. Between releases, patches only.
- Betas are never kept working for their own sake.

**With 4.0, both 3.3 and 3.2 go** (Jamie, 2026-12-26), with no 28 days: a replay of a game
on them says it was made on an older version.

## Play the 4.0 client locally

The shared pitch tests also connect a 4.1 player to a browser advertising only
3.3 or 3.2. `tools/baseball-peer.mjs` accepts `legacy` only for Kubb on a private
loopback build. It selects one tagged engine in the temporary pitch page and uses
that engine's timed throw. This tests engine negotiation and reconnects with
today's browser code. It does not simulate an old installed application.

A development build plays the pinned 4.3 and 4.1 engines.

    KUBB_STAGE_4=true KUBB_NODE_PITCH=1 npm run dev

Open `http://127.0.0.1:4322/play/` in a test browser profile. The server keeps accounts
and mail in memory. Use only this local server and a made-up address for the steps below.

- Open `/practice/` or `/p/k7m2qx4pz9ab?solo=1&play=1`. The first throw
  starts the guide. Follow the tip to white, then gold. Throw again at the
  same field kubb. Reopen the guide with `/practice/?lesson=hand`.
- For Baseball, sign in locally from `/play/?social=accounts` using the code printed
  by the local server. Open `/p/k7m2qx4pz9ab?solo=1&play=1&variant=baseball&social=accounts`.
  Start the game. Win the lag and bat last to watch the bot throw. Reload and
  choose Resume. A saved preview game resumes on 4.0.18.
- To play against another local account, open `/p/?make=1&variant=baseball&social=accounts`.
  Pick six to nine innings before the second player joins. In a separate
  signed-in browser profile, open the invitation. A third profile can watch
  by adding `&observe=1` to the invitation. The host starts the game and each
  rematch as soon as both sides have a player.
- Run `npm run check -- --files tests/game/staged-hand-client.test.mjs` for the
  local browser check with German and Swedish controls. This includes three
  browser sessions sharing a pitch, a reload between blind commitment and
  reveal, a verified finish, and a rematch on the same pitch. The replay tests are
  `tests/contract/baseball-hand.test.mjs` and `tests/reel/verify.test.mjs`.

The build refuses `KUBB_STAGE_4=true` together with production or a custom
`KUBB_MODES_SOURCES`. Leave it unset to run the shipping registry. The separate
`staged` pin in `vendor/engine.json` comes from
`npm run vendor:sync -- --staged --tag v4.1.8 --repo ../kubb-engine`.
The staged Kubb registry plays 4.3 (`vendor/engine-served/`), 4.1, 3.3 and 3.2. Staged modes
use 4.3 and 4.1, and carry the 4.0 preview. A game always uses the control of its engine.
The local checker package contains every one of these bundles. The production Kubb
allow-list remains 3.3 and 3.2. Promotion and the site stack update are separate
release steps.

### Check the 4.x release candidate

With `KUBB_STAGE_4=true` every mode is open to everybody on loopback, as on the hosted
service. Pause one with `KUBB_DEV_DISABLED_MODES=power`. `KUBB_DEV_MODES` is the account
list that only a build from before 4.0 reads. Neither switch runs on the hosted service.

The static check builds the candidate locally against the engines packaged by
its checker, then validates that site and restores a loopback build. This test
fixture never changes the recorded deployment or the production CLI gate.

A production build of app 4.x requires the recorded checker list `4.3,4.1,3.3,3.2`.
Follow [Adding an engine](CHECKS.md#engines) with the service changes first.
Run the site plan and apply with `KUBB_RELEASE_4=true` for the first addition of 4.1.
The pitches stack takes the list from the site output. Verify both services before
committing the updated deployment record. A subsequent site update keeps 4.1.
The replay-only command refuses an engine list change. Keep the previously
deployed play bundle through these steps. After the coordinated promotion the
production build selects the same engines as the local 4.x candidate, still with
the private preview reader. Public mode grants are a separate decision.

## Engines 3.2 and 3.3 together (from 2026-12-20 until 4.0 is in the App Store)

**The 4.0 apps carry 4.1 alone** (Jamie, 2026-12-26: "Drop both, then upload"). The iPhone,
iPad, Mac, Apple TV, Android and desktop builds from then on leave 3.3 and 3.2 out, so they
share no pitch with the App Store's 3.3 app. The web keeps both for those players until 4.0
is in the App Store, then drops them. What follows is the rule for the builds before.

**Every client but the Playdate carries two engines again** (Jamie, 2026-12-20: "we need
to go back to supporting multiple versions of the engine at the same time. So bundle the
3.2 engine as well as the 3.3 engine in all these releases."). The newest-only rule of
2026-12-17 is over. The builds already in players' hands (the App Store's 3.2.0 apps, the
Vision Pro's 3.2.0, Android 3.2.0 Preview 3) carry 3.2 alone and cannot change, so every
new build carries 3.2 beside 3.3 and plays with them.

| Build                                                                                                             | Carries                          |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Web 3.2.35 and later                                                                                              | 3.3, 3.2                         |
| App Store iPhone, iPad and Apple TV 3.2.0 (908); Vision Pro 3.2.0                                                 | 3.2                              |
| Android 3.2.0 Preview 3 (replaced by Preview 4)                                                                   | 3.2                              |
| TestFlight iPhone, iPad, Apple TV and Vision Pro 3.3.0 (962), at Beta App Review; Mac 3.3.0 (962), Internal group | 3.3, 3.2                         |
| Android 4.0.0 Preview 4 (`v4.0.0-preview.4`, 2026-12-26) and the 4.0 Steam images (`OLDER = []`)                  | 4.1                              |
| Playdate                                                                                                          | its own core; it shares no match |

The rules, in every client:

- **A new solo, practice or local game** runs on the newest engine (3.3).
- **An online pitch** runs on the newest major.minor that the host and every seated
  player carry (the engine's `pitch.engineFor`, below "Playing together"). A 3.2-only
  player taking a seat makes the next game a 3.2 game; when they leave their seat it is
  3.3 again. A watcher never holds a pitch back. The pitch server only relays: it needs
  no change and no engine of its own for this.
- **A setting only the newer engine has** (Kubb Stacking, 3.3) is shown on an older
  pitch as "Not on this pitch" with the reason "Needs every player on version 3.3.", and
  while the document holds it on, the lobby says "Kubb Stacking is off for this game: not
  every player has the newest Throwing Wood." (`newerRows` in `src/ui/lobby.ts`; the words
  in `contract/words.json` `lobby.newerValue`, `newerNote`, `newerOff`, which the Apple
  and Kotlin clients follow). The setting stays in the document, never dropped: it plays
  again once every seated player carries 3.3. An engine before 3.3 rewrites the
  document's `settings` with only the keys it knows, so a 3.3-only setting has to live
  where a 3.2 write keeps it (a top-level key: 3.2's `lobbyOf` keeps every key it does
  not know).
- **A 3.2-only player arriving while a 3.3 game is being played** (stacking on or off):
  the game goes on, on 3.3, untouched. Their app cannot show a 3.3 game, so it shows the card it
  already has for a newer match ("This pitch is playing on a newer version of
  Throwing Wood", the store apps' own words), and they can wait for the next game. If they take a seat for the
  next game, it plays on 3.2, and with Kubb Stacking on everyone reads the two lines
  above before PLAY. The host can wait for them to update, or play on 3.2. Nobody is
  named as at fault.
- **Saved games, replays, watching and pitch links** play on the engine they were made
  on, when the build carries it: every game from 3.2.0 on. A game from before 3.2.0 is a
  record only, with the one sentence of "Looking back at a match" below.
- **Each engine is vendored byte for byte from its own tag**, with its own golden corpus
  checked in CI, and runs in its own Lua state (one each here, a separate
  `lua_State` on Apple and Kotlin), so the two never share anything mutable. An older
  engine is loaded only when a game needs it.
- **3.2 and 3.3 go when 4.0 is in the App Store** ("The rule" above), `onlinePlay` raised
  first (docs/VERSIONS.md).

### Adding an engine beside the newest

The tag first (kubb-engine, the engine's own release), then each client, each in its
own pull request with its tests:

| Client | Command                                                                                                                               | Then                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Web    | `npm run vendor:sync -- --tag v3.3.0 --keep --repo ../kubb-engine`                                                                    | the steps under "Sync" below; `npm run golden`; a changelog entry with `throws: "changed"` |
| Apple  | `scripts/vendor-engine.sh`: `OLDER=(v3.2.0)`, `TAG=v3.3.0`, `.copy("Engines")` in Package.swift, then `scripts/vendor-engine.sh sync` | its docs/ENGINES.md; the Swift engine and two-engine tests                                 |
| Kotlin | `scripts/vendor.py`: `OLDER = ["v3.2.0"]`, `TAG = "v3.3.0"`, then `python3 scripts/vendor.py sync`                                    | its docs/ENGINES.md; the golden tests on desktop and Android                               |

A patch of either carried engine moves only that engine (`--tag v3.2.1` on the web moves
3.2 and keeps 3.3).

## Overlap procedure

How an older engine is kept, retired and dropped. When: "The rule" above.

- **Sync** a new minor with `--keep` (`npm run vendor:sync -- --tag vX.Y.0 --keep --repo
../kubb-engine`). The engine it replaces moves to `vendor/engines/<mm>/`, pinned in
  `older` with `live: true`. The build marks it `live` in the page's engines map
  (`configEngines`, `src/site/config.ts`). What follows in the same pull request: the kept replay fixture moves to the old engine's name and the
  newest's is written afresh (`tools/replay-fixture.mjs`); the tests that name the carried
  engines (the registry, the room's engines, the reel function's `REEL_ENGINES`, the tools' engines,
  the version label's "Also plays") name both; browser tests of a pitch play the newest by
  default and the live older one where a page announces only it; and the new minor's
  CHANGELOG and docs/CLIENTS.md section say what else the page must do (for 3.0, the
  pitch's fields: docs/MULTIPLAYER.md "Making a pitch"). A newest minor of 0 has no minor below it, so `tests/net/live-engines` uses
  the checkout's live older engine, and a match fixture played on the newest
  (`tests/fixtures/solo-<mm>-seed<n>.json`, by `tools/solo-match.mjs <n>`, copied from `build/solo-matches/solo-<n>.json`; on 3.3 seed 22, a match the guest wins, since the badge tests need a win and a computer that does not come back) is written afresh.
- **Live** means the page announces it on a pitch beside the newest (`Pitch.carries` is
  `engines.live()`: the newest and each live older engine, newest first), so the room's
  engine (`pitch.engineFor`, "Playing together") is the newest every player and the host
  carry: the older one when a player's client carries nothing newer, the newest
  otherwise. Solo, practice and watch always start on the newest; a kept unfinished
  match against the computer on a live engine is continued on it (`keptSave` is given
  `engines.live()`). `vendor:check` names each live engine and when to retire it.
- **Retire** it (`node tools/vendor.mjs retire <mm>`) once `onlinePlay` in
  `src/site/versions.ts` names no iPhone version on it, that is when the App Store has
  a version on a newer engine and `onlinePlay` has been raised to it (docs/VERSIONS.md).
  Retiring clears `live` and sets `replaysUntil`, 28 days on: no new match starts on it,
  and every match played on it can be watched again for its whole replay window
  (`src/replay/window.ts`; backend/api/API.md "The replay window"). After that its link
  shows the result, for a year.
- **Drop** it (`node tools/vendor.mjs drop <mm>`) once `vendor:check` says its 28 days
  are over. A live engine is not dropped: it is retired first.
- An engine kept for replays alone is for looking back only: never announced, so a new
  match is never started on it, and a kept solo match on it is not continued. A match on
  it in play elsewhere can be watched.
- `/engine/` says the site plays the version before the newest on a pitch that needs it
  (`src/site/landing.ts`, its site test); a sync or drop that leaves no live older engine
  changes those words.

Before 2026-12-08 the rule was "play on the newest, replays for 28 days" (the owner,
2026-12-04): a replaced minor was kept for replays only, so an iPhone a minor behind
could not share a pitch with the web; and from 2026-12-01 to 12-04 the newest engine
alone, with no replays (engine 1.10.0: "Just drop backward compatibility and playing
saved games as a requirement until we get further along."). Before 2026-12-01 the site
carried the engines of the current App Store and TestFlight iPhone builds (the owner,
2026-11-22). Which engines were dropped when is in this file's git log.

## Vendoring

`vendor/engine/` is the newest engine, kubb-engine at the tag in `vendor/engine.json`,
byte for byte, never edited by hand. The supported set is written in that one file (its
`tag`, and `older`: each older engine by major.minor, `live: true` or `replaysUntil`; the newest is
3.3 and `older` holds 3.2, live, for the 3.2.0 apps), read by the build, the registry and the reel function's
`REEL_ENGINES`.

| Command                                      | What it does                                                                                                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run vendor:sync -- --tag v2.1.2`        | A patch: moves the engine of that minor to the tag (the newest or an older one; an older one stays as pinned).                                            |
| `npm run vendor:sync -- --tag v2.1.0 --keep` | A new minor, the old one carried beside it in `vendor/engines/<mm>/`, live.                                                                               |
| `npm run vendor:sync -- --tag v2.1.0 --drop` | A new minor that replaces the newest and drops it.                                                                                                        |
| `node tools/vendor.mjs retire 1.13`          | A live older engine stops playing new matches; kept for replays until its `replaysUntil`, 28 days on.                                                     |
| `node tools/vendor.mjs drop 1.13`            | Stops carrying a retired older engine (once `vendor:check` says its 28 days are over).                                                                    |
| `npm run vendor:sync`                        | Writes every pinned engine again at its own tag, and `backend/pitch-server/names-words.json` from the newest.                                             |
| `npm run vendor:check`                       | Every pinned engine against its own manifest and bundle hash, nothing unpinned under `vendor/engines/`; names each live engine, warns of one due to drop. |

### An engine on trial

Jamie, 2027-01-02, asked for a way to play an experimental engine on the web before it is a
release. An account given one has "Using engine" in Settings, with its versions in a
drop-down; nobody else sees the row. The pick is kept on the device and is for games against
bots and for Watch bots. Everything online plays on the engines above, always.

- **What it is:** `vendor/engine-experimental/<major.minor>/`, pinned under `experimental` in
  `vendor/engine.json`, one a minor. Its tag is `try-X.Y.Z-N` in kubb-engine, which may be on
  a branch: N counts the tries of a version that is not released yet, and the name keeps it
  out of the engine's own releases. The minor must be one the site does not carry.
- **Its own Lua module and runtime.** Physics in C belong to one engine version, so a trial is
  served with its own `kubb.wasm` and `runtime.mjs` (`experimental` in the page's config,
  `tools/build.mjs`). They are fetched when a game is started on it and never before, and the
  installed game does not keep them for offline.
- **No other list has it.** `carried()`, `live()`, `clientEngines` and `packagedEngines` leave
  it out, so no pitch announces it and the checker cannot replay it. A match on it is therefore
  not sent, earns no badges or chips and has no link (`trying` in `startSolo`). It is kept on
  the device while it is played and goes on on its own engine. MENU shows which engine plays.
- **Who has it** is the account's `engines` (API.md "Engines on trial"), which only
  `./tw engines` in the workstream writes.

| Command                                                   | What it does                                                                       |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `npm run vendor:sync -- --experimental --tag try-4.4.0-2` | Puts that minor on trial, or moves its trial to another try.                       |
| `node tools/vendor.mjs drop --experimental 4.4`           | Ends the trial, before or when the site takes that minor (`vendor:check` says so). |
| `KUBB_DEV_ENGINES=1 npm run dev`                          | Every account on this machine's api has every engine on trial.                     |

### The pitch server's engine

`vendor/engine-served/` (`served` in `vendor/engine.json`) is the engine the pitch server plays
matches with ([SERVER-GAMES.md](SERVER-GAMES.md)), and the newest engine of a 4.x page.
`node tools/vendor.mjs sync --served --tag v4.3.5` moves it; then change `SERVES` in
`backend/pitch-server/src/engine.ts` and raise the server's VERSION. A match is served only on
this engine's major.minor, so it moves to a new minor before any app does.

Each engine release from kubb-engine 3.3.1 lists its calls in `engine.json` (`calls`,
each with `since`). `node tools/engine-calls.mjs` reads every engine call the web makes
from `src/` and checks it against each carried engine's list; `tests/engine/calls.test.mjs`
does the same in `check` (the newest engine, 3.3.4, must have a list). A call the web makes only after
`engine.has("name")` may be missing from an older engine. An engine whose `engine.json`
has no `calls` (3.2.2, today's older one) is skipped by name in the test's output.

How the page holds several engines: the registry (`src/engine/registry.ts`) makes each
carried engine the first time it is asked for, one Lua state apiece; each one
loaded is registered with the room's logic too (`useOlderEngine`,
`src/net/room-engine.ts` `addRoomEngine`), so a match on a live older engine is checked
move by move on its own engine (`roomMinor`). An engine kept for replays alone is loaded
only when one of its matches is looked back at (`engineFor` in `startReplay`,
`Pitch.showSealed`, the embed), and the Game draws and reads the score sheet from it
while that match is on screen. The menu has no "Also plays" line.
`tests/engine/vendor.test.mjs` (keep, retire, drop), `tests/net/live-engines.test.mjs`
and `tests/game/live-engines.test.mjs` (a pitch on a live older engine, and one on the
newest), `tests/net/engines-replay.test.mjs` and `tests/reel/engines.test.mjs` keep
it tested against a second engine made at test time. `REEL_ENGINES` and
`/version.json`'s `also` and `detail` keep their shape: the api and reel functions and
the iPhone and TV apps read them.

## Playing together

A pitch plays on the room's engine, the newest the host and every player carry
(`pitch.engineFor`; the engine's `docs/PITCH.md` "The room's engine"). The page announces
the newest and each live older engine, `me = { engine: "3.3.0+engines", engines: ["3.3", "3.2"] }`,
with `engine` spoken down to the room's, `"3.2+engines"` on a pitch that plays 3.2 (one
with a 3.2.0 app seated). A player whose
client carries no engine in common (an iPhone build older than every live engine, an
old tab) leaves the pitch unable to start, and the lobby says so kindly, naming nobody as at fault (`Pitch.blockedText`,
`src/net/pitch.ts`; the words in `src/net/update-words.ts`; docs/VERSIONS.md "What a
pitch says"). A watcher never holds a pitch back. A match on an engine the page does not
carry is never played here: "This match is on an older version of Throwing Wood, which
this page no longer plays. You can watch it, and play the next one once everyone has
updated."

## Looking back at a match

A match made on an engine the site does not carry cannot be played again, so every
place it can be opened fails kindly, with one sentence and nothing broken around it
(`OLD_REPLAY` in `src/replay/player.ts`):

> This match was made on an older version of the game and can no longer be replayed.

| Where                                          | What it does                                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A game's REPLAY in the lobby's games           | Card "Can't replay this match" with the sentence and OK; OK puts the lobby back (`Pitch.replayRefused`).                |
| A shared match's page, `/p/<code>` (sealed)    | Card "Can't replay this match" with the sentence and HOME.                                                              |
| An observer at a wiped pitch with a kept match | The same card as a shared match's page.                                                                                 |
| The embed, `/e/<code>`                         | Its quiet card: the match's result as the title, the sentence, and OPEN THE PITCH; no engine is loaded.                 |
| Sharing an old match against the computer      | The share check refuses `why: "engine"`: "This match was played on another version of the game, so it can't be shared." |
| A kept unfinished solo match                   | Card "Can't continue this match", the sentence ending "continued"; OK, the normal start (`keptSave`).                   |
| The same, made on a newer engine               | Card "Your match is still kept"; OK, the normal start. The match stays on the device (`keptSave`, `keepSave`).          |

A match past its 28 days (`src/replay/window.ts`) is not played either, whatever its
engine: the api answers its result instead of its replay (backend/api/API.md "The replay
window"), and each place says so in one sentence, `EXPIRED_REPLAY`: "This match is no
longer available for replay." (the owner, 2026-12-04: "We don't need all the details."):

| Where                                  | What it does                                                                                                                           |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A shared match's page, a wiped pitch's | Card with the winner as its title ("Lucky Larch won") and the sentence; JOIN THIS PITCH for a wiped pitch, HOME (`Pitch.showExpired`). |
| A pitch's lobby                        | No replay; "The last match is no longer available for replay." (`EXPIRED_LAST`, `Lobby.setLast`).                                      |
| The embed, `/e/<code>`                 | Its quiet card: the result as the title and the sentence (the pages function's `expired`).                                             |
| The link's preview                     | The result, without "Watch the replay."                                                                                                |

A kept match whose snapshot holds a name the game did not make is refused the same way,
with "This match has a name the game didn't make, so it can't be shown."
(`NAMES_REPLAY`; docs/MULTIPLAYER.md "Names").

- **Records and reports** (`src/net/record.ts`, `report.ts`) name the engine that played
  (`engine.version`) and the bundle it was loaded from (`luaFor` in `src/site/config.ts`).
- **The tools** (`tools/engines.mjs`): `games:replay` and `reports:replay` play each
  match or report on its own engine where the checkout carries it, else on the newest
  (`--engine <mm>` plays all on one); a snapshot of another minor is refused by its
  engine tag, and the tools say so.
- **Tests**: each carried engine plays its own kept replay on every check, the newest
  `tests/fixtures/replay-north-south.json` (`node tools/replay-fixture.mjs`) and an older
  one `replay-north-south-<mm>.json` (`--engine <mm>`; a sync with `--keep` moves the
  old newest's fixture to its major.minor's name and the newest's is played afresh), and the newest its golden corpus when the engine or
  its Lua changed (`npm run golden`); an old match's sentence in every place above is
  `tests/game/engines-client.test.mjs`.

A dropped engine takes its fixtures and the tests only it can exercise with it, and the
kept replay and snapshot fixtures move to the newest engine (the kept replay played
afresh, the snapshots retagged); what went with each engine dropped is in this file's
history.
