// Full-bleed masters leave space for the ring and mode rim added by the coin builders.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdirSync, readdirSync, writeFileSync, readFileSync } from "node:fs";
import { PICTURE, PICTURES_DIR } from "./art-pictures.mjs";
import { join } from "node:path";
import assert from "node:assert/strict";
const folder = "art/badges/ink";
const check = process.argv.includes("--check");
const files = readdirSync(folder)
  .filter((f) => f.endsWith(".svg"))
  .sort();
if (!check) mkdirSync(PICTURES_DIR, { recursive: true });
for (const file of files) {
  const image = await loadImage(join(folder, file));
  const { px } = PICTURE;
  assert.equal(image.width, px, file);
  assert.equal(image.height, px, file);
  const canvas = createCanvas(px, px);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const rgba = ctx.getImageData(0, 0, px, px).data;
  for (let i = 3; i < rgba.length; i += 4)
    if (rgba[i] !== 255) throw Error("Transparent pixel in " + file);
  const png = canvas.toBuffer("image/png");
  assert(png.length <= PICTURE.bytes, file);
  const out = join(PICTURES_DIR, file.replace(/\.svg$/, ".png"));
  if (check)
    assert(
      png.equals(readFileSync(out)),
      file + " has changed. Rebuild the portraits.",
    );
  else writeFileSync(out, png);
}
console.log(check ? "Verified" : "Wrote", files.length, "Ink portraits.");
