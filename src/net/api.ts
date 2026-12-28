// The api function over plain HTTPS (backend/api/API.md): everything that is not live
// play. A report (src/net/report.ts), a match played in this browser (src/net/record.ts),
// a pitch's kept replay (src/replay/fetch.ts) and a shared match (src/net/share.ts). On the site the base is `/api` on its own origin, so
// the CSP's `connect-src 'self'` covers it (docs/CLIENT.md "Talking to the servers").
//
//   const answer = await apiCall({ base: config.apiUrl, call: "report", body: { r } });
//   const kept = await apiCall({ base, call: "replay", query: { pitch: code } });
//
// Resolves the answer's JSON. Rejects an ApiError whose code is the function's `error`
// (bad-message, bad-pitch, forbidden, not-found, method, too-big, failed, unavailable),
// too-many for a 429 without one (nothing of ours ran: Lambda had no room for the call,
// or the site's web ACL refused it), or timeout, closed (no answer at all), unavailable
// (no base here).
//
// A 429 without a code is asked again, a write too, since the function never saw it:
// after BUSY_WAITS_MS, inside the call's own timeout. A home that opens asks for about
// ten things at once, and Lambda runs only a few of them side by side.

// About how long to wait before each new try of a call there was no room for. Each wait is
// half to one and a half times this, so calls refused together do not come back together.
export const BUSY_WAITS_MS = [300, 900, 2000];

const BACKSLASH = String.fromCharCode(92);

// The player's time zone, sent on every signed-in call to the page's own /api: the api
// keeps it for the day chips run in (backend/api/API.md "Chips"), and a shared pitch's
// match is paid without any call from this page. Only to a relative base, the page's
// own origin, where a header needs no CORS preflight.
export const ZONE_HEADER = "x-throwing-wood-tz";

// The browser's IANA zone ("America/Chicago"), or null where it cannot say.
export function localZone(intl: any = globalThis.Intl) {
  try {
    const z = intl?.DateTimeFormat?.().resolvedOptions?.().timeZone;
    return typeof z === "string" && z.length > 0 && z.length <= 64 ? z : null;
  } catch {
    return null;
  }
}

export function zoneHeaders(intl: any = globalThis.Intl) {
  const z = localZone(intl);
  return z ? { [ZONE_HEADER]: z } : {};
}

// One device in use (backend/api/API.md "The device in use"): sent on every signed-in
// call to the page's own /api, so the api may refuse this browser's acts with
// `409 active-elsewhere` while another device holds the account (USE HERE takes it).
export const ACTIVE_HEADER = "x-throwing-wood-active";

// Only the 4.0 client understands public modes. The shipping 3.x client and
// anonymous calls keep their current account view.
let modesClient = false;
export function usePublicModes(on: boolean) {
  modesClient = on === true;
}

// Hears every write (any call but GET) the page sends with its sign-in cookie, once
// answered: { call, method, answer } (src/net/read-cache.ts forgets its kept answers).
const writes = new Set<any>();
// POSTs that change nothing of the account's: a private reference kept out of the URL,
// and the signed card a pitch is joined with
const READS_BY_POST = new Set([
  "account/chips/match",
  "account/games/match",
  "account/card-token",
]);
export function onWrite(fn: (...args: any[]) => any) {
  writes.add(fn);
  return () => writes.delete(fn);
}
function wrote(
  call: string,
  method: string,
  answer: Record<string, any> | null,
) {
  for (const fn of [...writes])
    try {
      fn({ call, method, answer });
    } catch {
      /* a listener's own trouble is not the call's */
    }
}

export class ApiError extends Error {
  declare code: any;
  declare status: any;
  declare body: any;

  // body: the refusal's other fields, as the api sent them ({} when none), such as a
  // typed name's `why`, `suggestions` and `picker` (backend/api/API.md "Typed names")
  constructor(
    code: string,
    message: string,
    status: any = null,
    body: any = {},
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.body = body;
  }
}

