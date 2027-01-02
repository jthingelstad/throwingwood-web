// Build dist/: the files in public/, the game client bundled from src/main.ts,
// the engine's WebAssembly Lua, the Lua sources (tools/lua-bundle.mjs), the
// pages from src/site/, and the files written from them (sitemap.xml,
// robots.txt, llms.txt, .well-known/security.txt, revision.json, version.json, versions.json,
// names-words.json, look.json, badges.json, and the installed game's manifest.webmanifest and sw.js:
// src/site/pwa.ts).
//
// names-words.json is the newest vendored engine's own names.words answer (its hash is
// the engine's), for the Apple apps to give their engines (names.extend, docs/VERSIONS.md
// "names-words.json"); written from the engine here, never by hand. look.json is the same
// engine's look.make of the web's recolouring (tools/look.mjs, docs/VERSIONS.md "/look.json").
// badges.json is that engine's badges.list with src/badges/badges-over.json laid over it
// (tools/badges-list.mjs, docs/VERSIONS.md "/badges.json").
//
// version.json is the release (src/site/release.ts): the web game's version
// (package.json), the web commit (GITHUB_SHA in CI, else git rev-parse HEAD)
// and the vendored kubb-engine's version. The pages carry the
// same object as config.release; the client asks for version.json to tell a
// player when a newer deploy is out (src/net/freshness.ts).
//
//   node tools/build.mjs                          local, preview and CI checks
//   KUBB_PRODUCTION=true node tools/build.mjs     the deploy build
//
// Everything under dist/assets/ carries a content hash in its name and is
// cached for a year; the pages name those files, so a page always loads the
// client it was built with. The deploy build differs in two ways: the pitch
// server's address is the production one (PITCH_URL in src/site/site.ts) and
// the pages load Tinylytics (once its site id is set, and only on the
// production host).
//
// Sitemap lastmod is the last commit that touched a page's sources, never the
// build time (search-consoles rule, 2026-10-28). CI checks out full history.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { PAGES } from "../src/site/pages.ts";
import { gamePage, setPreloads, setStylesheets } from "../src/site/layout.ts";
import { piecesData } from "./pieces.mjs";
import { THROW_CHOICES, throwsData } from "./throws.mjs";
import { makeRelease } from "../src/site/release.ts";
import { versionsFile } from "../src/site/versions.ts";
import { Engine } from "../src/engine/index.ts";
import { WASM_FILE } from "../src/engine/lua.ts";
import {
  bundleFile,
  clientEngines,
  experimentalEngines,
  modesEngine,
} from "./lua-bundle.mjs";
import { NOT_OPEN } from "../src/modes/index.ts";
import { ASSET_LOADERS, JSX } from "./jsx.mjs";
import { liveEngines } from "./vendor.mjs";
import { NAMES_WORDS_PATH, engineWords, wordsText } from "./names-words.mjs";
import { LOOK_PATH, engineLook, lookText } from "./look.mjs";
import { BADGES_PATH, badgesText, engineServed } from "./badges-list.mjs";
import {
  MANIFEST_PATH,
  SW_PATH,
  manifest,
  precacheFiles,
  swSource,
} from "../src/site/pwa.ts";
import { associationKey } from "./delivery-plan.mjs";
import { robotsTxt, playRobotsTxt, PLAY_ROBOTS } from "../src/site/robots.ts";
import { SECURITY_TXT_PATH, securityTxt } from "../src/site/security-txt.ts";
import { llmsTxt } from "../src/site/llms.ts";
import {
  API_URL,
  LOCAL_PITCH_URL,
  PITCH_URL,
  ORIGIN,
  gameBase,
  PLAY_HOST,
  TURNSTILE_SCRIPT,
  turnstileKey,
} from "../src/site/site.ts";
import { wordFiles } from "./words.mjs";
import { slimBundle } from "./lua-slim.mjs";
import { COLLECTOR as COUNTS_COLLECTOR } from "../src/net/counts.ts";

