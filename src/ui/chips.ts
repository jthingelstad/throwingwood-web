// Chips on your profile (3.0; Jamie, 2026-12-13), under the badges' shelf, while they
// are shown (src/net/chips.ts chipsShown): the balance, today's five baseline kubbs
// (each match that earns knocks one down; all five down, the rest of the day's matches
// earn nothing until midnight in the player's zone), the run of wins, and the newest
// payments with what each was for.
//
//   chipsSection(answer, { badgeName, emoteName })
//                                         the section, from account/chips's answer
//                                         (Kubb's five, a line for each game mode's day,
//                                         and the payments of them all)
//   chipGames(today)                      { left, of, paid } of a day, null with no limit
//   chipGamesLeft(left, paid)             "2 more chip games today", "More at midnight"
//   chipsPartsLine(parts)                 "10 played + 10 win + 6 standing + 5 streak",
//                                         "+ 7 beta bonus" for a TestFlight build's match
//   kubbsToFall(today, seen)              which of the five fall as they are shown
//   kubbsSeen() / seeKubbs(today)         the day's count this device last showed
import { localeFor, phrase, sentence, wordTable } from "../game/translate.ts";
import { h } from "./dom.ts";
import { LEVEL_NAMES } from "../net/badges.ts";
import { prefs } from "../game/prefs.ts";
import { modeName } from "../modes/index.ts";
import { reducedMotion } from "./motion.ts";

// how many payments the profile lists
export const CHIPS_RECENT = 5;

const OPPONENT = wordTable({
  beginner: "Beginner Bot",
  club: "Club Bot",
  pro: "Pro Bot",
  person: "a player",
});

const count = (n: number) => Number(n || 0).toLocaleString(localeFor("en-US"));

// The words, in one place (docs/SYSTEM.md "Words", Chips).
export const CHIPS_TEXT = wordTable({
  title: "Chips",
  balance: (n: number) => `${count(n)} ${phrase(n === 1 ? "chip" : "chips")}`,
  // the five kubbs: left is how many of today's matches still earn
  fresh: (of: number) => sentence`${of} matches today earn chips.`,
  left: (n: number) =>
    n === 1
      ? phrase("1 more match earns chips today.")
      : sentence`${n} more matches earn chips today.`,
  down: (of: number) =>
    of === 5
      ? phrase("All five down. More at midnight.")
      : phrase("All down. More at midnight."),
  streak: (n: number) => sentence`${n} wins in a row`,
  won: (who: string) => sentence`Won against ${who}`,
  lost: (who: string) => sentence`Played ${who}`,
  badge: (name: string, level: string) => sentence`${name} badge, ${level}`,
  bought: (name: string) => sentence`Bought ${name}`,
  gift: "A gift",
  giftEmote: (name: string) => sentence`With ${name}`,
  earned: (n: number) => `+${count(n)}`,
  spent: (n: number) => `\u2212${count(n)}`,
  empty: "Play a match to earn your first chips.",
  kubbs: (left: number, of: number) =>
    sentence`${left} of ${of} kubbs standing`,
});
const T = CHIPS_TEXT;

// A day's paid games: Kubb's five, or a game mode's own number.
export function chipGames(today: { of: number; paid: number }) {
  if (!Number.isInteger(today?.of)) return null;
  const { of } = today;
  const paid = Math.min(of, Math.max(0, today.paid ?? 0));
  return { left: of - paid, of, paid };
}
export function chipGamesLeft(left: number, paid: number) {
  if (!(left > 0)) return phrase("More at midnight");
  if (paid === 0)
    return left === 1
      ? phrase("1 chip game today")
      : sentence`${left} chip games today`;
  return left === 1
    ? phrase("1 more chip game today")
    : sentence`${left} more chip games today`;
}
// The game modes in the answer that this page knows, each with its day.
export const modeDays = (answer: Record<string, any>) =>
  (Array.isArray(answer?.modes) ? answer.modes : []).flatMap(
    (m: Record<string, any>) => {
      const name = modeName(m?.variant);
      const day = chipGames(m?.today);
      return name && day ? [{ id: m.variant, name, ...day }] : [];
    },
  );

