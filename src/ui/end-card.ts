// The end of a game (the 3.0 polish's MatchEnd board, Jamie, 2026-12-11: "one card in
// place of three"; since web 3.1.8 the MEnd and WEnd boards of the new look): one card
// in the middle of the pitch. The head is the pitch's name (a Quick Pitch says "Quick
// Pitch · today only", the Backyard "Backyard") with a quiet FOLLOW for a signed-in
// player on a pitch they do not follow; then the result as a pop title ("You win!",
// "Kai wins"), the winners' faces beside one sentence of how ("You toppled the king on
// turn 9. Club Bot had 2 kubbs left."), the chips this game paid and the balance (a
// signed-in player, once the api has counted it), the badge levels this game earned in
// one row (a guest sees one wood strip that asks them to sign in instead), and the foot:
// PLAY AGAIN the go across the card, REPLAY and SHARE side by side under it, and HOME
// last, across the card (web 3.1.25; Jamie, 2026-12-15: "there isn't an obvious
// way to get back to the main screen"). Every face opens that player's profile; a tap on
// a badge opens it. The score sheet is on MENU, which stays above the card.
//
// The moments (src/ui/motion.ts): the chips row pops in and its balance counts up from
// before the match to after; the badge levels pop in one after another.
//
//   const c = endCard({ need, me, sides, head, share, replay, again, extra, home,
//                       note, series, teams, onPlayer })
//     need     the engine's `over` need (winner, how, standing)
//     me       "A" | "B" | null: the side this device played (null: watching)
//     sides    { A: [who], B: [who] }, who { name, short?, face, open? }: face is
//              faceImg's ({ card } | { bot } | {}), short the headline's name ("Kai" for
//              an account's "Kai Halvorsen"; a made name or a bot's is whole)
//     head     { label, follow?: () => Promise } | null (setFollow adds FOLLOW later)
//     again    { label?, run } | null: the go button
//     next     [label, run] | null: the offer after one-sided games, a row of its own
//              under PLAY AGAIN (src/game/next-bot.ts)
//     extra    [[label, run, test]]: plain buttons beside REPLAY and SHARE (LOBBY)
//     home     () => void | null: HOME, back to the game's main screen
//   c.el; c.setBadges(changes, { open }); c.setGuest(keep); c.setFollow(run);
//   c.setChips({ amount, balance }); c.title
import type { Need } from "../engine/answers.ts";
import { phrase, sentence, wordTable } from "../game/translate.ts";
import { h, button } from "./dom.ts";
import { faceImg, badgeImg } from "./art.ts";
import { LEVEL_NAMES } from "../net/badges.ts";
import { element } from "./preact/bridge.ts";
import { EndChips, CHIPS_TEXT } from "./end-chips.tsx";

export const END_TEXT = wordTable({
  youWin: "You win!",
  wins: (name: string) => sentence`${name} wins`,
  vs: "vs",
  quick: "Quick Pitch · today only",
  backyard: "Backyard",
  follow: "FOLLOW",
  following: "FOLLOWING",
  newLevels: "New badge levels",
  guest: "Sign in and games like this earn badges.",
  signIn: "SIGN IN",
  share: "SHARE",
  replay: "REPLAY",
  again: "PLAY AGAIN",
  home: "HOME",
  // the next bot, or the slow throw, after one-sided games (src/game/next-bot.ts)
  tryBot: (name: string) => sentence`TRY ${name.toUpperCase()}`,
  trySlow: "TRY SLOW THROW",
  you: "You",
  chips: CHIPS_TEXT.paid,
  balance: CHIPS_TEXT.balance,
  onTurn: (t: number) => sentence` on turn ${t}.`,
  left: (who: string, n: number) =>
    sentence`${who} had ${n} ${phrase(n === 1 ? "kubb" : "kubbs")} left.`,
});
const T = END_TEXT;

// How a game ended, as the engine says it (match.howText): the side that did it and
// the words after its name, longest first ("toppled the king with a kubb" is the
// loser's, "toppled the king" the winner's).
const HOW = [
  [" toppled the king with a kubb", "loser"],
  [" hit the king too soon", "loser"],
  [" resigned", "loser"],
  [" toppled the king", "winner"],
];

// Replay cards have just the engine's sentence, with its original name.
// Restrict the lookup to its recognized ending so names are always literal.
export function resultWords(how: string) {
  const ending = HOW.find(([end]) => how.endsWith(end))?.[0];
  return ending ? how.slice(0, -ending.length) + phrase(ending) : how;
}

