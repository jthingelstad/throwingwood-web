// The first cross-client catalog. Pilot locales are for parity checks until
// the full screens are translated. Keep the English labels the game uses.
import { HAND_EN } from "./hand.js";
import { ACTIVE_TEXT } from "../ui/active-words.js";
import { brief } from "../modes/baseball/words.js";

const hand = {
  guided: ["Guidat kast", "Geführter Wurf"],
  field: ["Fält · 4,25 m", "Feld · 4,25 m"],
  skip: ["Hoppa över", "Überspringen"],
  again: ["Visa mig", "Anleitung"],
  throw: ["KASTA", "WERFEN"],
  power: ["KRAFT", "KRAFT"],
  release: ["SLÄPP", "LOSLASSEN"],
  ready: [
    "Tryck på KASTA. Följ spetsen.",
    "Drücke WERFEN. Achte auf die Spitze.",
  ],
  moving: [
    "Nu fortsätter handen att röra sig.",
    "Diesmal bewegt sich die Hand weiter.",
  ],
  aim: [
    "Välj ett mål och tryck på KASTA.",
    "Wähle ein Ziel und drücke WERFEN.",
  ],
  white: [
    "Tryck på KRAFT vid de vita strecken.",
    "Drücke KRAFT bei den weißen Streifen.",
  ],
  gold: ["Tryck på SLÄPP vid guld.", "Drücke LOSLASSEN bei Gold."],
  waitWhite: ["Följ spetsen till vitt.", "Folge der Spitze bis Weiß."],
  waitGold: ["Följ spetsen till guld.", "Folge der Spitze bis Gold."],
  set: [
    "Tryck på KRAFT för att svinga framåt.",
    "Drücke KRAFT, um nach vorn zu schwingen.",
  ],
  letGo: [
    "Tryck på SLÄPP för att släppa.",
    "Drücke LOSLASSEN, um loszulassen.",
  ],
  start: ["För tidigt. Vänta på vitt.", "Zu früh. Warte auf Weiß."],
  soon: ["För tidigt. Vänta på guld.", "Zu früh. Warte auf Gold."],
  missedPower: [
    "Du missade KRAFT. Tryck vid vitt.",
    "KRAFT verpasst. Drücke bei Weiß.",
  ],
  missedRelease: [
    "Du missade SLÄPP. Tryck vid guld.",
    "LOSLASSEN verpasst. Drücke bei Gold.",
  ],
  short: [
    "För kort. Tryck lite senare vid vitt.",
    "Zu kurz. Drücke bei Weiß etwas später.",
  ],
  long: [
    "För långt. Tryck lite tidigare vid vitt.",
    "Zu weit. Drücke bei Weiß etwas früher.",
  ],
  right: [
    "För långt åt höger. Tryck lite senare vid guld.",
    "Zu weit rechts. Drücke bei Gold etwas später.",
  ],
  left: [
    "För långt åt vänster. Tryck lite tidigare vid guld.",
    "Zu weit links. Drücke bei Gold etwas früher.",
  ],
  aimAgain: [
    "Bra tajming. Kontrollera siktet.",
    "Gutes Timing. Prüfe dein Ziel.",
  ],
  blocked: [
    "Du träffade en liggande pjäs. Ta ett steg åt sidan.",
    "Gefallenes Holz gestreift. Geh einen Schritt zur Seite.",
  ],
  race: ["I lopp gäller standardtempo.", "Rennen verwenden das Standardtempo."],
};

function label(context, en, sv, de, placeholders = {}) {
  return {
    context,
    placeholders,
    locales: { en: { other: en }, sv: { other: sv }, de: { other: de } },
  };
}

export const messages = {
  ...Object.fromEntries(
    Object.entries(HAND_EN).map(([key, english]) => [
      "timedHand." + key,
      label(
        ["throw", "power", "release", "skip", "again"].includes(key)
          ? "Throw control button and accessible label"
          : "Throw lesson, visible cue and spoken prompt",
        english,
        ...hand[key],
      ),
    ]),
  ),
  "baseball.runs": {
    context: "Baseball Kubb run total on the scorecard",
    placeholders: { count: "integer" },
    locales: {
      en: { one: "{count} run", other: "{count} runs" },
      sv: { one: "{count} poäng", other: "{count} poäng" },
      de: { one: "{count} Run", other: "{count} Runs" },
    },
  },
  "baseball.final": label(
    "Final score, side A then side B",
    brief({ phase: "over", line: { A: { R: "{a}" }, B: { R: "{b}" } } }),
    "Slutresultat, {a} mot {b}",
    "Endstand, {a} zu {b}",
    { a: "integer", b: "integer" },
  ),
  "active.failed": label(
    "Moving play to this device failed",
    ACTIVE_TEXT.failed,
    "Det gick inte. Försök igen om en stund.",
    "Das hat nicht geklappt. Versuche es gleich noch einmal.",
  ),
};

// Look up a whole message at a time. Keep engine-side data locale neutral.
export function message(id, args = {}, locale = "en") {
  const { placeholders, locales } = messages[id];
  const language = new Intl.Locale(locale).language;
  const key = Object.hasOwn(locales, locale)
    ? locale
    : Object.hasOwn(locales, language)
      ? language
      : "en";
  const forms = locales[key];
  const form =
    forms.one == null ? "other" : new Intl.PluralRules(key).select(args.count);
  return (forms[form] ?? forms.other).replace(/\{(\w+)\}/g, (_, name) => {
    if (placeholders[name] !== "integer" || !Number.isSafeInteger(args[name]))
      throw new TypeError(id + " requires integer " + name);
    return new Intl.NumberFormat(key).format(args[name]);
  });
}
