// The end card's frame, the same for every mode (docs/MODES.md "The end"): the dialog and
// its name, the ways on from a finished game, and where the focus goes. A mode gives its
// own look and what stands in it.
import { wordTable } from "../game/translate.ts";
import { button, h } from "../ui/dom.ts";

const WORDS = wordTable({
  again: "Play again",
  other: "Play something else",
  home: "Home",
  games: "Games",
});
const KINDS = { again: "go", other: "quiet", home: "quiet", games: "" };

const plain = (
  id: string,
  words: string,
  onclick: ((...args: any[]) => any) | undefined,
  attrs: any,
) => button(words, onclick, (KINDS as Record<string, any>)[id], attrs);

// tag: the card's element ("div.bb-page"). title: who won, the dialog's name.
// way(id, words, onclick, attrs): the mode's own button for a way on, or the game's.
// take(fn): a way on pressed; it goes at once unless the mode has it wait.
// fill(ways): what stands in the card, with each way's button ({ again, other, home,
// games }) or null where the shell offers none.
export function endCard(
  ctx: Record<string, any>,
  tag: string,
  {
    title,
    test = null,
    way = plain,
    take = (fn) => fn(),
  }: {
    title?: any;
    test?: any;
    way?: (...args: any[]) => any;
    take?: (...args: any[]) => any;
  },
  fill: (...args: any[]) => any,
) {
  const { again, mayAgain, home, games, other } = ctx.actions ?? {};
  const ways: Record<string, any> = {};
  for (const [id, fn] of Object.entries({
    again: mayAgain?.() === false ? null : again,
    other: other?.(),
    home,
    games,
  }))
    ways[id] = fn
      ? way(id, WORDS[id], () => take(fn), { "data-test": `end-${id}` })
      : null;
  const el = h(
    tag,
    { role: "dialog", "aria-label": title, "data-test": test },
    fill(ways),
  );
  return {
    el,
    // once it is on the page
    focus: () => ways.again?.focus({ preventScroll: true }),
  };
}