const git = (...args) => {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};
const lastCommit = (paths) =>
  (paths.length && git("log", "-1", "--format=%cI", "--", ...paths)) ||
  git("log", "-1", "--format=%cI") ||
  new Date().toISOString();
const hash = (bytes) =>
  createHash("sha256").update(bytes).digest("hex").slice(0, 12);

// The pitch server the client is given: PITCH_URL in the deploy build; in every other
// build (local, preview, the browser tests, CI) the pitch server on this machine
// (LOCAL_PITCH_URL, `npm run dev`'s), so a page built here never opens a pitch on a
// server in the cloud. KUBB_PITCH_URL over all. (2026-11-22: the default was the cloud
// dev Worker, which pushed into the live games bucket; a QA run's pages, built by the
// browser tests into the dist/ a running `npm run dev` served, played four pitches
// there. That Worker, and its KUBB_DEV_WORKER switch, were removed on 2026-12-02.)
export function pitchUrl(production, env = process.env) {
  if (env.KUBB_PITCH_URL) return env.KUBB_PITCH_URL;
  return production ? PITCH_URL : LOCAL_PITCH_URL;
}

// A file under dist/assets/, named <name>-<hash><ext>.
async function hashedAsset(from, name, ext = path.extname(from)) {
  const read = await fs.readFile(from);
  const bytes = name.startsWith("lua-sources")
    ? Buffer.from(slimBundle(read.toString()))
    : read;
  const file = `assets/${name}-${hash(bytes)}${ext}`;
  await fs.writeFile(path.join("dist", file), bytes);
  return `/${file}`;
}

// The release this build is (src/site/release.ts): the label "0.8.0 (0.9.0)" is the
// app's version and the newest carried engine's; the older ones are only in its detail
// ("Also plays 0.7.4").
export function releaseOf(version, web, carried) {
  return makeRelease({
    version,
    web,
    engine: carried[0]?.version ?? null,
    also: carried.slice(1).map((e) => e.version),
  });
}

// The page config's engines map (src/site/config.ts): every carried engine's bundle
// (build/lua-sources-<mm>.json) as a hashed asset, by major.minor, newest first. The
// newest keeps the asset name it always had; an older one's name carries its minor.
// An older engine pinned live (vendor/engine.json, docs/ENGINES.md) is marked
// `live: true`: a pitch still plays on it.
export async function configEngines(carried, asset, live = []) {
  const engines = {};
  for (const [i, { mm, version }] of carried.entries())
    engines[mm] = {
      version,
      luaUrl: await asset(
        bundleFile("build", mm),
        i === 0 ? "lua-sources" : `lua-sources-${mm}`,
      ),
      ...(i > 0 && live.includes(mm) ? { live: true } : {}),
    };
  return engines;
}

// The engines on trial for the page config, { "4.4": { version, luaUrl, wasmUrl,
// runtimeUrl } } (docs/ENGINES.md "An engine on trial"), or null with none: each with its
// own module and runtime, its physics in C being newer than the page's.
export async function experimentalConfig(trials, asset) {
  const out = {};
  for (const { mm, version, dir } of trials)
    out[mm] = {
      version,
      luaUrl: await asset(
        bundleFile("build", `experimental-${mm}`),
        `lua-sources-experimental-${mm}`,
      ),
      wasmUrl: await asset(
        path.join(dir, "native/web/kubb.wasm"),
        `kubb-experimental-${mm}`,
      ),
      // named .js: every server here knows that type
      runtimeUrl: await asset(
        path.join(dir, "native/web/runtime.mjs"),
        `kubb-runtime-experimental-${mm}`,
        ".js",
      ),
    };
  return Object.keys(out).length ? out : null;
}

// The game modes' engine for the page config ({ version, luaUrl, modes, options }, docs/MODES.md
// "The engine"; `modes` the ids it plays, `options` what a player picks before a game of
// those that have any, by id), or null while none is vendored. A local build may be given an engine under
// development instead: KUBB_MODES_SOURCES, its module map (kubb-engine's
// build/development/sources.json). Never the deploy build.
const modesIn = (map) =>
  Object.keys(map).flatMap((k) => /^modes\/([^/]+)\/mode$/.exec(k)?.[1] ?? []);
