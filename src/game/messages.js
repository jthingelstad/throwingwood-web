import { language } from "./language.js";
import { ACTIVE_TEXT } from "../ui/active-words.js";

// The private modes and their practice share a vocabulary. Keep complete
// sentences in the catalog so another language can reorder the words.
export const HAND_EN = {
  guided: "Guided throw",
  field: "Field · 4.25 m",
  skip: "Skip",
  again: "Guide me",
  throw: "THROW",
  power: "POWER",
  release: "RELEASE",
  ready: "Press THROW. Watch the tip.",
  moving: "This time the hand keeps moving.",
  aim: "Pick a target, then press THROW.",
  white: "Press POWER at the white stripes.",
  gold: "Press RELEASE at gold.",
  waitWhite: "Watch the tip move to white.",
  waitGold: "Watch the tip move to gold.",
  set: "Press POWER to start the forward swing.",
  letGo: "Press RELEASE to let go.",
  start: "Too soon. Wait for white.",
  soon: "Too soon. Wait for gold.",
  missedPower: "Missed POWER. Press at white.",
  missedRelease: "Missed RELEASE. Press at gold.",
  short: "Short. Press white a little later.",
  long: "Long. Press white a little earlier.",
  right: "Right. Press gold a little later.",
  left: "Left. Press gold a little earlier.",
  aimAgain: "Good timing. Check your aim.",
  blocked: "Clipped fallen wood. Step sideways.",
  race: "Races use Standard timing.",
};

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
  "language.title": label(
    "Language preference in Settings",
    "Language",
    "Språk",
    "Sprache",
  ),
  "language.automatic": label(
    "Follow preferred device languages",
    "Automatic",
    "Automatiskt",
    "Automatisch",
  ),
  "language.en": label(
    "Language name in its own language",
    "English",
    "English",
    "English",
  ),
  "language.sv": label(
    "Language name in its own language",
    "Svenska",
    "Svenska",
    "Svenska",
  ),
  "language.de": label(
    "Language name in its own language",
    "Deutsch",
    "Deutsch",
    "Deutsch",
  ),
  "language.account": label(
    "Language preference for signed-in players",
    "Saved to your account.",
    "Sparas på ditt konto.",
    "Wird in deinem Konto gespeichert.",
  ),
  "language.guest": label(
    "Language preference for guests",
    "Saved on this device.",
    "Sparas på den här enheten.",
    "Wird auf diesem Gerät gespeichert.",
  ),
  "language.failed": label(
    "Language save failed",
    "Couldn’t save the language. Try again.",
    "Det gick inte att spara språket. Försök igen.",
    "Die Sprache konnte nicht gespeichert werden. Versuche es erneut.",
  ),
  "language.saving": label(
    "Language save in progress",
    "Saving…",
    "Sparar…",
    "Wird gespeichert…",
  ),
  "sharePitch.title": label(
    "Share sheet title with pitch name",
    "Share {name}",
    "Dela {name}",
    "{name} teilen",
    { name: "string" },
  ),
  "sharePitch.titleQuick": label(
    "Share sheet title without pitch name",
    "Share this pitch",
    "Dela den här planen",
    "Dieses Spielfeld teilen",
  ),
  "sharePitch.message": label(
    "Invitation sent with a named pitch link",
    "Come throw some wood on {name}.",
    "Kom och spela kubb på {name}.",
    "Spiel mit mir Kubb auf {name}.",
    { name: "string" },
  ),
  "sharePitch.messageQuick": label(
    "Invitation with no pitch name",
    "Come throw some wood with me.",
    "Kom och spela kubb med mig.",
    "Spiel mit mir Kubb.",
  ),
  "sharePitch.invite": label(
    "Lobby invitation button",
    "INVITE BY LINK",
    "BJUD IN VIA LÄNK",
    "PER LINK EINLADEN",
  ),
  "sharePitch.share": label("Share pitch button", "SHARE", "DELA", "TEILEN"),
  "sharePitch.close": label(
    "Close the share sheet",
    "CLOSE",
    "STÄNG",
    "SCHLIESSEN",
  ),
  "sharePitch.skip": label(
    "Option to include PIN in link",
    "Let the link skip the PIN",
    "Låt länken gå förbi PIN-koden",
    "PIN mit diesem Link überspringen",
  ),
  "sharePitch.skipOn": label(
    "PIN included in link",
    "Anyone with this link gets in. Turn it off to make them ask you for the PIN.",
    "Alla med länken kan gå med. Stäng av om de ska behöva be dig om PIN-koden.",
    "Mit diesem Link kann jeder beitreten. Schalte die Option aus, damit man dich nach der PIN fragen muss.",
  ),
  "sharePitch.skipOff": label(
    "PIN omitted by owner",
    "They will need the PIN from you.",
    "De behöver PIN-koden från dig.",
    "Sie brauchen die PIN von dir.",
  ),
  "sharePitch.askMaker": label(
    "PIN needed from named pitch owner",
    "They will need the PIN from {name}.",
    "De behöver PIN-koden från {name}.",
    "Sie brauchen die PIN von {name}.",
    { name: "string" },
  ),
  "sharePitch.askOwner": label(
    "PIN needed from pitch owner",
    "They will need the PIN from the pitch's owner.",
    "De behöver PIN-koden från planens ägare.",
    "Sie brauchen die PIN vom Besitzer des Spielfelds.",
  ),
  "sharePitch.copied": label(
    "Link copied to clipboard",
    "Copied. Paste it to a friend.",
    "Kopierat. Klistra in i ett meddelande till en vän.",
    "Kopiert. Füge den Link in eine Nachricht ein.",
  ),
  "sharePitch.modeTitle": label(
    "Title for a mode invitation",
    "Ask a friend to play",
    "Bjud in en vän",
    "Lade jemanden zum Spielen ein",
  ),
  "sharePitch.modeMessage": label(
    "Invite someone to a specific game mode",
    "Come play {name} with me.",
    "Kom och spela {name} med mig.",
    "Spiel mit mir {name}.",
    { name: "string" },
  ),
  "sharePitch.modeShare": label(
    "Mode lobby share button",
    "SHARE THE LINK",
    "DELA LÄNKEN",
    "LINK TEILEN",
  ),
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
    "Final, {a} to {b}",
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
  const base = Object.hasOwn(locales, locale)
    ? locale
    : new Intl.Locale(locale).language;
  const key = Object.hasOwn(locales, locale)
    ? locale
    : Object.hasOwn(locales, base)
      ? base
      : "en";
  const forms = locales[key];
  if (!Object.keys(placeholders).length) return forms.other;
  const form =
    forms.one == null ? "other" : new Intl.PluralRules(key).select(args.count);
  return (forms[form] ?? forms.other).replace(/\{(\w+)\}/g, (_, name) => {
    if (placeholders[name] === "string" && typeof args[name] === "string")
      return args[name];
    if (placeholders[name] !== "integer" || !Number.isSafeInteger(args[name]))
      throw new TypeError(id + " requires integer " + name);
    return new Intl.NumberFormat(key).format(args[name]);
  });
}

export function localize(id, args) {
  return message(id, args, language.code);
}
