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
server lines and a screenshot in `<out>/<game>-<where>-<seed>/`. The same command and seed
start the same game with the same trouble; the page's own timing still varies, so replay the
saved actions in the engine to settle a game bug.

Not finished: only plain games have been run, so the troubles are written but untried.
`upgrade` keeps the old build for the whole game, and nothing checks an account without
modes. Positions checking in sections (as deployed) is not wired into the local servers.
