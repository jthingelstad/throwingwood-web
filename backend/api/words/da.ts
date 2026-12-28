export default {
  levels: { beginner: "Begynder", club: "Klub", pro: "Pro" },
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
    const where = name || "en bane, du følger";
    const count = `${people} ${people === 1 ? "spiller" : "spillere"}`;
    if (who && people > 1)
      return `${who} kom til ${where}${level}. ${count} er der nu. Tryk for at være med.`;
    return `${who || count} er på ${where}${level}. Tryk for at være med.`;
  },
  turn: (name: string | null) =>
    `Det er din tur${name ? ` på ${name}` : ""}. Tryk for at spille.`,
  // a player's Backyard in the two above: theirs by name, or the reader's own
  backyard: (name: string | null) =>
    name ? `${name}s baghave` : "din baghave",
  mail: {
    subject: "Log ind på Throwing Wood",
    greeting: "Hej! Sådan logger du ind.",
    link: "Log ind på Throwing Wood med dette link:",
    orCode: "Eller skriv denne kode:",
    button: "Log ind",
    instructions:
      "Tryk på knappen for at logge ind. Eller skriv koden der, hvor du bad om den.",
    yourCode: "Din kode",
    preview: (code: string) =>
      `Din kode er ${code}. Den virker én gang inden for 15 minutter.`,
    validity:
      "Linket og koden virker én gang inden for 15 minutter. Beder du om en ny kode, erstattes begge.",
    ignore:
      "Har du ikke bedt om at logge ind? Så kan du se bort fra denne mail. Der sker ikke noget uden den.",
    fallback: "Virker knappen ikke? Åbn dette link:",
  },
};
