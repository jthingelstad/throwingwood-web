// The live policy itself (backend/pitch-server/mode-policy.mjs), which the modes' own
// tests leave alone (tests/open-modes.mjs). It holds with any mode paused, and catches a
// mistake in the pause: a mode misspelt or taken off the list, or a time in seconds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import { resolveOptions } from "../../backend/pitch-server/core.mjs";
import { MODE_POLICY } from "../../backend/pitch-server/mode-policy.mjs";
import { VARIANTS } from "../../backend/pitch-server/variants.mjs";

test("the live policy lists every mode, and a pause names one from its time in milliseconds", () => {
  assert.deepEqual(MODE_POLICY.listed, VARIANTS);
  const { engine, public: open, disabled } = MODE_POLICY.client;
  assert.equal(engine, "4.1");
  assert.deepEqual([...open, ...disabled].sort(), [...VARIANTS].sort());
  assert.deepEqual(
    disabled.toSorted(),
    Object.keys(MODE_POLICY.disabled).sort(),
  );
  for (const [mode, at] of Object.entries(MODE_POLICY.disabled))
    assert.ok(
      at > Date.UTC(2026, 11, 1) && at < Date.UTC(2036, 0, 1),
      `${mode}: ${at} is no pause time in UTC milliseconds`,
    );
});

test("the api and the pitch server follow the live policy when given no other", async () => {
  const api = createApi({ store: memoryStore() });
  const res = await api.handle({
    method: "GET",
    path: "/api/modes",
    query: new URLSearchParams(),
    headers: {},
    body: Buffer.alloc(0),
    ip: "10.0.0.1",
  });
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body), MODE_POLICY.client);
  assert.deepEqual(resolveOptions().disabledModes, MODE_POLICY.client.disabled);
});
