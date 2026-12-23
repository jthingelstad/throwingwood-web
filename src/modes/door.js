// Whether this page may open a game mode (docs/MODES.md "Who may open one"). A mode's
// address names it (`?variant=<id>`), and only an account whose `modes` has it goes in.
// Everybody else gets a card that says so plainly; nothing of the mode is loaded for them.
import { wordTable } from "../game/translate.js";
import { hasMode, loadMode, modesFor } from "./index.js";

export const DOOR_WORDS = wordTable({
  kicker: "THROWING WOOD",
  title: "This one is not open yet",
  closed:
    "This link is for a game that a few players are trying out first. There is plenty of Kubb to play meanwhile.",
  signedOut:
    "This link is for a game that a few players are trying out first. If you are one of them, sign in.",
  soon: "This game is not on the site yet. It will be soon.",
  away: "We could not look up your account just now. Check your connection and try again.",
  signIn: "SIGN IN",
  again: "TRY AGAIN",
  home: "HOME",
});

// "open", or why not: "closed" (not this account's, or no such mode), "signed-out",
// "away" (the api did not answer), or "soon" (this build's engine does not play it yet).
export function doorTo(variant, { account, signedIn, engine = true }) {
  if (signedIn == null) return "away";
  if (!signedIn) return "signed-out";
  if (!hasMode(variant) || !modesFor(account).includes(variant))
    return "closed";
  return engine ? "open" : "soon";
}

// The mode's module, or null once the card that says why not is up.
//   account(), signedIn()   the page's account now (src/game/profile.js)
//   engine                  whether this build's engine for modes plays this one
//   signIn()                the sign-in sheet; true once signed in, or null without one
export async function openDoor(
  variant,
  {
    account,
    signedIn,
    engine = true,
    signIn,
    cards,
    home,
    reload,
    load = loadMode,
  },
) {
  const { closed, away, soon, signedOut } = DOOR_WORDS;
  for (;;) {
    const why = doorTo(variant, {
      account: account(),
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
        title: DOOR_WORDS.title,
        text: { closed, away, soon, "signed-out": signedOut }[why],
        actions,
        test: `mode-${why}`,
      });
    });
    if (again) cards.close();
  }
}
