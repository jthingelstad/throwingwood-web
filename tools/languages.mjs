// The languages' tool (docs/LANGUAGES.md).
//
//   node tools/languages.mjs new <code>     write src/languages/<code>.json with every
//                                           English line and nothing beside it
//   node tools/languages.mjs check [code]   what each language with a file of its own has
//                                           wrong or missing; a draft may be unfinished,
//                                           a language in the picker may not
//   node tools/languages.mjs drafts         how far each hidden draft has fallen behind:
//                                           a warning (on the pull request, in CI), never
//                                           a failure
//
// A new English line needs its words in every language in the picker. For a language with
// a file, `check` names the lines, and `new` run again adds them, empty, to that file.
import fs from "node:fs";
import zlib from "node:zlib";
import { phrases, sentences, extras } from "../src/game/catalog.js";
import { messages } from "../src/game/messages.js";
import { files, LANGUAGES } from "../src/languages/index.js";

const fileOf = (code) => `src/languages/${code}.json`;
const isName = (id) => /^language\.[a-z]{2}$/.test(id);

// Every English line by table: { phrases: { key: English }, ... }. A game word's key may
// carry its context ("race.Left"), and a message's key is its id.
export function english() {
  const self = (o, say = (k) => k) =>
    Object.fromEntries(Object.keys(o).map((k) => [k, say(k)]));
  return {
    phrases: self(phrases),
    sentences: self(sentences),
    // ("you. resigned" is " resigned" said of you)
    extras: self(extras, (k) => k.replace(/^[a-z]+\.(?=[^.])/, "")),
    messages: Object.fromEntries(
      Object.entries(messages)
        .filter(([id]) => !isName(id))
        .map(([id, { locales }]) => [
          id,
          locales.en.one ? locales.en : locales.en.other,
        ]),
    ),
  };
}

const slots = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join(" ");
const forms = (v) => (v && typeof v === "object" ? Object.values(v) : [v]);

// What is wrong with a language's words, a line each.
export function problems(code, words, lines = english()) {
  const out = [];
  for (const [name, entries] of Object.entries(lines)) {
    const own = words[name] ?? {};
    for (const [key, source] of Object.entries(entries)) {
      const text = own[key];
      const at = `${code} ${name} ${JSON.stringify(key)}`;
      if (
        !text ||
        !forms(text).every((t) => typeof t === "string" && t.trim())
      ) {
        out.push(`${at}: missing`);
        continue;
      }
      const en = typeof source === "string" ? source : source.other;
      if (typeof source !== "string") {
        const { pluralCategories } = new Intl.PluralRules(
          code,
        ).resolvedOptions();
        // ("many" is for a million: `other` stands in)
        for (const form of pluralCategories)
          if (form !== "many" && !text[form])
            out.push(`${at}: no plural form "${form}"`);
      }
      for (const t of forms(text)) {
        // a sentence may leave a slot out, and an extra may too; none may invent one
        const same =
          name === "sentences"
            ? slots(t)
                .split(" ")
                .every((s) => en.includes(s))
            : slots(t) === slots(en);
        if (!same) out.push(`${at}: its {} slots are not the English ones`);
        // (French puts a space of its own before a colon or a question mark)
        if (
          name !== "messages" &&
          (!(/^\s/.test(en) ? /^\s/ : /^(?!\s)|^\s[:;!?»]/).test(t) ||
            /\s$/.test(t) !== /\s$/.test(en))
        )
          out.push(`${at}: the space at its start or end is not the English's`);
        const cannot = [...new Set(t.toLocaleUpperCase(code) + t)].filter(
          (c) =>
            !drawn("text", c) || (/[\p{L}×]/u.test(c) && !drawn("display", c)),
        );
        if (cannot.length) out.push(`${at}: a font has no ${cannot.join(" ")}`);
      }
    }
    for (const key of Object.keys(own))
      if (!Object.hasOwn(entries, key))
        out.push(`${code} ${name} ${JSON.stringify(key)}: not an English line`);
  }
  return out;
}

// The languages with a file of words that no player can choose yet (src/languages/index.js).
export const draftCodes = (names = fs.readdirSync("src/languages")) =>
  names
    .flatMap((f) => f.match(/^([a-z]{2})\.json$/)?.[1] ?? [])
    .filter((code) => !LANGUAGES.includes(code));

// One line about a draft that is behind the English, or null. GitHub shows a line that
// starts with ::warning on the pull request.
export function behind(code, found, { github = false } = {}) {
  if (!found.length) return null;
  const said = `${code} is a hidden draft and has ${found.length} ${found.length === 1 ? "line" : "lines"} to bring up to date. This holds nothing up. To see them: node tools/languages.mjs check ${code}`;
  return github
    ? `::warning file=${fileOf(code)},title=Draft language ${code}::${said}`
    : said;
}