// The engine's own words for them, asked as the site is built: the home draws the choice
// without running the modes' engine.
async function modeOptions(sources) {
  const engine = await Engine.create({ sources });
  try {
    const list = engine.call("modes", {})?.modes ?? [];
    return Object.fromEntries(
      list.filter((m) => m.options?.length).map((m) => [m.id, m.options]),
    );
  } finally {
    engine.close();
  }
}
export async function modeEngineConfig(
  asset,
  {
    production,
    env,
    vendored,
    closed = NOT_OPEN,
    file = bundleFile("build", "modes"),
    options = modeOptions,
  },
) {
  const told = async (map, modes) => {
    const all = await options(map);
    const mine = Object.entries(all).filter(([id]) => modes.includes(id));
    return {
      modes,
      ...(mine.length ? { options: Object.fromEntries(mine) } : {}),
    };
  };
  const dev = env.KUBB_MODES_SOURCES;
  if (dev && production)
    throw new Error("KUBB_MODES_SOURCES is for local builds only");
  if (dev) {
    const map = JSON.parse(await fs.readFile(dev, "utf8"));
    const version = /["'](\d+\.\d+\.\d+)["']/.exec(map.version ?? "")?.[1];
    if (!version || !map["session/api"])
      throw new Error(`${dev} is not an engine's module map`);
    return {
      version,
      luaUrl: await asset(dev, "lua-sources-modes"),
      ...(await told(map, modesIn(map))),
    };
  }
  if (!vendored) return null;
  const map = JSON.parse(await fs.readFile(file, "utf8"));
  return {
    version: vendored.version,
    luaUrl: await asset(file, "lua-sources-modes"),
    // a deploy build opens only the modes that are ready (src/modes/index.ts)
    ...(await told(
      map,
      modesIn(map).filter((id) => !(production && closed.includes(id))),
    )),
  };
}

export async function writeAssociation(root, team) {
  if (!team) return;
  if (!/^[A-Z0-9]{10}$/.test(team))
    throw new Error("APPLE_TEAM_ID must be ten uppercase letters or digits");
  const file = path.join(root, associationKey);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const details = [{ appID: team + ".com.throwingwood.app", paths: ["/p/*"] }];
  await fs.writeFile(
    file,
    JSON.stringify({ applinks: { apps: [], details } }) + "\n",
  );
}

// The GitHub Preview APK's signing certificate (throwingwood-kotlin
// docs/PREVIEW.md; every Preview release names it). Public, like any APK's.
export const ANDROID_PREVIEW_CERT =
  "D1:63:D9:5D:CF:3B:9C:B2:25:48:2C:19:A8:75:6A:FB:5E:10:49:55:FD:28:43:13:73:EF:AE:CF:6B:AE:74:67";

function androidTarget(pkg, fingerprint) {
  if (!/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint))
    throw new Error("Invalid Android signing fingerprint");
  return {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: pkg,
      sha256_cert_fingerprints: [fingerprint],
    },
  };
}

// The Play app's entry waits for its signing fingerprint
// (ANDROID_CERT_SHA256); the Preview's is always published.
export function androidLinks(fingerprint, preview = ANDROID_PREVIEW_CERT) {
  const links = [];
  if (fingerprint)
    links.push(androidTarget("com.throwingwood.app", fingerprint));
  if (preview)
    links.push(androidTarget("com.throwingwood.app.preview", preview));
  return links;
}
// A stylesheet's url()s stay the site's own addresses (/fonts/..., the shared tokens'
// fonts/... under /shared/): the files are public/'s, served where they are, never
// copied beside the bundle.
const publicUrls = {
  name: "public-urls",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind !== "url-token") return undefined;
      if (/^(\/|[a-z]+:)/i.test(args.path))
        return { path: args.path, external: true };
      const file = path.resolve(args.resolveDir, args.path);
      const rel = path.relative(path.resolve("public"), file);
      if (rel.startsWith("..") || path.isAbsolute(rel))
        throw new Error(`${args.importer} names ${args.path}, not in public/`);
      return { path: `/${rel.split(path.sep).join("/")}`, external: true };
    });
  },
};

