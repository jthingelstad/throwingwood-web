// One owner and one acknowledgement for each solo recording. Nothing here
// touches the board, a rematch, or a card that has since closed.
import type { Frame } from "./types.ts";
import { sentence } from "../game/translate.ts";
import {
  addPending,
  bindPending,
  clearSave,
  dropPending,
  holdPending,
  pendingRecords,
  RECORD_TRIES,
} from "../game/solo-save.ts";
import { matchHeld } from "../game/match-lock.ts";
import { profileId, profileSignedIn, loadProfile } from "../game/profile.ts";
import { accountApi } from "./account.ts";
import { momentSelf } from "./badges.ts";
import { keepGuestGame } from "./guest-games.ts";
import { resendGame, sendGame } from "./record.ts";

// Matches whose own send is still under way on this page: no later pass sends them too.
const sending = new Set<any>();

// Nobody is signed in: a held match is a guest's. It joins their other games of today; a
// Kubb match is recorded without an owner as well, a mode's game goes only with a sign-in
// (keepGuestMode). Whether it is to be sent.
function guestsAfterAll(
  id: string,
  message: Record<string, any>,
  guest: Record<string, any>,
) {
  if (guest) keepGuestGame({ ...guest, message });
  if (guest?.variant) {
    dropPending(id);
    return false;
  }
  bindPending(id, null);
  return true;
}

export function finishSolo({
  id,
  record,
  badges,
  // whether the match goes to the signed-in account: Kubb's does with badges on; a game
  // mode's does with none (src/modes/solo.ts)
  mine = !!badges,
  // the account a game was begun on, when the page knows no other (a mode's game gone on
  // with offline): it is kept for that account alone
  owner: begunBy = null,
  // whether what is left of a long match, cut to fit (record.ts gameMessage), is worth
  // sending
  usable = () => true,
  profileAsked,
  guest,
  release,
}: {
  id?: any;
  record?: any;
  badges?: any;
  mine?: boolean;
  owner?: any;
  usable?: (...args: any[]) => any;
  profileAsked?: any;
  guest?: any;
  release?: any;
}) {
  let owner = mine ? (profileId() ?? begunBy) : null;
  // asked and not answered says nothing of the cookie: neither the account's nor a guest's
  const uncertain = mine && !owner && profileSignedIn() === null;
  const before = badges ? momentSelf(badges.api, profileSignedIn()) : null;
  let guestGame: any = null,
    message: any = null,
    receipt: any = null,
    apiId: any = null,
    code: any = null; // why the api did not take it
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
  sending.add(id);
  const kept = record({
    forAccount: owner,
    onMessage(msg: Frame) {
      // Synchronous: persist before waiting on either read.
      message = msg;
      if (!usable(msg)) {
        code = "too-big";
        return;
      }
      if (!owner && profileSignedIn() !== true) guestGame = guest(msg);
      if (uncertain) {
        const { message: _, ...line } = guestGame ?? {};
        holdPending(id, msg, guestGame && line);
      } else {
        if (guestGame) keepGuestGame(guestGame);
        addPending(id, msg);
      }
      clearSave(id);
    },
    async send(opts: Record<string, any>) {
      if (code) throw Object.assign(new Error("too long to send"), { code });
      if (uncertain) {
        await profileAsked;
        if (profileSignedIn() === null)
          await loadProfile(accountApi({ base: opts.url }));
        owner = profileId();
        if (owner) bindPending(id, owner);
        else if (profileSignedIn() === null) code = "unsure";
        else if (!guestsAfterAll(id, message, guestGame)) code = "guest";
        if (code) throw Object.assign(new Error("not sent yet"), { code });
      }
      if (owner) await before;
      try {
        return await sendGame({
          ...opts,
          forAccount: owner ?? undefined,
          credentials: owner ? "same-origin" : "omit",
          onReward: (r: any) => {
            receipt = r;
          },
          onId: (v: string) => {
            apiId = v;
          },
        });
      } catch (err) {
        code = err?.code ?? null;
        throw err;
      }
    },
  }).then((ok: boolean) => {
    settlePending(id, ok);
    sending.delete(id);
    release(id);
    return ok && owner && owner === profileId();
  });
  const recorded = kept.then((ok: boolean) => (ok ? receipt : null));
  const baseline = Promise.resolve(before).then(async (self) => {
    if (!self || self.guest) return self;
    return (await kept) ? self : null;
  });
  // `kept`: whether the api has it for this account, its id there, or why not
  return {
    message,
    recorded,
    baseline,
    kept: kept.then((ok: boolean) => ({ ok: !!ok, id: apiId, code })),
  };
}

