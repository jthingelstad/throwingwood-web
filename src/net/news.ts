// News for the signed-in player (web 3.2; backend/api/API.md "Gifts"): the gifts of
// chips and emotes the api has paid the account and the player has not seen yet. The
// home shows them once in the gift card (src/ui/look/gift.tsx); seen on any device, they
// are seen on every one.
//
//   const n = newsApi({ base })
//   await n.mine()        { news: [{ id, kind, chips, emote, title, message, at }],
//                         balance }, or null signed out
//   await n.seen(ids)     the same answer, those gifts marked seen
//   giftsOf(answer)       the answer's gifts, in its order (oldest first), only those
//                         this page can show
import type { GiftNews } from "./api-answers.ts";
import type { ApiAnswers } from "./api-answers.ts";
import { apiCall, ApiError } from "./api.ts";

export function newsApi({
  base,
  fetch = globalThis.fetch,
}: {
  base?: any;
  fetch?: (...args: any[]) => any;
}) {
  const call = <T extends keyof ApiAnswers>(path: string, opts: any = {}) =>
    apiCall<ApiAnswers[T]>({
      base,
      call: path,
      fetch,
      credentials: "same-origin",
      ...opts,
    });
  return {
    async mine() {
      try {
        return await call<"GET /account/news">("account/news");
      } catch (err) {
        if (err instanceof ApiError && err.code === "signed-out") return null;
        throw err;
      }
    },
    seen: (ids: string[]) =>
      call<"POST /account/news/seen">("account/news/seen", {
        method: "POST",
        body: { ids: [...ids] },
      }),
  };
}

// backend/api/gifts.ts GIFT_ID
const ID = /^[a-z0-9][a-z0-9-]{0,23}$/;

// A gift the card can show: an id, and chips or an emote to show
export function giftsOf(answer: Record<string, any> | null) {
  const list = Array.isArray(answer?.news) ? answer.news : [];
  return list.filter(
    (n: GiftNews) =>
      n &&
      n.kind === "gift" &&
      typeof n.id === "string" &&
      ID.test(n.id) &&
      ((Number.isSafeInteger(n.chips) && n.chips > 0) ||
        (typeof n.emote === "string" && n.emote)),
  );
}
