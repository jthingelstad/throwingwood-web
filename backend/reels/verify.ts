// The reel function's check of a finished pitch match before its result is shown (backend/api
// API.md "Verified results"). The api function asks with the match's kept replay, its
// final snapshot as `snap` (the replay item as `replay?pitch=` serves it), and waits;
// this plays the match again on the engine it was played on and answers. It reads and
// writes nothing: the api function keeps the verdict.
//
//   verifyMatch({ replay, carried, engines })    replay: the kept replay's JSON text
//   verifyMatch({ replay, sources, engine, engines })    (one engine: a set of one) ->
//     { ok: true, engine }
//     { ok: false, why, step }   why: "engine" (not one this function carries) or
//                "does-not-replay"; step names the check that failed, for the log
//
// What it holds the match to, on its own engine (the engine's docs/SESSION.md "What a
// server can prove", the same checks a share gets, and the hashes a live client holds
// each action to):
//
//   start    the replay's setup (newMatch's own options), or a start snapshot that is
//            exactly what newMatch makes of its options (checkStart)
//   replay   every action in the log taken in order (none refused), the hash after each
//            the one the log carries (and the start's, `h0`), each of the computer's
//            throws the one the engine makes again from the snapshot before it
//            (checkCpu), each person's throw one the dial could make (checkThrows),
//            every name one the engine allows (names: "check"), and the match over at
//            its last action
//   sender   every action sent by whoever the engine says may (senders.ts), where the
//            log says who sent it
//   snap     the final snapshot the pitch kept (what a link shows: the winner, the
//            turn, how, where the pieces lie) exactly the engine's own after the last
//            action (a long match's wire form is expanded first)
//   computer the side the replay says the computer played, and its level, the setup's
//            own (what a link's "against the computer (club)" reads)
//   options  not ended by a turn limit among its options (endedAtLimit)
//
// What it cannot prove is in the engine's docs: that a person made the throws, among
// others. It logs nothing itself: the caller logs the step and the engine, never a name.
import type { Sides } from "../../src/engine/answers.ts";
import { Engine } from "../../src/engine/index.ts";
import { useRoomEngine } from "../../src/net/lobby.ts";
import { matchInfo } from "../api/push.ts";
import { carriedLookup } from "./carried.ts";
import { variantOf } from "./cuts.ts";
import { byIn, holdSenders } from "./senders.ts";
import { majorMinor } from "./tag.ts";

const no = (why: string, step: string) => ({ ok: false, why, step });

// Whether a match's options may end it at a turn (`maxTurns`: past it the side then throwing
// resigns). A safety net for a match nobody plays, Kubb's alone: no game of a mode has one.
export const hasTurnLimit = (opts: Record<string, any>) =>
  opts?.maxTurns != null;

// Whether that limit is what ended the match of a last snapshot: nobody won it, whatever it
// says. (A match that only carries the option is an ordinary one: some of the tools' do.)
export function endedAtLimit(snap: string) {
  const { opts, save } = JSON.parse(snap) ?? {};
  const { how, turn } = save?.game ?? {};
  return hasTurnLimit(opts) && how === "resigned" && turn > opts.maxTurns;
}

// The options a replay's match is played with: its start's, or its setup.
function optionsOf(r: Record<string, any>) {
  try {
    return typeof r.start === "string" ? JSON.parse(r.start)?.opts : r.setup;
  } catch {
    return null; // checkStart says so
  }
}

// The most a throw's message may come after the throw, ms, in a race that is still counted
// (the engine's own lower bound for what a slow line had heard, races.md `lag`)
const LATE_MS = 20_000;
// What the engine itself takes as prompt, ms (race.ALLOWANCE)
const PROMPT_MS = 2000;

