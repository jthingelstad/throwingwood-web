// Whether this page may open a game mode (docs/MODES.md "Who may open one"). A mode's
// address names it (`?variant=<id>`). A game on this device opens for anybody, a shared
// pitch for a signed-in player. A paused mode, or one this page does not carry, gets a
// card that says so plainly, and nothing of the mode is loaded.
import { phrase, sentence, wordTable } from "../game/translate.js";
import { hasMode, loadMode } from "./index.js";

export const DOOR_WORDS = wordTable({
  kicker: "THROWING WOOD",
  title: "This one is not open yet",
  soon: "This game is not on the site yet. It will be soon.",
  away: "We could not look up your account just now. Check your connection and try again.",
  signIn: "SIGN IN",
  noCard: "Make your profile",
  noCardText: "No profile yet. Make one so players see your name and king.",
  makeCard: "MAKE YOUR PROFILE",
  again: "TRY AGAIN",
  home: "HOME",
});

// "open", or why not: "soon" (this page has no such mode, or its engine does not play it
// yet), "away" (the api did not answer), "signed-out", or "no-card" (signed in with no
// profile yet: a shared pitch takes a player by their card).
export function doorTo(variant, { signedIn, profile = true, engine = true }) {
  if (!hasMode(variant) || !engine) return "soon";
  if (signedIn == null) return "away";
  if (!signedIn) return "signed-out";
  return profile ? "open" : "no-card";
}

// Who asks, and that it takes an account: { name, mode } or null when not known.
function friendAsks(from) {
  const free = phrase("You need a free account to play together.");
  return from?.name && from?.mode
    ? `${sentence`${from.name} invites you to ${from.mode}.`} ${free}`
    : free;
}

// The mode's module, or null once the card that says why not is up.
//   signedIn()              whether somebody is, or null (src/game/profile.js)
//   engine                  whether this build's engine for modes plays this one
//   offline()               a game on this device, which needs no account
//   disabled()              the mode is paused
//   returning()             a link to a pitch, where a match begun before the pause may
//                           finish: the pitch server says whether this player's may
//   signIn()                the sign-in sheet; true once signed in, or null without one
//   profile()               whether who is signed in has a profile
//   invite()                who made the pitch this link is to, by name, or null: said on
//                           the card that asks a friend to sign in
//   makeProfile()           the profile's editor; true once there is one. A new player's
//                           comes up by itself after they sign in
export async function openDoor(
  variant,
  {
    signedIn,
    engine = true,
    offline = () => false,
    returning = () => false,
    disabled = () => false,
    signIn,
    profile = () => true,
    makeProfile = null,
    invite = null,
    cards,
    home,
    reload,
    load = loadMode,
  },
) {
  const { away, soon } = DOOR_WORDS;
  let arrived = false; // signed in at this door
  for (;;) {
    if (
      engine &&
      hasMode(variant) &&
      (offline() || (signedIn() && profile() && returning()))
    )
      return load(variant);
    const why = disabled()
      ? "disabled"
      : doorTo(variant, {
          signedIn: signedIn(),
          profile: profile(),
          engine,
        });
    if (why === "open") return load(variant);
    if (why === "no-card" && arrived && makeProfile) {
      arrived = false;
      if (await makeProfile()) continue;
    }
    const from =
      why === "signed-out" && invite ? await invite().catch(() => null) : null;
    const again = await new Promise((resolve) => {
      const actions = [[DOOR_WORDS.home, home, "quiet"]];
      if (why === "signed-out" && signIn)
        actions.unshift([
          DOOR_WORDS.signIn,
          async () => {
            if (!(await signIn())) return;
            arrived = true;
            resolve(true);
          },
          "go",
        ]);
      if (why === "no-card" && makeProfile)
        actions.unshift([
          DOOR_WORDS.makeCard,
          async () => (await makeProfile()) && resolve(true),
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
              : why === "no-card"
                ? DOOR_WORDS.noCard
                : DOOR_WORDS.title,
        text:
          {
            away,
            soon,
            "no-card": DOOR_WORDS.noCardText,
            "signed-out": invite ? friendAsks(from) : null,
          }[why] ?? null,
        actions,
        test: `mode-${why}`,
      });
    });
    if (again) cards.close();
  }
}
