// Reports (MENU, SEND FEEDBACK; backend/api/API.md "report"): what the player typed and
// the game as it stood when they opened the card, sent once to the api function over
// HTTPS, which keeps it privately so a throw can be played again offline.
//
//   const state = captureReport({ game, mode, config, pitch });   // when the card opens
//   const msg = reportMessage(state, { kind: "throw", happened, should, paint });
//   const msg = reportMessage(state, { kind: "feedback", text, paint });  // on SEND
//   await sendReport({ url: config.apiUrl, message: msg });        // resolves on the ack
//
// Two kinds: `kind: "throw"`, a throw that looked wrong, carries the two answers
// (`happened`, `should`); `kind: "feedback"`, anything else, carries one `text`
// (trimmed, 1 to REPORT_LIMITS.feedbackChars) and no answers. Both carry the same game
// context, and either may carry `paint`, where the player painted on the picture of the
// pitch (src/net/paint.ts: its shape, frame and limits). The server takes a report with
// no `kind` as a throw report (older clients); older clients may send `selectedPieces`
// (pieces they marked), which this one no longer does.
//
// What is sent (`r` in the message): the kind; the mode; `client: "web"`; `language`, the one
// the game was in; `engine`, the
// kubb-engine version; what was typed; the build (package version, its label "0.2.0 (0.8.1)", commit, the hashed Lua bundle's
// name); the viewport
// size; the browser's clock; the turn and phase; the last throw's action and result; the
// pieces where they stand (the thrower's view frame; with a paint, where they stood in
// its picture). For a match: its options (read from
// the snapshot), the snapshot at its start or at the last adopt and every action applied
// here since (start + actions replay it), and the snapshot before the last action with the
// one after (before + last replays the reported moment). For practice: its options and
// every throw and pitch change since it was set out (they replay it from newPractice). On
// a shared pitch also the pitch code, the document version `v` and the match's `n` and
// `seq`, which join the report to the recorded game. No name field, no user agent, no member id (each is swapped for
// "member1", "member2", ... everywhere, snapshots included): names are only what the
// match options and snapshots already carry.
//
// From Settings, with no game open ("Does a translation sound wrong?"), `mode` is "settings"
// and there is no game: only the text, the language, the build and the viewport.
//
// A game mode's match (docs/MODES.md) also names the mode, `variant`, and which of its
// games, `game`, where it has several; both absent for Kubb.
//
// The whole message is held to LIMITS.reportBytes as ASCII JSON. When it would not fit,
// the parts that only help are dropped in this order (and listed in `r.dropped`): the
// match's start and actions (or practice's ops), the pieces (not when painted), the
// snapshot after, and in a game mode's match last the snapshot before (a late race of eight
// lanes is too big alone). The typed answers, the paint, the last action and Kubb's
// snapshot before are never cut.
import type { Action, Item, Need } from "../engine/answers.ts";
import { apiCall, asciiJson } from "./api.ts";
import { CLIENT } from "./sync.ts";
import { luaFor } from "../site/config.ts";
import { language } from "../game/language.ts";
import { normalizePaint } from "./paint.ts";

// Kept in step with backend/api/checks.ts LIMITS (tests/net/reports.test.mjs checks).
export const REPORT_LIMITS = Object.freeze({
  bytes: 64 * 1024,
  chars: 1000,
  feedbackChars: 2000,
});

export const REPORT_MODES = ["practice", "solo", "watch", "pitch", "settings"];
export const REPORT_KINDS = ["throw", "feedback"];

const r4 = (x: number) =>
  typeof x === "number" ? Math.round(x * 1e4) / 1e4 : x;

function pieces(items: Item[]) {
  return (items || []).map((it: Item) => {
    const p: Record<string, any> = { id: it.id, kind: it.kind };
    if (it.team) p.team = it.team;
    for (const k of ["x", "y", "z", "qw", "qx", "qy", "qz"] as const)
      p[k] = r4(it[k]);
    if (it.toppled !== undefined) p.toppled = !!it.toppled;
    return p;
  });
}

function needOf(n: Need | undefined) {
  if (!n) return null;
  const out: Record<string, any> = {};
  for (const k of [
    "kind",
    "side",
    "turn",
    "throws",
    "cpu",
    "practice",
    "drill",
    "surface",
    "winner",
    "how",
    "resignPending",
  ] as const)
    if (n[k] !== undefined && n[k] !== null) out[k] = n[k];
  if (n.last?.text) out.last = n.last.text;
  return out;
}

function lastThrowOf(actions: Action[]) {
  for (let i = actions.length - 1; i >= 0; i--)
    if (actions[i]?.type === "throw") return actions[i];
  return null;
}

