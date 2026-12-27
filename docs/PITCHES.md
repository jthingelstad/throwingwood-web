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
- A single player match against the computer has no pitch. It runs on the device.

## Watch a pitch

A big screen is put on a pitch and shows whatever is played there: the lobby, each match in any
mode, and the lobby again. It is found by name, tag or code and is an observer, so it takes no
seat. On Apple TV this is what the app opens into, with playing on the device second. Nothing
in it is the TV's own: any large screen can have it.

Each mode says how it is best watched:

| Layout            | Modes                 | What is shown                                                           |
| ----------------- | --------------------- | ----------------------------------------------------------------------- |
| One big view      | Kubb, Baseball, Power | The throw, followed                                                     |
| A screen a player | Every Speed game      | A grid: up to 2 x 4 for eight, 3 x 4 for twelve, larger tiles for fewer |
