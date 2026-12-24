# Adding a language

The game speaks the languages in `src/languages/index.js`. A new one is a file of words,
a line in that table and a file for the api. Until it is moved from `drafts` to `added`
it is in no build a player can open: not in the picker, not in Automatic, not in the
bundle.

1. **Settle the kubb words.** Add the language to [GLOSSARY.md](GLOSSARY.md), each term
   with the page it comes from, and the form of address. Do this before translating.
2. **Make the file.** `node tools/languages.mjs new nl` writes `src/languages/nl.json`
   with every English line and nothing beside it. `phrases` and `sentences` are keyed by
   the English, `extras` too (`race.Left` is "Left" in a race), and `messages` by id,
   whose context is in `src/game/messages.js`. Keep every `{0}` and every space at a
   line's start or end. Never translate Throwing Wood, a player's name or a tag.
3. **List it** in `drafts` in `src/languages/index.js`: its name in the language, how it
   writes "3rd", and Apple's locale for its sign-in button.

   ```js
   import nl from "./nl.json" with { type: "json" };
   const drafts = {
     nl: {
       name: "Nederlands",
       apple: "nl_NL",
       ordinal: (n) => n + "e",
       words: nl,
     },
   };
   ```

4. **Check it.** `node tools/languages.mjs check nl` lists every line that is missing,
   has lost a slot, a plural form or a space, is no longer an English line, or needs a
   letter the game's fonts do not have.
5. **Read it on screen.** `KUBB_DRAFT_LANGUAGES=true npm run dev` builds with the drafts,
   as if they were ready. Look at every main screen at phone and desktop width, and have
   a second person read it who has not seen the translation.
6. **Write the api's words**, the sign-in mail and the notices, in `backend/api/words/nl.mjs`.
7. **Let players have it** (Jamie decides): move the line from `drafts` to `added`, list
   the api's file in `backend/api/words/index.mjs`, and run `node tools/contract.mjs
write`, which gives the words to the Apple and Kotlin apps. The api goes out first: an
   older one refuses to save the choice.

In the browser each language's words are a file of their own (`tools/words.mjs`,
`src/game/catalog-page.js`), fetched when that language is spoken and kept by the
installed game, so a player reading English downloads none. Until they arrive the page
stays in the language it was in. Tools, tests and the site's build read them all at once
from `src/game/catalog.js`.

Dates, times, plurals and thousands come from the browser's `Intl` for the language, and
decimals take a comma everywhere but English. `tests/game/languages.test.mjs` holds the
picker, the api and the words to the same list, and fails for a language in the picker
that lacks a line. After that, a new English line needs its words in every language in
the picker in the same pull request. A draft may fall behind: `npm run check` and CI then
warn, with the lines (`node tools/languages.mjs drafts`), and never fail. `new nl` run again adds the empty lines to a file and
keeps what is there.

The App Store text, the privacy page and the terms are Jamie's, in English.
