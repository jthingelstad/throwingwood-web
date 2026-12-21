// The stylesheets go through the build (tools/build.mjs buildStyles): each page names
// one, hashed, under /assets/; its url()s are the site's own files; and the source is
// the areas listed in src/styles/game.css, each once.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { styleSource } from "../../tools/styles.mjs";

const pages = () =>
  fs
    .globSync("**/index.html", { cwd: "dist" })
    .map((f) => fs.readFileSync(path.join("dist", f), "utf8"));

test("every built page names one stylesheet, hashed", (t) => {
  if (!fs.existsSync("dist/index.html"))
    return t.skip("no dist/: the build tests and check build it");
  for (const html of pages()) {
    const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)];
    assert.equal(links.length, 1, html.slice(0, 300));
    assert.match(links[0][1], /^\/assets\/(site|game)-[A-Z0-9]+\.css$/);
    assert.ok(fs.existsSync(`dist${links[0][1]}`), links[0][1]);
  }
  const game = fs.readFileSync("dist/play/index.html", "utf8");
  assert.match(game, /href="\/assets\/game-/);
  const reading = fs.readFileSync("dist/rules/index.html", "utf8");
  assert.match(reading, /href="\/assets\/site-/);
});

test("a stylesheet's url()s are files the site serves", (t) => {
  if (!fs.existsSync("dist/index.html"))
    return t.skip("no dist/: the build tests and check build it");
  for (const f of fs.globSync("assets/*.css", { cwd: "dist" })) {
    const css = fs.readFileSync(path.join("dist", f), "utf8");
    const urls = [...css.matchAll(/url\(\s*"?([^")]+)"?\s*\)/g)]
      .map((m) => m[1])
      .filter((u) => !u.startsWith("data:"));
    assert.ok(urls.length, f);
    for (const u of urls) {
      assert.match(u, /^\//, `${f}: ${u}`);
      assert.ok(fs.existsSync(`dist${u}`), `${f}: ${u}`);
    }
  }
});

test("the game's areas are each in its sheet once, in order", () => {
  const list = fs.readFileSync("src/styles/game.css", "utf8");
  const areas = [...list.matchAll(/^@import "\.\/game\/(.+)";$/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual([...areas].sort(), fs.readdirSync("src/styles/game").sort());
  const whole = styleSource("game");
  let at = -1;
  for (const area of areas) {
    const text = fs.readFileSync(`src/styles/game/${area}`, "utf8");
    const i = whole.indexOf(text);
    assert.ok(i > at, area);
    at = i;
  }
});
