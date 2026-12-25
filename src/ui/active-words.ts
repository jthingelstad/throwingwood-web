// One device in use at a time (Jamie, 2026-12-19; backend/api/API.md "The device in use"):
// the words a device says when the account is in use on another one. Every device stays
// signed in; the one not in use may look (Locker, games, cards, watching) but not play,
// and USE HERE makes it the one in use. The words contract (contract/words.json,
// `active`) carries them to the Apple apps and Android.
import { wordTable } from "../game/translate.ts";
export const ACTIVE_TEXT = wordTable({
  // the notice's title and line where a pitch is joined, and its two buttons
  title: "Playing on another device",
  line: "You are signed in here too. Use this device to play here; the other one stops.",
  useHere: "USE HERE",
  home: "HOME",
  // the line when USE HERE could not be made to work
  failed: "That did not work. Try again in a moment.",
  // the Shop's line for a purchase refused while another device is in use, USE HERE
  // under it
  shop: "Playing on another device",
});
