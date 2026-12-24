// Whether this page may open a game mode (docs/MODES.md "Who may open one"). A mode's
// address names it (`?variant=<id>`). A game on this device opens for anybody, a shared
// pitch for a signed-in player. A paused mode, or one this page does not carry, gets a
// card that says so plainly, and nothing of the mode is loaded.
import { phrase, wordTable } from "../game/translate.js";
import { hasMode, loadMode } from "./index.js";

export const DOOR_WORDS = wordTable({
  kicker: "THROWING WOOD",
  title: "This one is not open yet",
  soon: "This game is not on the site yet. It will be soon.",
  away: "We could not look up your account just now. Check your connection and try again.",
  signIn: "SIGN IN",
  again: "TRY AGAIN",
  home: "HOME",
});

// "open", or why not: "soon" (this page has no such mode, or its engine does not play it
// yet), "away" (the api did not answer), or "signed-out".
export function doorTo(variant, { signedIn, engine = true }) {
  if (!hasMode(variant) || !engine) return "soon";
  if (signedIn == null) return "away";
  return signedIn ? "open" : "signed-out";
}

// The mode's module, or null once the card that says why not is up.
//   signedIn()              whether somebody is, or null (src/game/profile.js)
//   engine                  whether this build's engine for modes plays this one
//   offline()               a game on this device, which needs no account
//   disabled()              the mode is paused
//   returning()             a link to a pitch, where a match begun before the pause may
//                           finish: the pitch server says whether this player's may
//   signIn()                the sign-in sheet; true once signed in, or null without one
export async function openDoor(
  variant,
  {
    signedIn,
    engine = true,
    offline = () => false,
    returning = () => false,
    disabled = () => false,
    signIn,
    cards,
    home,
    reload,
    load = loadMode,
  },
) {
  const { away, soon } = DOOR_WORDS;
  for (;;) {
    if (
      engine &&
      hasMode(variant) &&
      (offline() || (signedIn() && returning()))
    )
      return load(variant);
    const why = disabled()
      ? "disabled"
      : doorTo(variant, {
          signedIn: signedIn(),
          engine,
        });
    if (why === "open") return load(variant);
    const again = await new Promise((resolve) => {
      const actions = [[DOOR_WORDS.home, home, "quiet"]];
      if (why === "signed-out" && signIn)
        actions.unshift([
          DOOR_WORDS.signIn,
          async () => (await signIn()) && resolve(true),
          "go",
        ]);
      if (why === "away") actions.unshift([DOOR_WORDS.again, reload, "go"]);
      cards.notice({
        kicker: DOOR_WORDS.kicker,
        title:
          why === "disabled"
            ? phrase("This mode is currently unavailable.")
            : why === "signed-out"
              ? phrase("Sign in to play with a friend.")
              : DOOR_WORDS.title,
        text: { away, soon }[why] ?? null,
        actions,
        test: `mode-${why}`,
      });
    });
    if (again) cards.close();
  }
}
