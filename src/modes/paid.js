// What a finished mode game paid this account, for its end screen (docs/MODES.md
// `actions.paid`). The api checks a match some seconds after it ends, a long one later, and
// until then its row in `GET account/games?variant=` says `chips: null` (backend/api/API.md
// "Modes"). So the line asks again for a while and shows itself only once there is
// something to say: never a guess, never a nought.
import { h } from "../ui/dom.js";
import { CHIP_ART, CHIPS_TEXT } from "../ui/end-chips.jsx";

// s, from the end showing: when to ask
export const PAID_ASKS = [4, 10, 20, 40, 75, 120];

const wait = (s) => new Promise((done) => setTimeout(done, s * 1000));

// What game `n` of pitch `code` paid, a number, or null when no answer came while `live()`
// held. api: src/net/finding.js findingApi.
export async function paidFor(
  api,
  { variant, code, n },
  { live = () => true, asks = PAID_ASKS, pause = wait } = {},
) {
  let at = 0;
  for (const s of asks) {
    await pause(s - at);
    at = s;
    if (!live()) return null;
    // on the newest page, but for a game begun long ago (the list is by when each began)
    const seek = async (opts) =>
      (await api.modeGames(variant, opts).catch(() => [])).find(
        (g) => g.n === n && g.pitch?.code === code,
      );
    const mine = (await seek({ pages: 1 })) ?? (await seek());
    if (Number.isFinite(mine?.chips)) return mine.chips;
  }
  return null;
}

// The line, hidden until the game is known to have paid.
export function paidLine(api, game, opts = {}) {
  const el = h("div.end-chips", {
    "data-test": "end-chips",
    role: "status",
    hidden: true,
  });
  const live = () => el.isConnected;
  paidFor(api, game, { live, ...opts }).then((n) => {
    if (!(n > 0) || !live()) return;
    el.append(
      h("img.end-chip-art", { src: CHIP_ART, alt: "", width: 40, height: 40 }),
      h("b.end-chips-paid", CHIPS_TEXT.paid(n)),
    );
    el.hidden = false;
  });
  return el;
}
