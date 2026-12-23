// One owner and one acknowledgement for each solo recording. Nothing here
// touches the board, a rematch, or a card that has since closed.
import { sentence } from "../game/translate.js";
import {
  addPending,
  bindPending,
  clearSave,
  dropPending,
  pendingRecords,
  RECORD_TRIES,
} from "../game/solo-save.js";
import { matchHeld } from "../game/match-lock.js";
import { profileId, profileSignedIn, loadProfile } from "../game/profile.js";
import { accountApi } from "./account.js";
import { momentSelf } from "./badges.js";
import { keepGuestGame } from "./guest-games.js";
import { resendGame, sendGame } from "./record.js";

export function finishSolo({
  id,
  record,
  badges,
  // whether the match goes to the signed-in account: Kubb's does with badges on; a game
  // mode's does with none (src/modes/solo.js)
  mine = !!badges,
  // whether what is left of a long match, cut to fit (record.js gameMessage), is worth
  // sending
  usable = () => true,
  profileAsked,
  guest,
  release,
}) {
  let owner = mine ? profileId() : null;
  const uncertain = mine && profileSignedIn() === null;
  const before = badges ? momentSelf(badges.api, profileSignedIn()) : null;
  let guestGame = null,
    message = null,
    receipt = null,
    apiId = null,
    code = null; // why the api did not take it
  if (!record) {
    clearSave(id);
    release(id);
    return {
      message,
      recorded: Promise.resolve(null),
      baseline: null,
      kept: Promise.resolve({ ok: false, id: null, code: null }),
    };
  }
  const kept = record({
    forAccount: owner,
    onMessage(msg) {
      // Synchronous: persist before waiting on either read.
      message = msg;
      if (!usable(msg)) {
        code = "too-big";
        return;
      }
      if (profileSignedIn() !== true) {
        guestGame = guest(msg);
        if (!uncertain) keepGuestGame(guestGame);
      }
      addPending(id, msg);
      clearSave(id);
    },
    async send(opts) {
      if (code) throw Object.assign(new Error("too long to send"), { code });
      if (uncertain) {
        // An interrupted profile read says nothing about the cookie.
        await profileAsked;
        if (profileSignedIn() === null)
          await loadProfile(accountApi({ base: opts.url }));
        owner = profileId();
        if (owner) bindPending(id, owner);
        else if (profileSignedIn() === false && guestGame)
          keepGuestGame(guestGame);
      }
      if (owner || uncertain) await before;
      try {
        return await sendGame({
          ...opts,
          forAccount: owner ?? undefined,
          credentials:
            owner || (uncertain && profileSignedIn() === null)
              ? "same-origin"
              : "omit",
          onReward: (r) => {
            receipt = r;
          },
          onId: (v) => {
            apiId = v;
          },
        });
      } catch (err) {
        code = err?.code ?? null;
        throw err;
      }
    },
  }).then((ok) => {
    settlePending(id, ok);
    release(id);
    return ok && owner && owner === profileId();
  });
  const recorded = kept.then((ok) => (ok ? receipt : null));
  const baseline = Promise.resolve(before).then(async (self) => {
    if (!self || self.guest) return self;
    return (await kept) ? self : null;
  });
  // `kept`: whether the api has it for this account, its id there, or why not
  return {
    message,
    recorded,
    baseline,
    kept: kept.then((ok) => ({ ok: !!ok, id: apiId, code })),
  };
}

// A finished match's record (solo-save.js "pending"): kept, it is dropped; not kept,
// it waits for a later load, which tries it once more (resendPending), then it is
// dropped with a warning. Only ever its own entry, by id.
function settlePending(id, ok) {
  if (ok) return dropPending(id);
  const p = pendingRecords().find((r) => r.id === id);
  if (p && p.tries >= RECORD_TRIES) {
    console.warn(
      sentence`This match could not be recorded (${p.tries} tries); it is not kept to try again.`,
    );
    dropPending(id);
  }
}

// onId(id, apiId): the api has pending match `id` as `apiId` (a game mode's)
export async function resendPending(url, owner = null, { onId } = {}) {
  for (const p of pendingRecords()) {
    if ((p.message?.forAccount ?? null) !== owner) continue;
    if (await matchHeld(p.id)) continue;
    if (owner && profileId() !== owner) return;
    addPending(p.id, p.message); // the try counts before it is made
    resendGame({
      url,
      message: p.message,
      ...(onId ? { onId: (apiId) => onId(p.id, apiId, p.message) } : {}),
    }).then((ok) => settlePending(p.id, ok));
  }
}
