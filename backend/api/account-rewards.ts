import { ApiError } from "./checks.ts";
import { CHIPS_RECENT } from "./chips.ts";
import { createModeBadges } from "./mode-badges.ts";
import { createModeChips } from "./mode-chips.ts";
import { modePayments } from "./mode-games.ts";
import { variantAsked } from "./social.ts";
import type { AccountsStore, ApiRequest, Message } from "./types.ts";

// Authentication and account transactions stay with createAccounts.
export function rewardRoutes({
  badges,
  modeChecks = null,
  emotes,
  social,
  signedIn,
  takeUse,
  failed,
  store,
  now,
  within,
  limits,
  hash,
  isBetaBuild,
  json,
}: {
  badges: Record<string, any> | null;
  modeChecks?: {
    again: (...args: any[]) => any;
    ask: (...args: any[]) => any;
    look: (...args: any[]) => any;
  } | null;
  emotes: {
    buy: (...args: any[]) => any;
    cardBits: (...args: any[]) => any;
    count: (...args: any[]) => any;
    exportOf: (...args: any[]) => any;
    freeBits: string;
    mine: (...args: any[]) => any;
    open: (...args: any[]) => any;
    setFav: (...args: any[]) => any;
    top: (...args: any[]) => any;
  } | null;
  social: {
    claimed: (...args: any[]) => any;
    deviceLogged: (...args: any[]) => any;
    exportOf: (...args: any[]) => any;
    forgetDevices: (...args: any[]) => any;
    handle: (...args: any[]) => any;
    playedMost: (...args: any[]) => any;
    removeAccount: (...args: any[]) => any;
    seconds: (...args: any[]) => any;
  };
  signedIn: (...args: any[]) => any;
  takeUse: (...args: any[]) => any;
  failed: (...args: any[]) => any;
  store: AccountsStore;
  now: () => number;
  within: (...args: any[]) => any;
  limits?: any;
  hash: (...args: any[]) => any;
  isBetaBuild: (...args: any[]) => any;
  json: (...args: any[]) => any;
}) {
  const modeChips = createModeChips({ store, now });
  const modeBadges = createModeBadges({ store, now });

  // ---------- badges (badges.ts, API.md "Badges") ----------

  const badgesOn = () => {
    if (!badges) throw new ApiError("badges-off", "Badges are not open yet.");
  };

  async function badgesRoute(req: ApiRequest) {
    badgesOn();
    const { id, acct } = await signedIn(req);
    // the game modes' badges are a list of their own, for who has one (API.md "Mode
    // badges"); a client that names no mode never learns of it
    const variant = variantAsked(req, { any: true });
    if (!variant) return json(200, await badges!.mine(id));
    const modes = acct.modes ?? [];
    const asked =
      variant === "any" ? modes : modes.filter((m: string) => m === variant);
    if (!asked.length)
      throw new ApiError("variant", "Your account does not have that mode.");
    // the matches of Kubb since, and any a check could not count; answered whatever
    // happens to that
    try {
      await modeBadges.settle(id);
    } catch (error) {
      failed("mode badges", error);
    }
    return json(200, await modeBadges.mine(id, asked));
  }

  // GET account/chips (API.md "Chips"): the balance, today's matches paid and the
  // newest payments. Badge levels reached and not yet paid are paid first. A client that
  // knows the game modes asks with `variant=any`: the same answer, with each of the
  // account's modes' day and run (`modes`), and every mode's payments among Kubb's
  // (`payments`). One that names no mode is told of none.
  async function chipsRoute(req: ApiRequest) {
    badgesOn();
    const { id, acct } = await signedIn(req);
    // a game mode's day and run of wins, beside the same balance (API.md "Modes")
    const asked = variantAsked(req, { any: true });
    const variant = asked === "any" ? null : asked;
    if (variant && !acct.modes?.includes(variant))
      throw new ApiError("variant", "Your account does not have that mode.");
    try {
      await badges!.chips.payBadges(id);
    } catch (error) {
      failed("chips badges", error);
    }
    // the gifts due, and the ones not yet seen (API.md "Gifts"): a client that reads
    // its chips needs no other call to show them
    await badges!.gifts.pay(id);
    // its modes' matches still waiting for a check, whose chips are not in yet; a mode's
    // that was taken away too
    const held = [...(acct.modes ?? []), ...(acct.modesEnded ?? [])];
    await modeChecks?.look(id, variant ? [variant] : held);
    if (variant) return json(200, await modeChips.mine(id, variant));
    const mine = await badges!.chips.mine(id);
    const answer = { ...mine, news: await newsOf(id) };
    if (asked !== "any") return json(200, answer);
    const [modes, paid] = await Promise.all([
      Promise.all(
        (acct.modes ?? []).map(async (v: string) => {
          const { today, streak } = await modeChips.mine(id, v);
          return { variant: v, today, streak };
        }),
      ),
      modePayments(store, id, held, CHIPS_RECENT),
    ]);
    const payments = [...mine.recent, ...paid]
      .sort((a, b) => b.at - a.at)
      .slice(0, CHIPS_RECENT);
    return json(200, { ...answer, modes, payments });
  }

  // ---------- gifts (gifts.ts, API.md "Gifts") ----------

  // the news, or [] when it cannot be read (the chips answer never fails for it)
  async function newsOf(id: string) {
    try {
      return await badges!.gifts.news(id);
    } catch (error) {
      failed("chips news", error);
      return [];
    }
  }

  // GET account/news: the gifts due paid, then those received and not yet seen
  async function newsRoute(req: ApiRequest) {
    badgesOn();
    const { id } = await signedIn(req);
    await within("news", hash("acct", id), limits.newsPerAccountHour);
    await badges!.gifts.pay(id);
    const balance = (await store.get(`acct#${id}`, "chips"))?.balance ?? 0;
    return json(200, { news: await badges!.gifts.news(id), balance });
  }

  // POST account/news/seen { ids }: those gifts seen, on every device
  async function seenRoute(req: ApiRequest, msg: Message) {
    badgesOn();
    const { id } = await signedIn(req);
    await within("news", hash("acct", id), limits.newsPerAccountHour);
    await badges!.gifts.seen(id, msg.ids);
    const balance = (await store.get(`acct#${id}`, "chips"))?.balance ?? 0;
    return json(200, { news: await badges!.gifts.news(id), balance });
  }

  // ---------- emotes (emotes.ts, API.md "Emotes") ----------

  const emotesOn = () => {
    if (!emotes) throw new ApiError("badges-off", "Badges are not open yet.");
  };

  // GET account/emotes: what the player owns, the favorites, the prices, the balance and
  // the counts
  async function emotesRoute(req: ApiRequest) {
    emotesOn();
    const { id } = await signedIn(req);
    return json(200, await emotes!.mine(id));
  }

  // POST account/emotes/buy { id }
  async function buyRoute(req: ApiRequest, msg: Message) {
    emotesOn();
    const s = await signedIn(req);
    const { id } = s;
    await takeUse(req, s);
    return json(200, await emotes!.buy(id, msg.id));
  }

  // PUT account/emotes/fav { fav: [<id>] }
  async function favRoute(req: ApiRequest, msg: Message) {
    emotesOn();
    const { id } = await signedIn(req);
    return json(200, await emotes!.setFav(id, msg.fav));
  }

  async function claimRoute(req: ApiRequest, msg: Message) {
    badgesOn();
    const { id } = await signedIn(req);
    if (msg.forAccount !== undefined && msg.forAccount !== id)
      throw new ApiError("account-changed", "The signed-in player changed.");
    // a claim from a TestFlight build earns the beta bonus on a seat with no build of
    // its own (API.md "Chips")
    const out = await badges!.claim(id, msg, { beta: isBetaBuild(req) });
    // a seat claimed is a game played: it goes in the account's log, with its friends
    // (API.md "Your games"; following a pitch is a tap since the 3.0 polish)
    if ((out.status === 200 || out.status === 202) && out.seat) {
      await social.claimed(id, out.seat);
      await badges!.finishClaim?.(id, out.seat);
    }
    return json(out.status, out.body);
  }

  async function matchPaymentRoute(req: ApiRequest, msg: Message) {
    badgesOn();
    const { id } = await signedIn(req);
    if (msg.forAccount !== id)
      throw new ApiError("account-changed", "The signed-in player changed.");
    return json(200, await badges!.matchPayment(id, msg));
  }

  return {
    modeBadges,
    badgesRoute,
    chipsRoute,
    matchPaymentRoute,
    newsRoute,
    seenRoute,
    emotesRoute,
    buyRoute,
    favRoute,
    claimRoute,
  };
}
