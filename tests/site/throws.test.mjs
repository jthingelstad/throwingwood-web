// The throw to play with in 3D (tools/throws.mjs, public/js/throw3d.js): the build records
// real throws from the engine people play, and the home page and /engine/ offer them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { THROW_CHOICES, throwsData } from "../../tools/throws.mjs";
import { servedEngine } from "../../tools/lua-bundle.mjs";
import { PAGES } from "../../src/site/pages.ts";

const data = await throwsData();

test("the throws are the engine's own, and something falls in every one", () => {
  assert.equal(data.engine, servedEngine().version);
  assert.equal(
    Object.keys(data.throws).length,
    THROW_CHOICES.setups.length * THROW_CHOICES.ways.length,
  );
  for (const { id: setup } of THROW_CHOICES.setups)
    for (const { id: way } of THROW_CHOICES.ways) {
      const name = `${setup}-${way}`;
      const t = data.throws[name];
      assert.ok(t.down >= (setup === "pair" ? 2 : 1), `${name} fells it`);
      assert.ok(t.hit > 0.3 && t.hit < 2, `${name} hits`);
      // what fell lies flat at the end: a kubb that flips and lands on its end counts as
      // down, and looks wrong on the page
      let flat = 0;
      for (const b of t.bodies) {
        if (b.id === "baton") continue;
        const [, , , , x, y] = b.poses.slice(-7).map((n) => n / data.poseScale);
        const up = 1 - 2 * (x * x + y * y);
        assert.ok(up > -0.9, `${name} ${b.id} does not end on its head`);
        if (Math.abs(up) < 0.8) flat++;
      }
      assert.equal(flat, t.down, `${name}: ${t.down} down, ${flat} lying`);
    }
});

test("the home page and /engine/ carry the stage, its scripts and every choice", () => {
  const config = {
    pieces: {
      url: "/assets/pieces-x.json",
      sets: [{ id: "usa", name: "USA" }],
    },
    throws: { url: "/assets/throws-x.json", ...THROW_CHOICES },
  };
  for (const file of ["index.html", "engine/index.html"]) {
    const page = PAGES.find((p) => p.file === file);
    const html = page.render({ tinylytics: false, config, assets: {} });
    assert.match(html, /data-throws="\/assets\/throws-x\.json"/, file);
    assert.match(html, /data-wood="\/assets\/pieces-x\.json"/, file);
    assert.ok(
      html.indexOf("/js/wood3d.js") < html.indexOf("/js/throw3d.js"),
      `${file}: the shared drawing loads first`,
    );
    for (const { id } of [...THROW_CHOICES.setups, ...THROW_CHOICES.ways])
      assert.ok(html.includes(`data-id="${id}"`), `${file} ${id}`);
    const bare = page.render({ tinylytics: false, config: {}, assets: {} });
    assert.doesNotMatch(bare, /data-throws=/, `${file}: no file, no stage`);
  }
});