export function chipsPartsLine(parts: Record<string, any> | undefined) {
  if (!parts || typeof parts !== "object") return "";
  const bits: any[] = [];
  if (parts.played) bits.push(sentence`${parts.played} played`);
  if (parts.won) bits.push(`${parts.won} ${phrase("win", "chips")}`);
  if (parts.standing) bits.push(sentence`${parts.standing} standing`);
  if (parts.streak) bits.push(sentence`${parts.streak} streak`);
  // a match played on a TestFlight build (backend/api/API.md "Chips")
  if (parts.beta) bits.push(sentence`${parts.beta} beta bonus`);
  return bits.join(" + ");
}

// Today's five kubbs falling (web 3.1.29; Jamie, 2026-12-15: "after a match that pays,
// one of the five kubbs in the Locker falls over, so the daily limit is easy to see").
// The device keeps the day's count it last showed, { until, paid } (the api's
// `today.until`, when the player's day ends); each match paid since then knocks its
// kubb down as the five are shown, once. Standing kubbs are on the left, so the n-th
// match paid knocks kubb `of - n`; they fall in the order they were paid. A new day (or
// nothing kept) counts from none paid.
export const KUBBS_FALL = {
  key: "chipsKubbsSeen", // prefs, on this device
  wait: 400, // ms before the first falls, so it is seen standing
  each: 250, // ms between two falling
  ms: 650, // ms one takes to fall
};

export function kubbsToFall(
  today: Record<string, any>,
  seen: { paid: number; until: number } | null,
) {
  const of = Number.isInteger(today?.of) ? today.of : 5;
  const paid = Math.min(of, Math.max(0, Number(today?.paid) || 0));
  const until = Number(today?.until);
  if (!paid || !Number.isFinite(until)) return [];
  const same = seen && Number(seen.until) === until;
  const before = same ? Math.min(of, Math.max(0, Number(seen.paid) || 0)) : 0;
  const out: any[] = [];
  for (let n = before + 1; n <= paid; n++) out.push(of - n);
  return out;
}

export function kubbsSeen(store: any = prefs) {
  return store.get(KUBBS_FALL.key, null);
}

export function seeKubbs(today: Record<string, any>, store: any = prefs) {
  const until = Number(today?.until);
  if (!Number.isFinite(until)) return;
  store.set(KUBBS_FALL.key, {
    until,
    paid: Math.max(0, Number(today?.paid) || 0),
  });
}

function paymentRow(
  p: Record<string, any>,
  badgeName: (...args: any[]) => any,
  emoteName: (...args: any[]) => any,
) {
  let name;
  let line = "";
  if (p.kind === "match") {
    const who = OPPONENT[p.opponent] ?? OPPONENT.beginner;
    name = p.won ? T.won(who) : T.lost(who);
    // (a game mode's says which)
    line = [modeName(p.variant), chipsPartsLine(p.parts)]
      .filter(Boolean)
      .join(" · ");
  } else if (p.kind === "emote") {
    // a purchase in the Shop: the amount is negative (backend/api/API.md "Chips")
    name = T.bought(phrase(emoteName(p.emote)) ?? phrase("an emote"));
  } else if (p.kind === "gift") {
    // chips (and an emote) given rather than earned (backend/api/API.md "Gifts")
    name = T.gift;
    if (p.emote)
      line = T.giftEmote(phrase(emoteName(p.emote)) ?? phrase("an emote"));
  } else {
    const level = LEVEL_NAMES[p.level] ?? String(p.level ?? "");
    name = T.badge(phrase(badgeName(p.badge)) ?? String(p.badge ?? ""), level);
  }
  return h(
    "li.you-row-item",
    h(
      "div.you-row",
      { "data-test": "chips-payment" },
      h(
        "span.you-row-words",
        h(
          "span.you-row-top",
          h("span.you-person-name", name),
          // a gift of an emote alone moves no chips, so it shows no amount
          p.kind === "gift" && !p.amount
            ? null
            : (p.amount ?? 0) < 0
              ? h("span.chips-plus.chips-minus", T.spent(-p.amount))
              : h("span.chips-plus", T.earned(p.amount)),
        ),
        line ? h("span.you-row-line", line) : null,
      ),
    ),
  );
}

