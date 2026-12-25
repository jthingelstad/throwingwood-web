import { language } from "./language.ts";
import { ACTIVE_TEXT } from "../ui/active-words.ts";
import { files, table } from "../languages/index.ts";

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
  guided: ["Guidat kast", "Geführter Wurf", "Lanzamiento guiado"],
  field: ["Fält · 4,25 m", "Feld · 4,25 m", "Campo · 4,25 m"],
  skip: ["Hoppa över", "Überspringen", "Omitir"],
  again: ["Visa mig", "Anleitung", "Guíame"],
  throw: ["KASTA", "WERFEN", "LANZAR"],
  power: ["KRAFT", "KRAFT", "POTENCIA"],
  release: ["SLÄPP", "LOSLASSEN", "SOLTAR"],
  ready: [
    "Tryck på KASTA. Följ spetsen.",
    "Drücke WERFEN. Achte auf die Spitze.",
    "Pulsa LANZAR. Fíjate en la punta.",
  ],
  moving: [
    "Nu fortsätter handen att röra sig.",
    "Diesmal bewegt sich die Hand weiter.",
    "Esta vez la mano no se detiene.",
  ],
  aim: [
    "Välj ett mål och tryck på KASTA.",
    "Wähle ein Ziel und drücke WERFEN.",
    "Elige un objetivo y pulsa LANZAR.",
  ],
  white: [
    "Tryck på KRAFT vid de vita strecken.",
    "Drücke KRAFT bei den weißen Streifen.",
    "Pulsa POTENCIA en las franjas blancas.",
  ],
  gold: [
    "Tryck på SLÄPP vid guld.",
    "Drücke LOSLASSEN bei Gold.",
    "Pulsa SOLTAR en la franja dorada.",
  ],
  waitWhite: [
    "Följ spetsen till vitt.",
    "Folge der Spitze bis Weiß.",
    "Mira cómo la punta se acerca a las franjas blancas.",
  ],
  waitGold: [
    "Följ spetsen till guld.",
    "Folge der Spitze bis Gold.",
    "Mira cómo la punta se acerca a la franja dorada.",
  ],
  set: [
    "Tryck på KRAFT för att svinga framåt.",
    "Drücke KRAFT, um nach vorn zu schwingen.",
    "Pulsa POTENCIA para iniciar el impulso.",
  ],
  letGo: [
    "Tryck på SLÄPP för att släppa.",
    "Drücke LOSLASSEN, um loszulassen.",
    "Ahora pulsa SOLTAR.",
  ],
  start: [
    "För tidigt. Vänta på vitt.",
    "Zu früh. Warte auf Weiß.",
    "Demasiado pronto. Espera a las franjas blancas.",
  ],
  soon: [
    "För tidigt. Vänta på guld.",
    "Zu früh. Warte auf Gold.",
    "Demasiado pronto. Espera a la franja dorada.",
  ],
  missedPower: [
    "Du missade KRAFT. Tryck vid vitt.",
    "KRAFT verpasst. Drücke bei Weiß.",
    "Se te pasó POTENCIA. Pulsa en las franjas blancas.",
  ],
  missedRelease: [
    "Du missade SLÄPP. Tryck vid guld.",
    "LOSLASSEN verpasst. Drücke bei Gold.",
    "Se te pasó SOLTAR. Pulsa en la franja dorada.",
  ],
  short: [
    "För kort. Tryck lite senare vid vitt.",
    "Zu kurz. Drücke bei Weiß etwas später.",
    "Se quedó corto. Pulsa POTENCIA un poco más tarde.",
  ],
  long: [
    "För långt. Tryck lite tidigare vid vitt.",
    "Zu weit. Drücke bei Weiß etwas früher.",
    "Se pasó. Pulsa POTENCIA un poco antes.",
  ],
  right: [
    "För långt åt höger. Tryck lite senare vid guld.",
    "Zu weit rechts. Drücke bei Gold etwas später.",
    "Se fue a la derecha. Pulsa SOLTAR un poco más tarde.",
  ],
  left: [
    "För långt åt vänster. Tryck lite tidigare vid guld.",
    "Zu weit links. Drücke bei Gold etwas früher.",
    "Se fue a la izquierda. Pulsa SOLTAR un poco antes.",
  ],
  aimAgain: [
    "Bra tajming. Kontrollera siktet.",
    "Gutes Timing. Prüfe dein Ziel.",
    "¡Buen ritmo! Ajusta la puntería.",
  ],
  blocked: [
    "Du snuddade vid trä på marken. Ta ett steg åt sidan.",
    "Gefallenes Holz gestreift. Geh einen Schritt zur Seite.",
    "Rozaste una pieza caída. Da un paso al lado.",
  ],
  race: [
    "I lopp gäller standardtempo.",
    "Rennen verwenden das Standardtempo.",
    "Las carreras usan el ritmo estándar.",
  ],
};

