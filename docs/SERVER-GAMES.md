# Games that run on the pitch server

The design for engine 4.2 and later. Being built since 2026-12-27. The pitch server does it from
server 75, and on engine 4.3 from server 76. An app gets it by carrying that engine; the web is the
first. Matches on older engines are relayed as before.

Jamie, 2026-12-27: "The intent is that games running in the server are actually running there.
Something like Kubb 99 with eight players is one game running in the server with 8 apps
connected doing just their parts." And: "Single player versus bots runs local on the device.
Anything multiplayer runs with a server side Kubb engine."

## The rule

|                                                                  | Who runs the game                                 |
| ---------------------------------------------------------------- | ------------------------------------------------- |
| A shared pitch, any mode, engine 4.2 or later                    | the pitch server                                  |
| A shared pitch on an older engine (a 4.0 app is seated)          | the phones, as today, while those apps are in use |
| One person against bots, practice, two people passing one device | the device                                        |
| Playdate                                                         | the device                                        |

Which one a match is follows from its engine alone, fixed at `start`. There is no mixed match:
an app that lacks the match's engine waits in the lobby, as it does today.

## What each side does

**The server** (the pitch's Durable Object) holds the one engine for the match. It takes a
player's action, checks it as every phone checks it today (`trust.apply`: the sender, the dial),
plays it, and says what happened. It alone:

- plays the computers, paces them, and closes a race;
- keeps the clock, and stamps where a Kubb 99 throw's kubbs go;
- lands the kubbs sent to a lane, between throws as well as during them;
- plays on for a lane whose player has gone;
- decides the result.

**An app** draws, aims, and sends its own player's actions. It works out its own throw at once, on
the same engine, so the baton leaves the hand with no wait. Then the server's answer stands:
the same result in all but rare cases, and where it is not, the app takes the server's.

An app never works out another lane of a race. It gets that lane's new state, small, and draws it.
In a game of turns it plays the other side's throw from the action, one at a time, because
it has to draw the flight.

## Frames

In [PROTOCOL.md, section 5c](../backend/pitch-server/PROTOCOL.md). In short: an app sends its action
and nothing about the result; the server's `act` goes to everyone with what came of it; a joiner is
given the server's snapshot. `end`, and the host's `close` and `leave`, are gone from these matches.

## Kubb 99: kubbs land on the clock (rules 5)

Until rules 4 a kubb sent to a player landed only after that player's own next baton. Phones hear of
each other late, and that was the one moment every phone could agree on. With one game there is
one clock, so a kubb lands when it is due:

- It is in the air 1.5 s, as before. An app hears of it well before it lands.
- A lane takes one at a time: one every 5 s at first, and faster with the pressure (10 s shared by
  the number that used to land on one baton).
- One that is due while the player's baton is in flight lands once that throw's result is known.
- A kubb still waiting can be stopped by knocking kubbs down, as before.
- A landing never moves the player's circle, feet, arc or swing.
- A throw released before a landing is played before it, though it reaches the server after.

Simulated, 150 games a cell, drawn from real throws (today to rules 5): median length 292 to about 270 s
for eight Beginners, 278 to about 270 for Club, 345 to about 310 for Pro. A lane that never throws
goes out after about 170 s; under rules 4, 99% of such games ran to the 10-minute limit.

## The Durable Object

- `core.ts` stays pure: it decides who may send what, and keeps the log. `game.ts` says what the
  engine makes of it. The engine is handed in (`games`), the Worker's own by `src/engine.ts`.
- The engine starts at the match's `start` and is given back when the match ends. A lobby has none.
- Two engines at most in one process (`engines.ts`), shared by all its pitches: they share 128 MB.
  When both are taken, the one used longest ago changes hands, and its match opens again from its
  head when next something happens in it.
- Saved after every action: the log, and the engine's snapshot. A wake goes on from the snapshot
  and plays nothing again.
- Anything due within 6 seconds waits on a timer in memory, since an alarm can be late. The alarm
  stays set behind it, for a server that restarts.
- An engine that fails changes nothing: the match stands at its last action, the pitch logs
  `game-error`, and it is tried again 5 seconds later.
- A computer throws after the last throw's flight, 0.8 s of rest and 1.5 s of its own, as in the apps.
- Measured on Cloudflare's local runtime, a whole eight-lane Kubb 99: 27 ms of work for each second
  played, 85 ms at worst, 32 of 128 MB, 68 ms to wake. Not yet measured on Cloudflare itself.
- The engine and its WASM are in the Worker: 0.85 MB gzipped.

## The order it ships

1. Engine 4.2.0: rules 5, a lane's state given and taken, control for a server.
2. The pitch server with 4.2, tested against the engine; matches on 4.1 unchanged.
3. The web on 4.3. From here web players share server games.
4. Apple and Kotlin on 4.3.
5. When 4.0 apps are no longer played: the relay goes, and the check after a game with it. A game
   played on one device keeps its check, since only that device saw it.
