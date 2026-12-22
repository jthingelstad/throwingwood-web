// What a finished mode game paid this account, for its end screen (docs/MODES.md
// `actions.paid`). The api checks a match some seconds after it ends, a long one later, and
// until then its row in `GET account/games?variant=` says `chips: null` (backend/api/API.md
// "Modes"). So the line asks again for a while and shows itself only once there is
// something to say: never a guess, never a nought.
import { h } from "../ui/dom.js";
import { CHIP_ART, CHIPS_TEXT } from "../ui/end-chips.jsx";

export const PAID_WORDS = {
  checking: "Counting your chips…",
  none: "No chips for this one.",
  later: "Not counted yet. Any chips it pays go on your account.",
  unsent: "Not sent yet. It goes by itself the next time you are here online.",
  refused: "This game could not be counted.",
  // a game the mode's rules changed under: the api settles it with `old: true`, no chips
  old: "The rules changed after this game began, so it pays no chips.",
};

// paidFor's answer for such a game (its row says `old: true`)
export const OLD = "old";

// s, from the end showing: when to ask
export const PAID_ASKS = [4, 10, 20, 40, 75, 120];
// a game this device sent: past a minute the api has given its check up for now
export const SENT_ASKS = [4, 10, 20, 40, 60];
// the api's answers that sending again does not change (backend/api/API.md "Modes")
const FINAL = ["variant", "bad-message", "too-big", "bad-variant"];

const wait = (s) => new Promise((done) => setTimeout(done, s * 1000));

// What game `n` of pitch `code` (or the game whose row `is(row)`) paid, a number, OLD for
// a game begun under rules the mode has changed since, or null when no answer came while
// `live()` held. api: src/net/finding.js findingApi.
export async function paidFor(
  api,
  { variant, code, n, is = (g) => g.n === n && g.pitch?.code === code },
  { live = () => true, asks = PAID_ASKS, pause = wait } = {},
) {
  let at = 0;
  for (const s of asks) {
    await pause(s - at);
    at = s;
    if (!live()) return null;
    // on the newest page, but for a game begun long ago (the list is by when each began)
    const seek = async (opts) =>
      (await api.modeGames(variant, opts).catch(() => [])).find(is);
    const mine = (await seek({ pages: 1 })) ?? (await seek());
    if (mine?.old === true) return OLD;
    if (Number.isFinite(mine?.chips)) return mine.chips;
  }
  return null;
}

const line = (hidden) =>
  h("div.end-chips", { "data-test": "end-chips", role: "status", hidden });
const sayOld = (el) => {
  el.replaceChildren(h("span.end-chips-note", PAID_WORDS.old));
  el.hidden = false;
};
const showPaid = (el, n) => {
  el.replaceChildren(
    h("img.end-chip-art", { src: CHIP_ART, alt: "", width: 40, height: 40 }),
    h("b.end-chips-paid", CHIPS_TEXT.paid(n)),
  );
  el.hidden = false;
};

// The line of a pitch's game, hidden until the game is known to have paid (or that the
// rules changed under it).
export function paidLine(api, game, opts = {}) {
  const el = line(true);
  const live = () => el.isConnected;
  paidFor(api, game, { live, ...opts }).then((n) => {
    if (!live()) return;
    if (n === OLD) sayOld(el);
    else if (n > 0) showPaid(el, n);
  });
  return el;
}

// The line of a game against the computer, which this device sends itself: it says where
// that stands. `kept` resolves to { ok, id, code } (src/net/solo-recording.js).
export function sentLine(api, variant, kept, opts = {}) {
  const el = line(false);
  const say = (text) => el.replaceChildren(h("span.end-chips-note", text));
  const live = () => el.isConnected;
  say(PAID_WORDS.checking);
  kept.then(async ({ ok, id, code }) => {
    if (!ok)
      return say(FINAL.includes(code) ? PAID_WORDS.refused : PAID_WORDS.unsent);
    // an api that names no id has nothing to look for
    const n = id
      ? await paidFor(
          api,
          { variant, is: (g) => g.id === id },
          { live, asks: SENT_ASKS, ...opts },
        )
      : null;
    if (n === OLD) sayOld(el);
    else if (n > 0) showPaid(el, n);
    else say(n === 0 ? PAID_WORDS.none : PAID_WORDS.later);
  });
  return el;
}
