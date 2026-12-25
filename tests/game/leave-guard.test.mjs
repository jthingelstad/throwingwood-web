// Closing the tab mid-match asks first (src/game/leave-guard.ts): which pages count as a
// match being played, and the listener's answer. The browser side is in
// tests/game/play-now-client.test.mjs.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  goLater,
  goTo,
  guardLeave,
  inPlay,
  leave,
  resetLeave,
} from "../../src/game/leave-guard.ts";

const playing = (over = {}) => ({
  mode: "match",
  seat: { sides: ["A"], cpu: true },
  need: { kind: "throw" },
  scenery: false,
  observing: false,
  unattended: false,
  driver: null,
  ...over,
});

test("a match this page's person plays, and nothing else, is in play", () => {
  assert.equal(inPlay(playing()), true, "solo or a seat on a pitch");
  assert.equal(inPlay(playing({ need: { kind: "togo" } })), true);
  assert.equal(inPlay(null), false);
  assert.equal(inPlay(playing({ mode: "practice" })), false, "practice");
  assert.equal(inPlay(playing({ mode: null })), false, "the lobby");
  assert.equal(inPlay(playing({ need: { kind: "over" } })), false, "finished");
  assert.equal(inPlay(playing({ need: null })), false, "not started");
  assert.equal(inPlay(playing({ scenery: true })), false, "home's match");
  assert.equal(
    inPlay(playing({ unattended: true, seat: { sides: [], cpu: true } })),
    false,
    "watching the computer",
  );
  assert.equal(
    inPlay(playing({ observing: true, seat: { sides: [], cpu: false } })),
    false,
    "a watcher on a pitch",
  );
  assert.equal(
    inPlay(playing({ seat: { sides: [], cpu: false } })),
    false,
    "no seat",
  );
  assert.equal(
    inPlay(playing({ driver: () => {}, seat: { sides: [] } })),
    false,
    "a replay",
  );
});

function fakeWindow() {
  const on = new Map();
  return {
    addEventListener: (k, f) => on.set(k, f),
    removeEventListener: (k, f) => on.get(k) === f && on.delete(k),
    fire(k) {
      const e = {
        prevented: false,
        returnValue: undefined,
        preventDefault() {
          this.prevented = true;
        },
      };
      on.get(k)?.(e);
      return e;
    },
    has: (k) => on.has(k),
    // frames are stepped by hand
    frames: [],
    requestAnimationFrame(f) {
      this.frames.push(f);
    },
    step() {
      const fs = this.frames.splice(0);
      for (const f of fs) f();
    },
  };
}

beforeEach(() => resetLeave());

test("the browser is asked to confirm only while live", () => {
  const w = fakeWindow();
  let live = false;
  const stop = guardLeave(() => live, w);
  assert.equal(w.has("beforeunload"), false, "no listener off a match");
  assert.equal(w.fire("beforeunload").prevented, false);
  live = true;
  w.step();
  assert.equal(w.has("beforeunload"), true, "the next frame listens");
  const e = w.fire("beforeunload");
  assert.equal(e.prevented, true);
  assert.equal(e.returnValue, "");
  live = false;
  w.step();
  assert.equal(w.has("beforeunload"), false, "gone once the match is over");
  live = true;
  w.step();
  stop();
  assert.equal(w.has("beforeunload"), false);
  w.step();
  assert.equal(w.has("beforeunload"), false, "stopped for good");
});

test("a way out chosen in the game is not asked twice", () => {
  const w = fakeWindow();
  guardLeave(() => true, w);
  leave();
  assert.equal(w.fire("beforeunload").prevented, false);
  // back from the back-forward cache, the match is live again
  w.fire("pageshow");
  assert.equal(w.fire("beforeunload").prevented, true);
});

test("going a little later goes once, and not when the player left another way", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const was = globalThis.location;
  const went = [];
  globalThis.location = {
    set href(url) {
      went.push(url);
    },
  };
  t.after(() => (globalThis.location = was));
  goLater("/p/first", 1000, null);
  goLater("/p/second", 1000, null);
  t.mock.timers.tick(999);
  assert.deepEqual(went, []);
  t.mock.timers.tick(5000);
  assert.deepEqual(went, ["/p/second"]);
  // HOME while it waits
  goLater("/p/third", 1000, null);
  goTo("/");
  t.mock.timers.tick(5000);
  assert.deepEqual(went, ["/p/second", "/"]);
  // a link's way out: shown again later, it stays
  const page = new EventTarget();
  goLater("/p/fourth", 1000, page);
  page.dispatchEvent(new Event("pagehide"));
  t.mock.timers.tick(5000);
  assert.equal(went.length, 2);
});
