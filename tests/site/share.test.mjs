// /share/ (src/site/share.ts): the pictures, the video and the logo to keep.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PAGES } from "../../src/site/pages.ts";
import zlib from "node:zlib";
import {
  ALL_PICTURES,
  LOGOS,
  PEOPLE,
  PHONE,
  VIDEO,
  WIDE,
} from "../../src/site/share.ts";

const FOLDER = new URL("../../public/share/", import.meta.url);

test("/share/: every picture is there to keep, with a small one to look at", () => {
  const html = PAGES.find((p) => p.path === "/share/").render({ config: {} });
  assert.ok(PHONE.length >= 6, "a few phone pictures to choose from");
  for (const { name, file, alt } of [...PHONE, ...WIDE, ...LOGOS, ...PEOPLE]) {
    assert.ok(fs.existsSync(new URL(file, FOLDER)), file);
    assert.ok(html.includes(`href="/share/${file}" download`), file);
    assert.ok(html.includes(`src="/share/small/${name}.webp"`), name);
    assert.ok(alt.length > 10, `${file} says what it shows`);
  }
  assert.ok(html.includes(`<a href="/share/${VIDEO.file}" download`));
  // it says how to reach Jamie by the support page, never by an address
  assert.ok(html.includes('href="/support/"'));
  assert.ok(!html.includes("mailto:"));
});

test("/share/: the file of all the pictures holds each one as it is", () => {
  // a zip's own list, at its end: "PK 1 2", the picture's checksum and its name
  const zip = fs.readFileSync(new URL(ALL_PICTURES, FOLDER));
  const held = {};
  for (
    let at = 0;
    (at = zip.indexOf("PK\x01\x02", at, "latin1")) >= 0;
    at += 46
  ) {
    const name = zip.toString(
      "utf8",
      at + 46,
      at + 46 + zip.readUInt16LE(at + 28),
    );
    held[name] = zip.readUInt32LE(at + 16);
  }
  const wanted = Object.fromEntries(
    [...PHONE, ...WIDE, ...LOGOS, ...PEOPLE].map(({ file }) => [
      file,
      zlib.crc32(fs.readFileSync(new URL(file, FOLDER))),
    ]),
  );
  assert.deepEqual(held, wanted);
});

test("/share/: every Copy button has words to copy", () => {
  const html = PAGES.find((p) => p.path === "/share/").render({ config: {} });
  const from = [...html.matchAll(/data-copy="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(from.length, 4);
  for (const id of from) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.includes('src="/js/copy.js"'));
});
