// What a finished mode game paid this account, for its end screen (docs/MODES.md
// `actions.paid`). The api checks a match some seconds after it ends, a long one later, and
// until then its row in `GET account/games?variant=` says `chips: null` (backend/api/API.md
// "Modes"). So the line says it is counting and asks again for a while: never a guess, and
// nothing for somebody who only watched. Under it, the levels of the modes'
// badges the game brought, as Kubb's end card shows its own.
import { phrase, wordTable } from "../game/translate.ts";
import { button, h } from "../ui/dom.ts";
import { badgeImg, registerBadgeIcons } from "../ui/art.ts";
import { LEVEL_NAMES } from "../net/badges.ts";
import { chipArt } from "../ui/chip-art.ts";
import { CHIPS_TEXT } from "../ui/end-chips.tsx";

export const PAID_WORDS = wordTable({
  checking: "Counting your chips…",
  none: "No chips for this one.",
  later: "Not counted yet. Any chips it pays go on your account.",
  unsent: "Not sent yet. It goes by itself the next time you are here online.",
  refused: "This game could not be counted.",
  // a game the mode's rules changed under: the api settles it with `old: true`, no chips
  old: "The rules changed after this game began, so it pays no chips.",
  badges: "New badge levels",
  // a guest's: this game goes with them, or (too long to send) only the ones after it
  keep: "Sign in to keep this game and earn badges.",
  next: "Sign in and games like this earn badges.",
  signIn: "SIGN IN",
});

// s, from the end showing: when to ask
export const PAID_ASKS = [3, 6, 10, 15, 22, 35, 60, 120];
// a game this device sent: past a minute the api has given its check up for now
export const SENT_ASKS = [4, 10, 20, 40, 60];
// a game's badges are counted a moment after its chips: asked once more after this
export const BADGES_AFTER = 2;
// the api's answers that sending again does not change (backend/api/API.md "Modes")
const FINAL = ["variant", "bad-message", "too-big", "bad-variant"];

const wait = (s: number) => new Promise((done) => setTimeout(done, s * 1000));

// The api's row for game `n` of pitch `code` (or the game `id`) once it says what
// it paid (`chips`, a number) or that the mode's rules have changed since (`old`), or null
// when no answer came while `live()` held. api: src/net/finding.ts findingApi.
export async function paidFor(
  api: Record<string, any>,
  {
    variant,
    code,
    n,
    id = null,
  }: { variant?: any; code?: any; n?: any; id?: string | null },
  {
    live = () => true,
    asks = PAID_ASKS,
    pause = wait,
  }: {
    live?: (...args: any[]) => any;
    asks?: any;
    pause?: (...args: any[]) => any;
  } = {},
) {
  let at = 0;
  const is = (g: Record<string, any>) =>
    id ? g.id === id : g.n === n && g.pitch?.code === code;
  const seek = async (opts?: { pages: number }) =>
    (await api.modeGames(variant, opts).catch(() => [])).find(is);
  // on the newest page, but for a game begun long ago (the list is by when each began)
  const list = async () => (await seek({ pages: 1 })) ?? (await seek());
  // the one match asked for by itself; an api from before that call has only the list
  let one = typeof api.modeGame === "function";
  const ask = async () => {
    if (!one) return list();
    try {
      return await api.modeGame(
        id ? { variant, id } : { variant, pitch: code, n },
      );
    } catch (err: any) {
      if (err?.status !== 404) return null;
      one = false;
      return list();
    }
  };
  for (const s of asks) {
    await pause(s - at);
    at = s;
    if (!live()) return null;
    const mine = await ask();
    if (mine?.old !== true && !Number.isFinite(mine?.chips)) continue;
    if (mine.badges !== null) return mine;
    await pause(BADGES_AFTER);
    return (live() && (await ask())) || mine;
  }
  return null;
}

