# Game modes on the web

A game mode is a game of its own on the same pitch, with the same throw. Its rules are the
engine's; what this page adds is a folder, `src/modes/<id>/`, and one line in
`src/modes/index.ts`. Deleting both removes it. Nothing outside a mode's folder may ask
which mode is playing: shared code asks the module.

In code, on the wire and in storage a mode's key is `variant`; Kubb is its absence. Players
see the word "mode".

On the 4.0 client every player has every mode. The 3.x preview is for accounts whose
`modes` lists the game. A module's `betaOnRelease` keeps its Preview label visible
on the picker, Home card and setup, even before a network answer.

A mode the site is not ready to open is named in `NOT_OPEN` (`src/modes/index.ts`): the
deploy build leaves it out of the page's list even when the vendored engine plays it, and a
link to it says it is not on the site yet. Local builds open it.

## The module

`src/modes/<id>/index.js` has one default export. All but `id` and `name` are optional.

| Field        | What it is                                                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name` | the `variant` value, and the name players see                                                                                                |
| `art`        | the picture on the home screen: the address of a transparent `.svg`, `.png` or `.webp` (`import art from "./art.svg"`)                       |
| `line`       | the few words under the name on the home screen                                                                                              |
| `about`      | one sentence for the picker of all modes                                                                                                     |
| `home`       | the home screen's card and what is behind it: `{ scenery, place, line, go, hello, level, levels }`, below                                    |
| `brief`      | `brief(view, need)`: a game in a few words for the list of games ("Bottom of the 4th, 3 to 3")                                               |
| `match`      | newMatch options the mode sets on every new game (`{ raising: "auto" }`)                                                                     |
| `css`        | the mode's stylesheet as text (`import css from "./style.css"`), in the page while the mode is open                                          |
| `togo`       | `{ line, again, won(name) }`: the words of the throw to go, where winning it is not going first                                              |
| `changed`    | `{ rev, title, text }`: what a game kept under older rules hears where revision `rev` is the engine's; any other change has the shared words |
| `strip`      | `false` hides Kubb's score plate, for a mode with a score of its own                                                                         |
| `turns`      | `false` hides the words that say whose turn it is, for a race                                                                                |
| `scenes`     | the mode's scenes by id, the first the default (`{ ballpark }`): each `({ reduced })` gives a look, a scene's object (docs/SCENES.md)        |
| `hud`        | `hud(ctx)` gives `{ update(view, need), destroy? }`: the parts always on screen                                                              |
| `moments`    | `moments(ctx)` gives `{ play(event, view), destroy? }`: the big moments. `play` may answer a promise                                         |
| `end`        | `end(ctx)` gives `{ show(need, view), destroy? }`: the end screen. `destroy({ replaced: true })`: the match ended another way than it said   |
| `how`        | `how(ctx)` gives `{ destroy? }`: the rules, on `rulesPage`. `ctx.close()` closes it                                                          |
| `pace`       | `"race"`: your own throw flies at its speed, its wood settles fast, and the next aim opens with no rest (game.ts `racePace`)                 |
| `fixtures`   | `() => import("./fixtures.js")`, for the development page                                                                                    |

`view` is the engine's `need().variant`; `need` the whole need.

A mode with a second game of its own may also give `gameOptions(game, { engine, name, level })`,
what a game at Home other than its first is set up with (its players), and `rivals(view)`,
how many computers a game is against where it is not one (Games: "You vs 7 Beginner Bots").

**Each view.** `hud.update` is called with every view the game takes, more than once with
the same one: it draws what it is given. Then `moments.play` is called once for each of
`view.events`, in order, each after the one before it has finished. The game stands still
meanwhile (no aim, no computer), 8 seconds a moment at most. A match opened part way, one
against the computer or a shared one, does not play its last moment again. `end.show` comes after the last moment, once. Moments may
also have `skip()`, which ends what shows now: THROW pressed over it calls that.

**The scene** is drawn with two more fields in what its hooks are given: `variant`, the
mode's view now, and `pitchFrame`, the side (`"A"` or `"B"`) whose frame the pitch is in.

**Escape**, and a controller's back, close the rules, then give up a pick, then ask the
module's `hud.back()`, which answers true when it closed something. Else it is MENU's.

## Who may open one

A mode's address names it with `/p/<code>?variant=<id>`. A live mode is everybody's, on a
pitch as against the computer, signed in or not (the owner, 2026-12-25: "Once live everyone
should engage with them the same"). Only a mode still being built is some accounts' alone,
and no 4.x page carries one. An invitation can open immediately, independent of the
first-game Home menu. The pitch server decides who may return to a paused mode's
game. Joining, watching and resuming bypass the hand lesson.

A 4.x page offers every mode it carries, signed in or not, online or offline
(`src/modes/availability.ts`). It never asks an account's list. The one exception is a
mode the server has paused: the last good `GET /api/modes` names it in `disabled`, and is
kept on the device. No answer, an old server or an error hides nothing. Home shows what the
device knows at once, asks again, and asks on reconnect. A paused mode with a local game,
or one under way with somebody else, offers Resume only: a game that was started can
always be finished. A link to a pitch of one still opens, and the
pitch server lets in who has a seat in its match. Setup and rematch check for a pause again.

Home alone holds the modes back from a brand-new player, and shows them **locked** (Jamie,
2026-12-24: not hidden, so that they are found). The rule, for every client:

- **Who.** A player is new until one of these is true (`access.returning()`): this device
  has finished a match, of Kubb or of a mode; it made a throw with the throw from before
  4.0; or the signed-in account has a game, Kubb's or a mode's, one still under way too.
  Throws or a lesson alone, with 4.0's throw, do not count.
- **What is shown.** Every mode Home would offer a returning player, in the same order and
  places, Kubb first and picked. Kubb is open. Each other one has its own picture (faded),
  name and description, and a lock. A paused mode is left out, as it is for everybody, and
  one with a game under way offers Resume only, never the lock.
- **The words.** One line, the same for every mode: "Finish a game of Kubb to open this
  mode." (`MODES_TEXT.locked`, in every language in `contract/words.json`).
- **Looking at one.** The arrows, a swipe and the arrow keys go to a locked mode as to any
  other. Its card has the lock, the place's name and the line, and nothing to press: no
  PLAY, level, Play a friend, rules or Games. Pitches keeps its tab. A screen reader hears
  the line with the mode's name. A locked mode is not kept as the one picked, so the next
  visit starts on Kubb.
- **Choosing one.** A press on a locked mode in "Choose a mode" starts nothing and opens
  nothing: the list stays, and the line is said again to a screen reader. The keyboard
  reaches it, and it says that it is off (`aria-disabled`, not `disabled`) and why.
- **Opening.** All open together as soon as the player is no longer new, with no reload. A
  mode being looked at then becomes the one picked.

A link or an invitation opens its mode for anybody, new or not.

A guest makes, joins, watches and finishes a mode's pitch as they do Kubb's, and may take
everyone to another game. Only chips, badges and a place in Games need an account: the end
card offers to sign in for the games after it (a guest's seat in a mode's match cannot be
claimed later: backend/api/API.md "Claiming a match").

## The engine

For the local 4.0 client, see [Play the 4.0 client locally](ENGINES.md#play-the-40-client-locally).
It starts new games on 4.1 and can resume a preview game on 4.0.

In the shipping build, a page opened in a mode plays wholly on the modes' engine (4.0), which is its whole engine
registry. A Kubb page never loads it, names it or announces it: it is in the page config as
`modeEngine`, apart from `engines`. It is vendored in `vendor/engine-modes/`, pinned as
`modes` in `vendor/engine.json`:

    npm run vendor:sync -- --modes --tag v4.0.2 --repo ../kubb-engine

**Once that has merged, the site stack is applied** (`docs/CHECKS.md`, "A new modes
engine"). The reel function plays every finished mode game again on its own copy of this
engine, and a merge does not deploy it: until the apply, games on the new engine are played
and listed, but not checked, and pay no chips.

No other engine moves with it, and the release label does not name it. `modeEngine.modes`
lists the modes it plays: the page of one it lacks says that it is not on the site yet. A local build may take an
engine still being written, by its module map (kubb-engine's `tools/development.mjs` writes
one as `build/development/sources.json`); the deploy build refuses it:

    KUBB_MODES_SOURCES=<path to sources.json> npm run build

## Against the computer

`/p/<code>?solo=1&variant=<id>&play=1` (`src/modes/solo.ts`) starts a game at once: you on
side A, the computer on B at the level picked on the home, with the module's `match` over
the engine's own options. A game left unfinished is offered first, or gone on with at once
with `&resume=1` (Games). It is kept as "Games" below says.
A finished one is sent for the signed-in account by Kubb's own path
(`src/net/solo-recording.ts`: once, kept until the api has it and tried again on a later
load), and `actions.paid()` is the end screen's line of where
that stands and what it paid. Signed out, nothing is sent: the line asks the guest to sign
in, as Kubb's end card does (`paid.ts` `guestLine`), and the game goes to that account with
the sign-in (`sendGuestMode`). It is also among the device's guest games
(`src/net/guest-games.ts`), so any other sign-in that day takes it along. One too long to
send asks only for the next. No share. MENU has How it plays in place of the score sheet, and
Feedback, whose report names the mode (`variant`, `game`: `src/net/report.ts`). Emotes work as they do against Kubb's computer. A module with no `end` gets a
plain card with the engine's title.

A Web Lock protects the active save slot as well as the match itself.
After a dialog or async lookup the page checks that the exact save offered
is still current. A guest start stays local even if resumed after sign-in.
A race's final snapshot stays on its browser history entry so a reload
can show the standings again without recording another result. A fresh
game clears the snapshot.

In a race against the computer the computers' throws are worked out a slice a frame, ahead
of their time (engine 4.0.12): every `frame` of a race passes a slice (`Game.raceTick`,
`aimFrame`), and the computer is never held back for a swing. The rest of the race after its
player is out runs in slices too (`Game.raceRushOn`).

A race against the computer stands still while the menu or a sheet covers it
(`Game.raceHold`, by `game.modal`), a throw in the air with it, and goes on when the last one
closes. One held because the page was away waits for Go on (`ctx.pause`, `ctx.resume`). A
shared pitch's race never stops: its clock is the server's.

The engine's computer may act in a mode before it throws, or answer the mode's question:
an action with no throw, which the Game logs and shows like any other (`variantCpuTick`,
`aimFrame`).

## With a friend

Play a friend in a mode opens the player's Backyard (`/p/?make=1&friend=1&variant=<id>`; API.md
"Backyards") and has it play that mode. A guest is asked to sign in. Any other pitch can play the
mode too: its host picks it between matches ("Play something else" below). `src/modes/pitch.ts` is
Kubb's shared pitch (`src/net/pitch.ts`) with a mode's own way in and out of it:

- **In.** The pitch's record is read first, so a code opens as what it is: a mode's link
  without its mode, or Kubb's with one, goes to the right page. A join names the mode, and
  carries the card of a player who has one (PROTOCOL.md section 4e). A pitch server before 71
  refuses a join with no card; the page then says to sign in.
- **A first visit.** A device that has never played sees Kubb's welcome (`src/ui/welcome.ts`)
  with the mode's name, place and picture: a made-up name, JOIN THE GAME, sign in, or JUST
  WATCH. No side is taken for them until they say.
  A pitch server older than modes (before 50) writes no mode into the document: the page
  says that the game is not on the site yet, and nothing is played or written.
- **The lobby is Kubb's** (`src/ui/lobby.ts`), told what the mode plays by
  `ModePitch.playFacts`: its name, its place, its own options in place of Kubb's, and the
  most a side seats. That is the engine's `seats` (`seatsIn`, `src/modes/options.ts`): six in
  engine 4.3, one before it. Whoever comes takes a place on the side with fewer, once a
  visit; JUST WATCH and MOVE TO are theirs after that. A side with nobody on it is the
  computer's. The host's PLAY begins every game: nothing begins by itself.
- **Turns in a team** go round it, as Kubb's do. A teammate who is here takes the turn of one
  who is away; nobody else does.
- **A game in lanes** (King Race and Kubb 99): the engine's `games[].pitch` says so,
  `{ fill, lanes, seats, options }` (`hallIn`). Its lobby is one list in place of two sides:
  the people in the order of their lanes, an open place, and the bots that fill in up to
  `fill`. More people than that take a lane each, up to `lanes`. A race needs every racer
  connected (the pitch server refuses a start without them: `away`), so somebody with a place
  who is away at PLAY gives it up, and may be back for the next. A module whose games are
  played on pitches of their own names them in `pitchGames` (`[{ id, name }]`): Play a friend
  then asks which, and Play something else has a row for each. See docs/MULTIPLAYER.md "Kubb 99
  with other people".
- **A side of several** (`ctx.side(X)`): `name` is "Us" or "Them", for a score; `said` is "Your
  side" or "The other side", for a sentence. A side of one has no `said`.
- **Waiting.** A turn is its player's alone, however long they are away. A match is kept a
  week, and an account takes its seat up again from any device. When the other player has
  not thrown for a week, the one who waits is asked on opening the game whether to keep
  waiting or end it (`watchLong`): it is a win, exactly as if the other had resigned. The
  pitch says when (`match.claim`, PROTOCOL.md section 4e). Not offered yet while the other
  owes a throw to go or a kubb to raise: there the engine holds a resignation for later.
- **A mode paused.** A player may still finish a match they are in:
  the pitch lets it into that match alone (server 62), and starts no other with it.
- **The match** has the module's `match` over the engine's options, and the blind throw to
  go where the mode opens with one.
- **A card over the pitch** (a question, the end, a pause, the rules) is an element with
  `role="dialog"` and a name. That is what the keyboard and a controller work while it
  shows (`src/ui/game-focus.ts`); Escape stays the mode's `back`, then MENU's. A part of it
  that scrolls says `data-scroll`. The end's frame is `src/modes/end-card.ts` for every
  mode: the dialog, the ways on and the focus; a mode gives its look and what stands in it.
- **The end** is the module's `end`, whose `actions.again` starts the next game on the same
  pitch; a module with none gets a plain card.
- **A race** (`pace: "race"`) is played in its lanes' own order where the pitch and every
  page there can (`src/modes/lanes.ts`, docs/MULTIPLAYER.md "A race"): no throw is refused
  because another lane's came first.

Emotes are Kubb's, players' and watchers'. Nothing a Kubb pitch does for a person's record
happens: none of its counts, badges, replays, following or open list (a mode's chips and badges are its own).

### Local browser participant

The staged browser test in [ENGINES.md](ENGINES.md#play-the-40-client-locally)
can also play a seat in a local coordinator's match with other clients.
Run `TW_SHARED_URL=http://127.0.0.1:<port>/web node tools/baseball-peer.mjs`.
It serves a staged build and polls that URL for a JSON command, retrying on 204. It posts one JSON answer there per command. Use only the stand-in from
`tools/pitch-dev.mjs` with `stage4: true`, `modes: ["baseball"]` and
`verifier: true`. A test account's `tw_session` cookie stays on this machine.

