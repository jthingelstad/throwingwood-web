// Account choices live only in the private account cache. The guest's
// preference remains in prefs throughout sign-in, account changes and logout.
import type { Options } from "../net/types.ts";
import { LANGUAGES } from "../languages/index.ts";
import { loadWords, wordsReady } from "./catalog.ts";
export { LANGUAGES };
const valid = (value: string | undefined) =>
  LANGUAGES.includes(value) ? value : null;

export function preferredLanguage(languages: readonly (string | null)[]) {
  if (Array.isArray(languages))
    for (const tag of languages) {
      if (typeof tag !== "string") continue;
      try {
        const language = new Intl.Locale(tag).language;
        if (valid(language)) return language;
      } catch {
        // A malformed entry should not hide the next usable preference.
      }
    }
  return "en";
}

export function createLanguage() {
  let account: any = null,
    guest: any = null,
    system = "en",
    pending: any,
    failed = false,
    missing = false; // the chosen language's words could not be had
  let verified = false,
    reporting: any = null,
    revision = 0,
    owner = 0;
  let cache: any, store: any, save: any;
  const listeners = new Set<any>();
  // The language on screen until the chosen one's words are in (catalog-page.ts).
  let spoken = "en";
  const chosen = () => choice() ?? system;
  const speak = () => (wordsReady(chosen()) ? (spoken = chosen()) : spoken);
  const tell = () => {
    speak();
    for (const fn of [...listeners]) fn();
  };
  // Each change asks for the chosen words when they are not here, so it is a new try too.
  const changed = () => {
    const code = chosen();
    missing = false;
    if (!wordsReady(code))
      loadWords(code).then((ok) => {
        if (code !== chosen()) return;
        missing = !ok;
        tell();
      });
    tell();
  };
  const choice = () =>
    pending !== undefined ? pending : account ? valid(account.language) : guest;
  const current = () => cache.sameAccount(account?.id ?? null);

  function session(value: Record<string, any> | null, fresh: boolean) {
    if ((value?.id ?? null) !== (account?.id ?? null)) {
      owner++;
      revision++;
      pending = undefined;
      verified = failed = false;
      reporting = null;
    }
    account = value?.id ? value : null;
    verified = verified || fresh;
    changed();
    report();
  }

  // Only a live session may report a fallback. This request never contains
  // a preference. An explicit pick supersedes an in-flight device report.
  function report() {
    if (
      !account ||
      !verified ||
      pending !== undefined ||
      choice() ||
      !current() ||
      reporting === system ||
      account.deviceLanguage === system
    )
      return;
    reporting = system;
    write(undefined);
  }

  async function write(value: string | undefined | null) {
    const serial = ++revision;
    const id = account.id;
    const deviceLanguage = system;
    const explicit = value !== undefined;
    if (explicit) {
      reporting = null;
      pending = value;
      failed = false;
      changed();
    }
    try {
      const saved = await save({
        account: id,
        deviceLanguage,
        ...(explicit ? { language: value } : {}),
      });
      if (serial !== revision) return;
      if (
        !current() ||
        saved?.id !== id ||
        saved.deviceLanguage !== deviceLanguage ||
        (explicit && (saved.language ?? null) !== value)
      )
        throw new Error("language was not saved");
      // Preserve other profile fields changed while this request was in flight.
      const updated: Record<string, any> = { ...account, deviceLanguage };
      if (explicit) {
        if (value) updated.language = value;
        else delete updated.language;
        pending = undefined;
      }
      reporting = null;
      cache.put("account", updated);
    } catch {
      if (serial !== revision) return;
      // A failed hint is silent. The next fresh session may retry it.
      reporting = null;
      if (!explicit) return;
      pending = undefined;
      failed = true;
      changed();
    }
  }

  return {
    start(options: Options) {
      ({ cache, store, save } = options);
      guest = valid(store.get("language"));
      system = preferredLanguage(options.languages);
      cache.watchAccount(session);
      changed();
    },
    get owner() {
      return owner;
    },
    get signedIn() {
      return !!account;
    },
    get code() {
      return speak();
    },
    // Settled once the chosen language's words are in, or after `ms` without them.
    async ready(ms = 4000) {
      const code = chosen();
      if (wordsReady(code)) return;
      let timer;
      await Promise.race([
        loadWords(code),
        new Promise((done) => (timer = setTimeout(done, ms))),
      ]);
      clearTimeout(timer);
    },
    get choice() {
      return choice();
    },
    get busy() {
      return pending !== undefined;
    },
    get failed() {
      return failed;
    },
    // Its words did not come, so the page is still in the language it was in.
    get missing() {
      return missing;
    },
    // The network is back: another try, if there is something to fetch.
    online() {
      if (missing) changed();
    },
    subscribe(fn: (...args: any[]) => any) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    deviceChanged(languages: readonly string[]) {
      const next = preferredLanguage(languages);
      if (system === next) return;
      system = next;
      reporting = null;
      changed();
      report();
    },
    select(value: string | null, openedFor: number) {
      if (
        openedFor !== owner ||
        pending !== undefined ||
        (value !== null && !valid(value))
      )
        return;
      if (!current()) {
        failed = true;
        changed();
        return;
      }
      if (value === choice() && !failed) {
        // the same language again, after its words did not come: another try
        if (missing) changed();
        return;
      }
      if (account) return write(value);
      guest = value;
      store.set("language", value);
      failed = false;
      changed();
    },
  };
}

export const language = createLanguage();