const buildOf = (config: Record<string, any>, engine: string | null) => ({
  version: config.version ?? null,
  // the label the player sees, "0.2.0 (0.8.1)" (src/site/release.ts); a report's `engine`
  // names the engine the game was played on, which may be an older one
  label: config.release?.text ?? null,
  commit: config.commit ?? null,
  lua: engine ? luaFor(config, engine) : null,
});
const viewportOf = (win: Record<string, any>) => ({
  w: Math.round(win.innerWidth ?? 0),
  h: Math.round(win.innerHeight ?? 0),
  dpr: r4(win.devicePixelRatio ?? 1),
});

// Feedback sent from Settings, with no game open: a translation that sounds wrong.
export function captureSettings({
  config = {},
  win = globalThis,
  now = Date.now,
}: {
  config?: any;
  win?: any;
  now?: (...args: any[]) => any;
}) {
  return {
    mode: "settings",
    client: CLIENT,
    language: language.code,
    at: now(),
    build: buildOf(config, null),
    viewport: viewportOf(win),
  };
}

// Everything but the typed answers, read from the game when the card opens.
// game: the Game (src/game/game.ts); mode: one of REPORT_MODES; config: the page's
// kubb-config; pitch: the shared pitch's controller, if any; win: for the viewport.
export function captureReport({
  game,
  mode,
  config = {},
  pitch = null,
  win = globalThis,
  now = Date.now,
}: {
  game?: any;
  mode?: any;
  config?: any;
  pitch?: any;
  win?: any;
  now?: (...args: any[]) => any;
}) {
  // (a race the pitch plays keeps no snapshot after each action: taken now)
  if (game.servedRace && game.trail) game.trail.now = game.engine.snapshot();
  const trail = game.trail;
  const engine = game.engine;
  let view: any = null;
  let rec: any = null;
  try {
    // the thrower's frame, also in the wide view: the replay compares in it
    view = engine.frameView ? engine.frameView() : engine.view();
  } catch {
    view = null;
  }
  try {
    const r = engine.call("reportThrow");
    if (r && r.result) rec = r;
  } catch {
    rec = null;
  }
  const r: Record<string, any> = {
    mode,
    client: CLIENT,
    engine: engine.version ?? null,
    language: language.code,
    at: now(),
    build: buildOf(config, engine.version),
    viewport: viewportOf(win),
    phase: game.phase,
    need: needOf(game.need),
    level: game.level ?? null,
  };
  if (pitch?.room) {
    // the pitch's code (API.md `pitch`; older clients sent `room`), its lobby document's
    // version, and the match's head as the pitch client holds it
    r.pitch = pitch.room.pitch ?? null; // PitchClient keeps the code as `pitch`
    r.v = pitch.room.v ?? null;
    const m = pitch.room.match;
    if (m) r.match = { n: m.n, seq: m.seq };
  }
  const ops = trail?.kind === "practice" ? trail.ops : (trail?.actions ?? []);
  r.last = ops.length ? ops[ops.length - 1] : null;
  const lastThrow = lastThrowOf(ops);
  r.lastThrow = lastThrow
    ? {
        action: lastThrow,
        result: rec ? rec.result : null,
        seq: rec ? (rec.seq ?? null) : null,
      }
    : null;
  if (trail?.kind === "practice") {
    r.practice = { opts: trail.opts, ops: trail.ops };
    r.practiceBefore = rec?.seq === lastThrow?.seq ? rec?.practiceBefore : null;
  } else if (trail?.kind === "match") {
    let options: any = null;
    try {
      options = JSON.parse(trail.now).opts ?? null;
    } catch {
      options = null;
    }
    r.options = options;
    if (options?.variant) {
      r.variant = options.variant;
      if (options.game) r.game = options.game;
    }
    // snapshots are opaque text: they go as strings, never parsed and written back
    r.snapshots = {
      start: trail.start,
      before: trail.before,
      now: trail.now,
    };
    r.actions = trail.actions;
  }
  r.pieces = pieces(view?.items);
  // The next turn may already have collected the baton or turned the pitch.
  r.pickPieces =
    rec && rec.seq === lastThrow?.seq ? pieces(rec.items) : r.pieces;
  // A copy, never the trail's own arrays: the trail goes on growing while the card is
  // open (the computer, the other players), and the report is the game as it stood.
  return pseudonymise(structuredClone(r), memberIds({ pitch, trail }));
}

// Member ids are kept in each browser (src/net/pitch-client.ts memberId), so they would
// name the browser; a match's players carry them as their `key`. A report swaps each
// for "member1", "member2", ... in every place it appears, the snapshot strings too,
// the same way throughout, so the report still replays.
const MEMBER_ID = /^[A-Za-z0-9_-]{8,40}$/;

