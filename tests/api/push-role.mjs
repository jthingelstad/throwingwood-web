// The push function may touch only the accounts rows its role names (infra/pitches.json,
// "WatchItems"), which the tests' stores know nothing of. `heldToRole(api, store)` holds
// its work (a push, a match's check, a check from Home) to those keys: a row outside them
// is refused as it is live, and fails the file when its tests are done, since the api may
// log a refusal and carry on. What the site's function does is not looked at.
import { AsyncLocalStorage } from "node:async_hooks";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after } from "node:test";

const { Resources } = JSON.parse(
  readFileSync(new URL("../../infra/pitches.json", import.meta.url), "utf8"),
);
const ALLOWED = Resources.ApiRole.Properties.Policies.flatMap(
  (p) => p.PolicyDocument.Statement,
)
  .find((s) => s.Sid === "WatchItems")
  .Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"].map((k) =>
    k.replace(/\*$/, ""),
  );

const pushing = new AsyncLocalStorage();
const outside = new Set();
after(() => assert.deepEqual([...outside], [], "rows outside the push role"));

// the partition keys a store call names: its first argument, or the rows in it
function keysOf(x) {
  if (typeof x === "string") return [x];
  if (Array.isArray(x)) return x.flatMap(keysOf);
  if (!x || typeof x !== "object") return [];
  return [...(typeof x.pk === "string" ? [x.pk] : []), ...keysOf(x.put)];
}

export function heldToRole(api, store) {
  for (const [name, real] of Object.entries(store)) {
    if (typeof real !== "function") continue;
    store[name] = function (...args) {
      if (pushing.getStore())
        for (const key of keysOf(args[0]))
          if (!ALLOWED.some((k) => key.startsWith(k))) {
            outside.add(key.split("#")[0]);
            throw Object.assign(new Error(`not the push role's: ${key}`), {
              name: "AccessDeniedException",
            });
          }
      return real.apply(this, args);
    };
  }
  const run = (fn) => pushing.run(true, fn);
  return {
    ...api,
    handle: (req) =>
      req.path === "/push" ? run(() => api.handle(req)) : api.handle(req),
    verify: (job) => run(() => api.verify(job)),
    deviceCheck: (job) => run(() => api.deviceCheck(job)),
  };
}
