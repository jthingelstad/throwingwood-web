// The service worker's side of Follow a pitch (src/sw/service-worker.js "push",
// "notificationclick"): the api's push shows one notification a pitch, a push it cannot
// read still shows one (a subscription made userVisibleOnly must), and a tap opens the
// pitch or brings forward a window already on it. Run in a vm with a fake `self`.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

function worker({ windows = [] } = {}) {
  const src = fs
    .readFileSync(
      new URL("../../src/sw/service-worker.js", import.meta.url),
      "utf8",
    )
    .replace(
      "/* BUILD */ null",
      JSON.stringify({
        version: "t",
        pages: [],
        files: [],
        sums: {},
        launcher: "/",
        networkMs: 1,
      }),
    );
  const on = {};
  const shown = [];
  const opened = [];
  const focused = [];
  const self = {
    location: { origin: "https://play.throwingwood.com" },
    addEventListener: (k, f) => (on[k] = f),
    registration: {
      showNotification: async (title, o) => shown.push({ title, ...o }),
    },
    clients: {
      matchAll: async () =>
        windows.map((url) => ({ url, focus: async () => focused.push(url) })),
      openWindow: async (url) => opened.push(url),
    },
    skipWaiting() {},
  };
  vm.runInNewContext(src, {
    self,
    URL,
    caches: {},
    fetch() {},
    Response,
    setTimeout,
    clearTimeout,
    crypto,
  });
  const fire = async (kind, event) => {
    let done;
    on[kind]({ ...event, waitUntil: (p) => (done = p) });
    await done;
  };
  return { on, shown, opened, focused, fire };
}

const pushEvent = (data) => ({
  data: { json: () => (typeof data === "string" ? JSON.parse(data) : data) },
});

test("a push from the api: the words, one notification a pitch, the pitch to open", async () => {
  const w = worker();
  await w.fire(
    "push",
    pushEvent({
      title: "Kubb: Throwing Wood",
      body: "Epic Hickory is on Driftwood Cove. Tap to join.",
      pitch: "k7mpq2rstw",
    }),
  );
  assert.equal(w.shown.length, 1);
  const n = w.shown[0];
  assert.equal(n.title, "Kubb: Throwing Wood");
  assert.equal(n.body, "Epic Hickory is on Driftwood Cove. Tap to join.");
  assert.equal(n.tag, "pitch-k7mpq2rstw");
  assert.deepEqual({ ...n.data }, { url: "/p/k7mpq2rstw?from=push" });
});

test("a push it cannot read still shows something, and opens the game", async () => {
  const w = worker();
  await w.fire("push", pushEvent("{not json"));
  await w.fire("push", { data: null });
  await w.fire("push", pushEvent({ pitch: "../../evil" }));
  assert.equal(w.shown.length, 3);
  for (const n of w.shown) {
    assert.equal(n.title, "Kubb: Throwing Wood");
    assert.equal(n.data.url, "/");
  }
});

test("a tap opens the pitch, or brings forward the window already on it", async () => {
  const closed = [];
  const note = {
    data: { url: "/p/k7mpq2rstw?from=push" },
    close: () => closed.push(1),
  };
  const w = worker();
  await w.fire("notificationclick", { notification: note });
  assert.deepEqual(w.opened, [
    "https://play.throwingwood.com/p/k7mpq2rstw?from=push",
  ]);
  assert.equal(closed.length, 1);
  const there = worker({
    windows: ["https://play.throwingwood.com/p/k7mpq2rstw"],
  });
  await there.fire("notificationclick", { notification: note });
  assert.deepEqual(there.opened, []);
  assert.deepEqual(there.focused, [
    "https://play.throwingwood.com/p/k7mpq2rstw",
  ]);
});
