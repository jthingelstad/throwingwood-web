// What the engine answers, by call (the engine's docs/SESSION.md is the contract). Types
// only: nothing here is in the page. tests/engine/answers.test.mjs plays matches on every
// engine the site carries and holds each answer to these, field by field. A field only
// some answers have, or only some of the carried engines, is `?`. The engine leaves a
// field out where it has nothing to say; it never sends null.
//
// `any` here is on purpose: a game mode's `variant` is the mode's own (src/modes/), and
// the few blocks marked so are handed on whole, never read by the page.

export type Side = "A" | "B";
export type Sides<T> = { A: T; B: T };
export type Spot = { x: number; y: number };
export type Point3 = { x: number; y: number; z: number };
// A piece as a decision about it sees it: flat on the ground, turned by `angle`.
export type Pose = { angle: number; standing: boolean; x: number; y: number };
export type Turn = { qw: number; qx: number; qy: number; qz: number };
// A piece as it is drawn.
export type Item = Point3 &
  Turn & { id: string; kind: string; team?: string; toppled: boolean };
export type Camera = {
  cx: number;
  cy: number;
  f: number;
  fx: number;
  fy: number;
  fz: number;
  // a wide or a side camera says which
  kind?: string;
  lx: number;
  ly: number;
  lz: number;
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
  ux: number;
  uy: number;
  uz: number;
};

type Control = {
  default: number;
  max: number;
  min: number;
  scope: string;
  step: number;
  tick: number;
  unit: string;
  value: number;
};
export type Verdicts = {
  power: string;
  powerV: number;
  release: string;
  releaseV: number;
  side: string;
  sideV: number;
  steady: string;
};
export type Aim = {
  advText?: string;
  advY?: number;
  arc?: Point3[];
  backMax: number;
  controls: {
    arc: Control & { knee: number; set: boolean };
    spin?: Control & {
      baseRad: number;
      firstRad: number;
      launchRad: number;
      radPerTap: number;
    };
    tilt?: Control;
  };
  drill: boolean;
  flag?: string;
  forwardY: number;
  halfWidth: number;
  landing?: boolean;
  lineY: number;
  marker: Spot & {
    blocker?: Point3 & { id: string };
    kind: string;
    on?: string;
    r: number;
    set: boolean;
    shown: boolean;
  };
  mix: number;
  plan: {
    arcSet: boolean;
    back: number;
    dist: number;
    flatBaton?: boolean;
    level: string;
    loft: number;
    powerHi: number;
    powerLo: number;
    release: number;
    releaseHi: number;
    releaseLo: number;
    speed: number;
    spin: number;
    swivel: number;
    tilt: number;
  };
  projectile: string;
  rail: {
    kind?: string;
    n?: number;
    name: string;
    of?: number;
    r1?: string;
    r2?: string;
    rethrow?: boolean;
  };
  restText?: string;
  thrower: Spot & { facing?: number; set: boolean; swivel: number };
  verdicts?: Verdicts;
  watching: boolean;
};
export type Dial = {
  arm: number;
  back: number;
  crank: number;
  crossings?: { band: string; edge: string }[];
  deadDeg: number;
  lastBack?: number;
  lastStop?: number;
  overDeg: number;
  phase: string;
  powerHi?: number;
  powerLo?: number;
  prompt?: string;
  releaseHi?: number;
  releaseLo?: number;
  timedStopMax: number;
  // the touch throw's timing bands (since 4.0)
  timing?: {
    back: number;
    descent: number;
    powerHi: number;
    powerLo: number;
    releaseHi: number;
    releaseLo: number;
    stop: number;
    sweep: number;
  };
};
export type Minimap = {
  advY?: number;
  aim: { x0: number; x1: number; y0: number; y1: number };
  lineY: number;
  pieces: (Spot & {
    id: string;
    kind: string;
    team?: string;
    toppled: boolean;
  })[];
};

