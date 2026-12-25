import test from "node:test";
import assert from "node:assert/strict";
import { apiCall, usePublicModes } from "../../src/net/api.ts";

test("only a 4.x account call to the site's own API announces public mode support", async (t) => {
  t.after(() => usePublicModes(false));
  const modes = async (base = "/api", credentials = "same-origin") => {
    let version;
    const fetch = async (_, init) => {
      version = init.headers["x-throwing-wood-modes"];
      return new Response("{}");
    };
    await apiCall({ base, call: "account", credentials, fetch });
    return version;
  };
  assert.equal(await modes(), undefined);
  usePublicModes(true);
  assert.equal(await modes(), "4.1");
  assert.equal(await modes("/api", "omit"), undefined);
  assert.equal(await modes("//other.test/api"), undefined);
  assert.equal(await modes("https://other.test/api"), undefined);
});
