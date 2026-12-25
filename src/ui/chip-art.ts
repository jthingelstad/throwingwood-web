// The wood chip's picture (art/emotes/tools/build-chips.mjs draws it into
// public/art/emotes/chips/, each size from the same paths), at a size its screen draws
// one for one: never the small file enlarged.
//
//   chipArt(cssPx)    the chip with its ring, as an <img>'s attributes
//   chipIcon(cssPx)   the plainer chip beside a price
//   chipFiles(ratio)  every chip file a screen of that pixel ratio shows (the preload)

const DIR = "/art/emotes/chips/";
// [device pixels, file], smallest first: chips/index.json's (tests/ui/chip-art.test.mjs)
export const CHIP_COUNTERS = [
  [72, `${DIR}counter.png`],
  [144, `${DIR}counter-144.png`],
  [288, `${DIR}counter-288.png`],
];
export const CHIP_ICONS = [
  [42, `${DIR}inline.png`],
  [112, `${DIR}inline-112.png`],
];

const RATIOS = [1, 2, 3, 4];

// The smallest file that covers `px` device pixels.
const fileFor = (files: any[][], px: number) =>
  (files.find(([size]) => size >= px) ?? files[files.length - 1])[1];

const attrs = (files: any[][], cssPx: number) => ({
  src: fileFor(files, cssPx),
  srcset: RATIOS.map((d) => `${fileFor(files, cssPx * d)} ${d}x`).join(", "),
  width: cssPx,
  height: cssPx,
  alt: "",
});

export const chipArt = (cssPx: number) => attrs(CHIP_COUNTERS, cssPx);
export const chipIcon = (cssPx: number) => attrs(CHIP_ICONS, cssPx);

// The sizes the game draws in CSS pixels: the lines and lists, the bars and end card, the
// Locker and gift card; the prices.
const COUNTER_PX = [22, 34, 36, 38, 40, 44, 72];
const ICON_PX = [16, 22, 26];

export function chipFiles(ratio = globalThis.devicePixelRatio || 1) {
  const d = Math.min(RATIOS[RATIOS.length - 1], Math.max(1, Math.ceil(ratio)));
  return [
    ...new Set([
      ...ICON_PX.map((px) => fileFor(CHIP_ICONS, px * d)),
      ...COUNTER_PX.map((px) => fileFor(CHIP_COUNTERS, px * d)),
    ]),
  ];
}
