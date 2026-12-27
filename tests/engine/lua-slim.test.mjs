// What a page downloads of an engine (tools/lua-slim.mjs) compiles to exactly what its
// vendored sources do, line numbers and all.
import assert from "node:assert/strict";
import test from "node:test";
import { makeLua } from "../../src/engine/lua.ts";
import {
  bundleText,
  modesEngine,
  packagedEngines,
} from "../../tools/lua-bundle.mjs";
import { slimBundle, slimLua } from "../../tools/lua-slim.mjs";

const lua = await makeLua();
const same = (a, b) => {
  lua.module("a", a);
  lua.module("b", b);
  return (
    lua.run(
      'local s = __kubbSources return string.dump(assert(load(s.a, "@m"))) == string.dump(assert(load(s.b, "@m")))',
    ) === "true"
  );
};

test("every carried engine compiles to the same code", () => {
  const dirs = [...packagedEngines(), modesEngine()].filter(Boolean);
  for (const { dir, version } of dirs) {
    const { text } = bundleText(dir);
    const slim = slimBundle(text);
    const [was, is] = [JSON.parse(text), JSON.parse(slim)];
    assert.deepEqual(Object.keys(is), Object.keys(was));
    for (const name of Object.keys(was))
      assert.ok(same(was[name], is[name]), `${version} ${name}`);
    assert.ok(slim.length < text.length * 0.7, `${version} is slimmer`);
  }
});

test("strings are kept, whatever they hold", () => {
  for (const source of [
    'return "a -- b", 1 -- c',
    "return 'it\\'s -- \"so\"'",
    'local s = "\\\\" -- "x"\nreturn s',
    "return [[\n  two  \n -- lines ]], [==[ ]] -- ]==]",
    "local a--[[ x ]]= 1 --[==[ y\n ]] z ]==] return a",
    "return 3 --[ not long\n  - -2",
    'return "a\\\n   b"',
  ])
    assert.ok(same(source, slimLua(source)), source);
});
