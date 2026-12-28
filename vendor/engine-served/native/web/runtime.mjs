// The Lua the engine runs in on the web: native/web/kubb.wasm, which is Lua 5.4 with the physics
// in C (docs/NATIVE.md "On the web"). A browser, node and a Cloudflare Worker all take it: the
// caller brings the WebAssembly.Module, however its platform loads one.
//
//   const lua = createLua(module);
//   lua.boot(sources);                     // { 'core/world': source, ... }: the engine's modules
//   lua.call('engineVersion', '');         // kubbCall: text in, text out
//
// The C was made from one engine's Lua, ENGINE's: boot gives it to that engine and no other, so a
// client that carries several runs them all on this one module, the others with their physics in Lua.
//
// Lua reads `__kubbClock()` (milliseconds, the caller's clock) and `__kubbSources`.

// The engine this module's C belongs to (tools/manifest.mjs holds it to version.lua).
export const ENGINE = '4.3.3';

export const BOOT = `
local imported = {}
function import(name)
  name = name:gsub("%.lua$", "")
  if imported[name] then return nil end
  imported[name] = true
  local s = __kubbSources[name]
  if not s then error("import: no module " .. name, 2) end
  local chunk = assert(load(s, "@" .. name))
  __kubbSources[name] = nil
  return chunk()
end
import "session/api"
`;

export class LuaError extends Error {}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Started at once: node, a server or a worker.
export function createLua(module, options) {
  const { imports, open } = host(options);
  return open(new WebAssembly.Instance(module, imports));
}

// The same for a page: a browser may refuse to start a module this size at once (Chrome before 115).
export async function openLua(module, options) {
  const { imports, open } = host(options);
  return open(await WebAssembly.instantiate(module, imports));
}

function host({ physics = true, clock = () => performance.now(), print = (line) => console.log(line) } = {}) {
  let wasm = null;
  let line = '';
  const view = () => new DataView(wasm.memory.buffer);
  const imports = {
    kubb: { clock },
    env: { emscripten_notify_memory_growth() {}, __syscall_dup3: () => -1 },
    wasi_snapshot_preview1: {
      clock_time_get(id, precision, out) {
        view().setBigUint64(out, BigInt(Math.round(clock() * 1e6)), true);
        return 0;
      },
      // Lua's print and warn: the only writing there is.
      fd_write(fd, list, count, out) {
        const v = view();
        let n = 0;
        for (let i = 0; i < count; i++) {
          const size = v.getUint32(list + i * 8 + 4, true);
          line += decoder.decode(new Uint8Array(wasm.memory.buffer, v.getUint32(list + i * 8, true), size));
          n += size;
        }
        const lines = line.split('\n');
        line = lines.pop();
        for (const l of lines) print(l);
        v.setUint32(out, n, true);
        return 0;
      },
      fd_read: () => 8,
      fd_close: () => 8,
      fd_seek: () => 8,
    },
  };
  return { imports, open: (instance) => start((wasm = instance.exports), physics) };
}

function start(wasm, physics) {
  wasm._initialize();
  const state = wasm.kubb_new();
  if (!state) throw new LuaError('no memory for Lua');

  // Text's place in the module's memory: [pointer, bytes].
  const put = (text) => {
    const bytes = encoder.encode(text);
    const at = wasm.kubb_room(bytes.length);
    if (!at) throw new LuaError('no memory for a call');
    new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
    return [at, bytes.length];
  };
  const take = (at) => decoder.decode(new Uint8Array(wasm.memory.buffer, at, wasm.kubb_length()));
  let closed = false;
  const enter = (fn, ...texts) => {
    if (closed) throw new LuaError('this Lua is closed');
    const args = [];
    try {
      for (const t of texts) args.push(...put(t));
      return fn(state, ...args);
    } finally {
      for (let i = 0; i < args.length; i += 2) wasm.kubb_free(args[i]);
    }
  };
  const answer = (at) => {
    const text = take(at);
    if (wasm.kubb_failed()) throw new LuaError(text);
    return text;
  };

  return {
    module: (name, source) => { enter(wasm.kubb_module, name, source); },
    // A chunk of Lua; its first result as text ("nil" for none).
    run: (source) => answer(enter(wasm.kubb_run, source)),
    // The engine's one door, kubbCall.
    call: (method, text = '') => answer(enter(wasm.kubb_call, method, text)),
    // The engine from its module map ({ 'core/world': source, ... }).
    boot(sources) {
      const version = /VERSION\b[^=]*=\s*"([^"]+)"/.exec(sources.version ?? '')?.[1];
      if (physics && version === ENGINE) wasm.kubb_physics(state);
      for (const [name, source] of Object.entries(sources)) this.module(name, source);
      this.run(BOOT);
    },
    // What it holds: Lua's own bytes, and the whole module's.
    memory: () => ({ lua: wasm.kubb_memory(state), total: wasm.memory.buffer.byteLength }),
    close() { if (!closed) { closed = true; wasm.kubb_close(state); } },
  };
}

// The hash of the C a module was built from (tools/native/built-from.mjs).
export function builtFrom(module) {
  const { exports } = new WebAssembly.Instance(module, {
    kubb: { clock: () => 0 },
    env: { emscripten_notify_memory_growth() {}, __syscall_dup3: () => -1 },
    wasi_snapshot_preview1: { clock_time_get: () => 0, fd_write: () => 8, fd_read: () => 8, fd_close: () => 8, fd_seek: () => 8 },
  });
  const at = exports.kubb_built_from();
  return decoder.decode(new Uint8Array(exports.memory.buffer, at, exports.kubb_length()));
}
