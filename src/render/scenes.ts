// The engine decides where and how a scene plays. The web renders its terrain,
// physical fixtures and piece poses; its drawing has no effect on a throw.
//
// Since engine 0.14 the scenes are the engine's own objects (core/scenes, the
// engine's docs/SESSION.md "Scenes"): it lists them, names them, and decides each
// one's surfaces and kubb set when a client names a scene (`new`, the pitch's
// setOptions). The web draws what the view says (`scene`, `surface`, `set`) and
// builds its options cards from the engine's rows (`pitch.optionRows`). The
// pre-1.8 catalogue (engine 1.11 lists all of it but `minnesota`, which it refuses):
//   day        Park        grass                     the look as it always was
//   beach      Beach       sand                      src/render/beach.ts
//   night      Camping     grass (the glowing set)   src/render/night.ts
//   neon       Techno      grid                      src/render/neon.ts
//   minnesota  Minnesota   snow, the Minnesota set   src/render/minnesota.ts
//   tournament Tournament  grass, the USA set        src/render/tournament.ts
//   bw         Black & White  grass                  src/render/mono.ts
// 1.8 adds Court (the foam mat since 1.10) and Mars. Snow keeps the Minnesota set and winter art.
//
// A scene is data plus a few hooks drawWorld calls (src/render/world.ts; night.ts
// is the first and says what each one does):
//   id                 the engine's id
//   groundOf(surface)  the ground's paint (GROUND's keys, plus the scene's own)
//   setOf(set)         the set it plays with (a set is paint only)
//   light              where the light is: shadows, the faces' tones
//   paint              bare wood, stakes, ink, the king's marks; litOf(item),
//                      a piece's own light (the neon's sides), or none
//   clearing           where the ground ends round the pitch, or none
//   ownRough           true where `beyond` draws the ground right up to the pitch, so
//                      the rough's tones are not painted over it (terrain.ts)
//   sky, rough, beyond, lightGround, lines, scenery, beforePieces, baton,
//   afterPieces        the hooks, in drawing order
//   reflect            a glossy floor's reflections (Techno's grid), or none
//   cone               the Kid line's cones' paint
//   dust, makeFx()     the scene's effects (stardust, rings, puffs, snow)
//   skin               the controls' colours (below), or none for the day's
// drawWorld given no scene, or the day, draws exactly what it always drew
// (tests/render/scene-day.test.mjs pins it).
//
// An id this client does not draw is the day (an engine newer than this page may
// list more), and so is an id the engine does not list. Every surface that draws
// a match (the game, its replay and embed, the art tools)
// draws it through one Stage (below). docs/SCENES.md.
import type { Ctx, Scene } from "./types.ts";
import type { Camera } from "../engine/answers.ts";
import type { CanvasView } from "../game/types.ts";
import { phrase } from "../game/translate.ts";
import { makeCourt } from "./court.ts";
import { makeMars } from "./mars.ts";
import { makeNight } from "./night.ts";
import { makeNeon } from "./neon.ts";
import { makeBeach } from "./beach.ts";
import { makeMinnesota } from "./minnesota.ts";
import { makeTournament } from "./tournament.ts";
import { makeMono } from "./mono.ts";
import { makePark } from "./park.ts";
import { useSkin } from "./palette.ts";
import { drawWorld } from "./world.ts";
import { Stardust } from "./stardust.ts";
import { pieceKeys } from "./piece-keys.ts";

export const DAY = { id: "day" };

const MAKERS: Record<string, any> = {
  beach: makeBeach,
  night: makeNight,
  neon: makeNeon,
  minnesota: makeMinnesota,
  tournament: makeTournament,
  bw: makeMono,
  court: makeCourt,
  mars: makeMars,
  snow: (opts: Record<string, any>) => ({ ...makeMinnesota(opts), id: "snow" }),
};

export function sceneOf(id: string | null | undefined, opts: any = {}) {
  const make = MAKERS[id!];
  return make ? make(opts) : DAY;
}

// The pre-1.8 catalogue (engine 1.11 lists all of it but `minnesota`).
export const SCENES = [
  "beach",
  "night",
  "neon",
  "minnesota",
  "tournament",
  "bw",
];
// A carried engine still lists its own catalogue. Its options never come from this table.
const SWITCHED = new Set<any>(Object.keys(MAKERS));

// The names a player sees come from the engine's rows (pitch.optionRows); this
// table is the same words for the places that have no engine at hand (the address
// switch's checks, the server's tests) and is held to the engine's by a test. The
// stored ids of three are older than their names: day is Park, night Camping, neon
// Techno (the owner, 2026-11-22: "Park camping and techno.").
export const SCENE_NAMES: Record<string, any> = {
  day: "Park",
  beach: "Beach",
  night: "Camping",
  neon: "Techno",
  minnesota: "Minnesota",
  tournament: "Tournament",
  bw: "Black & White",
};

export const sceneName = (id: string | null | undefined) =>
  phrase(
    { court: "Court", mars: "Mars", snow: "Snow" }[id!] ?? SCENE_NAMES[id!],
  );

