// Every match is recorded (AGENTS.md "Recorded games"). A shared pitch is recorded on
// the server (the pitch server's pushes, backend/api/API.md). A match played in this browser alone,
// against the computer (?solo=1), has no room:
// when it ends, the browser sends it whole, once, over HTTPS (backend/api/API.md "game"),
// and the api function keeps it beside the pitches' records.
//
//   recordMatch({ game, mode, config, url });   // on the `over` need; never throws
//
// What is sent (`g` in the message): the mode; `client: "web"`; `engine`, the kubb-engine
// version that played it; the build (package version, commit, the hashed Lua bundle's
// name); the browser's clock; the match's
// options as its first snapshot carries them (seed, teams, their names, opening, ...); the
// first snapshot and every action applied since, with the engine's hash after each (start
// + actions replay it, and the hashes say where this checkout's engine first goes another
// way); the end (the winner, how it ended, the last hash); the last snapshot, once it is
// over; and the game file in Planet Kubb Notation (positions included) with its file name. No user agent, no member id (these
// matches have none), no address. Practice is not a match and is not recorded, and nor is
// the computer against itself (?watch=1; Jamie, 2026-12-24).
//
// The whole message is held to GAME_LIMITS.bytes as ASCII JSON. Over it, the parts that
// only help are dropped in this order (listed in `g.dropped`): the last snapshot (the
// badges then wait for the full check), the hashes, the game file,
// then the first snapshot and the actions (the options, with the seed, stay).
//
// Beside it go the match's positions (positions.ts, API.md "Checked in sections"), which let
// the api check it in seconds: as many as fit in GAME_LIMITS.body with the rest, every other
// one of them, or none. They never push anything else out.
import type { ApiAnswers } from "./api-answers.ts";
import { apiCall, asciiJson } from "./api.ts";
import { everyOther, packPositions, positionsOfTrail } from "./positions.ts";
import { CLIENT } from "./sync.ts";
import { readTag } from "./tags.ts";
import { luaFor } from "../site/config.ts";

// Kept in step with backend/api/checks.ts LIMITS (tests/net/record.test.mjs checks).
export const GAME_LIMITS = Object.freeze({
  bytes: 256 * 1024, // without the positions
  body: 296 * 1024, // with them: a whole request's 300 KB, less what goes around the match
  actions: 4000,
});

export const GAME_MODES = ["solo"];

// The match as it stands, from the Game (src/game/game.ts); null when there is none.
export function matchRecord({
  game,
  mode,
  config = {},
  now = Date.now,
}: {
  game?: any;
  mode?: any;
  config?: any;
  now?: (...args: any[]) => any;
}) {
  const trail = game.trail;
  if (trail?.kind !== "match" || !GAME_MODES.includes(mode)) return null;
  const engine = game.engine;
  let sheet: any = null;
  try {
    sheet = engine.sheet();
  } catch {
    sheet = null;
  }
  let options: any = null;
  try {
    options = JSON.parse(trail.start).opts ?? null;
  } catch {
    options = null;
  }
  let hash: any = null;
  try {
    hash = engine.hash().hash;
  } catch {
    hash = null;
  }
  const need = game.need || {};
  // the last snapshot, once the match is over: the api pays its badges and chips from it at
  // once and plays start + actions through after (backend/api/API.md "Badges")
  let final: any = null;
  if (need.kind === "over") {
    try {
      final = engine.snapshot();
    } catch {
      final = null;
    }
  }
  return structuredClone({
    mode,
    client: CLIENT,
    engine: engine.version ?? null,
    at: now(),
    build: {
      version: config.version ?? null,
      commit: config.commit ?? null,
      lua: luaFor(config, engine.version),
    },
    options,
    start: trail.start,
    actions: trail.actions,
    hashes: trail.hashes?.length === trail.actions.length ? trail.hashes : null,
    end: {
      over: need.kind === "over",
      winner: need.winner ?? null,
      how: need.how ?? null,
      text: need.text ?? null,
      hash,
    },
    file: typeof sheet?.text === "string" ? sheet.text : null,
    name: typeof sheet?.name === "string" ? sheet.name : null,
    final: typeof final === "string" ? final : null,
    positions: positionsOfTrail(trail),
  });
}

