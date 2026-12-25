// One section of a finished game, played and checked (backend/api/API.md "Checked in
// sections", docs/CHECKS.md). Nearly all of a check is the physics of the throws, one after
// the other. A game that comes with its positions, the engine's own snapshots every few
// throws, is cut at them (cuts.ts), and every section is played at the same time:
//
//   the first starts as the whole check does (a setup, or a start `checkStart` vouches for),
//   every other from a position, and
//   each has to end on exactly, byte for byte, the position the next begins from.
//
// So by the time all have passed, every position is one the engine reached itself from the
// game's own start, and the game is proved as if it had been played in one go. A changed
// position breaks the section that ends on it, whatever it says and whatever it hashes to.
// The cuts and the sections are made by the api from the one log, so there is none to leave
// out, repeat or put in another order.
//
//   checkSection({ section, carried, engines })   -> { ok: true, engine, ... } or
//                                { ok: false, why, step }
import { Engine } from "../../src/engine/index.ts";
import { useRoomEngine } from "../../src/net/lobby.ts";
import { matchInfo } from "../api/push.ts";
import { carriedLookup } from "./carried.ts";
import { byIn, holdSenders } from "./senders.ts";
import { majorMinor } from "./tag.ts";
import {
  closedOnTime,
  endedAtLimit,
  hasTurnLimit,
  homeProblem,
  revStep,
} from "./verify.ts";

const no = (why: string, step: string) => ({ ok: false, why, step });

// What a section's replay did, as the whole check says it, or null when all of it held.
function stepOf(info: Record<string, any>, last: boolean) {
  if (info.refusedAt != null) return "refused";
  if (info.forged) return "computer";
  if (info.outOfBounds) return "bounds";
  if (info.differs) return "hash";
  if (last && !info.over) return "not-over";
  return null;
}

