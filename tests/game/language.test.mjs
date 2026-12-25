import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createLanguage,
  language,
  preferredLanguage,
} from "../../src/game/language.ts";
import {
  afterWrite,
  createReadCache,
  SCOPE_KEY,
} from "../../src/net/read-cache.ts";
import { message } from "../../src/game/messages.ts";
import { say } from "../../src/game/hand.ts";
import { SHARE_TEXT, linkWithPin } from "../../src/ui/share-pitch.ts";
import { brief, flash } from "../../src/modes/baseball/words.ts";

const tick = () => new Promise((r) => setImmediate(r));
function start({
  storage = null,
  controller = createLanguage(),
  save = async () => {
    throw new Error("offline");
  },
} = {}) {
  const cache = createReadCache({ storage });
  const settings = { language: "sv" };
  const requests = [];
  controller.start({
    cache,
    store: {
      get: (key) => settings[key],
      set: (key, v) => (settings[key] = v),
    },
    languages: ["fi-FI", "de-AT"],
    save: async (body) => {
      requests.push(body);
      return save(body);
    },
  });
  const session = (account) =>
    afterWrite(cache, { call: "account/verify", answer: { account } });
  const logout = () => afterWrite(cache, { call: "account/signout" });
  return { cache, controller, settings, requests, session, logout };
}

test("Automatic uses the first supported device language and falls back to English", () => {
  assert.equal(
    preferredLanguage(["fi-FI", null, "invalid_", "SV-fi", "de"]),
    "sv",
  );
  assert.equal(preferredLanguage(["en-NZ", "sv"]), "en");
  assert.equal(preferredLanguage(["ar", "es-MX", "en"]), "es");
  assert.equal(preferredLanguage(["es-ES", "sv"]), "es");
  assert.equal(preferredLanguage(["ar", "fi"]), "en");
  assert.equal(preferredLanguage([]), "en");
});

test("automatic reports omit the preference, tolerate offline, and wait for fresh account data", async () => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const first = start({ storage });
  first.session({ id: "A", deviceLanguage: "en" });
  const {
    controller: c,
    cache,
    requests,
    session,
    logout,
  } = start({ storage });
  cache.peek("account");
  assert.equal(c.code, "de");
  assert.equal(requests.length, 0);
  session({ id: "A", deviceLanguage: "en" });
  session({ id: "A", deviceLanguage: "en" });
  await tick();
  assert.deepEqual(requests, [{ account: "A", deviceLanguage: "de" }]);
  assert.equal(c.failed, false);
  c.deviceChanged(["sv-SE"]);
  assert.deepEqual(requests.at(-1), { account: "A", deviceLanguage: "sv" });
  session({ id: "A", language: "en" });
  c.deviceChanged(["de-DE"]);
  assert.equal(c.code, "en");
  assert.equal(requests.length, 2);
  logout();
  assert.equal(c.code, "sv");
});

test("language replies and old pickers cannot cross sign-out, another account or another tab", async () => {
  for (const how of ["logout", "switch", "tab", "wrong-response"]) {
    const data = new Map();
    const storage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    };
    const deferred = Promise.withResolvers();
    const {
      controller: c,
      cache,
      session,
      logout,
      settings,
      requests,
    } = start({ storage, save: () => deferred.promise });
    session({ id: "A", language: "en" });
    const owner = c.owner;
    const saving = c.select("de", owner);
    assert.equal(c.code, "de");
    if (how === "logout") logout();
    if (how === "switch") session({ id: "B", language: "sv" });
    if (how === "tab") data.set(SCOPE_KEY, "B");
    const account = {
      id: how === "wrong-response" ? "B" : "A",
      language: "de",
      deviceLanguage: "de",
    };
    afterWrite(cache, { call: "account/language", answer: { account } });
    deferred.resolve(account);
    await saving;
    if (how !== "wrong-response") await c.select("en", owner);
    assert.equal(
      c.code,
      how === "switch" || how === "logout" ? "sv" : "en",
      how,
    );
    assert.equal(
      cache.scope,
      how === "switch" ? "B" : how === "logout" ? null : "A",
    );
    assert.equal(settings.language, "sv");
    assert.equal(requests.length, 1);
    assert.equal(c.busy, false);
  }
});

