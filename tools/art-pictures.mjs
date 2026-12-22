// Pictures made for the badges by hand, in place of the drawn ones (docs/BADGE-PICTURES.md):
// one square PNG a badge in tools/art/pictures/, <badge>.png for every level of it, or
// <badge>-<level>.png for one level. The round crop, the level's ring and a mode's rim are
// drawn over it as over a drawn one, at every size, by `npm run art` (Kubb's badges) and
// `npm run art:modes` (the modes'). With no file, the badge is drawn as before.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadImage } from "@napi-rs/canvas";

export const PICTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "art",
  "pictures",
);
export const PICTURE = { px: 1024, bytes: 2 * 1024 * 1024 };

// Every picture by its name, { image, sha256 }. Throws on one that will not do.
export async function readPictures(dir = PICTURES_DIR) {
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const file of fs.readdirSync(dir).sort()) {
    if (file === "README.md") continue;
    const wrong = (why) => new Error(`art: tools/art/pictures/${file}: ${why}`);
    const [, name] = /^([a-zA-Z]+(?:-[a-z]+)?)\.png$/.exec(file) ?? [];
    if (!name) throw wrong("not <badge>.png or <badge>-<level>.png");
    const bytes = fs.readFileSync(path.join(dir, file));
    if (bytes.length > PICTURE.bytes) throw wrong("over 2 MB");
    if (bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a")
      throw wrong("not a PNG");
    const size = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    if (size.some((n) => n !== PICTURE.px))
      throw wrong(`${size.join(" x ")} px, not ${PICTURE.px} x ${PICTURE.px}`);
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    const image = await loadImage(bytes);
    // (what the recorder writes for it: tools/render-art.mjs)
    image.__rec = `picture:${sha256}`;
    out.set(name, { image, sha256 });
  }
  return out;
}

export const pictureOf = (pictures, badge, level) =>
  pictures.get(`${badge}-${level}`) ?? pictures.get(badge) ?? null;

// The pictures that name no badge, or no level of one. `levels`: { <badge>: [level, ...] }.
export const strayPictures = (names, levels) =>
  names.filter((name) => {
    const [badge, level] = name.split("-");
    return !levels[badge] || (level && !levels[badge].includes(level));
  });
