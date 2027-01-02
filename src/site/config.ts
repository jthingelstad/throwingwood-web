// The game's runtime settings, as the build wrote them into the page.
//
//   import { readConfig } from "../site/config.ts";
//   const config = readConfig();
//
// {
//   version:  "0.1.0",            package.json's version
//   commit:   "abc123..." | null, the commit the build was made from
//   mode:     "pitch" | "practice",
//   pitchUrl: "wss://pitch.throwingwood.workers.dev" (the deploy build)
//             | "ws://127.0.0.1:8797" (npm run dev) | null,
//             the pitch server's origin (src/net/pitch-client.ts adds /ws?pitch=, the
//             open games list its https form and /open); src/site/site.ts
//   apiUrl:   "/api", the api function on the site's own origin (src/net/api.ts)
//   wasmUrl:  "/assets/kubb-<hash>.wasm",        the Lua the engine runs in
//   luaUrl:   "/assets/lua-sources-<hash>.json", the newest engine's Lua
//             (tools/lua-bundle.mjs)
//   engine:   "0.2.0", the newest vendored kubb-engine's version
//   engines:  { "0.2": { version: "0.2.0", luaUrl }, "0.1": { ..., live: true } },
//             every engine the site carries by major.minor (docs/ENGINES.md), the
//             newest among them; an older one marked `live` still plays on a pitch,
//             one without it is for replays only; a page built before there was a set
//             has only luaUrl and engine, and readConfig gives it the set of one
//   experimental: { "0.3": { version: "0.3.0", luaUrl, wasmUrl, runtimeUrl } }, the engines
//             on trial (docs/ENGINES.md): a bot's game for the accounts given one; absent
//             with none
//   release:  { version: "0.1.0", web, engine, text }, the release this
//             page is (src/site/release.ts); /version.json is the deployed one
//   sounds:   "/sounds/",         knock-1.wav to knock-9.wav
//   gameBase: "https://play.throwingwood.com" | "", where the game's pages are: its own
//             host in the deploy build once it is live ("playHost"), else this one
//   home:     "/" | "/#play", where the game's HOME goes: the launcher at the game's
//             host's root, or the home page's ways to start (older pages: "/#play")
//   errors:   { host: "play.throwingwood.com" } | null, where the game's error reports
//             are sent from (src/net/errors.ts): the deploy build on the game's host
//   neighboursUrl: "/assets/neighbours-<hash>.js", the worker the Tournament's live
//             neighbours run in (src/engine/neighbours-worker.ts); a page built
//             without it draws the still ones
//   badgesUrl: "/assets/badges-<hash>.js", the worker the badge moment's engine runs
//             in (src/engine/badges-worker.ts); without it the page works it out itself
// }
//
// The page carries them as a JSON data block (no inline script: the site's
// Content-Security-Policy allows none).
export function readConfig(doc: any = document) {
  const block = doc.getElementById("kubb-config");
  if (!block) throw new Error("This page has no kubb-config block");
  return withEngines(JSON.parse(block.textContent));
}

const majorMinor = (version: string) =>
  typeof version === "string" ? version.split(".").slice(0, 2).join(".") : null;

// The config with its engines map, made from luaUrl and engine when it has none.
export function withEngines(config: Record<string, any>) {
  if (config.engines && typeof config.engines === "object") return config;
  const mm = majorMinor(config.engine);
  const engines =
    mm && config.luaUrl
      ? { [mm]: { version: config.engine, luaUrl: config.luaUrl } }
      : {};
  return { ...config, engines };
}

// The name of the Lua bundle an engine version was loaded from (records and reports
// name the build that played), or null.
export function luaFor(config: any = {}, version: string | null) {
  const mm =
    typeof version === "string"
      ? version.split(".").slice(0, 2).join(".")
      : null;
  const own = (from: any) => mm && from?.[mm]?.luaUrl;
  const url = own(config.engines) || own(config.experimental) || config.luaUrl;
  return url ? String(url).split("/").pop() : null;
}

// The pitch's code from the address: /p/<code>, or null on /practice/.
export function pitchCode(pathname = location.pathname) {
  // The same pattern as infra/viewer-request.js.
  const match = pathname.match(/^\/p\/([2-9a-hjkmnp-z]{8,24})\/?$/);
  return match ? match[1] : null;
}

// Where the game's HOME goes (config.home; a page built before it had one: /#play).
export const homeOf = (config: any = {}) =>
  typeof config.home === "string" && config.home.startsWith("/")
    ? config.home
    : "/#play";

// The origin people are given for a pitch's link: this page's own, so on the game's
// host a pitch's link is https://play.throwingwood.com/p/<code> (the owner, 2026-12-04:
// "the replay URLs feel like they should be on the play URL, not on the marketing
// site"), and in the preview and the tests the local one.
export const linkOrigin = (loc: any = globalThis.location) => loc.origin;
