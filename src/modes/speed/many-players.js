// Who runs in the second game at Home (modes/speed/mode.lua options).
export const MANY_LANES = 8;

// The rules a new game plays with beside the first ones (the engine's MANY.EXTRAS): a kubb
// knocked down stops only one coming, the last two get a showdown, and a lane that cracks out
// sends its field on. An engine without them drops the options and plays as before.
export const EXTRAS = { ramp: true, showdown: true, spill: true };

// Its lanes: you, then seven computers at the level picked. Their names are the engine's
// bot names, numbered.
export function manyPlayers(engine, { name, level }) {
  const out = [{ name }];
  // the engine's names only (to seven a level, engine 4.0.8): the check refuses any other
  for (let n = 1; n < MANY_LANES; n++)
    out.push({
      name: engine.call("names.botName", { level, n }).name,
      level,
      cpu: true,
    });
  return out;
}
