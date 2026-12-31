// The pitch protocol's conformance fixtures (conformance/README.md): each scenario is
// played against the real Worker and Durable Object here, its wire exchange written down
// in a fixed form, and compared with conformance/<name>.json. A change in what the
// server says fails this test; `npx vitest run -u test/conformance.spec.js` writes the
// fixtures again, in the same pull request as the change, for every client to take.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { connect, settle } from "./helpers.js";

// Each scenario has a code of its own (12 characters, as clients make them since
// revision 2), so the fixtures do not depend on the order the scenarios run in.
const ALPHA = "23456789abcdefghjkmnpqrstuvwxyz";
const codeFor = (i) => `cnf${ALPHA[i]}mnpqrstu`;

const NAMES = {
  alice: "Mighty Maple",
  bob: "Lucky Larch",
  carol: "Mighty Maple",
};
const idOf = (conn) => `${conn.replace(/-\d+$/, "")}-member-0001`;
const T0 = 1_800_000_000_000;

// what the pitch always answers on the sender's own socket
const ANSWERED = new Set(["join", "start", "set", "act", "resync"]);

// The wire as seen by named clients, in steps: one client sends, every socket's frames
// are taken once the pitch is quiet, in the fixed order of the clients.
class Recorder {
  constructor(code) {
    this.code = code;
    this.socks = new Map(); // conn -> socket from helpers.connect
    this.order = [];
    this.frames = [];
    this.keys = new Map(); // real key -> conn that was given it
  }
  async open(conn) {
    const c = await connect(this.code);
    c.seenClose = false;
    this.socks.set(conn, c);
    if (!this.order.includes(conn)) this.order.push(conn);
    return c;
  }
  key(conn) {
    for (const [k, c] of this.keys)
      if (c === conn.replace(/-\d+$/, "")) return k;
    return undefined;
  }
  // conn sends frame; cause: "client" (the socket layer, unprompted), "game" (the game
  // layer above it: the web's sync.js, the iPhone's PitchController), or "app" (the
  // player, or the app on the player's behalf). check: the fields a client must send
  // exactly as here; the rest are the client's own.
  async send(conn, frame, { cause, check, note } = {}) {
    let c = this.socks.get(conn);
    if (!c || c.closed) c = await this.open(conn);
    const entry = { conn, dir: "client->server", cause, check, frame };
    if (note) entry.note = note;
    this.frames.push(entry);
    const had = c.inbox.length;
    c.send(frame);
    // its own answer first, however slow this machine: quiet alone is not an answer
    if (ANSWERED.has(frame.t))
      for (let i = 0; i < 400 && c.inbox.length === had && !c.closed; i++)
        await settle(10);
    await this.quiet();
  }
  async join(conn, extra = {}, opts = {}) {
    const frame = {
      t: "join",
      member: idOf(conn),
      role: "player",
      me: { name: NAMES[conn.replace(/-\d+$/, "")] ?? "Mighty Maple" },
      rev: 3,
      c: "web",
      ...extra,
    };
    const k = this.key(conn);
    if (k && !("key" in extra)) frame.key = k;
    for (const f of Object.keys(frame))
      if (frame[f] === undefined) delete frame[f];
    const check = ["t", "member", "role", "key", "v", "n", "seq", "rev"].filter(
      (f) => f in frame,
    );
    await this.send(conn, frame, {
      cause: opts.cause ?? "client",
      check: opts.check ?? check,
      note: opts.note,
    });
  }
  // the client's socket is lost (the network, the app in the background)
  async drop(conn) {
    this.frames.push({ conn, event: "drop" });
    this.socks.get(conn).close();
    this.socks.delete(conn);
    await this.quiet();
  }
  // the last frame `conn` was sent never reached it
  lose(conn, t) {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const f = this.frames[i];
      if (f.conn === conn && f.dir === "server->client" && f.frame?.t === t) {
        f.lost = true;
        return;
      }
    }
    throw new Error(`no ${t} to lose for ${conn}`);
  }
  async quiet() {
    // the pitch is quiet when no socket has had a frame or a close for 75 ms
    let last = -1;
    let still = 0;
    for (let i = 0; i < 200 && still < 3; i++) {
      await settle(25);
      let n = 0;
      for (const c of this.socks.values())
        n += c.inbox.length + (c.closed ? 1 : 0);
      still = n === last ? still + 1 : 0;
      last = n;
    }
    for (const conn of this.order) {
      const c = this.socks.get(conn);
      if (!c) continue;
      for (const frame of c.take()) {
        if (frame.t === "joined" && typeof frame.key === "string")
          if (!this.keys.has(frame.key))
            this.keys.set(frame.key, conn.replace(/-\d+$/, ""));
        this.frames.push({ conn, dir: "server->client", frame });
      }
      if (c.closed && !c.seenClose) {
        c.seenClose = true;
        this.frames.push({
          conn,
          dir: "server->client",
          close: { ...c.closed },
        });
      }
    }
  }
  closeAll() {
    for (const c of this.socks.values()) c.close();
  }
}

