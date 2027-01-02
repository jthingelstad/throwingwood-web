// "Using engine" in Settings: an account given an engine on trial (docs/ENGINES.md "An
// engine on trial") picks the one its games against bots play on. Everybody else has no
// such row, and plays on the newest the site carries. Online games never follow it.
//
//   engineRow(engines, config)    { choices: [["4.4", "4.4.0"], ["", "4.3.5"]], value },
//                                 "" being the site's own, or null with nothing to choose
//   pickedEngine()                what this device picked, whoever is signed in, or null
//   trialEngine(engines)          "4.4": the one picked, while the account still has it
//                                 and the page still carries it, else null
//   pickEngine(mm)                keeps the pick on this device
import { prefs } from "./prefs.ts";
import { profileEngines } from "./profile.ts";

const KEY = "engine";

// The engines on trial here that this account was given, newest first
const given = (engines: { extra: () => string[] } | null) => {
  const own = profileEngines();
  return (engines?.extra() ?? []).filter((mm) => own.includes(mm));
};

export const pickedEngine = (store: any = prefs): string | null =>
  store.get(KEY, null);

export function trialEngine(engines: any, store: any = prefs): string | null {
  const picked = pickedEngine(store);
  return picked && given(engines).includes(picked) ? picked : null;
}

export function pickEngine(mm: string, store: any = prefs) {
  store.set(KEY, mm || null);
}

export function engineRow(
  engines: any,
  config: Record<string, any>,
  store: any = prefs,
) {
  const trials = given(engines);
  if (!trials.length) return null;
  return {
    choices: [
      ...trials.map((mm) => [mm, config.experimental[mm].version]),
      ["", config.engine],
    ],
    value: trialEngine(engines, store) ?? "",
  };
}
