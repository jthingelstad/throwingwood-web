// Whose choice a game mode's own question is, on a shared pitch (Pitch.whoWords): the modes
// engine's rooms know who answers it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { Pitch } from "../../src/net/pitch.js";
import { bundleLua, modesEngine } from "../../tools/lua-bundle.mjs";

useRoomEngine(await Engine.create({ sources: bundleLua(modesEngine().dir) }));

test("a game mode's question says whose choice it is", () => {
  const need = { kind: "variant", side: "A", team: "Mighty Maple" };
  const at = (you) => {
    const p = Object.create(Pitch.prototype);
    p.mode = "match";
    p.room = { members: [], you };
    p.ctx = () => ({
      host: "m1",
      players: { A: [{ id: "m1" }], B: [{ id: "m2" }] },
      connected: ["m1", "m2"],
    });
    p.nameOf = (id) => (id === "m1" ? "Grandma Jo" : "Ada");
    return p.whoWords(need);
  };
  assert.deepEqual(at("m1"), { text: "YOUR CHOICE", mine: true });
  assert.equal(at("m2").text, "GRANDMA JO IS CHOOSING");
});
