// The reel function on AWS (kubb-xyz-site-reels; its name is from the highlight reels it
// once rendered, which went in web 3.0.24: docs/CHECKS.md). It carries the engines and
// answers the api function, which waits for each answer: one check of a shared match
// against the computer, { check: g }; one check of a finished pitch match's result,
// { verify: <its kept replay with its final snapshot, JSON text> } (backend/api/API.md
// "Verified results"); one badges job, { badges: job } (API.md "Badges": a match's
// facts, or players' badges counted); or one game's score sheet, { sheet: <kept replay
// or one-device recording> } (API.md "A game's score sheet"); or one section of a
// finished game, { section } (API.md "Checked in sections"). The work is check.ts,
// verify.ts, badges.ts, sheet.ts and sections.ts; this file is the adapters and the package's own
// engines. It reads and writes nothing: it answers. Anything else is refused.
//
//   REEL_ENGINES  the engine major.minors this function carries ("0.7", "0.8,0.7")
//
// tools/reels-bundle.mjs packages this with one Lua bundle per engine the site carries
// (engines/<major.minor>.json: { engine, sources }) and kubb.wasm beside it. A match is
// checked on its own engine (docs/ENGINES.md); an engine's bundle is read the first
// time a match of it comes, and kept.

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { logLine } from "../log.ts";
import { carriedLookup } from "./carried.ts";
import { checkShare } from "./check.ts";
import { verifyMatch } from "./verify.ts";
import { runBadges } from "./badges.ts";
import { sheetOf } from "./sheet.ts";
import { checkSection } from "./sections.ts";
import { majorMinor, parseEngines } from "./tag.ts";

const here = (name: string) =>
  fileURLToPath(new URL(`./${name}`, import.meta.url));

// The engines in a package's engines/ folder: mm -> { engine, sources } | null, each
// read the first time it is asked for.
export function packageEngines(dir = here("engines")) {
  const names = new Set(
    fs
      .readdirSync(dir)
      .map((f) => /^(\d{1,4}\.\d{1,4})\.json$/.exec(f)?.[1])
      .filter(Boolean),
  );
  const read = new Map<any, any>();
  const carried = (mm: any) => {
    if (!names.has(mm)) return null;
    if (!read.has(mm)) {
      const lua = JSON.parse(fs.readFileSync(`${dir}/${mm}.json`, "utf8"));
      read.set(
        mm,
        majorMinor(lua.engine) === mm
          ? { engine: lua.engine, sources: lua.sources }
          : null,
      );
    }
    return read.get(mm);
  };
  carried.list = () => [...names];
  return carried;
}

// A check, answered to the api function that waits for it. Logged: the step that
// failed, the engine and the size, never a name.
export async function checkHandler(
  event: any,
  {
    carried,
    sources,
    engine,
    engines,
  }: { carried?: any; sources?: any; engine?: any; engines?: any },
) {
  const t0 = Date.now();
  const out: any = await checkShare({
    g: event.check,
    // the signed-in sharer's card name, from the api (backend/api/core.ts share)
    vouched: Array.isArray(event.vouched)
      ? event.vouched.filter((n: any) => typeof n === "string")
      : [],
    carried,
    sources,
    engine,
    engines,
  });
  logLine({
    event: "check",
    check: out.ok ? "ok" : out.why,
    step: out.ok ? null : out.step,
    // the engine it was checked on, or null when it was none this function carries
    engine:
      carriedLookup({ carried, engine, sources })(
        majorMinor(event.check?.engine)!,
      )?.engine ?? null,
    played:
      typeof event.check?.engine === "string"
        ? event.check.engine.slice(0, 64)
        : null,
    actions: Array.isArray(event.check?.log) ? event.check.log.length : null,
    ms: Date.now() - t0,
  });
  return out;
}

