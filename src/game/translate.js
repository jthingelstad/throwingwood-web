// Only UI copy belongs here. Never pass a player name, pitch name, identifier,
// wire value or arbitrary page text through the phrase catalog.
import { language } from "./language.js";
import phrases from "./phrases.json" with { type: "json" };
import sentences from "./sentences.json" with { type: "json" };
import extras from "./game-words.json" with { type: "json" };

const lookup = (text) =>
  Object.hasOwn(extras, text)
    ? extras[text]
    : Object.hasOwn(phrases, text)
      ? phrases[text]
      : null;

// Buttons often use the same caption in caps. Prefer the exact translation
// (including domain-specific labels) before matching a title-case variant.
const upper = new Map();
for (const entries of [phrases, extras]) {
  for (const [key, words] of Object.entries(entries)) {
    if (/^[A-Z]/.test(key)) upper.set(key.toUpperCase(), words);
  }
}

export function phrase(text, context = null) {
  const code = language.code;
  if (code === "en" || typeof text !== "string") return text;
  if (context) {
    const choice = extras[context + "." + text]?.[code];
    if (choice) return choice;
  }
  return (
    lookup(text)?.[code] ??
    upper.get(text)?.[code]?.toLocaleUpperCase(code) ??
    text
  );
}

// Tagged templates bind the source sentence before inserting arguments. A
// name, even one containing braces or matching a caption, is always literal.
const keys = new WeakMap();
export function sentence(strings, ...values) {
  const code = language.code;
  if (code !== "en") {
    let key = keys.get(strings);
    if (!key) {
      key = strings.reduce(
        (s, chunk, index) => s + "{" + (index - 1) + "}" + chunk,
      );
      keys.set(strings, key);
    }
    const form = sentences[key]?.[code] ?? lookup(key)?.[code];
    if (form != null)
      return form.replace(/\{(\d+)\}/g, (_, i) => String(values[i]));
  }
  return values.reduce(
    (s, value, index) => s + String(value) + strings[index + 1],
    strings[0],
  );
}

// These modules export long-lived tables of labels. Translate each caption
// at read time so changing Language does not require reloading the game.
// Explicit columns keep the option values untouched in [id, label] rows.
export function wordTable(table, fields = Object.keys(table)) {
  for (const key of fields) {
    const { value } = Object.getOwnPropertyDescriptor(table, key) ?? {};
    if (typeof value === "string")
      Object.defineProperty(table, key, { get: () => phrase(value) });
  }
  return table;
}

export const wordRows = (rows, fields = [1]) =>
  rows.map((row) => wordTable(row, fields));

export const localeFor = (english) =>
  language.code === "en" ? english : language.code;

// Numeric display fragments only. The game already chose the precision
// (tenths, hundredths or a photo finish). Preserve every trailing zero.
export const decimal = (value) =>
  language.code === "en" ? String(value) : String(value).replace(".", ",");

export function placeNumber(n, english, context) {
  if (language.code === "es") {
    if (context === "badge") return String(n);
    return n + (context === "inning" ? ".ª" : ".º");
  }
  if (language.code === "de") return n + ".";
  if (language.code === "sv")
    return (
      n + ([1, 2].includes(n % 10) && ![11, 12].includes(n % 100) ? ":a" : ":e")
    );
  return english;
}
