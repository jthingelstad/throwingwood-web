export default {
  levels: { beginner: "Principiante", club: "Club", pro: "Pro" },
  push({
    people,
    name,
    level,
    who,
  }: {
    people: number;
    name: string | null;
    level: string;
    who: string | null;
  }) {
    const where = name || "un campo que sigues";
    const count = people === 1 ? "1 jugador" : `${people} jugadores`;
    if (who && people > 1)
      return `${who} llegó a ${where}${level}. Hay ${count}. Toca para unirte.`;
    return `${who ? who + " está" : "Hay " + count} en ${where}${level}. Toca para unirte.`;
  },
  turn: (name: string | null) =>
    `Te toca jugar${name ? ` en ${name}` : ""}. Toca para continuar.`,
  // a player's Backyard in the two above: theirs by name, or the reader's own
  backyard: (name: string | null) =>
    name ? `el patio de ${name}` : "tu patio",
  mail: {
    subject: "Iniciar sesión en Throwing Wood",
    greeting: "¡Hej! Ya puedes iniciar sesión.",
    link: "Usa este enlace para iniciar sesión en Throwing Wood.",
    orCode: "O ingresa este código:",
    button: "Iniciar sesión",
    instructions:
      "Toca el botón para iniciar sesión o ingresa el código donde lo solicitaste.",
    yourCode: "Tu código",
    preview: (code: string) =>
      `Tu código es ${code}. Puedes usarlo una sola vez en los próximos 15 minutos.`,
    validity:
      "Puedes iniciar sesión una sola vez con el enlace o el código en los próximos 15 minutos. Si pides otro código, se reemplazarán ambos.",
    ignore: "¿No solicitaste iniciar sesión? Puedes ignorar este correo.",
    fallback: "¿No funciona el botón? Abre este enlace.",
  },
};
