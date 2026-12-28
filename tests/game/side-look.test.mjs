// The score strip's sides (Game.sideLook, hud.ts updateStrip). In a match against the
// computer the bot's side is its level's bot, with the bot's face. A replay plays no
// side, and it named that side "Computer" with a guest's face while the rail said
// "Beginner Bot" (web 3.2.4): the "Computer" side is the bot there too.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Game } from "../../src/game/game.ts";
import { startSocial, resetSocial } from "../../src/net/social.ts";
import { VERSIONS_SCHEMA } from "../../src/site/versions.ts";

// the bot words, as /versions.json turns them on
before(async () => {
  resetSocial();
  await startSocial({
    fetch: async () => ({
      ok: true,
      json: async () => ({ schema: VERSIONS_SCHEMA, social: { bots: true } }),
    }),
    search: "",
    hostname: "play.example",
  });
});

const start = JSON.stringify({
  opts: {
    cpu: ["B"],
    teams: {
      A: { name: "Mossy Myrtle", players: [{ name: "Mossy Myrtle" }] },
      B: {
        name: "Computer",
        players: [{ name: "Computer", level: "beginner" }],
      },
    },
  },
});

function gameAt({ mine = null, teams } = {}) {
  const game = Object.create(Game.prototype);
  Object.assign(game, {
    mode: "match",
    trail: { start },
    need: { teams: teams ?? { A: "Mossy Myrtle", B: "Computer" } },
    mySide: () => mine,
    sideNames: () => null,
  });
  return game;
}

test("the player sees the bot they play by its level", () => {
  const look = gameAt({ mine: "A" }).sideLook("B");
  assert.deepEqual(look, { face: { bot: "beginner" }, name: "Beginner Bot" });
});

test("a replay shows the Computer side as its bot, the person as themselves", () => {
  const game = gameAt();
  assert.deepEqual(game.sideLook("B"), {
    face: { bot: "beginner" },
    name: "Beginner Bot",
  });
  assert.deepEqual(game.sideLook("A"), { face: null, name: "Mossy Myrtle" });
});

test("watching, a side with its own name keeps it", () => {
  const game = gameAt({ teams: { A: "Mossy Myrtle", B: "Bold Birch" } });
  assert.equal(game.sideLook("B").name, "Bold Birch");
});

test("a side of several on a shared pitch is Us or Them, its team name while watching", () => {
  const several = JSON.stringify({
    opts: {
      teams: {
        A: {
          name: "Kind Driftkubbs",
          players: [{ name: "Pine Otter" }, { name: "Club Bot", cpu: true }],
        },
        B: {
          name: "Salty Teakkubbs",
          players: [
            { name: "Pro Bot", cpu: true, level: "pro" },
            { name: "Maple Fox" },
          ],
        },
      },
    },
  });
  const teams = { A: "Kind Driftkubbs", B: "Salty Teakkubbs" };
  const at = (mine) =>
    Object.assign(gameAt({ mine, teams }), { trail: { start: several } });
  assert.equal(at("A").sideLook("A").name, "Us");
  assert.deepEqual(at("A").sideLook("B"), {
    face: { bot: "pro" },
    name: "Them",
    said: "The other side",
  });
  // in a sentence
  assert.equal(at("A").sideLook("A").said, "Your side");
  assert.equal(at(null).sideLook("B").name, "Salty Teakkubbs");
  assert.equal(at(null).sideLook("B").said, "Salty Teakkubbs");
});
