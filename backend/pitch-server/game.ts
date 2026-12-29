// The match a pitch plays itself (docs/SERVER-GAMES.md): the engine on the server, one
// session a match, which checks and plays every person's action and throws for the
// computers. The core (core.ts) decides who may send what and when, and keeps the log; this
// says what the engine makes of it. No network, no timers and no storage: `now` is passed in.
//
// The engine itself is handed in through the pitch's options (`games`), so that the core
// stays pure and its tests can play with any: the Worker's is src/engine.ts.

import { isRace } from "./variants.ts";
import type { Fields, GameAction, Hash } from "./types.ts";

// An engine with one session in it.
export type Engine = {
  call(method: string, arg?: unknown): any;
  close(): void;
  // another pitch was given it (engines.ts)
  readonly lost?: boolean;
};
export type Games = {
  // whether the server has the engine a match names (its `meta.engine`)
  carries(engine: unknown): boolean;
  open(engine: string): Engine;
};

// The first engine that can play a match on a server.
const SERVED_FROM = [4, 2];
export const majorMinor = (v: unknown) =>
  typeof v === "string" ? (/^\d+\.\d+/.exec(v)?.[0] ?? null) : null;
export function servable(engine: unknown) {
  const mm = majorMinor(engine)?.split(".").map(Number);
  if (!mm) return false;
  return (
    mm[0] > SERVED_FROM[0] ||
    (mm[0] === SERVED_FROM[0] && mm[1] >= SERVED_FROM[1])
  );
}

// How long a computer takes, ms: the pitch rests after a throw, then it thinks and swings
// (the web's src/game/pacing.ts `restAfterThrow`, and its `cpuThink` and `cpuSwingTime`).
export const PACE = Object.freeze({ rest: 800, think: 900, swing: 600 });
// The throw to go both sides swing at once (PROTOCOL.md section 5c), ms: before the first
// count, for people to see what it is; and from the swings' start to the last moment a
// baton is waited for (the slowest swing takes about 5 s, and it has to get here).
export const TOGO = Object.freeze({ first: 2000, late: 8000 });
// What a computer does that is no throw (it raises kubbs, or makes a mode's choice).
const CHOICE_MS = 700;
// A race's GO is this long after its start, ms (the engine's modes/speed/mode.lua).
const RACE_COUNTDOWN = 3000;
// Kubb 99 once every person is out: the computers' rest is played ahead of its time, so
// that nobody waits minutes for it (PROTOCOL.md section 5c, "Only bots left"). ms: before
// it begins, for the last person's end to be seen, and between one lot of actions and the
// next. `ahead` is past the end of any race.
export const RUSH = Object.freeze({
  after: 3000,
  every: 250,
  ahead: 3_600_000,
});

// An id no member has (a member's has eight characters or more): in a race nobody but a
// lane's own person throws in it, the host too.
const NOBODY = "-";

export type Played = {
  a: GameAction;
  // a race's: the lane it is in, and that lane after it, for the apps alone
  lane?: string;
  told?: Fields;
};
export type Answer = {
  ok: boolean;
  why?: string;
  refused?: string;
  acts: Played[];
  // a refusal in a race: the lane as it stands, for its sender alone
  lane?: string;
  state?: string;
};
export type Position = { h: Hash; snap: string };

const told = (x: Fields): Played => {
  const { a, lane, ...rest } = x;
  return lane === undefined ? { a } : { a, lane, told: rest };
};

export class Game {
  readonly race: boolean;
  over = false;
  // when the server next has something to do by itself, ms on its clock, or null
  due: number | null = null;
  // how long what was last done takes to be seen, ms
  flight = 0;
  private readonly engine: Engine;
  private readonly go: number;
  // only computers are left in it, and their rest is played at once
  private rush = false;

  // `snap`: the start, or the head it goes on from (a pitch that slept). `at`: when the
  // match started. `due`: what was due when it was last kept.
  constructor(
    engine: Engine,
    {
      snap,
      at,
      due = null,
      now,
      first = false,
    }: {
      snap: string;
      at: number;
      due?: number | null;
      now: number;
      first?: boolean;
    },
  ) {
    this.engine = engine;
    // only what the engine itself makes of a match's options starts one
    if (first && engine.call("checkStart", { start: snap })?.ok !== true)
      throw new BadStart("not a match's start");
    engine.call("restore", { snap });
    const { variant } = JSON.parse(snap).opts ?? {};
    this.race = isRace(variant);
    const need = engine.call("need");
    this.go =
      at + (this.race ? (need.variant?.countdown ?? RACE_COUNTDOWN) : 0);
    this.over = need.kind === "over";
    if (this.race) {
      engine.call("setControl", { server: true });
      this.rush = this.onlyComputers();
      this.due = this.over ? null : now;
    } else {
      engine.call("setControl", { sides: [], cpu: true });
      this.due = this.computers() ? (due ?? now + this.wait(0)) : null;
    }
  }

  get lost() {
    return this.engine.lost === true;
  }

  // The match as it stands, for whoever joins, and to be kept.
  position(): Position {
    const { hash, snap } = this.engine.call("snapshotWithHash");
    return { h: hash, snap };
  }

  need(): Fields {
    return this.engine.call("need");
  }

  private computers() {
    const need = this.need();
    return need?.cpu === true && need.kind !== "over" && need.kind !== "togo";
  }

