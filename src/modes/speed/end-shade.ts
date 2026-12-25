// A race's end card taller than the screen scrolls: it opens on who won, with its buttons
// held at the foot (style.css `.sp-tall`).
export function endShade(root: any) {
  const fit = () => {
    const card = root.firstElementChild;
    if (!card) return;
    root.classList.toggle("sp-tall", card.offsetHeight > root.clientHeight);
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
