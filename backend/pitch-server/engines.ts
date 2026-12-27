// The engines the server's matches run in: a few, shared by every pitch in this process.
//
// Cloudflare runs many pitches in one process, and they share its 128 MB. An engine takes
// 17 MB when it starts and up to 32 MB in a race of eight, so there are ENGINES_MAX of
// them, however many pitches are playing. A pitch that needs one when all are taken is
// given the one used longest ago; the pitch that had it opens its match again from its
// head when next it has something to play (game.ts `lost`). Nothing is lost by it: the
// head is kept after every action.

import type { Engine, Games } from "./game.ts";
import { majorMinor } from "./game.ts";

export const ENGINES_MAX = 2;
// An engine grown past this is not used for another match: its memory never shrinks.
const BYTES_MAX = 40 * 1024 * 1024;

// The runtime's (native/web/runtime.mjs).
export type Lua = {
  boot(sources: Record<string, string>): unknown;
  call(method: string, arg: string): string;
  memory(): { lua: number; total: number };
  close(): void;
};
type Slot = { lua: Lua; owner: Lease | null; used: number };

class Lease implements Engine {
  slot: Slot | null;
  private readonly pool: Pool;
  constructor(pool: Pool, slot: Slot) {
    this.pool = pool;
    this.slot = slot;
  }
  get lost() {
    return this.slot === null;
  }
  call(method: string, arg?: unknown) {
    const slot = this.slot;
    if (!slot) throw new Error("another pitch has this engine");
    slot.used = this.pool.tick();
    let out: any;
    try {
      out = JSON.parse(
        slot.lua.call(method, arg === undefined ? "" : JSON.stringify(arg)),
      );
      if (out?.error) throw new Error(`${method}: ${out.error}`);
    } catch (error) {
      // one that failed is never given to another match
      this.pool.discard(slot);
      throw error;
    }
    return out;
  }
  close() {
    if (this.slot) this.pool.release(this.slot);
  }
}

class Pool {
  private slots: Slot[] = [];
  private uses = 0;
  private readonly make: () => Lua;
  private readonly max: number;
  constructor(make: () => Lua, max: number) {
    this.make = make;
    this.max = max;
  }
  tick() {
    return ++this.uses;
  }
  open(): Engine {
    let slot = this.slots.find((s) => !s.owner);
    if (!slot && this.slots.length >= this.max) {
      slot = this.slots.reduce((a, b) => (b.used < a.used ? b : a));
      slot.owner!.slot = null;
      slot.owner = null;
    }
    if (slot && slot.lua.memory().total > BYTES_MAX) {
      this.discard(slot);
      slot = undefined;
    }
    if (!slot) {
      slot = { lua: this.make(), owner: null, used: 0 };
      this.slots.push(slot);
    }
    slot.used = this.tick();
    slot.owner = new Lease(this, slot);
    return slot.owner;
  }
  release(slot: Slot) {
    if (slot.owner) slot.owner.slot = null;
    slot.owner = null;
  }
  discard(slot: Slot) {
    this.release(slot);
    this.slots = this.slots.filter((s) => s !== slot);
    try {
      slot.lua.close();
    } catch {
      // broken already
    }
  }
}

// `make`: a new engine with its Lua loaded, ready for a match.
export function sharedGames(
  version: string,
  make: () => Lua,
  max = ENGINES_MAX,
): Games {
  const pool = new Pool(make, max);
  const mm = majorMinor(version);
  return {
    carries: (engine) => majorMinor(engine) === mm,
    open: () => pool.open(),
  };
}

// An engine from the runtime and the Lua's sources, as the apps start theirs.
export function bootEngine(lua: Lua, sources: Record<string, string>) {
  lua.boot(sources);
  const out = JSON.parse(lua.call("useTune", '{"name":"pointer"}'));
  if (out?.error) throw new Error(`useTune: ${out.error}`);
  return lua;
}