- Supply `variant` as `kubb`, `baseball` (default), `power` or `speed`. Give
  the stand-in the modes being exercised. Speed uses King Race with the
  normal countdown and a real clock. Kubb starts when the host polls the
  lobby once both players have seats. Power can buy an available bonus
  baton with `op: "buy", move: "bonus"`. Run `node --test tests/game/shared-modes-client.test.mjs`
  to exercise all three locally.
- `op` is `host`, `join` or `watch`. Supply `apiUrl`, `pitchUrl`, `cookie` and
  `locale` (`en`, `sv`, `de`). The host selects `innings` then returns `code`.
  The others use that code. A watch link with `bare: true` exercises mode discovery.
- Poll `state` for the local match number, sequence, hash, turn and score.
  Wait for matching hashes and `mayAct` before requesting `throw`, `choose`
  (bat first), `raise` (Auto) or `punish` (Place it). A throw uses three timed
  button presses. Use `miss: true` to release early, including in the final
  half when batons are unlimited.
- `reconnect` reloads the same browser tab. A player can `resign` or ask for
  a `rematch` after the result. `close` leaves the pitch. `stop` exits.

## Home

A brand-new player sees the other modes locked until the first finished game ("Who may
open one"). A saved game stays reachable when its mode is turned off for new starts.

When other modes are available, the home screen shows the picked mode's
picture (`art`, transparent, about 5:4) floating in the open middle where the speech bubble
is for everyone else, with its `name` and `line` under it and an arrow either side. The
arrows, a swipe and the arrow keys change the mode; a tap on the picture opens every mode.
Kubb is always the first (`KUBB_MODE`, `src/ui/look/modes.tsx`). The mode picked is kept on
the device. The account, the chips and the other tabs do not change with it.

In a mode its own card stands in the Backyard's place, from the module's `home`:

| `home`    | What it is                                                                                 |
| --------- | ------------------------------------------------------------------------------------------ |
| `scenery` | the picture behind the home, `{ src, base }`, below                                        |
| `place`   | where it is played, the card's title ("Ballpark")                                          |
| `line`    | the few words before "you vs Beginner Bot", when there are any                             |
| `go`      | the big button's words (PLAY when absent)                                                  |
| `hello`   | the wide home's large line, in place of "Hi Name!"                                         |
| `level`   | the computer's level until the player picks one (`beginner` when absent)                   |
| `levels`  | the levels its engine plays, for the card's CHANGE (`beginner`, `club`, `pro` when absent) |

Under it: Play a friend, and How it plays when the module has a `how`, which opens with no
game under it (`src/modes/how.ts`): there `ctx` has only `root`, `close()`,
`reduced()` and `options`, the value of every option as picked ("Options").

Behind it all is the picked mode's `scenery` (`src/ui/look/scenery.ts`), Kubb's too: `src` an
address (`import scenery from "./home-background.svg"`, drawn 3:2 and at full strength),
`base` the colour it fades into on a tall screen. It fades from one mode to the next, or
swaps with reduced motion. Only the pictures of the account's own modes are fetched. The page
quiets it under the hero and the controls, and each part of that is one number on
`.lk-scenery` (`src/styles/game/modes.css`):

| Number                  | What it is                                                                 |
| ----------------------- | -------------------------------------------------------------------------- |
| `--dim`                 | how much of the dark brown lies over the picture                           |
| `--saturation`          | how much of its colour it keeps                                            |
| `--tall`, `--fade-from` | on a tall screen: its share of the height, and where it starts to fade out |
| `--fade-time`           | from one mode's picture to the next                                        |

A build from before 4.0, for an account with no modes, has the Park and the speech bubble as before, and fetches none of
these pictures.

## Options

What a player picks before a game, as Baseball Kubb's innings, is the engine's list: `modes`
gives a mode's `options`, `[{ id, name, default, choices: [{ value, label, text }] }]` (engine
4.0.10). Nothing on the page names an option, so a mode's next one needs no code here but what
the mode itself says about it. `src/modes/options.ts` reads the list, holds a choice to it and
puts it in words; what is picked is `{ [id]: value }` with the defaults left out, as the engine
keeps it.

