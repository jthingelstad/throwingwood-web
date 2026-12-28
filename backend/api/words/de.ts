export default {
  levels: { beginner: "Anfänger", club: "Verein", pro: "Profi" },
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
    const where = name || "einem Spielfeld, dem du folgst";
    const count = people === 1 ? "1 Spieler ist" : `${people} Spieler sind`;
    if (who && people > 1)
      return `${who} ist jetzt auf ${where}${level}. ${count} da. Tippe zum Mitspielen.`;
    return `${who ? who + " ist" : count} auf ${where}${level}. Tippe zum Mitspielen.`;
  },
  turn: (name: string | null) =>
    `Du bist${name ? ` auf ${name}` : ""} dran. Tippe zum Spielen.`,
  // a player's Backyard in the two above: theirs by name, or the reader's own
  backyard: (name: string | null) =>
    name ? `dem Hinterhof von ${name}` : "deinem Hinterhof",
  mail: {
    subject: "Bei Throwing Wood anmelden",
    greeting: "Hallo! So meldest du dich an.",
    link: "Melde dich über diesen Link bei Throwing Wood an.",
    orCode: "Oder gib diesen Code ein",
    button: "Anmelden",
    instructions:
      "Tippe auf die Schaltfläche oder gib den Code dort ein, wo du ihn angefordert hast.",
    yourCode: "Dein Code",
    preview: (code: string) =>
      `Dein Code ist ${code}. Er gilt einmal innerhalb von 15 Minuten.`,
    validity:
      "Link und Code gelten für eine Anmeldung innerhalb von 15 Minuten. Wenn du einen neuen Code anforderst, werden beide ersetzt.",
    ignore:
      "Du hast keine Anmeldung angefordert? Dann ignoriere diese Nachricht.",
    fallback: "Funktioniert die Schaltfläche nicht? Öffne diesen Link.",
  },
};
