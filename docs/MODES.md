# Game modes on the web

A game mode is a game of its own on the same pitch, with the same throw. Its rules are the
engine's; what this page adds is a folder, `src/modes/<id>/`, and one line in
`src/modes/index.js`. Deleting both removes it. Nothing outside a mode's folder may ask
which mode is playing: shared code asks the module.

In code, on the wire and in storage a mode's key is `variant`; Kubb is its absence. Players
see the word "mode".

A mode is in preview: it shows only to an account whose `modes` lists it (`modesFor`), its
code is a file of its own fetched when it is opened (`loadMode`), and everybody else's game
is unchanged.

## The module

`src/modes/<id>/index.js` has one default export. All but `id` and `name` are optional.

| Field        | What it is                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `id`, `name` | the `variant` value, and the name players see                                                                          |
| `art`        | the picture on the home screen: the address of a transparent `.svg`, `.png` or `.webp` (`import art from "./art.svg"`) |
| `line`       | the few words under the name on the home screen                                                                        |
| `css`        | the mode's stylesheet as text (`import css from "./style.css"`), in the page while the mode is open                    |
| `strip`      | `false` hides Kubb's score plate, for a mode with a score of its own                                                   |
| `place`      | `place({ reduced })` gives the look the pitch is drawn in: a scene's object (`src/render/scenes.js`, docs/SCENES.md)   |
| `hud`        | `hud(ctx)` gives `{ update(view, need), destroy? }`: the parts always on screen                                        |
| `moments`    | `moments(ctx)` gives `{ play(event, view), destroy? }`: the big moments. `play` may answer a promise                   |
| `end`        | `end(ctx)` gives `{ show(need, view), destroy? }`: the end screen                                                      |
| `how`        | `how(ctx)` gives `{ destroy? }`: the rules, one screen. `ctx.close()` puts it away                                     |
| `fixtures`   | `() => import("./fixtures.js")`, for the development page                                                              |

`view` is the engine's `need().variant`; `need` the whole need.

**Each view.** `hud.update` is called with every view the game takes, more than once with
the same one: it draws what it is given. Then `moments.play` is called once for each of
`view.events`, in order, each after the one before it has finished. The game stands still
meanwhile (no aim, no computer), 8 seconds a moment at most. A match opened part way does
not play its last moment again. `end.show` comes after the last moment, once.

## What a part is given (`ctx`)

| Call                            | What it does                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `root`                          | the part's own element, over the whole screen. Taps go through it: a control sets `pointer-events: auto` |
| `view()`, `need()`              | the engine's words now                                                                                   |
| `mayAct()`                      | whether this device acts now (false during a moment)                                                     |
| `mySide()`                      | `"A"`, `"B"`, or null while watching                                                                     |
| `side(X)`                       | a side's `{ name, face }`, as Kubb's score plate has them                                                |
| `act({ act, ... })`             | sends the mode's own action, logged, hashed and shared like a throw: `{ ok, why? }`                      |
| `pick("kubb")`, `pick("point")` | the next tap on the pitch, for a move that is aimed: a promise of `{ kubb }`, `{ x, y }` or null         |
| `cancelPick()`                  | gives a pick up; so do Escape and the next view                                                          |
| `screenOf({ x, y })`            | a ground point's place on the screen, CSS px, or null                                                    |
| `items()`                       | the pieces as drawn                                                                                      |
| `openHow()`                     | shows the rules                                                                                          |
| `sound`, `reduced()`            | the page's sound (or null), and whether motion is to be reduced                                          |
| `actions`                       | what the end screen may offer: `again`, `home`, `games`, each a function or absent                       |

Points are in the frame the view is in, the thrower's, as everywhere on this page. A part
keeps to `ctx` and never reaches for the Game. The host is `src/game/mode-host.js`; the
Game's side is `useMode(module, { actions })` and `actVariant(action)`. A need of kind
`variant` is a mode's own question: the aim is put away until the mode's action answers it.

## The development page

`npm run build`, `npm run preview`, then `/modes-dev/?mode=<id>&step=<n>`. It is in no
deploy build. The pitch, camera and throw are the real game's on the Kubb engine this page
carries; the mode's view is laid over the engine's need, so a mode can be built before its
engine is. `fixtures.js` exports `{ steps: [{ label, view, need? }], act(action, view) }`:
`need` goes over the engine's (`{ kind: "over", winner }`), and `act` answers an action with
the next view, or `{ ok: false, why }`.
