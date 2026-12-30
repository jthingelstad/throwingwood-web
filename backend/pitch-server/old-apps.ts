// An app that lacks the running match's engine (PROTOCOL.md section 5 "An app that cannot
// play the match"). The apps released before Throwing Wood 4.0 take a match of a newer
// engine for one with a forged name, and offer nothing to do about it. So one that has no
// seat in it is shown the lobby until the match is put away, and plays the next game.
// Pure: no state of its own.

import type {
  App,
  Doc,
  Fields,
  Frame,
  Match,
  Me,
  PitchState,
} from "./types.ts";

const isObject = (x: unknown): x is Fields =>
  x !== null && typeof x === "object" && !Array.isArray(x);
const majorMinor = (v: unknown) =>
  typeof v === "string" ? (/^\d+\.\d+/.exec(v)?.[0] ?? null) : null;
// What follows the engine in the `me` of a client that names several (the engine's
// pitch/engines.lua): without it a stale `engines` is not believed.
const MARK = "+engines";

// The engines a member's `me` says it carries, as major.minors; empty when it names none.
export function carried(me: Me | null | undefined) {
  const one = majorMinor(me?.engine);
  if (one && me!.engine.endsWith(MARK) && Array.isArray(me!.engines)) {
    const list = me!.engines.map(majorMinor).filter(Boolean);
    if (list.includes(one)) return list;
  }
  return one ? [one] : [];
}

// Whether a member's client says which engines it has, and the match's is not one.
export function lacksEngine(match: Match | null, m: App | null | undefined) {
  const theirs = majorMinor(match?.meta?.engine);
  const mine = carried(m?.me);
  return theirs !== null && mine.length > 0 && !mine.includes(theirs);
}

// Whether member `id` waits in the lobby while the others have a match up. The web says
// itself that it needs a newer version, with a RELOAD, so a page is sent the match.
export function waits(
  st: PitchState,
  id: string | null,
  m: App | null | undefined,
) {
  const doc = st.doc.value;
  if (doc?.started !== true || m?.c === "web" || !lacksEngine(st.match, m))
    return false;
  const players = isObject(doc.match?.players) ? doc.match.players : {};
  return !Object.values(players).some(
    (list) => Array.isArray(list) && list.some((p) => p?.id === id),
  );
}

// The document as the lobby it goes back to.
export const lobbyOnly = (doc: Doc) => ({
  ...doc,
  started: false,
  match: null,
});

// What a waiting member is sent in place of a frame of the match. Each stamped frame moves
// `s` by one and a gap makes an app ask for everything again, so an action, or the
// count of a throw to go, becomes a `host` frame that says what the app already knows.
export function waitingFrame(st: PitchState, f: Frame) {
  const at = { s: f.s, ts: f.ts };
  if (f.t === "doc" || f.t === "start")
    return { t: "doc", v: f.v, by: f.by, doc: lobbyOnly(f.doc), ...at };
  if (f.t === "act" || f.t === "togo")
    return { t: "host", host: st.host, ...at };
  return null; // a cast: nothing to see it on
}
