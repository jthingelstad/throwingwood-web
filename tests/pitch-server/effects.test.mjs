// One effect executor (backend/pitch-server/effects.mjs): every kind the core returns has
// a port, a runner without a port for each kind is refused, and the Durable Object, the
// local stand-in and the tests' harness all carry effects out through it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  EFFECT_KINDS,
  effectRunner,
} from "../../backend/pitch-server/effects.mjs";

const read = (p) =>
  fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const ports = () => Object.fromEntries(EFFECT_KINDS.map((k) => [k, () => {}]));

test("the kinds are exactly those the core returns", () => {
  const core = read("backend/pitch-server/core.mjs");
  const made = new Set(
    [...core.matchAll(/\bkind: "([a-z-]+)"/g)].map((m) => m[1]),
  );
  assert.deepEqual([...made].sort(), [...EFFECT_KINDS].sort());
});

test("a runner is refused when any kind has no port, or a port names no kind", () => {
  for (const k of EFFECT_KINDS) {
    const p = ports();
    delete p[k];
    assert.throws(() => effectRunner(p), new RegExp(`no port for effect ${k}`));
  }
  assert.throws(
    () => effectRunner({ ...ports(), shout: () => {} }),
    /unknown effect shout/,
  );
  assert.throws(() => effectRunner(undefined), /no port for effect/);
});

test("effects run in order, each by its kind's port; stopAt stops before its kind", () => {
  const seen = [];
  const p = ports();
  for (const k of EFFECT_KINDS) p[k] = (e) => seen.push(`${k}:${e.i}`);
  const run = effectRunner(p);
  const effects = [
    { kind: "persist", i: 1 },
    { kind: "send", i: 2 },
    { kind: "push", i: 3 },
    { kind: "alarm", i: 4 },
  ];
  assert.equal(run(effects), true);
  assert.deepEqual(seen, ["persist:1", "send:2", "push:3", "alarm:4"]);
  seen.length = 0;
  assert.equal(run(effects, { stopAt: "push" }), false);
  assert.deepEqual(seen, ["persist:1", "send:2"]);
  assert.throws(() => run([{ kind: "mystery" }]), /unknown effect mystery/);
});

test("the object, the stand-in and the harness all use it, with no switch of their own", () => {
  for (const f of [
    "backend/pitch-server/src/pitch-do.mjs",
    "tools/pitch-dev.mjs",
    "tests/pitch-server/harness.mjs",
  ]) {
    const s = read(f);
    assert.match(
      s,
      /import \{ effectRunner \} from "[./a-z-]*effects\.mjs";/,
      f,
    );
    assert.doesNotMatch(s, /switch \(e\.kind\)/, f);
    // every kind is named as a port where the runner is made
    for (const k of EFFECT_KINDS) {
      const name = k.includes("-") ? `"${k}":` : `${k}:`;
      assert.ok(s.includes(name), `${f}: no port for ${k}`);
    }
  }
});
