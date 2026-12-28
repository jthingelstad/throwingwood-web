export default {
  levels: { beginner: "Nybörjare", club: "Klubb", pro: "Proffs" },
  push({
    people,
    name,
    level,
    who,
  }: {
    people: number;
    name?: any;
    level: string;
    who: string | null;
  }) {
    const where = name || "en plan du följer";
    const count = `${people} spelare`;
    if (who && people > 1)
      return `${who} kom till ${where}${level}. ${count} är där. Tryck för att gå med.`;
    return `${who || count} är på ${where}${level}. Tryck för att gå med.`;
  },
  turn: (name: string | null) =>
    `Det är din tur${name ? ` på ${name}` : ""}. Tryck för att spela.`,
  // a player's Backyard in the two above: theirs by name, or the reader's own
  backyard: (name: string | null) =>
    name ? `${name}s bakgård` : "din bakgård",
  mail: {
    subject: "Logga in på Throwing Wood",
    greeting: "Hej! Så här loggar du in.",
    link: "Följ länken för att logga in på Throwing Wood.",
    orCode: "Eller ange koden",
    button: "Logga in",
    instructions:
      "Tryck på knappen för att logga in eller ange koden där du begärde den.",
    yourCode: "Din kod",
    preview: (code: string) =>
      `Din kod är ${code}. Den gäller en gång inom 15 minuter.`,
    validity:
      "Länken och koden gäller för en inloggning inom 15 minuter. Om du ber om en ny kod ersätts båda.",
    ignore:
      "Bad du inte om att logga in? Då kan du bortse från det här meddelandet.",
    fallback: "Fungerar inte knappen? Öppna den här länken.",
  },
};
