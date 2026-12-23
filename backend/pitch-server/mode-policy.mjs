// Shared by the API and the pitch server. An empty public list keeps invitations
// private. To pause starts, leave the id in public if it was public and add
// its UTC millisecond cutoff to disabled. Only the API needs the timestamp.
import { VARIANTS } from "./variants.mjs";

export function modePolicy({ publicModes = [], disabled = {} } = {}) {
  for (const mode of [...publicModes, ...Object.keys(disabled)]) {
    if (!VARIANTS.includes(mode)) throw new Error("Unknown game mode");
  }
  if (
    Object.values(disabled).some((at) => !Number.isSafeInteger(at) || at <= 0)
  )
    throw new Error("Expected a pause time for each disabled mode");
  const listed = VARIANTS.filter((v) => publicModes.includes(v));
  const paused = VARIANTS.filter((v) => Object.hasOwn(disabled, v));
  return {
    listed,
    disabled: { ...disabled },
    client: {
      engine: "4.1",
      public: listed.filter((v) => !paused.includes(v)),
      disabled: paused,
      beta: ["power"],
    },
  };
}

export const MODE_POLICY = modePolicy();
