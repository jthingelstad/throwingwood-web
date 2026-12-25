// The Cloudflare runtime's own names, for backend/pitch-server/. Its whole type library
// redefines fetch, Request and the rest over the browser's, so only what is used is here.
declare module "cloudflare:workers" {
  export {
    DurableObject,
    WorkerEntrypoint,
  } from "@cloudflare/workers-types/index.ts";
}
declare const WebSocketRequestResponsePair: typeof import("@cloudflare/workers-types/index.ts").WebSocketRequestResponsePair;
declare const WebSocketPair: typeof import("@cloudflare/workers-types/index.ts").WebSocketPair;