// A scene id as this client draws it: a known one, else "day".
export const sceneId = (id: string | null | undefined) =>
  SWITCHED.has(id) ? id : "day";

// Does engine constants `k` (src/net/lobby.ts engineConstants) take a scene?
// Engine 0.9 on: `scene` is one of its OPTION_DEFAULTS.
export const takesScene = (k: any) =>
  !!k?.OPTION_DEFAULTS && "scene" in k.OPTION_DEFAULTS;

// The look for a scene id, or null for the day (and any id not known here).
export function lookOf(id: string | null | undefined, opts: any = {}) {
  return SWITCHED.has(id) ? sceneOf(id, opts) : null;
}

// ---------- a piece that spins faster than the frames ----------
//
// Two players said a thrown kubb "looks really weird" (2026-11-22): at SPIN's
// most a kubb leaves the hand at about 69 rad/s, eleven turns a second, 66 degrees a
// frame at 60 frames a second. A kubb's square section looks the same every quarter
// turn, so a turn of more than an eighth a frame is read the wrong way round: it
// seems to stand, jitter or turn back. Its end over end turn looks the same every
// half turn. So Stage.observe measures each piece's turn since the frame before,
// split into the twist about its long axis and the rest (a swing-twist split), and
// gives a piece `spin` (0 to 1: how much of the spin drawing to use) and `from` (its
// pose the frame before); world.ts draws its in-between poses (drawSpin). The physics
// is never touched.
export const spinTune = {
  twistFrom: 30, // degrees a frame about the long axis: the drawing starts to blur
  twistFull: 50, // fully a spin by here (a square section's eighth turn is 45)
  swingFrom: 60, // end over end: a half turn repeats, so twice those
  swingFull: 100,
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// How much of a spin to draw for a piece that turned from pose a to pose b in one
// frame (each { qw, qx, qy, qz }): 0 to 1.
export function spinAmount(
  a: Record<string, any>,
  b: Record<string, any>,
  kind = "kubb",
) {
  const q1 = [a.qw ?? 1, a.qx ?? 0, a.qy ?? 0, a.qz ?? 0];
  const q2 = [b.qw ?? 1, b.qx ?? 0, b.qy ?? 0, b.qz ?? 0];
  // the turn between them in the world: d = q2 * conj(q1)
  const [w1, x1, y1, z1] = [q1[0], -q1[1], -q1[2], -q1[3]];
  const [w2, x2, y2, z2] = q2;
  let dw = w2 * w1 - x2 * x1 - y2 * y1 - z2 * z1;
  let dx = w2 * x1 + x2 * w1 + y2 * z1 - z2 * y1;
  let dy = w2 * y1 - x2 * z1 + y2 * w1 + z2 * x1;
  let dz = w2 * z1 + x2 * y1 - y2 * x1 + z2 * w1;
  if (dw < 0) {
    dw = -dw;
    dx = -dx;
    dy = -dy;
    dz = -dz;
  }
  // the long axis (local z) of the pose after, in the world
  const [qw, qx, qy, qz] = q2;
  const ax = 2 * (qx * qz + qw * qy),
    ay = 2 * (qy * qz - qw * qx),
    az = 1 - 2 * (qx * qx + qy * qy);
  const along = dx * ax + dy * ay + dz * az;
  const twist = (2 * Math.atan2(Math.abs(along), dw) * 180) / Math.PI;
  // the swing: what is left once the twist is taken out (its w is the twist's
  // length, |(dw, along)|)
  const swing =
    (2 * Math.acos(Math.min(1, Math.hypot(dw, along))) * 180) / Math.PI;
  const t = spinTune;
  // a baton is round about its long axis: its twist never shows
  const ut =
    kind === "baton"
      ? 0
      : clamp01((twist - t.twistFrom) / (t.twistFull - t.twistFrom));
  const us = clamp01((swing - t.swingFrom) / (t.swingFull - t.swingFrom));
  return Math.max(ut, us);
}

const reducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

// A sliced throw may not have a finished recording. New engines identify its
// subjects in the shown frame. Older recordings name the two opening throws
// separately; the singular "togo" is a recording label, never a piece.
export function playbackProjectileIds(
  shown: Record<string, any> | null,
  recording: Record<string, any>,
) {
  if (Array.isArray(shown?.projectileIds)) return shown.projectileIds;
  if (recording?.projectiles)
    return [recording.projectiles.A?.id, recording.projectiles.B?.id].filter(
      (id) => id != null,
    );
  return recording?.projectile?.id != null ? [recording.projectile.id] : [];
}

// A match drawn in its scene: the look, its effects (fed by the throw being
// shown) and the controls' skin. One a game or replay.
//   const stage = new Stage({ reduced, skin })  skin: also skin the page
//   stage.use(id)                  the scene to draw ("day", unknown: day)
//   stage.watch(rec)               a throw starts playing
//   stage.observe(items, t)        a shown frame of it, at shown time t
//   stage.tick(dt), stage.clear()  between throws; a skipped one
//   stage.draw(ctx, view, camera, scene, time)   drawWorld in the scene
export class Stage {
  declare reduced: boolean;
  declare skin: boolean;
  declare id: string;
  declare look: any;
  declare fx: any;
  declare poses: any;
  declare spins: any;

  constructor({
    reduced = reducedMotion(),
    skin = false,
  }: { reduced?: boolean; skin?: boolean } = {}) {
    this.reduced = reduced;
    this.skin = skin;
    this.id = "day";
    // the day is Park: drawWorld's bare picture with Park's scenery round it
    // (src/render/park.ts); useLook(null) draws the bare picture alone
    this.look = makePark({ reduced });
    this.fx = null;
  }
  use(id: string | null | undefined) {
    const want = SWITCHED.has(id) ? id : "day";
    if (want === this.id && (want !== "day" || this.look)) return false;
    this.useLook(
      want === "day"
        ? makePark({ reduced: this.reduced })
        : lookOf(want, { reduced: this.reduced }),
    );
    return true;
  }
  useLook(look: Record<string, any> | null) {
    this.look = look && look.id !== "day" ? look : null;
    this.id = !this.look || this.look.id === "park" ? "day" : this.look.id;
    // a scene brings its own effects (makeFx), or the stardust's numbers
    this.fx = this.look?.makeFx
      ? this.look.makeFx()
      : this.look?.dust
        ? new Stardust(this.look.dust)
        : null;
    if (this.skin) skinPage(this.look);
  }
  watch(rec: Record<string, any>) {
    this.fx?.watch(rec);
    this.poses = new Map<any, any>();
    this.spins = null;
  }
  // A shown frame of the throw: the effects, and each piece's spin since the frame
  // before (spinAmount).
  observe(items: Record<string, any>[], t: number) {
    this.fx?.observe(items, t);
    const was = this.poses || new Map();
    const now = new Map<any, any>();
    let spins: any = null;
    const keys = pieceKeys(items);
    (items || []).forEach((it: Record<string, any>, i: number) => {
      const key = keys[i];
      if (!it || it.kind === "stake" || key == null) return;
      const pose = {
        x: it.x,
        y: it.y,
        z: it.z,
        qw: it.qw,
        qx: it.qx,
        qy: it.qy,
        qz: it.qz,
      };
      now.set(key, pose);
      const p = was.get(key);
      if (!p) return;
      const u = spinAmount(p, pose, it.kind);
      if (u > 0) (spins ||= new Map<any, any>()).set(key, { spin: u, from: p });
    });
    this.poses = now;
    this.spins = spins;
  }
  // Between throws: nothing spins.
  tick(dt: number) {
    this.fx?.tick(dt);
    this.spins = null;
  }
  clear() {
    this.fx?.clear();
    this.spins = null;
    this.poses = null;
  }
  // The items with each spinning piece's spin and pose the frame before.
  spun(items: any) {
    if (!this.spins || !items) return items;
    const keys = pieceKeys(items);
    return items.map((it: Record<string, any>, i: number) => {
      const s = keys[i] == null ? null : this.spins.get(keys[i]);
      return s ? { ...it, spin: s.spin, from: s.from } : it;
    });
  }
  // With no look (useLook(null)), exactly drawWorld's picture
  // (tests/render/scene-day.test.mjs); the day is that picture in the Park.
  draw(ctx: Ctx, view: CanvasView, camera: Camera, scene: Scene, time = 0) {
    const items = this.spun(scene.items);
    const sc = items === scene.items ? scene : { ...scene, items };
    if (!this.look) return drawWorld(ctx, view, camera, sc);
    drawWorld(ctx, view, camera, {
      ...sc,
      look: this.look,
      fx: this.fx,
      time,
    });
  }
}

// The address switch: the scene id `?scene=` names ("day" too), or null
// when it names none this client draws. Only the exact lower-case name is
// taken.
export function sceneFromQuery(search: string, rows: any[][] | undefined) {
  const want = new URLSearchParams(search || "").get("scene");
  if (
    rows &&
    !rows.find(([k]) => k === "scene")?.[2].some(([id]: any[]) => id === want)
  )
    return null;
  return want === "day" || SWITCHED.has(want!) ? want : null;
}

// The controls take the scene's skin (look.skin): the canvas HUD's colours
// (palette.ts useSkin) and the page's CSS tokens, set on the root element so
// every token built on another resolves with it. No skin: the day's.
const skinned = new Set<any>();
export function skinPage(
  look: Record<string, any>,
  root: any = globalThis.document?.documentElement,
) {
  const skin = look?.skin || null;
  useSkin(skin);
  if (!root?.style) return;
  for (const k of skinned) root.style.removeProperty(k);
  skinned.clear();
  for (const [k, v] of Object.entries(skin?.css || {})) {
    root.style.setProperty(k, v);
    skinned.add(k);
  }
  if (skin) root.dataset.scene = look.id;
  else delete root.dataset.scene;
}
