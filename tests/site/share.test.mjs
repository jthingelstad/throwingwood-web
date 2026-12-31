// /share/ (src/site/share.ts): the pictures, the video and the logo to keep.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { PAGES } from "../../src/site/pages.ts";
import { LOGOS, PHONE, VIDEO, WIDE } from "../../src/site/share.ts";

const FOLDER = new URL("../../public/share/", import.meta.url);

test("/share/: every picture is there to keep, with a small one to look at", () => {
  const html = PAGES.find((p) => p.path === "/share/").render({ config: {} });
  assert.ok(PHONE.length >= 6, "a few phone pictures to choose from");
  for (const { name, file, alt } of [...PHONE, ...WIDE, ...LOGOS]) {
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