// A game mode's finished game played by a guest: nothing of it is sent while they are signed
// out. It is kept with their other games of today (guest-games.ts), so any sign-in on this
// device today gives it to the account. `record`: the page's own (main.js), here for the
// message alone. `ref`: what names it on this device ({ variant, game }).
//   -> its message, or null when too little of it is left to be played again by the api
export function keepGuestMode({
  record,
  usable = () => true,
  ref,
}: {
  record?: any;
  usable?: (...args: any[]) => any;
  ref?: any;
}) {
  let message: any = null;
  record({
    onMessage: (msg: Frame) => (message = msg),
    send: async () => true,
  });
  if (!message || !usable(message)) return null;
  keepGuestGame({ kind: "device", ...ref, message });
  return message;
}

// That game sent for the account they have now signed in to: { ok, id, code }, as
// finishSolo's `kept`. It waits like any other until the api has it (resendPending).
export async function sendGuestMode({
  url,
  id,
  message,
  owner,
  send = sendGame,
}: {
  url?: any;
  id?: any;
  message?: any;
  owner?: any;
  send?: (...args: any[]) => any;
}) {
  const mine = { ...message, forAccount: owner };
  let apiId: any = null;
  addPending(id, mine);
  try {
    await send({
      url,
      message: mine,
      forAccount: owner,
      credentials: "same-origin",
      onId: (v: string) => (apiId = v),
    });
  } catch (err) {
    return { ok: false, id: null, code: err?.code ?? null };
  }
  dropPending(id);
  return { ok: owner === profileId(), id: apiId, code: null };
}

// A finished match's record (solo-save.ts "pending"): kept, it is dropped; not kept,
// it waits for a later load, which tries it once more (resendPending), then it is
// dropped with a warning. Only ever its own entry, by id.
function settlePending(id: string, ok: boolean) {
  if (ok) return dropPending(id);
  const p = pendingRecords().find((r) => r.id === id);
  if (p && p.tries >= RECORD_TRIES) {
    console.warn(
      sentence`This match could not be recorded (${p.tries} tries); it is not kept to try again.`,
    );
    dropPending(id);
  }
}

// The records of `owner` go, and with an owner those held until somebody was known
// (holdPending), which are theirs now. Without one, only records known to be nobody's.
// onId(id, apiId): the api has pending match `id` as `apiId` (a game mode's)
export async function resendPending(
  url: string,
  owner: any = null,
  { onId }: { onId?: any } = {},
) {
  for (const p of pendingRecords()) {
    if (sending.has(p.id)) continue;
    if (p.unsure ? !owner : (p.message?.forAccount ?? null) !== owner) continue;
    if (await matchHeld(p.id)) continue;
    if (owner && profileId() !== owner) return;
    const message = p.unsure ? { ...p.message, forAccount: owner } : p.message;
    // the try counts before it is made
    if (p.unsure) bindPending(p.id, owner);
    else addPending(p.id, message);
    resendGame({
      url,
      message,
      ...(onId ? { onId: (apiId: string) => onId(p.id, apiId, message) } : {}),
    }).then((ok) => settlePending(p.id, ok));
  }
}

// The api has said that nobody is signed in: the matches held until then are a guest's.
export async function settleGuests(url: string) {
  for (const p of pendingRecords()) {
    if (!p.unsure || sending.has(p.id)) continue;
    if (await matchHeld(p.id)) continue;
    if (profileSignedIn() !== false) return;
    if (!guestsAfterAll(p.id, p.message, p.guest)) continue;
    resendGame({ url, message: p.message }).then((ok) =>
      settlePending(p.id, ok),
    );
  }
}
