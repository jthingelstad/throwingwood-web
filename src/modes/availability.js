// Account grants stay on this page. Only the public reply can populate the
// offline menu; an error or an old server must not make a private grant public.
import { apiCall } from "../net/api.js";
import { prefs } from "../game/prefs.js";
import { modeIds, modesFor } from "./index.js";
import { finishedModeGames } from "./saves.js";

export function publicModes(reply) {
  if (reply?.engine !== "4.1") return null;
  const ids = modeIds();
  const known = (list) =>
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
}) {
  let latest = stage4 && publicModes(store.get("publicModes"));
  let reading;
  function refresh() {
    if (!stage4 || !base() || !online()) return Promise.resolve();
    if (!reading)
      reading = ask({ base: base(), call: "modes", timeoutMs: 2500 })
        .then((reply) => {
          const safe = publicModes(reply);
          if (!safe) return;
          latest = safe;
          store.set("publicModes", safe);
        })
        .catch(() => {})
        .finally(() => {
          reading = null;
        });
    return reading;
  }
  const disabled = (id) => latest?.disabled?.includes(id) === true;
  const visible = (account) => {
    if (!stage4) return modesFor(account);
    const personal = online() ? modesFor(account) : [];
    return modeIds().filter(
      (id) =>
        !disabled(id) &&
        (personal.includes(id) || latest?.public?.includes(id)),
    );
  };
  const returning = () =>
    !stage4 ||
    store.get("throwsMade", 0) > 0 ||
    store.get("handProgress")?.finished === true ||
    store.get("playedMatch") === true ||
    modeIds().some((id) => finishedModeGames(id, store).length > 0);
  const present = (mod) => {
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
