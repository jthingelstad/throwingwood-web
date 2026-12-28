# Pitches

A pitch is where games are played. The mode is what game is played. The settings are how.

A group meets on a pitch and stays there. The host picks a mode, a game and a scene between
matches, everyone keeps their seat, and nobody opens another link.

## What belongs where

| The pitch (where)                                  | The game (what)              | The settings (how)            |
| -------------------------------------------------- | ---------------------------- | ----------------------------- |
| Name, tag, place on the map, PIN, who may come in  | Mode, and one of its games   | Scene, level, length, options |
| Who played there, which games and modes, followers | Picked by the host each time | Set by the host each time     |

Making a pitch asks nothing about a game. Up to 12 people play in every mode and anyone else
watches.

## How it works

- The lobby document says what is played (`variant`, `game`, `settings.scene`); the engine's
  `pitch.setGame` changes it (PROTOCOL.md section 4f).
- The api's record of the pitch follows the pick, so its card and the list of pitches say what
  is played there now (API.md "What a pitch plays").
- An app from before this knows one mode a pitch. It sees and joins the pitches where the game
  it knows is played, and is told to update when the host picks one it has not.
- A match against the computer alone runs on the device, in the player's Backyard as ever.

## Backyards

Every player has a Backyard, a pitch named after them. To play with a friend, invite them to
yours or go to theirs. There is no Quick Pitch: this takes its place.

- It is open while its player is in the game. Anyone can find it on the list and come to play.
- A setting hides it. Then only those with its link come.
- It is a pitch like any other: any mode, 12 players, watchers, and a record of who played.
- It is there as long as the player is. It cannot be deleted by itself, and it takes their name
  when they change it.

API.md "Backyards" has the rules and the calls. Apps from before this still make Quick Pitches,
and their links still work, until those apps are no longer supported.

## Watch a pitch

A big screen is put on a pitch and shows whatever is played there: the lobby, each match in any
mode, and the lobby again. It is found by name, tag or code and is an observer, so it takes no
seat. On Apple TV this is what the app opens into, with playing on the device second. Nothing
in it is the TV's own: any large screen can have it.

A TV that has never watched a pitch offers two things: make a pitch for this TV, or watch one
that exists. After that it always opens on the pitch it last watched, so the TV at the cabin is
always on the cabin's pitch.

Each mode says how it is best watched:

| Layout            | Modes                 | What is shown                                                           |
| ----------------- | --------------------- | ----------------------------------------------------------------------- |
| One big view      | Kubb, Baseball, Power | The throw, followed                                                     |
| A screen a player | Every Speed game      | A grid: up to 2 x 4 for eight, 3 x 4 for twelve, larger tiles for fewer |
