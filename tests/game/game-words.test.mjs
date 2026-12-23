import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parsers } from "prettier/plugins/babel";
import { matchTeams, seatNames } from "../../src/game/backyard.js";
import { flagWords, restWords, verdictChips } from "../../src/game/hud.js";
import { language } from "../../src/game/language.js";
import { phrase, sentence, wordRows } from "../../src/game/translate.js";
import shared from "../../src/game/phrases.json" with { type: "json" };
import extra from "../../src/game/game-words.json" with { type: "json" };
import sentences from "../../src/game/sentences.json" with { type: "json" };
import { LEVEL_NAMES } from "../../src/net/badges.js";
import { LOBBY_TEXT } from "../../src/ui/lobby-words.js";
import { howWords } from "../../src/modes/power/pages.js";
import { seatLabel } from "../../src/ui/bot-words.js";
import { endSentence, resultWords } from "../../src/ui/end-card.js";
import { ordinal } from "../../src/modes/baseball/words.js";

test("live labels distinguish actions, field states, Baseball, and the target", () => {
  const choices = wordRows([
    ["Home", "Home"],
    ["Open", "Open"],
  ]);
  const chips = () =>
    verdictChips({ power: "ON", release: "ON" }).map((c) => c.text);
  language.deviceChanged(["sv-FI"]);
  assert.deepEqual(choices, [
    ["Home", "Hem"],
    ["Open", "Öppen"],
  ]);
  assert.equal(phrase("Home", "baseball"), "Hemma");
  assert.equal(phrase("OPEN", "action"), "ÖPPNA");
  assert.equal(LEVEL_NAMES.one, "Erhållet");
  assert.equal(phrase("ON", "target"), "RÄTT");
  assert.deepEqual(chips(), ["KRAFT RÄTT", "BÅGE RÄTT"]);
  assert.equal(flagWords("2 DOWN"), "2 FÄLLDA");
  assert.equal(restWords("50 CM AWAY"), "50\u00a0CM BORT");
  assert.equal(ordinal(11), "11:e");
  assert.equal(ordinal(21), "21:a");
  language.deviceChanged(["de-AT"]);
  assert.deepEqual(choices, [
    ["Home", "Start"],
    ["Open", "Offen"],
  ]);
  assert.equal(phrase("Home", "baseball"), "Heim");
  assert.equal(phrase("OPEN", "action"), "ÖFFNEN");
  assert.equal(LEVEL_NAMES.one, "Erhalten");
  assert.equal(phrase("ON", "target"), "PASST");
  assert.deepEqual(chips(), ["KRAFT PASST", "BOGEN PASST"]);
  assert.equal(flagWords("2 DOWN"), "2 GEFALLEN");
  assert.equal(restWords("2.4 M AWAY"), "2.4\u00a0M ENTFERNT");
  assert.equal(ordinal(11), "11.");
  assert.match(LOBBY_TEXT.newerOff(["Wind"]), /^Wind ist /);
  assert.match(
    LOBBY_TEXT.newerOff(["Wind", "Stapel"]),
    /^Wind und Stapel sind /,
  );
  assert.equal(
    howWords(
      ["Best move: Play's bomb, 2 kubbs", "Play: 2 power, 1 move"],
      ["Play"],
    ),
    null,
  );
  assert.equal(howWords(["Play resigned"], ["Play"]), "Play hat aufgegeben");
  language.deviceChanged(["en-US"]);
  assert.deepEqual(choices, [
    ["Home", "Home"],
    ["Open", "Open"],
  ]);
  assert.deepEqual(chips(), ["POWER ON", "ARC ON"]);
});

test("only UI labels change. Names and engine seats stay literal", () => {
  language.deviceChanged(["de"]);
  const lineup = { A: [], B: ["club", "club"] };
  const game = matchTeams(lineup, { name: "Play" });
  assert.equal(game.teams.A.players[0].name, "Play");
  const seat = game.teams.B.players[1].name;
  assert.equal(seat, "Club Bot 2");
  assert.equal(seatNames(lineup).B[1], seat);
  assert.equal(seatLabel(seat), "Vereinsbot 2");
  const name = "Home $& {0} {name}";
  assert.equal(sentence`${name} wins`, name + " gewinnt");
  assert.equal(
    resultWords("Home toppled the king"),
    "Home hat den König umgeworfen",
  );
  const need = {
    winner: { winner: "A", turns: 3 },
    how: "Home toppled the king",
    standing: { A: 2 },
  };
  const names = { A: "Home", B: "Play" };
  assert.equal(
    endSentence(need, { names, me: "A" }),
    "Du hast den König umgeworfen (Zug 3). Play hatte noch 2 Kubbs.",
  );
  language.deviceChanged(["sv"]);
  assert.equal(sentence`${name} wins`, name + " vinner");
  assert.equal(phrase("Not a catalog entry"), "Not a catalog entry");
  assert.equal(phrase("constructor"), "constructor");
  language.deviceChanged(["en"]);
  assert.equal(
    endSentence(need, { names, me: "A" }),
    "You toppled the king on turn 3. Play had 2 kubbs left.",
  );
});

// A changed template remains valid English, so ordinary browser tests cannot
// catch a translation silently falling back after a copy edit. Compare the
// source segments (including nested expressions) with both catalogs.
test("each tagged game sentence has Swedish and German with valid substitutions", () => {
  const used = new Set();
  const visit = (node) => {
    if (!node?.type) return;
    if (
      node.type === "TaggedTemplateExpression" &&
      node.tag.name === "sentence"
    ) {
      const template = node.quasi.quasis
        .map((q, i) => (i ? "{" + (i - 1) + "}" : "") + q.value.cooked)
        .join("");
      used.add(template);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value?.type) visit(value);
    }
  };
  for (const file of globSync([
    "src/{game,net,ui,modes,render,replay,embed,badges}/**/*.{js,jsx}",
    "src/main.js",
  ])) {
    const code = readFileSync(file, "utf8");
    if (code.includes("sentence`"))
      visit(parsers.babel.parse(code, { filepath: file }).program);
  }
  for (const text of used) {
    const words = sentences[text] ?? shared[text];
    for (const language of ["sv", "de"]) {
      assert.ok(words?.[language]?.trim(), text);
      for (const slot of words[language].match(/\{\d+\}/g) ?? [])
        assert.ok(text.includes(slot), text + " has no " + slot);
    }
  }
  for (const text of Object.keys(sentences))
    assert.ok(used.has(text), "unused: " + text);
  for (const [key, words] of Object.entries(extra)) {
    assert.ok(words.de?.trim() && words.sv?.trim(), key);
  }
});
