// What the match screen's parts hand each other. Types only: nothing here is in the page.
// What the engine answers is in src/engine/answers.ts, what the api answers in
// src/net/api-answers.ts and what the players of a pitch share in src/net/types.ts.

import type { Need, Pose } from "../engine/answers.ts";

// Something whose fields the reader checks for itself.
export type Fields = Record<string, any>;

// The canvas a scene is drawn on and how the world is framed there: what the renderer calls
// its view. The engine's own View is what it answers about the match.
export type CanvasView = {
  dpr?: number;
  fit?: any;
  height: number;
  width: number;
  [field: string]: any;
};

// A rectangle on the screen, CSS px.
export type Box = { height: number; width: number; x: number; y: number };
// The safe area's insets.
export type Insets = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

// Where the match screen's parts stand (layoutFor in layout.ts). A tall screen has `bar`
// and no `rail`, a wide one the other way round; the wide view and the replays leave out
// what they do not show.
export type Layout = {
  H: number;
  W: number;
  bar: Box | null;
  coarse: boolean;
  corner: any;
  dial?: Box;
  emote?: Box;
  header?: any;
  hint?: Box;
  meter: string;
  meterSide: string;
  minimap?: Box;
  phone: boolean;
  pitch: { x0: number; x1: number; y1: number };
  plan?: Box;
  planEdge?: string;
  rail: Box | null;
  railH: number;
  safe: Insets;
  steps?: (Box & { dir: string }) | null;
  tall: boolean;
  track: boolean;
  tray?: any;
};

// A throw's plan: what the plates set before the swing. A control the level or the
// engine does not have is left out.
export type Plan = {
  arcSet?: boolean;
  flatBaton?: boolean;
  level?: string;
  loft?: number;
  release?: number;
  spin?: number;
  tilt?: number;
  [control: string]: any;
};

// The raise as the engine asks for it: which kubb, and how it lies.
export type RaiseNeed = Need & { kubb: string; pose: Pose };

// The swing under way (beginPull and beginDescent in timed.ts), or a ghost's.
export type Stroke = {
  back: number;
  descent?: number;
  guide?: any;
  mode?: string;
  phase: string;
  sweep: number;
  swingAt?: number | null;
  t0: number;
  unit?: number;
  y0?: number;
  [field: string]: any;
};
