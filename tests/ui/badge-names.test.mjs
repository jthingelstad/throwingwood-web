// A badge's name is said in the player's language wherever a badge is named: the end
// cards of Kubb and of the modes, and the modes' groups on the Badges page.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom } from "./fake-dom.mjs";
fakeDom();
const { language } = await import("../../src/game/language.js");
const { endCard } = await import("../../src/ui/end-card.js");
const { modeBadgeGroups } = await import("../../src/ui/badges-board.js");
const { paidLine } = await import("../../src/modes/paid.js");

const WORDS = {
  en: ["Eight metres", "Last one in"],
  sv: ["Åtta meter", "Sist kvar"],
  de: ["Acht Meter", "Zuletzt übrig"],
  es: ["Ocho metros", "El último en pie"],
};
const mode = {
  id: "manyWon",
  group: "many",
  name: "Last one in",
  words: "Be the last one in at Kubb 99.",
  icon: "/art/modes/manyWon-{level}-{size}.png",
};
afterEach(() => language.deviceChanged(["en"]));

for (const [code, [kubb, many]] of Object.entries(WORDS)) {
  test(`badge names are said in ${code}`, async () => {
    language.deviceChanged([code]);

    const card = endCard({
      need: { winner: "A", result: { winner: "A", margin: { B: 1 } } },
      me: "A",
      sides: [
        { side: "A", name: "Ada" },
        { side: "B", name: "Bo" },
      ],
      home: () => {},
    });
    card.setBadges([{ id: "eight", to: "club", name: "Eight metres" }]);
    assert.equal(
      card.el.querySelector(".end-badge-name").textContent,
      kubb,
      "Kubb's end card",
    );

    const el = paidLine(
      {
        modeGames: async () => [
          {
            n: 2,
            pitch: { code: "k7m2qx4p" },
            chips: 5,
            badges: [{ id: "manyWon", level: "club" }],
          },
        ],
        modeBadges: async () => ({ badges: [mode] }),
      },
      { variant: "two", code: "k7m2qx4p", n: 2 },
      { pause: async () => {} },
    );
    el.isConnected = true;
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    assert.equal(
      el.querySelector(".end-badge-name").textContent,
      many,
      "a mode's end card",
    );

    const [group] = modeBadgeGroups({
      groups: [{ id: "many", name: "Kubb 99", variant: "speed" }],
      badges: [mode],
    });
    assert.equal(group.badges[0].name, many, "the Badges page");
  });
}