// The characters each font can draw: its cmap, read out of the woff2.
const FONTS = {
  display: ["public/fonts/LondrinaSolid-Black.woff2"],
  text: [
    "public/shared/fonts/inter-latin-wght-normal.woff2",
    "public/shared/fonts/inter-latin-ext-wght-normal.woff2",
  ],
};
const sets = {};
// (Londrina Solid has a "×", but it is a crossed box: a line that counts uses "x")
export function drawn(font, char) {
  if (font === "display" && char === "×") return false;
  sets[font] ??= new Set(FONTS[font].flatMap((f) => [...characters(f)]));
  return sets[font].has(char.codePointAt(0));
}
export function characters(file) {
  const b = fs.readFileSync(file);
  if (b.toString("latin1", 0, 4) !== "wOF2")
    throw new Error(`${file}: not woff2`);
  let p = 48;
  const number = () => {
    let n = 0;
    for (;;) {
      const byte = b[p++];
      n = n * 128 + (byte & 127);
      if (byte < 128) return n;
    }
  };
  let at = 0;
  let cmap = null;
  for (let i = b.readUInt16BE(12); i > 0; i--) {
    const flags = b[p++];
    const known = flags & 63; // 0 cmap, 10 glyf, 11 loca, 63 a tag of its own
    if (known === 63) p += 4;
    let size = number();
    const version = flags >> 6;
    if (known === 10 || known === 11 ? version !== 3 : version !== 0)
      size = number();
    if (known === 0) cmap = at;
    at += size;
  }
  const t = zlib
    .brotliDecompressSync(b.subarray(p, p + b.readUInt32BE(20)))
    .subarray(cmap);
  const found = new Set();
  for (let i = 0; i < t.readUInt16BE(2); i++) {
    const s = t.subarray(t.readUInt32BE(4 + i * 8 + 4));
    if (s.readUInt16BE(0) === 12) {
      for (let g = 0; g < s.readUInt32BE(12); g++)
        for (
          let c = s.readUInt32BE(16 + g * 12);
          c <= s.readUInt32BE(20 + g * 12);
          c++
        )
          found.add(c);
    } else if (s.readUInt16BE(0) === 4) {
      const n = s.readUInt16BE(6);
      for (let g = 0; g < n; g += 2) {
        const end = s.readUInt16BE(14 + g);
        const start = s.readUInt16BE(16 + n + g);
        const delta = s.readUInt16BE(16 + 2 * n + g);
        const range = 16 + 3 * n + g;
        const offset = s.readUInt16BE(range);
        for (let c = start; c <= end && c < 0xffff; c++) {
          const glyph = offset
            ? s.readUInt16BE(range + offset + (c - start) * 2)
            : c + delta;
          if (glyph & 0xffff) found.add(c);
        }
      }
    }
  }
  return found;
}

function write(code) {
  if (!/^[a-z]{2}$/.test(code ?? "")) throw new Error("a two-letter code");
  const have = fs.existsSync(fileOf(code))
    ? JSON.parse(fs.readFileSync(fileOf(code), "utf8"))
    : {};
  const out = {};
  for (const [name, entries] of Object.entries(english()))
    out[name] = Object.fromEntries(
      Object.entries(entries).map(([key, source]) => [
        key,
        have[name]?.[key] ??
          (typeof source === "string"
            ? ""
            : Object.fromEntries(Object.keys(source).map((f) => [f, ""]))),
      ]),
    );
  fs.writeFileSync(fileOf(code), JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote ${fileOf(code)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , what, code] = process.argv;
  if (what === "new") write(code);
  else if (what === "check") {
    const found = code
      ? problems(code, JSON.parse(fs.readFileSync(fileOf(code), "utf8")))
      : files().flatMap(([c, words]) => problems(c, words));
    for (const line of found) console.log(line);
    console.log(found.length ? `${found.length} to fix` : "nothing missing");
    process.exitCode = found.length ? 1 : 0;
  } else if (what === "drafts") {
    for (const draft of draftCodes()) {
      let found;
      try {
        found = problems(
          draft,
          JSON.parse(fs.readFileSync(fileOf(draft), "utf8")),
        );
      } catch (err) {
        found = [`${draft}: ${err.message}`]; // a broken file is a warning too
      }
      console.log(
        behind(draft, found, { github: !!process.env.GITHUB_ACTIONS }) ??
          `${draft}: a hidden draft, up to date`,
      );
      for (const line of found) console.log(`  ${line}`);
    }
  } else {
    console.error(
      "node tools/languages.mjs new <code> | check [code] | drafts",
    );
    process.exitCode = 2;
  }
}
