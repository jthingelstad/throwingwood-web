// The small pictures the race is told in: a kubb and the king, drawn the game's way
// (paper wood, ink edge). Each is an SVG string sized by its box.
const INK = "#16130f";

export const kubbGlyph = () =>
  `<svg viewBox="0 0 14 26" aria-hidden="true"><rect class="w" x="1.5" y="1.5" width="11" height="23" rx="1.6" stroke="${INK}" stroke-width="2.4"/><rect class="hd" x="1.5" y="1.5" width="11" height="5.5" rx="1.6" stroke="${INK}" stroke-width="2.4"/></svg>`;

export const kingGlyph = () =>
  `<svg viewBox="0 0 22 30" aria-hidden="true"><path class="w" d="M5 11h12v16.5H5z" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/><path class="cr" d="M2.5 11 4 2.5l4.2 4.6L11 1.6l2.8 5.5L18 2.5l1.5 8.5z" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/></svg>`;

export const batonGlyph = () =>
  `<svg viewBox="0 0 12 28" aria-hidden="true"><rect x="2" y="1.5" width="8" height="25" rx="4" fill="#ecd09a" stroke="${INK}" stroke-width="2.2"/></svg>`;