export async function verifyMatch({
  replay,
  facts = null,
  started = null,
  // a game mode's match from one device: its start and actions alone (verifyMode)
  home = false,
  carried,
  sources,
  engine,
  engines = [],
}: {
  replay?: any;
  facts?: any;
  started?: any;
  home?: boolean;
  carried?: any;
  sources?: any;
  engine?: any;
  engines?: any[];
}) {
  let r: any = null;
  try {
    r = typeof replay === "string" ? JSON.parse(replay) : replay;
  } catch {
    r = null;
  }
  if (
    !r ||
    typeof r !== "object" ||
    !Array.isArray(r.log) ||
    (home ? typeof r.start !== "string" : typeof r.snap !== "string") ||
    (typeof r.start !== "string" && (!r.setup || typeof r.setup !== "object"))
  )
    return no("does-not-replay", "shape");
  const played = majorMinor(r.engine);
  const own = played
    ? carriedLookup({ carried, engine, sources })(played)
    : null;
  const variant = variantOf(r, home);
  if (home && !variant) return no("does-not-replay", "variant");
  if (variant && hasTurnLimit(optionsOf(r)))
    return no("does-not-replay", "options");
  if (
    !own ||
    majorMinor(own.engine) !== played ||
    (!variant && !engines.includes(played))
  )
    return no("engine", "engine");
  if (variant) return verifyMode(r, own, variant, { started, home });
  let e: any = null;
  try {
    e = await Engine.create({ sources: own.sources });
    useRoomEngine(e);
    // a replay from a snapshot (not its setup) starts only from a match's first one,
    // exactly what newMatch makes of its own options: the snapshot comes from the
    // device, and a made-up position would end where its maker liked (Codex on web
    // PR #298)
    let setup = r.setup ?? null;
    if (typeof r.start === "string") {
      let start: any = null;
      try {
        start = e.call("checkStart", { start: r.start });
        setup = JSON.parse(r.start)?.opts ?? null;
      } catch {
        start = null;
      }
      if (start?.ok !== true || !setup || typeof setup !== "object")
        return no("does-not-replay", "start");
    }
    if (endedAtLimit(r.snap)) return no("does-not-replay", "options");
    // the computer as the link reads it (the replay's `cpu` and the level in its
    // `setup`, from the start's meta) is the one the match plays: its setup, or the
    // options of the start it plays from (Codex on web PR #298); what the replay does
    // not say, the link does not show
    const said = matchInfo(r);
    const plays = matchInfo({ setup, cpu: setup.cpu ?? null });
    if (
      (said.cpu !== null && said.cpu !== plays.cpu) ||
      (said.level !== null && said.level !== plays.level)
    )
      return no("does-not-replay", "computer-side");
    let notTheirs;
    try {
      const input = {
        ...(typeof r.start === "string"
          ? { start: r.start }
          : { setup: r.setup }),
        h0: r.h0 ?? undefined,
        log: r.log.map((x: Record<string, any>) => ({
          a: x?.a,
          h: x?.h ?? undefined,
          ...byIn(x),
        })),
        snap: r.snap,
        players: r.players ?? undefined,
        names: "check",
        checkCpu: true,
        checkThrows: true,
      };
      notTheirs = holdSenders(e, input.log);
      if (facts && e.has("verifiedFacts")) {
        const out = e.call("badges.verify", {
          ...input,
          date: facts.date,
          where: "pitch",
          series: facts.series,
        });
        if (out?.ok === true && notTheirs())
          return no("does-not-replay", "sender");
        return out?.ok === true
          ? { ok: true, engine: e.version ?? null, facts: out }
          : no("does-not-replay", out?.step ?? "load");
      }
      e.call("replayLoad", input);
    } catch {
      // a name the engine does not allow, or a log it cannot read
      return no("does-not-replay", "load");
    }
    const info = e.call("replayFinish");
    if (info.refusedAt != null) return no("does-not-replay", "refused");
    if (info.forged) return no("does-not-replay", "computer");
    if (info.outOfBounds) return no("does-not-replay", "bounds");
    if (info.differs) return no("does-not-replay", "hash");
    if (!info.over) return no("does-not-replay", "not-over");
    if (notTheirs()) return no("does-not-replay", "sender");
    const mine = e.snapshot();
    let theirs = r.snap;
    if (theirs !== mine && e.has("snapshotTransfer"))
      theirs = e.call("snapshotExpand", { snap: theirs })?.snap;
    if (theirs !== mine) return no("does-not-replay", "snap");
    return { ok: true, engine: e.version ?? null };
  } catch {
    // anything the engine refuses outright (an assert)
    return no("does-not-replay", "engine-error");
  } finally {
    try {
      e?.lua.global.close();
    } catch {
      // closed already
    }
  }
}

