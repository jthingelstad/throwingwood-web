// Shared by the API and the pitch server. Every mode is public: a 4.x client offers all
// of them to everybody. To pause one for everybody, leave it in publicModes and add its
// UTC millisecond cutoff to `disabled` ({ power: 1798000000000 }), then publish both
// services. Only the API needs the timestamp. A client from before 4.0 never sees the
// public list: it has its account's own modes (backend/api/modes-flag.ts).
import { VARIANTS } from "./variants.ts";

export function modePolicy({
  publicModes = [],
  disabled = {},
}: { publicModes?: readonly string[]; disabled?: any } = {}) {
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

export const MODE_POLICY = modePolicy({ publicModes: VARIANTS });