// The sentence under the result: "You toppled the king on turn 9. Club Bot had 2 kubbs
// left." names: { A, B } as the card shows them; me: the side that reads "You".
export function endSentence(
  need: Record<string, any>,
  { names, me = null }: { names?: any; me?: any },
) {
  const w = need?.winner ?? {};
  const win = w.winner === "A" || w.winner === "B" ? w.winner : null;
  const how = typeof need?.how === "string" ? need.how : "";
  if (!win) return how;
  const lose = win === "A" ? "B" : "A";
  const said = (s: string) => (s === me ? T.you : names[s]);
  const turn = Number.isInteger(w.turns) && w.turns > 0 ? w.turns : null;
  const hit = HOW.find(([end]) => how.endsWith(end));
  if (!hit) return how ? `${how}${turn ? T.onTurn(turn) : "."}` : "";
  const [end, who] = hit;
  const side = who === "winner" ? win : lose;
  let text = `${said(side)}${phrase(end, side === me ? "you" : null)}${turn ? T.onTurn(turn) : "."}`;
  // the king toppled fairly: what the other side still had to clear (the kubbs
  // standing in the winner's half)
  const left = need?.standing?.[win];
  if (who === "winner" && end === " toppled the king" && left > 0)
    text +=
      " " +
      (me === lose
        ? sentence`You had ${left} ${phrase(left === 1 ? "kubb" : "kubbs")} left.`
        : T.left(said(lose), left));
  return text;
}

// The name in the headline: an account's first name, a made name or a bot's whole.
export const shortName = (who: Record<string, any>) =>
  who?.short ?? who?.name ?? "";

export function endTitle(
  need: Need,
  { sides, me, names }: { sides?: any; me?: any; names?: any },
) {
  const win = need?.winner?.winner;
  if (win && win === me) return T.youWin;
  const ps = sides?.[win!] ?? [];
  const name = ps.length === 1 ? shortName(ps[0]) : (names?.[win!] ?? "");
  return T.wins(name);
}

// a winner's face beside the sentence; its name is the button's (the sentence says it)
function personEl(who: Record<string, any>, test: string) {
  const face = faceImg(who.face ?? {}, 48);
  if (!who.open)
    return h("span.end-person", { "data-test": test, title: who.name }, face);
  return h(
    "button.end-person",
    {
      type: "button",
      onclick: () => who.open(),
      "data-test": test,
      "aria-label": who.name,
    },
    face,
  );
}

