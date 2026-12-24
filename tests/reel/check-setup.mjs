// What the share check's tests share: a match played here, and the check asked about it.
import { Engine } from "../../src/engine/index.js";
import { useRoomEngine } from "../../src/net/lobby.js";
import { bundleLua } from "../../tools/lua-bundle.mjs";
import { playSolo, soloSetup } from "../../tools/solo-match.mjs";
import { checkShare } from "../../backend/reels/check.mjs";
import engineInfo from "../../vendor/engine.json" with { type: "json" };

export const sources = bundleLua();
export const ENGINE = engineInfo.tag.replace(/^v/, "");
export const played = await playSolo(soloSetup(2), sources);

export const share = (over = {}) => ({
  engine: ENGINE,
  start: played.start,
  log: played.log,
  end: { winner: played.end.winner, throws: played.end.throws },
  ...over,
});
export const check = (g) =>
  checkShare({
    g,
    sources,
    engine: ENGINE,
    engines: [ENGINE.split(".").slice(0, 2).join(".")],
  });
export const copy = (log) => JSON.parse(JSON.stringify(log));

// The start and log under other names, as the device's share card makes them.
export async function renamed(names) {
  const e = await Engine.create({ sources });
  useRoomEngine(e);
  try {
    const r = e.call("renameStart", {
      start: played.start,
      names,
      log: played.log,
    });
    return { start: r.start, log: r.log };
  } finally {
    e.lua.global.close();
  }
}
