// What the drawing code hands itself. Types only: nothing here is in the page. The camera
// and the pieces are the engine's (src/engine/answers.ts), the canvas a scene is drawn on is
// a CanvasView (src/game/types.ts).
import type { Item } from "../engine/answers.ts";

export type Ctx = CanvasRenderingContext2D;

// The part of the frame the canvas shows, frame px (frameBounds in camera.ts): B.
export type Edges = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

// The colours of the ground a scene stands on (groundOf in palette.ts): G.
export type Ground = Record<string, any>;

// The pitch in the thrower's frame (terrainView in terrain.ts).
export type Terrain = Record<string, any>;

// What drawWorld is given to draw.
export type Scene = {
  items?: Item[];
  pitch?: any;
  pitchFrame?: string;
  set?: string;
  surface?: string;
  time?: number;
  [field: string]: any;
};