export function endCard({
  need,
  me = null,
  sides,
  head = null,
  share = null,
  replay = null,
  again = null,
  next = null,
  extra = [],
  home = null,
  note = null,
  series = null,
  teams = null,
  lead = "again",
}: {
  need?: any;
  me?: any;
  sides?: any;
  head?: any;
  share?: any;
  replay?: any;
  again?: any;
  next?: any;
  extra?: any[];
  home?: any;
  note?: any;
  series?: any;
  teams?: any;
  lead?: string;
}) {
  const win = need?.winner?.winner;
  const order = me === "B" ? ["B", "A"] : ["A", "B"];
  const names: Record<string, any> = {};
  for (const s of ["A", "B"]) {
    const ps = sides?.[s] ?? [];
    names[s] =
      ps.length === 1 ? ps[0].name : (sides?.names?.[s] ?? sentence`Team ${s}`);
  }
  const title = endTitle(need, { sides, me, names });
  const followBtn = (run: any) => {
    const b = button(
      T.follow,
      async () => {
        b.disabled = true;
        try {
          await run();
          b.textContent = T.following;
        } catch {
          b.disabled = false;
        }
      },
      "quiet end-follow",
      { "data-test": "end-follow" },
    );
    return b;
  };
  const headEl = h(
    "p.end-head",
    { hidden: !head?.label },
    h("span.end-label", { "data-test": "end-head" }, head?.label ?? ""),
    head?.follow ? followBtn(head.follow) : null,
  );
  // the winners' faces (both sides' with no winner)
  const faceSides = win ? [win] : order;
  const faces = h(
    "span.end-faces",
    faceSides.flatMap((s) =>
      (sides?.[s] ?? []).map((p: Record<string, any>, i: number) =>
        personEl(p, `end-player-${s}${i + 1}`),
      ),
    ),
  );
  // the chips row, a Preact component (end-chips.tsx), hidden until setChips
  const chipsV = element(EndChips, { paid: null });
  const chips = chipsV.el;
  const badges = h("div.end-badges", {
    hidden: true,
    "data-test": "end-badges",
  });
  const lead_ =
    lead === "replay" && replay
      ? button(T.replay, replay, "go wide", {
          "data-default": true,
          "data-test": "watch-replay",
        })
      : again
        ? button(again.label ?? T.again, again.run, "go wide", {
            "data-default": true,
            "data-test": "rematch",
          })
        : null;
  const pair = [
    replay && lead !== "replay"
      ? button(T.replay, replay, "", { "data-test": "watch-replay" })
      : null,
    share ? button(T.share, share, "", { "data-test": "winner-share" }) : null,
    ...extra.map(([label, run, test]) =>
      button(label, run, "", { "data-test": test }),
    ),
  ].filter(Boolean);
  const foot = h(
    "div.end-foot",
    lead_,
    next ? button(next[0], next[1], "wide", { "data-test": "end-next" }) : null,
    pair.length ? h("div.end-pair", { "data-n": pair.length }, pair) : null,
    home ? button(T.home, home, "end-home", { "data-test": "end-home" }) : null,
  );
  const el = h(
    "div.card.winner.end-card",
    {
      "data-test": "winner",
      role: "dialog",
      "aria-labelledby": "end-title",
      "data-winner": win ?? "",
    },
    h(
      "div.end-top",
      headEl,
      h(
        "h2.end-title.lk-pop",
        { id: "end-title", "data-test": "end-title" },
        title,
      ),
      series ? h("p.series", { "data-test": "winner-series" }, series) : null,
      h(
        "div.end-line",
        { "data-test": "end-sides" },
        faces,
        h(
          "p.end-how",
          { "data-test": "end-how" },
          endSentence(need, { names, me }),
        ),
      ),
      teams ? h("p.teams-line", { "data-test": "winner-teams" }, teams) : null,
      note ? h("p.end-note", { "data-test": "winner-note" }, note) : null,
    ),
    chips,
    badges,
    foot,
  );

  return {
    el,
    title,
    // FOLLOW by the pitch's name: run() follows it (a signed-in player, a pitch they
    // do not follow yet)
    setFollow(run: any) {
      headEl.querySelector(".end-follow")?.remove();
      headEl.append(followBtn(run));
      headEl.hidden = false;
    },
    // the chips this game paid you, and the balance after (the MEnd board)
    setChips({
      amount = 0,
      balance = 0,
    }: { amount?: number; balance?: number } = {}) {
      chipsV.update({ paid: { amount, balance } });
    },
    // the badge levels this game earned you, in one row: a coin, its name and level;
    // a tap opens the badge (open(id))
    setBadges(
      changes: { id: string; name: string; to: string }[],
      { open = null }: { open?: any } = {},
    ) {
      const list = (changes ?? []).filter(
        (c: { id: string; name: string; to: string }) => c && c.id,
      );
      if (!list.length) return;
      badges.replaceChildren(
        h(
          "p.end-badges-head",
          h("span.end-label", T.newLevels),
          h("span.end-count", String(list.length)),
        ),
        h(
          "div.end-badge-row",
          { "data-test": "end-badge-row" },
          list.map((c: { id: string; name: string; to: string }, i: number) => {
            const img =
              badgeImg(c.id, c.to, 60) ?? h("span.coin-blank.end-coin");
            img.classList.add("end-coin");
            const kids = [
              img,
              h("span.end-badge-name", phrase(c.name ?? c.id)),
              h("span.end-badge-level", LEVEL_NAMES[c.to] ?? c.to ?? ""),
            ];
            return open
              ? h(
                  "button.end-badge",
                  {
                    type: "button",
                    onclick: () => open(c.id),
                    "data-test": "end-badge",
                    "data-i": String(Math.min(i, 5)),
                  },
                  kids,
                )
              : h(
                  "span.end-badge",
                  {
                    "data-test": "end-badge",
                    "data-i": String(Math.min(i, 5)),
                  },
                  kids,
                );
          }),
        ),
      );
      badges.classList.remove("end-guest");
      badges.hidden = false;
    },
    // a guest: one wood strip, SIGN IN keeps this game (keep() -> words | null)
    setGuest(keep: any) {
      const said = h("p.end-guest-text", T.guest);
      const go = button(
        T.signIn,
        async () => {
          go.disabled = true;
          let words: any = null;
          try {
            words = await keep();
          } catch {
            words = null;
          }
          if (words) {
            said.textContent = words;
            go.remove();
          } else go.disabled = false;
        },
        "end-signin",
        { "data-test": "end-signin" },
      );
      badges.replaceChildren(said, go);
      badges.classList.add("end-guest");
      badges.hidden = false;
    },
  };
}
