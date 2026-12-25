// Which build of the api is answering (API.md "GET /api/health"): the commit it was
// bundled from and a hash of its own code, for the deploy's check and `./tw status`.
//
// tools/api-bundle.mjs defines __API_COMMIT__ in each bundle: the newest commit that
// changed any file the bundle is made from (so a merge that leaves the api's code alone
// leaves its bundle, and its hash, alone too), with "+dirty" when a file differed from
// that commit, or null where git could not say (a shallow clone). Unbundled (tests, the
// local dev server) it is not defined, and both answers are null.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/* global __API_COMMIT__ */
const bundled = typeof __API_COMMIT__ !== "undefined";

// The sha256 of the bundle's own file (index.mjs on Lambda, index.js on the Web
// Function), as tools/api-bundle.mjs reports it in `codeHash`. Read once.
let code;
export function buildInfo(url = import.meta.url) {
  if (!bundled) return Promise.resolve({ commit: null, bundle: null });
  code ??= readFile(fileURLToPath(url)).then(
    (bytes) => createHash("sha256").update(bytes).digest("hex"),
    () => null,
  );
  return code.then((bundle: string | null) => ({
    commit: __API_COMMIT__,
    bundle,
  }));
}