// A finished pitch match's result checked, answered to the api function that waits for
// it. Logged: the step that failed, the engine and the size, never a name.
export async function verifyHandler(
  event: any,
  {
    carried,
    sources,
    engine,
    engines,
  }: { carried?: any; sources?: any; engine?: any; engines?: any },
) {
  const t0 = Date.now();
  const out: any = await verifyMatch({
    replay: event.verify,
    facts: event.facts,
    started: event.started,
    home: event.home === true,
    carried,
    sources,
    engine,
    engines,
  });
  let played: any = null;
  let actions: any = null;
  try {
    const r =
      typeof event.verify === "string" ? JSON.parse(event.verify) : null;
    played = typeof r?.engine === "string" ? r.engine.slice(0, 64) : null;
    actions = Array.isArray(r?.log) ? r.log.length : null;
  } catch {
    // unreadable: verifyMatch said so
  }
  logLine({
    event: "verify",
    verify: out.ok ? "ok" : out.why,
    step: out.ok ? null : out.step,
    engine: out.engine ?? null,
    played,
    actions,
    ms: Date.now() - t0,
  });
  return out;
}

// A match's badge facts, or players' badges counted, answered to the api function that
// waits for it (backend/api/API.md "Badges"). Logged: the kind, the answer's why and the
// time, never a name or an account.
export async function badgesHandler(
  event: any,
  {
    carried,
    sources,
    engine,
    engines,
  }: { carried?: any; sources?: any; engine?: any; engines?: any },
) {
  const t0 = Date.now();
  const out: any = await runBadges({
    job: event.badges,
    carried,
    sources,
    engine,
    engines,
  });
  logLine({
    event: "badges",
    // "final": a device match's facts from its final snapshot, nothing played again
    kind: event.badges?.facts
      ? event.badges.facts.final && !event.badges.facts.game
        ? "final"
        : "facts"
      : event.badges?.count
        ? "count"
        : null,
    badges: out.ok ? "ok" : out.why,
    engine: out.engine ?? null,
    ms: Date.now() - t0,
  });
  return out;
}

// A game's score sheet, answered to the api function that waits for it (backend/api
// API.md "A game's score sheet"). Logged: the answer's why, the engine, the size and
// the time, never a name or the sheet.
export async function sheetHandler(
  event: any,
  {
    carried,
    sources,
    engine,
    engines,
  }: { carried?: any; sources?: any; engine?: any; engines?: any },
) {
  const t0 = Date.now();
  const out: any = await sheetOf({
    sheet: event.sheet,
    carried,
    sources,
    engine,
    engines,
  });
  logLine({
    event: "sheet",
    sheet: out.ok ? "ok" : out.why,
    engine: out.engine ?? null,
    bytes: out.ok ? out.text.length : null,
    ms: Date.now() - t0,
  });
  return out;
}

// One section of a finished game, answered to the api function that waits for them all
// (API.md "Checked in sections"). Logged: the step that failed, the engine and the size,
// never a name.
export async function sectionHandler(
  event: any,
  { carried, engines }: { carried?: any; engines?: any },
) {
  const t0 = Date.now();
  const s = event.section;
  const out: any = await checkSection({ section: s, carried, engines });
  logLine({
    event: "section",
    section: out.ok ? "ok" : out.why,
    step: out.ok ? null : out.step,
    engine: out.engine ?? null,
    played: typeof s?.engine === "string" ? s.engine.slice(0, 64) : null,
    actions: Array.isArray(s?.log) ? s.log.length : null,
    ms: Date.now() - t0,
  });
  return out;
}

// Each job reads the package's engines the first time one comes.
let carried: any = null;
const JOBS: [string, (...args: any[]) => any][] = [
  ["badges", badgesHandler],
  ["sheet", sheetHandler],
  ["verify", verifyHandler],
  ["check", checkHandler],
  ["section", sectionHandler],
];
export async function handler(event: any) {
  const job =
    event && typeof event === "object"
      ? JOBS.find(([key]) => key in event)
      : null;
  // a render's { room, v, tag } from before web 3.0.24, or anything else: no job here
  if (!job) throw new Error("not a job this function does");
  carried ??= packageEngines();
  return job[1](event, {
    carried,
    engines: parseEngines(process.env.REEL_ENGINES),
  });
}