- **Against the computer** a card sets the game up before it begins (`setupCard`, `solo.ts`), after
  the home's big button: a row of buttons an option, open on the last choice, which is kept on the
  device (`modeOptions`, `saves.ts`). A mode with no options has no such card, and neither does a
  game gone on with or a rematch: the choice is the match's `variantOptions` and the kept game has
  it. The home itself says nothing of options.
- **On a pitch** it is the document's `variantOptions`. A pitch begins with its maker's last
  choice; the host changes it on the waiting card, and anybody else reads it there. It stays for
  the next game. START is refused when a player's page is older than the option (the feature
  `variant:<id>:<rev>:<option>`, the engine's `startCheck`).
- **In Games** it is said after a game's line when it is not the default ("9 innings"): this
  device's from the kept game, the others from the api's `options`. The home runs no modes' engine,
  so the build asks it once and puts the lists in the page (`modeEngine.options`, `tools/build.mjs`).

## Games

In a mode the Pitches tab is Games: the games to go back to, then the finished ones, each
with the module's `brief`. A game against the computer is kept on the device after every
action under the mode's own key (`src/modes/saves.ts`), apart from Kubb's kept match. It
goes on only on the engine and the rules (`rev`) it was started with.

A game this device sent is known by the id the api gave it (`sent`), so it is listed once here
and by the api on every other device.

