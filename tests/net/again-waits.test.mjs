// PLAY AGAIN with a player gone (src/net/pitch.js startAgain): who it waits for, and what
// leaves the next match to START.
import { test } from "node:test";
import assert from "node:assert/strict";
import "./room-engine.mjs";
import { Pitch } from "../../src/net/pitch.js";

function lobby({ watcher = false } = {}) {
  const p = Object.create(Pitch.prototype);
  const here = new Set(["ann", "bo", "cy"]);
  const started = [];
  let note = "";
  Object.assign(p, {
    mode: "lobby",
    note: () => {},
    nameOf: (id) => id,
    start: () => started.push(p.room.doc.n),
    // a watcher's card (src/ui/watching.js) keeps no `noteText`
    lobby: {
      ...(watcher ? {} : { noteText: "" }),
      say(text) {
        note = text;
        if (!watcher) this.noteText = text;
      },
    },
    room: {
      status: "open",
      isHost: () => !watcher,
      get members() {
        return ["ann", "bo", "cy"].map((id) => ({
          id,
          connected: here.has(id),
        }));
      },
    },
  });
  const look = (n, B, gone = []) => {
    here.clear();
    for (const id of ["ann", "bo", "cy"]) if (!gone.includes(id)) here.add(id);
    p.room.doc = { v: 1, n, teams: { A: ["ann"], B }, again: true };
    p.startAgain();
    return note;
  };
  return { look, started };
}

test("it waits for the one who went, and starts once they are back", () => {
  const { look, started } = lobby();
  assert.match(look(1, ["bo"], ["bo"]), /^Waiting for bo\. /);
  assert.deepEqual(started, []);
  assert.equal(look(1, ["bo"]), "");
  assert.deepEqual(started, [1]);
});

test("teams changed while it waits leave the match to START, each time it waits", () => {
  const { look, started } = lobby();
  look(1, ["bo"], ["bo"]);
  // START was pressed meanwhile; the next PLAY AGAIN waits anew
  look(2, ["bo"], ["bo"]);
  assert.equal(look(2, ["cy"], ["bo"]), "");
  look(2, ["cy"]);
  assert.deepEqual(started, []);
});

test("a watcher's line goes too once nobody is waited for", () => {
  const { look } = lobby({ watcher: true });
  assert.match(look(1, ["bo"], ["bo"]), /^Waiting for bo\. /);
  assert.equal(look(1, ["cy"], ["bo"]), "");
});
