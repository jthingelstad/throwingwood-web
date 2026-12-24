// A mode's rules (src/modes/rules-page.js): one page, the same in every mode.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest } from "../ui/fake-dom.mjs";

fakeDom();
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};

const { h } = await import("../../src/ui/dom.js");

for (const [id, file, test_, name] of [
  ["baseball", "how.js", "how", "Baseball Kubb"],
  ["power", "pages.js", "power-how", "Power Kubb"],
  ["speed", "pages.js", "speed-how", "King Race"],
])
  test(`${name}'s rules are on the shared page, and Got it closes them`, async () => {
    const { how } = await import(`../../src/modes/${id}/${file}`);
    const root = h("div");
    let closed = 0;
    how({ root, close: () => closed++ });
    const page = byTest(root, test_);
    assert.match(page.className, /rules-page/);
    assert.equal(page.all("h1")[0].textContent, name);
    const go = byTest(page, "how-go");
    assert.equal(go.textContent, "Got it");
    go.dispatch("click", {});
    assert.equal(closed, 1);
  });