// The end screen's part: the line of chips, and the badges' row under it.
function parts(hidden: boolean) {
  const chips = h("div.end-chips", {
    "data-test": "end-chips",
    role: "status",
    hidden,
  });
  const badges = h("div.end-badges", {
    "data-test": "end-badges",
    hidden: true,
  });
  const el = h("div.mode-paid", { hidden }, chips, badges);
  const show = (part: Record<string, any>, ...kids: any[]) => {
    part.replaceChildren(...kids);
    part.hidden = false;
    el.hidden = false;
  };
  return {
    el,
    say: (text: string) => show(chips, h("span.end-chips-note", text)),
    paid: (n: number) =>
      show(
        chips,
        h("img.end-chip-art", chipArt(40)),
        h("b.end-chips-paid", CHIPS_TEXT.paid(n)),
      ),
    // the levels a game brought ([{ id, level }]), by the api's own list; without the
    // list there is nothing to show, and the Badges tab has them
    async badges(
      api: Record<string, any>,
      brought: { id: string; level: string }[] | undefined,
    ) {
      if (!brought?.length) return;
      const list = await api.modeBadges().catch(() => null);
      const won = brought.flatMap(
        ({ id, level }: { id?: any; level?: any }) => {
          const badge = list?.badges.find(
            (b: Record<string, any>) => b.id === id,
          );
          return badge ? [{ ...badge, level }] : [];
        },
      );
      if (!won.length || !el.isConnected) return;
      registerBadgeIcons(list);
      show(
        badges,
        h(
          "p.end-badges-head",
          h("span.end-label", PAID_WORDS.badges),
          h("span.end-count", String(won.length)),
        ),
        h(
          "div.end-badge-row",
          won.map((b: Record<string, any>, i: number) =>
            h(
              "span.end-badge",
              {
                "data-test": "end-badge",
                "data-badge": b.id,
                "data-i": String(Math.min(i, 5)),
              },
              coinOf(b),
              h("span.end-badge-name", phrase(b.name)),
              h("span.end-badge-level", LEVEL_NAMES[b.level] ?? b.level),
            ),
          ),
        ),
      );
    },
  };
}
function coinOf({ id, level }: { id?: any; level?: any }) {
  const img = badgeImg(id, level, 60) ?? h("span.coin-blank");
  img.classList.add("end-coin");
  return img;
}

// The line of a pitch's game. For somebody who `played` it, it says from the start where
// their chips stand; for anybody else it is hidden unless the game paid them. Its `row` is a promise of the api's row, or null when none came: a
// mode's end card may have more to learn from it, and sets `stay` to have it asked for on this
// page after the card has gone (a rematch).
export function paidLine(
  api: Record<string, any>,
  game: { code: string; n: number; variant: string },
  { played = false, ...opts }: any = {},
) {
  const line = parts(!played);
  if (played) line.say(PAID_WORDS.checking);
  const live = () => line.el.isConnected;
  const asking = () => live() || line.el.stay === true;
  const row = paidFor(api, game, { live: asking, ...opts });
  line.el.row = row;
  row.then((mine) => {
    if (!live()) return;
    if (!mine) return played ? line.say(PAID_WORDS.later) : undefined;
    if (mine.old) return line.say(PAID_WORDS.old);
    if (mine.chips > 0) line.paid(mine.chips);
    else if (played) line.say(PAID_WORDS.none);
    line.badges(api, mine.badges);
  });
  return line.el;
}

// The line of a game against the computer, which this device sends itself: it says where
// that stands. `kept` resolves to { ok, id, code } (src/net/solo-recording.ts).
export function sentLine(
  api: Record<string, any>,
  variant: string,
  kept: Promise<any>,
  opts: any = {},
) {
  const line = parts(false);
  const live = () => line.el.isConnected;
  line.say(PAID_WORDS.checking);
  kept.then(async ({ ok, id, code }: { ok?: any; id?: any; code?: any }) => {
    // nobody was signed in after all: it waits on the device for a sign-in
    if (code === "guest") return line.say(PAID_WORDS.keep);
    if (!ok)
      return line.say(
        FINAL.includes(code) ? PAID_WORDS.refused : PAID_WORDS.unsent,
      );
    // an api that names no id has nothing to look for
    const mine = id
      ? await paidFor(api, { variant, id }, { live, asks: SENT_ASKS, ...opts })
      : null;
    if (!mine) return line.say(PAID_WORDS.later);
    if (mine.old) return line.say(PAID_WORDS.old);
    if (mine.chips > 0) line.paid(mine.chips);
    else line.say(PAID_WORDS.none);
    line.badges(api, mine.badges);
  });
  return line.el;
}

// A guest's: the wood strip that asks them to sign in, as Kubb's end card has. signIn() is
// true once they have. send() then gives this game to their account, a promise as sentLine's
// `kept`, and the strip becomes line(kept); without it the game cannot be kept, so the strip
// speaks only of the next one and goes.
export function guestLine({
  signIn,
  send = null,
  line,
}: {
  signIn?: any;
  send?: any;
  line?: any;
}) {
  const go = button(
    PAID_WORDS.signIn,
    async () => {
      go.disabled = true;
      const signed = await signIn().catch(() => false);
      if (!signed) go.disabled = false;
      else if (send) el.replaceChildren(line(send()));
      else el.hidden = true;
    },
    "end-signin",
    { "data-test": "end-signin" },
  );
  const el = h(
    "div.mode-paid",
    h(
      "div.end-badges.end-guest",
      { "data-test": "end-guest" },
      h("p.end-guest-text", send ? PAID_WORDS.keep : PAID_WORDS.next),
      go,
    ),
  );
  return el;
}