// The two stylesheets, a reading page's (siteCss) and a game page's (gameCss), in
// dist/assets/ with their hash in the name: one request a page, and the cache rules
// of every hashed asset.
export const STYLE_ENTRIES = {
  site: "src/styles/pages/site.css",
  game: "src/styles/pages/game.css",
};
async function buildStyles({ quiet }) {
  const result = await build({
    entryPoints: STYLE_ENTRIES,
    bundle: true,
    // whitespace and comments only: a rule's values reach the page as written (a custom
    // property keeps its text, which a script may read)
    minifyWhitespace: true,
    sourcemap: "linked",
    outdir: "dist/assets",
    entryNames: "[name]-[hash]",
    plugins: [publicUrls],
    metafile: true,
    logLevel: quiet ? "silent" : "warning",
  });
  const out = {};
  for (const [file, meta] of Object.entries(result.metafile.outputs)) {
    if (!file.endsWith(".css")) continue;
    const name = Object.keys(STYLE_ENTRIES).find(
      (k) => STYLE_ENTRIES[k] === meta.entryPoint,
    );
    if (name)
      out[`${name}Css`] =
        `/${path.relative("dist", file).split(path.sep).join("/")}`;
  }
  for (const name of Object.keys(STYLE_ENTRIES))
    if (!out[`${name}Css`])
      throw new Error(`esbuild wrote no ${name} stylesheet`);
  return out;
}

// The files an entry needs before it runs: what it imports, and what those import, but
// nothing it imports on demand. `outputs` is esbuild's metafile's.
export function staticImports(outputs, entryPoint, { offline = false } = {}) {
  const first = Object.keys(outputs).find(
    (file) => outputs[file].entryPoint === entryPoint,
  );
  const found = new Set();
  const walk = (file) => {
    for (const i of outputs[file]?.imports ?? []) {
      if (i.external || found.has(i.path)) continue;
      // The browser still loads modes on demand. An installed 4.x game
      // needs each lazy entry and the files its bundle references before
      // the first offline launch. Skip the development fixture loaders.
      const mode = /^src\/modes\/[^/]+\/index\.ts$/.test(
        outputs[i.path]?.entryPoint ?? "",
      );
      if (
        i.kind !== "import-statement" &&
        !(offline && (mode || i.kind === "file-loader"))
      )
        continue;
      found.add(i.path);
      walk(i.path);
    }
  };
  walk(first);
  return [...found];
}

// A development build can opt into the next app engine. Neither a query
// parameter nor a development env var can enable it on the live site.
// A production 4.x build requires the new Kubb minor on the recorded checker.
export function releaseEngines(version, checked) {
  if (!version.startsWith("4.")) return null;
  const carried = clientEngines(undefined, { stage4: true });
  // the checker may be ahead of the page (docs/CHECKS.md "Adding an engine")
  const has = (checked ?? "").split(",");
  if (!carried.every((e) => has.includes(e.mm)))
    throw new Error(
      `4.x requires the checker and API on ${carried.map((e) => e.mm).join(",")} before building for production`,
    );
  return carried;
}

export function stagingEngines({ production, stage4, env = process.env }) {
  if (stage4 && production)
    throw new Error("KUBB_STAGE_4 is for local builds only");
  if (stage4 && env.KUBB_MODES_SOURCES)
    throw new Error("Select the tagged stage or KUBB_MODES_SOURCES, not both");
  return clientEngines(undefined, { stage4 });
}

