import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parsers } from "prettier/plugins/babel";
import { fakeDom } from "../ui/fake-dom.mjs";
import { soloSides } from "../../src/game/end-sides.js";
import { lights } from "../../src/modes/baseball/score.js";
import { matchTeams, seatNames } from "../../src/game/backyard.js";
import { metresWords } from "../../src/game/game.js";
import { standText } from "../../src/game/stand-pad.js";
import { sideLabel, sideValueText } from "../../src/game/plan-sliders.js";
import { togoWords } from "../../src/game/rulings.js";
import { embedSnippet } from "../../src/ui/embed.js";
import { laneWords } from "../../src/modes/speed/hud.js";
import { clock, gapOf, standing } from "../../src/modes/speed/words.js";
import {
  flagWords,
  restWords,
  verdictChips,
  railCount,
  spokenMetres,
} from "../../src/game/hud.js";
import { language } from "../../src/game/language.js";
import { phrase, sentence, wordRows } from "../../src/game/translate.js";
import shared from "../../src/game/phrases.json" with { type: "json" };
import extra from "../../src/game/game-words.json" with { type: "json" };
import sentences from "../../src/game/sentences.json" with { type: "json" };
import { LEVEL_NAMES } from "../../src/net/badges.js";
import { LOBBY_TEXT, SIDE_WORD } from "../../src/ui/lobby-words.js";
import { howWords } from "../../src/modes/power/pages.js";
import { seatLabel } from "../../src/ui/bot-words.js";
import { endSentence, resultWords } from "../../src/ui/end-card.js";
import { MOMENT_TEXT } from "../../src/ui/badge-moment.js";
import { chipsPartsLine } from "../../src/ui/chips.js";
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
  assert.equal(restWords("2.4 M AWAY"), "2,4\u00a0M ENTFERNT");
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
test("Spanish distinguishes inning and badge numbers, throws and chip rewards", (t) => {
  language.deviceChanged(["es-MX"]);
  t.after(() => language.deviceChanged(["en"]));
  assert.equal(flagWords("1 DOWN"), "1 DERRIBADO");
  assert.equal(flagWords("2 DOWN"), "2 DERRIBADOS");
  assert.equal(spokenMetres("2.4 M"), "2,4 metros");
  assert.equal(ordinal(11), "11.ª");
  assert.equal(MOMENT_TEXT.nth(20, "doble"), "Tu doble n.º 20.");
  assert.equal(MOMENT_TEXT.nth(5, "victoria"), "Tu victoria n.º 5.");
  assert.equal(
    chipsPartsLine({ played: 10, won: 7 }),
    "10 por jugar + 7 por ganar",
  );
});

test("each tagged game sentence has Swedish, German and Spanish with valid substitutions", () => {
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
    for (const language of ["sv", "de", "es"]) {
      assert.ok(words?.[language]?.trim(), text);
      for (const slot of words[language].match(/\{\d+\}/g) ?? [])
        assert.ok(text.includes(slot), text + " has no " + slot);
    }
  }
  for (const text of Object.keys(sentences))
    assert.ok(used.has(text), "unused: " + text);
  for (const [key, words] of Object.entries(extra)) {
    assert.ok(words.de?.trim() && words.sv?.trim() && words.es?.trim(), key);
  }
});

test("decimal values keep engine precision and player names while using local punctuation", () => {
  const lag = { A: { mm: 1200 }, B: { mm: 2432 }, first: "A" };
  const names = { A: "Ace 1.0", B: "Play" };
  for (const lang of ["sv", "de"]) {
    language.deviceChanged([lang]);
    assert.equal(restWords("2.4 M AWAY").slice(0, 3), "2,4");
    assert.equal(metresWords(2.4), "2,4 M");
    assert.equal(spokenMetres("2,4 M").toLowerCase(), "2,4 meter");
    assert.equal(spokenMetres("2.4 M").toLowerCase(), "2,4 meter");
    assert.match(railCount("2.4 M"), /2,4 M$/);
    assert.match(standText({ x: 1.2, y: 0.5 }, {}), /^1,2 M .*0,5 M/);
    assert.equal(togoWords(lag, names).rest, "Ace 1.0 1,20 m · Play 2,43 m");
    assert.equal(gapOf(1200), "1,2");
    assert.equal(
      laneWords("Ace 1.0", { left: 4, batons: 2, out: "early" }),
      lang === "sv"
        ? "Ace 1.0: 1 av 5 kubbar fällda, kastpinnar: 2, ute"
        : "Ace 1.0: 1 von 5 Kubbs gefallen, Wurfhölzer: 2, ausgeschieden",
    );
    assert.equal(
      standing({ left: 4 }, { left: 4 }).words,
      lang === "sv" ? "lika" : "gleichauf",
    );
    assert.equal(
      standing({ left: 3 }, { left: 4 }).words,
      lang === "sv" ? "1 kubb före" : "1 Kubb vorn",
    );
    const snippet = embedSnippet("abc", 2);
    assert.match(snippet, /\/e\/abc#2"/);
    assert.ok(
      snippet.includes(lang === "sv" ? "En match i Kubb" : "Eine Partie Kubb"),
    );
    assert.equal(clock(61200, { digits: 3 }), "1:01,200");
    assert.equal(
      sideLabel({ spin: -1.2 }, true),
      lang === "sv" ? "SKRUV 1,2V" : "DRALL 1,2L",
    );
    assert.equal(
      sideValueText({ spin: -1.2 }, true),
      lang === "sv" ? "Skruv 1,2 vänster" : "Drall 1,2 links",
    );
  }
  language.deviceChanged(["en"]);
  assert.equal(togoWords(lag, names).rest, "Ace 1.0 1.20 m · Play 2.43 m");
  assert.equal(clock(61200, { digits: 3 }), "1:01.200");
});

test("Baseball lights and saved team lookups keep their structural keys", () => {
  fakeDom();
  const start = matchTeams(
    { A: ["club"], B: ["club", "club"] },
    { name: "Home" },
  );
  start.teams.A.name = "Team A";
  for (const lang of ["sv", "de"]) {
    language.deviceChanged([lang]);
    assert.equal(
      LOBBY_TEXT.withSide(SIDE_WORD.us),
      lang === "sv" ? "med oss" : "mit uns",
    );
    assert.equal(
      LOBBY_TEXT.withSide(SIDE_WORD.them),
      lang === "sv" ? "med dem" : "mit ihnen",
    );
    assert.equal(
      LOBBY_TEXT.withSide("Them", false),
      lang === "sv" ? "med Them" : "mit Them",
    );
    for (const kind of ["strike", "baton"]) {
      const row = lights(3, 2, kind);
      assert.deepEqual(
        row.children.map((c) => c.className),
        ["on " + kind, "on " + kind, ""],
      );
    }
    const label = lang === "sv" ? "Klubbot" : "Vereinsbot";
    const side = soloSides(start, { name: "Home" });
    assert.equal(side.names.A, "Home & " + label);
    assert.equal(side.names.B, label + " & " + label + " 2");
    assert.equal(side.B[1].name, label + " 2");
    assert.equal(start.teams.A.name, "Team A");
    assert.equal(start.teams.B.players[1].name, "Club Bot 2");
    assert.equal(soloSides({}, {}).names.A, lang === "sv" ? "Lag A" : "Team A");
  }
  language.deviceChanged(["en"]);
});
