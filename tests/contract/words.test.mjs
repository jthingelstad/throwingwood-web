// The words contract (contract/README.md): contract/words.json must be what
// tools/contract.mjs makes from the web's modules today, so the Apple apps and Android test
// their words against the web's real ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { message, messages } from "../../src/game/messages.ts";
import { LANGUAGES } from "../../src/languages/index.ts";
import { handWords } from "../../src/game/hand.ts";
import {
  ABOUT_FILE,
  about,
  API_DEVICE_PLATFORMS,
  API_FRONTS,
  CONTRACT_FILE,
  contract,
  MANIFEST,
  manifest,
  numbers,
} from "../../tools/contract.mjs";

const TRANSLATED = LANGUAGES.filter((code) => code !== "en");

test("contract/words.json is the web's words (node tools/contract.mjs write)", () => {
  assert.equal(readFileSync(MANIFEST, "utf8"), manifest());
  assert.equal(readFileSync(CONTRACT_FILE, "utf8"), contract());
});

test("About credits the same people with the same links in every language", () => {
  assert.equal(readFileSync(ABOUT_FILE, "utf8"), about());
  const { languages } = JSON.parse(readFileSync(ABOUT_FILE, "utf8"));
  assert.deepEqual(Object.keys(languages), LANGUAGES);
  const kinds = (blocks) => blocks.map((b) => b.kind);
  const links = (blocks) =>
    blocks.map((b) => b.parts.flatMap((p) => p.href ?? []));
  const text = (blocks) =>
    blocks.flatMap((b) => b.parts.map((p) => p.text)).join("");
  for (const tag of LANGUAGES) {
    assert.deepEqual(kinds(languages[tag]), kinds(languages.en), tag);
    assert.deepEqual(links(languages[tag]), links(languages.en), tag);
    assert.doesNotMatch(text(languages[tag]), /[[\]{}]|\]\(/, tag);
    for (const name of [
      "Andy Terveer",
      "Quinn Chrest",
      "Tom Keekley",
      "Jim Bernard",
      "Sören Wallin",
    ])
      assert.ok(text(languages[tag]).includes(name), `${tag}: ${name}`);
  }
});

// The api's names, as the contract writes them, are the ones the api takes: the fronts
// through backend/api/product.ts's frontOf (a Steam build's is "steam" since
// 2026-12-21; any other tag is "other"), and the device platforms as backend/api/API.md "Devices" lists them.
test("the contract's api names are the api's", async () => {
  const { frontOf } = await import("../../backend/api/product.ts");
  const words = JSON.parse(readFileSync(CONTRACT_FILE, "utf8"));
  assert.deepEqual(words.api.fronts, [...API_FRONTS]);
  const { ERROR_OSES } = await import("../../src/net/errors.ts");
  assert.deepEqual(words.api.errorOses, [...ERROR_OSES]);
  for (const f of API_FRONTS) assert.equal(frontOf(f), f, f);
  assert.equal(frontOf("playdate"), "other");
  const api = readFileSync("backend/api/API.md", "utf8");
  assert.ok(
    api.includes(
      "`platform` (" +
        API_DEVICE_PLATFORMS.map((p) => "`" + p + "`").join(", ") +
        ")",
    ),
    "API.md names the device platforms the contract writes",
  );
});

test("the contract's numbers are the web's own tunes", () => {
  const words = JSON.parse(readFileSync(CONTRACT_FILE, "utf8"));
  assert.deepEqual(words.numbers, numbers());
  assert.equal(words.numbers.aim.hz, 15);
  assert.equal(words.numbers.pitch.retryJitter, 0.25);
  assert.equal(words.numbers.emotes.cooldownMs, 2000);
});

