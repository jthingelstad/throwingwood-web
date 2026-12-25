// A finished game checked in sections, side by side (API.md "Checked in sections"): cut at
// its positions (backend/reels/cuts.ts), each section asked of the check function on its
// own, and their answers joined into the whole check's.
//
//   const check = createSectionCheck({ ask, log })
//     ask(section, { signal }) -> answer   one section, waited for (handler.ts
//                       lambdaSectionAsker); throws a ShareBusy when it could not be had
//   await check({ replay, positions, facts, home }) -> the whole check's answer, or null
//
// It only ever says yes. A game without positions, a section that does not hold or cannot be
// had: null, and the caller makes the whole check, which decides. So a position that is
// wrong costs time and never a true match its result, whoever sent it, and nothing is
// proved by a section that was not played.
import { unpackPositions } from "../../src/net/positions.ts";
import { errorLine } from "../log.ts";
import { joinSections, sectionCost, sectionsOf } from "../reels/cuts.ts";
import type { DeviceGame, GameAction } from "./types.ts";

// A match played on one device, as its record has it (API.md "game"): its log, and the
// positions its device kept, or null.
export const homeLog = (g: DeviceGame) =>
  g.actions.map((a: GameAction, i: number) => ({
    a,
    h: g.hashes?.[i] ?? undefined,
  }));
export const homePositions = (g: DeviceGame) =>
  g.positions ? unpackPositions(g.start, g.positions) : null;

// Sections of one game asked for at the same time: two games' fit the check function's
// places (infra/site.json ReelsFunction) with room for the other checks.
export const AT_ONCE = 16;

// How long all of a game's sections may take before the whole check is made instead.
export const SECTIONS_MS = 20_000;

export function createSectionCheck({
  ask,
  log = () => {},
  now = Date.now,
  atOnce = AT_ONCE,
  most = undefined,
  waitMs = SECTIONS_MS,
}: {
  ask: (...args: any[]) => any;
  log?: (...args: any[]) => any;
  now?: (...args: any[]) => any;
  atOnce?: number;
  most?: any;
  waitMs?: number;
}) {
  return async (game: { positions: any; replay: any }) => {
    try {
      return await check(game);
    } catch (error) {
      log(errorLine("sections", error));
      return null;
    }
  };

  async function check({
    replay,
    positions,
    facts = null,
    home = false,
  }: {
    replay?: any;
    positions?: any;
    facts?: any;
    home?: boolean;
  }) {
    const t0 = now();
    const list = positions?.length
      ? sectionsOf({ replay, positions, facts, home, most })
      : null;
    if (!list) return null;
    const outs = new Array(list.length);
    // the dearest first, so none of them is left to run alone at the end
    const order = list
      .map((s, i) => [sectionCost(s), i])
      .sort((a, b) => b[0] - a[0])
      .map(([, i]) => i);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), waitMs);
    let why: any = null;
    const work = async () => {
      while (order.length && !stop.signal.aborted) {
        const i = order.shift();
        try {
          outs[i] = await ask(list[i], { signal: stop.signal });
          if (outs[i]?.ok === true) continue;
          why ??= outs[i]?.step ?? outs[i]?.why ?? "no-answer";
        } catch (error) {
          why ??= error?.name === "ShareBusy" ? "busy" : "error";
        }
        stop.abort(); // one that does not hold is enough: the whole check decides
      }
    };
    try {
      await Promise.all(Array.from({ length: atOnce }, work));
    } finally {
      clearTimeout(timer);
    }
    const joined: any =
      !why && !stop.signal.aborted ? joinSections(outs) : { ok: false };
    if (!why && joined.ok !== true) why = joined.step ?? "time";
    log({
      event: "sections",
      sections: joined.ok === true ? "ok" : "whole",
      step: joined.ok === true ? null : why,
      count: list.length,
      ms: Math.max(0, now() - t0),
    });
    return joined.ok === true ? joined : null;
  }
}
