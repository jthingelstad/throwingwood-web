// Accounts (Throwing Wood 2.1, behind socialOn("accounts"): src/net/social.ts): the
// api's account routes, on the page's own origin, carrying the sign-in cookie
// (`__Host-tw_session` on play.throwingwood.com, `tw_session` on the local stand-in;
// HttpOnly, so this page never reads it). backend/api/API.md "Accounts" is the
// contract; nothing here decides anything the api does not decide again.
//
// An account is an email address no other player ever sees, and a player card everyone
// on a pitch with you sees: a generated name, one of the nine scene kings and a city
// picked from a search (Jamie, 2026-12-08). Nothing on the card is typed.
//
//   const acc = accountApi({ base: config.apiUrl })
//   await acc.start({ email, turnstile, newsletter, language? })   { sent: true }
//   await acc.link(token)                  { email }      (404 expired)
//   await acc.verify({ token }) | verify({ email, code })  { account }
//   await acc.me()                         account, or null when signed out
//   await acc.saveCard({ name, king, city })  { account }
//   await acc.places(q)                    [city, ...]
//   await acc.setNewsletter(on)            { account }
//   await acc.signOut(everywhere)          {}
//   await acc.exportData()                 everything kept about the account
//   await acc.games(cursor)                { games, next }: Your games, 20 a page
//   await acc.remove()                     {}
//   await acc.confirmDevice(code)          { confirmed: true }  (404 expired; the TV's)
//
// Each rejects an ApiError (src/net/api.ts) whose code is the api's: bad-email,
// turnstile, slow-down, expired, bad-code, signed-out, bad-name, bad-king, bad-city,
// accounts-off, or the network's own (timeout, closed, unavailable).
import type { ApiAnswers } from "./api-answers.ts";
import { phrase, wordTable } from "../game/translate.ts";
import { apiCall, ApiError } from "./api.ts";
import { webPush } from "./web-push.ts";
import { counter } from "./counts.ts";
import { type ReadCache, reads } from "./read-cache.ts";

// An account this sign-in made: the api's verify answer says so in `made` (the first
// verify of an address makes the account; backend/api/API.md). An answer without it
// counts nothing.
export const madeNow = (answer: Record<string, any> | null) =>
  answer?.made === true;

// An address worth sending a code to: a name, an at sign, a domain with a dot, no spaces, at most
// 254 characters. The api checks again; this only keeps SEND off until it could work.
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@.]{2,}$/;
export const validEmail = (text: string) =>
  typeof text === "string" &&
  text.trim().length <= 254 &&
  EMAIL.test(text.trim());

// SEND is on only when the address looks right and the Turnstile check has given its
// token. There is no age question (Jamie, 2026-12-11).
export const canSend = ({
  email,
  turnstile,
}: {
  email?: any;
  turnstile?: any;
}) => validEmail(email) && !!turnstile;

// Six digits, as the mail shows them; spaces and dashes typed between are dropped.
export const cleanCode = (text: string) =>
  String(text ?? "").replace(/[\s-]/g, "");
export const validCode = (text: string) => /^\d{6}$/.test(cleanCode(text));

// The api's error codes, in the game's words (docs/SYSTEM.md "Words", Accounts).
export const ACCOUNT_WORDS = wordTable({
  "bad-email": "That does not look like an email address.",
  turnstile: "The check did not go through. Try again.",
  "slow-down": "Too many tries. Wait a few minutes and try again.",
  expired:
    "That code or link has run out. Send a new one, or start again on the TV.",
  "bad-code": "That code is not right. Check the mail and try again.",
  "signed-out": "You are signed out.",
  "bad-name": "That name cannot be used. Shuffle for another.",
  "bad-king": "Pick one of the kings.",
  "bad-city": "Pick a city from the list.",
  "accounts-off": "Accounts are not open yet.",
});
export const accountWords = (err: any) =>
  ACCOUNT_WORDS[err?.code] ??
  phrase("Could not reach the server. Check the connection and try again.");