test("localized messages retain their English labels and named values in each form", () => {
  const partial = handWords({ power: message("timedHand.power", {}, "sv-SE") });
  assert.equal(partial("power"), "KRAFT");
  assert.equal(partial("release"), "RELEASE");
  const words = JSON.parse(readFileSync(CONTRACT_FILE, "utf8"));
  for (const [id, text] of Object.entries(words.timedHand)) {
    assert.equal(message("timedHand." + id), text);
  }
  assert.equal(message("active.failed"), words.active.failed);
  for (const [id, { locales, placeholders, context }] of Object.entries(
    messages,
  )) {
    assert.ok(context, id);
    for (const lang of TRANSLATED)
      assert.ok(locales[lang]?.other, lang + " " + id);
    for (const forms of Object.values(locales)) {
      assert.ok(forms.other, id);
      for (const text of Object.values(forms)) {
        assert.deepEqual(
          Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort(),
          Object.keys(placeholders).sort(),
          id,
        );
      }
    }
  }
  assert.equal(message("baseball.runs", { count: 1 }), "1 run");
  assert.equal(message("baseball.runs", { count: 1 }, "es-AR"), "1 carrera");
  assert.equal(message("baseball.runs", { count: 2 }, "es"), "2 carreras");
  assert.equal(message("timedHand.power", {}, "es-US"), "POTENCIA");
  assert.equal(message("baseball.runs", { count: 0 }), "0 runs");
  assert.equal(message("baseball.runs", { count: 3 }, "de-AT"), "3 Runs");
  assert.equal(
    message("baseball.final", { a: 3, b: 12 }, "sv-SE"),
    "Slutresultat, 3 mot 12",
  );
  assert.equal(message("timedHand.power", {}, "fi-FI"), "POWER");
  assert.throws(() => message("baseball.final", { a: 3 }), /integer b/);
});

test("screen phrases keep every substitution and agree with existing prompts", () => {
  const { phrases } = JSON.parse(readFileSync(CONTRACT_FILE, "utf8"));
  const tokens = (text) =>
    Array.from(text.matchAll(/\{(\w+)\}/gu), ([_, name]) => name).sort();
  for (const [english, translations] of Object.entries(phrases)) {
    assert.ok(english.trim());
    for (const lang of TRANSLATED) {
      const translated = translations[lang];
      assert.ok(translated?.trim(), lang + " " + english);
      assert.deepEqual(
        tokens(translated),
        tokens(english),
        lang + " " + english,
      );
      assert.equal(
        translated.startsWith(" "),
        english.startsWith(" "),
        english,
      );
      assert.equal(translated.endsWith(" "), english.endsWith(" "), english);
    }
  }
  for (const { locales } of Object.values(messages)) {
    const entry = phrases[locales.en.other];
    if (entry)
      for (const lang of TRANSLATED)
        assert.equal(entry[lang], locales[lang].other, locales.en.other);
  }
});

test("local badge and emote catalogs include translated labels and descriptions", () => {
  const { phrases } = JSON.parse(readFileSync(CONTRACT_FILE, "utf8"));
  const catalog = (path) => JSON.parse(readFileSync(path, "utf8"));
  const badges = catalog("src/badges/badges-over.json");
  const modes = catalog("src/badges/mode-badges.json");
  const check = (s) => assert.ok(Object.hasOwn(phrases, s), s);
  for (const row of [...badges.badges, ...modes.badges]) {
    check(row.name);
    check(row.words);
  }
  for (const name of Object.values(badges.families)) check(name);
  for (const { name, motion } of catalog("public/art/emotes/catalog.json")
    .emotes) {
    check(name);
    check(motion);
  }
});

test("throw feedback distinguishes a good throw from enabling a switch", () => {
  const { phrases } = JSON.parse(readFileSync(CONTRACT_FILE, "utf8"));
  assert.equal(phrases["POWER ON"].es, "POTENCIA CORRECTA");
  assert.equal(phrases["ARC ON"].es, "ARCO JUSTO");
  for (const [language, verdict] of [
    ["sv", "RÄTT"],
    ["de", "PASST"],
  ]) {
    for (const label of ["POWER", "ARC"]) {
      assert.equal(
        phrases[label + " ON"][language],
        phrases[label][language] + " " + verdict,
      );
    }
    assert.notEqual(phrases.ON[language], verdict);
  }
});
