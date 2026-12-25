// Who runs in the second game at Home (modes/speed/mode.lua options).
import type { Engine } from "../../engine/index.ts";
export const MANY_LANES = 8;

// Its lanes: you, then seven computers at the level picked. Their names are the engine's
// bot names, numbered.
export function manyPlayers(
  engine: Engine,
  { name, level }: { name?: any; level?: any },
) {
  const out: any[] = [{ name }];
  // the engine's names only (to seven a level, engine 4.0.8): the check refuses any other
  for (let n = 1; n < MANY_LANES; n++)
    out.push({
      name: engine.call("names.botName", { level, n }).name,
      level,
      cpu: true,
    });
  return out;
}
