// The shade behind a race's end card. The card fades out at its top over the pitch. One
// that nearly fills the screen (a phone, once the chips and badges are in) would fade
// just short of the top and leave a bright strip of the hall there: it has the shade over
// the whole screen instead (style.css `.sp-full`). One taller than the screen scrolls, and
// opens on its buttons.
export const NEAR_TOP = 120; // px of the pitch left over the card, below which it is full

export function endShade(root) {
  const fit = () => {
    const card = root.firstElementChild;
    if (!card) return;
    const room = root.clientHeight - card.offsetHeight;
    root.classList.toggle("sp-full", room < NEAR_TOP);
    if (room < 0) root.scrollTop = root.scrollHeight;
  };
  // the card is drawn anew by each show(), and grows as what the game paid comes in
  const size = new ResizeObserver(fit);
  const drawn = new MutationObserver(() => {
    size.disconnect();
    size.observe(root);
    if (root.firstElementChild) size.observe(root.firstElementChild);
  });
  drawn.observe(root, { childList: true });
  return () => {
    drawn.disconnect();
    size.disconnect();
  };
}
