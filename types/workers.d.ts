// The Cloudflare runtime's own names, for backend/pitch-server/. Its whole type library
// redefines fetch, Request and the rest over the browser's, so only what is used is here.
declare module "cloudflare:workers" {
  import type { CloudflareWorkersModule } from "@cloudflare/workers-types/index.ts";
  export const DurableObject: typeof CloudflareWorkersModule.DurableObject<any>;
  export const WorkerEntrypoint: typeof CloudflareWorkersModule.WorkerEntrypoint<any>;
}
declare const WebSocketRequestResponsePair: typeof import("@cloudflare/workers-types/index.ts").WebSocketRequestResponsePair;
declare const WebSocketPair: typeof import("@cloudflare/workers-types/index.ts").WebSocketPair;
// a WebSocket handed back to the runtime with the 101
interface ResponseInit {
  webSocket?: import("@cloudflare/workers-types/index.ts").WebSocket;
}
// `cf` is installed in backend/pitch-server/ only, so its config helpers are untyped here
declare module "cf/config" {
  export const bindings: any;
  export const exports: any;
  export const defineConfig: any;
}
// a wasm file imported by a Worker is its compiled module
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
