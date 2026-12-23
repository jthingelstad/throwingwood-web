// The shade behind a race's end card. The card fades out at its top over the pitch. One
// as wide as the screen (a phone), or that nearly fills it, would leave the hall's white wall
// as a bright band across the top: it has the shade over the whole screen instead (style.css
// `.sp-full`). One taller than the screen scrolls, and
// opens on its buttons.
export const NEAR_TOP = 120; // px of the pitch left over the card, below which it is full

export function endShade(root) {
  const fit = () => {
    const card = root.firstElementChild;
    if (!card) return;
    const room = root.clientHeight - card.offsetHeight;
    const across = card.offsetWidth >= root.clientWidth;
    root.classList.toggle("sp-full", across || room < NEAR_TOP);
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
