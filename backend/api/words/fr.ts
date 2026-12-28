export default {
  levels: { beginner: "Débutant", club: "Club", pro: "Pro" },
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
    const where = name || "un terrain que tu suis";
    const count = people === 1 ? "1 joueur" : `${people} joueurs`;
    if (who && people > 1)
      return `${who} arrive sur ${where}${level}. ${count} sur place. Touche pour rejoindre.`;
    return `${who ? who + " est" : count} sur ${where}${level}. Touche pour rejoindre.`;
  },
  turn: (name: string | null) =>
    `C’est ton tour${name ? ` sur ${name}` : ""}. Touche pour jouer.`,
  // a player's Backyard in the two above: theirs by name, or the reader's own
  backyard: (name: string | null) =>
    name ? `le jardin de ${name}` : "ton jardin",
  mail: {
    subject: "Connexion à Throwing Wood",
    greeting: "Hej ! Voici de quoi te connecter.",
    link: "Connecte-toi à Throwing Wood avec ce lien :",
    orCode: "Ou saisis ce code :",
    button: "Se connecter",
    instructions:
      "Touche le bouton pour te connecter, ou saisis le code là où tu l’as demandé.",
    yourCode: "Ton code",
    preview: (code: string) =>
      `Ton code est ${code}. Il est valable une seule fois, pendant 15 minutes.`,
    validity:
      "Le lien et le code sont valables une seule fois, pendant 15 minutes. Une nouvelle demande les remplace.",
    buttonValidity:
      "Le bouton et le code sont valables une seule fois, pendant 15 minutes. Une nouvelle demande les remplace.",
    ignore:
      "Tu n’as pas demandé à te connecter ? Ignore cet e-mail : il ne se passera rien.",
    fallback: "Le bouton ne marche pas ? Ouvre ce lien :",
  },
};
