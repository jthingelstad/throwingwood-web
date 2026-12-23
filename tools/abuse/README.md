# The abuse harness

Plays whole games in real browsers through the page's own controls, on servers started here
(127.0.0.1 only), from a printed seed, with trouble added on purpose, then checks the result
and the account. Not part of `npm run check`.

```bash
node --import ./tools/jsx-register.mjs tools/abuse/run.mjs --game=kubb --where=solo --seed=1
```

- `--game` kubb, baseball, power, race, many (Kubb 99, Home only); `--where` solo or pitch.
- `--trouble` reload, offline, offlineReload, drop, close, tab, hide, resign, or for the whole
  game slow, delay, double, doubleDown, old, upgrade; `all` mixes them, `--most=N` at a time.
- `--count`, `--minutes`, `--at-once` (two at most), `--speed`, `--watch`.
- `--no-build` reuses `dist/` once it has been built. `--old=<commit>` is the older client.

Each game leaves a line in `<out>/games.jsonl`. A failed one has its log, actions, account rows,
server lines and a screenshot in `<out>/<game>-<where>-<seed>-<id>/`, the id from its
trouble. The same command and seed
start the same game with the same trouble; the page's own timing still varies, so replay the
saved actions in the engine to settle a game bug.

A name after FAIL, such as `(told to update)`, is something already looked at (`knownFault` in
`game.mjs`): that one is two builds that refuse each other in the lobby, as they should.

To compare two builds, play the same games on each:

```bash
node --import ./tools/jsx-register.mjs tools/abuse/run.mjs --from=<games.jsonl> --old=<commit> --out=build/abuse/after
```

An account without modes, and what it can see of them:

```bash
node --import ./tools/jsx-register.mjs tools/abuse/no-modes.mjs
```

Two troubles at one seed differ by which kinds were asked for, so keep the command (or the
`games.jsonl`) with the seed. The local api limits sign-ins, so a run starts new servers before
it is reached; with `--at-once=2` it does not, and stops when the limit is reached.

A line under a game, such as `(A's reload did not happen: ...)`, is trouble that was tried and
failed (`failed` in `games.jsonl`): that game says nothing about it. With `--at-once=2` a server
error is a game's only when it names that game's pitch or players. Any that no game took are
printed as `SERVER` and kept in `<out>/server-errors.jsonl`; a failed game's `server.jsonl` then
holds the lines of both.

It does not cover: Safari or a real phone, checking in sections (the servers here check a game
whole), a rematch on the same pitch, three or more people on a pitch, or a watcher.
