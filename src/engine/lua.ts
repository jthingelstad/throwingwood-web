// The Lua the engine runs in (docs/ENGINE.md "The Lua"): the newest engine's own runtime,
// native/web/ in its folder, Lua 5.4 with that engine's physics in C. Every engine the site
// carries runs on it; the older ones keep their physics in Lua (the runtime sees to it).
//
// The browser is given the module's address and node finds the file itself: beside the bundle
// (the checker's package, tools/reels-bundle.mjs), or in this checkout. One download and one
// compile a page, however many engines it loads.
//
// An engine on trial (docs/ENGINES.md) has changed physics, so it brings its own module and
// the runtime that goes with it, `runtimeUrl`: that engine's native/web/runtime.mjs, loaded
// only when a game is played on it.
import {
  openLua,
  type Lua,
} from "../../vendor/engine-served/native/web/runtime.mjs";

export type { Lua };
export const WASM_FILE = "vendor/engine-served/native/web/kubb.wasm";

const modules = new Map<string, Promise<WebAssembly.Module>>();

// A connection that dropped the file once often has it a moment later.
export async function fetchTwice(url: any) {
  const first = await fetch(url).catch(() => null);
  if (first?.ok) return first;
  await new Promise((done) => setTimeout(done, 1000));
  return fetch(url);
}

async function fromAddress(url: string) {
  const res = await fetchTwice(url);
  if (!res.ok) throw new Error(`lua: ${res.status}`);
  // compiled as it arrives; a server that names the type wrongly costs only that
  if (res.headers.get("content-type")?.startsWith("application/wasm"))
    return WebAssembly.compileStreaming(res);
  return WebAssembly.compile(await res.arrayBuffer());
}

async function fromFile() {
  const fs = await import("node:fs");
  const near = ["./kubb.wasm", `../../${WASM_FILE}`].map(
    (f) => new URL(f, import.meta.url),
  );
  const file = near.find((f) => fs.existsSync(f)) ?? near[0]!;
  return WebAssembly.compile(fs.readFileSync(file));
}

export function luaModule(url = "") {
  let made = modules.get(url);
  if (!made) {
    made = url ? fromAddress(url) : fromFile();
    modules.set(url, made);
    // one that failed is asked for again
    made.catch(() => modules.delete(url));
  }
  return made;
}

export async function makeLua({
  wasmUrl,
  runtimeUrl,
  clock,
}: {
  wasmUrl?: string | null;
  runtimeUrl?: string | null;
  clock?: () => number;
} = {}): Promise<Lua> {
  const [module, runtime] = await Promise.all([
    luaModule(wasmUrl ?? ""),
    runtimeUrl ? import(runtimeUrl) : { openLua },
  ]);
  return runtime.openLua(module, clock ? { clock } : {});
}
