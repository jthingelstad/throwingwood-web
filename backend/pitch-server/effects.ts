// The one place a pitch's effects are carried out. The core (core.ts `step`,
// `rebuildPitch`) only returns effects; the Durable Object (src/pitch-do.ts), the local
// stand-in (tools/pitch-dev.mjs) and the tests' harness (tests/pitch-server/harness.mjs)
// each give `effectRunner` a port for every kind below and run them through it. A runner
// is refused when a kind has no port, so a new effect cannot be handled in one of the
// three and forgotten in another (PROTOCOL.md "The core").
//
// The kinds, by the port that carries them:
// - sockets: send (a frame to some connections), close (one connection), attach (what a
//   socket's attachment remembers);
// - storage: persist (the records, acts, emotes and outbox), wipe (everything);
// - the alarm: alarm (the core's next deadline);
// - pushes and the lobby: push (to the api), lobby (a player came to the lobby),
//   listing (the open games list), read-record (read the pitch's record from the api);
// - logs: note (a diagnostic line).

import type { Effect, EffectKind, Ports } from "./types.ts";
export const EFFECT_KINDS: readonly EffectKind[] = Object.freeze([
  "send",
  "close",
  "attach",
  "persist",
  "wipe",
  "alarm",
  "push",
  "lobby",
  "listing",
  "read-record",
  "note",
]);

// `ports`: { [kind]: (effect) => void } for every kind in EFFECT_KINDS and no other.
// Returns `run(effects, { stopAt })`, which carries out each effect in order with its
// kind's port and returns true; `stopAt` (the tests' harness) stops at the first effect
// of that kind, as an object that died there would, and returns false. An unknown kind
// throws, as before.
export function effectRunner(ports: Ports) {
  const missing = EFFECT_KINDS.filter((k) => typeof ports?.[k] !== "function");
  if (missing.length)
    throw new TypeError(`no port for effect ${missing.join(", ")}`);
  const extra = Object.keys(ports).filter((k) => !EFFECT_KINDS.includes(k));
  if (extra.length) throw new TypeError(`unknown effect ${extra.join(", ")}`);
  const table = new Map(EFFECT_KINDS.map((k) => [k, ports[k]]));
  return function run(
    effects: Effect[],
    { stopAt = null }: { stopAt?: EffectKind | null } = {},
  ) {
    for (const e of effects) {
      if (e.kind === stopAt) return false;
      const port = table.get(e.kind) as
        ((effect: Effect) => unknown) | undefined;
      if (!port) throw new Error(`unknown effect ${e.kind}`);
      port(e);
    }
    return true;
  };
}
