// The chip's picture (src/ui/chip-art.ts): the files are the built ones, at the sizes
// their names and index say, and no place asks for one smaller than it draws.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  CHIP_COUNTERS,
  CHIP_ICONS,
  chipArt,
  chipFiles,
  chipIcon,
} from "../../src/ui/chip-art.ts";

const read = (path) =>
  readFileSync(new URL(`../../public${path}`, import.meta.url));
const index = JSON.parse(read("/art/emotes/chips/index.json"));
const SIZES = new Map(
  [...CHIP_COUNTERS, ...CHIP_ICONS].map(([size, file]) => [file, size]),
);

test("the chip's files are the built index's, each at its own size", () => {
  for (const [id, files] of [
    ["counter", CHIP_COUNTERS],
    ["inline", CHIP_ICONS],
  ]) {
    const icon = index.icons.find((i) => i.id === id);
    assert.deepEqual(
      files,
      icon.sizes.map((s) => [s.width, `/art/emotes/chips/${s.asset}`]),
    );
    for (const [size, file] of files) {
      const png = read(file);
      assert.deepEqual(
        [png.readUInt32BE(16), png.readUInt32BE(20)],
        [size, size],
        file,
      );
      assert.equal(
        createHash("sha256").update(png).digest("hex"),
        icon.sizes.find((s) => s.width === size).sha256,
        file,
      );
    }
  }
});

test("no screen from 1x to 4x enlarges a chip, and the preload has each file it shows", () => {
  const places = [
    ...[22, 34, 36, 38, 40, 44, 72].map((px) => [px, chipArt(px)]),
    ...[16, 22, 26].map((px) => [px, chipIcon(px)]),
  ];
  for (const [px, img] of places) {
    assert.equal(img.width, px);
    assert.ok(SIZES.get(img.src) >= px);
    for (const candidate of img.srcset.split(", ")) {
      const [file, x] = candidate.split(" ");
      const ratio = parseInt(x, 10);
      assert.ok(SIZES.get(file) >= px * ratio, `${px} px at ${x}: ${file}`);
      assert.ok(chipFiles(ratio).includes(file), `${file} at ${x}`);
    }
  }
});

test("a small place keeps the small file", () => {
  assert.match(chipArt(22).srcset, /counter\.png 3x/);
  assert.deepEqual(chipFiles(1), [
    "/art/emotes/chips/inline.png",
    "/art/emotes/chips/counter.png",
  ]);
});