export async function buildSite({
  production = process.env.KUBB_PRODUCTION === "true",
  // languages still being translated (docs/LANGUAGES.md), for reading them on screen
  drafts = process.env.KUBB_DRAFT_LANGUAGES === "true",
  stage4 = process.env.KUBB_STAGE_4 === "true",
  quiet = false,
  // Only check.mjs supplies this fixture. The deploy CLI reads the recorded stack.
  checkerEngines,
} = {}) {
  if (production && drafts)
    throw new Error("KUBB_DRAFT_LANGUAGES is for local builds only");
  const pkg = JSON.parse(await fs.readFile("package.json", "utf8"));
  const selected = stagingEngines({ production, stage4 });
  const release4 =
    production &&
    releaseEngines(
      pkg.version,
      checkerEngines ??
        JSON.parse(await fs.readFile("infra/deployment.json", "utf8")).reels
          ?.engines,
    );
  const carried = release4 || selected;
  stage4 ||= !!release4;

  // Each carried engine's Lua sources (vendor/engine, vendor/engines/<mm>), one
  // module map apiece.
  execFileSync(process.execPath, ["tools/lua-bundle.mjs"], {
    stdio: quiet ? "ignore" : "inherit",
  });

  await fs.rm("dist", { recursive: true, force: true });
  await fs.cp("public", "dist", { recursive: true });
  await fs.mkdir("dist/assets", { recursive: true });
  await fs.copyFile(
    "vendor/pk-kubb-score/LICENSE-Peggy.txt",
    "dist/assets/LICENSE-Peggy.txt",
  );
  await writeAssociation("dist", process.env.APPLE_TEAM_ID);
  await fs.mkdir("dist/.well-known", { recursive: true });
  await fs.writeFile(
    "dist/.well-known/assetlinks.json",
    JSON.stringify(androidLinks(process.env.ANDROID_CERT_SHA256)) + "\n",
  );

  // The client. src/engine/lua.ts reads a file under Node, which a browser
  // never reaches: node's own modules stay external.
  // main is built apart, in pieces (`splitting`): a game mode's code (src/modes/) is a
  // file of its own, fetched when the mode is opened. What main needs from the start is
  // `assets.chunks`, which the pages preload and the installed game keeps.
  const paged = {
    main: "src/main.ts",
    // the modes' development page (docs/MODES.md), never in the deploy build
    ...(production ? {} : { modesDev: "src/modes/dev.ts" }),
  };
  const workers = {
    neighbours: "src/engine/neighbours-worker.ts",
    badges: "src/engine/badges-worker.ts",
    stats: "src/pitchside/view.ts",
    statsWorker: "src/pitchside/report-worker.ts",
  };
  const entries = { ...paged, ...workers };
  const bundle = {
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    ...JSX,
    minify: true,
    define: { KUBB_DRAFTS: String(drafts) },
    sourcemap: "linked",
    legalComments: "linked",
    external: ["url", "module", "fs", "path", "node:*"],
    outdir: "dist/assets",
    entryNames: "[name]-[hash]",
    chunkNames: "chunk-[hash]",
    assetNames: "[name]-[hash]",
    publicPath: "/assets",
    // a mode's own stylesheet and pictures
    loader: ASSET_LOADERS,
    metafile: true,
    logLevel: quiet ? "silent" : "warning",
  };
  const results = await Promise.all([
    build({
      ...bundle,
      entryPoints: paged,
      splitting: true,
      plugins: [wordFiles({ drafts })],
    }),
    build({ ...bundle, entryPoints: workers }),
  ]);
  const outputs = Object.assign({}, ...results.map((r) => r.metafile.outputs));
  const urlOf = (file) =>
    `/${path.relative("dist", file).split(path.sep).join("/")}`;
  const assets = {};
  for (const [file, meta] of Object.entries(outputs)) {
    const url = urlOf(file);
    if (!file.endsWith(".js")) continue;
    const entry = Object.keys(entries).find(
      (name) => entries[name] === meta.entryPoint,
    );
    if (entry) assets[entry] = url;
  }
  for (const name of Object.keys(entries)) {
    if (!assets[name]) throw new Error(`esbuild wrote no ${name} entry`);
  }

  // each language's words, for the installed game with no network
  assets.words = Object.keys(outputs)
    .filter((file) => outputs[file].entryPoint?.startsWith("words:"))
    .map(urlOf);
  assets.chunks = staticImports(outputs, "src/main.ts").map(urlOf);
  if (stage4)
    assets.offline = staticImports(outputs, "src/main.ts", {
      offline: true,
    }).map(urlOf);

  // The stylesheets: one per kind of page (src/styles/pages/), bundled and minified
  // like the scripts, with the content's hash in the name.
  Object.assign(assets, await buildStyles({ quiet }));
  setStylesheets({ site: assets.siteCss, game: assets.gameCss });
  setPreloads(assets.main, assets.chunks);

  const commit = process.env.GITHUB_SHA || git("rev-parse", "HEAD") || null;
  const engine = carried[0].version;
  const newest = carried[0].mm;
  const live = liveEngines();
  // every other one stays available to a pitch with an app that has only it
  if (stage4)
    live.unshift(
      ...carried
        .slice(1)
        .map((e) => e.mm)
        .filter((mm) => !live.includes(mm)),
    );
  const engines = await configEngines(carried, hashedAsset, live);
  const preview = await modeEngineConfig(hashedAsset, {
    production,
    env: process.env,
    vendored: modesEngine(),
  });
  // The stage uses its newest engine's bytes for fresh modes, Kubb and Practice.
  // Keep the 4.0 mode entry available for existing preview games only.
  const modeEngine = stage4
    ? await modeEngineConfig(async () => engines[newest].luaUrl, {
        production,
        env: process.env,
        vendored: carried[0],
        file: bundleFile("build", newest),
      })
    : preview;
  const experimental = await experimentalConfig(
    experimentalEngines(),
    hashedAsset,
  );
  const release = releaseOf(pkg.version, commit, carried);
  // /engine/'s pieces in 3D (tools/pieces.mjs, public/js/pieces.js): the newest carried
  // engine's models of each set, a hashed file the page names
  const piecesJson = JSON.stringify(await piecesData());
  const piecesFile = `assets/pieces-${hash(Buffer.from(piecesJson))}.json`;
  await fs.writeFile(path.join("dist", piecesFile), piecesJson);
  // the throw to play with on the home page and /engine/ (tools/throws.mjs,
  // public/js/throw3d.js), recorded from the engine people play
  const throwsJson = JSON.stringify(await throwsData());
  const throwsFile = `assets/throws-${hash(Buffer.from(throwsJson))}.json`;
  await fs.writeFile(path.join("dist", throwsFile), throwsJson);
  const config = {
    pieces: {
      url: `/${piecesFile}`,
      sets: JSON.parse(piecesJson).sets,
    },
    throws: { url: `/${throwsFile}`, ...THROW_CHOICES },
    version: pkg.version,
    commit,
    pitchUrl: pitchUrl(production),
    apiUrl: API_URL,
    wasmUrl: await hashedAsset(WASM_FILE, "kubb"),
    luaUrl: engines[newest].luaUrl,
    neighboursUrl: assets.neighbours,
    // the badge moment's engine, off the page (src/engine/badges-host.ts)
    badgesUrl: assets.badges,
    engine,
    engines,
    ...(experimental ? { experimental } : {}),
    modeEngine,
    ...(stage4 ? { stage4: true, modePreview: preview } : {}),
    release,
    sounds: "/sounds/",
    // the game's own host where it is live (play.throwingwood.com, the deploy build
    // with "playHost"), else "": the reading pages' links to the game
    gameBase: gameBase(production),
    // the game's HOME: the launcher at the game's host's root where it is live, else
    // the home page's ways to start
    home: gameBase(production) ? "/" : "/#play",
    // the game's anonymous counts (src/net/counts.ts, docs/ANALYTICS.md): the deploy
    // build on the game's own host only, else null (every local build and test)
    counts: gameBase(production)
      ? { collector: COUNTS_COLLECTOR, host: PLAY_HOST }
      : null,
    // the game's error reports (src/net/errors.ts, API.md "report"): the deploy build
    // on the game's own host only, else null (every local build and test)
    errors: gameBase(production) ? { host: PLAY_HOST } : null,
    // the sign-in sheet's Turnstile check (accounts, src/net/turnstile.ts): the real
    // site key in the deploy build, Cloudflare's always-pass test key in every other
    turnstile: { sitekey: turnstileKey(production), script: TURNSTILE_SCRIPT },
  };

  for (const page of PAGES) {
    const file = path.join("dist", page.file);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      file,
      page.render({ tinylytics: production, config, assets }),
    );
  }

  if (!production) {
    await fs.mkdir("dist/modes-dev", { recursive: true });
    await fs.writeFile(
      "dist/modes-dev/index.html",
      gamePage({
        path: "/modes-dev/",
        title: "Modes",
        description: "A game mode on made-up views, on this machine only.",
        config: { ...config, mode: "modes-dev", counts: null, errors: null },
        script: assets.modesDev,
        noindex: true,
      }),
    );
  }

  // The installed game (src/site/pwa.ts): its manifest, then the service worker,
  // whose version hashes the pages and every file it caches, so it is written last.
  await fs.writeFile(
    `dist${MANIFEST_PATH}`,
    JSON.stringify(manifest({ gameBase: config.gameBase }), null, 2) + "\n",
  );
  await fs.writeFile(
    `dist${SW_PATH}`,
    swSource({
      gameBase: config.gameBase,
      files: precacheFiles({ config, assets }),
      main: assets.main,
    }),
  );

  // The game's indexed page (practice) leaves the sitemap once the game has its own
  // host: throwingwood.com/practice/ answers 301, and play.throwingwood.com's robots.txt
  // keeps every crawler off (robots.ts PLAY_ROBOTS).
  const indexed = PAGES.filter(
    (page) => !page.noindex && !(page.game && config.gameBase),
  );
  await fs.writeFile(
    "dist/sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed
      .map(
        (page) =>
          `  <url>\n    <loc>${ORIGIN}${page.path}</loc>\n    <lastmod>${lastCommit(page.sources)}</lastmod>\n  </url>`,
      )
      .join("\n")}\n</urlset>\n`,
  );
  await fs.writeFile("dist/robots.txt", robotsTxt(ORIGIN));
  await fs.writeFile("dist" + PLAY_ROBOTS, playRobotsTxt());
  await fs.mkdir(path.dirname(path.join("dist", SECURITY_TXT_PATH)), {
    recursive: true,
  });
  await fs.writeFile(path.join("dist", SECURITY_TXT_PATH), securityTxt(ORIGIN));
  await fs.writeFile(
    "dist/llms.txt",
    llmsTxt({ gameOrigin: config.gameBase || ORIGIN, stage4 }),
  );
  await fs.writeFile(
    "dist/revision.json",
    JSON.stringify({
      version: pkg.version,
      commit: config.commit,
      production,
      builtAt: new Date().toISOString(),
    }) + "\n",
  );
  await fs.writeFile("dist/version.json", JSON.stringify(release) + "\n");
  // what is current, for an app to tell its player to update (docs/VERSIONS.md)
  await fs.writeFile(
    "dist/versions.json",
    JSON.stringify(versionsFile(release)) + "\n",
  );
  // the newest engine's name words, for the apps' older engines (docs/VERSIONS.md)
  await fs.writeFile("dist" + NAMES_WORDS_PATH, wordsText(await engineWords()));
  // the newest engine's look with the web's recolouring, for every client (docs/VERSIONS.md)
  await fs.writeFile("dist" + LOOK_PATH, lookText(await engineLook()));
  // every badge, the engine's and the served ones, for every client (docs/VERSIONS.md "/badges.json")
  await fs.writeFile("dist" + BADGES_PATH, badgesText(await engineServed()));
  if (!quiet)
    console.log(
      `Built ${PAGES.length} pages${production ? " (deploy build)" : ""}; pitch server ${config.pitchUrl ?? "none"}; Lua ${config.luaUrl ?? "not bundled yet"}`,
    );
  return { config, assets };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildSite();