// JSON with everything above "~" escaped: its length is its size in bytes, which is
// what the function's limits count.
export function asciiJson(value: any) {
  return JSON.stringify(value).replace(
    /[^\x00-\x7e]/g,
    (c) => BACKSLASH + "u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

// The call's URL: `base` is "/api" on the site, or a full http(s) URL (a test server).
export function apiUrlFor(base: string, call: string, query: any = null) {
  const root = String(base).replace(/\/+$/, "");
  const q = query
    ? `?${new URLSearchParams(
        Object.entries(query).filter(([, v]) => v != null),
      )}`
    : "";
  return `${root}/${call}${q}`;
}

// What a call answers is the caller's to say, from api-answers.ts:
// apiCall<ApiAnswers["GET /tag/{tag}"]>({ ... }). It is what the api says it sends, not
// a promise that it did.
export async function apiCall<T = any>({
  base,
  call,
  method = null,
  body = undefined,
  query = null,
  fetch = globalThis.fetch,
  timeoutMs = 15000,
  // "omit" for every call but the account's, which carry the sign-in cookie on the
  // page's own origin (src/net/account.ts: "same-origin")
  credentials = "omit",
  // more request headers
  headers = {},
  // the waits before asking again when there was no room (above); [] never asks again
  busyWaitsMs = BUSY_WAITS_MS,
  random = Math.random,
}: {
  base?: any;
  call?: any;
  method?: any;
  body?: any;
  query?: any;
  fetch?: (...args: any[]) => any;
  timeoutMs?: number;
  credentials?: string;
  headers?: any;
  busyWaitsMs?: any;
  random?: (...args: any[]) => any;
}): Promise<T> {
  if (!base || !fetch)
    throw new ApiError("unavailable", "The server cannot be reached here.");
  const verb = method ?? (body === undefined ? "GET" : "POST");
  const ctl =
    typeof AbortController === "function" ? new AbortController() : null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl?.abort();
  }, timeoutMs);
  const ask = () =>
    fetch(apiUrlFor(base, call, query), {
      method: verb,
      headers: {
        ...(credentials === "same-origin" && String(base).startsWith("/")
          ? { ...zoneHeaders(), [ACTIVE_HEADER]: "1" }
          : {}),
        ...(modesClient && credentials === "same-origin" && base === "/api"
          ? { "x-throwing-wood-modes": "4.1" }
          : {}),
        ...headers,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : asciiJson(body),
      signal: ctl?.signal,
      credentials,
      cache: "no-store",
    });
  let res;
  let data: any = null;
  try {
    for (let tries = 0; ; tries++) {
      res = await ask();
      data = null;
      if (res.status !== 204)
        try {
          data = await res.json();
        } catch {
          data = null;
        }
      if (
        res.status !== 429 ||
        typeof data?.error === "string" ||
        tries >= busyWaitsMs.length
      )
        break;
      await new Promise((done) =>
        setTimeout(done, busyWaitsMs[tries] * (0.5 + random())),
      );
      if (timedOut) break;
    }
  } catch {
    throw timedOut
      ? new ApiError("timeout", "No answer from the server.")
      : new ApiError("closed", "Could not reach the server.");
  } finally {
    clearTimeout(timer);
  }
  // 204, no body (the account's sign out and delete): an empty answer
  const signedWrite =
    verb !== "GET" &&
    credentials === "same-origin" &&
    (!READS_BY_POST.has(call) || !res.ok);
  if (res.status === 204) {
    if (signedWrite) wrote(call, verb, {});
    return {} as T;
  }
  // a write the api refused may still have changed something (a purchase that ran
  // out of chips has not, but a signed-out one has ended the session): heard either way
  if (signedWrite) wrote(call, verb, res.ok ? data : null);
  if (res.ok && data && typeof data === "object") return data;
  const code =
    typeof data?.error === "string"
      ? data.error
      : res.status === 429
        ? "too-many"
        : res.status >= 500
          ? "unavailable"
          : "failed";
  throw new ApiError(
    code,
    typeof data?.message === "string" ? data.message : `HTTP ${res.status}`,
    res.status,
    data && typeof data === "object" && !Array.isArray(data) ? data : {},
  );
}
