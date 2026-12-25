import da from "./da.json" with { type: "json" };
import fr from "./fr.json" with { type: "json" };
import nl from "./nl.json" with { type: "json" };

// The languages the game speaks, in the picker's order. docs/LANGUAGES.md has the steps
// for adding one: write <code>.json here, list it under `drafts`, and move it to `added`
// when tools/languages.mjs finds nothing missing and it has been read on screen.
//
// Swedish, German and Spanish keep their words beside the English in src/game/*.json and
// src/game/messages.js. A later language has every word in its own file, which
// src/game/catalog.ts puts beside theirs.

const added = {
  da: {
    name: "Dansk",
    apple: "da_DK",
    ordinal: (n: string | number, context: string) =>
      (context === "half" ? "af " : "") + n + ".",
    barePlace: true,
    words: da,
  },
  fr: {
    name: "Français",
    apple: "fr_FR",
    ordinal: (n: number, context: string) =>
      context === "badge"
        ? String(n)
        : (context === "half" ? "de la " : "") +
          n +
          (n > 1 ? "e" : ["inning", "half"].includes(context) ? "re" : "er"),
    words: fr,
  },
  nl: {
    name: "Nederlands",
    apple: "nl_NL",
    ordinal: (n: string | number, context: string) =>
      n + (context === "half" ? "e inning" : "e"),
    words: nl,
  },
};
// A draft is in no build a player can open: only `KUBB_DRAFT_LANGUAGES=true npm run dev`
// sets KUBB_DRAFTS (tools/build.mjs). Written out at its one use below, not kept in a
// constant: that is what lets the bundler drop the drafts from every other build
// (tests/game/languages.test.mjs).
const drafts: Record<string, any> = {};

// name: in the language itself. ordinal(n, context): "3rd", where context is "inning",
// "half" (after the word for an inning's half, "Bottom 3rd", which may need a word
// between: "Bas de la 3e"), "badge" or absent. apple: Apple's locale for its sign-in
// button. barePlace: a finishing place is written as a plain number.
export const table = {
  en: { name: "English" },
  sv: {
    name: "Svenska",
    apple: "sv_SE",
    ordinal: (n: number) =>
      n +
      ([1, 2].includes(n % 10) && ![11, 12].includes(n % 100) ? ":a" : ":e"),
  },
  de: {
    name: "Deutsch",
    apple: "de_DE",
    ordinal: (n: number) => n + ".",
    barePlace: true,
  },
  es: {
    name: "Español",
    apple: "es_ES",
    ordinal: (n: number, context: string | undefined) =>
      context === "badge"
        ? String(n)
        : n + (["inning", "half"].includes(context) ? ".ª" : ".º"),
  },
  ...added,
  ...(typeof KUBB_DRAFTS !== "undefined" && KUBB_DRAFTS ? drafts : {}),
};

export const LANGUAGES = Object.keys(table);

// [code, the language's file] for each language kept in a file of its own
export const files = () =>
  Object.entries(table as Record<string, any>).flatMap(([code, { words }]) =>
    words ? [[code, words]] : [],
  );
