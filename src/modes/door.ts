// Whether this page opens a game mode (docs/MODES.md "Who may open one"). A mode's address
// names it (`?variant=<id>`). A live mode is everybody's, signed in or not, on this device
// and on a pitch alike. A paused mode, or one this page does not carry, gets a card that
// says so plainly, and nothing of the mode is loaded.
import { phrase, wordTable } from "../game/translate.ts";
import { hasMode, loadMode } from "./index.ts";

export const DOOR_WORDS = wordTable({
  kicker: "THROWING WOOD",
  title: "This one is not open yet",
  soon: "This game is not on the site yet. It will be soon.",
  home: "HOME",
});

// "open", or why not: "disabled" (paused), or "soon" (this page has no such mode, or its
// engine does not play it yet).
export function doorTo(
  variant: string | null,
  {
    engine = true,
    disabled = false,
    returning = false,
  }: { engine?: boolean; disabled?: boolean; returning?: boolean } = {},
) {
  if (!engine || !hasMode(variant)) return "soon";
  return disabled && !returning ? "disabled" : "open";
}

// The mode's module; or the card that says why not, for good.
//   engine        whether this build's engine for modes plays this one
//   disabled()    the mode is paused
//   returning()   what was begun before the pause may finish: a game kept on this device,
//                 or a link to a pitch (the pitch server says whether this player's may)
export async function openDoor(
  variant: string | null,
  {
    engine = true,
    disabled = () => false,
    returning = () => false,
    cards,
    home,
    load = loadMode,
  }: {
    signedIn?: any;
    engine?: boolean;
    offline?: (...args: any[]) => any;
    returning?: (...args: any[]) => any;
    disabled?: (...args: any[]) => any;
    signIn?: any;
    profile?: (...args: any[]) => any;
    makeProfile?: any;
    invite?: any;
    cards?: any;
    home?: any;
    reload?: any;
    load?: (...args: any[]) => any;
  },
) {
  const why = doorTo(variant, {
    engine,
    disabled: disabled(),
    returning: returning(),
  });
  if (why === "open") return load(variant);
  cards.notice({
    kicker: DOOR_WORDS.kicker,
    title:
      why === "disabled"
        ? phrase("This mode is currently unavailable.")
        : DOOR_WORDS.title,
    text: why === "soon" ? DOOR_WORDS.soon : null,
    actions: [[DOOR_WORDS.home, home, "quiet by-back"]],
    test: `mode-${why}`,
  });
  return new Promise(() => {});
}