// The two ends a kubb may be raised over, and those it may take.
export type RaiseEnd = {
  inBounds: boolean;
  obstructedBy?: string;
  ok: boolean;
  pose: Pose;
  which: number;
  why?: string;
};
export type RaiseChoice = {
  crowded: boolean;
  displaced: boolean;
  pose: Pose;
  which: number;
};
export type Settled = {
  crowded?: boolean;
  displaced?: boolean;
  frame?: string;
  id: string;
  kind: string;
  king?: Pose;
  lying?: Pose;
  others?: { id: string; pose: Pose }[];
  pose?: Pose;
  restZ?: number;
  seat?: Turn;
  side: Side;
  standing?: Pose;
  which?: number;
};
export type Setup = {
  advY?: number;
  batonId?: string;
  forwardY: number;
  kind: string;
  kingInLine?: boolean;
  kingShot: boolean;
  kubb?: string;
  label: string;
  lineY: number;
  n: number;
  of: number;
  projectile: string;
  rethrow: boolean;
  settled?: { list: Settled[]; punished: number; raised: number };
  side: Side;
  targets?: string[];
  thrower: {
    cpu?: boolean;
    id: string;
    key?: string;
    level?: string;
    name: string;
    throw?: any;
  };
  togo?: boolean;
};
// What happens next. `kind` says which of the rest are there: a "throw" has `setup`, a
// "raise" its `kubb`, `ends` and `choices`, a "punish" its `cursor` and `keepOut`, and
// "over" its `winner` and `how`.
export type Need = {
  // the throw to go, thrown blind
  blind?: any;
  // the throw to go with both sides at once: its count, and this client's baton that is out
  together?: { count: number; held?: "A" | "B" | null } | null;
  bounds?: { xMax: number; xMin: number; yMax: number; yMin: number };
  camera?: Camera;
  candidates?: any;
  // the card between turns: what was settled, who throws next
  card?: any;
  choices?: RaiseChoice[];
  cpu?: boolean;
  cursor?: Spot;
  default?: number;
  drill?: boolean;
  ends?: RaiseEnd[];
  file?: { name: string; text: string };
  frame?: string;
  how?: string;
  inFlight?: boolean;
  keepOut?: (Spot & { id: string; kind: string; r: number })[];
  kind: string;
  king?: Pose;
  kubb?: string;
  // a race's lane, whose own need this is
  lane?: string;
  // the last ruling, in words
  last?: { short: string; text: string };
  level?: string;
  local?: boolean;
  lying?: {
    choices: RaiseChoice[];
    default: number;
    ends: RaiseEnd[];
    id: string;
    mode: string;
    pose: Pose;
  }[];
  mode?: string;
  n?: number;
  of?: number;
  others?: { id: string; pose: Pose }[];
  // a mode with sides that throw in turn: who still owes a throw
  owe?: any[];
  players?: { id: string; level?: string; name: string }[];
  pose?: Pose;
  practice?: boolean;
  resignPending?: any;
  set?: string;
  setup?: Setup;
  short?: string;
  side?: Side;
  standing?: Sides<number>;
  surface?: string;
  team?: Side;
  teams?: Sides<string>;
  text?: string;
  throws?: number;
  togo?: any;
  turn?: number;
  variant?: any;
  winner?: {
    hits: number;
    minutes?: number;
    players?: { hits: number; name: string; thrown: number }[];
    thrown: number;
    turns: number;
    winner: Side;
    winnerName: string;
  };
  wind?: any;
};

export type View = {
  aim: Aim;
  camera: Camera;
  dial: Dial;
  inFlight?: boolean;
  items: Item[];
  lane?: string;
  lanes?: any;
  minimap: Minimap;
  need: Need;
  scene: string;
  set: string;
  surface: string;
  view?: Side;
  wide?: string;
};

export type Launch = {
  legal: boolean;
  loft: number;
  noseDown?: number;
  rollLand?: number;
  scatter?: number;
  speed: number;
  spin?: number;
  swivel: number;
  tilt: number;
  tip?: number;
  tumble: number;
  wobble?: number;
};
// An action as the match keeps it and the pitch carries it. What a mode's own action has
// beside `type` is the mode's.
export type Action = { type: string; [key: string]: any };

export type Ruling = {
  code: string;
  n?: number;
  parts: { code: string; n?: number }[];
  short: string;
  text: string;
  winner?: Side;
};
export type ThrowResult = {
  arrival?: { att: number; turn: string };
  back: number;
  distance: number;
  down: number;
  flag?: string;
  hit?: string;
  landX: number;
  landY: number;
  legal: boolean;
  restCm?: number;
  restText?: string;
  restX?: number;
  restY?: number;
  ruling?: Ruling;
  stop: number;
  toppled: string[];
  verdicts?: Verdicts;
};
type FirstTouch = Point3 & { t: number; with: string };
export type Timeline = {
  batonLanding?: { strength: number; surface: string; t: number };
  bursts?: {
    anchor: Point3;
    id: string;
    kind: string;
    second?: {
      anchor: Point3;
      id: string;
      start: number;
      takenBack: boolean;
    };
    start: number;
    sure: boolean;
    takenBack: boolean;
  }[];
  contacts: {
    a: string;
    b: string;
    idA: string;
    idB: string;
    strength: number;
    t: number;
  }[];
  firstContact?: FirstTouch;
  firstHit?: FirstTouch;
  impacts?: any;
  slow?: { from: number; full: number; hit: number; rate: number; to: number };
  touches: { id: string; kind: string; t: number }[];
};
// A throw from release to rest: every body's poses, frame by frame.
export type Recording = {
  bodies: {
    frames: number;
    id: string;
    kind: string;
    poses: number[];
    start: number;
    team?: string;
    thrown: boolean;
    toppleT?: number;
    touchT?: number;
  }[];
  duration: number;
  frameDt: number;
  frames: number;
  input?: string;
  items: Item[];
  landing: Spot & { T: number };
  launch: Launch & Spot;
  marker?: Spot & { r: number };
  poseScale: number;
  projectile: { how: string; id: string; kind: string };
  result: ThrowResult;
  seq: number;
  timeline: Timeline;
};

