// The page's catalogs. tools/build.mjs puts this in catalog.ts's place in the game's
// bundle: each language's words are a file of their own (tools/words.mjs), fetched when
// that language is spoken, so a player reading English downloads none of them. Same
// shape as catalog.ts, filled as languages arrive.
import { loaders } from "words:loaders";

export const phrases: Record<string, any> = {};
export const sentences: Record<string, any> = {};
export const extras: Record<string, any> = {};

const here = new Set(["en"]);
const coming = new Map<any, any>();
const RETRY_MS = [1000, 3000, 9000];

// The words of this language are in the catalogs.
export const wordsReady = (code: string) => here.has(code) || !loaders[code];

// Fetch a language's words. True when they are in, false when they could not be had
// (a later call tries again).
export function loadWords(code: string) {
  if (wordsReady(code)) return Promise.resolve(true);
  if (!coming.has(code))
    coming.set(
      code,
      fetchWords(code).finally(() => coming.delete(code)),
    );
  return coming.get(code);
}

async function fetchWords(code: string) {
  for (let tries = 0; ; tries++)
    try {
      const { default: words } = await loaders[code]();
      put(code, words);
      return true;
    } catch (err) {
      if (tries === RETRY_MS.length) {
        console.warn(`The words in ${code} did not load:`, err);
        return false;
      }
      await new Promise((done) => setTimeout(done, RETRY_MS[tries]));
    }
}

function put(code: string, words: any) {
  for (const [name, into] of Object.entries({ phrases, sentences, extras }))
    for (const [english, text] of Object.entries(words[name] ?? {}))
      (into[english] ??= {})[code] = text;
  here.add(code);
}