export async function checkSection({
  section: s,
  carried,
  engines = [],
}: {
  section?: any;
  carried?: any;
  engines?: any[];
}) {
  if (
    !s ||
    typeof s !== "object" ||
    !Array.isArray(s.log) ||
    (typeof s.from !== "string" && (!s.head || typeof s.head !== "object")) ||
    (typeof s.to !== "string" && !s.last)
  )
    return no("does-not-replay", "shape");
  const played = majorMinor(s.engine);
  const own = played ? carriedLookup({ carried })(played) : null;
  if (
    !own ||
    majorMinor(own.engine) !== played ||
    (!s.variant && !engines.includes(played))
  )
    return no("engine", "engine");
  let e: any = null;
  try {
    e = await Engine.create({ sources: own.sources });
    useRoomEngine(e);
    if (s.variant) {
      const plays = e.has("modes") ? (e.call("modes").modes ?? []) : [];
      const missing = revStep(plays, s.variant.id, s.variant.rev, s.variant);
      if (missing) return no("engine", missing);
    }
    const first = typeof s.from !== "string";
    if (first) {
      const step = startStep(e, s);
      if (step) return no("does-not-replay", step);
    }
    const out: any = playSection(e, s, first);
    return out.step
      ? no(out.why ?? "does-not-replay", out.step)
      : { ok: true, engine: e.version ?? own.engine, ...out };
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

// The start as the whole check holds it: the engine's own first snapshot of its options, and
// the computer the replay names the one the match plays.
function startStep(
  e: Engine,
  { head, variant }: { head?: any; variant?: any },
) {
  let setup = head.setup ?? null;
  if (typeof head.start === "string") {
    if (e.call("checkStart", { start: head.start })?.ok !== true)
      return "start";
    setup = JSON.parse(head.start)?.opts ?? null;
  }
  if (!setup || typeof setup !== "object") return "start";
  if (variant && hasTurnLimit(setup)) return "options";
  if (variant) return null;
  const said = matchInfo(head);
  const plays = matchInfo({ setup, cpu: setup.cpu ?? null });
  return (said.cpu !== null && said.cpu !== plays.cpu) ||
    (said.level !== null && said.level !== plays.level)
    ? "computer-side"
    : null;
}

// One section played: { step } when it does not hold, else what it knows of the game's facts.
function playSection(e: Engine, s: Record<string, any>, first: boolean) {
  const last = s.to === undefined;
  const log = s.log.map((x: Record<string, any>, i: number) => ({
    a: x?.a,
    // from Home only a mode's last hash has to be the device's own (verify.ts verifyMode)
    h:
      s.home && s.variant && !(last && i === s.log.length - 1)
        ? undefined
        : (x?.h ?? undefined),
    ...(s.home ? {} : byIn(x)),
  }));
  const notTheirs = holdSenders(e, log);
  const load = (from: Record<string, any>, part: Record<string, any>[]) => {
    e.call("replayLoad", {
      ...from,
      log: part,
      names: "check",
      checkCpu: true,
      checkThrows: true,
      ...(s.home && s.variant ? { oneDevice: true } : {}),
      ...(last && s.last.snap ? { snap: s.last.snap } : {}),
      ...(last && s.last.players ? { players: s.last.players } : {}),
    });
  };
  const from = first
    ? typeof s.head.start === "string"
      ? { start: s.head.start, h0: s.head.h0 ?? undefined }
      : { setup: s.head.setup, h0: s.head.h0 ?? undefined }
    : { start: whole(e, s.from) };
  // a race is closed only once every computer lane is done: asked of the race as it was
  // just before the `close`, so nothing is played twice for it
  const close = s.variant
    ? log.findIndex((x: Record<string, any>) => x.a?.act === "close")
    : -1;
  let rest = log;
  let start = from;
  let info;
  if (close >= 0) {
    load(from, log.slice(0, close));
    info = e.call("replayFinish");
    const step = stepOf(info, false);
    if (step) return { step };
    start = { start: e.snapshot() };
    e.restore(start.start);
    if (!closedOnTime(e)) return { step: "close" };
    rest = log.slice(close);
  }
  try {
    load(start, rest);
  } catch {
    // a name the engine does not allow, or a position or a log it cannot read
    return { step: "load" };
  }
  const watched = s.facts && !s.variant ? watcher(e, s.facts) : null;
  if (watched) {
    // what only the pieces say is read after every action, and at the game's own start
    const states: any[] = [];
    if (first) states.push(e.snapshot());
    for (let i = 0; i < rest.length; i += 1) {
      e.call("replayStep");
      info = e.call("replayInfo");
      // the first thing wrong is the answer: what follows it is not played
      if (stepOf(info, false)) break;
      states.push(e.snapshot());
    }
    info ??= e.call("replayInfo");
    const step = stepOf(info, last);
    if (step) return { step };
    for (const snap of states) watched.look(snap);
  } else {
    info = e.call("replayFinish");
    const step = stepOf(info, last);
    if (step) return { step };
  }
  if (notTheirs()) return { step: "sender" };
  const mine = e.snapshot();
  if (!last)
    return mine === whole(e, s.to)
      ? { ...(watched ? { watched: watched.out() } : {}) }
      : { step: "position" };
  if (s.last.snap !== undefined && whole(e, s.last.snap) !== mine)
    return { step: "snap" };
  // (a Kubb match from one device says nobody won one its limit ended: chips.ts)
  if (!s.home && endedAtLimit(mine)) return { step: "options" };
  // the whole game's facts, from its last position alone: the score sheet is in it
  if (s.variant) {
    const out = e.call("modeFacts", { start: mine, log: [] });
    if (out?.ok !== true) return { step: "facts" };
    if (s.home) {
      const problem = homeProblem(out.seats);
      if (problem) return problem;
      if (JSON.parse(mine).race)
        for (const seat of Object.values(out.seats)) seat.ownClock = true;
    }
    const { variant, rev, seats } = out;
    return {
      mode: { variant, engine: e.version ?? s.engine, rev, seats },
    };
  }
  if (!s.facts) return {};
  const out = e.call("badges.facts", { ...s.facts, start: mine, log: [] });
  return out?.ok === true
    ? { facts: out, watched: watched!.out() }
    : { step: "facts" };
}

// A snapshot as the engine writes it: a long match's crosses the wire with its score sheet
// packed (snapshotTransfer), and only that is expanded; any other text is itself. The
// section that ends on a position and the one that begins from it read the same text here,
// so they hold it to the same bytes.
const whole = (e: Engine, text: string) =>
  text.includes('"k1:') && e.has("snapshotTransfer")
    ? e.call("snapshotExpand", { snap: text }).snap
    : text;

// A Kubb match's facts that its last position does not hold: how far behind each side fell
// (`behind`) and the tight drills of each turn (`tightDrills`). The engine reads both off one
// position when it is asked for the facts of the match resigned there, which plays nothing.
// How far behind makes a win a comeback is its own number too, read from the engine that
// played the match.
function watcher(e: Engine, facts: { date: string; where: string }) {
  const behind: Record<string, any> = {};
  const turns = new Map<any, any>();
  const comebackFrom = e.lua.global.get("tw").web.badgefacts.BEHIND;
  if (!Number.isInteger(comebackFrom)) throw new Error("no BEHIND");
  return {
    look(snap: string) {
      const out = e.call("badges.facts", {
        ...facts,
        start: snap,
        log: [{ a: { type: "resign" } }],
      });
      // a side cannot resign here (kubbs to raise): the next throw's position has the same
      // baseline, and batons begin only at a throw
      if (out?.ok !== true) return;
      out.seats.forEach((seat: Record<string, any>) => {
        behind[seat.side] = Math.max(behind[seat.side] ?? 0, seat.behind);
      });
      const tight = out.seats.map(
        (seat: Record<string, any>) => seat.tightDrills,
      );
      if (tight.some(Boolean) && !turns.has(out.match.turns))
        turns.set(out.match.turns, tight);
    },
    out: () => ({ behind, comebackFrom, tight: [...turns] }),
  };
}