// What a sliced call has done so far (docs/SESSION.md "Sliced throws").
export type Flight = {
  computed: number;
  done: boolean;
  frames: number;
  kind: string;
  method: string;
  slices: number;
  steps: number;
  totalMs: number;
  units: number;
  worstMs: number;
};
type Sliced = { flight?: Flight; inFlight?: boolean };

export type Frame = Sliced & {
  action?: Action;
  // a race's computers throw in the same frame, with the hash after each
  actions?: Action[];
  aim?: Aim;
  camera?: Camera;
  dial?: Dial;
  event?: string;
  hashes?: string[];
  need?: Need;
  over?: boolean;
  recording?: Recording;
  view?: Side;
  wide?: string;
};
export type Applied = Sliced & {
  need?: Need;
  ok?: boolean;
  recording?: Recording;
  refused?: string;
  view?: Side;
  why?: string;
  wide?: string;
};
export type Rebuilt = Sliced & {
  applied?: number;
  h0ok?: boolean;
  hash?: string;
  ok?: boolean;
  outOfStep?: boolean;
  over?: boolean;
  refused?: string;
  refusedAt?: number;
  snap?: string;
  total?: number;
  verified?: boolean;
  why?: string;
};
export type Shown = {
  burst?: string;
  camera?: Camera;
  computed?: number;
  dial?: Dial;
  done: boolean;
  held?: boolean;
  items?: Item[];
  pending?: boolean;
  projectileIds?: string[];
  provisional?: boolean;
  speed?: number;
  t: number;
  view?: Side;
  wide?: string;
};
type Standing = Sides<{ base: number; field: number }> & { king: boolean };
export type ReplayInfo = {
  cpuChecked: number;
  differs: boolean;
  done: boolean;
  forged: boolean;
  held?: boolean;
  i: number;
  outOfBounds: boolean;
  over: boolean;
  thrown: number;
  throws: number;
  throwsChecked: number;
  total: number;
  turn: number;
};
export type Aimed = { aim: Aim; camera: Camera; view?: Side; wide?: string };
export type Sheet = {
  done: boolean;
  name: string;
  shown: string[];
  text: string;
};

// `{}` where there is nothing to answer: no throw yet, a practice pitch's score sheet.
export type EngineAnswers = {
  aim: Aimed;
  apply: Applied;
  applyFrom: Applied;
  cpuPlay: Sliced & { need?: Need; steps?: any[]; view?: View };
  engineVersion: {
    features: string[];
    match: string;
    name: string;
    snapshotVersion: number;
    version: string;
  };
  frame: Frame;
  frameView: View;
  hash: { bytes: number; hash: string };
  need: Need;
  new: View;
  rebuild: Rebuilt;
  recording: Partial<Recording>;
  replayBack: View & { replay: ReplayInfo };
  replayInfo: ReplayInfo;
  replayLoad: View & { replay: ReplayInfo };
  replayRewind: View & { replay: ReplayInfo };
  replayStep: Sliced & {
    action?: Action;
    need?: Need;
    ok?: boolean;
    recording?: Recording;
    replay?: ReplayInfo;
    // the kubbs standing in each half before the action and after it
    standing?: { before: Standing; after: Standing };
    wide?: string;
  };
  reset: View;
  restore: View;
  setArc: Aimed;
  setControl: Need;
  setStance: Aimed;
  setTarget: Aimed;
  setWide: { camera?: Camera; farPx?: number; kind?: string };
  sheet: Partial<Sheet>;
  showAt: Shown;
  snapshotWithHash: { bytes: number; hash: string; snap: string };
  view: View;
};
