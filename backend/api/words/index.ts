// What the api itself says to a player: the sign-in mail and the notices, one file a
// language. The list is src/languages/'s (tests/game/languages.test.mjs holds the two
// together): a draft language joins it here when it joins the picker.
import da from "./da.ts";
import de from "./de.ts";
import en from "./en.ts";
import es from "./es.ts";
import fr from "./fr.ts";
import nl from "./nl.ts";
import sv from "./sv.ts";

export const WORDS = { en, sv, de, es, da, fr, nl };

export const supported = (language) =>
  typeof language === "string" && Object.hasOwn(WORDS, language);

export const wordsIn = (language) =>
  supported(language) ? WORDS[language] : WORDS.en;