function memberIds({ pitch, trail }: { pitch?: any; trail?: any }) {
  const ids = new Set<any>();
  const add = (id: string | undefined) =>
    typeof id === "string" && MEMBER_ID.test(id) && ids.add(id);
  for (const m of pitch?.room?.members ?? []) add(m?.id);
  add(pitch?.room?.me?.id);
  add(pitch?.room?.you);
  if (trail?.kind === "match")
    for (const snap of [trail.start, trail.before, trail.now]) {
      let o: any = null;
      try {
        o = snap ? JSON.parse(snap).opts : null;
      } catch {
        o = null;
      }
      for (const t of Object.values(o?.teams ?? {}))
        for (const p of t?.players ?? []) add(p?.key);
    }
  return [...ids];
}

export function pseudonymise(r: Record<string, any>, ids: string[]) {
  if (!ids.length) return r;
  let text = JSON.stringify(r);
  ids
    .sort((a: string, b: string) => b.length - a.length)
    .forEach((id: string, i: number) => {
      text = text.split(id).join(`member${i + 1}`);
    });
  return JSON.parse(text);
}

// The message for the server: the captured state with what was typed, cut to fit.
export function reportMessage(
  state: Record<string, any>,
  {
    kind = "throw",
    happened = "",
    should = "",
    text = "",
    paint = null,
  }: {
    kind?: string;
    happened?: string;
    should?: string;
    text?: string;
    paint?: any;
  },
  { id = 1, limits = REPORT_LIMITS }: { id?: number; limits?: any } = {},
) {
  const clip = (s: string, n = limits.chars) =>
    [...String(s ?? "")].slice(0, n).join("");
  const r = structuredClone(state);
  const picture = r.pickPieces;
  delete r.pickPieces;
  const practiceBefore = r.practiceBefore;
  delete r.practiceBefore;
  if (kind === "feedback") {
    r.kind = "feedback";
    r.text = clip(String(text ?? "").trim(), limits.feedbackChars);
  } else {
    r.kind = "throw";
    r.happened = clip(happened);
    r.should = clip(should);
  }
  // where the player painted, in the frame and units of `pieces`: a painted report's
  // `pieces` are the ones its picture showed (the last throw's rest when there is one,
  // which the next turn may have collected or turned), and they are never dropped, so
  // a reader lays the strokes on what the player saw
  const painted = normalizePaint(paint);
  if (painted) {
    r.paint = painted;
    if (Array.isArray(picture)) r.pieces = picture;
  }
  const msg = { t: "report", id, r };
  const size = () => asciiJson(msg).length;
  const drops = [
    [
      "history",
      () => {
        if (r.snapshots) r.snapshots.start = null;
        if (r.actions) r.actions = null;
        if (r.practice && practiceBefore) {
          r.practice.before = practiceBefore;
          r.practice.ops = null;
        } else if (r.practice && !r.lastThrow) {
          r.practice.opts = {
            ...r.practice.opts,
            surface: r.need?.surface ?? r.practice.opts?.surface,
            drill: r.need?.drill ?? r.practice.opts?.drill,
          };
          r.practice.ops = [];
        }
      },
    ],
    ["pieces", () => (r.pieces = null)],
    ["after", () => r.snapshots && (r.snapshots.now = null)],
    ["before", () => r.snapshots && (r.snapshots.before = null)],
  ].filter(
    ([name]) =>
      !(painted && name === "pieces") && (r.variant || name !== "before"),
  );
  for (const [name, drop] of drops) {
    if (size() <= limits.bytes) break;
    (drop as () => any)();
    (r.dropped ??= []).push(name);
  }
  return msg;
}

export function reportReady({
  kind = "throw",
  happened = "",
  should = "",
  text = "",
}: {
  kind?: string;
  happened?: string;
  should?: string;
  text?: string;
}) {
  if (kind === "feedback") return Boolean(String(text).trim());
  return Boolean(String(happened).trim() || String(should).trim());
}

// The error a send rejects with (src/net/api.ts): `code` is the function's error code,
// or timeout, closed, unavailable.
export { ApiError as ReportError } from "./api.ts";

// POST /api/report with the message's `r`: resolves on the function's { ok: true }.
export async function sendReport({
  url,
  message,
  fetch,
}: {
  url?: any;
  message?: any;
  fetch?: any;
}) {
  await apiCall({
    base: url,
    call: "report",
    body: { r: message.r },
    ...(fetch ? { fetch } : {}),
  });
  return true;
}