export function accountApi({
  base,
  fetch = globalThis.fetch,
}: {
  base?: any;
  fetch?: (...args: any[]) => any;
}) {
  const call = <T extends keyof ApiAnswers>(call: string, opts: any = {}) =>
    apiCall<ApiAnswers[T]>({
      base,
      call,
      fetch,
      credentials: "same-origin",
      ...opts,
    });
  // A link, code or TV code that has run out is the api's 404 expired, and through
  // CloudFront a 404 arrives as the site's HTML /404.html (src/net/tags.ts), so on these
  // calls the status decides, never the body.
  const expiring = (answer: Promise<any>) =>
    answer.catch((err: ApiError) => {
      if (
        err instanceof ApiError &&
        err.status === 404 &&
        err.code !== "expired"
      )
        throw new ApiError("expired", err.message, 404, err.body);
      throw err;
    });
  const signedIn = (answer: Record<string, any>) => {
    if (madeNow(answer)) counter().action("account_created");
    return answer;
  };
  return {
    apple(operation: any, body: Record<string, any>) {
      const result = apiCall({
        base,
        call: "account/apple/" + operation,
        fetch,
        credentials: "same-origin",
        body,
      });
      return operation === "create" ? result.then(signedIn) : result;
    },
    startRecovery(account: Record<string, any>, email: string) {
      return call<"POST /account/recovery/start">("account/recovery/start", {
        body: { account, email },
      });
    },
    verifyRecovery(account: Record<string, any>, email: string, code: string) {
      return call<"POST /account/recovery/verify">("account/recovery/verify", {
        body: { account, email, code },
      });
    },
    checkDisconnect(account: Record<string, any>, method: string) {
      return call<"POST /account/disconnect/check">(
        "account/disconnect/check",
        { body: { account, method } },
      );
    },
    disconnect(account: Record<string, any>, method: string) {
      return call<"POST /account/disconnect">("account/disconnect", {
        body: { account, method },
      });
    },
    start({
      email,
      turnstile,
      newsletter,
      language,
    }: {
      email?: any;
      turnstile?: any;
      newsletter?: any;
      language?: any;
    }) {
      return call<"POST /account/start">("account/start", {
        body: {
          email: String(email ?? "").trim(),
          turnstile,
          newsletter: newsletter === true,
          intent: "existing",
          // the mail's language, for an address the api has none for (API.md "Language")
          ...(language ? { language } : {}),
        },
      });
    },
    link(token: string) {
      return expiring(
        call<"GET /account/link">("account/link", { query: { t: token } }),
      );
    },
    verify(args: Record<string, any>) {
      const body = args.token
        ? { token: args.token }
        : {
            email: String(args.email ?? "").trim(),
            code: cleanCode(args.code),
            intent: "existing",
          };
      return expiring(
        call<"POST /account/verify">("account/verify", { body }),
      ).then(signedIn);
    },
    create({ email, proof }: { email?: any; proof?: any }) {
      return expiring(
        call<"POST /account/create">("account/create", {
          body: { email, proof },
        }),
      ).then(signedIn);
    },
    // { cached: true }: the kept answer at once, asked again in the background, and
    // onFresh(account|null) hears a different one (src/net/read-cache.ts)
    async me({
      cached = false,
      onFresh = null,
      cache = reads(),
    }: { cached?: boolean; onFresh?: any; cache?: ReadCache } = {}) {
      const ask = async () => {
        try {
          return (await call<"GET /account">("account")).account ?? null;
        } catch (err) {
          if (err instanceof ApiError && err.code === "signed-out") return null;
          throw err;
        }
      };
      return cache.read("account", ask, {
        scopeOf: (a: Record<string, any> | null) => a?.id ?? null,
        onFresh,
        wait: !cached,
      });
    },
    saveCard({ name, king, city }: { name?: any; king?: any; city?: any }) {
      return call<"PUT /account/card">("account/card", {
        method: "PUT",
        body: { name, king, city },
      });
    },
    async places(q: string) {
      const text = String(q ?? "").trim();
      if (text.length < 2) return [];
      const r = await call<"GET /places">("places", {
        query: { q: text.slice(0, 80) },
      });
      return Array.isArray(r.places) ? r.places.slice(0, 8) : [];
    },
    async setLanguage({
      account,
      language,
      deviceLanguage,
    }: {
      account?: any;
      language?: any;
      deviceLanguage?: any;
    }) {
      const answer = await call<"PUT /account/language">("account/language", {
        method: "PUT",
        body: {
          account,
          deviceLanguage,
          ...(language === undefined ? {} : { language }),
        },
      });
      return answer.account;
    },
    setNewsletter(on: boolean) {
      return call<"PUT /account/newsletter">("account/newsletter", {
        method: "PUT",
        body: { on: on === true },
      });
    },
    // the player's Backyard with `hidden` (API.md "Backyards"), or null with no card
    async backyard() {
      const r = await call<"GET /account/home">("account/home");
      return r.backyard ?? null;
    },
    // whether this account has a game of any kind, or null when that could not be read
    async everPlayed() {
      const { games } = await call<"GET /account/home">("account/home");
      return games
        ? Object.values(games).some((page) => !!page?.games?.length)
        : null;
    },
    async hideBackyard(hidden: boolean) {
      const r = await call<"PUT /account/backyard">("account/backyard", {
        method: "PUT",
        body: { hidden: hidden === true },
      });
      return r.backyard;
    },
    // a game mode's "your turn" notices (API.md "Your turn"), on every device
    async setTurnNotices(on: boolean) {
      const r = await call<"PUT /account/turn-notices">(
        "account/turn-notices",
        {
          method: "PUT",
          body: { on: on === true },
        },
      );
      return r.account;
    },
    async signOut(everywhere = false) {
      // this browser's notifications are the account's: taken off first, while the
      // session still lets it (src/net/web-push.ts)
      await webPush({ base, fetch }).disable();
      return call("account/signout", {
        body: everywhere ? { everywhere: true } : {},
      });
    },
    exportData() {
      return call<"GET /account/export">("account/export");
    },
    // (3.0 polish) GET account/games: the account's games log, 20 a page, newest
    // first (API.md "Your games") -> { games, next }
    games(cursor: any = null) {
      return call<"GET /account/games">(
        "account/games",
        cursor ? { query: { cursor } } : {},
      );
    },
    approveSteam(code: string, account: Record<string, any>) {
      return call<"POST /account/steam/pair/approve">(
        "account/steam/pair/approve",
        { body: { code, account } },
      );
    },
    cancelSteam(code: string, account: Record<string, any>) {
      return call<"POST /account/steam/pair/cancel">(
        "account/steam/pair/cancel",
        { body: { code, account } },
      );
    },
    // A TV code grants a session only.
    confirmDevice(code: string) {
      return expiring(
        call<"POST /account/tv/confirm">("account/tv/confirm", {
          body: { code },
        }),
      );
    },
    remove() {
      return call("account", { method: "DELETE" });
    },
  };
}

// The sign-in link's token, from the /signin/ page's address (#t=<token>), or null.
export function linkToken(hash = globalThis.location?.hash ?? "") {
  const t = new URLSearchParams(String(hash).replace(/^#/, "")).get("t");
  return t && /^[A-Za-z0-9._~-]{16,512}$/.test(t) ? t : null;
}

// A city as the card shows it: "Saint Paul, Minnesota, United States".
export const cityText = (city: Record<string, any> | null) =>
  city
    ? [city.name, city.region, city.country]
        .filter((p) => typeof p === "string" && p)
        .join(", ")
    : "";
