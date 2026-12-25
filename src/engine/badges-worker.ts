// The Web Worker the badge moment's engine runs in (src/engine/badges-host.ts says the
// messages; the page side is src/net/badges.ts and src/ui/badge-moment.ts). Built by
// esbuild as its own hashed module under /assets/ (tools/build.mjs), as the neighbours'
// worker is, so the CSP's worker-src 'self' lets it in.
import { badgesHost } from "./badges-host.ts";

const handle = badgesHost();
self.onmessage = async (e) => {
  self.postMessage(await handle(e.data));
};