test("a delayed automatic report cannot undo a pick or a newer profile", async () => {
  const report = Promise.withResolvers();
  const {
    controller: c,
    cache,
    session,
    requests,
  } = start({
    save: (body) =>
      body.language
        ? { id: "A", language: "en", deviceLanguage: "de" }
        : report.promise,
  });
  session({ id: "A" });
  const selected = c.select("en", c.owner);
  session({ id: "A", card: { name: "Brave Birch" } });
  await selected;
  report.resolve({ id: "A", deviceLanguage: "de" });
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(c.code, "en");
  assert.deepEqual(cache.peek("account"), {
    id: "A",
    language: "en",
    deviceLanguage: "de",
    card: { name: "Brave Birch" },
  });
});

test("the hand, score and invitations follow a live switch and keep literal names and links", () => {
  const { controller: c } = start({ controller: language });
  const name = "Kelp $& {name} Å";
  assert.equal(say("throw"), "KASTA");
  assert.equal(
    brief({ phase: "over", line: { A: { R: 0 }, B: { R: 5 } } }),
    "Slutresultat, 0 mot 5",
  );
  assert.equal(SHARE_TEXT.message(name), "Kom och spela kubb på " + name + ".");
  c.select("de", c.owner);
  assert.equal(say("release"), "LOSLASSEN");
  assert.equal(
    flash({ kind: "run", count: 2 }, {}, () => name).word,
    "2 Runs!",
  );
  assert.equal(SHARE_TEXT.title(name), name + " teilen");
  assert.equal(SHARE_TEXT.message(null), "Spiel mit mir Kubb.");
  assert.equal(
    message("sharePitch.modeMessage", { name: "Power Kubb" }, "sv"),
    "Kom och spela Power Kubb med mig.",
  );
  assert.equal(
    linkWithPin("https://example.test/p/demo", "1234"),
    "https://example.test/p/demo#pin=1234",
  );
});

test("a full store keeps the authenticated choice in memory and detects later changes from another tab", async () => {
  let persisted = "old";
  const storage = {
    getItem: (key) => (key === SCOPE_KEY ? persisted : null),
    setItem() {
      throw new Error("storage full");
    },
    removeItem() {},
  };
  const {
    controller: c,
    session,
    requests,
    cache,
  } = start({
    storage,
    save: async (body) => ({
      id: "A",
      language: body.language,
      deviceLanguage: body.deviceLanguage,
    }),
  });
  session({ id: "A", language: "en" });
  await c.select("sv", c.owner);
  assert.deepEqual(requests, [
    { account: "A", language: "sv", deviceLanguage: "de" },
  ]);
  assert.equal(cache.peek("account").language, "sv");
  assert.equal(c.failed, false);
  persisted = "new";
  await c.select("de", c.owner);
  assert.equal(requests.length, 1);
  assert.equal(c.failed, true);
});

test("the next fresh account read retries a failed device hint without writing a preference", async () => {
  let online = false;
  const {
    controller: c,
    cache,
    requests,
    session,
  } = start({
    save: async (body) => {
      if (!online) throw new Error("offline");
      return { id: "A", deviceLanguage: body.deviceLanguage };
    },
  });
  session({ id: "A" });
  await tick();
  assert.equal(c.busy, false);
  assert.equal(c.failed, false);
  assert.equal(c.choice, null);
  online = true;
  await cache.read("account", async () => ({ id: "A" }), {
    wait: true,
    scopeOf: (a) => a.id,
  });
  await tick();
  assert.deepEqual(
    requests,
    Array(2).fill({ account: "A", deviceLanguage: "de" }),
  );
  assert.deepEqual(cache.peek("account"), { id: "A", deviceLanguage: "de" });
  assert.equal(c.choice, null);
  assert.equal(c.busy, false);
});