// Why the engine's `modes` do not play revision `rev` of mode `id`, or null when they do:
// "old", the rules have changed since the match was played and it can never be checked, or
// "engine", they are not here (a newer revision may be, once the function has its engine).
// A game of a mode of several (`game`) may count its rules by a number of its own (`rules`,
// kept in the match's options; the first wrote none), held the same way.
export function revStep(
  modes: Record<string, any>[],
  id: string,
  rev: number,
  { game, rules }: Record<string, any> = {},
) {
  const at = (n: number) => Number.isSafeInteger(n) && n >= 1;
  const mine = modes.filter((m: Record<string, any>) => m.id === id);
  if (!mine.some((m: Record<string, any>) => m.rev === rev))
    return at(rev) && mine.some((m: Record<string, any>) => m.rev > rev)
      ? "old"
      : "engine";
  const games = mine.find((m: Record<string, any>) => m.rev === rev)!.games;
  if (!games || game === undefined) return null;
  const now = games.find((g: Record<string, any>) => g.id === game);
  if (!now) return "engine";
  const was = rules ?? 1;
  if (now.rules === undefined || now.rules === was) return null;
  return at(was) && was < now.rules ? "old" : "engine";
}

// The lanes of a race on a pitch with a throw that came later than the engine takes as
// proven: its times are its device's own word. "stamps" when one came later than LATE_MS
// and the race does not stand, null when the engine has not said (no stamp, or an engine
// that says nothing). `out`: the engine's facts, with its `late` (people's lanes).
export function lateSeats(log: any[], started: any, out: Record<string, any>) {
  const stamped =
    Number.isFinite(started) &&
    log.every((x: Record<string, any>) => Number.isFinite(x?.ts));
  if (!stamped || !out.late) return null;
  const lanes = Object.entries<any>(out.late).map(
    ([lane, x]) => [lane, lateThrows(log, lane, x)] as const,
  );
  if (lanes.some(([, x]) => x.most > LATE_MS)) return "stamps";
  return lanes.filter(([, x]) => x.over).map(([lane]) => lane);
}

// How late a lane's actions came, its `leave` apart: whoever was away too long is put out
// at their own clock when they last acted, 30 s before the host may say so or more
// (PROTOCOL.md section 5b, "Away in a race"). Going out sooner gains nobody anything.
// `x.most` is the engine's, from the race's GO, and the lane's latest action's.
function lateThrows(log: any[], lane: string, x: Record<string, any>) {
  const timed = log.filter(
    (e: any) => e.a?.lane === lane && Number.isFinite(e.a.t),
  );
  const rest = timed.filter((e: any) => e.a.act !== "leave");
  if (rest.length === timed.length) return { most: x.most, over: x.over > 0 };
  const latest = (list: any[]) =>
    Math.max(...list.map((e: any) => e.ts - e.a.t));
  const most = rest.length ? x.most - (latest(timed) - latest(rest)) : 0;
  return { most, over: most > PROMPT_MS };
}

// A race is closed only once every computer lane is done: each throw of the computer's that
// was due by the time the race was decided is in the log before the `close`. The engine
// plays the race up to it and says what it would still throw by then; a throw due later,
// or a lane's `mark` alone, is not waited for.
function closedInTime(e: Engine, r: Record<string, any>) {
  const at = r.log.findIndex((x: Record<string, any>) => x?.a?.act === "close");
  if (at < 0) return true;
  if (typeof r.start === "string") e.restore(r.start);
  else e.call("new", { mode: "match", ...r.setup });
  for (const x of r.log.slice(0, at)) e.call("apply", x.a);
  return closedOnTime(e);
}

// The same, asked of the race an engine holds just before its `close`.
export function closedOnTime(e: any) {
  const { decided } = JSON.parse(e.snapshot()).race ?? {};
  if (!Number.isFinite(decided)) return false;
  e.call("setControl", { cpu: true });
  const { steps } = e.call("cpuPlay", { now: decided });
  return !steps.some((x: Record<string, any>) => x.a.type === "throw");
}

// Why a match from Home that played again has no verdict or is refused for its seats
// ({ why, step }), or null: only a person resigns, and of more than two seats the engine
// has to say which the computer played.
export function homeProblem(facts: Sides<Record<string, any>>) {
  const seats = Object.entries(facts);
  // of more than two seats the computers' have met the computer too: no verdict until
  // the engine says which it played
  if (seats.length > 2 && !saysCpu(seats))
    return { why: "engine", step: "seats" };
  if (seats.some(([side, s]) => s.resigned && botPlays(seats, side)))
    return { why: "does-not-replay", step: "computer" };
  return null;
}

// Whether the engine says which seats the computer played (`cpu` in their facts).
const saysCpu = (seats: any[][]) => seats.some(([, s]) => s.cpu === true);