// What is random or a clock: each member's key becomes a placeholder of the same form,
// times one fixed instant, and a member's `joined` (unique, it orders the members) its
// rank after that instant.
function normalize(scenario, rec) {
  const keyName = new Map();
  for (const [k, conn] of rec.keys)
    keyName.set(k, `${conn}_key_`.padEnd(32, "0"));
  const joinedTimes = new Set();
  JSON.stringify(scenario.frames, (k, v) => {
    if (k === "joined" && typeof v === "number") joinedTimes.add(v);
    return v;
  });
  const rank = [...joinedTimes].sort((a, b) => a - b);
  const walk = (v, k) => {
    if (typeof v === "string") return keyName.get(v) ?? v;
    if (typeof v === "number") {
      if (k === "joined") return T0 + rank.indexOf(v) + 1;
      if (["ts", "at", "since"].includes(k)) return T0;
      return v;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === "object") {
      const out = {};
      for (const [kk, vv] of Object.entries(v)) out[kk] = walk(vv, kk);
      return out;
    }
    return v;
  };
  return { ...scenario, frames: walk(scenario.frames) };
}

const doc = (players) => ({
  started: true,
  match: {
    players: Object.fromEntries(
      Object.entries(players).map(([side, ids]) => [
        side,
        ids.map((id) => ({ id })),
      ]),
    ),
  },
});
const start = (n = 1, base = 0, players = { A: ["alice"], B: ["bob"] }) => ({
  t: "start",
  id: `go${n}`,
  base,
  doc: doc(
    Object.fromEntries(
      Object.entries(players).map(([s, cs]) => [s, cs.map(idOf)]),
    ),
  ),
  n,
  h: `h0-${n}`,
  snap: `snapshot-start-${n}`,
  meta: { engine: "3.2", setup: { seed: 1 } },
});
const act = (seq, id, n = 1) => ({
  t: "act",
  id,
  n,
  seq,
  a: { k: "throw", x: seq },
  h: `h-${n}-${seq}`,
  snap: `snapshot-${n}-${seq}`,
  c: "web",
});
const START_CHECK = ["t", "base", "doc", "n", "h", "snap", "meta"];
const ACT_CHECK = ["t", "id", "n", "seq", "a", "h", "snap"];

// Two players on a started match 1: alice hosts and plays A, bob plays B.
async function twoOnAMatch(r) {
  await r.join("alice");
  await r.join("bob");
  await r.send("alice", start(), { cause: "app", check: START_CHECK });
}