// fall: the kubbs to knock down as the section is shown (kubbsToFall); under Reduce
// Motion they are simply down. onSeen(): called once the five are on the screen (at
// once where that cannot be known), when the falls start: the time to keep the count
export function chipsSection(
  answer: Record<string, any>,
  {
    badgeName = () => null,
    emoteName = () => null,
    fall = [],
    onSeen = null,
  }: {
    badgeName?: (...args: any[]) => any;
    emoteName?: (...args: any[]) => any;
    fall?: any[];
    onSeen?: any;
  } = {},
) {
  const of = Number.isInteger(answer?.today?.of) ? answer.today.of : 5;
  const paid = Math.min(of, Math.max(0, answer?.today?.paid ?? 0));
  const left = of - paid;
  const paidFor = answer?.payments ?? answer?.recent;
  const recent = (Array.isArray(paidFor) ? paidFor : []).slice(0, CHIPS_RECENT);
  const days = modeDays(answer);
  const kubbs: any[] = [];
  const moving = reducedMotion() ? [] : fall;
  for (let i = 0; i < of; i++) {
    const k = moving.indexOf(i);
    if (i < left) kubbs.push(h("span.chips-kubb"));
    else if (k < 0) kubbs.push(h("span.chips-kubb.down"));
    else
      kubbs.push(
        h("span.chips-kubb.down.falling", {
          "data-test": "chips-kubb-falling",
          style: {
            animationDelay: `${KUBBS_FALL.wait + k * KUBBS_FALL.each}ms`,
          },
        }),
      );
  }
  // the fall waits until the five are on the screen (a short window may show them only
  // once scrolled to)
  const row = h(
    "span.chips-kubbs",
    {
      role: "img",
      "aria-label": T.kubbs(left, of),
      "data-test": "chips-kubbs",
    },
    kubbs,
  );
  if (typeof globalThis.IntersectionObserver === "function") {
    if (moving.length) row.classList.add("waiting");
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      row.classList.remove("waiting");
      seen.disconnect();
      onSeen?.();
    });
    seen.observe(row);
  } else onSeen?.();
  const streak = answer?.streak ?? 0;
  return h(
    "section.you-section.chips",
    { "data-test": "account-chips" },
    h(
      "p.you-section-head",
      h("span.you-label", T.title),
      streak >= 2 ? h("span.you-muted", T.streak(streak)) : null,
    ),
    h(
      "p.chips-balance",
      { "data-test": "chips-balance" },
      T.balance(answer?.balance ?? 0),
    ),
    days.length ? h("span.chips-game", "Kubb") : null,
    h(
      "div.chips-today",
      row,
      h(
        "span.you-muted",
        paid === 0 ? T.fresh(of) : left > 0 ? T.left(left) : T.down(of),
      ),
    ),
    days.length
      ? h(
          "ul.chips-modes",
          days.map((d: Record<string, any>) =>
            h(
              "li",
              { "data-test": "chips-mode", "data-mode": d.id },
              h("span.chips-game", d.name),
              h("span.you-muted", chipGamesLeft(d.left, d.paid)),
            ),
          ),
        )
      : null,
    recent.length
      ? h(
          "ul.you-rows",
          recent.map((p) => paymentRow(p, badgeName, emoteName)),
        )
      : // (chips whose payment is no longer among the newest listed)
        (answer?.balance ?? 0) > 0
        ? null
        : h("p.you-empty", T.empty),
  );
}