// Whether the computer plays `side`: as the engine says, or, of two seats, when the other's
// facts name it as their opponent.
const botPlays = (seats: any[][], side: string) =>
  saysCpu(seats)
    ? seats.some(([x, s]) => x === side && s.cpu === true)
    : seats.some(([x]) => x !== side) &&
      seats.every(([x, s]) => x === side || Boolean(s.vsBot));

// A game mode's match (backend/api/API.md "Modes"), held to all of the above by the
// engine's own modeFacts, which gives each side's seat facts too:
//   { ok: true, engine, mode: { variant, engine, rev, seats: { A, B } } }
// The modes' engine is in no list of Kubb's (`engines`). A mode, or a revision of it, that
// the engine carried does not play is "engine": no verdict on the match (`step: "old"` when
// its rules have changed since, so there never will be one). Nor on a race the
// engine has not held to the pitch server's stamps (each action's `ts`, the start's
// `started`), which the api hands over: it says `stamped` when it has.
//
// `home`: a match against the computer kept by the device it was played on
// (backend/api/API.md "Modes", "Games from Home"). Its last snapshot is not asked for: the
// result is what the engine makes of the start and the actions, held to the same rules. A
// race's times have only the device's own clock behind them, and its facts say so
// (`ownClock`): it is paid, and its times count for nothing anybody else sees. So do those
// of a racer on a pitch whose throws came late, and of everyone in a race too close to call
// (the engine's `tooClose`).
async function verifyMode(
  r: Record<string, any>,
  own: Record<string, any>,
  variant: { id: string; rev: number },
  { started, home }: { started?: any; home?: any },
) {
  let e: any = null;
  try {
    e = await Engine.create({ sources: own.sources });
    const plays = e.has("modes") ? (e.call("modes").modes ?? []) : [];
    const missing = revStep(plays, variant.id, variant.rev, variant);
    if (missing) return no("engine", missing);
    const log = r.log.map((x: Record<string, any>, i: number) => ({
      a: x?.a,
      // from Home only the end has to be the device's own: actions made in one frame (a
      // page that was stalled) may all carry the last one's hash
      h: home && i < r.log.length - 1 ? undefined : (x?.h ?? undefined),
      ts: x?.ts ?? undefined,
      ...(home ? {} : byIn(x)),
    }));
    const engine = e.version ?? own.engine;
    const facts = (out: Record<string, any>) => ({
      ok: true,
      engine,
      mode: { variant: out.variant, engine, rev: out.rev, seats: out.seats },
    });
    if (home) {
      if (e.call("checkStart", { start: r.start })?.ok !== true)
        return no("does-not-replay", "start");
      const out = e.call("modeFacts", {
        start: r.start,
        log,
        oneDevice: true,
        names: "check",
        checkCpu: true,
        checkThrows: true,
      });
      if (out?.ok !== true) return no("does-not-replay", "home");
      const problem = homeProblem(out.seats);
      if (problem) return no(problem.why, problem.step);
      if (!closedInTime(e, r)) return no("does-not-replay", "close");
      if (JSON.parse(r.start).race)
        for (const seat of Object.values(out.seats)) seat.ownClock = true;
      return facts(out);
    }
    const notTheirs = holdSenders(e, log);
    const out = e.call("modeFacts", {
      ...(typeof r.start === "string"
        ? { start: r.start }
        : { setup: r.setup }),
      h0: r.h0 ?? undefined,
      log,
      started: started ?? undefined,
      snap: r.snap,
      players: r.players ?? undefined,
      verify: true,
      lateness: true,
    });
    if (out?.ok !== true) return no("does-not-replay", out?.step ?? "load");
    if (notTheirs()) return no("does-not-replay", "sender");
    // a race's actions carry times its players' devices wrote: no verdict until the engine
    // says it held them to the pitch's stamps
    if (JSON.parse(r.snap).race) {
      const late = lateSeats(log, started, out);
      if (!late) return no("engine", "stamps");
      if (late === "stamps") return no("does-not-replay", "stamps");
      // too close to call (the engine's `tooClose`): none of its times is a best
      const own = out.tooClose ? Object.keys(out.seats) : late;
      for (const lane of own) out.seats[lane].ownClock = true;
    }
    if (!closedInTime(e, r)) return no("does-not-replay", "close");
    return facts(out);
  } catch {
    return no("does-not-replay", "engine-error");
  } finally {
    try {
      e?.lua.global.close();
    } catch {
      // closed already
    }
  }
}
