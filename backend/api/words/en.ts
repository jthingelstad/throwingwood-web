export default {
  levels: { beginner: "Beginner", club: "Club", pro: "Pro" },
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
    const where = name || "a pitch you follow";
    const count = `${people} ${people === 1 ? "player" : "players"}`;
    if (who && people > 1)
      return `${who} came to ${where}${level}, ${count} on. Tap to join.`;
    return `${who ? who + " is" : count} on ${where}${level}. Tap to join.`;
  },
  turn: (name: string | null) =>
    `It’s your turn${name ? ` on ${name}` : ""}. Tap to play.`,
  // a player's Backyard in the two above: theirs by name, or the reader's own
  backyard: (name: string | null) =>
    name ? `${name}’s Backyard` : "your Backyard",
  mail: {
    subject: "Sign in to Throwing Wood",
    greeting: "Hej! Here is your way in.",
    link: "Sign in to Throwing Wood with this link:",
    orCode: "Or type this code:",
    button: "Sign in",
    instructions:
      "Tap the button to sign in. Or type the code where you asked for it.",
    yourCode: "Your code",
    preview: (code: string) =>
      `Your code is ${code}. It works for 15 minutes, once.`,
    validity:
      "The link and the code work once, for 15 minutes. Asking again replaces them.",
    buttonValidity:
      "The button and the code work once, for 15 minutes. Asking again replaces them.",
    ignore:
      "Did not ask to sign in? Ignore this mail: nothing happens without it.",
    fallback: "Button not working? Open this link:",
  },
};
