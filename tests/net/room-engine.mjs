// The room's logic is the engine's (src/net/room-engine.ts): a test that calls
// src/net/lobby.ts, seats.ts, sync.ts or the replay check imports this first, which
// loads the vendored engine under wasmoon and hands it to them, as src/main.ts does.
import { Engine } from "../../src/engine/index.ts";
import { useRoomEngine } from "../../src/net/lobby.ts";
import { bundleLua } from "../../tools/lua-bundle.mjs";

export const engine = await Engine.create({ sources: bundleLua() });
useRoomEngine(engine);
