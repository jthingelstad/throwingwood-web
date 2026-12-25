// Every translated word by its English, each entry { sv, de, es, ... }: the three
// catalogs beside this file, with the languages that have a file of their own
// (src/languages/) put in. Read the catalogs here, never the JSON itself.
import { files } from "../languages/index.ts";
import phrases from "./phrases.json" with { type: "json" };
import sentences from "./sentences.json" with { type: "json" };
import extras from "./game-words.json" with { type: "json" };

export { phrases, sentences, extras };

// A word the English no longer has is left out: tools/languages.mjs lists it.
export function add(
  code: string,
  words: Record<string, any>,
  into: any = { phrases, sentences, extras },
) {
  for (const [name, entries] of Object.entries(into))
    for (const [english, text] of Object.entries(words[name] ?? {}))
      if (text && Object.hasOwn(entries, english))
        entries[english][code] = text;
}
for (const [code, words] of files()) add(code, words);

// Every language is here from the start. The page's catalogs (catalog-page.ts) fetch each
// one when it is first spoken.
export const wordsReady = (_code?: string) => true;
export const loadWords = async (_code?: string) => true;
