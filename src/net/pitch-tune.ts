// The pitch controller's timings (src/net/pitch.ts and the modules it mixes in), in one
// place: a test or the page's debug hooks set them through `tune` (main.js pitchTune).
import { aimTune } from "./aim.ts";

export const tune = {
  tickMs: 200, // the controller's clock: drain, seats, the open listing
  aimMs: 1000 / aimTune.hz, // the aim's clock while it is this browser's throw
  emoteCardGapMs: 10000, // a refused emote asks for a new card at most this often
  togoStuckMs: 10000, // a resigned throw to go never shown: back to the lobby after this
  togoSayMs: 2000, // and said to everyone after this (a baton shown late is no loss)
  stuckMs: 8000, // still not connected after this: say so
  watchNoteMs: 7000,
  logWaitMs: 5000, // a head waiting for its log (rebuildMatch): asked again after this
  logTries: 4, // and this many times, then the match is out of step
  coverMs: 20000, // the loading card over a match being made again (coverRebuild)
  laneAwayMs: 31000, // a racer away this long is out (the pitch takes it from 30 s)
  cardWaitMs: 3000, // 2.1: the card token is waited for at most this long before a join
};
