// What the api itself says to a player: the sign-in mail and the notices, one file a
// language. The list is src/languages/'s (tests/game/languages.test.mjs holds the two
// together): a draft language joins it here when it joins the picker.
import da from "./da.mjs";
import de from "./de.mjs";
import en from "./en.mjs";
import es from "./es.mjs";
import fr from "./fr.mjs";
import nl from "./nl.mjs";
import sv from "./sv.mjs";

export const WORDS = { en, sv, de, es, da, fr, nl };

export const supported = (language) =>
  typeof language === "string" && Object.hasOwn(WORDS, language);

export const wordsIn = (language) =>
  supported(language) ? WORDS[language] : WORDS.en;
