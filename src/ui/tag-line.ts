// A tag, small under its name, with a copy button (Throwing Wood 3.0, the plan's
// "Tags": every player, lasting pitch and kept game shows its tag). Quiet on purpose:
// the name is what a player reads first, the tag is for finding and sharing.
//
//   tagLine("#K7QM3RXT")   -> <span class="tag-line">#K7QM3RXT <button>COPY</button></span>
//   tagLine(null)          -> null (a Quick Pitch, a guest, a bot: nothing)
//
// The tag is shown as the api gives it, with its "#" (src/net/tags.ts readTag puts one
// on an older answer's bare 8 characters). COPY puts the tag on the clipboard and says
// COPIED for a moment.
//
// The line itself is a Preact component (src/ui/tag-line.tsx); this is its door for
// the cards built with h(), an element built now (src/ui/preact/bridge.ts element()).
import { readTag } from "../net/tags.ts";
import { element } from "./preact/bridge.ts";
import { TagLine } from "./tag-line.tsx";

export { COPIED_MS, TAG_LINE_TEXT, TagLine } from "./tag-line.tsx";

export function tagLine(
  tag: string | null,
  {
    test = "tag-line",
    clipboard = null,
  }: { test?: string; clipboard?: any } = {},
) {
  const shown = readTag(tag);
  if (!shown) return null;
  return element(TagLine, { tag: shown, test, clipboard }).el;
}
