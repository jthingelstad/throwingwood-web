# Pitch protocol conformance fixtures

Recorded wire exchanges of the pitch server, one scenario a file, for every client to
replay instead of each reading [`PROTOCOL.md`](../PROTOCOL.md) on its own. They are
written by [`test/conformance.spec.js`](../test/conformance.spec.js), which plays each
scenario against the real Worker and Durable Object in the Workers pool (the same setup
as the other `test/*.spec.js`) and compares what it got with the file here, byte for
byte. Nothing in them comes from a client or from production.

Lobby and match rules are not here: those are the engine's `pitch/` layer, with its own
vectors in kubb-engine. These are the wire alone: the join, the start, the action and
its resend, the resync, and the refusals.

## A protocol change updates the fixtures in the same pull request

When the server's behaviour changes, `npm run test:do` fails on the scenario that moved.
Write them again and commit them with the change:

```sh
cd backend/pitch-server
npx vitest run -u test/conformance.spec.js
```

CI never writes them (vitest does not write snapshots under `CI`). A new scenario is a new
entry in the spec's `SCENARIOS`. Then each client takes the new files at the merged
commit (below) and fixes what no longer replays.

## The scenarios

| File                               | PROTOCOL.md             | What it shows                                                       |
| ---------------------------------- | ----------------------- | ------------------------------------------------------------------- |
| `join-first-player.json`           | 3a, 5 join              | the first join: a key minted, the joiner is host                    |
| `rejoin-with-key.json`             | 3a, 7                   | a dropped player joins again with its key and lobby version         |
| `start-and-act.json`               | 5 start, 5 act          | START, then actions at head plus one, `act` and `ok`                |
| `act-resend-after-reconnect.json`  | 5 act, 7                | an `ok` lost with the socket; resume, resend, `ok` with `dup: true` |
| `act-refused-seq-then-resync.json` | 5 act, 5 resync, 7a     | refused `seq`, back to the head, `resync`, `state` and `log`        |
| `resync-on-gap.json`               | 2, 5 resync, 7a         | a lost stamped frame, `s` jumps, `resync`                           |
| `refused-update.json`              | 3a, 12 item 12          | a join without `rev` 2 or more: `update`, final                     |
| `refused-bad-key.json`             | 3a, 12 item 4           | `bad-key` once: a new member id, joined again on the same socket    |
| `refused-not-host.json`            | 3a rules, 5 set         | a non-host's lobby write mid-match: `not-host`                      |
| `refused-sender.json`              | 5 act                   | an action from a player of no side: `refused` `why: "sender"`       |
| `kicked.json`                      | 5 kick, 12 item 5       | `replaced` `why: "kicked"`, close 4001 `kicked`, refused again      |
| `replaced.json`                    | 3                       | the same member on a second connection: `replaced`, close 4001      |
| `refused-set-rate.json`            | 5 set, 9                | lobby writes past the rate: `error rate`, `re: "set"`               |
| `observer-no-pitch.json`           | 3a Who may watch, 12.11 | an observer at an unused code: `no-pitch`, final                    |
| `throw-locked.json`                | 5 me, 12 item 20c       | a seated player's `throw` kept for the match; a sitter-out's free   |

## The form

```json
{
  "name": "kicked",
  "section": "5 kick, 12 item 5",
  "summary": "what happens, in a sentence or two",
  "pitch": "cnfmmnpqrstu",
  "you": "bob",
  "expect": {
    "joined": false,
    "final": "replaced",
    "why": "kicked",
    "reconnects": false
  },
  "frames": [
    {
      "conn": "bob",
      "dir": "client->server",
      "cause": "client",
      "check": ["t", "member", "role", "rev"],
      "frame": {}
    },
    { "conn": "bob", "dir": "server->client", "frame": {} },
    {
      "conn": "bob",
      "dir": "server->client",
      "close": { "code": 4001, "reason": "kicked" }
    },
    { "conn": "bob", "event": "drop" }
  ]
}
```

- `frames` are in the order they happened. Each `conn` is one client (`alice`, `bob`,
  `carol`, an observer `olga`); `bob-2` is bob's member on a second connection. Within a
  step, every socket's frames are listed in that fixed order, not by arrival.
- `you` is the client a replay plays. The other clients' frames show what the pitch did
  for them; a replay needs only `you`'s.
- A client-to-server entry says who sends it (`cause`): `client`, the socket layer on
  its own (the join on every connect, the join again after `bad-key`, the outbox resent
  after a join, `resync` on a gap in `s`); `game`, the layer above it (the web's
  `src/net/sync.js`, the iPhone's `PitchController`: `resync` after a refusal); `app`, the
  player or the app (`start`, `act`, `set`, `kick`). A replay that drives the socket
  layer alone stands in for `game` and `app`, and expects `client` frames unprompted.
- `check` lists the fields a client must send exactly as written. The rest are the
  client's own: `me`, `c`, and the `id` of a `set` or `start`.
- `lost: true` on a server-to-client frame: the network lost it. Do not deliver it.
- `event: "drop"`: the client's socket is gone. Its next frame is on a new socket.
- `close`: the pitch closed the socket with this code and reason.

What is random or a clock is fixed, so the files are the same on every run: each
member's key is a 32 character placeholder of the same alphabet (`bob_key_000…`), every
`ts`, `at` and `since` is `1800000000000`, and a member's `joined` is that instant plus
its rank. A replay maps two things to its own: the `id` of a `set` or `start` it sent,
and, after `bad-key`, the member id it chose.

`expect` is the outcome for `you`, in plain fields; a scenario names only those that apply:

| Field        | Meaning                                                                      |
| ------------ | ---------------------------------------------------------------------------- |
| `joined`     | on the pitch at the end                                                      |
| `member`     | `kept`: the member id it started with; `new`: one of its own after `bad-key` |
| `keyKept`    | it holds the key from `joined` and shows it on its next join                 |
| `host`       | the host it holds                                                            |
| `s`          | the pitch sequence it holds                                                  |
| `head`       | the match's head it holds: `n`, `seq`, `h`                                   |
| `outbox`     | the action ids still waiting for an answer                                   |
| `refused`    | the `refused` it was sent: the action's `id` and `why`                       |
| `resyncs`    | how many `resync` it sent                                                    |
| `log`        | the match log it holds after `state`: `n`, the number of `acts`, `hosts`     |
| `write`      | its last lobby write: `landed`, and the `error` code when refused            |
| `final`      | the error code that ended it for good; `why` beside it when there is one     |
| `reconnects` | whether it connects again on its own                                         |

## How clients take them

Clients copy the folder at a commit of this repository's `main` and check its hash, as
they vendor the engine: the iPhone app with `scripts/vendor-pitch-conformance.sh`, the
Android and desktop app, once it takes them, with its `scripts/vendor.py`. Each replays every scenario through its
own encoding, decoding and state, with no socket and no server. A scenario a client does
not pass is a parity finding: fixed in the client, or marked as a known gap in its test
with the reason. The server is never changed to fit a client.
