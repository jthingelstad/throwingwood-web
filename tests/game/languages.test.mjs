// Adding a language (docs/LANGUAGES.md): the list, the picker, the api and the words all
// name the same languages, and a draft is in no build a player can open.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { WORDS } from "../../backend/api/words/index.ts";
import { add } from "../../src/game/catalog.ts";
import { language, preferredLanguage } from "../../src/game/language.ts";
import { messages } from "../../src/game/messages.ts";
import { placeNumber } from "../../src/game/translate.ts";
import { files, LANGUAGES, table } from "../../src/languages/index.ts";
import { languageRow } from "../../src/ui/settings.ts";
import {
  behind,
  characters,
  draftCodes,
  drawn,
  english,
  problems,
} from "../../tools/languages.mjs";

test("the picker, the api and the table name the same languages", () => {
  assert.deepEqual(Object.keys(WORDS).sort(), [...LANGUAGES].sort());
  const { choices } = languageRow();
  assert.deepEqual(
    choices.slice(1),
    LANGUAGES.map((code) => [code, table[code].name]),
  );
  for (const code of LANGUAGES) {
    assert.equal(preferredLanguage([code]), code);
    assert.equal(
      messages["language." + code].locales[code].other,
      table[code].name,
    );
  }
});

test("the api says every notice and mail in each language", () => {
  for (const [code, words] of Object.entries(WORDS)) {
    // (English alone says "the button": the others' `validity` serves both)
    for (const key of Object.keys(WORDS.en.mail))
      if (key !== "buttonValidity")
        assert.ok(words.mail[key], code + " " + key);
    assert.match(words.mail.preview("012345"), /012345/);
    assert.deepEqual(Object.keys(words.levels), ["beginner", "club", "pro"]);
    for (const people of [1, 3])
      for (const who of [null, "Calm Cedar"]) {
        const said = words.push({
          people,
          name: "Kelp Cove",
          level: " (X)",
          who,
        });
        assert.ok(said.includes("Kelp Cove (X)"), code);
        if (who) assert.ok(said.includes(who), code);
        if (people > 1) assert.ok(said.includes("3"), code);
      }
    assert.ok(words.turn("Kelp Cove").includes("Kelp Cove"), code);
    assert.doesNotMatch(words.turn(null), /null/);
  }
});

test("a language in the picker is complete, in letters the fonts have", () => {
  for (const [code, words] of files())
    assert.deepEqual(problems(code, words), []);
});

test("no line in any language has the font's crossed box for a times sign", () => {
  for (const name of ["phrases", "sentences"])
    assert.doesNotMatch(
      fs.readFileSync(`src/game/${name}.json`, "utf8"),
      /×/,
      name,
    );
});

test("Apple's sign-in button has a locale in every language but English", () => {
  for (const code of LANGUAGES.filter((c) => c !== "en"))
    assert.match(
      table[code].apple ?? "",
      new RegExp(`^${code}_[A-Z]{2}$`),
      code,
    );
});

test("the check finds what is missing, wrong or left over", () => {
  const lines = {
    phrases: { "Hello {0}": "Hello {0}", " and ": " and " },
    messages: { runs: { one: "{count} run", other: "{count} runs" } },
  };
  const found = (words) => problems("da", words, lines).join("\n");
  const good = {
    phrases: { "Hello {0}": "Hej {0}", " and ": " og " },
    messages: { runs: { one: "{count} run", other: "{count} runs" } },
  };
  assert.equal(found(good), "");
  assert.match(found({}), /"Hello \{0\}": missing/);
  const phrases = (more) =>
    found({ ...good, phrases: { ...good.phrases, ...more } });
  assert.match(phrases({ "Hello {0}": "Hej" }), /slots/);
  assert.match(phrases({ " and ": "og" }), /space/);
  assert.match(phrases({ Gone: "Væk" }), /not an English line/);
  assert.match(phrases({ "Hello {0}": "Hej {0} Ж" }), /a font has no Ж/);
  assert.match(
    found({ ...good, messages: { runs: { other: "{count}" } } }),
    /no plural form "one"/,
  );
  assert.ok(drawn("display", "Å") && !drawn("display", "Ж"));
  assert.ok(!drawn("display", "×"), "its × is a crossed box");
  assert.ok(characters("public/fonts/LondrinaSolid-Black.woff2").size > 200);
  assert.ok(Object.keys(english().phrases).length > 1000);
});

test("a draft that falls behind is a warning, never a failure", () => {
  assert.equal(behind("da", []), null);
  assert.match(
    behind("da", ["a line"]),
    /^da is a hidden draft and has 1 line /,
  );
  assert.match(
    behind("da", ["one", "two"], { github: true }),
    /^::warning file=src\/languages\/da\.json,title=[^:]+::.*2 lines/,
  );
  // a language in the picker is held to every line by the test above, so is no draft
  assert.deepEqual(draftCodes(["index.js", "sv.json", "xx.json"]), ["xx"]);
});

test("a language's file joins the catalogs, and a line it lacks stays English", () => {
  const into = { phrases: { Home: { sv: "Hem" }, Open: { sv: "Öppen" } } };
  add("xx", { phrases: { Home: "Hjem", Open: "", Gone: "Væk" } }, into);
  assert.deepEqual(into.phrases, {
    Home: { sv: "Hem", xx: "Hjem" },
    Open: { sv: "Öppen" },
  });
});

test("place numbers follow the language", (t) => {
  t.after(() => language.deviceChanged(["en"]));
  const said = {};
  for (const code of ["en", "sv", "de", "es"]) {
    language.deviceChanged([code]);
    said[code] = [placeNumber(2, "2nd"), placeNumber(2, "2nd", "inning")];
  }
  assert.deepEqual(said, {
    en: ["2nd", "2nd"],
    sv: ["2:a", "2:a"],
    de: ["2.", "2."],
    es: ["2.º", "2.ª"],
  });
});

test("only a draft build carries the drafts", async () => {
  const source = fs.readFileSync("src/languages/index.ts", "utf8");
  assert.match(source, /^const drafts\b[^=]*= \{/m);
  const bundle = async (drafting) => {
    const { outputFiles } = await build({
      stdin: {
        contents:
          'import words from "./draft.json";\n' +
          source.replace(
            /^const drafts\b[^=]*= \{[^]*?\};/m,
            'const drafts = { xx: { name: "Draft", words } };',
          ) +
          "\nconsole.log(table);",
        resolveDir: "src/languages",
        loader: "ts",
      },
      plugins: [
        {
          name: "draft",
          setup(b) {
            b.onResolve({ filter: /draft\.json$/ }, () => ({
              path: "draft",
              namespace: "draft",
            }));
            b.onLoad({ filter: /.*/, namespace: "draft" }, () => ({
              contents: '{"phrases":{"Home":"DRAFTED"}}',
              loader: "json",
            }));
          },
        },
      ],
      bundle: true,
      format: "esm",
      minify: true,
      write: false,
      define: { KUBB_DRAFTS: String(drafting) },
    });
    return outputFiles[0].text;
  };
  assert.match(await bundle(true), /DRAFTED/);
  assert.doesNotMatch(await bundle(false), /DRAFTED|Draft/);
});
