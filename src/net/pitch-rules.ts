import type { Sides } from "../engine/answers.ts";
import type { BadgeGroup } from "./api-answers.ts";
import { phrase, wordTable } from "../game/translate.ts";
import { UPDATE_WORDS } from "./update-words.ts";
import { sidesIn } from "./sides.ts";

// Which of two engine versions ("0.3") is newer: > 0 when a is.
export function compareVersions(a: string, b: string) {
  const x = String(a ?? "")
    .split(".")
    .map(Number);
  const y = String(b ?? "")
    .split(".")
    .map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

// The card for a match this browser may not play (docs/MULTIPLAYER.md "Engines"): `mine`,
// this browser's newest; `theirs`, the match's engine, null when it names none (an older
// build). `why` "load": the match's engine is carried but did not load here.
export function versionNotice(
  mine: string,
  theirs: string,
  why: any = null,
  watch = true,
) {
  if (why === "load")
    return {
      title: phrase("Could not load the match"),
      text: phrase(
        "This match did not load in this browser. Reload to try again.",
      ),
      reload: true,
    };
  if (!mine)
    return {
      title: phrase("Reload to play"),
      text: phrase(
        "This pitch needs the newest version of the game. Reload the page to update.",
      ),
      reload: true,
    };
  const newer = theirs != null && compareVersions(theirs, mine) > 0;
  return newer
    ? {
        title: phrase("A newer version"),
        text: phrase(
          "This pitch is playing on a newer version of the game. Reload the page to update.",
        ),
        reload: true,
      }
    : {
        title: phrase("An older version"),
        text: UPDATE_WORDS.olderMatchOn("page", watch),
        reload: false,
      };
}

// START A PITCH: a new pitch, made through the api when it can be (makeRecord)
// names.check's report on a pitch's snapshot: every typed name in it (a name of a typed
// name's shape the game does not make, which the check passes on its shape alone) is a
// name of the match header's players, which the pitch server checked against the
// members' signed cards (PROTOCOL.md "Typed names").
export function typedFromPlayers(
  report: Record<string, any>,
  players: Sides<BadgeGroup[]> | undefined,
) {
  const typed = (report?.names ?? []).filter(
    (x: Record<string, any>) => x.typed === true,
  );
  if (!typed.length) return true;
  const known = new Set(
    sidesIn(players).flatMap((s) =>
      ((players as Record<string, any>)?.[s] ?? []).map(
        (p: Record<string, any>) => p?.name,
      ),
    ),
  );
  return typed.every((x: Record<string, any>) => known.has(x.text));
}

export const START_PITCH = "/p/?make=1";

// The faded pitch's card (3.0; PROTOCOL.md 4d: "This pitch has faded.")
export const FADED_WORDS = wordTable({
  title: "This pitch has faded.",
  text: "No games here for 90 days. Its games are kept, but no new game starts here. Start a pitch of your own.",
});

// POST pitches' body (API.md "What a pitch plays"): who can find it, a name, a point only
// when nearby, a PIN only when given. A pitch is tied to no game: `played` is only what is
// played there first.
export function pitchBody({
  name,
  mode,
  pin = null,
  point = null,
  played = {},
}: {
  name?: any;
  mode?: any;
  pin?: any;
  point?: any;
  played?: Record<string, any>;
}) {
  return {
    any: true,
    name,
    mode,
    ...played,
    ...(mode === "nearby" && point
      ? { point: { lat: point.lat, lon: point.lon } }
      : {}),
    ...(pin ? { pin } : {}),
  };
}

// What the making card says when the api would not make the pitch (src/ui/make-pitch.ts
// shows an error's `code` from FIND_WORDS.placeWords, or its own words)
export function makeError(err: any) {
  const code = err?.code;
  const e: any = new Error("make");
  e.code =
    code === "bad-name" || code === "bad-point" || code === "slow-down"
      ? code
      : code === "signed-out"
        ? "make-signed-out"
        : code === "bad-pin"
          ? "bad-pin"
          : "make-failed";
  // a typed name's refusal keeps the api's why, suggestions and picker (API.md "Typed
  // names"): the card says them under the name
  if (code === "bad-name" && err?.body && typeof err.body === "object")
    e.body = err.body;
  return e;
}