  // The throw to go both sides swing at once, while it is on: its round, whose baton is
  // still to come, and how long to count.
  togo() {
    const need = this.need();
    if (need?.kind !== "togo" || !need.together) return null;
    return {
      round: need.round as number,
      owe: need.owe as string[],
      count: need.together.count as number,
    };
  }

  // A baton to go taken before the pitch slept, played again.
  again(a: GameAction) {
    if (this.engine.call("apply", a).ok === false)
      throw new Error("a held baton to go was not taken again");
  }

  // Back to `snap`, with `acts` played on it: these came out before the batons in hand.
  rewind(snap: string, acts: GameAction[]) {
    this.engine.call("restore", { snap });
    this.engine.call("setControl", { sides: [], cpu: true });
    for (const a of acts)
      if (this.engine.call("apply", a).ok === false)
        throw new Error("what was played was not taken again");
  }

  // Nobody swung for `side` in time: `host` is who the log says it came from.
  miss(side: string, round: number, host: string, now: number): GameAction {
    const a = { type: "togoMiss", side, round };
    const r = this.act({ a, from: host, host, players: undefined, now });
    if (!r.ok) throw new Error(`togoMiss: ${r.why}`);
    return a;
  }

  private wait(seconds: unknown) {
    const kind = this.need()?.kind;
    const flight = typeof seconds === "number" ? seconds * 1000 : 0;
    return Math.ceil(
      flight +
        PACE.rest +
        (kind === "throw" ? PACE.think + PACE.swing : CHOICE_MS),
    );
  }

  // After an action in a match of turns: is it over, and when does the computer go?
  private moved(now: number, seconds: unknown) {
    this.over = this.need()?.kind === "over";
    this.flight = typeof seconds === "number" ? Math.ceil(seconds * 1000) : 0;
    this.due = !this.over && this.computers() ? now + this.wait(seconds) : null;
  }

  // Every person of a Kubb 99 is out, and computers play on. (King Race's photo finish says
  // so too, and has its own time.)
  private onlyComputers() {
    const view = this.engine.call("need").variant;
    return view?.computersOnly === true && Boolean(view.many);
  }

  private raced(out: Fields, now: number, more: Fields = {}): Answer {
    this.over = out.over === true;
    // (the view is the whole race's: asked for only when a lane may have just gone out)
    const began =
      !this.over &&
      !this.rush &&
      (out.acts ?? []).some((x: Fields) => /"out":/.test(x.state ?? "")) &&
      this.onlyComputers();
    this.rush ||= began;
    this.due =
      this.over || typeof out.next !== "number"
        ? null
        : this.rush
          ? now + (began ? RUSH.after : RUSH.every)
          : Math.ceil(this.go + out.next);
    return {
      ok: out.ok !== false,
      acts: (out.acts ?? []).map(told),
      ...(out.why ? { why: out.why } : {}),
      ...(out.refused ? { refused: out.refused } : {}),
      ...more,
    };
  }

  // A person's action, from member `from`. `hosts`: who may throw for someone who has gone.
  act({
    a,
    from,
    host,
    players,
    now,
  }: {
    a: GameAction;
    from: string;
    host: string | null;
    players: unknown;
    now: number;
  }): Answer {
    if (this.race) {
      // Nothing but giving up is taken in the count before GO (PROTOCOL.md section 5b). The
      // engine would stamp the throw as of GO, and one after another ahead of the clock. Asked
      // of a throw with no aim, which it never takes, it says how the lane stands.
      const early = now < this.go && a.type !== "resign";
      const out = this.engine.call("serveAct", {
        a: early ? { type: a.type, lane: a.lane } : a,
        from,
        ctx: { host: NOBODY },
        // (given up in the count before GO: as of GO, the first time a race has)
        now: a.type === "resign" ? Math.max(0, now - this.go) : now - this.go,
      });
      if (early && !out.ok && out.refused !== "sender") out.why = "before GO";
      return this.raced(
        out,
        now,
        out.ok ? {} : { lane: out.lane, state: out.state },
      );
    }
    if (a.type !== "resign" && this.computers())
      return {
        ok: false,
        refused: "computer",
        why: "the server throws for the computer",
        acts: [],
      };
    const r = this.engine.call("applyFrom", {
      a,
      from,
      ctx: { host: host ?? NOBODY, players: players ?? undefined },
      check: true,
      recording: false,
    });
    if (r.ok === false)
      return { ok: false, refused: r.refused, why: r.why, acts: [] };
    this.moved(now, r.seconds);
    return { ok: true, acts: [{ a }] };
  }

  // What is due by itself: the computer's next throw, or all a race has had happen in it.
  serve(now: number): Played[] {
    if (this.over || this.due === null || now < this.due) return [];
    if (this.race) {
      const at = this.rush ? RUSH.ahead : now - this.go;
      return this.raced(this.engine.call("serve", { now: at }), now).acts;
    }
    const { steps } = this.engine.call("cpuPlay", {
      most: 1,
      recordings: false,
    });
    this.moved(now, steps?.[0]?.seconds);
    return (steps ?? []).map((s: Fields) => ({ a: s.a }));
  }

  // The person of a race's lane has been away too long: they are out.
  gone(lane: string, now: number): Played[] {
    const out = this.engine.call("serveGone", { lane, now: now - this.go });
    return this.raced(out, now).acts;
  }

  close() {
    this.engine.close();
  }
}

export class BadStart extends Error {}