Games with other people come from the api (`src/modes/online-games.ts`), on every device:
whose turn it is, how it ended, and a pitch nobody has come to yet. The tab counts the
games that wait for this player. Under the list, "your turn" notices are turned on and off
(`src/modes/turn-notices.ts`; the browser is asked only from that tap).

## What a part is given (`ctx`)

| Call                            | What it does                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`                          | the part's own element, over the whole screen. Taps go through it: a control sets `pointer-events: auto`                                                                                                                                                                                                                                                         |
| `view()`, `need()`              | the engine's words now                                                                                                                                                                                                                                                                                                                                           |
| `mayAct()`                      | whether this device acts now (false during a moment)                                                                                                                                                                                                                                                                                                             |
| `mySide()`                      | `"A"`, `"B"`, or null while watching                                                                                                                                                                                                                                                                                                                             |
| `side(X)`                       | a side's `{ name, face }`, as Kubb's score plate has them                                                                                                                                                                                                                                                                                                        |
| `act({ act, ... })`             | sends the mode's own action, logged, hashed and shared like a throw: `{ ok, why? }`                                                                                                                                                                                                                                                                              |
| `pick("kubb")`, `pick("point")` | the next tap on the pitch, for a move that is aimed: a promise of `{ kubb }`, `{ x, y }` or null                                                                                                                                                                                                                                                                 |
| `cancelPick()`                  | gives a pick up; so do Escape and the next view                                                                                                                                                                                                                                                                                                                  |
| `whole(on)`                     | shows the whole pitch, on a phone too, while a move is aimed; the next view puts it back                                                                                                                                                                                                                                                                         |
| `hold()`                        | in `moments`: the game waits on this moment past the 8 seconds, until the function it answers is called                                                                                                                                                                                                                                                          |
| `screenOf({ x, y })`            | a ground point's place on the screen, CSS px, or null                                                                                                                                                                                                                                                                                                            |
| `items()`                       | the pieces as drawn                                                                                                                                                                                                                                                                                                                                              |
| `openHow()`                     | shows the rules                                                                                                                                                                                                                                                                                                                                                  |
| `sound`, `reduced()`            | the page's sound (or null), and whether motion is to be reduced                                                                                                                                                                                                                                                                                                  |
| `actions`                       | what the end screen may offer: `again`, `home`, `games`, each a function or absent, and `other()`, which answers a function for "Play something else" or null, asked when the end shows; and `paid()`, which answers the line of what the game paid and the badge levels it brought (an element that shows itself once the api knows, src/modes/paid.ts) or null |

Points are in the frame the view is in, the thrower's, as everywhere on this page. A part
keeps to `ctx` and never reaches for the Game. The host is `src/game/mode-host.ts`; the
Game's side is `useMode(module, { actions })` and `actVariant(action)`. A need of kind
`variant` is a mode's own question: the aim is put away until the mode's action answers it.

A mode may ask for a kubb to be put down by hand on a line: `view.place`, `{ side, kubb,
left, at, free }`, with `free` the stretches of the line it may stand in (Baseball's kubb left
standing). The Game shows that itself, on the punishment kubb's screen: the kubb slides along
the free stretches by a drag, a tap, the arrows or a stick, and PLACE IT sends `{ act: "place",
x, kubb, frame }` (`src/game/placement.ts`). The module draws nothing for it.

## Play something else

The host of a pitch, between matches, picks what it plays next: Kubb, another mode, or a mode's
other game (`src/modes/other.ts`: the lobby's card, the end screen, and in Kubb the lobby's menu and
the end card). Nobody moves: the pick is an ordinary write of the lobby document (`setGame`,
`src/net/lobby.ts`; PROTOCOL.md 4f), everyone's page follows it (`followGame`, `src/net/pitch.ts`)
under "Changing the game…", and they keep their seats. A player whose app lacks the mode is told to
update. Whoever sat out a game here, or gave their place up, stays out until they take one; before
the first game everyone here gets a place. `move`, which took everyone to a new
pitch, stays on the pitch server for older apps.

## Badges

The modes' badges are a list of their own (backend/api/API.md "Mode badges"), which only the
api tells and only to a signed-in player who has a mode, as everybody has in 4.x. `src/badges/mode-badges.json` is all of
it: names, words, what is counted and every level, each a first guess. A count names facts of the
engine's (its docs/MODES.md, `facts`), so a new badge is usually an entry there and its
coin. Players have the ones marked `live: true`; mark one once it can really be earned, and
the games already played count for it.

- **The Badges tab** has a grid a mode and one across them under Kubb's, for who has the
  mode (`setModes`, src/ui/look/badges.tsx). Kubb's count, Next card and grid stay its own.
- **The end screen** shows the levels a game brought in `actions.paid()`'s element, under
  its chips, so a mode's own screen does nothing for it (src/modes/paid.ts).
- **The game's row.** On a pitch that element's `row` is a promise of the api's row for the
  game (null when none came). Speed Kubb's two end cards read it: a race the row says was
  `too-close` has no winner, so they hold the headline where it could be, 22 s at most, and
  change it when it is (src/modes/speed/verdict.ts).
- **The coins** are drawn like Kubb's (`npm run art:modes`, tools/render-mode-art.mjs), each in
  its mode's place with the mode's band inside the level's ring; what is on each is
  `tools/art/mode-art.json`. `npm run art:modes -- --sheet <folder>` makes contact sheets, one
  of all and one a group. `check` holds public/art/modes/ to a fresh drawing.

## The development page

`npm run build`, `npm run preview`, then `/modes-dev/?mode=<id>&step=<n>`. It is in no
deploy build. The pitch, camera and throw are the real game's on the Kubb engine this page
carries; the mode's view is laid over the engine's need, so a mode can be built before its
engine is. `fixtures.ts` exports `{ steps: [{ label, view, need? }], act(action, view) }`:
`need` goes over the engine's (`{ kind: "over", winner }`), and `act` answers an action with
the next view, or `{ ok: false, why }`.

## The hand in web 4.x

Every mode uses the same three presses. THROW starts the hand, POWER turns
it at white and RELEASE lets go at gold. The button stays put. Space, Enter
and the primary pointer all use the same event clock. After THROW the whole
pitch takes the next two presses. Touch, mouse and keyboard aiming stop until
release or cancellation. The translucent hand clears during follow-through.
The engine supplies both rates and the playable windows in `dial.timing`.
Send one raw `hand` pair to the session, never widen it a second time. Online
play and replay still carry the measured stroke.

A new player starts on Easy unless the device already has an explicit
choice. The modes keep that choice separately in `throw4`. A match always
uses its actual thrower, with Standard for an omitted level. Races retain
Standard. The 3.x client and its earlier trial are independent.

A player's first new solo game or newly created pitch begins with a skippable
field throw, before the session starts. The hand waits at both centers for
confirmation, then the same shot runs continuously. Both shots start at
4.25 m with ARC 40°. Joining a pitch, observing
and resuming a game bypass the guide. How to throw opens
`/practice/?variant=<id>` through the same door. After the guide
this is normal 4.x practice starting at the outside baseline. There is no
control selector. The 4.x labels, prompts and corrections live in
`src/game/hand.ts` and the generated words contract.

On engine 4.0.18 the computer also uses the three presses. In Baseball and
Power, Beginner throws on Easy, Club on Standard and Pro on Hard. The races
use Standard at every skill and count the actual swing and reset time.
The engine measures and replays the computer's stroke. The page supplies
no extra error or delay. The revisions are Baseball 3, Power 2 and Speed 2
(King Race 2 and Kubb 99 2.3). A game saved under an earlier revision
offers a new game of the same kind.
