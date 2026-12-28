# A shared pitch

What happens on `/p/<code>` (without `?solo=1`): the lobby, then a match played by
everyone on the link, each on their own screen. The contract is docs/DESIGN.md 4.3; the
pitch server and its wire are `backend/pitch-server/PROTOCOL.md` (docs/PITCH-SERVER.md);
the calls that are not live (replays, shares, reports, records) are the api,
`backend/api/API.md`; the Game's seam is docs/CLIENT.md. This is the client as built.

| File                              | What it does                                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/net/pitch.ts`                | `Pitch`, the controller: joins the pitch, starts a match on the room's engine, reads the pitch's news, sends aim. |
| `src/net/pitch-doors.ts`          | Methods of `Pitch`: the welcome, the PIN, joining or watching, a refused join, a pitch gone, a sealed match.      |
| `src/net/pitch-making.ts`         | Methods of `Pitch`: making a pitch and the code the api gives.                                                    |
| `src/net/pitch-cards.ts`          | Methods of `Pitch`: the player cards, the faces beside names, the player sheet, following.                        |
| `src/net/pitch-lobby.ts`          | Methods of `Pitch`: the lobby document's writes, names, teams, computer seats, options, drawing it.               |
| `src/net/pitch-checked.ts`        | Methods of `Pitch`: a match checked move by move, rebuilt, out of step, adopted.                                  |
| `src/net/pitch-end.ts`            | Methods of `Pitch`: the winner card, keeping a guest's match, the replay after it.                                |
| `src/net/pitch-emotes.ts`         | Methods of `Pitch`: emotes on a shared pitch.                                                                     |
| `src/net/pitch-lines.ts`          | What several parts of `Pitch` use: the teams line, a pitch error in words, the seat of one who may not play.      |
| `src/net/pitch-client.ts`         | `PitchClient`, the socket: join and resume, lobby writes, actions in flight, casts, reconnects.                   |
| `src/net/aim.ts`                  | The aim on the wire: the sender's rate and the watcher's buffer, drawn 100 ms behind between samples.             |
| `src/net/api.ts`                  | The HTTPS api's one call (`apiCall`), its address from the page's `kubb-config`.                                  |
| `src/game/pacing.ts`              | The match's online pacing, one named tune (see "Pace").                                                           |
| `src/net/lobby.ts`                | Wrappers over the engine's `pitch.*` document reducers (what `update(fn)` runs), and `setTeamName`.               |
| `src/net/seats.ts`                | Cached wrappers over the engine's seat and actor rules.                                                           |
| `src/net/room-engine.ts`          | The bridge: `engine.call("pitch.<name>", args).value` on the newest engine or a named one.                        |
| `src/ui/lobby.ts`                 | `Lobby`, the lobby (its screen `lobby.tsx`, words `lobby-words.ts`).                                              |
| `src/ui/welcome.ts`               | The welcome card a device new to the game sees before the lobby ("The welcome", below).                           |
| `tools/pitch-dev.mjs`             | The pitch core and the api on this machine, for `npm run dev` and the tests (see Tests).                          |
| `tests/net/pitch-client.test.mjs` | The socket against the pitch core: resume, retries, every socket dropped, refusals, two clients.                  |
| `tests/net/aim.test.mjs`          | The aim maths.                                                                                                    |
| `tests/game/multiplayer.test.mjs` | Playwright: real browsers against the local pitch server (see Tests).                                             |
| `tests/game/pitch-e2e.test.mjs`   | Playwright: two players and an observer complete a turn; the observer's dial moves between samples.               |

## The welcome

A device that has never played (no throw of its own kept: `firstVisit`, the `throwsMade`
pref the nudge counts) arriving on someone else's pitch sees one card before the lobby
(`src/ui/welcome.ts`, its words in `WELCOME_WORDS`). It is the 3.0 polish's Join
board, "Signed out: play as a guest": BACK (home), the pitch first (its
scene's picture, its name, else its tag, a Quick Pitch "Quick Pitch", and one line,
`arrivingLine`: "Beach · 🔒 PIN · Sam playing", the scene's name, a lock for a PIN, then
who is on a side), "Jump in as a guest?", the device's generated name with its face and
"A name we picked for you." (nothing is typed), PLAY AS GUEST (the go button: the lobby),
SIGN IN outlined with "Sign in to keep this game, earn badges and follow <pitch>." under
it, and the quiet JUST WATCH (the same link with `?observe=1`, docs/OBSERVER.md) and HOW
TO THROW (the how-to, then the welcome again) at the foot. Signed in, the title is "Jump
in?", the name is the profile's ("Your profile's name."), the go button PLAY and there is
no SIGN IN. SIGN IN opens the sign-in sheet and, once signed in, joins with the account.
The page has joined the pitch underneath, so the host sees the name (on the Watching line
while the card is up: a player with no side). JUST WATCH sends `leave` for that player
member before it opens the link as an observer, so the visitor stays one member
(`Pitch.switchRole`; JOIN THIS PITCH does the same the other way); PLAY AS GUEST keeps the
member it is. The host who made the pitch (`room.isHost()` at `v` 0) goes straight to the
lobby, and a device that has played before never sees it; the first visit's automatic HOW
TO THROW is not shown on a pitch link to a new device (the welcome offers it). Arriving
mid-match, the match takes the screen; PLAY AS GUEST then only closes the card.

**Join with a code** (the Arriving board; `openJoinCode` in
`src/ui/welcome.ts`): a pitch's "No such pitch" card opens one sheet
that takes the whole code as the host read it out ("k7q2 xbm4 9hft": spaces, dashes and
capitals left out) or a pasted link (the code after `/p/`, whatever comes with it), shows
"Pitch K7Q2XBM49HFT" as soon as it reads as one, and JOIN opens that pitch; anything else
says "No pitch with that code. Check the letters, or paste the whole link." under the
field and keeps the letters (`readCode`), as JOIN ANOTHER. The home has no such
sheet: Pick a pitch's one field takes the code, a link or a `#tag` ("Finding a game").

## The lobby

Arriving on the link joins the pitch (`config.pitchUrl`, `/ws?pitch=<code>`) under this
browser's member id (`kubb.member` in localStorage) as a `player` with
`me = { name, level, throw, engine, engines }`. `engine` is the
vendored engine's major.minor (`"1.4"`), read from `pitch.constants`. `throw` is the
device's throw level (engine 1.3 on: `"easy"` or `"hard"`, left out for Standard).

The lobby (the redesign's "A pitch with friends" boards LWait, LSeatOpen,
LSeatPerson, LSeatBot, LMenu, LOptions, LGuest and LTablet; the screen `src/ui/lobby.tsx`,
the class Pitch drives `src/ui/lobby.ts`, its words and seat rules
`src/ui/lobby-words.ts`) is one screen with one thing to do. Top to bottom:

- **BACK** (a round button, home) at the left and the **pitch menu** (three lines) at
  the right.
- **The head**: the pitch's name in the pop face (none for a pitch with no name), then
  one pill of facts: `Park · Open pitch · 🔒 PIN · #K2M8QXRT` (the scene, the record's
  mode Invite only, Open pitch or Nearby, a lock before "PIN" when it has one, the tag of
  a lasting pitch). A house pitch reads `Park · House · Beginner`; a Quick Pitch is
  titled "Quick Pitch" over `Park · today only`, and a guest reads "Sign in to make a
  pitch that lasts." under it. The code is never on screen.
- **The seats**, one box of two columns: **Us** (your side, at the left) and **Them**; someone with no seat reads the teams' names, "Team A"
  and "Team B" or the names they play as. Each seat is a card (the GSeat part): a face
  ringed in the side's colour, the name, one line (`you`, `host`, `ready`, `away`, else
  `guest`) and, on every person's seat, their throw on a tag of its own ("Easy throw",
  "Standard throw", "Hard throw": `me.throw`, live with each `member`; Jamie,
  2026-12-19). Once a match this browser plays starts, MENU's Throw row is disabled,
  "Locked until this game ends.", and the pitch keeps the seat's level (PROTOCOL.md
  section 5 "me"). A bot's seat is "Club Bot" with
  its level. An open seat is dashed, a "+", "Tap to fill" ("Tap to sit" while you have no
  seat). A side shows as many seats as the host's **Sides** (`doc.sides`, 1, 2, 3 or 6;
  1 when unset), never fewer than it has; someone with no seat sees one open seat
  on a side that is not full. At the foot of the box "This game: 2 v 2 · 2-4-6 · wind off"
  (opens the options) and "Watching: Lea Moss and 4 more" (opens who is watching; not
  there while nobody watches; "Watching: You" when you alone have no seat,
  so your row and card are a tap away).
- **The foot**: one short note, then **PLAY** for the host or **READY** for everyone
  else. The host's note says why PLAY waits or what is left: "Tap a seat to play" (no
  person seated: PLAY is off), "2 seats open: tap to fill", "Them: Club Bot plays" (a
  side with nobody, which a bot plays), "2 friends ready". Everyone else reads "Tap a
  seat to play" with no seat, else "Mighty Maple starts the game". A PLAY the engine's
  `startCheck` refuses says the engine's own sentence there. READY is off with no seat;
  tapped it reads "READY ✓" and the seat says `ready`.

A tap opens a card (`src/ui/look/parts.tsx` `Card`, centred, never a sheet from the
bottom), one at a time, over the lobby; Escape, its × or a tap outside closes it.

- **An open seat** (LSeatOpen): "Fill this seat" over the side; **SIT HERE** (not on
  your own side), **INVITE BY LINK** (the share), "Or tell them the tag #K2M8QXRT" on an
  Open or Open nearby pitch (an Invite pitch's tag lets nobody in), and for the host "Or add a bot" over Beginner, Club and Pro: one tap
  seats that bot and closes.
- **A person** (LSeatPerson): the face, the name, "<Scene> king · <city> · #TAG · Easy
  throw · with us"; a guest's says `guest` and "No profile yet."; **VIEW PROFILE** (not a
  guest's), and for the host **MOVE TO THEM** (the
  engine's `joinTeam` written by the host) and **REMOVE FROM PITCH** (the pitch's `kick`,
  asked first).
- **You**: your name, NEW NAME (a guest with no seat), **Your throw** Easy | Standard |
  Hard (`me.throw`, while the room engine has `THROW_LEVELS`), **MOVE TO THEM** (your own
  `joinTeam`) and **SIT OUT**.
