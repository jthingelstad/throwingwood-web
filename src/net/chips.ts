// Chips on the web (3.0; Jamie, 2026-12-13): what a signed-in player earns by playing.
// The api keeps and pays them (backend/api/API.md "Chips"), from the day it went out
// and whatever the switch says; the page shows them only while socialOn("chips"), or
// to an account the api says may see them first (`preview`). Today they are only a
// balance; later they buy looks.
//
//   const c = chipsApi({ base })
//   await c.mine()       { balance, today: { paid, of, until }, streak, zone, recent,
//                        preview, modes: [{ variant, today, streak }], payments }, or
//                        null signed out. `today`, `streak` and `recent` are Kubb's
//                        alone; `payments` is `recent` with the game modes' among them
//   (every signed-in call to the page's /api carries the player's time zone:
//   src/net/api.ts zoneHeaders; the day of chips runs midnight to midnight there)
//   chipsShown(answer, on)  whether the profile shows them
import type { ApiAnswers } from "./api-answers.ts";
import {
  apiCall,
  ApiError,
  zoneHeaders,
  localZone,
  ZONE_HEADER,
} from "./api.ts";
import { type ReadCache, reads } from "./read-cache.ts";

export { zoneHeaders, localZone, ZONE_HEADER };

export function chipsApi({
  base,
  fetch = globalThis.fetch,
}: {
  base?: any;
  fetch?: (...args: any[]) => any;
}) {
  return {
    async match(body: Record<string, any>) {
      try {
        return await apiCall<ApiAnswers["POST /account/chips/match"]>({
          base,
          fetch,
          call: "account/chips/match",
          body,
          credentials: "same-origin",
        });
      } catch (err) {
        if (
          err instanceof ApiError &&
          ["signed-out", "account-changed"].includes(err.code)
        )
          return null;
        throw err;
      }
    },
    // { cached: true, onFresh }: the kept answer at once (src/net/read-cache.ts)
    async mine({
      cached = false,
      onFresh = null,
      cache = reads(),
    }: { cached?: boolean; onFresh?: any; cache?: ReadCache } = {}) {
      const ask = async () => {
        try {
          return await apiCall<ApiAnswers["GET /account/chips"]>({
            base,
            call: "account/chips",
            query: { variant: "any" },
            fetch,
            credentials: "same-origin",
          });
        } catch (err) {
          if (err instanceof ApiError && err.code === "signed-out") return null;
          throw err;
        }
      };
      return cache.read("account/chips", ask, { onFresh, wait: !cached });
    },
  };
}

// The profile shows chips while the switch is on, or for a preview account.
export function chipsShown(answer: Record<string, any> | null, on: boolean) {
  return (
    !!answer && typeof answer === "object" && (on || answer.preview === true)
  );
}
