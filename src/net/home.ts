// What the game's home shows, in one call (backend/api/API.md "Home in one call"):
// GET account/home answers the account, the modes, the chips with the gifts not seen,
// both badge lists, the pitches and the first page of every mode's games. Before it a
// home that opened sent 13 calls or more, and the api runs only a few side by side.
//
//   const home = homeCall({ base })
//   home.start()       ask, unless the last answer is not five minutes old: the reads the home makes next ("account",
//                      "account/chips", "account/badges": src/net/read-cache.ts) wait
//                      for this answer and send nothing of their own
//   await home.part(name, own)
//                      that part of the answer. own() is asked instead where the answer
//                      has no such part (null: the api could not read it), where the api
//                      has no such call (404), or once the answer is old or was for
//                      another account (`whose`), or a write has gone out since it was
//                      asked for (chips spent, a gift opened)
//   home.modes(own)    the modes in it, good for five minutes
//   home.setBackyard(b) the player hid or opened their Backyard: the answer follows
//   home.follow(id)    the account the page has now: another than the answer's asks again
//
// An api that is busy or down is not asked the thirteen calls instead: the parts fail
// as their own calls would, and the home stays as it is.
import type { Account, ApiAnswers, Backyard, Home } from "./api-answers.ts";
import { apiCall, ApiError, onWrite } from "./api.ts";
import { isPitchCode } from "./finding.ts";
import { type ReadCache, reads } from "./read-cache.ts";

export const HOME_FRESH_MS = 20_000;
export const MODES_FRESH_MS = 5 * 60_000;

// (a prime may load a part again once it knows whose it is: the same answer)
const once = (load: () => Promise<any>) => {
  let got: Promise<any> | null = null;
  return () => (got ??= load());
};
type Parts = Omit<Home, "account" | "modes">;

export function homeCall({
  base,
  fetch = globalThis.fetch,
  cache = reads(),
  now = Date.now,
  written = onWrite,
}: {
  base?: any;
  fetch?: (...args: any[]) => any;
  cache?: ReadCache;
  now?: () => number;
  written?: typeof onWrite;
}) {
  let asked: Promise<Home | null> | null = null; // null: the api has no such call
  let at = 0;
  let known: Home | null = null; // the answer, once it is in
  let behind = false; // a write went out after it was asked for
  // (the language is the page's own setting, in no part: afterWrite in read-cache.ts)
  written(({ call }: { call?: string } = {}) => {
    if (call !== "account/language") behind = true;
  });

  const own = <T extends keyof ApiAnswers>(call: string, query?: any) =>
    apiCall<ApiAnswers[T]>({
      base,
      call,
      query,
      fetch,
      credentials: "same-origin",
    });
  const signedOut = (err: any) => {
    if (err instanceof ApiError && err.code === "signed-out") return null;
    throw err;
  };

  // The You tab's pitches, whatever is played on them
  async function pitchesOf(answer: Promise<Home | null>) {
    const home = await answer;
    if (home && !home.account) return [];
    const list =
      home?.pitches ??
      (
        await own<"GET /account/pitches">("account/pitches", {
          variant: "any",
        })
      ).pitches;
    return (list ?? []).filter((p) => isPitchCode(p?.code));
  }

  function ask() {
    at = now();
    behind = false;
    const p: Promise<Home | null> = own<"GET /account/home">(
      "account/home",
    ).then(
      (home) => {
        at = now();
        if (asked === p) known = home;
        return home;
      },
      (err) => {
        if (err?.status === 404) return null;
        if (asked === p) asked = null;
        throw err;
      },
    );
    p.catch(() => {}); // whoever reads a part hears it
    asked = p;
    known = null;
    return p;
  }

  async function part<K extends keyof Parts, T = NonNullable<Parts[K]>>(
    name: K,
    direct: () => Promise<T>,
    { whose = undefined }: { whose?: string } = {},
  ): Promise<NonNullable<Parts[K]> | T> {
    if (!asked || behind || now() - at >= HOME_FRESH_MS) return direct();
    const home = await asked;
    if (!home || behind || (whose !== undefined && home.account?.id !== whose))
      return direct();
    return (home[name] as NonNullable<Parts[K]>) ?? direct();
  }

  function start() {
    if (!base || (asked && now() - at < MODES_FRESH_MS)) return;
    const answer = ask();
    const readPart = (name: "chips" | "badges", call: string, query?: any) =>
      answer.then(async (home) => {
        if (home && !home.account) return null;
        return home?.[name] ?? (await own(call, query).catch(signedOut));
      });
    const parts: [string, () => Promise<any>][] = [
      [
        "account/chips",
        () => readPart("chips", "account/chips", { variant: "any" }),
      ],
      ["account/badges", () => readPart("badges", "account/badges")],
      ["account/pitches", () => pitchesOf(answer)],
    ];
    cache.prime(
      "account",
      async (): Promise<Account | null> => {
        const home = await answer;
        if (home) return home.account ?? null;
        return own<"GET /account">("account").then(
          (a) => a.account ?? null,
          signedOut,
        );
      },
      {
        scopeOf: (a: Account | null) => a?.id ?? null,
        also: parts.map(([k, load]) => [k, once(load)]),
      },
    );
  }

  return {
    start,
    part,
    // the modes this page may offer: the answer's, or its own call
    async modes(direct: () => Promise<any>) {
      if (!asked) return direct();
      start();
      return (await asked)?.modes ?? direct();
    },
    setBackyard(backyard: Backyard) {
      if (known?.account) known.backyard = backyard;
    },
    // (signed out there is nothing more to ask; one still on its way is waited for)
    follow(id: string | null) {
      if (!id || !known || known.account?.id === id) return;
      asked = null;
      start();
    },
  };
}
export type HomeCall = ReturnType<typeof homeCall>;
