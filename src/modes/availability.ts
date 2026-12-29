// Which modes this page offers (docs/MODES.md "Who may open one"). A 4.x page offers every
// mode it carries, to everybody, and takes away only those the last good `GET /modes` said
// are paused (`disabled`), kept on the device and good for MODES_FRESH_MS to the pages
// opened after it, as the home's own is (src/net/home.ts). No answer, an old server's or an error
// hides nothing. The build before 4.0 goes by the account's own list.
import { apiCall } from "../net/api.ts";
import { MODES_FRESH_MS } from "../net/home.ts";
import { prefs } from "../game/prefs.ts";
import { modeIds, modesFor } from "./index.ts";
import { finishedModeGames } from "./saves.ts";

export function publicModes(reply: Record<string, any> | null | undefined) {
  if (reply?.engine !== "4.1") return null;
  const ids = modeIds();
  const known = (list: any[]) =>
    Array.isArray(list) && list.every((id) => ids.includes(id));
  if (![reply.public, reply.disabled, reply.beta].every(known)) return null;
  return {
    engine: "4.1",
    public: ids.filter(
      (id) => reply.public.includes(id) && !reply.disabled.includes(id),
    ),
    disabled: ids.filter((id) => reply.disabled.includes(id)),
    beta: ids.filter((id) => reply.beta.includes(id)),
  };
}

export function availability({
  stage4,
  base,
  store = prefs,
  ask = apiCall,
  online = () => globalThis.navigator?.onLine !== false,
  // the home's one call has the modes too (src/net/home.ts modes): asked before our own
  first = (own) => own(),
  now = () => Date.now(),
}: {
  stage4?: any;
  base?: any;
  store?: any;
  ask?: (...args: any[]) => any;
  online?: (...args: any[]) => any;
  first?: (own: () => Promise<any>) => Promise<any>;
  now?: () => number;
}) {
  let latest = stage4 && publicModes(store.get("publicModes"));
  let reading: any;
  // (a clock set back makes it old, never good for longer)
  const fresh = () => {
    const age = now() - store.get("publicModesAt", 0);
    return !!latest && age >= 0 && age < MODES_FRESH_MS;
  };
  // `kept`: a page opening takes the last answer while it is fresh. Before a new game, and
  // back online, the api is asked.
  function refresh({ kept = false } = {}) {
    if (!stage4 || !base() || !online()) return Promise.resolve();
    if (!reading)
      reading = first(() =>
        kept && fresh()
          ? Promise.resolve(null)
          : ask({ base: base(), call: "modes", timeoutMs: 2500 }),
      )
        .then((reply: Record<string, any> | null) => {
          const safe = publicModes(reply);
          if (!safe) return;
          latest = safe;
          store.set("publicModes", safe);
          store.set("publicModesAt", now());
        })
        .catch(() => {})
        .finally(() => {
          reading = null;
        });
    return reading;
  }
  const disabled = (id: string | null) =>
    latest?.disabled?.includes(id) === true;
  const visible = (account: Record<string, any> | null) => {
    if (!stage4) return modesFor(account);
    return modeIds().filter((id) => !disabled(id));
  };
  const returning = () =>
    !stage4 ||
    store.get("throwsMade", 0) > 0 ||
    store.get("handProgress")?.finished === true ||
    store.get("playedMatch") === true ||
    modeIds().some((id) => finishedModeGames(id, store).length > 0);
  const present = (mod: Record<string, any>) => {
    if (!stage4) return mod;
    // Preserve the module's live translated getters.
    return Object.create(mod, {
      beta: {
        value:
          mod.betaOnRelease === true || latest?.beta?.includes(mod.id) === true,
      },
    });
  };
  return { refresh, visible, returning, disabled, present };
}
