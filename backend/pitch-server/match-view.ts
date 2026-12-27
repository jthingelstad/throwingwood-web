// An action as it is relayed: never the snapshot.

import type { Frame, Act, PitchState, Togo } from "./types.ts";
export const relayAct = (n: number, r: Act) => {
  const f: Frame = {
    t: "act",
    m: r.m,
    s: r.s,
    ts: r.ts,
    id: r.id,
    n,
    seq: r.seq,
    a: r.a,
    h: r.h,
  };
  if (r.lane !== undefined) {
    f.lane = r.lane;
    f.k = r.k;
  }
  if (r.over) f.over = true;
  if (r.srv) f.srv = true;
  return f;
};

// What a client is told of a throw to go both sides swing at once.
export const togoView = (T: Togo) => ({
  round: T.round,
  at: T.at,
  held: T.held.map((x) => String(x.a.side)),
});

// The match as a joining or resuming client needs it. With the client's own `n` and
// `seq`, and that match still in play here, close enough behind: the actions it missed
// (`full: false`). Otherwise the whole state (`full: true`): the start info, the hash
// at the start and the snapshot at the head.
export function matchView(
  st: PitchState,
  n: number | null,
  seq: number | null,
  forceFull = false,
) {
  const M = st.match;
  if (!M) return null;
  const head = {
    n: M.n,
    seq: M.seq,
    h: M.h,
    over: M.over,
    ...(M.served ? { served: true } : {}),
    ...(M.togo ? { togo: togoView(M.togo) } : {}),
    // a race of lanes: whose each is, and how many actions each has
    ...(M.lanes ? { lanes: M.lanes, k: { ...M.k } } : {}),
  };
  if (
    !forceFull &&
    // a race the server plays: what its actions did is not kept, the race as it is now is
    !(M.served && M.lanes) &&
    n === M.n &&
    Number.isSafeInteger(seq) &&
    seq >= 0 &&
    seq <= M.seq &&
    M.seq - seq <= st.opts.limits.resumeMax
  )
    return {
      ...head,
      full: false,
      acts: M.acts.slice(seq).map((r) => relayAct(M.n, r)),
    };
  return {
    ...head,
    full: true,
    at: M.at,
    h0: M.h0,
    meta: M.meta,
    snap: M.snap,
  };
}
