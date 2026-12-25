// A kept replay's result, for an answer past the replay window and for a game looked up
// by its tag: the checked team names, the winner, the turn, how, the computer's side
// (backend/pages/pitch.ts resultOf), the winner, turn and how only once the result is
// verified (API.md "Verified results"). A game mode's is as its match ended: nothing
// checks one, and it is read by its own client alone (API.md "Modes"). Null when it
// cannot be read.

import { resultOf } from "../pages/pitch.ts";
import type { KeptMatch } from "./types.ts";

export function resultOfKept(item: KeptMatch) {
  try {
    const r = JSON.parse(item.data!);
    if (typeof r?.snap !== "string") return null;
    return resultOf({
      v: item.v,
      made: item.made,
      n: item.n,
      snap: r.snap,
      cpu: item.cpu ?? null,
      level: item.level ?? null,
      ...(item.sealed ? { sealed: true } : {}),
      // a game mode's is shown before its check, and not once that refused it
      checked:
        item.variant && (!item.checked || item.checked.old)
          ? { v: item.v, ok: true }
          : (item.checked ?? null),
    });
  } catch {
    return null;
  }
}