function label(
  context: string,
  en: string,
  sv: string,
  de: string,
  es: string,
  placeholders: any = {},
) {
  return {
    context,
    placeholders,
    locales: {
      en: { other: en },
      sv: { other: sv },
      de: { other: de },
      es: { other: es },
    },
  };
}

export const messages = {
  "language.title": label(
    "Language preference in Settings",
    "Language",
    "Språk",
    "Sprache",
    "Idioma",
  ),
  "language.automatic": label(
    "Follow preferred device languages",
    "Automatic",
    "Automatiskt",
    "Automatisch",
    "Automático",
  ),
  ...Object.fromEntries(
    Object.entries(table).map(([code, { name }]) => [
      "language." + code,
      label("Language name in its own language", name, name, name, name),
    ]),
  ),
  "language.account": label(
    "Language preference for signed-in players",
    "Saved to your account.",
    "Sparas på ditt konto.",
    "Wird in deinem Konto gespeichert.",
    "Se guarda en tu cuenta.",
  ),
  "language.guest": label(
    "Language preference for guests",
    "Saved on this device.",
    "Sparas på den här enheten.",
    "Wird auf diesem Gerät gespeichert.",
    "Se guarda en este dispositivo.",
  ),
  "language.failed": label(
    "Language save failed",
    "Couldn’t save the language. Try again.",
    "Det gick inte att spara språket. Försök igen.",
    "Die Sprache konnte nicht gespeichert werden. Versuche es erneut.",
    "No se pudo guardar el idioma. Inténtalo de nuevo.",
  ),
  "language.missing": label(
    "Language words did not load",
    "Couldn’t load this language. Check your connection and pick it again.",
    "Det gick inte att hämta språket. Kontrollera anslutningen och välj det igen.",
    "Die Sprache konnte nicht geladen werden. Prüfe deine Verbindung und wähle sie noch einmal.",
    "No se pudo cargar el idioma. Revisa tu conexión y vuelve a elegirlo.",
  ),
  "language.saving": label(
    "Language save in progress",
    "Saving…",
    "Sparar…",
    "Wird gespeichert…",
    "Guardando…",
  ),
  "sharePitch.title": label(
    "Share sheet title with pitch name",
    "Share {name}",
    "Dela {name}",
    "{name} teilen",
    "Compartir {name}",
    { name: "string" },
  ),
  "sharePitch.titleQuick": label(
    "Share sheet title without pitch name",
    "Share this pitch",
    "Dela den här planen",
    "Dieses Spielfeld teilen",
    "Compartir este campo",
  ),
  "sharePitch.message": label(
    "Invitation sent with a named pitch link",
    "Come throw some wood on {name}.",
    "Kom och spela kubb på {name}.",
    "Spiel mit mir Kubb auf {name}.",
    "Ven a jugar al kubb conmigo en {name}.",
    { name: "string" },
  ),
  "sharePitch.messageQuick": label(
    "Invitation with no pitch name",
    "Come throw some wood with me.",
    "Kom och spela kubb med mig.",
    "Spiel mit mir Kubb.",
    "¡Ven a jugar al kubb conmigo!",
  ),
  "sharePitch.invite": label(
    "Lobby invitation button",
    "INVITE BY LINK",
    "BJUD IN VIA LÄNK",
    "PER LINK EINLADEN",
    "INVITAR POR ENLACE",
  ),
  "sharePitch.share": label(
    "Share pitch button",
    "SHARE",
    "DELA",
    "TEILEN",
    "COMPARTIR",
  ),
  "sharePitch.close": label(
    "Close the share sheet",
    "CLOSE",
    "STÄNG",
    "SCHLIESSEN",
    "CERRAR",
  ),
  "sharePitch.skip": label(
    "Option to include PIN in link",
    "Let the link skip the PIN",
    "Släpp in alla med länken utan PIN-kod",
    "PIN mit diesem Link überspringen",
    "Permitir el acceso sin PIN con este enlace",
  ),
  "sharePitch.skipOn": label(
    "PIN included in link",
    "Anyone with this link gets in. Turn it off to make them ask you for the PIN.",
    "Alla med länken kan gå med. Stäng av om de ska behöva be dig om PIN-koden.",
    "Mit diesem Link kann jeder beitreten. Schalte die Option aus, damit man dich nach der PIN fragen muss.",
    "Cualquiera que tenga el enlace puede entrar. Desactiva esta opción para que te pidan el PIN.",
  ),
  "sharePitch.skipOff": label(
    "PIN omitted by owner",
    "They will need the PIN from you.",
    "De behöver PIN-koden från dig.",
    "Andere brauchen die PIN von dir.",
    "Tendrán que pedirte el PIN.",
  ),
  "sharePitch.askMaker": label(
    "PIN needed from named pitch owner",
    "They will need the PIN from {name}.",
    "De behöver PIN-koden från {name}.",
    "Andere brauchen die PIN von {name}.",
    "Tendrán que pedirle el PIN a {name}.",
    { name: "string" },
  ),
  "sharePitch.askOwner": label(
    "PIN needed from pitch owner",
    "They will need the PIN from the pitch's owner.",
    "De behöver PIN-koden från planens ägare.",
    "Andere brauchen die PIN vom Besitzer des Spielfelds.",
    "Tendrán que pedirle el PIN a quien creó el campo.",
  ),
  "sharePitch.copied": label(
    "Link copied to clipboard",
    "Copied. Paste it to a friend.",
    "Kopierat. Klistra in i ett meddelande till en vän.",
    "Kopiert. Füge den Link in eine Nachricht ein.",
    "Enlace copiado. Pégalo en un mensaje para un amigo.",
  ),
  "sharePitch.modeTitle": label(
    "Title for a mode invitation",
    "Ask a friend to play",
    "Bjud in en vän",
    "Lade jemanden zum Spielen ein",
    "Invita a un amigo a jugar",
  ),
  "sharePitch.modeMessage": label(
    "Invite someone to a specific game mode",
    "Come play {name} with me.",
    "Kom och spela {name} med mig.",
    "Spiel mit mir {name}.",
    "¡Juega a {name} conmigo!",
    { name: "string" },
  ),
  "sharePitch.modeShare": label(
    "Mode lobby share button",
    "SHARE THE LINK",
    "DELA LÄNKEN",
    "LINK TEILEN",
    "COMPARTIR ENLACE",
  ),
  ...Object.fromEntries(
    Object.entries(HAND_EN).map(([key, english]) => [
      "timedHand." + key,
      label(
        ["throw", "power", "release", "skip", "again"].includes(key)
          ? "Throw control button and accessible label"
          : "Throw lesson, visible cue and spoken prompt",
        english,
        ...((hand as Record<string, any>)[key] as [string, string, string]),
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
      es: { one: "{count} carrera", other: "{count} carreras" },
    },
  },
  "baseball.final": label(
    "Final score, side A then side B",
    "Final, {a} to {b}",
    "Slutresultat, {a} mot {b}",
    "Endstand, {a} zu {b}",
    "Resultado final, {a} a {b}",
    { a: "integer", b: "integer" },
  ),
  "active.failed": label(
    "Moving play to this device failed",
    ACTIVE_TEXT.failed,
    "Det gick inte. Försök igen om en stund.",
    "Das hat nicht geklappt. Versuche es gleich noch einmal.",
    "No funcionó. Vuelve a intentarlo en un momento.",
  ),
};

// A language with a file of its own: a message is its text, or its plural forms.
for (const [code, words] of files())
  for (const [id, entry] of Object.entries(messages)) {
    const text = /^language\.[a-z]{2}$/.test(id)
      ? entry.locales.en.other
      : words.messages?.[id];
    if (text)
      (entry.locales as Record<string, any>)[code] =
        typeof text === "string" ? { other: text } : text;
  }

// Look up a whole message at a time. Keep engine-side data locale neutral.
export function message(id: string, args: any = {}, locale = "en") {
  const { placeholders, locales } = (messages as Record<string, any>)[id];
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
  return (forms[form] ?? forms.other).replace(
    /\{(\w+)\}/g,
    (_: string, name: string) => {
      if (placeholders[name] === "string" && typeof args[name] === "string")
        return args[name];
      if (placeholders[name] !== "integer" || !Number.isSafeInteger(args[name]))
        throw new TypeError(id + " requires integer " + name);
      return new Intl.NumberFormat(key).format(args[name]);
    },
  );
}

export function localize(id: string, args?: Record<string, any>) {
  return message(id, args, language.code);
}
