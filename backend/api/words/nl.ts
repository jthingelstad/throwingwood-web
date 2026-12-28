export default {
  levels: { beginner: "Beginner", club: "Club", pro: "Pro" },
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
    const where = name || "een veld dat je volgt";
    const count = people === 1 ? "1 speler is" : `${people} spelers zijn`;
    if (who && people > 1)
      return `${who} is nu ook op ${where}${level}. Er zijn nu ${people} spelers. Tik om mee te doen.`;
    return `${who ? who + " is" : count} op ${where}${level}. Tik om mee te doen.`;
  },
  turn: (name: string | null) =>
    `Je bent aan de beurt${name ? ` op ${name}` : ""}. Tik om te spelen.`,
  // a player's Backyard in the two above: theirs by name, or the reader's own
  backyard: (name: string | null) =>
    name ? `de achtertuin van ${name}` : "je achtertuin",
  mail: {
    subject: "Inloggen bij Throwing Wood",
    greeting: "Hej! Zo log je in.",
    link: "Log met deze link in bij Throwing Wood.",
    orCode: "Of typ deze code",
    button: "Inloggen",
    instructions:
      "Tik op de knop om in te loggen of typ de code waar je erom vroeg.",
    yourCode: "Je code",
    preview: (code: string) =>
      `Je code is ${code}. Hij werkt één keer, 15 minuten lang.`,
    validity:
      "De link en de code werken één keer, 15 minuten lang. Vraag je een nieuwe code aan, dan vervangt die beide.",
    ignore:
      "Heb je niet gevraagd om in te loggen? Dan kun je deze mail negeren.",
    fallback: "Werkt de knop niet? Open deze link.",
  },
};