- **A bot** (LSeatBot): "Club Bot" and its line (Beginner "Tosses its kubbs and misses
  plenty.", Club "Hits its share and drops its kubbs in loose groups.", Pro "Rarely
  misses. Drops tight groups."); for the host Level **Beginner | Club | Pro**, DONE and
  REMOVE BOT.
- **The pitch menu** (LMenu): titled the pitch's name ("Pitch menu" with none), its mode,
  maker and tag under it. Rows: **Share** (SHARE: `navigator.share`, else the clipboard),
  **Options** (EDIT for the host, VIEW for everyone else), **Change scene** (the owner's,
  CHANGE: the nine tiles, "Starts with the next game.", kept by PUT
  `pitch/<code>/scene`), **PIN** (shown when the pitch has one, set when it was made,
  never changed here), **Shuffle teams** (the host's, with people on both sides: the
  same players and bots dealt again at random, each side keeping its size), **Last game** (its line and tonight's score;
  GAMES opens the pitch's games, else REPLAY), and **This pitch** (the pitch's card,
  `src/ui/pitch-card.ts`: FOLLOW, the place, Played here) while the pitch has a lasting
  record.
- **Options** (LOptions): "This game", "For the next game only"; the host's rows as
  segmented bars: Sides **1 v 1 | 2 v 2 | 3 v 3 | 6 v 6** (a size smaller than a side
  already holds is off), First turns **2-4-6 | 6 batons**, Raising **By hand | Auto**,
  Wind **Off | Light | Strong**, Throw for first **On | Off**, the empty side's bot
  level while one is empty, Kid match, and the name a side of several plays as. Everyone
  else reads the same rows and "<host> sets these.", and DONE. The scene, who can find the
  pitch and its PIN are the pitch's, fixed when it is made.
- **Who is watching**: "Watching · 6", a row each that opens that person's card.

On a screen at least 1100 px wide and 600 px tall (LTablet) the box is 760 px wide, centred,
with two seats a row on each side; on a phone each side is one column of seats and the
screen scrolls. The watch card keeps one column.

**What the pitch server does not hold** (PROTOCOL.md). READY is a `me` field, `me.ready
= true`, written with `setMe` and relayed like any `me` field: the server keeps no ready
state, nothing gates PLAY on it, and the Apple apps ignore it. Sides is a top-level
document key, `sides`, that only the web reads and writes (`setSides` in
`src/net/lobby.ts`); the engine's reducers keep it. MOVE TO THEM is the engine's
`joinTeam`, nothing new.

**Making a pitch** (Jamie, 2026-12-10: "the pitch and the game are
different. The pitch is the scene, its mode, a possible PIN code. Those are not
changeable. A game (progressive open, auto Kubb raise) are per game and changeable by
the players."). The maker of a new pitch (its host at `v` 0, not a house pitch, not an
observer) sees one card over the pitch before its lobby (`src/ui/make-pitch.ts`), with
the kicker NEW PITCH, the title "Make your pitch" and the line "Pick these once. They
stay with the pitch. The game's options are in the lobby." In order:

1. **Scene**: the nine tiles in their three labelled rows and the picked scene's line,
   as the scene picker draws them; the pitch behind the card shows each pick. The first
   pick is the host's last scene (`kubb:pitchOptions`), else Park. Under them, for a
   lasting pitch while typed names are on, **Name (optional)**: a box to type one, with
   "Leave it empty and the pitch goes by its tag." under it. Nothing is spun (Jamie,
   2026-12-10: "the pitches should either be known by their tag, or a name given to them.
   Never the name generator."). A Quick Pitch has no name: it goes by its tag.
2. **Who can find it**: Invite only (the default), Open, or Open, nearby (offered only
   with the pitches switch on), with its note under it (the lobby's words). Open, nearby
   needs a signed-in maker and where the pitch is: USE MY LOCATION, or "Or pick a town"
   (the city search), and "Its spot is kept to about 1 km. Others see only how far away
   it is." Signed out, it says "Sign in to put this pitch in Pitches near me." and MAKE
   waits.
3. **PIN to get in (optional)**: four numbers, or empty for none, with "Leave it empty
   and anyone with the link gets in. With four numbers here, anyone new needs the link
   and the PIN." Offered only over
   revision 3 (the pitches switch on): revision 2 cannot set a PIN.

**Two kinds of pitch** (3.0; Jamie, 2026-12-10). With accounts on, a signed-in maker
makes a **lasting pitch**: every step above. A guest is never stopped at a sign-in wall:
their card makes a **Quick Pitch** (Jamie, 2026-12-10: "lets officially call ephemeral
pitches "Quick Pitch". Drop the couch term."), the
scene and its name only, then "Quick Pitch" with "For the friends you send the link to.
It ends a day after everyone leaves. Sign in to make a pitch that lasts: open to others,
nearby, or with a PIN." and SIGN IN. A Quick Pitch is Invite only, never
listed, with no place and no PIN. SIGN IN opens the sign-in sheet; signed in, the card
comes back with every step, on the scene picked; closed, it says "Not signed in. You can
still start a Quick Pitch." With accounts off there is no sign-in and the card asks
every step it can. How long a Quick Pitch lasts is the pitch server's
(24 hours after the last person leaves, PROTOCOL.md 4d).

**The pitch record** (API.md "The pitch record", PROTOCOL.md 4d). START A
PITCH links go to `/p/?make=1` (the home's buttons, Playing now's, a join error's), and
with the `pitches` and `accounts` switches on and engine 3.0 the card comes **before** the
page joins anything. MAKE THE PITCH sends `POST /api/pitches`: signed in, `{ name, scene,
mode, point? (nearby only), pin? }`; a guest, `{ name, scene, quick: true }` (with names
off the name is spun from the scene's words, as the api takes only the engine's names).
The api answers the pitch and its 12-letter code; the page takes that code as its address
(`/p/<code>`, `make` and `open` dropped) and joins it, its first join carrying the PIN like
anyone's. The pitch server writes the scene, who can find it and the name into the first
lobby from the record; the maker's page, its host, then writes the game's options and
`setPitch` with the same three fields, which settles the scene's surface, set and wind and
changes nothing the record holds. A refusal (`bad-name`, `bad-point`, `slow-down`,
`signed-out`, any other) is said in the card, which stays. On a pitch the api made
(`fixed`: this page made it, or the server refused a change `fixed`, said as "This pitch
keeps the name and scene it was made with.") the page sends no `pin` frame and no scene or
name change. The page writes the record's tag with `setPitch` too, so the lobby shows it
at once. The web does not ask `GET /api/pitch/<code>` on a join (a
pitch from before 3.0 would log a 404 on every join); `findingApi().pitchRecord` is the
call, and a code with no record answers 404, from CloudFront as HTML, so the status
decides. A write that changes a game option from anyone but the host is refused
`not-host`, said as "Only the host can change that." A faded pitch's join is refused `faded` with its name and scene: the card "This
pitch has faded." on its scene, under its name, "No games here for 90 days.
Its games are kept, but no new game starts here. Start a pitch of your own.", START A
PITCH and HOME. With a switch off, or a link without `make=1` to a pitch nobody has
written, the card is shown over the new pitch and writes the document as below.

MAKE THE PITCH (go) and CANCEL (home). MAKE lists the place first (Open, nearby: PUT
`pitch/<code>/place` with `listed: true` and the maker's proof); a refusal is said in
the card, which stays, and nothing is written. Then it writes the document and sends the
PIN, and the lobby opens. The document is the game's options by `setOptions`, which
takes no scene, then the pitch's own fields by `pitch.setPitch { scene, open, name }`
(engine 3.0, feature `pitchFixed`), `open` written both ways, landing in
`settings.scene`, `open` and `pitchName`. The page never sends `setAccess`, and the
host's later option writes carry no scene (`gameOptions` in `src/net/lobby.ts`). A reload
before MAKE shows the card again. Nothing on the card changes afterwards: the lobby shows
the scene, Who can find it and the PIN read only, for the host too, and a host who took
over keeps what the pitch was made with. Local tests not about it make a pitch without the
card (the `testMakePitch` pref).

**The throw to go** (engine 1.4) is on by default, though the engine's own default is
off: the host writes `settings.togo` "on" (or "off" when their last pitch had it off)
with `setOptions` when it makes the pitch, and, once a document, into a pitch with no
`settings.togo` that has not started while the room engine has the row (a pitch made
by an older host).

Teams change only between matches. A member who leaves the pitch for good is taken off their team by the host's browser.

## Computer players

The owner, 2026-11-22: "In online play we should be able to add computer players to the
match, with a specified level. I may have three friends and we want to play a team of
three computers (two at club and one at pro). Or we want to play 2 v 2 where Tyler and I
each have a pro computer player as a partner." A team holds people, computers or both
(engine 0.17, its docs/PITCH.md "Computer seats", docs/SESSION.md "Computer players"), six at most together, each computer at its own level. The numbers and words are
docs/SYSTEM.md "Computer seats".

- **The seat.** A computer player sits in its team's list in its place in the throwing
  order by a seat id no member can have (`"cpu:1"`), its record in the document's
  top-level `computers` (`{ level }`; `name` only on a seat from before engine 3.0.3).
  The host's ADD COMPUTER writes `pitch.addComputer` (at Club, with no name or seed), the
  seat's level bar `setComputerLevel` (Beginner, Club, Pro), ↑ ↓ and TO A / TO B
  `moveComputer` (a place in the order, or last on the other team) and REMOVE
  `removeComputer`, through `src/net/lobby.ts` like every lobby write. Everyone else
  reads the row, "Club Bot" (the level is in the name, so no bot mark) or, for a
  generated name, "Bold Birch · bot · Pro". A row whose id `isSeat` says is a seat is
  drawn from `computers`, never looked up as a member.
- **Bot names (engine 3.0.3).** A seat's name is the lineup's:
  `pitch.lineup({ doc, members, engine })` with every member on the pitch, watchers too, as the pitch has them
  (not `speakAs`'s copy), on the next match's engine (`Pitch.lobbyLineup`). When every
  member announces `me.features: ["botNames"]` with an `engine` naming 3.0.3 or later, a
  seat with no kept name is named by its level, "Club Bot", "Club Bot 2" for the second
  of a level on a side; otherwise a generated name rolled from its seat number (what 3.0.0
  to 3.0.2 take); on 1.13 or 2.1, "Computer". The lobby shows that name and START plays
  it (`checkedLineup` keeps a bot name on a seat only). The web announces it on join and
  on every `me` through `pitch.announce` ("3.0.3+engines"). A match against the bot
  alone (solo, a pitch's empty side) names that side "Computer", which the share
  check and older engines require; the page shows it as "Club Bot" (`shownSide`).
- **Kid matches.** Throwing Wood has no Kid mode (Jamie, 2026-12-09: "remove kid
  mode from throwing wood entirely"; docs/CLIENT.md "Kid matches"): the web offers no
  Kid on a pitch. The empty side's row is Beginner, Club and Pro (the engine's rows
  have no Kid), there is no "Kid match" switch to turn on, and a host's kept Kid goes into
  a new pitch as Beginner (`levelShown`). No engine the web carries plays a Kid match on a
  pitch (`setOptions` takes none, an older document's Kid reads as Club). A web host of a
  document that already says Kid (with no empty side and a seat on the pitch) sees a
  "Kid match" Off / On switch only to turn it off.
- **START.** `lineup` has each seat in its place (`cpu: true`, its level); a side of
  computers only is not empty. `startCheck` refuses a lineup with no person, a team over
  six or a seat's bad level, with `why` and a sentence, `text`, which the lobby shows.
  The match header's `players` keep `cpu` and `level` on computer players, and a team of
  several (people, computers or both) plays under the host's team name.
- **Who throws.** The team's throwing order decides every throw, so a computer partner
  takes its share of the batons, and the kubbs go round a team with a computer in it
  turn by turn. A computer player's throw is the host's browser's (`control.cpu`, the
  engine's `need.cpu`): no person ever gets controls for it, and everyone else sees it
  arrive as the host's action. A host change mid-throw gives the new host's browser
  `control.cpu`: it adopts the pitch's snapshot and throws (`refreshSeat`).
- **What the rules give the team.** A team with a person on it raises and places
  punishment kubbs by its people (any of them connected); a team of computers does it
  itself, at its strongest player's level, and the raises are watched from the next
  throw need's `setup.settled` (docs/SYSTEM.md "Watching a raise").
- **What is shown.** The header's line ends "· computer · Pro" while a computer player
  throws, the status pill says "BOLD BIRCH THROWS · COMPUTER · PRO", and the hand-off
  (and the watched turn's banner) adds "Bold Birch throws first · computer · Pro" when
  the turn opens with one (`card.handoff.throwerCpu`). The winner card, the score sheet
  (`[Throw Levels]` names each computer player with its level), the replay, the embed
  and the share card name computer players by their generated names: the
  engine's, from the match.
- **Open games.** `openListing`'s `seats` is the twelve places less the seats.

## The document

One shared lobby document per pitch, written with compare-and-set (`set {v, doc}`: the
server takes it only at the version this browser read; `PitchClient.update(fn)` runs `fn`
again on the newer document when another write landed first). Only the reducers in
kubb-engine's `pitch/lobby.lua` write it, through `src/net/lobby.ts`:

```js
{
  v: 1,
  teams:    { A: [memberId | seatId, ...], B: [...] },  // throwing order, 0 to 6 each
  computers: { seatId: { level, name } },      // engine 0.17: only while a seat exists
  teamNames: { A, B },                         // the host's team names (setTeamName)
  pitchName: "Driftwood Cove",                 // 2.1: the pitch's own name (below)
  sides:    1 | 2 | 3 | 6,                     // seats shown a side (setSides)
  options:  { surface, opening, raising, wind, set },
  settings: { computer, scene },               // engine 0.9: the computer's level, the scene
  open:     false | true,                      // listed under Open games
  started:  false | true,
  n:        0,                                 // matches started on this pitch
  match:    null | {                           // the header only
    n,                                         // this match's number
    players: { A: [{ id, name, cpu?, level? }], B: [...] },  // frozen at START
    cpu:     "A" | "B" | null,                 // the computer's side
    host,                                      // who started it
    engine,                                    // the match's engine, major.minor ("0.9")
  }
}
```

The match itself is not in the document. The pitch server holds it: its number `n`, the
actions committed `seq`, the hash after the last `h`, its log of actions, the snapshot
the last action carried, and `meta` (below). Every `joined` and `state` frame carries the
document and the match's head together.

Unknown top-level keys survive every reducer, including START and REMATCH. Empty
objects, empty arrays and nulls stay distinct across the bridge. A snapshot is carried as
the text the engine gave: it is never `JSON.parse`d and written back (that would turn
`3.0` into `3` and change the hash).

A pitch nobody has written is `v: 0` with no document; it reads as a fresh lobby. Before
opening the live socket, the page asks its configured api whether the code is a sealed
match against the computer (`GET /api/replay`, docs/CLIENT.md "Sharing a match").
A shared result opens in place. A failed lookup offers TRY AGAIN on the same link.
A socket-only setup joins directly.

**`meta`**, sent once with START and kept by the server beside the log: what a replay
needs besides the actions, in the engine's own replay shape (`replayOf`, `isReplay`):

```js
{
  v: (1, setup, engine, version, players, cpu);
}
```

`setup` is the engine's `newMatch` options, `engine` the match's major.minor ("0.9",
which picks the engine a replay plays on), `version` the full version the host started it
on ("0.9.0", for the records), `players` and `cpu` as in the header. The server adds `n`, `h0` (the hash at START) and
the log `[{ a, h, ts }]`; the api keeps `{ ...meta, n, h0, log, hash, snap }` once the
match is over (API.md). Nothing about `meta` is read by the server.

**Open games**: while the document says `open`, the host's browser tells the pitch what
to list, `open { open: { seats: 12, state } }` from `openListing` (`state` is `waiting`,
`playing` or `over`; the server counts the players itself), sent when it changes; `open:
null` when the host makes it invite only. A new host sends it afresh. The web game's list
reads the pitch server's `GET /open` (`public/js/open-games.js`).

**START** (the host): the lineup is the lobby's teams with each member's name and level,
each name checked ("Names" below); a side of several plays under the document's
`teamNames` (rolled now if missing), a side of one under its player's name; an empty
side is the computer. The host's browser makes the match (`engine.newMatch` with
a random seed, each player's `key` = their member id) on the room's engine
(`docs/ENGINES.md` "Playing together": that engine's `pitch.startCheck` and
`pitch.startMatch` receive the current members as `pitch.speakAs` gives them), then sends
one `start { v, doc, n, h, snap, meta }`: the document with `started: true`, `n + 1` and
the header, and beside it the snapshot, its hash and `meta`. The server takes it only at
`v` (a write that crossed it means another try from the top, at most three). Team A
throws first.

## Names

Every name on a pitch is a generated one (docs/CLIENT.md "Names"; the engine's
docs/NAMES.md section 6). A client offers only generated names, but a client is not
proof, so each boundary checks:

| Where a name enters                                                                       | Who checks                                                                                                                                                   | When it fails                                                                                 |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| a member's `me.name` (join, `me`, waking)                                                 | the pitch server (`checkedMe`, `backend/pitch-server/core.ts`)                                                                                               | dropped, never refused: the member stays, with no name, shown to all as "Player n"            |
| the document's `teamNames`, the header's players, a start's `meta` (players, setup teams) | the pitch server (`badNames`, on `set` and `start`)                                                                                                          | refused `bad-name`: an honest page never sends one                                            |
| any name a page shows                                                                     | the engine, for the page: `names.check({ document, members })` (`Pitch.docNames`)                                                                            | the default for its place, "Player n" or "Team A"/"Team B"                                    |
| a match's snapshot (drawn by the engine)                                                  | the engine, for the page: `names.check({ snap })` on entering, and `restore` with `names: "check"` on every adopt (entering, joining part way, every resync) | the match is not shown: "This match has a name the game did not make, so it cannot be shown." |

"Player n" is the engine's own name for a player with none: n is their place on their
side, as `lineup` numbers them, so the lobby, the host's START and every page agree.

**Words added in a patch.** Adding words to the lists is an engine patch, so a page on the
newest patch can make a name from a word an older client's engine lacks, and that client
refuses the match. The site serves the newest engine's words at
`/names-words.json` (docs/VERSIONS.md "/names-words.json"), the same words the pitch server
checks with, and an app gives them to its engine (`names.extend`), so its checks take every
name the web makes. The web needs none: its engine is the newest.

**What a client that sends a typed name sees** (an old build, or anyone sending their own
messages): the pitch takes its join, drops the name, and every page, its own
included, shows it as "Player 1" (its place on its side; a watcher, its place on the
pitch). Its own name row, if it has one, shows what it sent: that text goes
nowhere. It can sit on a side and play; START puts it in the match as "Player n". If it
writes a team name or starts a match naming a typed name, the pitch refuses the write
(`error bad-name`). Others never see its text.

**Typed names (3.0).** A signed-in player's typed name comes only from their signed card,
and only on a pitch made through the api's record (PROTOCOL.md "Typed names"): the pitch
server keeps that one typed `me.name` and no other, shows it to revision 3 connections
alone (revision 2 sees "Player n"), and takes it in a write or start only on a 3.0 match.
A page sends it only when `typedSafe` says every other member carries 3.0; otherwise it
sends `names.fallback`'s classic name (docs/CLIENT.md "Names", "Typed names"). Team names
and computer seats are never typed.

**Two members with one name** are told apart in the lobby only: the second (by the
pitch's join order) shows "II", the third "III" (`apartNames`); the name itself is
never changed.

**Themed words (engine 2.1).** 2.1's lists add themed words the 2.0 iPhone app
(engine 1.13.10, no `names.extend`) cannot read. A web page sends its name in classic
words (`names.fallback`) unless the pitch is open, its next match's engine is 2.1 or newer
and every other member carries 2.1 or newer, and a host starting a match on 1.13 puts
every name in it in classic words (docs/CLIENT.md "Names", "Themed words and the 1.13
engine"). The pitch server, which checks with the newest words, takes either.

**The pitch's own name** (3.0; only while `socialOn("accounts")`). A pitch is known by a
name its maker typed or by its tag, never a spun one (Jamie, 2026-12-10: "Never the name
generator"). The typed name is the record's, written into the document's top-level
`pitchName` by the pitch server and the maker's `setPitch`, with the tag as `pitchTag`.
The lobby's title is the name, with the tag under it, or with no name the tag alone; there
is no SPIN AGAIN. A name the game spun (2.1 to 3.0's makers, in old documents and
records) is never shown: `pitchNameShown` in `src/net/pitch-names.ts` takes only what the
engine's `pitch.checkName` says is typed, and the api answers a spun name as null
(`backend/pitch-shown.ts`), so those pitches go by their tags with no migration. The
lists (Playing now, your pitches, the tag page, the pitch card) show `pitchTitle`: the
name, else the tag. A house pitch shows its fixed name (`pitch.houseNames`, from
`house.level`). The name lives in the document, not the api's place (PUT `/api/pitch/<code>/place`, which needs a signed-in maker
and a town): it is the simplest store that every pitch has, an unknown top-level key every
engine's reducers keep (1.13's too, checked by `tests/net/pitch-names.test.mjs`), so a 2.0
iPhone carries it through its writes and never shows it.

## Engines

Room reducers, seat decisions and sync decisions are kubb-engine's `pitch.*`
calls over the same JSON bridge as the session (`kubbCall`). The engine's `docs/PITCH.md`
is their API; its 8,851 recorded vector steps cover the rules. There is no second
JavaScript implementation. `useRoomEngine` reads the newest engine's constants once
during boot; tools that use these wrappers initialize it too. A page carries older
engines beside it (`docs/ENGINES.md`): how long the engine a new minor replaces
stays is "The rule" there, and each live older engine, once loaded, is registered with the room's
logic too (`useOlderEngine`), so its calls name its major.minor. The page carries the
newest, 3.3, and 3.2 beside it for the 3.2.0 apps. A pitch plays
on the room's engine, the newest every player and the host carry: with an App Store
iPhone a minor behind, the live older one; among web tabs, the newest. Practice, solo
and watch start on the newest. A player on a client older than every live engine leaves
no engine in common: both the host and that player are told "This pitch needs the
newest version of the game", and START is off. Every control is keyed on the match's
engine, and the lobby is drawn from the room engine's `MATCH_OPTIONS` and constants, so
each control is there only when the match's engine gives it.

The page sends the room's engine marked `+engines` in join presence and every engine it
carries (`docs/ENGINES.md` "Playing together"). `LENIENT_ENGINES` is false. START
checks the host and seated players. When they share no engine the lobby says who and
what to do and START is off. A running match must also name its engine, and is played
only on it. Equal major.minor versions can play across patch releases.

Before taking control of a running match, every member calls `pitch.mayPlay`, including
watchers who could become host and run the computer. A refusal gives no team or CPU
control and hides the player's resignation action. The house-style card says:

- Pitch newer: "This pitch is playing on a newer version of Throwing Wood. Reload to
  join." with RELOAD and WATCH.
- This client newer: "This pitch is playing on an older version of Throwing Wood. Ask
  the host to reload." with WATCH.

A guest on a team in the lobby checks the host's announced engine too. A host whose
START is refused sees which players need to reload; no match is committed.

## Checked move by move

A match is checked move by move on every page (engine 1.5's `applyFrom`): no member
has to trust another's browser (the engine's docs/SESSION.md and docs/PITCH.md, "... you
do not have to trust"; the pitch's member keys, revision 2, make the sender of each
action one the pitch has authenticated). Every engine the web carries (3.2 on) has
`applyFrom` and `rebuild`, so `Pitch.trusted()` (`src/net/pitch-checked.ts`) asks only
whether this page plays the match and the pitch has not refused it.

- **Every incoming action through `applyFrom`** (`drain`, `Game.applyRemote` with
  `{ from, ctx }`): `from` is the act frame's `m`, `ctx.host` the host as of that frame
  (the socket stamps each act with `this.host` as it reads it, host frames coming in the
  same order; an act replayed in a resume carries `hosts`, every host of the match, and
  so does one heard within `hostLateMs`, 10 s, of a change of host or of joining: a
  stand-in's throw made before the host came back may arrive after),
  `check: true`. A throw for the other side, a resignation for a team the sender is not
  on, an action from someone who plays neither side, the computer's throw from anyone
  but a host when it is not the engine's own, and a person's throw or baton to go the
  dial cannot make are refused before anything changes. The action goes in as it came:
  nothing on the way builds or copies an action field by field (the pitch client, the
  recorder, reports, shares and replays pass the engine's action through as JSON), so
  the engine's `launch.tip` arrives with every throw. The hash is compared after too.
- **A head is never taken on trust.** Offered a head (a full `joined` or `state`, a
  gap, a hash that differs), the page asks `pitch.decide` with `verify` (it says
  `"rebuild"` where it said `"adopt"`) and makes the match again with `rebuild` from the
  start and the log the socket keeps (`PitchClient.log`: the `log` pages after a full
  state, or START and every `act`), with every host of the match, and the head
  `{ h, snap }` (`rebuildMatch`). Until the log is in nothing is drawn of the match and
  nothing is sent (`rebuildWait`; asked for again every 5 s, four times, then out of
  step). `ok`: in step on the rebuilt state, which goes through the strict door
  (`restore` with `names: "check"` and `strict: true`), and the log is whole here, so
  the replay at the end needs no api. A head whose snapshot is not the rebuilt one (a
  made-up "Team A won" uploaded beside an honest action) is never adopted: the rebuilt
  match is (`head-refused` in the page's log).
- **Long match heads.** If a committed snapshot exceeds the pitch's 64 KiB snapshot
  limit, the match's engine compacts the score sheet in the outgoing head
  (`snapshotTransfer`). Saved snapshots and action hashes use the canonical form.
  The receiving engine expands the sheet for name checks, restore and comparison
  against the rebuilt head. The pitch server and API store the head as opaque text.
- **Out of step.** An incoming action refused, or a rebuild that stops short (an action
  of the log refused, a hash that is not the engine's, a start that is not a match's
  first), and the match cannot go on as it is: the page stays on the last good state,
  sends nothing more for it (no control, `onAction` sends nothing), applies nothing more,
  never resyncs into the head, and shows one calm card (`src/ui/out-of-step.ts`, the
  words below). WAIT closes it and the line over the pitch keeps saying it; the host's
  card offers TAKE OFF for the member whose action was refused, NEW MATCH (back to the
  lobby) and LEAVE THE PITCH. A new match clears it.
- **An action made while the line is down** is played here at once and sent when the line is
  back. It is also kept on the device from its commit until the pitch answers, in
  localStorage `kubb.unsent.<code>` (`src/net/unsent.ts`), so a page closed or loaded again
  in between does not lose it. The next page takes it only where the match stands as it did:
  the same match, not over, nobody's action since. Of several, those the pitch took as the
  page went (its head is one of them, by its seq and hash) are passed over and the rest are
  taken. It plays it on the match made again from
  the log, under the checks another member's action has, to the same hash, and commits it
  (`Pitch.takeLeft`). In a race's lanes it goes as it was, under its own id, where that
  lane's count is still the one before it. Anything else is dropped. The pitch sees the same
  `act` as ever.
- **The throw to go together.** On a match the pitch plays (engine 4.3), the host starts it
  with `togoTogether: true`: both swings start at once on the pitch's count, and the pitch
  keeps each baton until both are in (PROTOCOL.md 5c; docs/CLIENT.md). What follows is the
  older form, for a match an app on engine 4.1 is in.
- **The blind throw to go.** When the match's engine has `togoBlind`
  (`pitch.features(mm).togoBlind`; every player runs the match's major.minor) and the
  throw to go is on, the host adds `togoBlind: true` to the match's options, so it is in
  the start and every member's engine plays commit and reveal. A release holds the baton
  (`frame` answers `held`); `Game.sealHeld` seals it with a fresh 16-byte salt from
  `crypto.getRandomValues` (`randomSalt`), sends the `togoCommit` and keeps the reveal
  with the match (`blindKept`, and on the device, before the commitment is sent, in
  localStorage `kubb.blind.<code>` with the match's number and the time, one for each
  pitch, taken off after 30 days: `Pitch.keepBlind`); once every person's side has committed,
  `Game.blindStep` applies the reveal here and sends it, and a commitment the match lost
  (the pitch took the other side's in its seq first, and the match was made again from
  the log) is applied and sent again. "WAITING FOR <TEAM>" while a side owes its
  baton. Solo keeps the open, single-step form. A page reloaded
  between its commitment and its reveal takes the reveal back (`restoreBlind`) and
  sends it once the match is made again from the log. The engine takes a resignation
  only after the throw to go. When one waits, every baton is committed and one is not
  shown for 10 seconds, the host's page takes the pitch back to the lobby with LOBBY's
  own write, the match with no result (`Pitch.watchTogo`): nothing new for any client.
- **The host's TAKE OFF.** In the lobby, the host's own control on every other member's
  row (`member-kick`), a question first ("Take off this pitch?"), then the pitch's
  `kick`; from the out-of-step card too. The member taken off sees "Taken off this
  pitch".

The words, kept in one place for the iPhone app to match (`OUT_OF_STEP_WORDS` and
`KICK_WORDS` in `src/ui/out-of-step.ts`):

| Where                   | Words                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The card's title        | Out of step                                                                                                                            |
| A player's card         | This match is out of step. Wait for the host, or leave the pitch.                                                                      |
| The host's card         | This match is out of step. You can take a player off this pitch, start a new match, or leave.                                          |
| Buttons                 | WAIT, LEAVE THE PITCH; the host's TAKE OFF <NAME>, NEW MATCH, LEAVE THE PITCH                                                          |
| The line over the pitch | THIS MATCH IS OUT OF STEP.                                                                                                             |
| The lobby's control     | TAKE OFF (read as "Take <name> off this pitch")                                                                                        |
| Its question            | Take off this pitch? / <Name> leaves this pitch and cannot join it again. Anyone else can still join with the link. / TAKE OFF, CANCEL |

### On a mixed pitch

A match on an engine without 1.5's calls (1.4 or 1.0) gets what those engines allow.
No engine the web carries lacks them (`docs/ENGINES.md`), so this is the page's
fallback (`Pitch.trusted()` false), not met on a pitch the web plays:

- **Protected**: who sent an action. Before it is applied, `senderMay` in
  `src/net/seats.ts` asks the match's own engine's `pitch.mayAct` with only the sender
  connected ("a person of that side, or a host"; a resignation only for the sender's
  own side; the computer's throw a host's), and a refusal is out of step, as in a checked match. The
  pitch itself refuses an act from a member who plays no side and keeps a member's
  place to its key.
- **Not protected**: a throw the dial cannot make (no live check: a player can send any
  throw inside the engine's crash bounds for their own side); the computer's throw from
  the host (no check that it is the engine's own); a host standing in for a side whose
  player is connected; the head a newcomer or a resync is given, which is adopted as it
  comes (there is no `rebuild`: only the strict door's names check stands in front of
  it, so a made-up finished match can be shown); and the throw to go is open, so the
  second thrower's browser has the first baton before it throws.

## Staying in step

The browser that acts applies the action to its own engine, then sends it at once:

```js
pitch.act({ n, seq, a: action, h: hash, snap, over, c: "web" });
```

`seq` is the action's number in the match (the last one held + 1), `h` the engine's hash
after it, `snap` the snapshot after it (the server keeps the newest, for anyone who
arrives later), `over` true on the action that ends the match, `c` the client. The
client gives it an `id` and keeps it in flight until the server answers `ok { re: id }`.
**Nothing waits for `ok`**: the next throw, the winner card and every control go on at
once. A retry after a reconnect sends the same `id`; the server answers a duplicate `ok`
with `dup: true` and does nothing more, so an action is never committed twice. The log is
never sent again: the server already has every action it said `ok` to.

Two browsers acting at once cannot both land: the server takes `seq` only as the next
one. The loser gets `refused { why: "seq" }` and the whole pitch; its client drops that
action and every later one in flight, and the game adopts the pitch's snapshot.

Every other browser gets each action as `act { m, n, seq, a, h, over, ts }` in order and
plays it (`game.applyRemote`, watching the same throw), then compares its hash with `h`.
A hash that differs asks for the whole pitch again (`resync`); the match is then made
again from its log and an action the engine refuses is "out of step" ("Checked move by
move", above). Actions that arrive while a throw is still playing
back wait in a queue and play one after another; a throw also waits for its own aim to
be drawn (see "Aim").

**Sizes**, measured: a throw's action is at most 445 B as JSON, raises and punishment
kubbs a few dozen bytes; snapshots up to about 13 KB; all far under the server's frame
limit (PROTOCOL.md).

### A race

In a race (King Race) both players throw at once, so the rule above would refuse a throw
each time two cross on the wire, the more often the slower the line. Where the pitch server
and every page there know it, a race is played **in its lanes' own order** instead
(PROTOCOL.md section 5b; `src/modes/lanes.ts`):

- The join of a mode's pitch says `lanes: 1`; the host's `start` names each lane's member;
  the answer's `lanes` says it is on. Without it the race plays by the rule above. What is
  thrown before the answer is held for it.
- A throw goes out at its release with its lane and its count in that lane (`k`), before the
  engine has finished it, and no other lane's throw can refuse it. The pitch gives it its
  `seq`. Nothing thrown here is taken back while the race is on.
- Others' actions go into the engine as they come. The order they come in may differ from
  page to page: what one lane does changes nothing in another, so every page ends with the
  same race. There is no hash to compare until the end.
- An action the engine refuses is passed over and noted (`skipped`): every page passes over
  the same ones, live or from the log.
- The race's end is the host's close, which keeps the strict order, or `end`, which any
  racer's page sends once it holds every action and sees the race over. Its hash is compared
  on every page.
- After a dropped line, what was missed is played and what was not answered goes again, in
  order. A page that joins part way makes the race from the log: the pitch has no snapshot
  of a race that is running.
- The race is made again from the log only where what is here can never be the pitch's: a
  close under which another throw came in, or a throw after the end.

Games of turns, Kubb's among them, never use any of this.

### Kubb 99 with other people

Speed Kubb's second game is a race of eight lanes (PROTOCOL.md sections 4e and 5b; the engine's
`games[many].pitch`). What the web does, and the apps follow:

- **Making one.** Play a friend asks which game, King Race or Kubb 99. Play something else has a
  row for each. The link says `game=many`; the pitch's record decides.
- **The lobby** (`src/modes/hall-lobby.ts`) is one list of eight places: the people in the order
  they came, then the computers that will fill in. Whoever opens the link takes a place by
  themselves. The host has the computers' level and START, with one person here or eight; it never
  starts by itself. Somebody with a place who is away at START gives it to a computer, and has it
  back in the next one.
- **The race** is Home's (`src/modes/speed/many-*.js`), each person's own colour gold. A person's
  tile has their two letters, their name where there is room, and says when they are away.
- **Away for 30 seconds is out.** The host's page sends the `leave` (`ModePitch.putOutAway`).
- **Out, late or watching.** One lane is large and the others are tiles. It goes to where
  something happens, a person's lane while any person is in and here
  (`src/modes/speed/many-watch.ts`).
- **Two people with one name** are told apart in the order of the lanes, in the lobby and the race
  alike: "Lucky Larch II", with "L2" on the tile (`tellApart`, `src/modes/speed/many-view.ts`).
- **The end** has all eight in order. PLAY AGAIN is the host's and opens the lobby with everybody
  in it; the others read who can start the next one. If the host goes, the next host has it.

## Reconnecting

`PitchClient` reconnects by itself for as long as the page is open, and nothing a player
did is lost or doubled:

- **When**: a socket that closes or errors is tried again at a random wait under 300 ms
  (so a deploy that drops every socket at once does not bring them all back in the same
  instant), then 1 s, doubling to 10 s, each with a quarter of jitter either way. The
  page coming back online or becoming visible tries at once.
- **Dead sockets**: every 20 s, whatever it hears, the client sends the literal `ping`;
  no answer in 10 s and it connects again. The join promises that (`pings: 20`), so the
  pitch takes a member it has not heard from in 45 s for away (server 60, PROTOCOL.md
  section 4 "Gone quiet"). A page four minutes in the background says it pings once a
  minute from then on, as a browser slows its timers. A lobby write with no answer in 10 s is
  `uncertain` and it connects again to find out.
- **Resume**: the join carries `n` and `seq`, the last action this browser holds (its own
  that are still in flight not counted). The server answers `joined` with the whole
  document and either the actions after that point (`match.full: false`, `acts`), or the
  whole match with its snapshot (`match.full: true`) when it cannot. Resumed actions that
  are this browser's own in-flight ids count as their `ok`; every other one plays as it
  would have live. Then the actions still in flight are sent again (a duplicate is
  answered `dup`). Live or after a drop, this browser's actions go one at a time: each
  waits for the answer to the one before, so none goes on top of a predecessor the
  pitch refuses (someone else committed that seq first), and a long backlog stays
  under the server's message limit (at most 15 a second after the first 20). Told
  `rate` all the same, the client sends the one out again a second later. When the
  full snapshot lacks this browser's own unanswered actions, which follow on from its
  head, the page keeps them played rather than taking the snapshot (`Pitch.ownAhead`).
- **Gaps**: every stamped frame moves the pitch's sequence `s` on by one; a jump (a frame
  missed) sends `resync` and waits for the whole pitch (`state`).
- **What a player sees**: RECONNECTING under the status pill (and in the lobby and the
  observer's card) from the first drop until `joined`; the match stays on screen and
  playable. An action made while away is held and goes when the socket is back. After 8 s
  never connected the page says so.
- **For good**: `replaced` (the same member opened the pitch elsewhere: close code 4001),
  and a first join refused as `full`, `no-pitch`, `bad-member`, `bad-role`,
  `already-joined` or `bad-message`, end the reconnects with a plain card.

## Who acts

`pitch.*` seat calls through `src/net/seats.ts`, from the match's players, the computer's
side, the room's host and who is connected now (`ctx.connected` is an array of ids):

- **A throw** is for the member whose player the engine names (`need.setup.thrower.key`).
  If they are not connected, the first connected member of that team in throwing order
  takes it (it is still that player's throw on the sheet); failing that, the host.
- **A raise or a punishment kubb** is for any connected member of the defending team,
  else the host. Two at once: the compare-and-set settles it. On 1.4 a raise names its
  kubb and end (`{ type: "raise", kubb, which }`, any lying kubb in any order); a raise
  the engine refuses with `not lying` (a team-mate stood that kubb first) redraws the
  raise from the need. A punishment kubb carries the need's `frame`.
- **The throw to go** (engine 1.4): each side's baton is its first player's member's,
  then a team-mate's, then the host's (`seats.actorsFor`). While the need is a `togo`
  need every browser calls `controlFor { ctx, me, need }` and passes its `togo` list to
  `setControl`, so a host throws only its own side's baton. Both batons are blind: a
  browser that has thrown, or has none to throw, shows "WAITING FOR <TEAM>" and nothing
  of a baton already in; the last baton's action brings the combined recording, played
  on every page, then the verdict ("MIGHTY MAPLE GOES FIRST", or "A TIE: THROW AGAIN" /
  "BOTH HIT THE KING: THROW AGAIN" and the second round). Both sides release at once,
  so both commits can be for the same seq: the pitch takes the first and refuses the
  other (`refused`). The refused browser keeps its baton's action, takes the pitch's
  state (`resync`), and, while the need still owes that side's baton in that round,
  applies the same action again and commits it as the next seq. Its baton is not lost
  and its player does not throw twice.
- **The computer** is the host's browser's (`control.cpu`), and only its. The others hold
  the computer's throw until the action arrives.
- The engine's control for a browser (`engine.setControl`) is its own team's side, plus
  every human side and the computer for the host, who stands in for anyone. `seat.mayAct`
  decides need by need. Seats are recomputed when members connect or go, when the host
  changes, and five times a second, never during a playback. A host who takes over the
  computer mid-throw restarts its think from the current snapshot.

**The host is the server's**: the pitch server names the host in every `joined` and
`state` and moves it with `host` frames. When the host has been disconnected for 15 s the
server hands it to the earliest-joined connected player; an observer is never host. While
a match runs only a player of that match takes it (with none connected the match waits),
and the host it passed from is host again as soon as it joins again with its key (since
version 11 of the Worker, `backend/pitch-server/PROTOCOL.md` section 4). A host who plays
no side (the Apple TV) may act only while some side is the computer's, holds a computer
player or has none of its people connected; otherwise the pitch refuses its action
`why: "sender"`, which no honest client meets, since the seats give the host a person's
turn only when nobody of that team is connected. The browser never claims.

The controller keeps the same context object until the members, host or match change.
Seat and actor wrappers cache by context, need and member: repeated render-loop reads
never cross the room bridge. Name cleanup and open-listing reads are cached too.

Each player sees the match from their own end (engine 1.4 `setView`, the side this
browser plays): their team's throws from behind, their team-mates' alongside, and the
other team's from the end camera, so the pitch never turns at a change of ends. A
browser with no side, an observer and a watcher keep the wide view. A throw this
browser aims for the other side (the host standing in for a player who left) is seen
from the thrower's end (`setView` with that side), because the aim calls (`setTarget`,
`setStance`) take the thrower's frame; the view goes back to the player's own end
after it. A raise by hand this browser makes for the other side is seen from that side
too, as the iPhone app's is (engine 1.4.1, whose held raise camera stands over the lying
group from the raiser's side). The end camera is a person's eyes on the player's own baseline, turning part of the way toward the baton as
it flies (the engine's docs/SESSION.md "A view from one side"); with
prefers-reduced-motion the page holds the recording's first frame's camera, fitted to
the whole throw, for all of it (`src/game/held-end.ts`, the app's `Playback.heldEnd`).

Whose turn it is shows by name: the status pill says YOUR THROW (marigold), MIGHTY MAPLE THROWS,
COMPUTER THROWS, YOUR RAISE, TEAM B PLACES A KUBB and so on, and the hand-off cue says
"Your turn" or the name's ("Mighty Maple’s turn"; the 1.0 design's short card with one
line, docs/CLIENT.md "Match flow"). A card for someone else's turn has a WATCH button and
closes itself.
A throw taken for an absent teammate says YOUR THROW FOR <NAME>.
When the member whose turn it is has gone (QA, 2026-11-22), everyone else's line under
the status pill says so and what happens next, from the same seats (`Pitch.awayLine`,
its words `AWAY_WORDS`): "HAPPY HAZEL IS AWAY. WAITING FOR THEM TO COME BACK." while
nobody connected may act for them (the host is away too; the pitch hands the host on
after 15 s), "HAPPY HAZEL IS AWAY. GENTLE GINKGO THROWS FOR THEM." (RAISES, PLACES for a
raise or a punishment kubb), or "... YOU THROW FOR THEM." to the one who stands in. It
clears when they are back; RECONNECTING, a browser's own drop, comes first.

## Being there

- **Aim** (`src/net/aim.ts`; the iPhone follows the same numbers). While it is this
  browser's throw, the engine's `aimState()` is sampled 15 times a second and cast as
  `{ t: "aim", s, k, c }` when it changed (`k` counts this browser's samples and starts
  again when the page reloads, so a watcher drops a lower `k` only when it is also stamped
  earlier; `c` is its clock), through the stroke and the release: the release's own frame, the aim as it
  stood just before the throw went, goes at once with `all: true`, which the server
  never thins (observers' casts are thinned to about 10 a second otherwise). A shout
  spends a slot too, so the two stay under the server's 16 casts a second.
  The watcher keeps each sample with the server's `ts` and draws the aim 100 ms behind
  the newest the network could have brought: the clock offset is the smallest
  `arrival - ts` over the last 40 samples, and the render time is `now - offset - 100`.
  Between the two samples around it the continuous fields (`x`, `y`, `tx`, `ty`,
  `release`, `tilt`, `spin`, `back`, `mix`) go in a straight line and `arm` the short
  way round (a jump of half a turn or more is not drawn between); the rest are the
  earlier sample's. Never between two throws (`seq`) or two senders. Past the newest it
  holds the newest. A throw arriving from elsewhere waits until its aim has been drawn:
  `min(250, ts + offset + 100 - now)` ms, or not at all when the last aim is more than
  1.5 s older than the throw. An aim no engine could draw (a word for a number, no `x`
  or `y`: `aimDrawable`, the engine's own rule since 4.0.7) is dropped as it comes, since
  3.3 and 3.2 keep it and then fail on every later frame of the throw.
- **The hand-off while watching**: someone else's turn is the same status cue as one's
  own (docs/CLIENT.md "Match flow"), not a modal: no dimming, the thrower's aim drawn
  under it, fading after 2.5 s. It says whose turn and the one line.
- **Pace** (`src/game/pacing.ts`, one tune): the pitch rests 0.8 s after a throw lands
  (`restAfterThrow`) and an automatic raise's first kubb lies 0.4 s (`autoRaiseWait`),
  then each is watched for half a second, 4 s at most (`src/game/lift.ts` `liftPace`).
  The rest is the value from before the pitch server, and online play keeps it (the
  owner, 2026-11-21).
- **No Holler** (Jamie, 2026-12-21: "Holler should be removed entirely. Emotes replaced
  it."): the web has no HOLLER, lobby hollers, moment row, Crowd line, MUTE HOLLERS or
  Hollers setting, with emotes on or off; with them off there are simply no reactions. A
  `shout` cast that arrives is dropped unread (the pitch server relays none), and the web casts only aim (a watcher casts nothing). docs/EMOTES.md "No more
  Holler".

## Finding a game

Throwing Wood's "Finding a game" (the plan's section; Jamie, 2026-12-08): all of it is
on only while `socialOn("pitches")` (`src/net/social.ts`, the site's
`/versions.json` `social.pitches` being exactly `true`; docs/VERSIONS.md). Off, the web
joins with protocol revision 2 and shows the open games list. On
127.0.0.1 and localhost, `?social=pitches` (with `accounts` for the signed-in parts) turns
it on for a test. The pieces are `src/net/finding.ts` (GET /open read row by row, the
api's calls, the card token and the maker's proof), `src/ui/playing-now.ts` (Playing now) and
`src/ui/pitch-place.ts` (the place and FOLLOW panel; the lobby does not mount it: its
head and the pitch's card carry the same). "Bot" is their word (Jamie, 2026-12-08); the rest of
the game says "computer" until that rename is made everywhere.

- **Pick a pitch** (the 3.0 polish boards; docs/CLIENT.md "The game's home"): the home
  is one list, `GET /api/pitches/list` (backend/api/API.md), with the Backyard first, one
  field and ten filters. The home has no Playing now, Your pitches, Pitches near me or Join
  with a code of their own; the bullets below on those lists are what
  `src/ui/playing-now.ts` holds, not on the home. A row opens the pitch's card; follow is
  on the card only.
- **Revision 3 and cards** (PROTOCOL.md section 3b). A pitch joins with `rev: 3`. A
  signed-in player with a card asks the api for a card token first (POST
  `account/card-token`, waited for at most 3 s), keeps it in memory only, asks again
  when it has under five minutes left (`cardKeeper`), and shows it as `card` on every
  join; its `me.name` is the card's name. `joined`'s answer is kept as the client's
  `cardStatus`: a card that ran out (`why: "expired"`) is asked for again once and the
  player joins again on a new socket (`rejoin()`); any other refusal leaves them a
  guest. Another member's card shows on its roster row: its avatar before the name (the
  picture, not "<Scene> king" in words), " · <country>" and a
  signed-in mark (✓); a guest's row has the grey guest mark. A computer seat carries the
  BOT mark and its level's bot avatar.
- **Tap a player** (2.1.2, the Player board; `src/ui/player-sheet.ts`). The lobby's
  own cards show a player ("The lobby"); the sheet below is what VIEW PROFILE
  and the pitch's card open. A member with a card opens a sheet from the bottom: their
  avatar, name, "<avatar's name> · <city>, <country>" (the card's `city` while the pitch
  server's `CARD_CITY` is on, else the country alone; never where they are now), "Team B ·
  31 levels of badges" and their five highest badges (coin and pips, from the card's
  `badges`), CLOSE and VIEW PROFILE. VIEW PROFILE is their whole profile: the avatar on a
  wood band, PLAYER and DONE, and every badge's coin by name with "31 of 63 levels", no
  progress bars (those are your own). A guest's sheet: a grey dashed avatar, "Guest · no
  profile yet". A computer seat's: "Club Bot", "Plays like a club player". KICK is never
  on the sheet (it stays on the row). `cardOf` (`src/net/finding.ts`) reads the city and
  badges as strictly as the rest of the card. Not shown yet: "Playing since" and "You and
  <name>: 4 games, you won 3", which no answer carries today.
- **House pitches** (PROTOCOL.md 4b). Playing now lists the three houses first, Beginner,
  Club and Pro, each by the engine's name (`pitch.houseNames`) with how many are on it
  now; OPEN goes to the copy GET /open's `house` names. A join that would wait there is
  answered `{ t: "house", go }`: the client stops, and the page opens `/p/<go>` with the
  same query, saying nothing for the move (`Pitch.toHouseCopy`). A house pitch has no
  place to set and no host takes anyone off.
- **Playing now** (`#online`; the reading page keeps its own list). Join: open games waiting for players, with the bots'
  level, the seats free and the host's country when the server sends one; JOIN opens
  the pitch. Watch: games under way with the score so far; WATCH opens them as an
  observer (`?observe=1`, docs/OBSERVER.md). GET /open is asked every 30 s while the page
  is in view; a section the server did not send is not shown.
- **Pitches near me** (GET `pitches/near`). By the device's location (`src/net/where.ts`,
  rounded to 0.01 degree) once the player presses USE MY LOCATION, or at once when the
  browser already allows it for the site; else, signed in, by the card's city (Jamie,
  2026-12-09: a player's city stays a city, a pitch is "location based using
  coordinates"). With neither, a line and USE MY LOCATION. Each listed pitch shows its
  name, distance, regulars and games, with OPEN.
- **A pitch's place** (the lobby, under the link). Anyone sees its place's name when it
  has one (GET `pitch/<code>/place`). A place is made only with Open, nearby, when the
  pitch is made ("Making a pitch" above): the pitch's name, its scene and where it is
  (USE MY LOCATION, or a town from the city search, sent as the town's point; kept to
  about 1 km, told only to its maker), listed. It is sent with the maker's proof, sha256
  of `throwing-wood maker <code> <member key>`, made on the device from the member key it
  holds (`makerProof`); the key is never sent. The api takes it only from the maker
  (`403 not-maker`, shown in words). The lobby has no place editor.
- **Who can find it** (the canvas's Lobby board, Jamie, 2026-12-09: one
  visibility choice in place of Who can join and Listed). In About this pitch, with the
  pitches switch on: **Invite only** (the document invite only, the place unlisted),
  **Open** (the document open, on Playing now; the place unlisted) or **Open, nearby**
  (open, and the place listed for Pitches near me). Chosen when the pitch is made and
  shown read only to everyone, the host too; the lobby's head
  line says it (`Invite`, `Open`, `Nearby`). The value reads from both halves
  (`visibilityOf` in `src/ui/pitch-place.ts`): invite only whenever the document is. A
  house pitch has no row: it is always open.
- **Follow a pitch** (signed in; Jamie, 2026-12-09: "watch"
  means watching live, "follow" means alerts). Every pitch a signed-in player plays on is
  followed for them, but the house pitches (API.md "Watching on its own": the api's routes
  and records keep the name `watch`); UNFOLLOW or FOLLOWING stops one for good. FOLLOW (on
  the pitch's card only; the lobby's head picture opens it) puts the pitch on the account's list (PUT `account/watch/<code>`);
  the card then says "Following" with UNFOLLOW. Only a signed-in player
  follows (Jamie, 2026-12-11: "you can only follow a pitch if you have an account"): a
  guest's card shows neither, with no sign-in prompt in its place, and the api answers
  401 to `PUT account/watch/<code>` without a session. Your pitches lists them under
  Following. There is
  one alert, "<Pitch> is playing" (the api's push). The web gets no pushes (the iPhone
  and iPad do), and says so plainly.
- **Your pitches** (signed in; the YourPitches board): the pitches the player made, plays on and follows (`GET
/api/account/pitches`, at most 50; faded pitches leave it), from the profile's SEE ALL,
  in three groups, Made by you, Played on and Following, 10 each then SHOW <n> MORE. Rows
  carry no buttons: a row opens the pitch's card, where OPEN, UNFOLLOW, CHANGE SCENE and
  PULL UP STAKES are. A signed-out player sees no list.
- **A pitch's card** (the 3.0 polish's PitchCard board, `src/ui/pitch-card.ts`; docs/CLIENT.md "You, other players and the pitch card"
  has its words), a page of its own with a history entry (back and DONE return to Pick a
  pitch at its scroll and filter; who played here is a page under it), built from `GET /api/pitch/<code>` and `GET
/api/pitch/<code>/players`: the scene's picture, the name, "<Scene> · <Mode>", the
  facts, Made by, Played here (top 4, SEE ALL), Following (signed in) and OPEN. The
  owner alone (`mine`) sees the band: the scene with CHANGE SCENE, the PIN's digits
  ("Only you see it.") and PULL UP STAKES, which asks first ("Pull up stakes at
  <name>?") with CANCEL the default and PULL UP STAKES plain; then `DELETE
/api/pitch/<code>`, and the card says the pitch has faded (OPEN AGAIN for its maker)
  and the list lets it go at once. A 404 is no record, whatever its body.
- **The owner changes the scene** (pitch server 32; Jamie, 2026-12-11: "the
  owner of a pitch should be able to change its scene."): CHANGE SCENE on the owner's
  pitch card, and CHANGE SCENE under the lobby's head line for the owner between games
  (`mine` from `GET /api/pitch/<code>`, asked on arriving). The card opens the scene
  picker, the lobby the Change scene sheet (the Pickers board); then `PUT /api/pitch/<code>/scene`; the lobby then sends the pitch server `{
"t": "record" }`, and the new scene comes as the pitch's own `doc`. A match being
  played keeps its scene; the next game uses the new one (PROTOCOL.md "The pitch
  record"). Everyone else sees the scene read only. A lobby whose scene is
  not the owner's record's yet asks the pitch to read it once a visit.
- **Pitches on a profile**: your own profile (Settings' Account rows) shows
  PITCHES YOU PLAY ON MOST, your top three by your games there (`plays` on
  account/pitches). Another player's whole profile (VIEW PROFILE) shows PLAYS MOST ON,
  from their card's `pitches` (pitch server 25: Open and Open, nearby pitches only, up to
  three, names only; API.md "The card token"). A card without it shows no row.
- **The States board's lines** (the iPhone says the same words): Playing now
  shows three grey rows until the first answer; "Nobody is on a pitch right now. The house
  pitches always have bots." with START A PITCH when nobody is on a pitch to join or
  watch; "You're offline. Practice and bots still work." offline; "Couldn't load
  pitches." with TRY AGAIN when a load fails, the last good list kept and dimmed with its
  time; "No pitches near you yet. Start one and make it Open, nearby." under Pitches near
  me. A join refused says: `no-pitch` "No pitch with that code. It may have closed: a
  pitch closes 30 days after its last game."; `full` "This pitch is full. Watch it: a
  watcher can take a seat when one opens." with WATCH; `kicked` "The host took you off
  this pitch." with HOME alone; `update` "Update needed", "This pitch plays on a newer
  Throwing Wood." with RELOAD (UPDATE on the iPhone).
- **"<Level> Bot"**: the side the game plays is named by its level, "Club
  Bot wins", wherever a page shows it (`botName` in `src/ui/bot-words.ts`). The match
  itself names that side "Computer" (the engine's default, which names.check takes,
  and what records, replays and the pitch server keep): only the words a page shows
  change.

`tests/net/finding.test.mjs` (the reader, the proof against the api's, the keeper, and
revision 3 and the house redirect against the pitch core) and
`tests/game/finding-client.test.mjs` (the home, a house pitch, a card seen by another
player, WATCH, a pitch made Open, nearby by location and found near, a refused listing,
and a host who took over finding nothing to change) hold it; `tools/pitch-dev.mjs` takes the Worker's switches as `env`.

### The PIN

2.1.2's PIN (the Pin board; PROTOCOL.md section 4c, dark until the pitch server's
`PITCH_PIN` is on): an optional lock on a pitch, like a meeting passcode. The long link
finds the pitch; with a PIN, someone new needs the link and the PIN to play or watch.
`src/ui/pin.ts` draws it; `PitchClient` carries it.

- **The maker sets it** when the pitch is made ("Making a pitch" above): four numbers,
  or none. It goes as `{ t: "pin", pin }` (`PitchClient.setPin`) once the document is
  written. The lobby's place block shows it read only, under Who can find it ("PIN to get
  in", `pinRow`): No PIN in plain type ("Anyone with the link gets in."), or •••• with SHOW
  and HIDE on the device that set it ("Anyone new needs the link and this PIN."). The
  digits stay in this page's memory only (never stored), and are forgotten when another
  member sets a new one or the page comes back from a drop.
  Every other player reads "This pitch has a PIN. Ask the host."; a host without the
  digits (took over, another device, a reload) reads "This pitch has a PIN. Only the
  device that set it can show it." Never on a house pitch.
- **Arriving** (`pinGate`, the 3.0 polish's Join board, "The PIN, when the link has
  none"): a join refused `pin` makes no member, and the page stands a card over itself:
  BACK, the pitch's picture, name and line (as the welcome's), "PIN" over four boxes,
  "Ask Mighty Maple for it.", a number pad on a touchscreen (1 to 9, 0 and DELETE; a
  computer types), JOIN (lit when all four are in) and JUST WATCH quiet. JOIN joins again
  on the same socket with the PIN (`joinWithPin`; past three on one socket, a new socket).
  Wrong: the boxes shake (still under reduced motion) and "That is not it." shows, the
  digits staying: DELETE corrects them, a number typed starts over. Five wrong from one place: "Too many tries. Try again in 10 minutes.",
  JOIN off until then. JUST WATCH is the observer link, which asks for the PIN too. A
  member already on the pitch is never asked.
- **A link that skips the PIN** (the Join board's "The owner shares"):
  SHARE in the lobby opens "Share <pitch>" (`src/ui/share-pitch.ts`): the message "Come
  throw some wood on <pitch>." with the link, and for the pitch's owner who knows the
  digits (the record's `pinCode`, or the PIN this device set) "Let the link skip the
  PIN", on by default: "Anyone with this link gets in. Turn it off to make them ask you
  for the PIN." On, the link sent is `/p/<code>#pin=4821`; the link shown never carries
  the digits. Anyone else sees no box and "They will need the PIN from <maker>."; a pitch
  with no PIN has neither. SHARE hands the message and link to the device's share sheet,
  else copies them. A page opened with `#pin=NNNN` takes the digits, removes the fragment
  from the address at once (`history.replaceState`) and answers the first `pin` refusal
  with them, once; a wrong one shows the gate as above. The fragment never reaches a
  server, and the link's preview never shows the PIN or the code.
- **A dead link** (the Join board's "A dead link"; `src/ui/gone-pitch.ts`):
  a pitch the pitch server no longer has (`no-pitch`, 30 days with no game), whose record
  faded, or a Quick Pitch from another day shows BACK, the pitch's scene faded, "This
  pitch is gone.", one line ("Nobody played on it for 30 days, so its stakes came up.",
  "No games here for 90 days, so its stakes came up." for a faded record (the api fades
  a pitch 90 days after its last game, making or reopening), "A
  Quick Pitch lasts a day, so its stakes came up."), "Here are pitches with a game on.",
  the Backyard row with PLAY, the first two of `GET pitches/list` with JOIN or WATCH, and
  PICK A PITCH (home). The maker of a faded pitch sees OPEN AGAIN as the go button in
  place of the list (`POST pitch/<code>/open-again`, API.md), and the page loads again.
  A bad code is "No such pitch".
- **Playing now** shows a lock and "PIN" on a listed pitch whose entry has `pin: true`;
  its JOIN opens the link, whose welcome asks for the PIN.

## The edges

- **Late arrival**: a browser that arrives during a match gets the whole match in its
  `joined` (the snapshot after the last action) and adopts it at once, watches, and is
  told so for a few seconds ("THE MATCH IS UNDER WAY: YOU ARE WATCHING. PICK A SIDE FOR
  THE NEXT ONE."), unless the match is already over: one that arrives after the end sees
  the winner card with no such line (`renderNet`). It can pick a team in the lobby after the match. A member with no side
  watches with the watcher's view: the wide view and the free camera (docs/OBSERVER.md).
- **Observers** (`/p/<code>?observe=1`, WATCH on the open games list): join with
  `role: "observer"` under a member id of their own. They never take a side, the computer
  or the host (the server never makes one host), never write the document and cannot
  cast; between matches they see their own card, not the lobby.
  Listed under Watching like anyone on neither team. An observer arriving at a pitch with
  no player connected, or refused `no-pitch` (the pitch server keeps no pitch for the
  code), leaves at once and looks at the api's answer for the code (asked before the
  join): a kept match, shared (sealed) or a finished pitch's since wiped, is shown as a
  finished match (the result, WATCH REPLAY; JOIN THIS PITCH too when not sealed); only a
  code with nothing kept says "No game here". docs/OBSERVER.md.
- **Someone leaves**: their throws fall to a connected teammate, else the host.
- **A link that lasts** (the pitch server, PROTOCOL.md section 4a): a group keeps one
  link for weeks. The pitch is kept 30 days after its last change. (Kubb's pitches: a game mode's
  lobby stays as it was left, PROTOCOL.md section 4e "A lobby waits for its people".) A player who arrives
  an hour or more after the last player went, with no match running, finds the lobby, not
  last time's winner card: the pitch writes `backToLobby` and `pruneTeams` itself (`by:
null`), so the teams hold only who is on and the computer seats, and a PLAY AGAIN nobody
  stayed for is dropped. A match none of whose players has been on for 10 minutes is
  ended by the pitch (no replay is kept) and everyone on goes to the lobby. Both clients
  take these as any other document: no client change.
- **The host goes**: the server hands the host on after 15 s (above). The new host runs
  the computer from then on and answers PLAY AGAIN.
- **Every socket drops at once** (a deploy, a network change): every browser shows
  RECONNECTING, comes back within a second or so at a random time, resumes from its last
  action, and its actions in flight are sent again and answered once.
- **Full pitch**, a bad code, or the pitch open in another tab of the same browser
  (`replaced`, USE IT HERE reloads): a plain card with a way on. A build with no pitch
  server offers PLAY THE COMPUTER.
- **The end**: the action that ends the match goes with `over: true`; there is nothing
  else to send. Everyone gets the end card at once (it never waits on `ok`; docs/CLIENT.md
  "The end card"), with REPLAY played from the actions this browser holds. PLAY AGAIN
  is every player's (engine 1.13.1): it writes `backToLobby` with the match's
  winner and `again: true`, and the host's browser, seeing `again` between matches,
  starts the next match with the same teams and options at once (`startAgain`, once a
  match number). With somebody of the teams not connected it waits (3.2.66): every lobby says
  "Waiting for Gentle Ginkgo. The next match starts when they are back.", and it starts by
  itself then. The host may press START sooner; a change of the teams meanwhile leaves the
  next match to START. An app from before starts at once when it is the host. LOBBY, every player's too, goes back to the lobby without starting, to
  change teams or options. An observer reads that the players can play again. HOME is on
  MENU.
- **No Games setting** (the canvas's "A pitch over time", Jamie,
  2026-12-09: "a pitch lasts as long as people play"). Every START is one game; the web's
  lobby has no Games row (`HIDDEN_ROWS`, and `optionRows` without `pitch`), the host's
  kept best-of length is not written into a new pitch, and the end card's go
  button is PLAY AGAIN on a pitch as against a bot (the MatchEnd board) with no series
  line. The pitch keeps the evening's running score instead:
  "Tonight: Team A 2 · Team B 1" under the lobby's title and on the watch card, from the
  pitch's games (`games` on the api's replay answer: each line's `v` is when the match
  ended, and only a verified result counts). An evening is a run of games with at most
  an hour between one's end and the next's, so a new evening starts at nothing after an
  hour with nothing played; "tonight" is the last run while its last game ended under an
  hour ago (`evenings`, `tonight` in `src/replay/games.ts`). THIS PITCH'S GAMES (in place of
  WATCH THE LAST MATCH, from one game) opens "<Pitch>'s games" over the card: its scene and
  its availability when known (today only for a Quick Pitch, otherwise the record’s fadesAt), then the games by evening, newest first, each evening headed "TONIGHT · TEAM A 2 · TEAM B 1" or
  its day's, each game with REPLAY and SHARE, and STREAK on the game that ends a run of
  three or more wins by one side.
- **The record**: the pitch server pushes the log, `meta` and the
  final snapshot to the api, which keeps the replay (API.md); the page looks for it there
  (`GET /api/replay`) for the embed and anyone who arrives later. Someone who
  arrives at a finished pitch gets the winner card with the teams and WATCH REPLAY as its
  lead, if the api kept one. After a rematch the lobby offers REPLAY until
  the next one ends. A match in play is never offered. A pitch left empty for 30 days
  is wiped on the pitch server while the api keeps its replay a year: whoever opens the
  link after that gets a new lobby that offers REPLAY; an observer's link
  shows that match itself (Observers, above).
- **Watching a replay** (`Pitch.watch`): the pitch stays joined but news waits while the
  replay plays (`ReplayPlayer`, docs/CLIENT.md "Replays"); BACK TO THE PITCH returns to
  where it was and catches up with the pitch. The replay is read only: its seat may never
  act.
- **Resign** (the menu) is for players only, not for those watching.

## What the iPhone app mirrors

The iPhone app (`../throwingwood-apple`, its docs/ONLINE.md) speaks the same wire and must
keep these the same, or the two disagree on screen:

- A scene's picture (docs/SCENES.md "A scene's picture"): one picture per
  scene, the drawn postcard of the bare pitch, on every screen that shows a scene (the
  pitch list's rows, By scene, the Backyard, a pitch's card, every scene picker, Make a
  pitch, the lobby), never flat colour blocks. A picker opened from a sheet or card
  stands over it.
- The message flow above: `join` with `n` and `seq`, and `c`, the app's own client tag
  (`ios`, `tvos`, `visionos`, `android`; server 39, PROTOCOL.md "join", for the counts of
  which apps a match is played and watched on: an app that sends none is counted by its
  actions' `c`, and a TV or headset that never acts as `unknown`); `set` for lobby writes; `start` with
  `doc`, `n`, `h`, `snap` and `meta { v: 1, setup, engine, version, players, cpu }`; `act` with
  `id`, `n`, `seq`, `a`, `h`, `snap` (and `over` on the last), resent with the same `id`
  after a reconnect and never waited for; `open` with `{ seats, state }`; `resync` on a
  gap in `s` or a hash that differs; no `keep`, no host claims.
- The lobby ("The lobby": the redesign's boards LWait to LTablet; the words
  and seat rules are `LOBBY_TEXT`, `BOT_PLAYS` and `seatPlan` in `src/ui/lobby-words.ts`).
  BACK and the pitch menu at the top; the name and one pill of facts (`<Scene> ·
<Invite only|Open pitch|Nearby>`, ` · 🔒 PIN`, the tag; a house pitch's `Park · House ·
<Level>`; a Quick Pitch's "Quick Pitch" over `<Scene> · today only`); the seats as
  cards under Us and Them (your side first; the teams' names for someone with no seat),
  an open seat "Tap to fill"; "This game: ..." and "Watching: ..." at the box's foot; one
  note and PLAY for the host, READY for everyone else. Every seat opens a centred card,
  never a sheet: an open seat (SIT HERE, INVITE BY LINK, the tag, the host's three bots),
  a person (the card's line, VIEW PROFILE, the host's MOVE TO and REMOVE FROM PITCH),
  you (your throw, MOVE TO, SIT OUT), a bot (the host's Level, REMOVE BOT). The pitch menu:
  Share, Options, Change scene (the owner's), PIN (read only), Shuffle teams, Last game,
  This pitch. The options card: Sides, the game's rows, the empty side's bot, the team
  names. READY (`me.ready`) and Sides (`doc.sides`) are the web's alone: an app
  that skips them shows nothing of either, and a pitch plays the same.
- The pitch record ("The pitch record" under "The lobby"): START A PITCH shows
  the making card before any join; MAKE THE PITCH is `POST /api/pitches` (lasting signed
  in, a Quick Pitch as a guest), then the page joins the api's code with the PIN on its first
  join, and the host writes the game's options and `setPitch` with the record's fields.
  On a 3.0 pitch: no `pin` frame, no scene or name change; only the host
  changes game options (`not-host`). A `faded` join refusal shows "This pitch has
  faded." with its name and scene. A 404 from `GET /api/pitch/<code>` is no record,
  whatever its body.
- Your name, signed in (docs/CLIENT.md "Your name, signed in" and "Settings"):
  with a profile, the name everywhere the player's own name shows is the profile's, as
  plain text with "From your profile." and no CHANGE, word buttons or SHUFFLE: the solo
  card's You row, the lobby's "You are", the welcome card's "You'll play as", Settings
  (no name row), and the share card (the profile's name, typed or made: the
  api vouches for the sharer's own card name). A
  match against the computer starts with the profile's name when the engine's
  `names.typed` takes it (3.0.1 on), else the device's. Settings keeps its title and
  the device's rows alone (the profile is its own page, below). Signed out, or with no profile yet, none of this applies, and the device's generated
  name is the guest's name again. Every other member with a card is shown by the card's
  name, and START names each by it (docs/CLIENT.md "Account names on a
  pitch"), and a profile changed in Settings while on a pitch joins again with the new
  card.
- **Your profile and Settings, two pages** (Jamie, 2026-12-11: "your profile
  and the game settings should be two diff things. And then I should be able to easily
  see my profile and login and such on the list of pitches"; this replaces the Profile
  and Settings boards where they differ). Pick a pitch's head is two rows
  (below). The gear opens Settings for every player, signed in
  or not. The face opens **Your profile**, a page of its own on the list's paper (no
  game behind it, not a sheet), "Profile" and BACK in its head, back to the list: the
  face, name, tag with COPY, the avatar's line and the city, the badges with ALL, the
  pitches you play on most (your games there most first, then the newest; the name has
  the row's width and "<n> games" sits at the right; SEE ALL for Your pitches), then
  who is signed in, the newsletter, SIGN OUT, SIGN OUT EVERYWHERE, DOWNLOAD MY DATA and
  DELETE ACCOUNT. Nothing from Settings is on it. Signing out or deleting closes it. SIGN
  IN opens the sign-in sheet over the list; a first sign-in goes on to the profile page
  with the card editor over it. **Settings** is the device's alone: the throw, sound,
  haptics and the rest, with the guest's name for now only when signed out.
  The iPhone, iPad and Apple TV mirror this: the profile and Settings as two screens (on
  the TV, the profile from the face's button and Settings from the gear).
- **Pick a pitch's head, two rows** (Jamie, 2026-12-11: "Settings and Profile don't need boxes around them... a better option I think would be to put 'New Pitch' as a button to the right of the search box... Settings could go there too and leave the profile by itself at the top"). Row 1: "Pick a pitch" on
  the left, on one line, and the profile alone on the right with no box: the face and the
  whole name, flowing without truncation (an ellipsis only on a very long name); signed
  out a plain "Sign in" text link in the same place, also with no box. Row 2: the search
  field, NEW PITCH as the head's one button (the only boxed control), then the Settings
  gear as a plain icon with no box and a 44 point target. At 390 points wide the title
  stays on one line and row 2 fits without wrapping, NEW PITCH in full; a field narrower
  than 220 points drops its magnifier so "Name, #tag or code" fits whole. The iPhone and
  iPad mirror it: the name and face (or Sign in) at the title's right with no button
  shape, NEW PITCH and the gear beside the search field, not in the toolbar.
- **The sign-in sheet asks nothing about age** (Jamie, 2026-12-11: "we got
  rid of kid mode specifically for this. none of my other products have this, it was
  only added because we had kid mode. Remove it. No notice needed."). The sheet is the
  email, one "Send me the newsletter" box that starts unticked ("Fine, we'll leave this
  unchecked."), the check on the web, then NOT NOW and SEND CODE; SEND CODE waits only
  for an address that looks right (and, on the web, the check). No 13+ box and no line
  in its place. The api ignores `over13`, so builds that send it sign in all the same.
- **Push, not sheets, for pages** (Jamie, 2026-12-11: "I really don't like
  this panel coming up from the bottom. The ui naturally feels like you should tap a
  pitch and it would slide left revealing the thing you tapped"). A pitch's card, a
  player's page, Your profile, Settings and Your games slide in from the right as the
  list moves left, and back slides them out, the list where it was. Sheets from the
  bottom are only for short pickers (a scene, a level) and confirms. The iPhone, iPad and
  Apple TV mirror this with NavigationStack pushes for those five pages, and sheets only
  for pickers and confirms. A house pitch's JOIN and the Backyard's PLAY go
  straight into the game. A page closed by back takes anything opened over it with it.
- Typed names (behind `social.typedNames`; docs/CLIENT.md "Names", "Typed names"):
  the card editor and the making card (lasting pitches only) take a typed name in a
  plain field, empty to start (no picker or SHUFFLE beside it); the engine's `names.typed` checks its shape as it is typed, in the
  api's `TYPED_WORDS`; the api's `400 bad-name` gives `why`, up to three `suggestions`
  shown as chips that fill the box, and `picker` (true: the api could not judge it,
  said in the why's words). The device's name stays generated. On a pitch the typed name goes only
  when the next match is on 3.0 and every other member carries 3.0, else
  `names.fallback`'s classic name.
- **You, other players and the pitch card** (docs/CLIENT.md "You, other
  players and the pitch card" has every word and number): your profile (a page of its
  own, above; the top: "What players see", EDIT, avatar, name, "<Avatar> · <city>"
  with no country, the tag with COPY and SHARE to `/t/<TAG>`; Badges, 8 newest first and
  ALL; Pitches you play on most, 3 of `GET /api/account/pitches` and SEE ALL;
  Account), a guest's Settings is "Your name for now" with SHUFFLE (no word pickers) over
  This device; Your pitches is three groups (Made by you, Played on, Following; one group
  a pitch, made beats played beats following; 10 a group, then SHOW <n> MORE; "Fades in
  <n> days without a game" within 14 days); another player's page comes from `GET
/api/tag/<TAG>` (face, name, "<n> games with you", earned badges newest first, "Plays
  on", at most 3) and opens from VIEW PROFILE, Made by, every Played here row and a face on a pitch's
  end card; the
  pitch card from `GET /api/pitch/<code>` (maker, you, on and players inside `pitch`) and
  `GET /api/pitch/<code>/players?sort=games|last&cursor=` (top 4, SEE ALL, 20 a page),
  the owner's band (CHANGE SCENE, the PIN's digits, PULL UP STAKES asking first) and OPEN
  AGAIN on a faded pitch for its maker (`POST /api/pitch/<code>/open-again`). FOLLOW and
  UNFOLLOW live on the pitch card only, and only for a signed-in player: a guest sees
  neither and no sign-in prompt in its place (the api answers 401 without a session).
  DELETE ACCOUNT, SIGN OUT EVERYWHERE and PULL UP STAKES ask first with CANCEL the
  default and the act plain. The profile editor types the name while typed names are on
  (no picker), shows the 28 avatars in one sideways row and takes City (you can skip it);
  a signed-in player changes their name there only.
- The owner changes the scene: `PUT /api/pitch/<code>/scene` from the
  owner's card and lobby, then `{ "t": "record" }` to the pitch (server 32), which writes
  the new scene into the lobby once no match runs (API.md and PROTOCOL.md "The pitch
  record").
- Making a pitch ("Making a pitch" under "The lobby"): one card for the new
  pitch's maker, in this order: the scene (the grouped tiles, then Name (optional), typed
  or empty: nothing is spun),
  Who can find it (Invite only, Open, Open, nearby; nearby with USE MY LOCATION or a
  town, signed in), PIN to get in (optional); MAKE THE PITCH lists the place first, then
  writes the document and the PIN. In the lobby the scene plate (no CHANGE), Who can find
  it and the PIN are read only for everyone, the host too; the PIN's SHOW and HIDE only on
  the device that set it. The game's options stay the host's. A guest's card makes a
  Quick Pitch: the scene only, Invite only, no PIN, with SIGN IN for a lasting one (the
  card comes back with every step). The document is made with `setOptions` (the game's
  options, no scene) and `pitch.setPitch { scene, open, name }` (engine 3.0), read back
  with `pitch.pitchOf`; no `setAccess`, and no scene in a later `setOptions`.
- What a pitch says when a member is too old to share an engine (docs/VERSIONS.md "What a
  pitch says", `src/net/update-words.ts`): the host hears who needs to update, everyone
  else that a player does, and nobody is named as at fault.
- The engines a client announces (docs/ENGINES.md, the owner, 2026-12-08): its newest
  and each older engine it keeps live, newest first, spoken down to the room's engine;
  a pitch plays the newest every player and the host carry. From 4.0 an app announces its own
  engine alone, and plays online while it is the App Store's version.
- Reconnects: first try at a random wait under 300 ms, then 1 s doubling to 10 s with a
  quarter of jitter; `ping` after 20 s idle, 10 s to answer. (The web pings every 20 s
  whatever it hears and says so in its join, `pings: 20`: only a client that does may.)
- Aim: 15 samples a second at most, sent when changed, the release's frame with `all`;
  the watcher's offset (smallest `arrival - ts` over 40), 100 ms behind, the straight
  lines and the arm's short way, never across `seq` or a sender, a throw held at most
  250 ms for its aim.
- Pace: 0.8 s rest after a throw; an automatic raise's first kubb 0.4 s, then half a
  second a kubb, 4 s at most.
- Engine 1.4: `me.throw` (`"easy"`, `"hard"`, absent for Standard) and the
  roster's "· Easy throw" words; the host's `settings.togo` "on" by default, written
  when the pitch is made and once into a pitch that lacks it before START; the throw to go's control from `controlFor { ctx, me, need }`, "WAITING FOR
  <TEAM>" with nothing of the other baton shown, the recording played and the verdict
  words after; a baton to go refused for its seq applied again and committed after
  the resync; raises as `{ type: "raise", kubb, which }` (AUTO: `{ type: "raise",
kubb }`, the end the engine's), a `not lying` refusal redrawn;
  `{ type: "punish", x, y, frame }`; `setView` with the player's own side (the
  thrower's while standing in for the other side's throw, and the raiser's while
  raising for it, engine 1.4.1).
- Engine 1.5 ("Checked move by move" above): every other member's action
  through `applyFrom { a, from: m, ctx: { host }, check: true }`, the host as of the
  act's frame (every host of the match for a resumed one); a refusal is out of step,
  never a resync. A head is verified with `pitch.decide { verify }` and `rebuild`, never
  restored, and a head whose snapshot is not the rebuilt one leaves the rebuilt match in
  place; restores of another member's snapshot are `{ names: "check", strict: true }`.
  The out-of-step card and the kick in exactly the words of the table there; the host's
  TAKE OFF on a member's row, asked first. The blind throw to go: `togoBlind: true` in
  the match's options when the match engine's `pitch.features` has it and the throw to go
  is on; a release that answers `held`, `togoSeal` with 16 bytes of `SecRandomCopyBytes`
  as 32 lowercase hex, the commitment sent, the reveal kept beside the match and sent
  once every person's side has committed (applied here too), a lost commitment applied
  and sent again.
- The throw to go together (engine 4.3): on a match the pitch plays, `togoTogether: true`
  in place of `togoBlind`, the 3, 2, 1 drawn from the pitch's `togo` frame and the swing
  started by the app at its `at` ("The throw to go together" above).
- Names (engine 1.13.11, docs/VERSIONS.md "/names-words.json"): on an engine with feature
  `"servedNames"`, fetch `https://throwingwood.com/names-words.json` over HTTPS at launch
  and when the app comes back to the front with old words, and call
  `names.extend({ words: <the file's text> })` on each engine state before a lobby, a
  resync or a replay is checked (again for each new state). A failed fetch or `ok: false`
  keeps the bundled words and shows nothing. Names are generated from the bundled
  words alone.
- Tags (docs/CLIENT.md "Tags", backend/api/API.md "Tags"): a tag line, small under
  its name with COPY, on the profile, the lobby's player sheet, the lobby under the
  pitch's name (the document's `pitchTag`, none on a Quick Pitch), the pitch's card and
  each kept game; Find by tag, and the tag's screen from `GET /api/tag/<TAG>`; a game
  is shared by its tag's link. A 404 from the lookup is nothing found, whatever its body.
- Badges (docs/VERSIONS.md "/badges.json" and its "What the Apple apps mirror"):
  every badge comes from `https://throwingwood.com/badges.json`, the engine's
  `badges.list` only when it cannot be had. Draw any badge it names, of any kind, with
  its own levels (three, or one: "Got it"), and its icon from the list's template when
  the app has no art for it. `level` `"one"` is rank 1. A TestFlight build sends
  `x-throwing-wood-channel: testflight` on its signed-in api calls.
- No Holler (Jamie, 2026-12-21): send no `shout` and draw none; `/versions.json`'s
  `features.holler` is `false` for the apps up to 3.2 that have one, and
  `/hollers.json` is a frozen list kept only for them (docs/VERSIONS.md).
- Protocol revision 2 (`backend/pitch-server/PROTOCOL.md` section 3a and its numbered
  list in section 12, "What the iPhone app mirrors"), the only revision the pitch takes
  (a join that does not say `rev: 2` is refused `update`):
  the web joins with `rev: 2`; keeps the member key the pitch mints, with its member id, per
  pitch (`pitchIdentity` in `src/net/pitch-client.ts`: localStorage
  `kubb.pitch.<code>`, an observer's in sessionStorage) and sends it on every join; takes
  a member id of its own for each pitch with a 12-character code (and makes 12-character
  codes); gives up a refused kept id (`bad-key`) for a new one, once; ends as "Taken off
  this pitch" on `replaced` with `why: "kicked"`; says "Only the host changes the pitch
  during a match." for a lobby write refused `not-host`; and keeps the running match's
  start and log (`PitchClient.log`, from START and every `act`, or from the `log` pages
  after a full join or resync) for engine 1.5's `rebuild`; and takes `update` on a join as
  final ("Update to play online", RELOAD). The iPhone app mirrors all of it; a build
  without revision 2 cannot join a pitch at all and is told to update. Every member has a key, so nobody
  who reads a member id can take that member's place.
- The host's comings and goings (version 11 of the Worker, PROTOCOL.md section 4 and its
  section 12, item 13): nothing new on the wire. The host may change back to the
  member it passed from when that member returns (read `host` from `member`, `left` and
  `host` frames, and add it to the match's `hosts`); a sideless host's
  action can be refused `why: "sender"` (taken as any refusal); TAKE OFF is refused
  `bad-member` for the member the host passed from, so do not offer it there.
- The per-connection rates of version 11 of the Worker (PROTOCOL.md section 9 and its
  section 12, item 14): nothing to change. A `resync` is always answered, at most once a
  second per connection, so a second one soon after the first may wait up to a second
  for its `state`; a burst of `me` reaches the others as one `member` frame; a lobby
  write past 4 a second is refused `error rate` (`re: "set"`), as any write that did not
  land.
- Places (version 11 of the Worker, PROTOCOL.md section 3 "From one place" and its
  section 12, item 15): nothing to change. On an open pitch a ninth member from one
  address is refused `full` (an invite-only pitch has no such cap, so a house on one
  Wi-Fi always gets in); a new member id from the place of a member the host took off
  from another place is refused `replaced` with `why: "kicked"` (a kick in the host's own
  place binds the member id only).

  | Group  | Phrases                                                                           |
  | ------ | --------------------------------------------------------------------------------- |
  | Cheers | `NICE!`, `NICE STICK!`, `HOLY COW!`, `LIGHTS OUT!`, `YOU CAN DO IT!`, `NEXT ONE!` |
  | Groans | `OOH!`, `UNLUCKY`, `OH NO!`, `TICKLED IT!`, `SO CLOSE!`                           |
  | Calls  | `TOK!`, `DOUBLE!`, `WOODPILE!`, `IN THE BASKET!`, `EIGHT METER!`, `KING SHOT!`    |
  | Banter | `WOOD ON WOOD!`, `NO PRESSURE`, `WATCH THIS`, `TOO EASY`                          |
  | Lobby  | `READY!`, `ONE MORE?`, `GOOD GAME!`, `HANG ON`                                    |

  Retired, shown but never sent: `SHORT PORCH!`, `KNOCKERHEAD!`, `CHERRY PICKED!`.

  Emoji: 🎯 🔥 🎉 😮 😬 😅 😭 😏 😂 👀 👑 🪵

- **Pick a pitch and the Backyard** (docs/CLIENT.md "The game's home"). The
  home is "Pick a pitch": your face and name (signed out Sign in) by the title, NEW PITCH
  and the gear to Settings beside the field (above), no logo. One
  field, "Name, #tag or code": a `#tag` opens `/t/<TAG>`, a code or a pitch link joins, a
  word that is not a tag is a name search (no player names), and a word that could be a
  code joins only when the search finds nothing. Filters in this order: All, Playing now,
  Need players, Yours, Following, Played on, House, Near me, New, By scene (By scene sends
  `filter=all` with `scene`; Near me sends `lat` and `lon` rounded to 0.01). Signed out,
  Yours, Following and Played on say "Sign in to ..." with SIGN IN, without asking. The
  Backyard row is first, only under All with nothing typed: the scene's picture,
  "Backyard", "<Scene> · you vs <Level> Bot" (or "N v N with bots"), PLAY (starts at once
  with the last lineup) and the row (the Backyard lobby). Then the api's rows in its
  order, never reordered, 20 a page with "Show 20 more"; asked again every 30 s while the
  first page shows. A row: the scene picture, the name (else the house's name, else the
  tag), the line, and JOIN (a free seat, or a house), WATCH (full and a game on) or a
  chevron (the card); the rest of the row opens the card, but a house (`house` true, its
  `level`; no card) goes in. The line: the scene's name, a lock for a PIN, then by `why`:
  `house` "House · <Level> · N playing"; `friends` "<friend> playing"; `need` "needs N
  more · <Mode>"; `played` "you played here · <when>"; `busy` "N watching"; `yours`
  "fades in N days" (14 or fewer, from `fadesAt`) or "no games yet"; else "N games · last
  game <when>"; Near me adds "N km". Parts join with " · ". States: "Finding pitches…";
  "Can't reach the pitches right now. Your Backyard still works." with TRY AGAIN;
  offline, the list dims under "No signal. The other pitches come back when you are
  online."; an empty filter's one line then the api's `fallback` rows; "No
  pitch called "<q>"."; the foot: YOUR GAMES, install, the version. The Backyard lobby:
  the scene with CHANGE SCENE, your seat with your throw (Easy, Std, Hard; this game only), Team
  A and Team B with each bot's Level, ADD A BOT (to the team with fewer players, you
  counted on Team A, and Team A when they are even; 6 a team at most), SIDES 1, 2, 3, 6, the
  game line with OPTIONS, PLAY. 1 v 1 is the match against the computer; more a
  side names its bots "<Level> Bot", "<Level> Bot 2". A side of several keeps the engine's
  "Team A" in the match (a team name must be a generated one); the page shows its players
  joined instead, "Marta & Club Bot" (`sideNamesOf`: the header, the map's summary, the
  winner card).

- **The end of a game, Your games and joining from a link** (the 3.0
  polish's MatchEnd, Games and Join boards; docs/CLIENT.md "The end card" and "A pitch's
  games and Your games", "The welcome" and "The PIN" above). The end card: one card at the
  pitch's foot (head: the pitch's name or tag, "Quick Pitch · today only", "Backyard";
  FOLLOW quiet, signed in, only on a tap), "You win!" or "<name> wins", the one sentence
  ("You toppled the king on turn 9. Club Bot had 2 kubbs left."), faces and names with
  "vs" (yours first, each opening that player's profile), the earned levels' row or the
  guest strip ("Sign in and games like this earn badges.", SIGN IN), then SHARE and REPLAY
  quiet and PLAY AGAIN the go, on a pitch too (it writes `backToLobby` with `again: true`;
  LOBBY quiet beside them); HOME and the score sheet on MENU; no badge
  moment over it. Your games: rows "Won with Kai · vs Jo, Noor", "Lost vs Sam", "Played vs
  Sam" (not verified), "Watched · Ana vs Lukas" (the teams split at the api's `split`), the day "Today", "Yesterday", "Tue", "2
  Dec"; one game "You won" over "Today at 7:40 PM · 2 v 2 · king down on turn 11." (too
  soon: "king down too soon on turn 11.", by a kubb: "king down by a kubb on turn 11.",
  "resigned on turn 11."), "N games with you", REPLAY (only while the tag's answer has a
  `replay`: never for a Backyard game, none once `expired`), SHARE, PLAY HERE AGAIN; a
  log that did not load says "Your games did not load. Try again in a moment." with TRY
  AGAIN, never the empty log's line; a guest's games of today kept on the device and sent
  once on sign-in. Joining: the welcome
  ("Jump in as a guest?", "A name we picked for you.", PLAY AS GUEST, SIGN IN with "Sign
  in to keep this game, earn badges and follow <pitch>."; signed in "Jump in?", PLAY), the
  PIN card ("Ask <host> for it.", "That is not it.", the boxes shake), the share sheet
  (the owner's "Let the link skip the PIN", on by default, puts `#pin=NNNN` after the
  link; an app opening such a link answers the first `pin` refusal with it, once, and
  never shows or keeps it), and the dead link ("This pitch is gone.", its one line by
  `no-pitch` ("30 days"), a faded record ("90 days") or a Quick Pitch, the Backyard and two pitches, PICK A PITCH;
  OPEN AGAIN for the maker of a faded pitch). The link's preview: the pitch's name as the
  title, "<host> invites you · <Scene>", the scene's ground; never the PIN or the code.

- **Emotes** (behind `social.emotes`; docs/EMOTES.md, docs/CLIENT.md
  "Emotes", the words `EMOTES_TEXT` in `src/ui/emotes.ts`, the numbers in docs/SYSTEM.md
  "Emotes (3.0)"). Exactly these:
  - Shown while `social.emotes` is on, or when `GET account/chips` answers
    `preview: true` for the signed-in account (forgotten on signing out). There is no
    Holler, with emotes on or off, and a `shout` cast is not drawn.
  - The catalog from `/art/emotes/catalog.json`, never built in: `schemaVersion` 1 only,
    the last good one kept, unknown ids ignored everywhere. The still at once, the APNG
    swapped in once loaded, fetched once and kept; only the quick eight fetched ahead.
  - A revision 3 join says `"emotes": 1`; a signed-in watcher sends its card too. After a
    purchase, or a `not-owned` or `no-card` refusal (at most once in 10 s), a new card and
    a new join. Every other refusal (`re: "emote"`) is quiet.
  - The button "Emotes" (`button.png`): a signed-in player or watcher, in
    a match and on its end card, and through your own aim (a tap on it or the
    picker never starts, moves or releases the throw or freezes the aim, and its keys never
    throw); hidden only while a card covers the pitch (not the end card), resting 2 s after
    a send. Not in the lobby, whose card covers the pitch. Guests: no button,
    everyone's emotes shown. The picker: a small panel by the button, 4 by 2, opening on
    the quick eight (favorites, else the free eight), then pages of every other emote
    owned (swipe, ‹ ›, arrows, Page Up and Down, LB and RB; PROTOCOL.md section 12 item
    20). A watcher's emotes come in from a side of the screen, and players see the
    watchers' faces under the header (a tap: their card). A tap sends
    `{ t: "emote", id }`, plays it at once at your near place and closes the picker; a tap
    outside closes it. The panel keeps clear of the throw's controls (the light bar,
    STAND, ARC, TILT/SPIN), sideways on a phone too.
  - Every emote in a list (picker, Collection, Shop, Most used) is drawn on the tail-free
    `bubble-collection` (the spectator bubble if the catalog has none), never bare. Every
    bubble, in a list or at a place, takes the emote's tier's outline from
    `bubbleShellsByTier` (Club, Pro), the plain one for Beginner and the flags.
  - Places: near (the side at the bottom of the view: yours; a watcher's is Team A in the
    wide view, else the thrower's), far (the other side), crowd (any watcher), with the
    shells `bubble-you`, `bubble-opponent`, `bubble-spectator`; the sender's name over it
    (`CROWD · NAME` for a watcher), never your own. A newer one at a place replaces the
    older; 2.5 s, once; the still under reduced motion. Emotes heard on the end card are
    shown at the sender's place (the crowd's for a watcher or a member with no seat);
    those heard in the lobby are not.
  - Off a pitch (docs/EMOTES.md "Off a pitch"): against bots, in practice and
    watching the computer, a signed-in player gets the same button and favorites; a send
    plays only on the device (near when playing, crowd when watching), is counted
    nowhere, and the bots do not answer.
  - The sound (docs/EMOTES.md "Sound"): `art/emotes/sound-index.json` beside the catalog,
    used only when `schemaVersion` 1, its `catalogRevision` the catalog's and each entry's
    `animationRevision` the emote's `revision`; the WAV checked by `byteLength` and
    `sha256`, fetched with the animation, kept. Once from frame zero while the game's sound
    is on, silent if not decoded by then; near and far at full volume, crowd at half, one
    crowd sound at a time (a newer one is silent), a newer one at near or far fades the
    older over 12 ms. Lists silent. Replays play them at normal pitch at every speed.
  - The Emotes sheet, from the profile's Emotes row (under Chips): the balance with the
    chip icon and two tabs, Collection and Shop. Collection: "Favorites" (`n of 8`), the
    favorites 4 across with an empty place for each not chosen, then "More of yours",
    everything else owned 4 across. A tap toggles a favorite (eight at most; at eight "You
    have eight favorites. Take one off first."; the last stays, "Keep at least one
    favorite."), saved with `PUT account/emotes/fav`, the newest list last. Shop:
    every emote not owned, large tiles (3 across on a phone, more on a wide
    screen) under Beginner, Club, Pro, Flags, each the emote, its name and its price
    (chip icon; dimmed when the balance is short). A tap opens the emote's centered card
    (never a sheet): the emote plays once with its sound (the sound setting; reduced
    motion keeps the still), REPLAY, the price and one BUY, which buys it with no second
    question; then the card says Owned. Short of chips: `Need 1,300 more`, no BUY. `409
chips` "Need more chips", `403 chips-off` "Shop closed".
  - Most used: the top three as tiles with "N times" on your profile and another player's, "Most
    used here" on a pitch's card; nothing when empty.
  - A replay plays the answer's `emotes` at their places `d` ms after action `s` has played
    (0: the start), divided by the speed, 3 s at most, with no name; stepping back starts
    them again from the action shown.

## Tests

- `tests/net/pitch-client.test.mjs` runs `PitchClient` against the pitch core
  (`tools/pitch-dev.mjs`, in process): codes and addresses; lobby writes that cross;
  actions both ways without waiting for `ok`; a player away resumes exactly the actions
  missed; an `ok` lost and the action resent is answered once (`dup`); every socket
  dropped mid-play with an observer on, nothing lost or repeated; two acting at once
  (`refused`, the whole pitch); a jump in `s`; observers cannot cast and never become
  host; `replaced`; an observer refused at an unknown pitch; revision 2: the key kept per
  pitch and an impostor with the id joining as a member of its own, a kick, a non-host's
  write refused mid-match, the log kept as played and received whole, and a join without
  `rev: 2` refused `update`, which ends the client without reconnecting.
- `tests/net/aim.test.mjs`: the sender's rate and release frame, the straight lines and
  the arm's short way, the offset and the render time, never across a throw or a sender,
  how long a throw waits for its aim.
- `node --test tests/net/room-wrappers.test.mjs` covers the bridge's named arguments,
  `.value` results, null-to-undefined reducer no-ops, unknown top-level fields through
  every document reducer, version admission, opaque snapshots and seat caches. The
  engine's own vector tests cover the shared rules.
- `tests/game/room-version.test.mjs` checks advertised versions, refused START,
  untagged tabs, both refusal cards, reload, disabled team/CPU control and idle
  room-bridge call counts, on desktop and phone against the local pitch server.
- `tests/game/multiplayer.test.mjs` starts `tools/pitch-dev.mjs` and the preview on free
  127.0.0.1 ports and opens each player in their own browser context on one
  `/p/<code>?pitchserver=<ws>&api=<http>` (both honoured only on 127.0.0.1 and
  localhost; the preview's CSP allows any local port). It plays: two browsers on
  opposite teams, the guest reads the options and waits; the host throws, the guest
  watches the same throw (applied, not adopted) and ends on the same hash; the turn
  passes and the guest throws, the host watches it; a third browser arrives mid-match,
  adopts and watches; a shout arrives; the guest's socket drops and it comes back in
  step; a resignation gives everyone the winner card with PLAY AGAIN and LOBBY for every
  player, and a guest's LOBBY takes all three back to the lobby with the same teams; a finished pitch plays its match again
  from the api's kept replay. Skipped with a notice without Playwright's Chromium.
  `KUBB_MP_SHOTS=build/mp-shots` also saves screenshots.
- `tests/game/pitch-e2e.test.mjs`: two players and an observer in three browsers
  complete a turn in step, and the observer's dial is drawn between the aim samples, not
  only on them. `KUBB_E2E_PITCH=ws://127.0.0.1:8797 KUBB_E2E_API=http://127.0.0.1:8798/api`
  runs it against `wrangler dev` and the api stand-in (`npm run dev` starts both).
- `tests/game/names-client.test.mjs` ("Names"): a page sending a typed name is "Player 1"
  to everyone and plays; two with one name show "II"; the host's team name is seen by
  all and carried by the match; a forged snapshot is not shown and a start naming a typed
  name is refused. `tests/pitch-server/names.test.mjs`: the server's word lists are the
  engine's, its check agrees with `names.valid` on every name and thousands of near
  misses, and the drop and refusals.
- `tests/game/welcome-client.test.mjs`: a device new to the game sees the welcome, naming
  the host, with CHANGE, HOW TO THROW and back, and JOIN THE GAME into the lobby under
  the name picked; a device that has played, and a new host, go straight to the lobby;
  JUST WATCH reopens the link as an observer. The pitch tests' own browsers are devices
  that have played (`played` in `tests/game/browser.mjs`).
- `tests/net/computer-seats.test.mjs`: the seat wrappers (add, level, move within and
  across, remove, null to undefined), six a team counting seats, the owner's two
  lineups, the open listing's seats, START with no person refused in the engine's
  words, a Kid pitch, a refused seat name, and the words.
- `tests/game/computer-seats-client.test.mjs`: the owner's two examples in two and three
  browsers, played until every seat has thrown, a person has raised and (three people
  against two club and one pro) the computers' team has raised itself; no person is
  ever given a computer's throw; the header, pill and hand-off name the computer; then
  the host leaves mid-throw of a computer, the next host's browser throws it, and the old
  host comes back in step; the 2 v 2's winner card and score sheet name every player.
  The lobby: a seat added, re-levelled (said once; the keyboard kept), moved across and
  removed, six a team, START with no person, two full teams on a phone upright, a 2.0 host's Kid
  with seats on 1.13; and the pitch server's refusal of a typed seat name.
  `KUBB_SEAT_SHOTS=<dir>` saves the screenshots; `KUBB_E2E_PITCH=ws://127.0.0.1:8797
KUBB_E2E_API=http://127.0.0.1:8798/api` runs them against `npm run dev` (the Worker in
  workerd, whose host passes on after 15 s).
- Checked move by move (engine 1.5): `tests/net/trust.test.mjs` holds the engine's doors
  (a throw keeps `launch.tip`; applyFrom refuses the other side's throw, a stranger's, a
  bent one, one without its lean and a resignation for the other team, changing
  nothing; rebuild verifies an honest head and never a forged one; the strict door; the
  salt) and the pitch's side with a stand-in game and socket (a refusal is out of step,
  one card, no resync, nothing sent; the host's card and TAKE OFF; a forged head rebuilt
  and not adopted; a refused log out of step; a head waiting for its log; a wrong sender
  refused on a 1.4 match). `tests/game/trust-pitch.test.mjs` plays each refusal in real
  browsers on the local pitch server: a throw for the other side and a throw bent on
  its way out of step where they land, a resignation for the other team and an act from
  a member who plays no side refused by the pitch with nobody troubled, a forged head
  rebuilt by a member arriving mid-match, the host's TAKE OFF from the lobby and from
  the card, and a 1.4 pitch refusing a wrong sender. `tests/game/togo-pitch.test.mjs`
  plays the throw to go between two browsers on 1.5 (blind: commitments, then reveals)
  and on 1.4 (open), the race of two commitments for one seq, and a reload between a commitment and its
  reveal.
- `tests/game/room-engines.test.mjs` and `tests/net/room-engines.test.mjs`: one engine
  carried; a player on an older client is told on both sides and START stays off.
- `tests/game/live-engines.test.mjs` and `tests/net/live-engines.test.mjs`: a live older
  engine made at test time; a web tab and a peer announcing only it play on it, two web
  tabs play the newest, and the lobby says nothing of versions either way.

## Not done yet

- **A solo team** (a person with a computer partner on one device, no pitch). The engine
  plays it already (`newMatch` with `{ cpu: true, level }` entries and no `cpu` option;
  `setControl` is not needed). What the web would need: the solo card to take a lineup
  (a team list per side with ADD COMPUTER and the seat rows, from the lobby's parts but
  with no document: local state the card owns), `startSolo` to pass those teams instead
  of `cpu: "B"`, the Game's seat for one device acting for every person and the
  computer (`seat.sides` both, `cpu` true), and the solo hand-off and pass cues for a
  team of several on one device; the kept match and its resume card (`soloKept`) to
  keep the lineup. No engine change.

- A team picks its next thrower only as the engine's order names them; the engine's
  `thrower` action (choosing among `need.candidates`) has no control yet.
- A long match is played through only in part by the tests; a whole match between two
  browsers, and the host leaving mid-match, are not run automatically.
