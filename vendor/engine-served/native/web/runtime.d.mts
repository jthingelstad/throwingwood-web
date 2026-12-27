// The types of runtime.mjs.
export const ENGINE: string;
export const BOOT: string;
export class LuaError extends Error {}
export type Lua = {
  module(name: string, source: string): void;
  run(source: string): string;
  call(method: string, text?: string): string;
  boot(sources: Record<string, string>): void;
  memory(): { lua: number; total: number };
  close(): void;
};
export type Options = { physics?: boolean; clock?: () => number; print?: (line: string) => void };
export function createLua(module: WebAssembly.Module, options?: Options): Lua;
export function openLua(module: WebAssembly.Module, options?: Options): Promise<Lua>;
export function builtFrom(module: WebAssembly.Module): string;