const SCENARIOS = [
  {
    name: "join-first-player",
    section: "3a, 5 join",
    summary:
      "The first player on a new pitch joins without a key: the pitch mints one, and the player is host.",
    you: "alice",
    expect: {
      joined: true,
      member: "kept",
      host: "alice-member-0001",
      s: 1,
      keyKept: true,
    },
    play: async (r) => {
      await r.join("alice");
    },
  },
  {
    name: "rejoin-with-key",
    section: "3a, 7",
    summary:
      "A player whose socket dropped joins again with its member id, its key and the lobby version it holds; the others see it away and back.",
    you: "bob",
    expect: {
      joined: true,
      member: "kept",
      host: "alice-member-0001",
      s: 4,
      keyKept: true,
    },
    play: async (r) => {
      await r.join("alice");
      await r.join("bob");
      await r.drop("bob");
      await r.join("bob");
    },
  },
  {
    name: "start-and-act",
    section: "5 start, 5 act",
    summary:
      "The host starts match 1; each player commits an action at the head plus one; each sees the other's as `act` and its own as `ok`.",
    you: "bob",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 5,
      head: { n: 1, seq: 2, h: "h-1-2" },
      outbox: [],
    },
    play: async (r) => {
      await twoOnAMatch(r);
      await r.send("bob", act(1, "bob-1"), { cause: "app", check: ACT_CHECK });
      await r.send("alice", act(2, "alice-2"), {
        cause: "app",
        check: ACT_CHECK,
      });
    },
  },
  {
    name: "act-resend-after-reconnect",
    section: "5 act, 7",
    summary:
      "A player's `ok` is lost with its socket; it joins again holding its own action (n 1, seq 1), is sent what it missed, and resends the action, answered `ok` with `dup: true`.",
    you: "bob",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 7,
      head: { n: 1, seq: 2, h: "h-1-2" },
      outbox: [],
    },
    play: async (r) => {
      await twoOnAMatch(r);
      await r.send("bob", act(1, "bob-1"), { cause: "app", check: ACT_CHECK });
      r.lose("bob", "ok");
      await r.drop("bob");
      await r.send("alice", act(2, "alice-2"), {
        cause: "app",
        check: ACT_CHECK,
      });
      await r.join("bob", { v: 1, n: 1, seq: 1 });
      await r.send("bob", act(1, "bob-1"), {
        cause: "client",
        check: ACT_CHECK,
        note: "every action not yet answered goes again, unchanged, after the join",
      });
    },
  },
  {
    name: "act-refused-seq-then-resync",
    section: "5 act, 5 resync, 7a",
    summary:
      "Two players act at the same seq; the second is refused `seq` with the head, goes back to the head and resyncs: `state` with the whole match, then its log.",
    you: "bob",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 4,
      head: { n: 1, seq: 1, h: "h-1-1" },
      outbox: [],
      refused: { id: "bob-1", why: "seq" },
      resyncs: 1,
      log: { n: 1, acts: 1, hosts: ["alice-member-0001"] },
    },
    play: async (r) => {
      await twoOnAMatch(r);
      await r.send("alice", act(1, "alice-1"), {
        cause: "app",
        check: ACT_CHECK,
      });
      await r.send("bob", act(1, "bob-1"), {
        cause: "app",
        check: ACT_CHECK,
        note: "sent before this client applied alice's action",
      });
      await r.send(
        "bob",
        { t: "resync" },
        {
          cause: "game",
          check: ["t"],
          note: "any refusal: back to the head, then resync",
        },
      );
    },
  },
  {
    name: "resync-on-gap",
    section: "2, 5 resync, 7a",
    summary:
      "A stamped frame is lost; the next one jumps `s`, so the client takes nothing more and sends `resync`, answered `state` with the whole match and its log.",
    you: "bob",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 5,
      head: { n: 1, seq: 2, h: "h-1-2" },
      resyncs: 1,
      log: { n: 1, acts: 2, hosts: ["alice-member-0001"] },
    },
    play: async (r) => {
      await twoOnAMatch(r);
      await r.send("alice", act(1, "alice-1"), {
        cause: "app",
        check: ACT_CHECK,
      });
      r.lose("bob", "act");
      await r.send("alice", act(2, "alice-2"), {
        cause: "app",
        check: ACT_CHECK,
      });
      await r.send(
        "bob",
        { t: "resync" },
        { cause: "client", check: ["t"], note: "`s` jumped from 3 to 5" },
      );
    },
  },
  {
    name: "refused-update",
    section: "3a Revision 1 is gone, 12 item 12",
    summary:
      "A join that does not say `rev` 2 or more is refused `update` with the revision needed; the client ends and does not reconnect.",
    you: "alice",
    expect: { joined: false, final: "update", reconnects: false },
    play: async (r) => {
      await r.join(
        "alice",
        { rev: undefined },
        { note: "a build from before revision 2" },
      );
    },
  },
  {
    name: "refused-bad-key",
    section: "3a, 12 item 4",
    summary:
      "A client kept a member id whose key the pitch does not take: refused `bad-key`; once, it takes a new member id and joins again on the same socket, with no key.",
    you: "bob",
    expect: { joined: true, member: "new", host: "alice-member-0001", s: 2 },
    play: async (r) => {
      await r.join("alice");
      await r.join(
        "bob",
        { member: "alice-member-0001", key: "stale_key_".padEnd(32, "0") },
        { note: "the identity this device kept for the pitch" },
      );
      await r.join(
        "bob",
        {},
        {
          check: ["t", "role", "rev"],
          note: "a new member id of the client's own, never the refused one, and no key",
        },
      );
    },
  },
  {
    name: "refused-not-host",
    section: "3a The pitch's rules, 5 set",
    summary:
      "While a match runs, a lobby write from a player who is not host is refused `not-host`; the write did not land, and nothing is relayed.",
    you: "bob",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 3,
      write: { landed: false, error: "not-host" },
    },
    play: async (r) => {
      await twoOnAMatch(r);
      await r.send(
        "bob",
        { t: "set", id: "w1", base: 1, doc: { started: true, teamNames: {} } },
        { cause: "app", check: ["t", "base"] },
      );
    },
  },
  {
    name: "refused-sender",
    section: "5 act",
    summary:
      'A player on the pitch who plays no side of the running match, and is not host, acts: refused `why: "sender"`, taken as any refusal.',
    you: "carol",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 4,
      outbox: [],
      refused: { id: "carol-1", why: "sender" },
    },
    play: async (r) => {
      await twoOnAMatch(r);
      await r.join("carol");
      await r.send("carol", act(1, "carol-1"), {
        cause: "app",
        check: ACT_CHECK,
      });
    },
  },
  {
    name: "kicked",
    section: "5 kick, 12 item 5",
    summary:
      'The host takes bob off: bob is told `replaced` with `why: "kicked"` and closed 4001 `kicked`; the others get `left` with `kicked: true`; bob\'s join again, with its key, is refused the same way.',
    you: "bob",
    expect: {
      joined: false,
      final: "replaced",
      why: "kicked",
      reconnects: false,
    },
    play: async (r) => {
      await r.join("alice");
      await r.join("bob");
      await r.send(
        "alice",
        { t: "kick", member: "bob-member-0001" },
        { cause: "app", check: ["t", "member"] },
      );
      await r.join(
        "bob-2",
        {},
        { note: "what a client that did reconnect would meet" },
      );
    },
  },
  {
    name: "replaced",
    section: "3",
    summary:
      "The same member joins on a second connection with its key: the first is told `replaced` and closed 4001; it ends and does not reconnect.",
    you: "bob",
    expect: { joined: false, final: "replaced", reconnects: false },
    play: async (r) => {
      await r.join("alice");
      await r.join("bob");
      await r.join("bob-2", {}, { note: "the same member opened elsewhere" });
    },
  },
  {
    name: "refused-set-rate",
    section: "5 set, 9",
    summary:
      'Lobby writes past the rate (4 a second, a burst of 12) are refused `error rate` with `re: "set"` and the write\'s id: a write that did not land.',
    you: "alice",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 13,
      write: { landed: false, error: "rate" },
    },
    play: async (r) => {
      await r.join("alice");
      // the pitch's clock stands still, so the rate gives nothing back while a slow
      // machine is still sending the burst of 12
      const now = Date.now();
      await runInDurableObject(
        env.PITCH.get(env.PITCH.idFromName(r.code)),
        (inst) => {
          inst.clock = () => now;
        },
      );
      // each write as soon as the last is answered, as a client that waits for its
      // answers does
      const sock = r.socks.get("alice");
      for (let i = 0; i < 13; i++) {
        const frame = {
          t: "set",
          id: `w${i + 1}`,
          base: i,
          doc: { teams: {}, round: i + 1 },
        };
        r.frames.push({
          conn: "alice",
          dir: "client->server",
          cause: "app",
          check: ["t", "base", "doc"],
          frame,
        });
        sock.send(frame);
        const answer = await sock.next((f) => f.id === frame.id);
        r.frames.push({ conn: "alice", dir: "server->client", frame: answer });
      }
      await r.quiet();
    },
  },
  {
    name: "observer-no-pitch",
    section: "3a Who may watch, 12 item 11",
    summary:
      'An observer at a code nobody has used is refused `no-pitch`; the client ends and shows "No game here".',
    you: "olga",
    expect: { joined: false, final: "no-pitch", reconnects: false },
    play: async (r) => {
      await r.join("olga", { role: "observer", member: "olga-watcher-0001" });
    },
  },
  {
    name: "throw-locked",
    section: "5 me",
    summary:
      "While a match runs, a seated player's `me` that changes `throw` keeps the seat's level (here Easy, from the match header): the rest of the `me` is merged, and everyone, the sender too, gets `member` with what is kept. Never an error. A player with no seat in the match changes it as before.",
    you: "alice",
    expect: {
      joined: true,
      host: "alice-member-0001",
      s: 6,
      throw: { asked: "hard", kept: "easy" },
    },
    play: async (r) => {
      await r.join("alice", { me: { name: NAMES.alice, throw: "easy" } });
      await r.join("bob");
      await r.send(
        "alice",
        {
          ...start(),
          doc: {
            started: true,
            match: {
              players: {
                A: [{ id: idOf("alice"), throw: "easy" }],
                B: [{ id: idOf("bob") }],
              },
            },
          },
        },
        { cause: "app", check: START_CHECK },
      );
      await r.send(
        "alice",
        { t: "me", me: { throw: "hard", ready: true } },
        { cause: "app", check: ["t", "me"] },
      );
      await r.join("carol");
      await r.send(
        "carol",
        { t: "me", me: { throw: "hard" } },
        { cause: "app", check: ["t", "me"] },
      );
    },
  },
];

describe("pitch protocol conformance fixtures", () => {
  SCENARIOS.forEach((sc, i) => {
    it(sc.name, async () => {
      const r = new Recorder(codeFor(i));
      try {
        await sc.play(r);
      } finally {
        r.closeAll();
      }
      const scenario = normalize(
        {
          name: sc.name,
          section: sc.section,
          summary: sc.summary,
          pitch: r.code,
          you: sc.you,
          expect: sc.expect,
          frames: r.frames,
        },
        r,
      );
      await expect(
        `${JSON.stringify(scenario, null, 2)}\n`,
      ).toMatchFileSnapshot(`../conformance/${sc.name}.json`);
    });
  });
});
