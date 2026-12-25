import fs from "node:fs";
import { esc } from "./layout.ts";

// A WebP's width and height from its header (VP8X, VP8 or VP8L).
export function webpSize(buf: any) {
  if (buf.toString("ascii", 0, 4) !== "RIFF")
    throw new Error("not a RIFF file");
  if (buf.toString("ascii", 8, 12) !== "WEBP") throw new Error("not a WebP");
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8X")
    return {
      width: 1 + buf.readUIntLE(24, 3),
      height: 1 + buf.readUIntLE(27, 3),
    };
  if (chunk === "VP8 ")
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  if (chunk === "VP8L") {
    const b = buf.readUInt32LE(21);
    return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
  }
  throw new Error(`unknown WebP chunk ${chunk}`);
}

const PUBLIC = new URL("../../public/", import.meta.url);

// <img> for public/landing/<name>.webp, its size read from the file.
// eager: the hero's picture, loaded at once; every other one waits.
export function img(
  name: string,
  alt: string,
  { eager = false, cls = "shot" }: { eager?: boolean; cls?: string } = {},
) {
  const src = `/landing/${name}.webp`;
  const { width, height } = webpSize(
    fs.readFileSync(new URL(src.slice(1), PUBLIC)),
  );
  return `<img class="${cls}" src="${src}" width="${width}" height="${height}" alt="${esc(alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;
}

// A gameplay clip (public/landing/video/<name>.mp4, with its poster <name>.webp beside
// it): nothing is fetched but the poster until a reader presses play (preload "none"),
// so a page of nine clips weighs nine pictures. The alt words label the player and,
// for a browser that plays no video, the link to the file.
export function clip(alt: string, src: string) {
  const poster = src.replace(/\.mp4$/, ".webp");
  const { width, height } = webpSize(
    fs.readFileSync(new URL(poster.slice(1), PUBLIC)),
  );
  return `<figure class="clip"><video class="shot clip__video" src="${esc(src)}" poster="${esc(poster)}" width="${width}" height="${height}" controls playsinline preload="none" aria-label="${esc(alt)}"><a href="${esc(src)}">${esc(alt)} (MP4)</a></video></figure>`;
}
