// The game's words, a file per language, for the page's bundle (src/game/catalog-page.ts
// takes catalog.js's place). An esbuild plugin: `words:loaders` is a table of imports on
// demand, and `words:<code>` one language's words from the same catalogs every tool and
// test reads. A language with a file of its own (docs/LANGUAGES.md) keeps only its
// `messages` in the bundle, which src/game/messages.ts reads at once.
import fs from "node:fs";
import path from "node:path";
import { phrases, sentences, extras } from "../src/game/catalog.ts";
import { table } from "../src/languages/index.ts";

const OWN = /src[/\\]languages[/\\]([a-z]{2})\.json$/;
const own = (code) =>
  JSON.parse(fs.readFileSync(`src/languages/${code}.json`, "utf8"));

// One language's words: { phrases: { English: text }, sentences, extras }.
export const wordsOf = (code, from = { phrases, sentences, extras }) =>
  Object.fromEntries(
    Object.entries(from).map(([name, entries]) => [
      name,
      Object.fromEntries(
        Object.entries(entries).flatMap(([english, by]) =>
          by[code] ? [[english, by[code]]] : [],
        ),
      ),
    ]),
  );

export function wordFiles({ drafts = false } = {}) {
  const ready = Object.keys(table).filter((code) => code !== "en");
  // a draft is in no catalog here, only in its file
  const drafted = drafts
    ? fs
        .readdirSync("src/languages")
        .flatMap((f) => f.match(/^([a-z]{2})\.json$/)?.[1] ?? [])
        .filter((code) => !ready.includes(code))
    : [];
  const others = [...ready, ...drafted];
  return {
    name: "words",
    setup(build) {
      build.onResolve({ filter: /\/catalog\.ts$/ }, (args) =>
        path.resolve(args.resolveDir, args.path) ===
        path.resolve("src/game/catalog.ts")
          ? { path: path.resolve("src/game/catalog-page.ts") }
          : undefined,
      );
      build.onResolve({ filter: /^words:/ }, (args) => ({
        path: args.path.slice("words:".length),
        namespace: "words",
      }));
      build.onLoad({ filter: /.*/, namespace: "words" }, ({ path: code }) =>
        code === "loaders"
          ? {
              contents: `export const loaders = {${others
                .map((c) => `${c}: () => import("words:${c}")`)
                .join(", ")}};`,
              loader: "js",
            }
          : {
              contents: JSON.stringify(
                drafted.includes(code) ? own(code) : wordsOf(code),
              ),
              loader: "json",
            },
      );
      build.onLoad({ filter: OWN }, ({ path: file }) => ({
        contents: JSON.stringify({
          messages: own(file.match(OWN)[1]).messages,
        }),
        loader: "json",
      }));
    },
  };
}
