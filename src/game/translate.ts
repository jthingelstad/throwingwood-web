// Only UI copy belongs here. Never pass a player name, pitch name, identifier,
// wire value or arbitrary page text through the phrase catalog.
import { language } from "./language.ts";
import { phrases, sentences, extras } from "./catalog.ts";
import { table } from "../languages/index.ts";

// The catalogs by caption: each one's words by language.
type Words = Record<string, Record<string, any>>;

const lookup = (text: string) =>
  Object.hasOwn(extras, text)
    ? (extras as Words)[text]
    : Object.hasOwn(phrases, text)
      ? (phrases as Words)[text]
      : null;

// Buttons often use the same caption in caps. Prefer the exact translation
// (including domain-specific labels) before matching a title-case variant.
// Made for a language when it is first spoken: its words may have just arrived.
const uppers = new Map<any, any>();
function upper(code: string) {
  if (!uppers.has(code)) {
    const caps = new Map<any, any>();
    for (const entries of [phrases, extras])
      for (const [key, words] of Object.entries(entries))
        if (/^[A-Z]/.test(key))
          caps.set(key.toUpperCase(), (words as Record<string, any>)[code]);
    uppers.set(code, caps);
  }
  return uppers.get(code);
}

export function phrase(text: string | null | undefined, context: any = null) {
  const code = language.code;
  if (code === "en" || typeof text !== "string") return text;
  if (context) {
    const choice = (extras as Words)[context + "." + text]?.[code];
    if (choice) return choice;
  }
  return (
    lookup(text)?.[code] ??
    upper(code).get(text)?.toLocaleUpperCase(code) ??
    text
  );
}

// Tagged templates bind the source sentence before inserting arguments. A
// name, even one containing braces or matching a caption, is always literal.
const keys = new WeakMap();
export function sentence(strings: TemplateStringsArray, ...values: any[]) {
  const code = language.code;
  if (code !== "en") {
    let key = keys.get(strings);
    if (!key) {
      key = strings.reduce(
        (s: string, chunk: string, index: number) =>
          s + "{" + (index - 1) + "}" + chunk,
      );
      keys.set(strings, key);
    }
    const form = (sentences as Words)[key]?.[code] ?? lookup(key)?.[code];
    if (form != null)
      return form.replace(/\{(\d+)\}/g, (_: string, i: string) =>
        String(values[i as any]),
      );
  }
  return values.reduce(
    (s, value, index) => s + String(value) + strings[index + 1],
    strings[0],
  );
}

// These modules export long-lived tables of labels. Translate each caption
// at read time so changing Language does not require reloading the game.
// Explicit columns keep the option values untouched in [id, label] rows.
export function wordTable(table: any, fields: any = Object.keys(table)) {
  for (const key of fields) {
    const { value } = Object.getOwnPropertyDescriptor(table, key) ?? {};
    if (typeof value === "string")
      Object.defineProperty(table, key, { get: () => phrase(value) });
  }
  return table;
}

export const wordRows = (rows: (number | string)[][], fields = [1]) =>
  rows.map((row: (number | string)[]) => wordTable(row, fields));

export const localeFor = (english: string) =>
  language.code === "en" ? english : language.code;

// A phrase's own first letter in capitals. Dutch keeps the accents of "één" but not on
// the capital: "Eén".
export const cap = (s: string) =>
  s.startsWith("één ") || s === "één"
    ? "Eén" + s.slice(3)
    : s.charAt(0).toUpperCase() + s.slice(1);

// Numeric display fragments only. The game already chose the precision
// (tenths, hundredths or a photo finish). Preserve every trailing zero.
export const decimal = (value: number | string) =>
  language.code === "en" ? String(value) : String(value).replace(".", ",");

// `english` is the English form, which each caller makes for itself.
export const placeNumber = (
  n: number,
  english: string,
  context?: number | string,
) =>
  (table as Record<string, any>)[language.code].ordinal?.(n, context) ??
  english;