// The message for the server, cut to fit.
export function gameMessage(
  record: Record<string, any>,
  { id = 1, limits = GAME_LIMITS }: { id?: number; limits?: any } = {},
) {
  const { positions, ...g } = structuredClone(record);
  if (Array.isArray(g.actions) && g.actions.length > limits.actions) {
    g.actions = g.actions.slice(0, limits.actions);
    if (g.hashes) g.hashes = g.hashes.slice(0, limits.actions);
    (g.dropped ??= []).push("late-actions");
  }
  const msg = { t: "game", id, g };
  const size = () => asciiJson(msg).length;
  const drops: [string, () => any][] = [
    ...(g.final
      ? ([["final", () => (g.final = null)]] as [string, () => any][])
      : []),
    ["hashes", () => (g.hashes = null)],
    ["file", () => (g.file = null)],
    [
      "history",
      () => {
        g.start = "-";
        g.actions = [];
        g.hashes = null;
      },
    ],
  ];
  for (const [name, drop] of drops) {
    if (size() <= limits.bytes) break;
    drop();
    (g.dropped ??= []).push(name);
  }
  // (of a match cut short, or sent without its start, there is nothing to check)
  const cut = ["late-actions", "history"].some((x) => g.dropped?.includes(x));
  let list = cut ? [] : (positions ?? []);
  while (list.length) {
    g.positions = packPositions(g.start, list);
    if (size() <= limits.body) break;
    delete g.positions;
    list = everyOther(list);
  }
  return msg;
}

// POST /api/game with the message's `g`. `credentials` "same-origin" while badges are
// on (socialOn("badges")): a signed-in player's cookie goes with it, and the api counts
// the match toward their badges (backend/api/API.md "Badges"); "omit" otherwise. With the
// cookie goes the player's time zone (src/net/api.ts), which their day of chips runs in.
export async function sendGame({
  url,
  message,
  fetch,
  credentials = "omit",
  forAccount,
  onReward,
  // the tag the api gave the match it kept (`{ ok, tag }`, a signed-in match): for an
  // error report's `gameTag` (src/game/error-game.ts)
  onTag,
  // the id the api gave a game mode's game (its row in `account/games?variant=`)
  onId,
}: {
  url?: any;
  message?: any;
  fetch?: any;
  credentials?: string;
  forAccount?: any;
  onReward?: any;
  onTag?: any;
  onId?: any;
}) {
  const answer = await apiCall<ApiAnswers["POST /game"]>({
    base: url,
    call: "game",
    body: { g: message.g, forAccount },
    credentials,
    ...(fetch ? { fetch } : {}),
  });
  onReward?.(answer.reward);
  if (typeof answer?.tag === "string") onTag?.(answer.tag);
  if (typeof answer?.id === "string") onId?.(answer.id);
  return true;
}

// When a solo match ends: send it once (the trail is marked), in the background.
// Resolves true when the server kept it, false otherwise; never rejects, never throws, so
// a failed send cannot disturb play.
export function recordMatch({
  game,
  mode,
  config = {},
  url,
  send = sendGame,
  now = Date.now,
  // the message, just before it is sent (a solo match keeps it until it is kept:
  // src/game/solo-save.ts "pending")
  onMessage = null,
  forAccount = null,
  // the sign-in cookie with it (sendGame): badges on
  credentials = "omit",
}: {
  game?: any;
  mode?: any;
  config?: any;
  url?: any;
  send?: (...args: any[]) => any;
  now?: (...args: any[]) => any;
  onMessage?: any;
  forAccount?: any;
  credentials?: string;
}) {
  try {
    const trail = game?.trail;
    if (!url || trail?.kind !== "match" || trail.recorded)
      return Promise.resolve(false);
    if (!GAME_MODES.includes(mode)) return Promise.resolve(false);
    trail.recorded = true;
    const record = matchRecord({ game, mode, config, now });
    if (!record) return Promise.resolve(false);
    const message: Record<string, any> = gameMessage(record);
    if (forAccount) message.forAccount = forAccount;
    onMessage?.(message);
    const onTag = (t: string) => {
      if (readTag(t) === t) trail.tag = t;
    };
    return resendGame({ url, message, send, credentials, onTag });
  } catch (err) {
    console.warn("The match was not recorded:", err);
    return Promise.resolve(false);
  }
}

// Send a record's message as it was made (again, from a later load: solo-save.ts).
// Resolves true when the server kept it, false otherwise; never rejects.
export function resendGame({
  url,
  message,
  send = sendGame,
  credentials = "omit",
  onTag = undefined,
  onId = undefined,
}: {
  url?: any;
  message?: any;
  send?: (...args: any[]) => any;
  credentials?: string;
  onTag?: any;
  onId?: any;
}) {
  try {
    if (!url || !message) return Promise.resolve(false);
    return Promise.resolve()
      .then(() =>
        send({
          ...(message.forAccount
            ? {
                url,
                message,
                credentials: "same-origin",
                forAccount: message.forAccount,
              }
            : credentials === "omit"
              ? { url, message }
              : { url, message, credentials }),
          ...(onTag ? { onTag } : {}),
          ...(onId ? { onId } : {}),
        }),
      )
      .then(
        () => true,
        (err) => {
          console.warn("The match was not recorded:", err?.code ?? err);
          return false;
        },
      );
  } catch (err) {
    console.warn("The match was not recorded:", err);
    return Promise.resolve(false);
  }
}
