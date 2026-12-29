// The game on the screen (docs/CLIENT.md): one engine, the canvas, the
// pointer and keys, the HUD, playback, sound and the cards, run by one
// requestAnimationFrame loop in the engine's per-frame pattern (ENGINE.md
// "The frame").
//
// THE MULTIPLAYER SEAM. A Game knows nothing of networks. It is told who may
// act here (the seat), reports every action taken here, and plays actions
// taken elsewhere:
//
//   const game = new Game({ engine, canvas, ui, sound, seat, onAction });
//   seat      { sides: ["A"], cpu: true }  the sides this browser plays, and
//             whether it runs the computer's side (engine.setControl); an
//             optional mayAct(need) overrides the engine's need.local
//   onAction  (action, snapshotText, hash) => void, after every action
//             applied here (a throw, the computer's throw when cpu is true,
//             a raise, a punishment kubb, a resignation)
//   game.applyRemote(action, trust?)  an action taken elsewhere: played back
//                             here (queued while a throw plays back); with
//                             trust { from, ctx } on an engine with applyFrom
//                             (1.5.0) it is checked for its sender and held to
//                             the dial first, and a refusal changes nothing;
//                             with then(answer), a throw computed in slices
//                             (engine 1.7.0) answers { inFlight } and then gets
//                             the answer once it is complete
//   game.showRemoteAim(state) someone else's aim (their aimState())
//   game.adopt(snapshotText)  take a committed snapshot as it is
//   game.aimState()           this browser's aim, to send while aiming
//   game.whoActs(need)        optional { text, mine } for the HUD (a shared
//                             pitch, src/net/pitch.ts)
//   game.trail                what a report replays from (src/net/report.ts):
//                             a match's starting snapshot and every action
//                             applied here since (with the engine's hash
//                             after each), the snapshot before the
//                             last one; practice's options and every throw
//                             and pitch change since it was set out
//
// Solo is only this: the local seat owns team A and runs the computer, B.
// The computer against itself: the seat owns no side and runs the computer,
// and `unattended` is set, so the match goes on in a hidden tab too.
import type {
  Action,
  Camera,
  Dial,
  Need,
  Side,
  View,
} from "../engine/answers.ts";
import type { RaiseNeed, Stroke } from "./types.ts";
import { decimal, phrase, sentence } from "./translate.ts";
import { TogoCount, type TogoClock } from "./togo-count.ts";
import { language } from "./language.ts";
import { atMark, handCue, correction, handLine, say } from "./hand.ts";
import { kingMoment } from "./king-moment.ts";
import { COVERED_MS } from "../engine/index.ts";
import { keyIs, keysFor } from "./inputs.ts";
import { GameLoop } from "./game-loop.ts";
import { sideNamesOf, botName } from "../ui/bot-words.ts";
import { soloSides } from "./end-sides.ts";
import { profileName, profileKing, profileSignedIn } from "./profile.ts";
import { stampOn } from "./clock.ts";
import {
  drawMinimap,
  drawBurst,
  burstLength,
  dialGeometry,
  hitTest,
  trackHit,
  linearGeometry,
  linearTune,
  projectView,
  project,
} from "./draw.ts";
import {
  drawThrowHud,
  drawThrowGhost,
  ghostAt,
  hudTune,
} from "../render/throw-hud.ts";
import { groundUnder, terrainView } from "../render/terrain.ts";
import { playbackProjectileIds, Stage } from "../render/scenes.ts";
import {
  Neighbours,
  neighboursWanted,
  NEIGHBOUR_SCENES,
  pitchFrameOf,
  tune as neighboursTune,
} from "./neighbours.ts";
import { flagFor, togoWords } from "./rulings.ts";
import { viewFit } from "../render/camera.ts";
import { visibleWoodAt } from "../render/world.ts";
import { FreeCamera } from "./free-camera.ts";
import {
  blendCams,
  phoneScreen,
  pitchCamera,
  planSwing,
  smooth as easeSwing,
  standsInFor,
  tune as pitchTune,
} from "./pitch-view.ts";
import {
  timedArm,
  timedLate,
  timedRearmed,
  timedLateWhy,
  timedOff,
  timedPrompt,
  timedRelease,
  timedSamples,
  timedWords,
  beginDescent,
  descentFor,
  powerTap,
  sweepFor,
} from "./timed.ts";

import {
  layoutFor,
  linearFirst,
  inLinearZone,
  worldFit,
  boardFit,
  panFor,
  isTall,
  stillFit,
  verdictBox,
  cornerRow,
  railFit,
  roomW,
  skipPlace,
  wideBox,
  tune as layoutTune,
} from "./layout.ts";
import {
  settleItems,
  raiseCamera,
  punishCamera,
  poseItem,
  punishNearY,
} from "./scenes.ts";
import {
  raiseGeometry,
  onKubb,
  dragOf,
  allowedEnd,
  tiltItem,
  pickEnd,
  numberedEndAt,
  tune as raiseTune,
} from "./raise-touch.ts";
import { ModeHost } from "./mode-host.ts";
import { LANE } from "../net/sides.ts";
import { drawHandle, modePlace, onLine } from "./placement.ts";
import { Hud } from "./hud.ts";
import { FONT, TEAM } from "../render/palette.ts";
import {
  controlOf,
  releaseAt,
  sideStepAt,
  sideStepOf,
  valueAt,
} from "./plan-sliders.ts";
import { standSpan, groundAt } from "./stand-pad.ts";
import { learning } from "./hand-learning.ts";
import { prefs } from "./prefs.ts";
import { loadTargets, nearerTaps, widerBands } from "./hand-targets.ts";
import { drawThrowHand, handBox, handTune } from "../render/throw-hand.ts";
import { pacing } from "./pacing.ts";
import { loadName, saveName } from "./player-name.ts";
import { namesOf } from "./names.ts";
import {
  loadThrowLevel,
  loadThrow,
  loadHand,
  saveThrow,
  THROW_DEFAULT,
} from "./throw-level.ts";
import { NudgeTrigger } from "./nudge.ts";
import { withKing } from "./coach.ts";
import { holdEnd } from "./held-end.ts";
import { cuesOf } from "./sound.ts";
import { aimScale, aimAxes, lensPlace } from "./precision.ts";
import { drawAimLens } from "../render/aim-lens.ts";
import { targetRing, onRing, zoneNarrows } from "./target-ring.ts";
import {
  gainFor,
  panFor as neighbourPan,
  rateFor,
  tune as neighbourSoundTune,
} from "./neighbour-sound.ts";
import {
  actionClip,
  settledClips,
  liftPace,
  raiseNeedFor,
  tune as liftTune,
} from "./lift.ts";
import {
  newAutoRaise,
  setGame,
  restOfTurn,
  refused,
  reset as resetAutoRaise,
  step as stepAutoRaise,
} from "./auto-raise.ts";
import { crumb } from "../net/crumbs.ts";

// How long a race's own sliced throw may take to be computed after its release before it
// is finished whole and sent (Game.tick), on a shared pitch that has not had it yet: the
// pitch stamps a throw against its `t`. At Home nobody waits for it, and it never is.
export const RACE_SEND_MS = 250;
// ms of a race run on at a time once its player is done (raceRush), worked out in slices
// behind the end card: a throw or two, recorded together in the frame that ends them
export const RACE_RUSH_MS = 1000;
// What a race gives its thrower's throw each frame: half the frame, at most this many ms.
// The engine's usual slice (4 ms) is a quarter of a 60 Hz frame; on a slow phone's long
// frames it would leave a flight waiting for its throw. The rush has twice as much: only a
// still pitch and the end card are on the screen.
export const RACE_JOB_MS = 25;

// The Kid line to draw from an aim view (engine 0.15's `kidY`), or null. It is on the
// thrower's side of the middle, within 4 m of their line (`lineY`). Engine 0.15.0's wide
// view turned `lineY` for Team B but not `kidY`; 0.15.1 turns both, so the far side's
// line is drawn too. The guard stays: a kidY that is not near its line is not drawn
// rather than drawn on the wrong end (JS never turns it).
// The far baseline's frame y in an aim camera (the thrower's view frame: y = 8), held
// to a sane range; null without one (layout.ts worldFit's own anchor then).
export function farFrameOf(camera: Camera) {
  if (!camera) return null;
  const p = project(camera, 0, 8, 0);
  if (!p || !Number.isFinite(p[1])) return null;
  return p[1];
}

export function kidLineOf(aim: Record<string, any> | null) {
  const k = aim?.kidY;
  if (k == null) return null;
  return Math.abs(k - (aim!.lineY ?? 0)) <= 4 ? k : null;
}

// A race's playback rate at its time: real speed until a beat after the baton's first
// touch (the recording's firstContact), the settle fast after it (Game.racePace).
export function racePlayRate(p: Record<string, any>) {
  const touch = p?.rec?.timeline?.firstContact?.t;
  if (p?.pending || !Number.isFinite(touch)) return 1;
  return p.t >= touch + tune.raceBeat ? tune.raceSettle : 1;
}

export const tune = {
  // s: the other side's throw waits up to this long, its pitch still, for its recording,
  // so a watch camera (engine 1.13.2) is not cut to after a frame of the end camera
  watchWait: 0.3,
  maxDt: 1 / 20, // s: a longer frame (a hitch, a background tab) is cut to this
  holdAfter: pacing.restAfterThrow, // s the pitch rests after a throw (src/game/pacing.ts)
  // a race (racePace): how fast the wood settles once the baton has touched down, and
  // how long after that touch it starts to
  raceSettle: pacing.raceSettle,
  raceBeat: pacing.raceBeat,
  raiseZoom: 1.8, // a tall canvas's raise scene, over the whole frame across
  grabTouch: 56, // px round the target circle a finger grabs it
  grabMouse: 30,
  tapSlop: 10, // px a press may move and still be a tap
  // a finger's aim drag moves the circle this much of its own travel (finger
  // 2 : circle 1, the iPhone's; a tester, 2026-11-19: aiming is "very touchy
  // and hard to place")
  touchAim: 0.5,
  // s the side view stays out after a plan slider is let go, so the player
  // sees what the change did without a second button
  slidePeek: 0.5,
  variantCpu: 0.9, // s the computer takes over a mode's own question
  // The linear meter's throw zone (Jamie, 2026-11-19: "if you can have the
  // control and the touch be slightly distant from each other"): a drag
  // that starts this far down the canvas or lower drives the knob as a grab
  // of the knob does, so the finger works away from the meter it watches.
  // Targets are always in the far half of the pitch: on a phone held
  // upright the centre line is at 0.54 of the height (0.59 in the browser
  // with its bars showing), so below 0.6 is the near half, where there is
  // nothing to aim at. On a wide canvas the view is all far half (the
  // centre line is below the bottom edge), so field kubbs may lie in the
  // zone there; only a drag throws, and a tap still aims, so nothing is lost.
  zoneFrom: 0.6,
  panEase: 5, // 1/s: how quickly a tall view pans after the circle
  remoteAimFresh: 1.5, // s a remote aim stays shown without news
  // s a result flag and its verdict chips stay up after the throw comes to rest
  // (6 until web 0.17.0; the owner, 2026-11-22: "the display stays on the screen for
  // a while keeping the player from being able to aim at times"): long enough to read
  // the flag and four chips, about 2.7 s of the next aim after the pitch's 0.8 s rest.
  // The first aim input takes it away at once (Game.aimInput).
  flagFor: 3.5,
  keyMove: 1, // the move and walk axes from keys
  standPeek: 1, // s STAND's caption stays up after it is let go
  hiddenEvery: 1, // s between steps of an unattended game in a hidden tab
  hiddenCatchUp: 90, // s of missed time one such step makes up, at most
  wideMinPx: 6, // CSS px: the wide view only where its smallest base kubb is this tall
  // a watcher's (Game.observing): lower, because the free camera can come closer
  // (a phone held upright gets the wide view and its free camera; docs/OBSERVER.md)
  observeMinPx: 2,
  wideBurst: 0.16, // the wide view's bursts, of the window's short side (else 0.3)
};

const ZERO = { dx: 0, dy: 0 };

// Whether an engine plays the computer's turn at once (engine 1.4's `cpuPlay`): the
// computer's skip and a resignation against it that takes at once.
const cpuPlays = (engine: any) => {
  const [maj, min] = String(engine?.version ?? "")
    .split(".")
    .map(Number);
  return maj > 1 || (maj === 1 && min >= 4);
};

// The raise view's camera: engine 1.4's own (`need.camera`, the whole group from the
// raiser's end), else the close-up drawn round the kubb (scenes.ts raiseCamera).
const raiseCam = (n: any) => n?.camera ?? raiseCamera(n);

// The throw to go while this browser has no baton of its own to throw (engine 1.4):
// whose it waits for, and nothing of a baton already thrown.
// An action queued behind a playback with what its checked apply needs (applyRemote).
class Queued {
  declare a: any;
  declare trust: any;

  constructor(a: Record<string, any>, trust: any) {
    this.a = a;
    this.trust = trust;
  }
}

// A blind baton's salt: 16 bytes from the platform's secure source, as 32 lowercase
// hex characters (the engine makes none: docs/SESSION.md "The blind throw to go").
export function randomSalt() {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function togoWaiting(n: Record<string, any>, left: string[] = n.owe || []) {
  const owe = left.map((s: string) => n.teams?.[s] || sentence`Team ${s}`);
  return {
    text: owe.length
      ? sentence`WAITING FOR ${owe.join(phrase(" AND ")).toUpperCase()}`
      : "",
    mine: false,
  };
}

// The watch cameras a player may choose (engine 1.13.2, setView's `watch`).
const WATCH_MODES = ["tv", "near", "side", "target"];

export class Game {
  declare engine: any;
  declare nbOpts: any;
  declare nb: Neighbours | null;
  declare nbFailed: boolean;
  declare nbSeed: any;
  declare lastThrower: any;
  declare stage: Stage;
  declare pinnedLook: boolean;
  declare shownScene: any;
  declare canvas: any;
  declare ctx: any;
  declare ui: any;
  declare sound: any;
  declare togo: TogoCount; // the count of a throw to go both sides make at once
  declare togoClock: (() => TogoClock | null) | null; // a pitch's (src/net/pitch.ts)
  declare sendTogo: ((a: Action) => boolean) | null; // the same
  declare seat: any;
  declare onAction: any;
  declare modeHost: any;
  declare cards: any;
  declare mode: string | null;
  declare header: any;
  declare phase: string;
  declare need: any;
  declare viewData: any;
  declare out: any;
  declare items: any;
  declare queue: any;
  declare modal: number;
  declare keys: Set<any>;
  declare planHeld: boolean;
  declare planOpen: boolean;
  declare slide: any;
  declare slidePeekUntil: number;
  declare slideLast: any;
  declare standDrag: any;
  declare standPeekUntil: number;
  declare touchSamples: any;
  declare ptr: any;
  declare remote: any;
  declare result: any;
  declare shownCards: Set<any>;
  declare listeners: any;
  declare panX: number;
  declare level: any;
  declare hand4: boolean;
  declare handLook: boolean;
  declare standardOnly: boolean;
  declare throwLevel: any;
  declare throwWatch: Set<any>;
  declare fastCpu: boolean;
  declare cpuSpeed: any;
  declare _localSide: any;
  declare sideKey: string | null;
  declare raiseKubb: any;
  declare names: any;
  declare playerName: any;
  declare nameWatch: Set<any>;
  declare timedLast: any;
  declare timedSwing: any;
  declare timedHidden: boolean;
  declare timedVisible: boolean;
  declare timedAlpha: number;
  declare meterSide: string;
  declare coarse: boolean;
  declare throwHand: boolean;
  declare handTargets: any;
  declare nudge: NudgeTrigger;
  declare nudgeEnd: boolean;
  declare nudgeFreeze: any;
  declare nudgeShown: any;
  declare reducedMotion: any;
  declare raiseFromThrower: boolean;
  declare raiseSel: number | null;
  declare raiseDrag: any;
  declare raiseHint: any;
  declare autoRaise: any;
  declare liftState: any;
  declare liftSkip: boolean;
  declare backlog: any;
  declare resignNext: any;
  declare resignNow: boolean;
  declare punishAt: any;
  declare quiet: boolean;
  declare covered: boolean;
  declare loop: GameLoop;
  declare zen: any;
  declare zenPause: any;
  declare zenLast: any;
  declare unattended: boolean;
  declare scenery: boolean;
  declare W: number;
  declare H: number;
  declare dpr: number;
  declare onNeed: any;
  declare seatForNeed: any;
  declare whoActs: any;
  declare replayed: boolean;
  declare sideFace: any;
  declare trail: any;
  declare wideWanted: boolean;
  declare wide: any;
  declare engineWide: boolean;
  declare onWide: any;
  declare observing: any;
  declare wideCam: any;
  declare freeCam: FreeCamera;
  declare pitchView: boolean | null;
  declare phone: boolean;
  declare pitchCam: any;
  declare watchMode: any;
  declare planCam: any;
  declare planMix: number;
  declare timeScale: number;
  declare frozen: boolean;
  declare noCards: boolean;
  declare driver: any;
  declare remoteFeed: any;
  declare throwLocked: any;
  declare onRelease: any;
  declare hud: Hud;
  declare matchRaising: string;
  declare raceSlicedActs: any;
  declare raceRushJob: boolean;
  declare onReleased: any;
  declare variantCpuFor: any;
  declare L: any;
  declare play: any;
  declare fit: any;
  declare punishCheck: any;
  declare blindKept: Map<any, any>;
  declare onBlindKept: any;
  declare onTracked: any;
  declare startOf: any;
  declare lesson: any;
  declare comparison: any;
  declare afterPlay: any;
  declare raiseMemo: any;
  declare backlogOf: any;
  declare pitch: any;
  declare farFrameY: number | null;
  declare cardWait: boolean;
  declare onError: any;
  declare resigning: boolean;
  declare raceSince: any;
  declare updateLesson: any;
  declare racePausedAt: number | null;
  declare pendingHand: any;
  declare padAim: any;
  declare padStand: any;
  declare sendRace: any;
  declare _sides: any;
  declare lineupFor: any;
  declare lineupSides: any;
  declare railH: any;
  declare lens: any;
  declare ownKnockAt: number;
  declare raceGo: number | null;
  declare raceAway: boolean;
  declare raceCovered: boolean;
  declare raceRushing: boolean;
  declare raceCountdown: any;
  declare raceLanes: any;
  declare raceFrame: string;
  declare lastLine: any;
  declare lessonDone: any;
  declare handSize: number;
  declare meterShown: any;
  declare handAt: number;
  declare gripLayer: any;
  declare fumbles: number;
  declare advShown: boolean;
  declare roomKey: string;
  declare weatherWind: any;
  declare nbDrawn: any;
  declare throwBands: any;

  constructor({
    engine,
    hand4 = false,
    standardOnly = false,
    canvas,
    ui,
    sound = null,
    seat = { sides: ["A"], cpu: true },
    onAction = null,
    cards = null,
    look = null,
    neighbours = null,
  }: {
    engine?: any;
    hand4?: boolean;
    standardOnly?: boolean;
    canvas?: any;
    ui?: any;
    sound?: any;
    seat?: any;
    onAction?: any;
    cards?: any;
    look?: any;
    neighbours?: any;
  }) {
    this.engine = engine;
    // The Tournament's live neighbours (src/game/neighbours.ts): { workerUrl, luaUrl,
    // wasmUrl } where the page can run them, else null (the still pitches). `nb` is
    // the field while one is live, `nbSeed` the match's seed it is opened with (null:
    // read it again), `lastThrower` the side of the last throw set up (the frame the
    // pitch stands in between throws: pitchFrame).
    this.nbOpts =
      neighbours?.workerUrl && typeof Worker === "function" ? neighbours : null;
    this.nb = null;
    this.nbFailed = false;
    this.nbSeed = null;
    this.lastThrower = "A";
    // the scenes draw where pieces strike the ground (src/render/impacts.ts)
    engine?.setImpacts?.(true);
    // the match's scene (src/render/scenes.ts), from its view's `scene`;
    // a scene being picked (showScene) or a look given here (useLook) is
    // kept over it
    this.stage = new Stage({ skin: true });
    this.pinnedLook = false;
    this.shownScene = null;
    if (look) this.useLook(look);
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ui = ui;
    this.sound = sound;
    this.seat = seat;
    this.onAction = onAction;
    this.modeHost = null; // a game mode's parts (useMode), null in Kubb
    this.togo = new TogoCount(this);
    this.cards = cards; // the card host (src/ui/cards.ts), set by main
    this.mode = null; // "practice" | "match"
    // what the page's corner row holds (layout.ts cornerRow):
    // "practice" (its tray), "watch" (the view tray) or null; main sets it
    this.header = null;
    this.phase = "idle"; // aim | play | raise | punish | over | idle
    this.need = null;
    this.viewData = null;
    this.out = null;
    this.items = [];
    this.queue = [];
    this.modal = 0; // cards and overlays open: no input, no engine time
    this.keys = new Set<any>();
    // the engine's plan view, which the screen calls the side view: held
    // (Shift), shown while ARC's plate is open (the tray, src/game/tray.ts;
    // SIDE VIEW is no longer a button), or while a plan slider is dragged and
    // `tune.slidePeek` after (`slidePeekUntil`)
    this.planHeld = false;
    this.planOpen = false;
    this.slide = null; // a plan slider held: { what, f, dirty }
    this.slidePeekUntil = 0;
    this.slideLast = null; // the last slider held: its caption shows through the peek
    // STAND held (src/game/stand-pad.ts): { span, fx, fy, dirty }; its
    // caption stays up `tune.standPeek` after it is let go
    this.standDrag = null;
    this.standPeekUntil = 0;
    // the timed throw's tap, as touch samples for the next engine frame (timedTap)
    this.touchSamples = [];
    this.ptr = null; // the pointer that is pressed: { id, kind, x, y, ... }
    this.remote = null;
    this.result = null; // the last throw's flag, verdicts, rest text
    this.shownCards = new Set<any>();
    this.listeners = [];
    this.panX = 200;
    // the device's stored throw level (src/game/throw-level.ts): no longer picked
    // (from engine 0.13 a person throws on one meter whatever level is named), but
    // still passed and kept, so a match on a carried 0.9 engine, a shared pitch's
    // presence and older records see the value they always had
    this.level = loadThrowLevel(prefs);
    // The device's default for practice and new games. A match keeps its own
    // selection for each player (activeThrowLevel).
    this.hand4 = hand4;
    // A 4.0 page draws the hand in every game (Jamie, 2026-12-26: "make sure the new
    // throwing hand visual is used always"): one kept from 3.x, or shared with a 3.x
    // player, still times its throw as its own engine does (`hand4` false).
    this.handLook = hand4;
    this.standardOnly = standardOnly;
    this.throwLevel = standardOnly
      ? THROW_DEFAULT
      : hand4
        ? loadHand(prefs)
        : loadThrow(prefs);
    this.throwWatch = new Set<any>();
    // the computer's turn against the computer (startSolo sets `fastCpu`): watched at
    // 1x, 2x or 4x (`cpuSpeed`, kept on the device), or skipped to the person's next
    // throw (skipCpu, the engine's cpuPlay)
    this.fastCpu = false;
    this.cpuSpeed = [1, 2, 4].includes(prefs.get("cpuSpeed", 1))
      ? prefs.get("cpuSpeed", 1)
      : 1;
    // the view from one side (engine 1.4 `setView`): the side this browser plays in a
    // match (`localSide`, set by main and the pitch), whoever throws; the other side's
    // throws come from the end camera. Off in practice, for a watcher and in the wide
    // view (which wins). `sideKey` is what the engine was last told.
    this._localSide = null;
    this.sideKey = null;
    // the raise screen's kubb (engine 1.4: any of the lying kubbs, in any order): the
    // id picked, or null for the engine's first (raiseNeed)
    this.raiseKubb = null;
    // the player's name, this device's too (src/game/player-name.ts): a generated
    // name, rolled on the first run (the engine's names.*, src/game/names.ts); the
    // solo card, the lobby and MENU hear a change through onPlayerName
    this.names = namesOf(this.engine);
    this.playerName = loadName(prefs, this.names);
    this.nameWatch = new Set<any>();
    // The one throw (the owner, 2026-12-04: "a single throwing mechanism (no more
    // clock, linear)... and have one display"): the timed release (src/game/timed.ts),
    // since 2026-12-14 the timed backswing: THROW starts the ring down, a tap in the
    // stripes is the power, a tap on the solid mark the release, on one bar
    // (the linear meter's, render/linear.ts; the clock where a screen has no room for
    // it, layout.ts). Clock, Linear and Direct are gone: a kept `meter` pref is not read.
    this.timedLast = null;
    this.timedSwing = null; // a stroke descending or sweeping, waiting for its tap
    // On touch the bar is hidden while aiming (the owner: "On touch I'd like the
    // throwing controls to not be on screen all the time"): the THROW button (the
    // hint, hud.ts) brings it up at its home, and it goes once the throw is away
    // (timedVisible). With a mouse or keys it stays at its home spot. Set below, from
    // the pointer.
    this.timedHidden = false;
    this.timedVisible = false;
    this.timedAlpha = 1;
    // the throw from the keyboard: Space (or Enter) pressed three times, THROW, POWER
    // and RELEASE. One key (Settings) is gone since web 3.1.2 (every throw is three
    // presses now); a stored `oneKey` pref is not read.
    // and the screen edge it sits at (MENU, Side), for either hand
    this.meterSide =
      prefs.get("meterSide", "right") === "left" ? "left" : "right";
    // a touchscreen: the clock on a tall canvas leaves room round its rim
    // for a finger (layout.ts track)
    this.coarse =
      typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches;
    this.timedHidden = this.coarse;
    // 4.x always uses the hand. Only the older client reads the trial switch.
    this.throwHand = this.handLook || prefs.get("throwShow", null) === "hand";
    // its marks' size, in practice only (hand-targets.ts)
    this.handTargets = loadTargets(prefs);
    // the throw's nudge (src/game/nudge.ts): a ghost throw on the meter for
    // a player who is stuck; `nudgeEnd`: a press on the meter has ended and
    // the next engine frame says whether it threw; `nudgeFreeze`: a fixed
    // time on its timeline (tests only, through window.__kubb)
    this.nudge = new NudgeTrigger({ throws: prefs.get("throwsMade", 0) });
    this.nudgeEnd = false;
    this.nudgeFreeze = null;
    this.nudgeShown = null;
    this.reducedMotion =
      typeof matchMedia === "function"
        ? matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    // reduced motion turned on or off: the watch camera follows (applySideView)
    this.reducedMotion?.addEventListener?.("change", () => {
      if (this.engine) this.applySideView();
    });
    this.raiseFromThrower = false;
    this.raiseSel = null;
    // the raise screen's touch (src/game/raise-touch.ts): `raiseDrag` the kubb being
    // tipped up, { i, t }; `raiseHint` the allowed end lit after a tap on a refused one
    this.raiseDrag = null;
    this.raiseHint = null;
    this.autoRaise = newAutoRaise(); // src/game/auto-raise.ts
    // a raise being watched (src/game/lift.ts): { clips, k, t, lead, beat, then }
    // while the phase is "lift"; liftSkip: the player skipped it, so the rest of this
    // turn's automatic raises stand at once
    this.liftState = null;
    this.liftSkip = false;
    // () => number: actions a shared pitch holds behind a watched raise (src/net/pitch.ts)
    this.backlog = null;
    this.resignNext = null; // the side that resigned while others' actions waited here
    this.punishAt = null;
    this.quiet = false; // stepping without drawing
    this.covered = false; // a page stands over the pitch (pitch-checked.ts coverRebuild)
    this.loop = new GameLoop(this, tune);
    this.zen = null; // a calm pace for watching (main's watchTune.zen), or null
    this.zenPause = 0; // s still to wait before the computer's next throw
    this.zenLast = null;
    this.unattended = false; // nobody plays here: keep going while hidden
    // the pitch alone, as scenery (the game's home, main.js bootHome): no minimap and
    // no meter on the canvas; the page hides the HUD
    this.scenery = false;
    this.W = 0;
    this.H = 0;
    this.dpr = 1;
    this.onNeed = null; // (need) => void: main shows the winner card etc.
    this.seatForNeed = null; // (need) => seat | null: a shared pitch's seat, when a need changes it
    this.whoActs = null; // (need) => { text, mine } | null: a shared pitch's HUD line
    this.replayed = false; // a replay is on it (src/replay/player.ts)
    this.sideFace = null; // ("A" | "B") => face | null: a shared pitch's one player on a side
    this.trail = null; // see the seam above; reset by newPractice, newMatch, adopt
    // The wide view (docs/CLIENT.md "The wide view"): wanted (watching the
    // computer, by the viewer's choice), and shown when the window is big
    // enough for it: { kind, key } while the engine hands out its camera.
    this.wideWanted = false;
    this.wide = null;
    this.engineWide = false; // the engine hands out the wide camera
    this.onWide = null; // () => void: main's control follows what is shown
    // A watcher's free camera (docs/OBSERVER.md): `observing` is set by whoever runs a
    // watched match (watching the computer, a watcher on a shared pitch, a replay);
    // while it is on and the wide view shows, the canvas's pointers, the wheel and the
    // camera keys move the view, and the pitch is drawn through freeCam.camera().
    this.observing = false;
    this.wideCam = null; // the engine's wide camera, the free camera's lens
    this.freeCam = new FreeCamera({ reduced: this.reducedMotion });
    // The whole pitch in the thrower's view (pitch-view.ts; the default since web 1.39.0,
    // ?view=off for the engine's aim camera): the thrower's own aim and throws drawn
    // through the page's camera, not the engine's. On a phone the default is the
    // engine's aim camera, as the iPhone app shows (web 1.41.2, QA 2026-12-04: on an
    // iPhone in Safari the whole pitch drew the far kubbs a few px tall); ?view=pitch
    // asks for the whole pitch there too (`phoneScreen`).
    const view = prefs.get("view", null);
    // ("pitch", the trial's own value from before 1.39.0, is the default: only an asked
    // ?view=pitch, kept as "whole", holds the whole pitch on a phone)
    this.pitchView = view === "off" ? false : view === "whole" ? true : null;
    this.phone = phoneScreen();
    this.pitchCam = {};
    // Watching the other side throw (engine 1.13.2's watch cameras, setView's `watch`;
    // since web 1.34.0 the director, "tv", by default: the owner, 2026-12-04, "TV is
    // great!"). ?cam=near|side|target holds one angle; ?cam=off (the pref "off") keeps the
    // end camera, as reduced motion does.
    const cam = prefs.get("cam", null) ?? "tv";
    this.watchMode = WATCH_MODES.includes(cam) ? cam : null;
    this.planCam = {}; // the pitch camera swung toward the side view
    this.planMix = 0; // how far (0..1, before its ease)
    // A replay (src/replay/player.ts) drives the Game from outside: the time it
    // runs at, frozen while paused, no engine cards, and its own step each tick.
    this.timeScale = 1;
    this.frozen = false;
    this.noCards = false;
    this.driver = null; // (dt) => void, after each tick with the replay's dt
    // A shared pitch (src/net/pitch.ts): someone else's aim to draw, asked each frame of
    // their throw (null: nothing new), and this browser's aim just before its throw went.
    this.remoteFeed = null; // () => aimState | null
    // () => why this device's throw cannot change now, or null: a pitch's, while this
    // browser plays a match there (src/net/pitch.ts throwLock)
    this.throwLocked = null;
    this.onRelease = null; // (aimState | null) => void, before onAction

    this.hud = new Hud(ui, {
      slide: (what: string, f: number, phase: any) =>
        this.planSlide(what, f, phase),
      step: (what: string, s: number, fine: any) =>
        this.planStep(what, s, fine),
      skip: () => this.skip(),
      speed: () => this.stepCpuSpeed(),
      skipCpu: () => this.skipCpu(),
      cpuTurn: () => this.cpuTurn(),
      cpuSpeedNow: () => this.cpuSpeed,
      stand: (fx: number, fy: number, phase: any) =>
        this.standAt(fx, fy, phase),
      standKey: (dx: number, dy: any) => this.standStep(dx, dy),
      open: (key: any) => this.plateOpened(key),
      railHeight: (h: any) => this.setRailH(h),
      // the THROW button (the hint): THROW, then POWER and RELEASE (throwButton)
      throwPress: (t: any) => this.throwButton(t),
      // a Backyard side of several by its players' names (src/ui/bot-words.ts)
      sideNames: () => this.sideNames(),
      // the score strip's sides (the new look): yours at the left
      mySide: () => this.mySide(),
      sideLook: (X: any) => this.sideLook(X),
    });
    this.bindInput();
    this.resize();
  }

  // ---------- starting ----------

  newPractice(opts: any = {}) {
    this.mode = "practice";
    this.nbSeed = null;
    const t = { level: this.level, throw: this.throwLevel };
    const v = this.engine.newPractice({ ...t, ...opts });
    this.engine.setLevel(this.level);
    this.trail = {
      kind: "practice",
      opts: { ...t, drill: false, ...opts },
      ops: [],
    };
    this.applySideView();
    this.enter(this.engine.view() || v);
  }

  newMatch(opts: Record<string, any>) {
    this.mode = "match";
    this.nbSeed = null;
    this.forgetBlind();
    // MENU's Raising row is shown for a match that raises by hand (src/ui/menu.ts)
    this.matchRaising = opts?.raising === "auto" ? "auto" : "hand";
    this.raceSlicedActs = null; // (a sliced throw's job went with the session)
    this.raceRushJob = false;
    this.engine.newMatch(opts);
    this.engine.setControl(this.seat);
    this.raceStart();
    this.applySideView();
    this.startTrail();
    this.shownCards.clear();
    this.result = null;
    resetAutoRaise(this.autoRaise);
    this.enter(this.engine.view());
  }

  // Play in a game mode (docs/MODES.md): its module's place, parts and moments over this
  // game, until useMode(null). Called before the match is made or adopted.
  useMode(mod: any, opts: any = {}) {
    this.modeHost?.destroy();
    this.modeHost = mod
      ? new ModeHost(this, mod, { root: this.ui, ...opts })
      : null;
  }

  // A mode's moment is over: what waited for it goes on, the actions that came in here
  // and a shared pitch's (onReleased, src/net/pitch.ts).
  modeReleased() {
    while (
      this.queue.length &&
      this.phase !== "play" &&
      this.phase !== "lift" &&
      !this.modeHost?.holding
    )
      this.applyRemote(this.queue.shift());
    this.onReleased?.();
  }

  // The mode's own action, logged, hashed and sent like a throw. { ok, why? }.
  actVariant(action: Record<string, any>) {
    const at = this.stamp();
    return this.applyOwn({ ...action, type: "variant", ...(at ? { at } : {}) });
  }

  // A mode's question the computer answers (engine 4.0): the frame that asks it gives its
  // action, after a moment for the player to see who is choosing.
  variantCpuTick(dt: number) {
    const n = this.need;
    if (n?.kind !== "variant" || !n.cpu || !n.local || this.phase !== "wait") {
      this.variantCpuFor = 0;
      return;
    }
    if (this.modal || this.modeHost?.holding || this.engine.job) return;
    this.variantCpuFor = (this.variantCpuFor ?? 0) + dt * this.cpuFactor();
    if (!this.quiet && this.variantCpuFor < tune.variantCpu) return;
    this.variantCpuFor = 0;
    const out = this.engine.frame({ dt, at: this.stamp() });
    if (!out.action) return;
    this.emit(out.action);
    this.enter(this.engine.view());
  }

  setSeat(seat: Record<string, any>) {
    this.seat = seat;
    // put away (putAway): the next state is entered with it
    if (this.phase === "idle" && !this.need) return;
    if (this.mode === "match") this.engine.setControl(this.seat);
    this.enter(this.engine.view());
  }

  // Draw from another engine (a replay of a match from an older engine the site
  // carries, docs/ENGINES.md), or back from it. The engine left keeps its session;
  // the one taken is told the wide box afresh.
  useEngine(engine: any) {
    this.useThrowEngine(engine?.version);
    if (!engine || engine === this.engine) return;
    // a throw in flight on the engine left is completed there first
    this.finishJob();
    if (this.engineWide) {
      try {
        this.engine.setWide(null);
      } catch {
        // the engine has gone
      }
      this.engineWide = false;
    }
    this.cancelSwipe();
    this.engine = engine;
    engine?.setImpacts?.(true);
    this.wide = null;
    this.sideKey = null; // the engine taken is told the side view afresh
    this.applyWide();
    this.applySideView();
  }

  // Nothing to play and no turn, until the next state is entered: the last picture stands.
  putAway() {
    this.releaseAll();
    this.phase = "idle";
    this.need = null;
  }

  // ---------- the view from one side (engine 1.4 setView) ----------

  get localSide() {
    return this._localSide;
  }

  set localSide(side) {
    // (a side, or a lane of a race of more: A to H)
    this._localSide = LANE.test(side ?? "") ? side : null;
    this.applySideView();
  }

  // Tell the engine the side this browser plays (every output in its frame; the other
  // side's throws, raises and inkasts from this end, fitted to the window as the wide
  // view's box), or that there is none (practice, a watcher). An engine before 1.4 has
  // no side view: the match is drawn as it always was.
  // Aiming for the other side (a host standing in for a player who left): the aim calls
  // (setTarget, setStance) take the thrower's frame, so that throw is seen from the
  // thrower's side, and the view goes back to this browser's own after it.
  applySideView(
    need: any = this.need,
    { refetch = true }: { refetch?: boolean } = {},
  ) {
    let side = this.mode === "match" ? this._localSide : null;
    // a race of more than two: each lane is a pitch of its own, seen from its thrower's end
    if (
      side &&
      (side > "B" || Object.keys(need?.variant?.lanes ?? {}).length > 2)
    )
      side = "A";
    // (engine 1.4.1) a raise by hand made here for the other side likewise, so the held
    // raise camera stands over that side's kubbs from the raiser's own side, not from
    // this end (the iPhone app's PR 65)
    // (and a kubb a mode asks to be put down: its camera stands over that side's baseline)
    const acting = ["throw", "togo", "raise"].includes(need?.kind)
      ? need.side
      : modePlace(need)?.side;
    if (
      side &&
      (acting === "A" || acting === "B") &&
      acting !== side &&
      this.mayAct(need)
    )
      side = acting;
    if (
      this.raiseFromThrower &&
      need?.kind === "raise" &&
      !need.kid &&
      this.mayAct(need)
    )
      side = need.side === "A" ? "B" : "A";
    const box =
      side && this.W > 0 ? wideBox(this.W, this.H, this.L?.safe) : null;
    // the watch camera (engine 1.13.2): none under reduced motion, whose calm view is the
    // end camera held (held-end.ts)
    const watch = side && !this.reduced ? this.watchMode : null;
    const key = side
      ? `${side}:${watch ?? ""}:${box ? [box.left, box.top, box.right, box.bottom].map((v) => v.toFixed(2)).join(",") : ""}`
      : "";
    if (key === this.sideKey) return false;
    this.sideKey = key;
    try {
      const b = box
        ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
        : undefined;
      this.engine?.setView?.(side, b, watch);
    } catch {
      return false; // an older engine, or none yet
    }
    if (refetch) this.refetch();
    return true;
  }

  // ---------- the wide view ----------

  // Ask for the wide view (watching) or the thrower's view. What shows also
  // depends on the window: see applyWide.
  setWide(on: boolean) {
    this.wideWanted = !!on;
    this.applyWide();
  }

  // Tell the engine the box the wide camera fills (the window as the frame
  // sees it, less the HUD's margins), or turn it off. Called on every resize.
  // The engine gives every camera and the pitch in its fixed view from then
  // on (vendor/engine/session/wide.lua); what this Game already holds is fetched again.
  applyWide() {
    let next: any = null;
    if (this.wideWanted && this.W > 0) {
      const box = wideBox(this.W, this.H, this.L?.safe);
      const key = [box.left, box.top, box.right, box.bottom]
        .map((v) => v.toFixed(2))
        .join(",");
      if (this.wide && this.wide.key === key) return;
      const r = this.engine.setWide(box);
      this.engineWide = true;
      // a window too small for it (a phone held upright) keeps the thrower's
      const min = this.observing ? tune.observeMinPx : tune.wideMinPx;
      if (r.farPx * box.k >= min)
        next = { kind: r.kind, key, camera: r.camera };
    }
    if (!next && this.engineWide) {
      this.engine.setWide(null);
      this.engineWide = false;
    }
    const was = this.wide;
    this.wide = next;
    this.freeCam.setLens(next?.camera ?? null);
    if (was?.key !== next?.key) this.refetch();
    this.placeRoom();
    this.onWide?.(this);
  }

  // A watched match (docs/OBSERVER.md): the free camera may move the wide view. The
  // gate for the wide view is lower for a watcher, so it is asked again.
  setObserving(on: boolean) {
    on = !!on;
    if (this.observing === on) return;
    this.observing = on;
    if (!on) this.freeCam.cancel();
    this.wide = null; // the gate changed: applyWide decides afresh
    this.applyWide();
  }

  // The free camera takes the pointers and keys: a watcher, in the wide view, with no
  // card over the pitch.
  freeOn() {
    return this.observing && !!this.wide && !this.modal;
  }

  // The camera the pitch is drawn through: the free camera's while a watcher has moved
  // it in the wide view, else the one given (the engine's).
  viewCam(c: any) {
    return this.observing && this.wide ? this.freeCam.camera(c) : c;
  }

  // The whole pitch shows in place of the engine's thrower's camera (pitch-view.ts).
  pitchOn() {
    const on = this.pitchView ?? !this.phone;
    return on && !this.wide;
  }

  setPitchView(on: boolean) {
    this.pitchView = !!on;
    this.resize?.();
  }

  // The camera a thrower's aim or throw is drawn and un-projected through: the pitch
  // camera where the trial is on and the engine's camera is the thrower's own
  // (pitch-view.ts standsInFor), else the engine's.
  // While ARC or TILT is open the engine swings its camera out to the side view
  // (its shoulder camera); the pitch camera swings out to it and back the same way
  // (planMix, eased in drawAim), so the side view is kept.
  shownAim(c: Record<string, any>) {
    if (!this.pitchOn() || !standsInFor(c)) return c;
    // fitted to the room beside the rail, which the view's frame fits (railFit)
    const p = pitchCamera(roomW(this.L, this.W), this.H, this.pitchCam);
    if (!(this.planMix > 0)) return p;
    return blendCams(this.planCam, p, c, easeSwing(this.planMix));
  }

  // The pitch camera's swing toward the side view, a frame of dt s on.
  swingPlan(dt: number) {
    const to = this.pitchOn() && this.planWanted() ? 1 : 0;
    const step = dt > 0 ? dt / planSwing : 1;
    this.planMix =
      to > this.planMix
        ? Math.min(1, this.planMix + step)
        : Math.max(0, this.planMix - step);
  }

  // What is shown now, the wide view or the thrower's: "wide" | "thrower".
  get viewName() {
    return this.wide ? "wide" : "thrower";
  }

  // Fetch again what this Game holds from the engine in one view's frame
  // and camera: the aim and the pieces, and a throw playing back's bursts.
  refetch() {
    if (!this.mode) return;
    let v;
    try {
      v = this.engine.view();
    } catch {
      return; // no session yet
    }
    if (this.out) this.out = { ...this.out, aim: v.aim, camera: v.camera };
    const p = this.play;
    if (p) {
      const rec = this.engine.recording();
      const bs = rec?.timeline?.bursts || [];
      p.bursts.forEach((b: Record<string, any>, i: number) => {
        if (bs[i]?.anchor) b.anchor = bs[i].anchor;
      });
      // a new box: a held end camera is fitted to it afresh (held-end.ts)
      p.heldEnd = null;
      // only a frame that can be drawn: a playback still waiting for its throw (a sliced
      // race throw, a pitch's rebuild in slices) is answered with no camera, and kept it
      // would be drawn while it waits (playFrame), which throws
      const s = this.shownAt(p)!;
      p.last = s?.camera && !s.pending ? s : null;
      this.stage.clear();
    } else {
      this.adoptView(v);
      this.items = v.items || [];
      if (this.need?.kind === "raise" && v.need?.kind === "raise") {
        this.need = v.need;
        this.fit = this.raiseFromThrower ? this.throwerRaiseFit(v.need) : null;
      }
      // the view turned round while a punishment kubb is placed: its spot, circles and
      // neighbours are in the frame they were given in, so they are taken again in this one
      if (
        this.need?.kind === "punish" &&
        v.need?.kind === "punish" &&
        this.need.frame !== v.need.frame
      ) {
        this.need = v.need;
        this.punishAt = { ...v.need.cursor };
        this.punishCheck = null;
      }
    }
  }

  // ---------- the seam ----------

  // The timed throw feeds the engine only at the tap (timedSamples), so while it is
  // pulled and swinging its arm is the client's: sent in the engine's own words
  // (swing.lua's phases), so a watcher's display follows the pull and the swing.
  aimState() {
    const st = this.engine.aimState();
    const stroke = this.timedSwing;
    if (stroke && st) {
      st.arm = timedArm(stroke, performance.now() / 1000);
      st.phase = stroke.phase === "swing" ? "swinging" : "winding";
      st.back = stroke.phase === "descent" ? -st.arm : stroke.back;
    }
    return st;
  }

  showRemoteAim(state: Record<string, any>) {
    if (this.phase !== "aim" || this.mayAct()) return;
    try {
      const r = this.engine.showAim(state);
      this.remote = { ...r, at: performance.now() };
    } catch {
      this.remote = null;
    }
  }

  // then: with an applyFrom that went in flight (engine 1.7.0's sliced throws), the
  // answer returned is { inFlight } and `then(answer)` is called with apply's own answer
  // once the throw is computed (src/net/pitch.ts goes on from there). Else not called.
  applyRemote(action: Action, trust: any = null, then: any = null): any {
    if (action instanceof Queued)
      return this.applyRemote(action.a, action.trust, then);
    if (this.racing && !this.engine.job && this.phase !== "lift")
      return this.raceRemote(action, trust);
    if (
      this.phase === "play" ||
      this.phase === "lift" ||
      this.engine.job ||
      this.modeHost?.holding
    ) {
      this.queue.push(trust ? new Queued(action, trust) : action);
      return;
    }
    const before = this.need;
    // engine 1.5.0's checked apply (src/net/pitch.ts passes the sender and the host):
    // an action from a member who may not send it, or a throw the dial cannot make, is
    // refused here with nothing changed. The action goes in as it came, every field
    // kept (a throw's launch.tip). An older engine applies it as before. A throw is
    // computed in slices where the engine has them (Engine.sliced): its playback starts
    // at once from what is computed, and the rest of this goes on when it is complete.
    if (trust && this.engine.has?.("applyFrom")) {
      const r = this.engine.applyFrom(
        { a: action, from: trust.from, ctx: trust.ctx, check: true },
        this.sliceable()
          ? (full: Record<string, any>) =>
              then?.(this.remoteApplied(action, before, full))
          : null,
      );
      if (r?.inFlight) {
        this.startPlayback(null, false);
        return r;
      }
      return this.remoteApplied(action, before, r);
    }
    return this.remoteApplied(action, before, this.engine.apply(action));
  }

  // The rest of applyRemote once the action is in: `r` is apply's (or applyFrom's) answer.
  remoteApplied(action: Action, before: Need, r: Record<string, any>) {
    const pending = this.play?.pending ? this.play : null;
    if (r && r.ok === false) {
      // nothing changed: the match as it stood before the throw came
      if (pending) {
        this.dropPending();
        this.enter(this.engine.view());
      }
      return r;
    }
    this.track(action);
    this.remote = null;
    if (r.recording) this.landPlayback(r.recording, false);
    else if (pending) {
      this.dropPending();
      this.showAction(before, action, this.engine.view());
    } else if (
      (action?.type === "togo" || action?.type === "togoCommit") &&
      this.keepAiming()
    )
      return r;
    else this.showAction(before, action, this.engine.view());
    return r;
  }

  // ---------- the blind throw to go (engine 1.5.0) ----------

  // The batons this browser sealed this match, by round and side: { commit, reveal }.
  // Kept in memory beside the match (a pitch's, never in the snapshot): the commitment
  // is sent at the release, the reveal once every person's side has committed.
  forgetBlind() {
    this.togo.forget();
    this.blindKept = new Map<any, any>();
  }

  // A blind baton's release (`frame` held it, no action): sealed with a fresh salt from
  // crypto.getRandomValues, its commitment applied here and sent, its reveal kept.
  sealHeld(held: Record<string, any>) {
    this.blindKept ??= new Map<any, any>();
    const r = this.engine.togoSeal(randomSalt());
    if (r?.ok && r.action && r.reveal) {
      this.blindKept.set(`${held.round}:${held.side}`, {
        commit: r.action,
        reveal: r.reveal,
      });
      // kept beyond this page first (a pitch's: Pitch.keepBlind), so a reload between
      // the commitment and its reveal can still reveal
      this.onBlindKept?.(this.blindKept);
      this.emit(r.action);
    }
    this.enter(this.engine.view());
  }

  // On every need of a blind throw to go: a reveal this browser holds goes once every
  // person's side has committed (applied here, as every member applies it, then sent),
  // and a commitment the match no longer holds (the pitch took the other side's in its
  // seq first, and the match was made again from the pitch's log) is applied and sent
  // again. Returns whether it acted.
  blindStep() {
    const n = this.need;
    if (this.mode !== "match" || n?.kind !== "togo" || !n.blind) return false;
    // a replay drives the Game (src/replay/player.ts) and nobody acts in it: the batons
    // this browser sealed in the live match are not its to apply (the engine refuses
    // every action of a replay)
    if (this.driver) return false;
    if (!this.blindKept?.size) return false;
    const committed = n.blind.committed || {};
    const thrown = n.thrown || {};
    const all = ["A", "B"].every(
      (s) => thrown[s] || committed[s] || n.throwers?.[s]?.cpu,
    );
    for (const side of ["A", "B"]) {
      const kept = this.blindKept.get(`${n.round}:${side}`);
      if (!kept || thrown[side]) continue;
      const action = !committed[side] ? kept.commit : all ? kept.reveal : null;
      if (!action) continue;
      const r = this.applyOwn(action);
      if (r?.ok === false) continue;
      return true;
    }
    return false;
  }

  // An action this browser makes and applies itself that may compute a throw (a baton
  // to go's reveal, or the last baton in): in slices where it may be (engine 1.7.0), its
  // playback begun from what is computed, and emitted once it is complete. Returns
  // apply's first answer.
  applyOwn(action: Action) {
    const land = (r: Record<string, any>) => {
      if (r?.ok === false) {
        if (this.play?.pending) {
          this.dropPending();
          this.enter(this.engine.view());
        }
        return;
      }
      if (r.recording) {
        this.landPlayback(r.recording, true);
        this.emit(action);
      } else {
        this.emit(action);
        this.dropPending();
        this.enter(this.engine.view());
      }
    };
    const r = this.engine.apply(action, this.sliceable() ? land : null);
    if (r?.inFlight) {
      this.startPlayback(null, true);
      return r;
    }
    if (r?.ok !== false) land(r);
    return r;
  }

  // A baton to go made here, or its miss, where both sides throw at once (togo-count.ts):
  // to the pitch, and played once it comes back with the other side's; with no pitch, now.
  sendBaton(action: Action) {
    this.togo.sent.add(`${action.round}:${action.side}`);
    if (this.sendTogo?.(action)) this.enter(this.engine.view());
    else this.applyOwn(action);
  }

  // The other side's baton to go came in while this browser aims its own (both throw at
  // once, blind): the aim goes on as it was, only the need is the newer one. Nothing of
  // that baton shows until both are in (the engine's view leaves it out).
  keepAiming() {
    if (this.phase !== "aim" || this.need?.kind !== "togo") return false;
    const v = this.engine.view();
    if (v.need?.kind !== "togo" || v.need.side !== this.need.side) return false;
    this.need = v.need;
    this.adoptView(v);
    return true;
  }

  // ---------- watching a raise (src/game/lift.ts) ----------

  // Whether a raise is shown being made: in a match that is drawn (not a hidden tab's
  // quiet steps), unless the player skipped this turn's.
  watchLifts() {
    return this.mode === "match" && !this.quiet && !this.liftSkip;
  }

  get reduced() {
    return !!this.reducedMotion?.matches;
  }

  // After an action that did not throw: a raise is watched, one kubb tipped up, then
  // `view` is entered; anything else enters `view` at once.
  showAction(
    before: Need,
    action: Action,
    view: View,
    { lead = 0 }: { lead?: number } = {},
  ) {
    if (
      action?.type === "raise" &&
      before?.kind === "raise" &&
      this.watchLifts()
    ) {
      const clip = actionClip(before, action, { reduced: this.reduced });
      if (clip) {
        const { beat } = liftPace(before.of);
        return this.startLifts([clip], { lead, beat }, view);
      }
    }
    this.enter(view);
  }

  startLifts(
    clips: Record<string, any>[],
    { lead = 0, beat }: { lead?: number; beat?: any },
    then: View,
    cpu = false,
  ) {
    this.liftState = { clips, k: 0, t: 0, lead, beat, then, cpu };
    this.phase = "lift";
    this.raiseDrag = null;
    this.raiseSel = null;
    this.cards?.tick?.(this);
  }

  // One frame of a raise being watched: the lead, then each kubb's beat; a hidden tab
  // ends it at once. Actions waiting behind it hurry it (lift.ts tune.catchUp), so a
  // shared pitch never falls behind the browser that raised.
  liftFrame(dt: number) {
    const L = this.liftState;
    if (!L) return;
    // a hidden tab, or a watcher with actions waiting behind (catchingUp): skipped
    if (this.quiet || this.catchingUp()) return this.finishLifts();
    // actions waiting here, or in a shared pitch's own queue (src/net/pitch.ts `backlog`)
    const waiting = this.queue.length + (this.backlog?.() || 0);
    const k = 1 + liftTune.catchUp * waiting;
    let step = dt * k;
    if (L.lead > 0) {
      const used = Math.min(L.lead, step);
      L.lead -= used;
      step -= used;
    }
    L.t += step;
    while (L.t >= L.beat) {
      L.t -= L.beat;
      L.k += 1;
      if (L.k >= L.clips.length) return this.finishLifts();
    }
    this.drawLift(L.clips[L.k], L.lead > 0 ? 0 : L.t / L.beat);
  }

  drawLift(clip: any, u: number) {
    if (this.quiet) return;
    const v = this.viewData || {};
    this.fit = clip.need?.camera
      ? null
      : stillFit(this.W, this.H, tune.raiseZoom);
    this.begin();
    this.world(raiseCam(clip.need), {
      surface: v.surface,
      set: v.set,
      items: clip.items(u),
      footprints: clip.footprints,
    });
    this.css();
    this.cards?.tick?.(this);
    this.hud.update({
      throwHand: this.throwHand,
      aim: null,
      need: this.need,
      watching: false,
      practice: false,
      layout: this.L,
      who: null,
      wide: !!this.wide,
    });
  }

  // The watched raise is over (or skipped): the view after it, and any actions that
  // came in meanwhile.
  finishLifts() {
    const L = this.liftState;
    this.liftState = null;
    if (!L) return;
    this.phase = "idle";
    this.enter(L.then || this.engine.view());
    while (
      this.queue.length &&
      this.phase !== "play" &&
      this.phase !== "lift" &&
      !this.modeHost?.holding
    )
      this.applyRemote(this.queue.shift());
  }

  // A tap or a key while a raise is watched: to its end, and the rest of this turn's
  // automatic raises at once.
  skipLifts() {
    if (this.phase !== "lift") return false;
    this.liftSkip = true;
    this.finishLifts();
    return true;
  }

  // (A match's snapshot: the seam is for matches.)
  // A snapshot the pitch hands over goes through the engine's strict door: one whose
  // names the game did not make throws a NamesRefused and changes nothing.
  // trail: the match's own trail to carry on with (a kept match, resumeMatch): checked
  // against the restored hash and in place before the view is entered, so a listener
  // that runs on entering (a match that is over records itself) sees the whole match.
  // partWay: a match with actions behind it that did not come with the snapshot (a shared
  // one, joined or reloaded): what its last one did is not news (ModeHost.enter)
  adopt(
    snapshotText: any,
    trail: any = null,
    { partWay = false }: { partWay?: boolean } = {},
  ) {
    // a race's own throw still being computed is finished first, so its actions go out
    // (and the pitch takes them again over its state, src/net/pitch.ts retryRace): the
    // restore would drop it, never completed, and the throw with it
    if (this.racing && this.engine.job && this.raceSlicedActs)
      this.engine.finish();
    this.engine.restoreChecked(snapshotText);
    this.raceSlicedActs = null; // (a sliced throw's job went with the session)
    this.raceRushJob = false;
    this.mode = "match";
    this.nbSeed = null;
    try {
      const snap = JSON.parse(snapshotText);
      // the frame a restored pitch stands in until its next throw (Session.frameSide)
      this.lastThrower = snap?.side === "B" ? "B" : "A";
      const r = snap?.opts?.raising;
      if (r) this.matchRaising = r === "auto" ? "auto" : "hand";
    } catch {
      // the snapshot was checked by the engine; a raising it does not say is by hand
    }
    this.engine.setControl(this.seat);
    this.applySideView();
    if (trail) {
      if (
        trail.hashes.length &&
        this.engine.hash().hash !== trail.hashes.at(-1)
      )
        throw new Error("the kept match does not end on its own hash");
      this.trail = trail;
    } else {
      // A shared head may have arrived with its score sheet compacted for the wire.
      // The restored engine writes the canonical snapshot for the local trail.
      const start = this.engine.has?.("snapshotTransfer")
        ? this.engine.snapshot()
        : snapshotText;
      this.startTrail(start);
      if (partWay) this.trail.partWay = true;
    }
    this.queue.length = 0;
    this.play = null;
    this.enter(this.engine.view());
    // a race's need leaves the phase as it was: never a playback with nothing playing
    if (this.phase === "play") this.phase = "wait";
  }

  // `own`: the hash the engine gave just after this action (a race's frame makes several
  // at once, engine 4.0.6), else the engine's as it stands
  emit(action: any, own: any = null) {
    if (!action) return;
    if (this.servedRace) return this.onAction?.(action, null, null);
    const snap = this.track(action, own);
    if (!this.onAction) return;
    const hash =
      this.mode === "match"
        ? (own ?? this.trail?.hashes?.at(-1) ?? this.engine.hash().hash)
        : null;
    this.onAction(action, snap, hash);
  }

  // ---------- the trail (what a report replays from) ----------

  startTrail(snapshotText: any = this.engine.snapshot()) {
    this.trail = {
      kind: "match",
      start: snapshotText,
      actions: [],
      hashes: [],
      before: null,
      now: snapshotText,
    };
  }

  // An action applied to the engine (here or elsewhere). Returns a match's
  // snapshot after it. `own`: the hash just after it, when the engine gave one (emit).
  track(action: Action, own: any = null) {
    // a breadcrumb for an error report: the action's type only (src/net/crumbs.ts)
    crumb("play", action?.type);
    const t = this.trail;
    if (!t) return null;
    // (a race the pitch plays: its trail is what the pitch says, raceTake)
    if (this.servedRace) return null;
    if (t.kind === "practice") {
      t.ops.push(action);
      return null;
    }
    const { snap, hash } = this.engine.snapshotWithHash();
    t.actions.push(action);
    t.hashes.push(own ?? hash);
    t.before = t.now;
    t.now = snap;
    this.onTracked?.();
    return snap;
  }

  // A kept match against the computer, back (src/game/solo-save.ts): its snapshot through
  // the engine's strict door (adopt), and its trail from the match's own start, so the
  // record it sends when it ends is the whole match. Throws when the snapshot is refused
  // or does not end on the kept hash; the caller drops the save then.
  // The match's start table (its first snapshot's opts.start), or null.
  matchStart() {
    const text = this.trail?.start ?? null;
    if (this.startOf?.text === text) return this.startOf.start;
    let start: any = null;
    try {
      start = JSON.parse(text ?? "null")?.opts?.start ?? null;
    } catch {
      start = null;
    }
    this.startOf = { text, start };
    return start;
  }

  // The stamp an action made now carries (engine 0.18.0, its docs/SESSION.md "Actions"
  // `at`): the sender's UTC clock on the start's basis (clock.ts stampOn), or undefined
  // where none can be true (practice, a start with no offset). Every frame passes it, so
  // the throws the engine makes (a person's, the computer's) carry it; the raise, punish
  // and resign actions the page makes carry it themselves. One place: here.
  stamp() {
    if (this.mode !== "match") return undefined;
    return stampOn(this.matchStart()) ?? undefined;
  }

  // ---------- the computer's turn, fast (engine 1.4) ----------

  // How fast the computer's turn goes now: the speed button's 1, 2 or 4 against the
  // computer (solo), else 1. Its think and swing go faster in the engine (frame's
  // `speed`); its playback and its raises here.
  cpuFactor() {
    return this.fastCpu && this.mode === "match" ? this.cpuSpeed : 1;
  }

  stepCpuSpeed() {
    const next =
      ({ 1: 2, 2: 4, 4: 1 } as Record<number, number>)[this.cpuSpeed] ?? 1;
    this.cpuSpeed = next;
    prefs.set("cpuSpeed", next);
    return next;
  }

  // Whether the computer's turn is on now (the speed and skip buttons show).
  cpuTurn() {
    if (!this.fastCpu || this.mode !== "match") return false;
    if (this.phase === "aim" || this.phase === "wait") return !!this.need?.cpu;
    if (this.phase === "play") return !!this.play?.cpu;
    if (this.phase === "lift") return !!this.liftState?.cpu;
    return false;
  }

  // Skip the rest of the computer's turn (engine 1.4 cpuPlay): the engine plays it out
  // to the person's next need, and each action it made is kept as if it had been seen.
  // Its throws are computed in slices where the engine has them (engine 1.7.0): the
  // pitch stands still meanwhile (phase "idle") and the turn is entered once complete.
  skipCpu() {
    if (!this.cpuTurn()) return false;
    let r;
    try {
      r = this.engine.cpuPlay(
        { at: this.stamp() },
        this.sliceable() ? (full: any) => this.cpuPlayed(full) : null,
      );
    } catch {
      return false;
    }
    if (!r || r.ok === false) return false;
    this.play = null;
    this.liftState = null;
    this.queue.length = 0;
    this.stage.clear();
    this.result = null;
    if (r.inFlight) {
      this.phase = "idle";
      return true;
    }
    return this.cpuPlayed(r);
  }

  cpuPlayed(r: Record<string, any>) {
    if (!r || r.ok === false) {
      this.enter(this.engine.view());
      return false;
    }
    this.trackSteps(r.steps || []);
    this.enter(r.view ?? this.engine.view());
    return true;
  }

  // Whether a throw may be computed in slices now: a page that is drawn. A hidden tab's
  // quiet steps have no frames to give, so they compute it whole (the engine's
  // docs/CLIENTS.md "1.7.0" item 6).
  sliceable() {
    return !this.quiet && !(typeof document !== "undefined" && document.hidden);
  }

  trackSteps(steps: any[]) {
    const t = this.trail;
    if (!t || t.kind === "practice" || !steps.length) return;
    for (const st of steps) {
      t.actions.push(st.a);
      t.hashes.push(st.h);
    }
    t.before = t.now;
    t.now = this.engine.snapshot();
    this.onTracked?.();
  }

  // ---------- the person's throw level (engine 1.3 on) ----------

  // The engine takes its meter bands from the current thrower, including on
  // a throw to go and after resume. Keep the timing on that same choice.
  get activeThrowLevel() {
    if (this.lesson) return "easy";
    const player = this.need?.setup?.thrower;
    if (this.mode !== "match" || !player || this.need.cpu || player.cpu)
      return this.throwLevel;
    // An omitted throw on a player means Standard, even on an Easy device.
    return player.throw ?? THROW_DEFAULT;
  }

  // Match the controls and preference to the negotiated engine before the
  // lobby commits its lineup. A switch reads the other preference without
  // saving over either choice or resetting a practice session in progress.
  useThrowEngine(version: string) {
    if (typeof version !== "string") return;
    const hand4 = version.startsWith("4.");
    if (this.hand4 === hand4) return;
    this.hand4 = hand4;
    this.throwHand = this.handLook || prefs.get("throwShow", null) === "hand";
    this.timedLast = this.comparison = null;
    const t = this.standardOnly
      ? THROW_DEFAULT
      : hand4
        ? loadHand(prefs)
        : loadThrow(prefs);
    if (t !== this.throwLevel) {
      this.throwLevel = t;
      for (const f of this.throwWatch) f(t);
    }
  }

  setThrowLevel(v: any) {
    // locked for a match on a pitch (Jamie, 2026-12-19): nothing changes, nothing is kept
    if (this.standardOnly || this.throwLocked?.()) return this.throwLevel;
    const t = saveThrow(prefs, v, this.hand4);
    if (t === this.throwLevel) return t;
    this.throwLevel = t;
    if (this.hand4 && this.engine?.version?.startsWith("4.1."))
      learning.levelChanged();
    for (const f of this.throwWatch) f(t);
    this.practiceThrowLevel();
    return t;
  }

  // Practice throws on the level from the next throw: practice set up again on it, as
  // a scene picked there is (practiceScene). Changed while a throw plays (MENU,
  // Settings), it is set up once that throw has played out (endPlayback's afterPlay),
  // the throw left to finish.
  practiceThrowLevel() {
    if (this.lesson) return;
    if (this.mode !== "practice") return;
    if (this.phase === "play" && this.play) {
      this.afterPlay = () => this.practiceThrowLevel();
      return;
    }
    if (this.phase !== "aim") return;
    try {
      this.newPractice({
        surface: this.viewData?.surface ?? this.trail?.opts?.surface,
        ...(this.viewData?.scene ? { scene: this.viewData.scene } : {}),
        ...(this.need?.drill ? { drill: true } : {}),
      });
    } catch {
      // kept for the next practice
    }
  }

  onThrowLevel(f: (value: any) => void) {
    this.throwWatch.add(f);
    return () => this.throwWatch.delete(f);
  }

  // ---------- raising in any order (engine 1.4) ----------

  // The raise need for the kubb picked (raiseKubb), as the engine's own raise need
  // would be with that kubb first: the one the engine names when none is picked.
  raiseNeed() {
    const n = this.need;
    if (n?.kind !== "raise") return n;
    if (this.raiseMemo?.n === n && this.raiseMemo.k === this.raiseKubb)
      return this.raiseMemo.v;
    const v = raiseNeedFor(n, this.raiseKubb);
    this.raiseMemo = { n, k: this.raiseKubb, v };
    return v;
  }

  pickRaiseKubb(id: string) {
    this.raiseKubb = id;
    this.cards?.clearPanel?.();
  }

  turnRaiseView() {
    this.raiseFromThrower = !this.raiseFromThrower;
    this.raiseHint = null;
    this.applySideView(this.need, { refetch: false });
    const view = this.engine.view();
    this.adoptView(view);
    this.need = view.need;
    this.fit = this.raiseFromThrower ? this.throwerRaiseFit(view.need) : null;
  }

  resumeMatch(save: Record<string, any>) {
    this.shownCards.clear();
    this.result = null;
    resetAutoRaise(this.autoRaise);
    this.adopt(save.snap, {
      kind: "match",
      start: save.start,
      actions: [...save.actions],
      hashes: [...save.hashes],
      before: null,
      now: save.snap,
      recorded: false,
    });
    this.raceStart(true);
  }

  mayAct(need: any = this.need) {
    if (!need) return false;
    if (this.mode === "practice") return true;
    if (this.behind()) return false;
    if (this.seat.mayAct) return !!this.seat.mayAct(need);
    return !!need.local && !need.cpu;
  }

  // On a shared pitch, with actions others made still to be played here (a player who
  // came back, a throw being watched): nothing is taken on this older state, since it
  // would be sent as the action after them and put the match out of step. A race's
  // lanes do not wait for each other.
  behind() {
    return !this.racing && (this.backlogOf?.() ?? 0) > 0;
  }

  // ---------- states ----------

  // The view on screen and its pitch, which is fixed for the match (engine
  // 1.10.0): the engine fetches it once when a match, practice, restore or replay
  // is installed.
  adoptView(view: View) {
    this.viewData = view;
    this.pitch = this.engine?.ground?.();
  }

  // Park can be implicit in a ground descriptor. Match it to the scene in
  // the same committed view, including when a menu previews another scene.
  pitchForScene(id: string) {
    return (this.pitch?.scene ?? this.viewData?.scene) === id
      ? this.pitch
      : undefined;
  }

  // Take the engine's view and go where its need says.
  enter(view: View) {
    // a shared pitch settles whose baton this is before any of it is shown (seatForNeed)
    const seat = this.mode === "match" && this.seatForNeed?.(view?.need);
    if (seat) {
      this.seat = seat;
      this.engine.setControl(seat);
      view = this.engine.view();
    }
    // the side view for this need (applySideView: a throw aimed for the other side is
    // seen from the thrower's); a change re-reads the view in the new frame
    if (this.applySideView(view?.need, { refetch: false }))
      view = this.engine.view();
    this.liftState = null;
    this.adoptView(view);
    this.need = view.need;
    this.items = view.items || [];
    // a race's other lanes, their pieces as they stand (Race:view)
    this.seeLanes(view);
    this.out = {
      aim: view.aim,
      camera: view.camera,
      dial: view.dial,
    };
    this.remote = null;
    this.cancelSwipe();
    const n = this.need;
    if (n.kind !== "raise") this.liftSkip = false;
    // the last throw set up: the pitch's frame between throws (pitchFrame)
    if (n.kind === "throw" && n.side) this.lastThrower = n.side;
    // the throw to go (engine 1.4): this browser's baton is aimed as a throw; with
    // none of its own to throw it waits for the others' (nothing of a baton already
    // thrown is shown until both are in)
    const togo = n.kind === "togo";
    const aimTogo = togo && !!n.side && this.mayAct() && !this.togo.done(n);
    // where its aim camera puts the far baseline (frame y), so a tall canvas fits
    // that line at layout.ts anchorAt whoever throws from where (worldFit)
    if (n.kind === "throw" || aimTogo) this.farFrameY = farFrameOf(view.camera);
    if (n.kind !== "raise") {
      this.raiseKubb = null;
      this.raiseFromThrower = false;
    }
    if (n.kind === "throw" || aimTogo) {
      this.phase = "aim";
      this.nudge.aimBegan();
      this.zenPause = this.zenPauseFor(n);
      if (this.mode === "match" && this.mayAct() && !togo)
        this.engine.setLevel(this.level);
    } else if (togo) {
      this.phase = "wait";
    } else if (n.kind === "raise") {
      this.phase = "raise";
      this.raiseSel = null;
      this.raiseDrag = null;
      this.raiseHint = null;
      // the kubb picked stays picked while it still lies (another was raised first)
      if (!n.lying?.some((e: Record<string, any>) => e.id === this.raiseKubb))
        this.raiseKubb = null;
      if (this.mode === "match" && !this.mayAct()) this.phase = "wait";
    }
    // the raise screen labels the canvas with its ends (describeRaise)
    if (n.kind !== "raise" && this.canvas?.dataset.raiseLabel) {
      delete this.canvas.dataset.raiseLabel;
      this.canvas.setAttribute("aria-label", phrase("The pitch"));
    }
    // a game mode's own question (src/game/mode-host.ts asks it): no aim meanwhile
    if (n.kind === "variant") this.phase = "wait";
    // a race this lane is done in (resigned or out while it aimed): no aim left to run, so
    // the frames are the race's (raceTick), and its rush behind the end card can go
    if (n.kind === "wait" && this.phase === "aim") this.phase = "wait";
    const place = modePlace(n);
    if (place) {
      // ... or a kubb it asks for by hand, placed as a punishment kubb is
      this.phase = this.mode === "match" && !this.mayAct() ? "wait" : "punish";
      this.punishAt = { x: place.at.x, y: place.at.y };
      this.punishCheck = null;
    }
    if (n.kind === "punish") {
      this.phase = "punish";
      this.punishAt = { ...n.cursor };
      this.punishCheck = this.engine.checkPunish(
        n.cursor.x,
        n.cursor.y,
        n.frame === "A" || n.frame === "B" ? n.frame : undefined,
      );
      if (this.mode === "match" && !this.mayAct()) this.phase = "wait";
    } else if (n.kind === "over") {
      this.phase = "over";
      learning.finished(this);
    }
    this.cards?.tick?.(this);
    // (first, so that a moment it plays is known when the turn's cue asks: showCard)
    this.modeHost?.enter(n);
    this.showCard();
    this.onNeed?.(n, this);
    // a blind throw to go's reveal (or a commitment to send again): once what is
    // running now is done (a shared pitch checks each action's hash right after it is
    // applied), so what it sends follows on from it
    if (togo && n.blind && this.blindKept?.size)
      Promise.resolve().then(() => {
        if (this.need === n && this.phase !== "play") this.blindStep();
      });
  }

  // Watching at a calm pace: how long the computer stands before this throw.
  // A person looks, steps up and settles; longer when the turn changes hands
  // (the walk to the other baseline) and when the kubbs are in and the batons
  // come out. Nothing here touches the match: only when the throw is shown.
  zenPauseFor(n: Record<string, any>) {
    const z = this.zen;
    if (!z || !n.cpu) return 0;
    const proj = n.setup?.projectile ?? null;
    const last = this.zenLast;
    this.zenLast = { side: n.side, proj };
    const between = (a: Record<string, any>) =>
      a[0] + Math.random() * (a[1] - a[0]);
    let t = between(z.before);
    if (!last || last.side !== n.side) t += between(z.turn);
    else if (last.proj !== proj) t += between(z.change);
    return t;
  }

  // The engine's cards (hand-off, pass, settle), each shown once. A cue stands where
  // the verdict does (layout.ts verdictBox), so while the last throw's verdict is up
  // the cue waits for it to go (its flagFor, or the first aim input), and the frame
  // shows it then (QA 2026-12-10: the turn's cue stacked on the verdict). A game mode's
  // moment is the same: the turn's cue stood over Baseball's card between halves.
  showCard() {
    const n = this.need;
    this.cardWait = false;
    if (!n || !this.cards || this.noCards) return;
    if (
      (this.result?.age < tune.flagFor || this.modeHost?.holding) &&
      (n.card || n.kind === "togo")
    ) {
      this.cardWait = true;
      return;
    }
    // the throw to go has no engine card: this browser's own baton gets one
    if (n.kind === "togo" && n.side && this.phase === "aim") {
      const key = `togo:${n.round}:${n.side}`;
      if (this.shownCards.has(key) || !this.cards.togoCard) return;
      this.shownCards.add(key);
      this.cards.togoCard(n, this);
      return;
    }
    // (a race's lane is Kubb's match with the turn taken out: its turn cards are not the race's)
    if (!n.card || this.racing) return;
    const key = `${n.turn}:${n.throws}:${n.kind}:${n.card.kind}`;
    if (this.shownCards.has(key)) return;
    this.shownCards.add(key);
    this.cards.engineCard(n.card, n, this);
  }

  // ---------- the loop ----------

  get running() {
    return this.loop.running;
  }

  get hiddenTimer() {
    return this.loop.hiddenTimer;
  }

  start() {
    this.loop.start();
  }

  stop() {
    this.loop.stop();
  }

  // The engine's sliced job, if one is in flight, run to its end now (Engine.finish).
  finishJob() {
    try {
      this.engine?.finish?.();
    } catch (err) {
      this.onError?.(err);
    }
  }

  destroy() {
    this.useMode(null);
    this.finishJob();
    this.loop.destroy();
    this.endNeighbours();
    for (const [el, ev, fn, o] of this.listeners)
      el.removeEventListener(ev, fn, o);
    this.listeners = [];
  }

  tick(dt: number, now: number) {
    // a kept match reopened with its resignation against the computer waiting ends now;
    // a throw still being computed goes in first, as in resign (web 3.1.22: cut while in
    // flight, its action was lost and the pitch stood on a need already past)
    if (
      this.need?.resignPending &&
      !this.resigning &&
      !this.engine.job &&
      this.resignationWaits()
    ) {
      this.endResignation();
      return;
    }
    // a throw in flight (engine 1.7.0's sliced throws): its next slice first, so what is
    // drawn below has the most computed; a hidden tab's quiet step finishes it
    const raceJob =
      this.engine.job && (this.raceSlicedActs || this.raceRushJob);
    if (this.engine.job) {
      // a race's own throw goes out by RACE_SEND_MS after its release, whole if its
      // slices have not done it: the pitch takes a throw stamped within 2 s of its `t`
      // (the engine's race.ALLOWANCE), and a slow phone's slices took longer than that
      // (one sent at its release, sendRace, has all the time it needs, and so has one
      // thrown at Home, where no pitch waits for it)
      const late =
        this.raceSlicedActs &&
        !this.raceSlicedActs.sent &&
        this.raceSince?.() != null &&
        performance.now() - this.raceSlicedActs.at > RACE_SEND_MS;
      if (this.quiet || late) this.engine.finish();
      else if (raceJob)
        this.engine.advance(
          Math.min(RACE_JOB_MS, dt * 500) * (this.raceRushJob ? 2 : 1),
        );
      else this.engine.advance(this.covered ? COVERED_MS : undefined);
    }
    if (!this.quiet) this.resizeIfNeeded();
    this.updateLesson?.();
    this.sceneryTick(this.frozen ? 0 : dt);
    if (!this.quiet && this.observing) {
      // real time: a paused or sped-up replay's camera moves as the viewer does
      this.freeCam.k = viewFit(this.view).k;
      this.freeCam.tick(dt);
    }
    dt = this.frozen ? 0 : dt * this.timeScale;
    this.raceHold();
    if (this.phase !== "play") this.stage.tick(dt);
    // a race runs on while this device does not aim: the computer's lanes, the marks (not
    // in a frame that had a job of its own: a throw's end is enough for one)
    if (
      this.racing &&
      this.phase !== "aim" &&
      !this.engine.job &&
      !raceJob &&
      this.racePausedAt == null
    )
      this.raceTick(dt);
    // (while a job not shown here is in flight, a pitch's rebuild, the aim would need
    // the match whole: the pitch stands still until it completes)
    if (this.phase === "aim" && !this.engine.job) this.aimFrame(dt, now);
    else if (this.phase === "play" && this.racePausedAt != null) {
      // a race held: the throw in the air hangs there, and a hidden tab does not land it
      if (!this.quiet) this.playFrame(0, now);
    } else if (this.phase === "play")
      this.playFrame(dt * (this.play?.cpu ? this.cpuFactor() : 1), now);
    else if (this.phase === "lift")
      this.liftFrame(dt * (this.liftState?.cpu ? this.cpuFactor() : 1));
    else this.drawStill();
    this.togo.tick();
    this.variantCpuTick(dt);
    this.autoRaiseTick(dt);
    if (this.result) this.result.age += dt;
    // a cue that waited for the verdict or a mode's moment to go (showCard)
    if (
      this.cardWait &&
      !(this.result?.age < tune.flagFor) &&
      !this.modeHost?.holding
    )
      this.showCard();
    this.driver?.(dt);
  }

  // ---------- aiming ----------

  aimFrame(dt: number, now: number) {
    const may = this.mayAct();
    const input: Record<string, any> = { dt };
    // the computer's think and swing at 2x or 4x (solo: the speed button)
    const fast = this.need?.cpu ? this.cpuFactor() : 1;
    if (fast > 1) input.speed = fast;
    if (this.zenPause > 0) {
      // a hidden tab keeps the match's pace for the data, not the watcher's
      if (this.quiet || !this.zen) this.zenPause = 0;
      else this.zenPause -= dt;
    }
    // the pause holds the engine still: a zero dt would not (the session
    // reads it as a sixtieth), so the aim as it stands is drawn again
    // (nor does the computer throw here while others' actions wait)
    const paused =
      this.zenPause > 0 ||
      this.frozen ||
      !!this.modeHost?.holding ||
      this.racePausedAt != null ||
      (!!this.need?.cpu && !!this.seat?.cpu && this.behind());
    if (this.modal || !may || paused) this.cancelSwipe();
    if (!this.modal && may && !paused) {
      if (this.touchSamples.length) input.touch = this.touchSamples.splice(0);
      if (this.pendingHand) {
        input.hand = this.pendingHand;
        this.pendingHand = null;
      } else if (!this.handLocked()) {
        this.applySlide();
        this.applyStand();
        input.plan = this.planWanted();
        const m = this.padAim ?? this.keyAxes("aim");
        const w = this.padStand ?? this.keyAxes("stand");
        if (m.dx || m.dy) input.move = m;
        if (w.dx || w.dy) input.walk = w;
      }
    }
    let out;
    let fed = false; // the engine was fed: a press's end is judged
    // the aim as it stood before this frame, for the release's own cast (onRelease):
    // on the frame after the timed throw's tap (nudgeEnd), which is the one that throws
    const pre =
      this.onRelease && may && !paused && (input.touch || this.nudgeEnd)
        ? this.engine.aimState()
        : null;
    if (paused) out = { ...this.out, event: undefined };
    else if (this.modal && may) out = this.out;
    else {
      const now = this.racing ? this.raceNow() : null;
      out = this.engine.frame(
        { ...input, at: this.stamp(), ...(now != null ? { now } : {}) },
        this.releaseSliced(),
      );
      fed = true;
    }
    if (fed && out.actions) {
      // a race: every action this frame made, applied already (the computer's lanes,
      // this lane's throw), sent in order, each with the hash just after it; its throw
      // plays as any release does
      if (out.event === "release" && out.inFlight) {
        // a sliced throw (releaseSliced): computed a slice a frame while its flight
        // waits, and the frame's actions sent once it is in (raceLanded), the throw's
        // with the hash its completion gives
        if (may && this.nudgeEnd) this.nudgeThrown();
        if (may) this.onRelease?.(pre);
        this.raceSlicedActs = {
          at: performance.now(),
          actions: out.actions,
          hashes: out.hashes ?? [],
          // a race in its lanes' own order: gone already, with no hash to wait for
          sent: this.sendRace?.(out.actions) === true,
        };
        this.startPlayback(null, may, out);
        return;
      }
      out.actions.forEach((a: Record<string, any>, i: number) =>
        this.emit(a, out.hashes?.[i] || null),
      );
      if (out.event === "release" && out.recording) {
        if (may && this.nudgeEnd) this.nudgeThrown();
        if (may) this.onRelease?.(pre);
        this.startPlayback(out.recording, may, out);
        if (out.landed) this.raceSeen();
        return;
      }
      if (out.actions.length || out.landed || this.raceMoved(out.need))
        this.raceSeen();
      if (this.phase !== "aim") return;
    }
    if (out.action && out.event !== "release") {
      // a mode's computer acted before its throw (engine 4.0): an action with no throw
      this.emit(out.action);
      this.enter(this.engine.view());
      return;
    }
    if (out.event === "release" && out.held && !out.action) {
      // a blind throw to go (engine 1.5.0): the baton is held until it is sealed
      if (may && this.nudgeEnd) this.nudgeThrown();
      if (may) this.onRelease?.(pre);
      this.sealHeld(out.held);
      return;
    }
    if (out.event === "release" && out.action) {
      if (may && this.nudgeEnd) this.nudgeThrown();
      if (may) this.onRelease?.(pre);
      // engine 1.7.0's sliced throw: the release came back with its action and no
      // recording; the playback starts now from what is computed, and the action is
      // emitted (tracked, hashed, sent) once the throw is complete (releaseLanded)
      if (out.inFlight) {
        this.startPlayback(null, may, out);
        return;
      }
      if (this.need?.together) return this.sendBaton(out.action);
      this.emit(out.action);
      // a baton to go with the other side's still to come: nothing plays yet
      if (out.recording) this.startPlayback(out.recording, may, out);
      else this.enter(this.engine.view());
      return;
    }
    if (this.nudgeEnd && fed) {
      // a press on the meter ended with no throw: a fumble
      this.nudgeEnd = false;
      this.nudge.pressEnded(false);
    }
    // a frame with no aim or camera (the engine left them out after a resignation for
    // the other side, web 3.1.22) keeps the ones it had, so the pitch is drawn as it stood
    const last = this.out;
    if (!out.event) this.out = out;
    else this.out = { ...this.out, ...out };
    if (!this.out.aim && last?.aim) this.out = { ...this.out, aim: last.aim };
    if (!this.out.camera && last?.camera)
      this.out = { ...this.out, camera: last.camera };
    if (out.dial && out.dial.phase !== "idle") this.aimInput();

    if (!may && this.remoteFeed) {
      const s = this.remoteFeed();
      if (s) this.showRemoteAim(s);
    }
    let aim = this.out.aim,
      camera = this.out.camera,
      dial = out.dial;
    const remote =
      this.remote && now - this.remote.at < tune.remoteAimFresh * 1000
        ? this.remote
        : null;
    if (!may && remote) {
      aim = remote.aim || aim;
      camera = remote.camera || camera;
      dial = remote.dial || dial;
    }
    this.drawAim(aim, camera, dial, may, dt);
  }

  // A release's `done` for Engine.frame where the throw may be computed in slices
  // (sliceable), else null (computed whole at the release, as before). The throw to go's
  // batons are never sliced: each is one baton at the king, cheap whole, and a blind one
  // is sealed at its release (sealHeld).
  releaseSliced() {
    if (!this.sliceable()) return null;
    if (this.racing) return (full: any) => this.raceLanded(full);
    return (full: any) => this.releaseLanded(full);
  }

  // A race's sliced throw complete (engine 4.0.6): its recording to the flight waiting
  // for it, then the actions of the frame that released it, in order, each with its own
  // hash; the throw's (false in that frame) is the one its completion gives.
  raceLanded(full: Record<string, any> | null) {
    const p = this.play?.pending ? this.play : null;
    if (p && full?.recording) this.fillPlayback(full.recording);
    const held = this.raceSlicedActs;
    this.raceSlicedActs = null;
    if (!held) return;
    held.actions.forEach((a: Action, i: number) => {
      const own =
        held.hashes[i] === false
          ? (full?.hash ?? null)
          : held.hashes[i] || null;
      if (held.sent) this.track(a, own);
      else this.emit(a, own);
    });
    this.raceSeen();
  }

  // A sliced release complete: `full` is the release's own answer (its recording, need,
  // aim, camera), as frame gave it unsliced. The playback takes the recording, then the
  // action is emitted as the release did before.
  releaseLanded(full: Record<string, any>) {
    const p = this.play?.pending ? this.play : null;
    if (p && full?.recording) this.fillPlayback(full.recording);
    else if (p) {
      // a baton to go with the other side's still to come: nothing plays yet
      this.dropPending();
      this.emit(full?.action);
      this.enter(this.engine.view());
      return;
    }
    this.emit(full?.action);
  }

  // STAND (src/game/stand-pad.ts): pressed, dragged, let go at (fx, fy) on
  // its picture of the line, or cancelled. The place is kept and aimFrame
  // sends it once a frame (applyStand) as the engine's setStance, the same
  // call a drag of the thrower on the pitch makes. The ground the picture
  // shows is fixed at the press, so it never shifts under the finger.
  // Returns false when the press is not taken.
  // The player has started to aim (a press on the pitch, the meter or a tray plate,
  // a slider, STAND or an aim key): the last throw's verdict goes at once, so it never
  // stands over what is aimed at (docs/SYSTEM.md "The verdict").
  // A cue that waited for the verdict (showCard) goes with it: the player is already
  // aiming, and a press would have dropped it had it been up.
  aimInput() {
    if (this.phase === "aim" && this.result && this.mayAct()) {
      this.result.age = Math.max(this.result.age, tune.flagFor);
      this.cardWait = false;
    }
  }

  handLocked() {
    return (
      this.handLook &&
      (!!this.lesson || !!this.timedSwing || !!this.pendingHand)
    );
  }

  standAt(fx: number, fy: number, phase: string) {
    if (this.handLocked()) return false;
    this.aimInput();
    if (phase === "down") {
      if (this.phase !== "aim" || !this.mayAct() || this.modal) return false;
      this.sound?.unlock();
      this.nudge.input();
      this.standDrag = { span: standSpan(this.out?.aim), fx, fy, dirty: true };
      return true;
    }
    const d = this.standDrag;
    if (!d) return false;
    if (phase === "cancel") {
      this.standDrag = null;
      return true;
    }
    d.fx = fx;
    d.fy = fy;
    d.dirty = true;
    if (phase === "up") {
      this.applyStand();
      this.standDrag = null;
      this.standPeekUntil = performance.now() + tune.standPeek * 1000;
    }
    return true;
  }

  applyStand() {
    const d = this.standDrag;
    if (!d || !d.dirty) return;
    d.dirty = false;
    if (this.phase !== "aim" || !this.mayAct()) return;
    const g = groundAt(d.span, d.fx, d.fy);
    this.aimResult(this.engine.setStance(g.x, g.y));
  }

  // STAND's arrow keys: a step along the line (dx) or up and back (dy), m.
  standStep(dx: number, dy: number) {
    if (this.handLocked()) return;
    this.aimInput();
    if (this.phase !== "aim" || !this.mayAct() || this.modal) return;
    this.nudge.input();
    const t = this.out?.aim?.thrower;
    if (!t) return;
    this.aimResult(this.engine.setStance(t.x + dx, t.y + dy));
    this.standPeekUntil = performance.now() + tune.standPeek * 1000;
  }

  // The held keys of `aim` or `stand` (src/game/inputs.ts keyRows) as a step.
  keyAxes(what: string) {
    const held = (dir: string) =>
      keysFor(what + dir).some((c) => this.keys.has(c));
    const dx = (held("Right") ? 1 : 0) - (held("Left") ? 1 : 0);
    const dy = (held("Up") ? 1 : 0) - (held("Down") ? 1 : 0);
    return dx || dy ? { dx: dx * tune.keyMove, dy: dy * tune.keyMove } : ZERO;
  }

  // A step of ARC or TILT/SPIN (R/F, Q/E, PageUp/PageDown on a slider), or with
  // `fine` a tick (an arrow key on a slider) where the engine has ticks (0.9 on,
  // `aim.controls`); an older engine steps.
  planStep(what: string, step: number, fine = false) {
    if (this.handLocked()) return;
    this.aimInput();
    if (this.phase !== "aim" || !this.mayAct()) return;
    this.nudge.input();
    const aim = this.out?.aim;
    const kubb = aim?.projectile === "kubb";
    const c = fine ? controlOf(aim?.controls, what, kubb) : null;
    const r = c
      ? this.setControl(what, kubb, (c.value ?? c.default) + step * c.tick)
      : what === "arc"
        ? this.engine.stepArc(step)
        : this.engine.stepSide(step);
    if (r && r.aim) this.out = { ...this.out, aim: r.aim, camera: r.camera };
  }

  // A value for ARC, TILT or SPIN, any in range (engine 0.9 on; it clamps).
  setControl(what: string, kubb: boolean, v: any) {
    if (what === "arc") return this.engine.setArc(v);
    return kubb ? this.engine.setSpin(v) : this.engine.setTilt(v);
  }

  // Is the side view (the engine's plan view) wanted this frame?
  planWanted(now = performance.now()) {
    return (
      this.planHeld ||
      this.planOpen ||
      !!this.slide ||
      now < this.slidePeekUntil
    );
  }

  // A throw begins (a press on the meter, its finger track or throw zone):
  // the side view goes at once, an open plate's and the half second after a
  // slider's. The engine takes no swing while the plan view is wanted
  // (session/throw aimFrame), so a throw started right after a slider was
  // let go would lose its backswing otherwise. (A press outside the tray has
  // already closed an open plate: tray.js.)
  planOff() {
    if (this.planOpen) this.hud.tray.setOpen(null);
    this.planOpen = false;
    this.slidePeekUntil = 0;
  }

  // A plate opened or closed in the tray (key: "arc", "side", "stand" or
  // null): ARC open is the side view, until it closes.
  plateOpened(key: string | null) {
    this.aimInput();
    this.sound?.unlock();
    this.nudge.input();
    this.planOpen = key === "arc";
  }

  // A Backyard side of several by its players' names, read from the match's start
  // (the saved seats), kept while the start is the same.
  sideNames() {
    const start = this.trail?.start ?? null;
    if (this._sides?.start !== start || this._sides.code !== language.code)
      this._sides = {
        start,
        code: language.code,
        names: start ? sideNamesOf(start) : null,
      };
    return this._sides.names;
  }

  // The side this browser plays where it plays one (the strip puts it at the left),
  // else null (watching, or both sides on one device). The side it plays in a match
  // (`localSide`, from main and the pitch) first: a host's seat may control both
  // sides (standing in for a player who left) yet the host plays one (Codex on web
  // PR #473); else the one side its seat controls.
  mySide() {
    if (this.mode === "match" && this._localSide) return this._localSide;
    const sides = this.seat?.sides;
    return Array.isArray(sides) && sides.length === 1 ? sides[0] : null;
  }

  // One side of the score strip (hud.ts updateStrip): { face, name }, with `said` for a
  // side of several, its name in a sentence. A side of
  // several is "Us" or "Them" (its players' names while watching); against the
  // computer its side is its level's bot; your side's face is your avatar when you
  // are signed in. face null is a guest's. A replay plays no side, so there the
  // match's "Computer" side is its level's bot too, as the end card names it (web 3.2.4;
  // Jamie, 2026-12-17: "show the bot's name and face in the web's solo replay").
  sideLook(X: string) {
    const team = this.need?.teams?.[X] ?? sentence`Team ${X}`;
    const mine = this.mySide();
    const many = this.sideNames()?.[team];
    // a bot's side by the match's lineup (end-sides.ts soloSides), never by this
    // seat's leave to run the computer's turns, which every host has (Codex on web PR
    // #473); the bot by its level there
    const bot =
      this.mode === "match" &&
      ((!!mine && X !== mine) || (!mine && team === "Computer"))
        ? this.lineupBot(X)
        : null;
    const cpu = !!bot;
    const face = cpu
      ? { bot: bot?.bot ?? "club" }
      : X === mine && profileSignedIn()
        ? { card: { king: profileKing() } }
        : this.mode === "match" && !many
          ? (this.sideFace?.(X) ?? null)
          : null;
    // a side of several, the Backyard's or a shared pitch's
    const several = this.mode === "match" && this.lineup(X).length > 1;
    const name = several
      ? mine
        ? X === mine
          ? phrase("Us")
          : phrase("Them")
        : (many ?? team)
      : cpu
        ? bot.name || botName(bot.bot ?? "club")
        : (X === mine && profileName()) || team;
    if (!several) return { face, name };
    // the same side in a sentence ("Your side wins", never "Us wins")
    const said = mine
      ? X === mine
        ? phrase("Your side")
        : phrase("The other side")
      : team;
    return { face, name, said };
  }

  // Who is on side X of this match, as it started (end-sides.ts soloSides).
  lineup(X: string) {
    const start = this.trail?.start;
    if (this.lineupFor !== start) {
      this.lineupFor = start;
      this.lineupSides = start ? soloSides(start, { name: "" }) : null;
    }
    return this.lineupSides?.[X] ?? [];
  }

  // The first bot on side X, where it plays first there ({ name, bot }), or null.
  lineupBot(X: string) {
    const p = this.lineup(X)[0];
    return p?.bot ? p : null;
  }

  // Where this browser's own throw is (the steps and the hint, hud.ts): "throw"
  // before it starts, "power" while the ring comes down for the power tap (today:
  // the pull), "release" while it swings back up for the release tap. The one
  // place the steps read the throw's state.
  throwStep() {
    const stroke = this.timedSwing;
    if (!stroke) return "throw";
    return stroke.phase === "swing" ? "release" : "power";
  }

  // The last stroke's own word while it shows (timed.ts timedWords: TOO LATE, TOO
  // EARLY), for the hint; null otherwise.
  throwWord() {
    const last = this.timedLast;
    if (this.timedSwing || !last?.words) return null;
    // the hand says what was missed itself; the button stays THROW
    if (this.throwHand && last.letDown) return null;
    return performance.now() - last.at < 3000 ? last.words : null;
  }

  // The header's height as the page draws it (hud.ts): the minimap stands
  // under it (layout.ts minimapBox), so a new height lays the screen out again.
  setRailH(h: number) {
    if (!(h > 0) || h === this.railH) return;
    this.railH = h;
    if (this.W) this.resize();
  }

  // A plan slider (src/game/plan-sliders.ts): pressed, dragged, let go at f
  // on its track, or cancelled (hidden while held). Nothing reaches the engine here: aimFrame applies the
  // latest place once a frame (applySlide), so a fast drag costs one engine
  // call a frame at most. Returns false when the press is not taken.
  planSlide(what: string, f: number, phase: string) {
    if (this.handLocked()) return false;
    this.aimInput();
    if (phase === "down") {
      if (this.phase !== "aim" || !this.mayAct() || this.modal) return false;
      this.sound?.unlock();
      this.nudge.input();
      this.slide = { what, f, dirty: true };
      this.slideLast = what;
      return true;
    }
    if (!this.slide || this.slide.what !== what) return false;
    if (phase === "cancel") {
      // the slider went away under the finger (MENU, a throw): the plan
      // stays where the last frame left it, and no peek
      this.slide = null;
      return true;
    }
    this.slide.f = f;
    this.slide.dirty = true;
    if (phase === "up") {
      this.applySlide();
      this.slide = null;
      this.slidePeekUntil = performance.now() + tune.slidePeek * 1000;
    }
    return true;
  }

  // The held slider's place, to the engine. Engine 0.9 on gives each control's
  // range (`aim.controls`) and takes any value in it: setArc, setTilt, setSpin.
  // Before 0.9, ARC is setArc's release, a continuous value; TILT and SPIN have
  // only steps (stepSide), so the nearest detent is reached by the steps between
  // it and the plan's own.
  applySlide() {
    const sl = this.slide;
    if (!sl || !sl.dirty) return;
    sl.dirty = false;
    if (this.phase !== "aim" || !this.mayAct()) return;
    const aim = this.out?.aim;
    const kubb = aim?.projectile === "kubb";
    const c = controlOf(aim?.controls, sl.what, kubb);
    let r: any = null;
    if (c) r = this.setControl(sl.what, kubb, valueAt(c, sl.f));
    else if (sl.what === "arc") r = this.engine.setArc(releaseAt(sl.f));
    else {
      const d = sideStepAt(sl.f, kubb) - sideStepOf(aim?.plan, kubb);
      if (d) r = this.engine.stepSide(d);
    }
    if (r && r.aim) this.out = { ...this.out, aim: r.aim, camera: r.camera };
  }

  // ---------- playback ----------

  // rec null: a throw in flight (engine 1.7.0's sliced throws), drawn from what is
  // computed (shownAt) until its recording comes (fillPlayback): no knocks, bursts or
  // length yet.
  startPlayback(
    rec: Record<string, any> | null,
    local: boolean,
    out: any = null,
  ) {
    this.liftState = null;
    const pending = !rec;
    const ordinal =
      local && out?.action ? learning.released(this, out.action) : null;
    if (!pending) learning.landed(ordinal, rec!.result);
    rec ??= { timeline: {}, duration: Infinity };
    const tl = rec.timeline || {};
    const pid = rec.projectile && rec.projectile.id;
    this.play = {
      rec,
      ordinal,
      pending,
      local,
      // the computer's throw (solo: played at the speed button's pace)
      cpu: !local && !!this.need?.cpu,
      t: 0,
      done: false,
      hold: 0,
      // the throw's sounds in the scene's voices (src/game/sound.ts cuesOf)
      knocks: cuesOf(tl, pid, this.viewData?.scene),
      ki: 0,
      bursts: (tl.bursts || []).map((b: Record<string, any>) => ({
        ...b,
        realAt: null,
      })),
      slow: false,
      last: null,
      // reduced motion: the end camera held for the whole throw (held-end.ts)
      heldEnd: null,
    };
    this.stage.watch(rec);
    this.lens = null;
    this.phase = "play";
    this.planOff();
    this.slide = null;
    this.standDrag = null;
    this.timedSwing = null;
    this.touchSamples.length = 0;
    this.result = null;
  }

  // The recording of the throw in flight, now it is complete: its knocks, bursts and
  // length from it, as startPlayback takes them. A knock whose time is already shown
  // sounds now, once; a burst whose start is past starts now (playFrame).
  fillPlayback(rec: Record<string, any>) {
    const p = this.play;
    if (!p?.pending) return false;
    const tl = rec.timeline || {};
    const pid = rec.projectile && rec.projectile.id;
    p.rec = rec;
    learning.landed(p.ordinal, rec.result);
    p.pending = false;
    p.knocks = cuesOf(tl, pid, this.viewData?.scene);
    p.ki = 0;
    while (p.ki < p.knocks.length && p.knocks[p.ki].t < p.t) p.ki += 1;
    if (p.ki > 0 && !this.quiet && !p.skipped) {
      this.sound?.cue(p.knocks[p.ki - 1], this.viewData?.scene);
      this.ownKnockAt = performance.now();
    }
    p.bursts = (tl.bursts || []).map((b: Record<string, any>) => ({
      ...b,
      realAt: null,
    }));
    this.stage.watch(rec);
    if (p.skipWanted) this.skip();
    return true;
  }

  // A recording for the playback: the throw in flight's, or a new playback.
  landPlayback(rec: Record<string, any>, local: boolean) {
    if (!this.fillPlayback(rec)) this.startPlayback(rec, local);
  }

  // The throw in flight turned out to have nothing to play (a refused action, a baton
  // to go waiting for the other's): no playback.
  dropPending() {
    if (!this.play?.pending) return;
    this.play = null;
    this.phase = "idle";
  }

  // The playback at its time, as it is drawn: the engine's showAt, but for reduced
  // motion, which holds the other side's end camera at its first frame's for the whole
  // throw (engine 1.4.1 turns it toward the projectile; held-end.ts).
  shownAt(p: Record<string, any>) {
    const r = holdEnd(this.engine.showAt(p.t), p.heldEnd, {
      reduced: this.reduced,
      first: () => this.engine.showAt(0)?.camera,
    });
    p.heldEnd = r.held;
    return r.shown;
  }

  // A watcher (an observer, a member with no side) with others' actions waiting behind
  // the one playing plays it skipped, until it is within one throw of live, then at
  // full length again: players SKIP and move on, and a watcher who played every throw
  // through fell turns behind (QA, 2026-11-22). Behind, it skips the rest after the
  // throw and the raises it would watch too, and takes the next action without
  // waiting for its aim to play out (src/net/pitch.ts drain): a watcher who skipped
  // only the throws still fell behind players who skip everything (playtest
  // 2026-12-19, "I was on turn 12 and the players were on turn 14"). Players are never
  // hurried.
  watcher() {
    return !(
      this.mode !== "match" ||
      this.localSide ||
      this.seat?.sides?.length
    );
  }

  catchingUp() {
    if (!this.watcher()) return false;
    return (this.backlogOf?.() ?? 0) + this.queue.length > 0;
  }

  // ---------- a race (a mode's `pace: "race"`, docs/MODES.md) ----------

  // Every player throws at once in a lane of their own, against the race's clock: ms
  // since GO, negative in the countdown. A shared pitch gives the clock from the
  // server's stamps (raceSince); against the computer it runs from when this page
  // started the race, or from where this lane had got to in a race resumed.
  get racing() {
    return this.mode === "match" && this.modeHost?.pace === "race";
  }

  raceStart(resumed = false) {
    this.raceGo = null;
    this.racePausedAt = null;
    this.raceAway = false;
    this.raceCovered = false;
    this.raceRushing = false;
    this.raceRushJob = false;
    if (!this.racing) return;
    const v = this.engine.need()?.variant;
    this.raceCountdown = v?.countdown ?? 3000;
    // A bot can have committed a later throw while the player aimed.
    // Never resume a local race before the latest recorded action. A
    // shared pitch continues to use its own server clock in raceNow.
    const last = resumed
      ? Math.max(-1, ...Object.values(v?.lanes ?? {}).map((l) => l.clock ?? -1))
      : -1;
    this.raceGo = performance.now() - (last >= 0 ? last : -this.raceCountdown);
  }

  raceNow() {
    // a shared pitch: ms since its start on the server's clock, less the count to GO
    const since = this.raceSince?.();
    if (since != null && Number.isFinite(since))
      return Math.floor(since - (this.raceCountdown ?? 3000));
    if (this.raceGo == null) return null;
    return Math.floor((this.racePausedAt ?? performance.now()) - this.raceGo);
  }

  // A race against the computer whose player is done (out, the end shown at once): the
  // computers' lanes run on to the end faster than the clock, RACE_RUSH_MS more of the
  // race at a time, through the engine's cpuPlay once it says only computers are racing
  // (`computersOnly`, engine 4.0.8): each throw is the one it would have been live, in the
  // same order, so the match comes out the same. A shared pitch's race keeps its clock
  // (false).
  raceRush() {
    if (this.raceSince || !this.racing || this.raceGo == null) return false;
    if (this.racePausedAt != null) this.raceResume();
    this.raceRushing = true;
    return true;
  }

  // A race against the computer held while the page is away (a call, another app), until
  // the player says to go on. Whether it paused.
  racePause() {
    if (!this.raceStop()) return false;
    this.raceAway = true;
    return true;
  }

  // Each frame: the same race held while the menu or any sheet covers it (`modal`), and
  // going on with the last one closed, unless it is held for the page too.
  raceHold() {
    if (this.modal > 0) {
      if (!this.raceCovered) this.raceCovered = this.raceStop();
    } else if (this.raceCovered) {
      this.raceCovered = false;
      if (!this.raceAway) this.raceResume();
    }
  }

  // The race's clock stops, the computer waits, a throw in the air hangs there (tick) and a
  // swing under way is let go, its baton still in hand. Its times are only this device's own
  // (a shared pitch's clock is the server's, and it never pauses, not even before the
  // server has answered its start: `raceSince` is there and says null). Whether it is stopped.
  raceStop() {
    if (this.racePausedAt != null) return true;
    if (!this.racing || this.raceGo == null || this.raceSince) return false;
    if (this.need?.kind === "over") return false;
    // the person done, the computers running out the rest: nothing to hold for
    if (this.raceRushing) return false;
    this.racePausedAt = performance.now();
    this.timedSwing = null;
    this.cancelSwipe?.();
    return true;
  }

  // The player says to go on after the page was away: at once, or when what covers the race
  // has closed.
  raceBack() {
    this.raceAway = false;
    if (!this.raceCovered) this.raceResume();
  }

  // The race paused goes on from the time it stood at, whatever held it.
  raceResume() {
    this.raceAway = false;
    this.raceCovered = false;
    if (this.racePausedAt == null) return;
    this.raceGo! += performance.now() - this.racePausedAt;
    this.racePausedAt = null;
  }

  // A frame of the race while this device does not aim (its own throw playing, its lane
  // done, the photo): the computer's lanes throw, a mark or the close goes when due. Every
  // frame of a race is given a slice (engine 4.0.12): the computers' throws are worked out
  // ahead of their time, a little a frame, so none stops the picture, a swing or a flight.
  raceTick(dt: number) {
    if (this.need?.kind === "over") return;
    if (this.raceRushing && this.raceRushOn()) return;
    const now = this.raceNow();
    if (now == null) return;
    const out = this.engine.frame(
      { dt, at: this.stamp(), now },
      this.sliceable() ? () => {} : null,
    );
    const acts = out.actions ?? [];
    acts.forEach((a: Action, i: number) =>
      this.emit(a, out.hashes?.[i] || null),
    );
    if (acts.length || out.landed || this.raceMoved(out.need)) this.raceSeen();
  }

  // The rush's next stretch of the race, in slices of the frames to come (tick; whole in a
  // hidden tab). False, and nothing done, while a person is still racing or this
  // lane's last throw still plays.
  raceRushOn() {
    if (this.phase === "play") return false;
    if (this.engine.need()?.variant?.computersOnly !== true) return false;
    this.raceGo! -= RACE_RUSH_MS;
    const done = (r: Record<string, any>) => {
      this.raceRushJob = false;
      const steps = r?.steps ?? [];
      for (const st of steps) this.emit(st.a, st.h || null);
      if (steps.length) this.raceSeen();
      // the rush ends with the race: the clock stands where it closed
      if (r?.need?.kind === "over") this.raceRushing = false;
    };
    const r = this.engine.cpuPlay(
      { now: this.raceNow(), at: this.stamp() },
      this.sliceable() ? done : null,
    );
    if (r?.inFlight && !r.flight?.done) this.raceRushJob = true;
    else done(r);
    return true;
  }

  // Another lane's action, or the host's: taken whole, never played back here (this
  // screen shows this lane's throws), and the aim in hand left as it is.
  raceRemote(action: Action, trust: any) {
    const r =
      trust && this.engine.has?.("applyFrom")
        ? this.engine.applyFrom({
            a: action,
            from: trust.from,
            ctx: trust.ctx,
            check: true,
          })
        : this.engine.apply(action);
    if (r && r.ok === false) return r;
    this.track(action);
    this.raceSeen();
    return r;
  }

  // A race the pitch plays (src/modes/served.ts): this page has its own lane's throws, and
  // is told the rest.
  get servedRace() {
    return !!this.seat?.served && this.racing;
  }

  // One of the pitch's acts, or a lane as it is after a refusal. The view is read again
  // only when it changed something: an answer to a throw made here seldom does. One that
  // comes while a throw is worked out waits in the engine until it is (raceLanded).
  raceTake(act: Record<string, any>) {
    const r = this.engine.take(act);
    if (act.a && this.trail?.kind === "match") {
      crumb("play", act.a.type);
      this.trail.actions.push(act.a);
      this.trail.hashes.push(null);
    }
    if (r?.changed) this.raceSeen();
    return r;
  }

  // A throw of this page's the pitch has not answered, on the state just taken from it.
  raceAgain(action: Action) {
    if (this.engine.job) return;
    const r = this.engine.apply(action);
    if (r?.ok !== false) this.raceSeen();
  }

  // This device's own race action the pitch refused for its seq, applied again
  // unchanged after the other lanes' (lanes commute) and committed anew. { ok, why? }.
  reapplyRace(action: Action) {
    if (!this.racing || this.engine.job) return { ok: false, why: "busy" };
    const r = this.engine.apply(action);
    if (r && r.ok === false) return r;
    this.emit(action);
    // the wood where it lies: the flight the adopt cut short is not flown again (an
    // apply's answer is not a frame's, which a playback is made from), and the lane
    // waits for its result as after any throw
    this.play = null;
    this.enter(this.engine.view());
    // with no throw of this lane's to aim it waits, never a playback with nothing
    // playing (which would hold off the seat's refresh, src/net/pitch.ts refreshSeat)
    if (this.phase === "play") this.phase = "wait";
    this.seeLanes(this.engine.view());
    return r;
  }

  // Whether the race went on to its next part with no action (the count, GO, the limit).
  raceMoved(need: Need) {
    const a = need?.variant;
    const b = this.need?.variant;
    return !!a && (a.phase !== b?.phase || need.kind !== this.need?.kind);
  }

  // The other lanes' pieces, and the frame the engine gave them in: this side's own once it
  // looks on (applySideView), the thrower's until then.
  seeLanes(view: View) {
    this.raceLanes = view.lanes ?? null;
    this.raceFrame = view.view === "B" ? "B" : "A";
  }

  // The race moved on (another lane threw, the race was decided): its view to the mode
  // and the other lanes' pieces, without touching the aim in hand or the throw playing.
  raceSeen() {
    const view = this.engine.view();
    this.seeLanes(view);
    const n = view.need;
    if (
      // (a playback this lane's: "play" with none is a race that moved on under it)
      (this.phase === "play" && this.play) ||
      (this.phase === "aim" && n.kind === this.need?.kind)
    ) {
      if (this.phase === "aim") this.need = n;
      this.modeHost?.enter(n);
      return;
    }
    this.enter(view);
  }

  // A race's pace for this playback (a mode's `pace: "race"`, docs/MODES.md "The
  // module"): your own throw, its flight at the speed you threw it, then the settle
  // fast (racePlayRate), with no slow motion and no rest after it, so the next aim
  // opens as soon as the wood is still.
  racePace(p: any = this.play) {
    return !!p?.local && this.modeHost?.pace === "race";
  }

  skip() {
    let p = this.play;
    if (!p || this.racing) return;
    // a throw in flight has no length until it is computed: skipped once its recording
    // comes, still in slices (fillPlayback); a hidden tab's quiet step finishes it now
    if (p.pending) {
      if (!this.quiet && this.engine.job) {
        p.skipWanted = true;
        return;
      }
      this.engine.finish();
    }
    p = this.play;
    if (!p || p.pending) return;
    p.t = p.rec.duration;
    p.knocks.length = 0;
    for (const b of p.bursts) b.realAt = -1;
    p.skipped = true;
    this.stage.clear();
  }

  playFrame(dt: number, now: number) {
    let p = this.play;
    // (nothing playing: the view as it stands)
    if (!p) {
      this.phase = "idle";
      return this.enter(this.engine.view());
    }
    // a throw in flight whose job is gone (the session was replaced under it): nothing
    // will complete it
    if (p.pending && !this.engine.job) {
      this.dropPending();
      return this.enter(this.engine.view());
    }
    if (this.quiet && !p.skipped) this.skip();
    else if (!p.skipped && !p.local && this.catchingUp()) this.skip();
    p = this.play;
    if (!p) return;
    if (!p.done) {
      const s = this.shownAt(p)!;
      // in flight with nothing computed to draw yet: the pitch as it stood. So too the
      // first moments of the other side's throw while it is computed, when a watch camera
      // is on (engine 1.13.2): a throw in flight comes with the end camera until its
      // recording is there, and a frame or two of it before the cut to the watch camera
      // would flicker
      const waitWatch =
        s.provisional &&
        (p.watchWaited ?? 0) < tune.watchWait &&
        s.camera?.kind === "end" &&
        !this.wide &&
        !this.reduced &&
        !!this.watchMode &&
        !!this.localSide;
      // (the wait is counted apart from the playback's time, which stands still in it)
      if (waitWatch) p.watchWaited = (p.watchWaited ?? 0) + dt;
      if (s.pending || waitWatch) {
        if (p.last?.camera && !this.quiet) this.drawPlay(p.last, now);
        else if (!this.quiet) this.drawStill();
        return;
      }
      p.last = s;
      if (!this.quiet) this.stage.observe(s.items, p.t);
      // a race's pace (a mode's `pace: "race"`, docs/MODES.md): no slow motion
      const race = this.racePace(p);
      p.slow = !race && s.speed < 0.99;
      // the knocks: one each, at each piece's first touch (and, where the scene
      // has one, the floor's sound at each strike on the ground)
      // (the index moves outside the call: with no sound, `?.` would skip it and the
      // loop would never end)
      while (p.ki < p.knocks.length && p.knocks[p.ki].t <= p.t) {
        const knock = p.knocks[p.ki++];
        this.sound?.cue(knock, this.viewData?.scene);
        this.ownKnockAt = performance.now();
      }
      for (const b of p.bursts) {
        if (b.realAt === null && p.t >= b.start) {
          b.realAt = now;
          if (b.kind === "king") this.sound?.king(this.viewData?.scene);
          // the king toppled: the pitch shakes, KING!, a buzz (src/game/king-moment.ts);
          // not one taken back (it stood up again), nor in the throw to go
          if (
            b.kind === "king" &&
            !b.takenBack &&
            !p.rec?.result?.togo &&
            !this.quiet
          )
            kingMoment({
              canvas: this.canvas,
              host: this.ui,
              reduced: this.reduced,
            });
        }
      }
      if (s.done) {
        p.done = true;
        const r = p.rec.result || {};
        if (this.hand4) {
          const line = p.local && this.lastLine;
          this.comparison =
            line && !r.down && !r.togo
              ? {
                  ...line,
                  contact: p.rec.timeline?.firstContact,
                  hint: correction(line, r),
                }
              : null;
          this.lastLine = null;
        }
        // the throw to go's: who goes first, or throw again, and how near each was
        const tg = r.togo
          ? togoWords(
              r,
              // (a mode's sides by the names its own score has, and the computer's side by
              // its bot's, as the header names it)
              Object.fromEntries(
                ["A", "B"].map((X) => {
                  const team = this.need?.teams?.[X];
                  return [
                    X,
                    this.modeHost || team === "Computer"
                      ? (this.sideLook(X).said ?? this.sideLook(X).name)
                      : team,
                  ];
                }),
              ),
              this.modeHost?.mod.togo?.won,
            )
          : null;
        this.result = {
          flag: tg ? tg.flag : flagFor(r),
          verdicts: r.togo
            ? (r[this._localSide]?.verdicts ?? null)
            : p.local
              ? r.verdicts
              : null,
          restText: tg ? tg.rest : r.restText,
          age: 0,
        };
      } else {
        p.t += dt * (race ? racePlayRate(p) : s.speed || 1);
        // a throw in flight: the picture never runs ahead of what is computed; past it
        // the newest computed frame holds (showAt's `held`) until more is
        if (s.provisional && Number.isFinite(s.computed))
          p.t = Math.min(p.t, s.computed);
      }
    } else {
      p.hold += dt;
      p.slow = false;
      this.stage.tick(dt);
      const burstsLive = p.bursts.some(
        (b: Record<string, any>) =>
          b.realAt > 0 && (now - b.realAt) / 1000 < burstLength(b.kind),
      );
      // the calm rest is for a watcher: a hidden tab keeps the match's
      const race = this.racePace(p);
      const rest = race
        ? 0
        : (!this.quiet && this.zen?.holdAfter) || tune.holdAfter;
      // a watcher behind (catchingUp) takes no rest after a throw it skipped
      const behind = p.skipped && !p.local && this.catchingUp();
      // (a race waits for no burst either: the next aim opens under it)
      if ((p.hold >= rest || behind) && (race || !burstsLive))
        return this.endPlayback();
    }
    const s = p.last;
    if (s?.camera && !this.quiet) this.drawPlay(s, now);
  }

  endPlayback() {
    const p = this.play;
    this.play = null;
    this.phase = "idle";
    const v = this.engine.view();
    // the kubbs the engine raised itself before the next throw (Raising: Automatic, the
    // computer's own raises, watching the computer) are watched being raised
    const clips = this.settledLifts(p, v);
    if (clips.length) {
      this.startLifts(clips, liftPace(clips.length), v, !!p?.cpu);
      return;
    }
    this.enter(v);
    // actions that came in while the throw played
    while (
      this.queue.length &&
      this.phase !== "play" &&
      !this.modeHost?.holding
    ) {
      this.applyRemote(this.queue.shift());
    }
    // a practice press made while the throw played (whilePlaying)
    const after = this.afterPlay;
    this.afterPlay = null;
    if (after && this.phase === "aim") after();
    else this.lessonDone?.(p?.rec?.result?.down);
  }

  // The engine's own raises between the throw just played and the next, as clips, from
  // the engine's `setup.settled` (lift.ts settledClips); the page never works them out
  // by turning the pitch itself. Since engine 0.17.0 each entry carries its own
  // surroundings (`others`, `king`), drawn as given; `around` (the view's items where
  // they are in the list's frame, else the king alone) is for an entry without them.
  settledLifts(p: Record<string, any>, v: any) {
    const n = v?.need;
    if (!p || n?.kind !== "throw" || !this.watchLifts()) return [];
    const st = n.setup?.settled;
    if (!st?.list?.length) return [];
    const items = v.items || [];
    const world =
      !!this.wide &&
      st.list.every((e: Record<string, any>) => e.frame === "world");
    // the stakes stand alike in either frame (lift.ts); the king on the centre likewise
    const around = world
      ? items
      : items.filter(
          (it: Record<string, any>) => it.id === "king" || it.kind === "stake",
        );
    return settledClips(st, {
      around,
      reduced: this.reduced,
      heightAt: (frame: string, x: number, y: number) =>
        terrainView(this.pitch, frame)?.height(x, y) ?? 0,
    });
  }

  // ---------- raise and punishment ----------

  raiseAt(x: number, y: number) {
    const n = this.raiseNeed();
    let best: any = null,
      bd = 0.45;
    (n.ends || []).forEach((e: Record<string, any>, i: number) => {
      const d = Math.hypot(e.pose.x - x, e.pose.y - y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  // The lying kubb as drawn on the raise screen (CSS px), or null.
  raiseShape() {
    const n = this.raiseNeed();
    if (!n || n.kind !== "raise") return null;
    return raiseGeometry(this.view, raiseCam(n), n, this.shownTerrain());
  }

  // Engine 1.4 (raise in any order): the lying kubb, other than the one picked, drawn
  // under (x, y), or null. Its id becomes the one picked (raiseKubb).
  otherLyingAt(x: number, y: number) {
    const n = this.raiseNeed();
    if (n?.kind !== "raise" || !Array.isArray(n.lying)) return null;
    const cam = raiseCam(n);
    for (const e of n.lying) {
      if (!e?.id || e.id === (this.raiseKubb ?? n.kubb)) continue;
      const g = raiseGeometry(
        this.view,
        cam,
        raiseNeedFor(n, e.id) as RaiseNeed,
        this.shownTerrain(),
      );
      if (onKubb(g, x, y)) return e.id;
    }
    return null;
  }

  // Which end a tap at (x, y) means: a number's own circle, the drawn kubb (the end
  // nearer the tap), a number within reach, a finger's width round the kubb
  // (raise-touch.ts pickEnd, the order engine 1.4.1's close raise camera wants), or near
  // an end's footprint on the ground. null for a tap on none of them.
  raisePick(x: number, y: number) {
    const i = pickEnd(this.raiseShape(), this.endPoints(), x, y);
    if (i != null) return i;
    const p = this.ground(x, y, raiseCam(this.raiseNeed()));
    return p ? this.raiseAt(p.x, p.y) : null;
  }

  // A tap or a drag let go on end i: stand it there, or, when the rules
  // refuse that end, light the one they allow for a moment and send nothing.
  raiseTap(i: number) {
    const pick = allowedEnd(this.raiseNeed(), i);
    if (pick.ok) return this.raise(pick.i);
    if (pick.i != null)
      this.raiseHint = {
        i: pick.i,
        until: performance.now() + raiseTune.hintMs,
      };
    return null;
  }

  // A drag that started on the kubb: tip it up toward the end the finger
  // moves to (never toward a refused end: that lights the allowed one).
  raiseDragTo(p: Record<string, any>) {
    const g = p.raiseShape;
    const d = dragOf(g, p.x0, p.y0, p.x, p.y);
    const n = this.raiseNeed();
    if (n.ends[d.i]?.ok === false) {
      this.raiseDrag = null;
      this.raiseSel = null;
      const pick = allowedEnd(n, d.i);
      if (pick.i != null)
        this.raiseHint = {
          i: pick.i,
          until: performance.now() + raiseTune.hintMs,
        };
      return;
    }
    this.raiseDrag = d;
    // past half way the footprint it will stand on is lit
    this.raiseSel = d.t >= raiseTune.stand ? d.i : null;
  }

  // Stand the kubb on end i (an index into need.ends), or the engine's own
  // choice with null.
  raise(
    i: number | null,
    { watch = false, lead = 0 }: { watch?: boolean; lead?: number } = {},
  ) {
    const before = this.need;
    const n = this.raiseNeed();
    if (this.phase !== "raise") return;
    if (this.modeHost?.holding) return { ok: false, why: "wait" };
    let action: Action;
    // AUTO on engine 1.4: the kubb picked, on the engine's choice of end (an
    // unnamed raise would stand the engine's first lying kubb instead)
    if (i == null)
      action =
        Array.isArray(n.lying) && n.kubb != null
          ? { type: "raise", kubb: n.kubb }
          : { type: "raise" };
    else {
      const end = n.ends[i];
      if (!end || end.ok === false) return;
      if (Array.isArray(n.lying)) {
        // engine 1.4: the kubb picked and its end, by name (any order)
        action = { type: "raise", kubb: n.kubb, which: end.which };
      } else {
        const ci = (n.choices || []).findIndex(
          (c: Record<string, any>) => c.which === end.which,
        );
        action = { type: "raise", choice: ci >= 0 ? ci + 1 : undefined };
      }
    }
    const at = this.stamp();
    if (at) action.at = at;
    const r = this.engine.apply(action);
    if (r.ok === false) {
      // a team-mate raised that kubb first (a pitch): the raise as it now stands
      if (r.why === "not lying" || r.why === "not raising") {
        this.raiseKubb = null;
        this.enter(this.engine.view());
      }
      return r;
    }
    this.raiseKubb = null;
    this.emit(action);
    // an automatic raise is watched (lift.ts); one by hand was already seen
    if (watch) this.showAction(before, action, this.engine.view(), { lead });
    else this.enter(this.engine.view());
    return r;
  }

  // The raise panel's AUTO: this kubb, on the engine's choice, watched.
  raiseAuto() {
    return this.raise(null, { watch: true });
  }

  // The raise panel's BY HAND and REST OF GAME: "auto" raises
  // every kubb of this match on the engine's choice (src/game/auto-raise.ts).
  setRaise(v: any) {
    setGame(this.autoRaise, v === "auto");
    this.cards?.clearPanel?.();
  }

  // AUTO ALL: this kubb and the rest of this turn's, the engine's choice.
  raiseRest() {
    if (this.phase !== "raise") return;
    restOfTurn(this.autoRaise);
    this.cards?.clearPanel?.();
  }

  autoRaiseTick(dt: number) {
    const st = {
      phase: this.phase,
      need: this.need,
      // held under a card, and while a mode's moment plays
      modal: this.modal || !!this.modeHost?.holding,
      rush: this.liftSkip || this.quiet,
    };
    if (!stepAutoRaise(this.autoRaise, dt, st)) return;
    const r = this.raise(null, { watch: true });
    if (r && r.ok === false) {
      refused(this.autoRaise);
      this.cards?.clearPanel?.();
    }
  }

  // step: a small move from where it is (the arrows, a stick), not a place pointed at
  punishMove(x: number, y: number, step = false) {
    const n = this.need;
    const place = modePlace(n);
    if (place) {
      this.punishAt = onLine(place.free, x, step ? this.punishAt?.x : null);
      this.punishCheck = null;
      return;
    }
    const b = n.bounds;
    if (b) {
      x = Math.max(b.xMin, Math.min(b.xMax, x));
      y = Math.max(b.yMin, Math.min(b.yMax, y));
    }
    this.punishAt = { x, y };
    // engine 1.4's view from one side: x, y are in the need's `frame`
    this.punishCheck = this.engine.checkPunish(x, y, n.frame);
  }

  punish() {
    if (this.phase !== "punish" || !this.punishAt) return;
    if (this.modeHost?.holding) return { ok: false, why: "wait" };
    const { x, y } = this.punishAt;
    const place = modePlace(this.need);
    if (place) {
      const r = this.actVariant({
        act: "place",
        x,
        kubb: place.kubb,
        frame: this.need.variant.frame ?? "A",
      });
      if (r?.ok === false) this.punishCheck = r;
      return r;
    }
    const at = this.stamp();
    const action: Record<string, any> = { type: "punish", x, y };
    // engine 1.4's view from one side: x, y are in the need's `frame` (said so only
    // when the view is on, so an engine 1.0 match sends what it always did)
    const fr = this.need?.frame;
    if (fr === "A" || fr === "B") action.frame = fr;
    if (at) action.at = at;
    const r = this.engine.apply(action);
    if (r.ok === false) {
      this.punishCheck = r;
      return r;
    }
    this.emit(action);
    this.enter(this.engine.view());
    return r;
  }

  // This browser's baton to go again, as it was released (a pitch: both batons were
  // released at once and the pitch took the other's commit first, so ours was refused
  // and the pitch's state adopted). Applied only while the need still owes that side's
  // baton in that round and this browser throws it; then committed as a new action.
  // Returns whether it went in.
  reapplyTogo(action: Action) {
    const n = this.need;
    if (
      this.mode !== "match" ||
      action?.type !== "togo" ||
      n?.kind !== "togo" ||
      n.round !== action.round ||
      !(n.owe || []).includes(action.side) ||
      !this.mayAct({ ...n, side: action.side })
    )
      return false;
    const r = this.applyOwn(action);
    return r?.ok !== false;
  }

  // A resign carries the clock (`at`): the sender's UTC clock on the match's start's
  // basis (src/game/clock.ts stampOn: the host's offset at the start, which the start
  // carries), so the length is right whoever resigns and wherever they are; a start
  // without that offset, or a stamp that cannot be true, sends none. The engine takes it
  // as the finish, and every browser on a pitch applies the same stamp (it is part of
  // the action). Since engine 0.18.0 the throws the engine makes carry one too, from the
  // `at` every frame passes (Game.stamp).
  //
  // Against the computer (solo, engine 1.4 on) RESIGN ends the match at once: the owner,
  // 2026-11-27, with the iPhone app's (`PitchSession.endResignation`): "they should not
  // have to watch the computer play out its turn". The engine takes a resignation only
  // on the side's own turn and holds it as `need.resignPending` until then, so what
  // stands between is made now with no frames (endResignation). On a pitch, at the throw
  // to go and on an engine before 1.4 the resignation waits for the side's turn, as
  // before.
  // `now`: at once, wherever the match stands (a game mode's, engine 4.0.15), where it
  // would wait for the side's turn.
  resign(side: string, { now = false }: { now?: boolean } = {}) {
    // a throw still being computed goes in first, then the resignation (engine 1.7.0)
    if (this.engine.job) {
      this.engine.whenIdle(() => this.resign(side, { now }));
      return { ok: true, waiting: true };
    }
    // others' actions still to be played here: after them (caughtUp)
    if (this.behind()) {
      this.resignNext = side;
      this.resignNow = now;
      return { ok: true, waiting: true };
    }
    const at = this.stamp();
    const action = {
      type: "resign",
      side,
      ...(at ? { at } : {}),
      ...(now ? { now: true } : {}),
    };
    const r = this.engine.apply(action);
    if (r.ok === false) return r;
    this.emit(action);
    if (this.resignationWaits(r.need ?? this.engine.need())) {
      this.endResignation();
      return r;
    }
    if (this.phase !== "play") this.enter(this.engine.view());
    return r;
  }

  // The pitch has nothing more waiting here: a resignation made meanwhile goes in, unless
  // the match ended first. (A throw still being computed asks again once it is in.)
  caughtUp() {
    const side = this.resignNext;
    if (!side || this.behind() || this.engine.job) return;
    this.resignNext = null;
    if (this.mode === "match" && this.engine.need()?.kind !== "over")
      this.resign(side, { now: !!this.resignNow });
  }

  // Whether a resignation against the computer is still to take, with something between
  // it and the side's turn the person would otherwise watch or make: a throw playing, a
  // raise watched, the computer to throw, or this side's own raise or punishment kubb.
  // Never in a replay (`driver`), whose own actions finish the match and whose engine
  // takes no others; never on a pitch (`fastCpu` is solo's), at the throw to go (only a
  // person throws their own baton; once it is out the match ends the same way) or on an
  // engine without `cpuPlay` (before 1.4).
  resignationWaits(n: any = this.need) {
    if (this.driver) return false;
    if (!this.fastCpu || this.mode !== "match" || !cpuPlays(this.engine))
      return false;
    if (!n?.resignPending || n.kind === "over" || n.kind === "togo")
      return false;
    return (
      this.phase === "play" ||
      this.phase === "lift" ||
      n.kind === "raise" ||
      n.kind === "punish" ||
      (n.kind === "throw" && !!n.cpu)
    );
  }

  // The resignation taken now: whatever plays is cut (the throw, a watched raise, the
  // engine's own raises, the verdict; no more knocks), then what stands between it and
  // the side's turn is made with no frames, each action into the trail with the hash
  // after it, as a watched turn would make them: the computer's throws as its skip makes
  // them (`cpuPlay`, no recordings; the engine's own raises among its steps), this side's
  // raises by the engine's choice (AUTO's action) and a punishment kubb on the engine's
  // own spot (the need's `cursor`). Then the winner card.
  endResignation() {
    this.play = null;
    this.liftState = null;
    this.liftSkip = false;
    this.queue.length = 0;
    this.afterPlay = null;
    this.stage.clear();
    this.result = null;
    this.planOff();
    this.slide = null;
    this.standDrag = null;
    this.raiseDrag = null;
    this.raiseSel = null;
    this.ptr = null;
    this.touchSamples.length = 0;
    this.cancelSwipe();
    this.resigning = true;
    this.resignSteps(0);
  }

  // endResignation's actions from pass i: the computer's throws (cpuPlay) computed in
  // slices where they may be (engine 1.7.0), the pitch standing still meanwhile (phase
  // "idle"), each pass going on when its answer is complete.
  resignSteps(i: number) {
    // each pass makes at least one action or stops; a match has far fewer than this
    for (; i < 200; i++) {
      const n = this.engine.need();
      if (!n || n.kind === "over" || !n.resignPending) break;
      if (n.kind === "throw" && n.cpu) {
        const at = i;
        const land = (r: Record<string, any>) => {
          const steps = r?.ok === false ? [] : r?.steps || [];
          if (!steps.length) return this.resigned();
          this.trackSteps(steps);
          this.resignSteps(at + 1);
        };
        let r;
        try {
          r = this.engine.cpuPlay(
            { at: this.stamp() },
            this.sliceable() ? land : null,
          );
        } catch {
          break;
        }
        if (r?.inFlight) {
          this.phase = "idle";
          return;
        }
        const steps = r?.ok === false ? [] : r?.steps || [];
        if (!steps.length) break;
        this.trackSteps(steps);
      } else if (n.kind === "raise" || n.kind === "punish") {
        const action: Record<string, any> =
          n.kind === "raise"
            ? Array.isArray(n.lying) && n.kubb != null
              ? { type: "raise", kubb: n.kubb }
              : { type: "raise" }
            : { type: "punish", x: n.cursor?.x, y: n.cursor?.y };
        if (n.kind === "punish") {
          if (!n.cursor) break;
          if (n.frame === "A" || n.frame === "B") action.frame = n.frame;
        }
        const at = this.stamp();
        if (at) action.at = at;
        const r = this.engine.apply(action);
        if (r?.ok === false) {
          if (n.kind === "raise") this.resignStuck(n.resignPending);
          break;
        }
        this.emit(action);
      } else break;
    }
    this.resigned();
  }

  // A kubb that cannot be raised, in a match kept from before engine 3.3.4 (3.2.2), with
  // the resignation already held: the engine ends such a match when it is given the
  // resignation, so it is given once more. An engine that only holds it again changes
  // nothing, and nothing goes in the trail.
  resignStuck(side: string) {
    const at = this.stamp();
    const action = at ? { type: "resign", side, at } : { type: "resign", side };
    const r = this.engine.apply(action);
    if (r?.ok !== false && this.engine.need()?.kind === "over")
      this.emit(action);
  }

  resigned() {
    this.resigning = false;
    this.enter(this.engine.view());
  }

  // ---------- practice ----------

  // op: what fn does, for the trail ({ type: "reset" }, { type: "drill", on },
  // { type: "surface", surface }).
  // done: called once the change is made (the practice tray marks its buttons).
  practiceDo(fn: (...args: any[]) => any, op: any = null, done: any = null) {
    if (this.mode !== "practice") return;
    if (this.whilePlaying(() => this.practiceDo(fn, op, done))) return;
    if (this.phase !== "aim") return;
    let v = fn();
    if (op && this.trail?.kind === "practice") this.trail.ops.push(op);
    this.result = null;
    // the pitch set out again, or batons again
    if (op?.type === "reset" || (op?.type === "drill" && !op.on))
      v = this.aimAtEnd() ?? v;
    this.enter(v && v.need ? v : this.engine.view());
    done?.();
  }

  // Practice's batons start at an end kubb, never the middle one behind the King (the
  // hand of 4.0). The view after it, or null when there is nothing to move.
  aimAtEnd() {
    const now = this.engine.view();
    if (!this.hand4 || now.need?.drill) return null;
    this.engine.setTarget(2, 8, true);
    return this.engine.view();
  }

  // A practice press (BATONS, KUBBS, RESET, a scene) while a throw plays:
  // the throw is skipped to its end and the press made then, never dropped unseen.
  whilePlaying(fn: (...args: any[]) => any) {
    if (this.phase !== "play" || !this.play) return false;
    this.afterPlay = fn;
    this.skip();
    return true;
  }

  // The practice pitch in another scene (MENU's Scene). The engine keeps a scene
  // from the start and has no setter for a look, so the practice starts again in
  // it, on the scene's own surface (engine 1.10.0: one unit), throwing what it threw.
  practiceScene(scene: string) {
    if (this.mode !== "practice") return;
    if (this.whilePlaying(() => this.practiceScene(scene))) return;
    if (this.phase !== "aim") return;
    this.newPractice({
      scene,
      ...(this.need?.drill ? { drill: true } : {}),
    });
    const v = this.aimAtEnd();
    if (v) this.enter(v);
  }

  // The device's name, picked in a name row (src/ui/name-row.ts): Settings, the solo
  // card or the lobby. Only a generated name is kept.
  setPlayerName(text: string) {
    const name = saveName(prefs, this.names, text);
    if (name === this.playerName) return;
    this.playerName = name;
    for (const f of this.nameWatch) f(name);
  }

  // f(name) on every change of the device's name; returns the way to stop.
  onPlayerName(f: (value: any) => void) {
    this.nameWatch.add(f);
    return () => this.nameWatch.delete(f);
  }

  setTimedHidden(on: boolean) {
    this.timedHidden = !!on;
    this.timedLast = null;
  }

  hiddenOn() {
    return this.timedHidden;
  }

  // Whether a point (canvas px) is on the controls' own ground: the bar under a tall
  // pitch, or the rail beside a wide one (layout.ts layoutFor), not the pitch.
  onControlsGround(x: number, y: number) {
    const { bar, rail } = this.L ?? {};
    if (bar && y >= bar.y) return true;
    return !!rail && x >= rail.x && x < rail.x + rail.width;
  }

  // Where the throw's bar is drawn: its home (since web 3.1.15 nothing summons it
  // elsewhere; the THROW button starts the throw, docs/CLIENT.md "The throw").
  meterRect() {
    return this.L.dial;
  }

  // The side the meter's body is drawn at: the player's.
  meterSideNow() {
    return this.L.meterSide;
  }

  // The hidden meter, aiming or in the flight: the bar at its home while the ring
  // runs or holds the tap's arm (fading at the end), else the plate.
  drawTimedMeter(
    st: Record<string, any>,
    { ghost = false }: { ghost?: boolean } = {},
  ) {
    this.timedDial(st);
    if (this.throwHand) return this.drawHand(st);
    // with a mouse or keys the display stays at its home spot (a pointer hides
    // nothing), in full while aiming; the idle ghost draws it while it shows
    if (!this.hiddenOn()) {
      if (ghost && !this.timedVisible) return;
      return this.drawHudMeter(st, this.timedVisible ? this.timedAlpha : 1);
    }
    if (!this.timedVisible) return this.drawSummonHint(st);
    this.drawHudMeter(st);
  }

  // The throw as a hand (render/throw-hand.ts), at rest while the throw is aimed and
  // full size once THROW is tapped; a let-down swing stays where it was missed.
  drawHand(st: Record<string, any>) {
    const t = handTune;
    const now = performance.now();
    const stroke = this.timedSwing;
    const last = stroke ? null : this.timedLast;
    const since = last ? now - last.at : Infinity;
    const hand: Record<string, any> = {
      ...st,
      words: this.handLook ? say : null,
      live: !!stroke,
      kubb: this.handKubb(),
    };
    let alpha = 1;
    if (last?.letDown && !this.handLook && since < t.hold) {
      hand.miss = last.miss;
      hand.arm = last.arm;
      hand.back = last.back;
      hand.phase =
        last.miss === "release" || last.miss === "soon"
          ? "swinging"
          : "winding";
      alpha = Math.min(1, (t.hold - since) / 300);
    } else if (last?.stop != null && since < (this.handLook ? 250 : 2000)) {
      hand.thrown = since / 1000;
      hand.arm = last.stop;
      hand.back = last.back;
      Object.assign(hand, last.bands);
      alpha = this.handLook
        ? Math.max(0, 1 - since / 250)
        : Math.min(1, (2000 - since) / 400);
    } else if (!stroke && this.play) return;
    const active = hand.live || hand.miss || hand.thrown != null;
    if (this.handLook && !active) {
      this.handSize = 0;
      this.meterShown = null;
      return;
    }
    // it grows as the swing starts, at once with reduced motion
    const dt = Math.min(0.1, (now - (this.handAt ?? now)) / 1000);
    this.handAt = now;
    const step = this.reducedMotion?.matches ? 1 : dt / t.ease;
    this.handSize = Math.max(
      0,
      Math.min(1, (this.handSize ?? 0) + (active ? step : -step)),
    );
    const f = this.handSize * this.handSize * (3 - 2 * this.handSize);
    const box = handBox(this.L, !!this.lesson);
    // smaller about the shoulder's foot, so it rests low, clear of the kubbs
    const k = t.rest + (1 - t.rest) * f;
    const shown = {
      ...box,
      k: box.k * k,
      y: box.y + box.reach * (1 - k),
    };
    if (!active) alpha = t.restAlpha + (1 - t.restAlpha) * f;
    if (!active) this.drawSummonHint(st);
    this.meterShown = {
      prompt: st.prompt || null,
      distance: st.distance || null,
      faded: false,
      hand: true,
      miss: hand.miss || null,
    };
    if (this.handLook) {
      this.gripLayer ??= Object.assign(document.createElement("canvas"), {
        width: 240,
        height: 540,
      });
      hand.layer = this.gripLayer;
    }
    drawThrowHand(this.ctx, shown, hand, {
      alpha,
      mono: (this.shownScene ?? this.viewData?.scene) === "bw",
    });
  }

  // How many times as wide the hand's marks are: practice's own choice, 1 elsewhere.
  targetSize() {
    return !this.handLook && this.throwHand && this.mode === "practice"
      ? this.handTargets
      : 1;
  }

  setHandTargets(size: any) {
    this.handTargets = size;
    this.timedSwing = null;
    this.timedLast = null;
    prefs.set("throwTargets", size);
  }

  // Whether the throw in hand is a kubb's, not a baton's.
  handKubb() {
    return this.out?.aim?.projectile === "kubb";
  }

  // The throw as a heads-up display (render/throw-hud.ts): light marks over
  // the pitch on the bar's geometry, fading with the rest.
  drawHudMeter(st: Record<string, any>, alpha = this.timedAlpha) {
    const g = linearGeometry(this.meterRect(), this.meterSideNow());
    const mono = (this.shownScene ?? this.viewData?.scene) === "bw";
    this.meterShown = {
      prompt: st.prompt || null,
      distance: st.distance || null,
      faded: !!st.faded,
      promptFill: st.promptFill || null,
      hud: true,
    };
    // the words of what to do are the hint's now (the throw tray or the rail,
    // hud.ts), so the bar keeps only the distance beside its knob
    drawThrowHud(
      this.ctx,
      g,
      { ...st, prompt: null },
      {
        alpha,
        mono,
        width: this.W,
        keepOff: this.L?.tray ?? null,
        edge: !!this.stage.look?.throwEdge,
      },
    );
  }

  // With the meter hidden: a small plate at the foot says what to do (until the
  // device has thrown a few times), the last throw's timing, or the distance.
  drawSummonHint(st: Record<string, any>) {
    const last = this.timedLast;
    const now = performance.now();
    const words =
      last?.words && now - last.at < 3000
        ? last.words
        : this.nudge.throws < 3
          ? phrase("THROW")
          : null;
    // the throw tray or the rail says the words (hud.ts hintFor): the distance alone
    const look = !this.wide && (this.L.bar || this.L.rail);
    const text = [look ? null : words, st.distance].filter(Boolean).join(" · ");
    this.meterShown = {
      prompt: words,
      distance: st.distance || null,
      faded: false,
      hidden: true,
    };
    if (!text) return;
    // light words at the foot's right, clear of the tray at the left, as the
    // heads-up display writes its own (render/throw-hud.ts)
    const ctx = this.ctx;
    const p = this.L.pitch;
    const y = (p?.y1 ?? this.H - this.L.safe.bottom) - 24;
    const right = (p?.x1 ?? this.W - this.L.safe.right) - 14;
    ctx.save();
    ctx.globalAlpha = words ? 1 : 0.85;
    ctx.font = `${hudTune.text}px ${FONT.display}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 3.5;
    ctx.strokeText(text, right, y);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, right, y);
    ctx.restore();
  }

  // What the header row holds beside MENU ("practice", "watch" or null):
  // a linear meter that moves the row in must leave it room (layoutFor).
  setHeader(header: any) {
    this.header = header || null;
    if (this.W) this.resize();
  }

  // The screen edge the meter sits at: "right" or "left" (left-handed
  // players may want it there). The linear meter goes to that edge; the
  // clock does on a wide canvas, and is centred on a tall one either way.
  setMeterSide(side: string) {
    this.meterSide = side === "left" ? "left" : "right";
    prefs.set("meterSide", this.meterSide);
    if (this.W) this.resize();
  }

  // The linear meter's geometry as it is drawn (its side included).
  linearG() {
    return linearGeometry(this.L.dial, this.L.meterSide);
  }

  // ---------- drawing ----------

  // The throw's display while the timed backswing runs: the descent, then the sweep,
  // drawn from the stroke (the engine hears nothing until the release tap).
  timedDial(st: Record<string, any>, now = performance.now() / 1000) {
    const stroke = this.timedSwing;
    if (stroke) {
      if (timedLate(stroke, now - (stroke.lag ?? 0))) {
        if (this.lesson) this.fumbles++;
        else learning.letDown(this);
        this.timedLast = {
          words: timedWords({ why: timedLateWhy(stroke) }),
          letDown: true,
          miss: timedLateWhy(stroke) === "deep" ? "power" : "release",
          arm: timedArm(stroke, now),
          back: stroke.back,
          at: performance.now(),
        };
        this.timedSwing = null;
      } else {
        const arm = timedArm(stroke, now);
        st.phase = stroke.phase === "swing" ? "swinging" : "winding";
        st.arm = arm;
        st.crank = arm;
        // descending, the ring's depth is the backswing so far
        st.back = stroke.phase === "descent" ? -arm : stroke.back;
        st.grabbed = true;
        st.prompt = this.handLook
          ? say(this.throwStep())
          : timedPrompt(stroke, st as Dial);
        this.timedVisible = true;
        this.timedAlpha = 1;
        return;
      }
    }
    const last = this.timedLast;
    // the tap's arm stays where the tap stopped it while the throw is worked out
    const since = last ? performance.now() - last.at : Infinity;
    // hidden: the clock stays while the tap's arm is held, then fades away
    this.timedVisible = last?.stop != null && since < 1600;
    this.timedAlpha = since < 1200 ? 1 : Math.max(0, (1600 - since) / 400);
    if (last?.stop != null && since < 1200) {
      st.phase = "swinging";
      st.arm = last.stop;
      st.crank = last.stop;
      st.back = last.back;
    }
    if (last?.words && performance.now() - last.at < 3000)
      st.prompt = last.words;
    else if (
      st.prompt === phrase("PULL DOWN ↓") ||
      st.prompt === phrase("WIND BACK")
    )
      st.prompt = phrase("THROW");
  }

  // ---------- the nudge (src/game/nudge.ts) ----------

  // Step the nudge's trigger and say whether the one throw's idle ghost shows
  // (render/throw-hud.ts drawThrowGhost): null, or { t, alpha }. It may show only
  // while this player's own throw waits with nothing over the pitch and nothing held
  // (a slider through the side view it brings, STAND by its own drag).
  nudgeFor(dt: number, st: Record<string, any>, mine: any) {
    const eligible =
      mine &&
      this.phase === "aim" &&
      !this.modal &&
      !this.cards?.open &&
      !this.wide &&
      !this.driver &&
      !this.frozen &&
      !this.unattended &&
      !this.ptr &&
      !this.nudgeEnd &&
      !this.planWanted() &&
      !this.standDrag &&
      !(this.zenPause > 0) &&
      !this.timedSwing &&
      (st.phase ?? "idle") === "idle";
    const s = this.nudge.step(dt, eligible);
    this.nudgeShown = null;
    if (!s.show) return null;
    return { t: this.nudgeFreeze ?? s.t, alpha: s.alpha };
  }

  // The one throw's idle ghost on the bar at its home: with a mouse the fingertip
  // taps on the bar's ring; on touch the THROW button (the hint, over the canvas)
  // presses in at each of the three taps instead, as the player's finger does (web
  // 3.1.15; `nudgeShown.press`, hud.ts).
  drawGhostOn({ t, alpha }: { t?: any; alpha?: any }, st: Record<string, any>) {
    const reduced = !!this.reducedMotion?.matches;
    const level = this.activeThrowLevel;
    const sweep = sweepFor(level);
    const descent = descentFor(level);
    const f = ghostAt(t, st, sweep, { reduced, descent });
    const mono = (this.shownScene ?? this.viewData?.scene) === "bw";
    const g = linearGeometry(this.L.dial, this.L.meterSide);
    const button = this.hiddenOn();
    drawThrowGhost(this.ctx, g, st, f, {
      alpha,
      mono,
      width: this.W,
      finger: !button,
      edge: !!this.stage.look?.throwEdge,
    });
    this.nudgeShown = {
      ghost: true,
      step: f.step,
      arm: f.arm,
      alpha,
      press: button && !reduced && f.down && f.finger > 0,
    };
  }

  // A throw made by this player's own press: the nudge's count goes up
  // (kept on the device, capped) and its fumbles are forgotten.
  nudgeThrown() {
    this.nudgeEnd = false;
    this.nudge.pressEnded(true);
    if (!this.hand4) prefs.set("throwsMade", this.nudge.throws);
  }

  // What the nudge is doing, for tests (window.__kubb.game).
  nudgeState() {
    const n = this.nudge;
    return {
      showing: !!this.nudgeShown,
      learned: n.learned,
      throws: n.throws,
      fumbles: n.fumbles,
      frame: this.nudgeShown,
    };
  }

  get view() {
    return {
      width: this.W,
      height: this.H,
      dpr: this.dpr,
      fit: this.fit ?? this.railFit(),
    };
  }

  // Beside the rail on a wide canvas, the frame fits the room the rail leaves
  // (layout.ts railFit), so no target sits under the opaque rail; drawing and the
  // pointer both read it through the view. A client's own fit (the tall framing, the
  // raise, the stills) is kept.
  // Not in the wide view or the scenery (no rail is drawn there).
  railFit() {
    if (this.wide || this.scenery) return null;
    return railFit(this.L);
  }

  layout() {
    return this.L;
  }

  // The canvas as laid out. Never its rectangle on the screen, which the king's shake
  // (king-moment.ts) scales: each frame of it would make the canvas again, blank.
  pageSize() {
    const { offsetWidth, offsetHeight } = this.canvas;
    return {
      W: Math.max(1, Math.round(offsetWidth || window.innerWidth)),
      H: Math.max(1, Math.round(offsetHeight || window.innerHeight)),
    };
  }

  resize() {
    const { W, H } = this.pageSize();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (W !== this.W || H !== this.H) {
      this.lens = null;
      this.cancelSwipe();
    }
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    // Setting a canvas's size wipes it, even to the same size. The header asks for this
    // from an observer that runs after the frame is drawn, so the pitch went out as an
    // empty page for a frame each time a pill came or went.
    const w = Math.round(W * dpr);
    const h = Math.round(H * dpr);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    const cs = getComputedStyle(document.documentElement);
    const inset = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
    this.L = layoutFor(
      W,
      H,
      {
        top: inset("--safe-top"),
        right: inset("--safe-right"),
        bottom: inset("--safe-bottom"),
        left: inset("--safe-left"),
      },
      false,
      // the one throw's bar where it has the room (layout.ts), else the clock's box
      "linear",
      {
        side: this.meterSide,
        coarse: this.coarse,
        header: this.header,
        railH: this.railH,
      },
    );
    this.fit = this.pitchOn()
      ? null
      : (worldFit(W, H, this.panX, this.farFrameY) ??
        (this.wide ? null : this.underBoard()));
    if (this.engine) {
      this.applyWide();
      this.applySideView();
    }
    this.placeRoom();
  }

  // The page's places that follow the layout (game.css): the strip's box, the room
  // the rail takes from the pitch at either side (--look-l, --look-r: the corner's
  // plates and SKIP keep off it; the wide view has no rail), and the verdict's box
  // (layout.ts verdictBox).
  placeRoom() {
    const root =
      typeof document !== "undefined" ? document.documentElement : null;
    if (!root?.style) return;
    const L = this.L;
    const p = L?.pitch;
    const r =
      this.wide || !p
        ? { left: 0, right: 0 }
        : {
            left: Math.round(p.x0 - L.safe.left),
            right: Math.round(L.W - L.safe.right - p.x1),
          };
    const head = L?.header;
    // the flag and the verdicts keep off the strip, the minimap, the tray and the
    // bar, and above what is aimed at (layout.ts verdictBox)
    const vb = this.wide ? null : verdictBox(L, { adv: !!this.advShown });
    const verdictCompactW = layoutTune.verdictCompactW;
    const ck = vb
      ? `${Math.round(vb.x)}:${Math.round(vb.width)}:${Math.round(vb.y)}:${vb.bottom ?? ""}`
      : "";
    const hk = head
      ? `${Math.round(head.x)}:${Math.round(head.y)}:${Math.round(head.width)}`
      : "";
    const bar = L?.bar ? Math.round(L.bar.height) : 0;
    const key = `${r.left}:${r.right}:${hk}:${L?.tall}:${ck}:${!!this.advShown}:${bar}:${L?.corner}`;
    if (this.roomKey === key) return;
    this.roomKey = key;
    root.classList?.toggle("center-placed", !!ck);
    // a wide screen lays the flag and its chips in a row, so the verdict is short; a
    // narrow box takes the compact chips (game.css)
    root.classList?.toggle("verdict-row", !!vb && !L?.tall);
    root.classList?.toggle(
      "verdict-compact",
      !!vb && vb.width < verdictCompactW,
    );
    root.classList?.toggle("center-foot", vb?.bottom != null);
    // the corner's row under the strip on a wide screen whose row is too short
    const row = !L?.tall && !this.wide && L?.header ? cornerRow(L) : null;
    root.classList?.toggle("corner-under", !!row?.under);
    // SKIP under the strip's right end where the strip reaches over its corner
    const skip = !this.wide ? skipPlace(L) : null;
    root.classList?.toggle("skip-under", !!skip?.under);
    if (skip?.under)
      root.style.setProperty("--skip-y", `${Math.round(skip.y)}px`);
    if (row?.under) {
      root.style.setProperty("--corner-x", `${Math.round(row.x)}px`);
      root.style.setProperty("--corner-y", `${Math.round(row.y)}px`);
    }
    if (vb) {
      if (vb.bottom != null)
        root.style.setProperty("--center-b", `${Math.round(vb.bottom)}px`);
      root.style.setProperty("--center-l", `${Math.round(vb.x)}px`);
      root.style.setProperty("--center-w", `${Math.round(vb.width)}px`);
      root.style.setProperty("--center-t", `${Math.round(vb.y)}px`);
    }
    if (head) {
      root.style.setProperty("--rail-w", `${Math.round(head.width)}px`);
      root.style.setProperty("--head-x", `${Math.round(head.x)}px`);
      root.style.setProperty("--head-y", `${Math.round(head.y)}px`);
    }
    root.style.setProperty("--look-l", `${r.left}px`);
    root.style.setProperty("--look-r", `${r.right}px`);
    root.style.setProperty("--bar-h", `${bar}px`);
  }

  resizeIfNeeded() {
    const { W, H } = this.pageSize();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (W !== this.W || H !== this.H || dpr !== this.dpr) this.resize();
  }

  // Baseball's scoreboard on a phone on its side: the far kubbs stand under it.
  underBoard() {
    const head = this.L?.header;
    return head && this.modeHost?.view?.id === "baseball"
      ? boardFit(this.W, this.H, head.y + head.height, this.farFrameY)
      : null;
  }

  // Pan a tall view after frame x fx (eased; frozen while dragging).
  pan(fx: number, dt: number, center = false) {
    if (this.wide || this.pitchOn() || !isTall(this.W, this.H)) {
      this.fit = this.wide || this.pitchOn() ? null : this.underBoard();
      return;
    }
    if (!(this.ptr && this.ptr.kind === "target")) {
      const want = center ? 200 : panFor(this.W, this.H, fx);
      const a = dt > 0 ? Math.min(1, dt * tune.panEase) : 1;
      this.panX += (want - this.panX) * a;
    }
    this.fit = worldFit(this.W, this.H, this.panX, this.farFrameY);
  }

  // A scene id shown over the pitch's own while it is being picked (the solo
  // card, the lobby), so the pitch and the page show what the choice will
  // look like; null goes back to the view's scene.
  showScene(id: string) {
    this.shownScene = id ?? null;
    // the practice pitch behind a card is started again in the scene, so it stands
    // on the scene's own ground too (engine 0.14: a scene decides the surface)
    if (
      id &&
      this.mode === "practice" &&
      this.phase === "aim" &&
      this.viewData &&
      this.viewData.scene !== id
    ) {
      try {
        this.practiceScene(id);
      } catch {
        // the look alone, as before
      }
    }
  }

  // A look object kept over the match's own scene (tests and tools).
  useLook(look: Record<string, any>) {
    this.pinnedLook = !!look;
    this.stage.useLook(look);
  }

  // The pitch through a camera in the match's scene: the day is exactly
  // drawWorld's picture (tests/render/scene-day.test.mjs).
  world(camera: Camera, scene: Record<string, any>) {
    camera = this.viewCam(camera);
    if (!this.pinnedLook)
      this.stage.use(this.shownScene ?? this.viewData?.scene);
    // the live neighbours, turned with the pitch while it is in Team B's frame
    const field =
      this.nb && NEIGHBOUR_SCENES[this.stage.id]
        ? this.nb.field(this.pitchFrame() === "B")
        : null;
    if (field) scene = { ...scene, neighbours: field };
    // a mode's scene may show how its game stands, and has a side's end (docs/MODES.md)
    if (this.modeHost)
      scene = {
        ...scene,
        pitchFrame: this.pitchFrame(),
        variant: this.modeHost.view,
      };
    const pitch = this.pitchForScene(this.stage.id);
    if (
      pitch ||
      this.stage.id === "beach" ||
      this.stage.id === "night" ||
      this.stage.id === "tournament" ||
      this.stage.id === "court"
    )
      scene = {
        ...scene,
        pitch,
        pitchFrame: this.pitchFrame(),
      };
    if (this.stage.id === "snow" || this.stage.id === "minnesota")
      scene = { ...scene, weatherWind: this.weatherWind };
    // the whole pitch (pitch-view.ts) leaves out the tiniest grass tufts far off
    if (camera?.kind === "pitch")
      scene = { ...scene, tuftMin: pitchTune.tuftMin };
    this.nbDrawn = field ? { camera, field } : null;
    if (this.engine?.geometry)
      scene = { ...scene, geometry: this.engine.geometry };
    this.stage.draw(
      this.ctx,
      this.view,
      camera,
      scene,
      performance.now() / 1000,
    );
  }

  // ---------- the Tournament's neighbours ----------

  // Once a tick, with the match's own dt (0 while a replay is paused): open the live
  // field on entering a Tournament match, practice, replay or watch; close it, and end
  // its worker, on leaving; post the clock, stopped under a card and in a hidden tab
  // (whose ticks are `quiet`, or none at all). docs/SCENES.md "Tournament".
  sceneryTick(dt: number) {
    const scene = this.pinnedLook
      ? this.stage.id
      : (this.shownScene ?? this.viewData?.scene);
    const want = neighboursWanted({
      scene,
      mode: this.mode,
      reduced: !!this.reducedMotion?.matches,
      available: !!this.nbOpts,
      failed: this.nbFailed,
      modal: this.modal > 0,
      open: !!this.nb,
    });
    if (!want) return this.endNeighbours();
    if (this.nbSeed == null) this.nbSeed = this.seedNow();
    const key = `${scene}:${this.nbSeed}`;
    if (!this.nb) this.nb = new Neighbours(this.nbOpts);
    if (this.nb.key !== key)
      this.nb.open(
        {
          seed: this.nbSeed,
          ...(scene === "tournament"
            ? { scene, layout: neighboursTune.layout }
            : NEIGHBOUR_SCENES[scene]),
        },
        key,
      );
    this.nb.tick(this.modal > 0 || this.quiet ? 0 : dt);
    this.neighbourSounds();
    if (this.nb.failed) {
      this.nbFailed = true;
      this.endNeighbours();
    }
  }

  // The other pitches heard (src/game/neighbour-sound.ts): the cues due by the match
  // clock, quiet and far, panned from where each pitch lies in the view. Taken every
  // tick; played only with the Sound on, in a visible tab, with no card up, not paused
  // and not within ownGap of this pitch's own knock.
  neighbourSounds(now = performance.now()) {
    const cues = this.nb?.takeCues?.() || [];
    if (!cues.length || !this.sound || this.sound.muted) return 0;
    if (this.quiet || this.modal > 0 || this.frozen) return 0;
    if (typeof document !== "undefined" && document.hidden) return 0;
    if (this.ownKnockNear(now)) return 0;
    const turned = this.pitchFrame() === "B";
    const cam = this.nbDrawn?.camera || null;
    let n = 0;
    for (const c of cues) {
      if (!c.offset) continue;
      const g =
        gainFor(Math.hypot(c.offset.x, c.offset.y), c.kind) * (c.level ?? 1);
      if (!g) continue;
      const x = turned ? -c.offset.x : c.offset.x;
      const y = (turned ? -c.offset.y : c.offset.y) + 4;
      if (this.sound.distant(g, neighbourPan(cam, x, y), rateFor(c.kind)))
        n += 1;
    }
    return n;
  }

  // This pitch's own knock just sounded or is about to (half of ownGap either side).
  ownKnockNear(now = performance.now()) {
    const half = neighbourSoundTune.ownGap / 2;
    if (now - (this.ownKnockAt ?? -Infinity) < half * 1000) return true;
    const p = this.play;
    return !!(
      p &&
      !p.done &&
      p.ki < p.knocks.length &&
      p.knocks[p.ki].t - p.t < half
    );
  }

  // Where each live neighbour's piece in the air is on the canvas, CSS px, as last
  // drawn: [{ id, kind, x, y }] (the tests and the screenshots look for a throw).
  neighboursInFlight() {
    const d = this.nbDrawn;
    if (!d || !this.view) return [];
    const out: any[] = [];
    for (const p of d.field) {
      const rec = this.nb?.fieldData?.byId.get(p.id)?.rec;
      if (!rec) continue;
      for (const q of p.pieces) {
        if (q.z < 0.2) continue;
        const v = projectView(this.view, d.camera, p.x + q.x, p.y + q.y, q.z);
        if (v && v[0] >= 0 && v[1] >= 0 && v[0] <= this.W && v[1] <= this.H)
          out.push({ id: p.id, kind: q.kind, x: v[0], y: v[1] });
      }
    }
    return out;
  }

  endNeighbours() {
    if (!this.nb) return;
    this.nb.destroy();
    this.nb = null;
  }

  // The match's seed, so a shared match's phones can show the same tournament; 1
  // where there is none to read (practice).
  seedNow() {
    try {
      const seed = JSON.parse(this.engine.snapshot())?.opts?.seed;
      if (Number.isInteger(seed)) return seed;
    } catch {
      // practice, or no session yet
    }
    return 1;
  }

  // The frame the pitch is drawn in now, "A" or "B": one decision for every drawing
  // path (pitchFrameOf in src/game/neighbours.ts says which is which).
  pitchFrame() {
    return pitchFrameOf({
      need:
        this.phase === "lift" && this.liftState
          ? this.liftState.clips[this.liftState.k]?.need || this.need
          : this.need,
      wide: !!this.wide,
      mode: this.mode!,
      thrower: this.lastThrower,
    });
  }

  begin() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  css() {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  drawAim(aim: any, camera: Camera, dial: Dial, may: boolean, dt: number) {
    // no aim yet to draw (web 3.1.22): the last frame stays up, never a crash
    if (this.quiet || !aim || !camera) return;
    const v = this.viewData || {};
    const wide = !!this.wide;
    this.swingPlan(dt);
    camera = this.shownAim(camera);
    // the wide view leaves out the thrower's tools: the circle, the arc, the
    // dial and the minimap (the whole pitch is in view)
    const marker =
      !wide && !this.scenery && aim.marker && aim.marker.shown !== false
        ? aim.marker
        : null;
    // Keep the pitch under the contact while the session works out its new
    // aim and stance. Resume the regular camera when the contact is over.
    if (marker) {
      const p = project(camera, marker.x, marker.y, 0);
      this.pan(p ? p[0] : 200, dt);
    } else this.pan(200, dt, true);
    this.begin();
    // The engine gives wind in the thrower's local axes. Its stance supplies
    // their orientation in the current camera's pitch frame.
    const facing = aim.thrower?.facing === -1 ? -1 : 1;
    this.weatherWind = aim.wind
      ? { x: facing * (aim.wind.x ?? 0), y: facing * (aim.wind.y ?? 0) }
      : null;
    const hideArc =
      this.hand4 &&
      may &&
      !aim.watching &&
      (this.activeThrowLevel === "hard" ||
        (this.timedSwing && this.activeThrowLevel !== "easy"));
    // a card that dims the pitch (the hand-off, the lobby, the options card):
    // nothing of the aim round it, neither the arc nor the controls and the meter
    const covered = this.modal > 0 || !!(this.cards?.open && this.cards.dims);
    const arc =
      !hideArc && !wide && !covered && !this.scenery && Array.isArray(aim.arc)
        ? aim.arc.map((q: Record<string, any>) =>
            Array.isArray(q) ? q : [q.x, q.y, q.z],
          )
        : null;
    this.world(camera, {
      surface: v.surface,
      set: v.set,
      items: this.items,
      advantageY: aim.advY ?? null,
      // the Kid line (a Kid match, engine 0.15): dots and two cones
      kidY: kidLineOf(aim),
      // a drill's marker is where the kubb first touches the ground (kubb-engine 3.3.0)
      marker:
        marker && !covered
          ? { x: marker.x, y: marker.y, r: marker.r, landing: !!aim.landing }
          : null,
      arc,
      thrower:
        aim.thrower && !covered
          ? { x: aim.thrower.x, y: aim.thrower.y, facing: aim.thrower.facing }
          : null,
    });
    this.css();
    const watching = !may || !!aim.watching;
    let coach: any = null;
    if (this.scenery) {
      this.meterShown = null;
    } else if (!wide && covered) {
      // nor the minimap, which stood at the left edge behind every card on a wide
      // screen (QA 2026-12-10)
      this.meterShown = null;
    } else if (!wide) {
      this.drawMap(aim, this.viewData?.minimap?.pieces || this.items);
      const st: Record<string, any> = { ...dial, grabbed: false };
      if (st.prompt) st.prompt = phrase(st.prompt);
      // the bands of this player's throw now, for HOW TO THROW's picture (src/ui/howto.ts)
      if (!watching && dial?.powerLo != null && dial?.releaseLo != null)
        this.throwBands = {
          powerLo: dial.powerLo,
          powerHi: dial.powerHi,
          releaseLo: dial.releaseLo,
          releaseHi: dial.releaseHi,
        };
      if (this.hand4 && !watching) {
        Object.assign(st, dial?.timing);
        this.throwBands = dial?.timing;
        this.drawHandContact(aim);
      }
      if (!watching && this.targetSize() > 1) {
        Object.assign(st, widerBands(st, this.targetSize()));
        Object.assign(
          this.throwBands ?? {},
          widerBands(dial, this.targetSize()),
        );
      }
      const nudge = this.handLook
        ? null
        : this.nudgeFor(dt, st, may && !watching);
      if (watching && !st.prompt) st.prompt = phrase("WATCH");
      if (watching) {
        // a turn this player watches (the computer's, or someone else's on
        // a shared pitch): the meter faded, its WATCH on the thrower's team
        // colour (the 1.0 design: "the header, a WATCH tab in the computer's
        // colour and the faded meter")
        const team = TEAM[this.need?.side as Side];
        st.faded = true;
        if (team && st.prompt === phrase("WATCH")) {
          st.promptFill = team.fill;
          st.promptInk = team.text;
        }
      } else st.distance = distanceWords(aim);
      // the one throw's heads-up display (render/throw-hud.ts): this player's
      // own, or the computer's and another player's swing as the engine draws it
      if (!watching) this.drawTimedMeter(st, { ghost: !!nudge });
      else if (this.handLook) this.meterShown = null;
      else this.drawHudMeter(st, st.faded ? 0.55 : 1);
      if (nudge && !this.throwHand) this.drawGhostOn(nudge, st);
      // the throw's display teaches itself: the coach's chip is only the king in the
      // line (engine 1.13.0), this player's own aim only, over the ghost too
      // (coach.ts withKing)
      if (!watching) coach = withKing(null, { king: !!aim.kingInLine, dial });
    }
    const res =
      this.result && this.result.age < tune.flagFor ? this.result : null;
    this.hud.update({
      throwHand: this.throwHand,
      hand4: this.handLook,
      lesson: this.lesson,
      handLocked: this.handLocked(),
      cue:
        this.handLook &&
        !covered &&
        !aim.kingInLine &&
        !watching &&
        (!this.racing || this.timedLast?.letDown)
          ? say(handCue(this, performance.now() / 1000))
          : null,
      aim,
      need: this.need,
      aiming: !this.modal && !this.cards?.open,
      mayAct: may && !watching,
      // a race counting to GO: the aim may be set, the throw waits
      counting: this.racing && (this.raceNow() ?? 0) < 0,
      practice: this.mode === "practice",
      watching,
      // the meter says WATCH itself (on the thrower's colour): no pill too
      meterWatch: watching && !wide && !this.handLook,
      meter: wide ? null : this.meterShown,
      flag: res && res.flag,
      verdicts: res && res.verdicts,
      restText: res && res.restText,
      layout: this.L,
      who: this.whoActs?.(this.need) ?? null,
      wide,
      // the throw's step now (the steps and the hint): the hook the throw's state
      // reaches the page through
      step: !watching ? this.throwStep() : null,
      word: !watching ? this.throwWord() : null,
      // the idle ghost's tap on the THROW button (drawGhostOn)
      ghostPress: !!this.nudgeShown?.press,
      caption: this.captionWanted(),
      coach,
      noStand: true,
      // the king as drawn with the target's ring, for the words to keep off both
      // (hud.ts showCoach): the bar's home stands on the throw tray since web 3.1.8,
      // which brings the words up to where the ring can be
      kingBox: coach?.king ? this.coachAvoid() : null,
    });
    if (this.lens) {
      const alpha =
        this.lens.until == null
          ? 1
          : Math.min(1, (this.lens.until - performance.now()) / 180);
      if (!marker || covered || watching || this.timedSwing || alpha <= 0)
        this.lens = null;
      else
        drawAimLens(
          this.ctx,
          this.lens,
          aim,
          this.items,
          alpha,
          v.set,
          this.engine?.geometry,
        );
    }
    // the Kid or advantage line's chip under the header: the verdict stands under it
    const adv = !wide && !!aim?.advText;
    if (adv !== !!this.advShown) {
      this.advShown = adv;
      this.placeRoom();
    }
  }

  // Which slider's caption shows: the one held, or the last one through the
  // side view's peek after it is let go (hud.ts showCaption).
  captionWanted(now = performance.now()) {
    if (this.standDrag) return "stand";
    if (this.slide) return this.slide.what;
    if (now < this.standPeekUntil) return "stand";
    return now < this.slidePeekUntil ? this.slideLast : null;
  }

  drawMap(aim: any, pieces: any[], extra: any = {}) {
    // not drawn where a narrow wide canvas has no room for it (layout.ts planAt)
    if (!this.L.minimap || this.scenery) return;
    const v = this.viewData || {};
    const mapPaint = this.stage.look?.mapPaint;
    const wind = extra.wind ?? aim?.wind ?? v.minimap?.wind;
    drawMinimap(this.ctx, this.L.minimap, {
      ...(mapPaint ? { mapPaint, terrain: this.shownTerrain() } : {}),
      items: this.stage.look?.pieces?.(pieces) ?? pieces,
      thrower: aim?.thrower || null,
      aim: aim?.marker ? { x: aim.marker.x, y: aim.marker.y } : null,
      marker: aim?.marker?.shown !== false ? aim?.marker : null,
      landing: !!aim?.landing,
      advantageY: aim?.advY ?? v.minimap?.advY ?? null,
      kidY: aim ? kidLineOf(aim) : (v.minimap?.kidY ?? null),
      surface: v.surface,
      marks: this.stage.look?.mapMarks,
      ...extra,
      // turned with the pieces: watching the other side, the thrower faces us (drawAim)
      wind: wind ? { ...wind, ...this.weatherWind } : null,
    });
  }

  drawPlay(s: Record<string, any>, now: number) {
    const p = this.play;
    const v = this.viewData || {};
    // a tall view keeps the pan it had at the release
    this.pan(this.panX, 0);
    this.begin();
    // a throw is never watched from the side view
    this.planMix = 0;
    const shot = this.shownAim(s.camera);
    this.world(shot, {
      surface: v.surface,
      set: v.set,
      items: s.items,
      projectileIds: playbackProjectileIds(s, p.rec),
      reduced: this.reduced,
      advantageY: this.out?.aim?.advY ?? null,
      kidY: kidLineOf(this.out?.aim),
    });
    this.css();
    const wide = !!this.wide;
    // a card over the flight (MENU) covers the minimap too
    const covered = this.modal > 0 || !!(this.cards?.open && this.cards.dims);
    if (!wide && !this.scenery && !covered) {
      const pid = p.rec.projectile && p.rec.projectile.id;
      const proj = s.items.find((it: Record<string, any>) => it.id === pid);
      this.drawMap(null, s.items, {
        baton: proj ? { x: proj.x, y: proj.y } : null,
        advantageY: this.out?.aim?.advY ?? null,
        kidY: kidLineOf(this.out?.aim),
        wind: this.out?.aim?.wind || null,
      });
      // the hidden meter holds the tap's arm, then fades, through the flight too
      if (s.dial && (!this.handLook || p.local))
        this.drawTimedMeter({ ...s.dial, prompt: null });
    }
    // the bursts at their anchors, in real time (smaller over the whole pitch)
    const size = wide
      ? Math.max(70, Math.min(this.W, this.H) * tune.wideBurst)
      : Math.max(90, Math.min(this.W, this.H) * 0.3);
    for (const b of p.bursts) {
      if (!(b.realAt > 0)) continue;
      const pt = projectView(
        this.view,
        this.viewCam(shot),
        b.anchor.x,
        b.anchor.y,
        b.anchor.z,
      );
      if (!pt) continue;
      drawBurst(this.ctx, pt[0], pt[1], b.kind, (now - b.realAt) / 1000, {
        size,
      });
    }
    const res = this.result;
    this.hud.update({
      throwHand: this.throwHand,
      lesson: this.lesson,
      aim: this.out?.aim,
      need: this.need,
      playing: !p.done,
      // a race has no skip: it would open one racer's next aim sooner than another's
      skippable: !p.done && !this.racing,
      slow: p.slow,
      practice: this.mode === "practice",
      flag: res && res.flag,
      verdicts: res && res.verdicts,
      restText: res && res.restText,
      layout: this.L,
      wide,
    });
  }

  // Crop the engine's baseline perspective around the inkasts. Leave room for
  // the end numbers and neighbouring standing kubbs on all four sides.
  throwerRaiseFit(need: Need) {
    const points: any[] = (need.lying || [])
      .map(({ pose }: { pose?: any }) =>
        project(need.camera, pose.x, pose.y, 0),
      )
      .filter(Boolean);
    if (!points.length) return null;
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const left = Math.min(...xs),
      right = Math.max(...xs);
    const top = Math.min(...ys),
      bottom = Math.max(...ys);
    const k = Math.min(
      5 * Math.min(this.W / 400, this.H / 240),
      (this.W * 0.8) / (right - left + 32),
      (this.H * 0.4) / (bottom - top + 24),
    );
    return {
      k,
      ox: this.W / 2 - (k * (left + right)) / 2,
      oy: this.H * 0.45 - (k * (top + bottom)) / 2,
    };
  }

  drawStill() {
    const n = this.raiseNeed();
    if (!n || this.quiet) return;
    const v = this.viewData || {};
    // (someone else's to place, or the computer's: the pitch as it stands)
    const place = this.phase === "punish" ? modePlace(n) : null;
    const still = n.kind === "raise" || n.kind === "punish" || !!place;
    // engine 1.4's raise camera (the whole group, from the raiser's end) is fitted to
    // the box the view was given: the frame's own fit
    if (n.kind === "raise" && n.camera) {
      this.fit =
        this.raiseFromThrower && n.camera.kind === "end"
          ? this.throwerRaiseFit(n)
          : null;
    } else if (still)
      this.fit = stillFit(
        this.W,
        this.H,
        n.kind === "raise" ? tune.raiseZoom : 1,
        // a phone on its side: the near baseline above the panel's bar
        n.kind === "punish" || place
          ? { lowest: punishNearY(n), bottom: this.L?.safe?.bottom || 0 }
          : undefined,
      );
    else this.pan(200, 0, true);
    this.begin();
    if (n.kind === "raise") {
      if (this.raiseHint && performance.now() > this.raiseHint.until)
        this.raiseHint = null;
      const hint = this.raiseHint?.i ?? null;
      const sel = this.raiseSel ?? hint;
      const drag = this.raiseDrag;
      // the kubb: tipped part way up while it is dragged, else lying
      const items = settleItems(n, drag ? null : n.pose);
      if (drag) items.push(tiltItem(n, drag.i, drag.t));
      this.world(raiseCam(n), {
        surface: v.surface,
        set: v.set,
        items,
        footprints: (n.ends || []).map((e: Record<string, any>, i: number) => ({
          x: e.pose.x,
          y: e.pose.y,
          angle: e.pose.angle,
          chosen: i === sel,
          allowed: e.ok !== false,
        })),
      });
      this.css();
      this.drawEndLabels(n, sel);
      if (this.phase === "raise") this.describeRaise(n);
    } else if (place) {
      const at = this.punishAt;
      this.world(punishCamera(n), {
        surface: v.surface,
        set: v.set,
        items: [
          ...this.items.filter(
            (it: Record<string, any>) => it.id !== place.kubb,
          ),
          poseItem(place.kubb, "kubb", { ...at, standing: true, angle: 0 }),
        ],
        footprints: [{ ...at, angle: 0, chosen: true, allowed: true }],
      });
      this.css();
      drawHandle(
        this.ctx,
        projectView(this.view, punishCamera(n), at.x, at.y, 0),
        place.free,
        at.x,
        { ink: TEAM.A.text, fill: TEAM[place.side as Side].fill },
      );
    } else if (n.kind === "punish") {
      const at = this.punishAt || n.cursor;
      const ok = !this.punishCheck || this.punishCheck.ok !== false;
      const items = settleItems(n, null);
      items.push(
        poseItem(n.kubb, "kubb", {
          x: at.x,
          y: at.y,
          standing: true,
          angle: 0,
        }),
      );
      this.world(punishCamera(n), {
        surface: v.surface,
        set: v.set,
        items,
        keepOut: (n.keepOut || []).map((k: Record<string, any>) => ({
          x: k.x,
          y: k.y,
          r: k.r,
        })),
        footprints: [{ x: at.x, y: at.y, angle: 0, chosen: true, allowed: ok }],
      });
      this.css();
    } else {
      this.world(v.camera || this.out?.camera, {
        surface: v.surface,
        set: v.set,
        items: this.items,
      });
      this.css();
    }
    this.cards?.tick?.(this);
    this.hud.update({
      throwHand: this.throwHand,
      aim: n.kind === "throw" ? this.out?.aim : null,
      need: n,
      watching: this.phase === "wait",
      practice: this.mode === "practice",
      layout: this.L,
      who:
        n.kind === "togo"
          ? this.replayed
            ? { text: "", mine: false } // a replay waits for nobody
            : togoWaiting(n, n.together ? this.togo.owe(n) : undefined)
          : (this.whoActs?.(n) ??
            // a game mode's question to the player, on their own device
            (n.kind === "variant" &&
            !n.cpu &&
            this.mode === "match" &&
            !modePlace(n)
              ? { text: phrase("YOUR CHOICE"), mine: true }
              : null)),
      wide: !!this.wide,
    });
  }

  // The ends' numbers beside their footprints on the raise screen; `lit`
  // the end drawn chosen (a drag past half way, or the allowed end's hint).
  drawEndLabels(n: Record<string, any>, lit = this.raiseSel) {
    // a watcher's moved camera shows the whole pitch, not the close-up they label
    if (this.viewCam(null) !== null) return;
    const ctx = this.ctx;
    this.endPoints().forEach((q: Record<string, any>, i: number) => {
      const e = n.ends[i];
      if (!q) return;
      const pt = [q.lx, q.ly];
      const r = raiseTune.labelR0;
      ctx.fillStyle = "#16130f";
      ctx.beginPath();
      ctx.arc(pt[0] + 3, pt[1] + 3, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle =
        e.ok === false ? "#c9c2b0" : i === lit ? "#f2b705" : "#fbf6ea";
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#16130f";
      ctx.stroke();
      ctx.fillStyle = "#16130f";
      ctx.font = `22px "Londrina Solid", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), pt[0], pt[1] + 1);
    });
  }

  // Where the ends' footprints (x, y) and their numbered labels (lx, ly)
  // sit in view px (for taps and tests).
  endPoints() {
    const n = this.raiseNeed();
    if (!n || n.kind !== "raise") return [];
    const cam = raiseCam(n);
    return (n.ends || []).map((e: Record<string, any>) => {
      const p = projectView(this.view, cam, e.pose.x, e.pose.y, 0);
      // the label: just past the footprint's outer edge, along the kubb from its
      // middle, its circle clear of the footprint (raiseTune.labelGap px) however
      // small the camera draws it
      const dx = e.pose.x - n.pose.x,
        dy = e.pose.y - n.pose.y;
      const l = Math.hypot(dx, dy) || 1;
      const q = projectView(
        this.view,
        cam,
        e.pose.x + (dx / l) * 0.035,
        e.pose.y + (dy / l) * 0.035,
        0,
      );
      if (!p || !q) return null;
      const ex = q[0] - p[0],
        ey = q[1] - p[1];
      const el = Math.hypot(ex, ey) || 1;
      const out = raiseTune.labelR0 + raiseTune.labelGap;
      return {
        x: p[0],
        y: p[1],
        lx: q[0] + (ex / el) * out,
        ly: q[1] + (ey / el) * out,
        ok: e.ok !== false,
      };
    });
  }

  // The canvas's label while raising, for a screen reader: which end lies
  // where, which the rules refuse, and how to choose.
  describeRaise(n: Record<string, any>) {
    const pts = this.endPoints();
    const parts = (n.ends || []).map((e: Record<string, any>, i: number) => {
      const q = pts[i];
      const other = pts[1 - i];
      const where =
        q && other
          ? q.lx < other.lx
            ? phrase(" on the left")
            : phrase(" on the right")
          : "";
      const blocked =
        e.ok === false ? ` (${phrase(e.why || "blocked").toLowerCase()})` : "";
      return sentence`end ${i + 1}${where}${blocked}`;
    });
    const label = sentence`The pitch. A kubb lying, to be stood up: ${parts.join(", ")}. Tap the kubb nearer the end to stand it on, or use the END buttons.`;
    if (this.canvas.getAttribute("aria-label") !== label) {
      this.canvas.setAttribute("aria-label", label);
      this.canvas.dataset.raiseLabel = "1";
    }
  }

  // ---------- input ----------

  listen(
    el: any,
    ev: any,
    fn: (...args: any[]) => any,
    opts?: Record<string, any>,
  ) {
    el.addEventListener(ev, fn, opts);
    this.listeners.push([el, ev, fn, opts]);
  }

  bindInput() {
    const c = this.canvas;
    this.listen(c, "pointerdown", (e: PointerEvent) => this.down(e));
    this.listen(c, "pointermove", (e: PointerEvent) => this.move(e));
    this.listen(c, "pointerup", (e: PointerEvent) => this.up(e, false));
    this.listen(c, "pointercancel", (e: PointerEvent) => this.up(e, true));
    this.listen(c, "lostpointercapture", (e: PointerEvent) => {
      if (this.ptr && this.ptr.id === e.pointerId) this.up(e, true);
    });
    this.listen(c, "contextmenu", (e: MouseEvent) => e.preventDefault());
    this.listen(c, "wheel", (e: WheelEvent) => this.wheel(e), {
      passive: false,
    });
    this.listen(window, "keydown", (e: KeyboardEvent) => this.keyDown(e));
    this.listen(window, "keyup", (e: KeyboardEvent) => {
      if (this.scenery) return;
      this.keys.delete(e.code);
      this.freeCam.key(e.code, false);
    });
    this.listen(window, "blur", () => this.releaseAll());
    this.listen(window, "resize", () => this.resize());
    this.listen(window, "orientationchange", () => this.resize());
    // Safari on an iPhone zooms the page on a pinch or a double tap that starts on
    // the DOM over the canvas (the header, the tray, a cue), and a zoomed page puts
    // every control off where the game drew it (QA 2026-12-04). game.css's
    // touch-action stops it where Safari honours that; WebKit's own gesture event
    // stops the pinch everywhere else on the game's pages.
    this.listen(
      document,
      "gesturestart",
      (e: Record<string, any>) => e.preventDefault(),
      {
        passive: false,
      },
    );
  }

  pos(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  down(e: PointerEvent) {
    this.sound?.unlock();
    if (this.handLocked() && this.phase === "aim") {
      e.preventDefault();
      if (this.timedSwing && e.isPrimary !== false && e.button === 0)
        this.throwButton(e.timeStamp / 1000);
      return;
    }
    // the timed release: while the swing sweeps, a press anywhere is the tap (with
    // the timed power, while the ring descends it is the power tap first)
    if (this.timedSwing) {
      e.preventDefault();
      const stroke = this.timedSwing;
      this.timedSwing = null;
      if (!this.modal && this.phase === "aim" && this.mayAct()) {
        if (stroke.phase === "descent")
          this.timedPowerTap(stroke, e.timeStamp / 1000);
        else this.timedTap(stroke, e.timeStamp / 1000);
      }
      return;
    }
    // a second finger: where the thrower stands, by two fingers swiped left or right
    if (this.ptr && this.twoFingers(e)) return;
    if (this.modal || this.ptr) return;
    // a watched raise: a tap skips to its end
    if (this.phase === "lift" && !this.freeOn()) {
      e.preventDefault();
      this.skipLifts();
      return;
    }
    this.aimInput();
    const { x, y } = this.pos(e);
    // a watcher's free camera takes every press on the pitch (docs/OBSERVER.md)
    if (this.freeOn()) {
      const mouse = e.pointerType === "mouse";
      if (
        this.freeCam.down({
          id: e.pointerId,
          x,
          y,
          button: e.button,
          shift: e.shiftKey,
          mouse,
        })
      ) {
        e.preventDefault();
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch {
          /* a synthetic pointer has nothing to capture */
        }
        return;
      }
    }
    const touch = e.pointerType !== "mouse";
    let kind: any = null;
    let raiseShape: any = null;
    let stroke: any = null;
    if (this.phase === "aim" && this.mayAct()) {
      this.nudge.input();
      const linear = this.L.meter === "linear";
      const g = linear ? this.linearG() : dialGeometry(this.L.dial);
      const aim = this.out?.aim || {};
      // The throw's bar at its home (or the clock's box, where a screen has no room for
      // the bar: layout.ts) is in front of the pitch: a press on it, beside the clock's
      // ring, or in the bar's throw zone is the pull, even where the projected stance or
      // target lies underneath it. On a wide canvas a finger takes only the bar's
      // channel; the rest of its body is throw zone (layout.ts linearFirst).
      const onLinear =
        !this.handLook && linear
          ? linearFirst(this.L, g, x, y, {
              touch,
              reach: touch ? linearTune.grabTouch : linearTune.grabMouse,
            })
          : null;
      const onDial =
        !this.handLook && (linear ? onLinear === "dial" : hitTest(g, x, y));
      // the target's ring (target-ring.ts): a press on it is the aim's, whatever the
      // bar's body, its zone or the clock's outer reach would make of it; only the
      // knob and the clock's ring come before it (the owner, 2026-11-27)
      const ring = this.targetRing();
      let pull = false;
      if (onDial) pull = true;
      else if (onRing(ring, x, y)) kind = "target";
      else if (onLinear) pull = true;
      else if (
        this.near(aim.marker, x, y, touch ? tune.grabTouch : tune.grabMouse)
      )
        kind = "target";
      else if (this.near(aim.thrower, x, y, touch ? 44 : 26)) kind = "stance";
      else if (
        !this.handLook &&
        ((!linear && touch && trackHit(g, x, y)) ||
          (linear &&
            inLinearZone(this.L, x, y, {
              touch,
              zoneFrom: tune.zoneFrom,
              narrow: zoneNarrows(this.L, ring, tune.zoneFrom),
            })))
      )
        pull = true;
      else kind = "tap";
      // the hidden meter (touch): a press on the pitch only aims, wherever it is (a
      // tap places the circle, a drag nudges it). THROW is the button since web
      // 3.1.15 (Jamie, 2026-12-14: "I do not like the swipe down to start a throw at
      // all. I think the throw button should do it"): hud.ts, throwButton.
      // A press on the controls' own ground (the tray's bar under a tall pitch, the
      // rail beside a wide one) that misses THROW, ARC and TILT/SPIN is no aim: a near
      // miss of THROW never moves the circle (web 3.1.18).
      if (this.handLook || this.hiddenOn()) {
        if (pull) kind = "tap";
        if (kind === "tap" && this.onControlsGround(x, y)) return;
      } else if (pull || (touch && kind === "tap" && y >= this.H * 0.6)) {
        // the bar at its home (a mouse, or a touchscreen with it shown): a press on
        // the bar, beside it, or low on a touchscreen (where there is nothing to aim
        // at) is THROW; a tap higher up still aims
        // the timed backswing (Jamie, 2026-12-14): the press is THROW, and the ring
        // starts down on its own (startDescent)
        e.preventDefault();
        this.startDescent(e.timeStamp / 1000);
        return;
      }
    } else if (this.phase === "raise" || this.phase === "punish") {
      kind = this.phase;
      if (kind === "punish") this.punishPointer(x, y);
      // a press on the kubb may become a drag that tips it up (move)
      if (kind === "raise") {
        let g = this.raiseShape();
        // engine 1.4: a press on another lying kubb picks it (raise in any order)
        if (
          !onKubb(g, x, y) &&
          this.mayAct() &&
          numberedEndAt(this.endPoints(), x, y) == null
        ) {
          const id = this.otherLyingAt(x, y);
          if (id) {
            this.pickRaiseKubb(id);
            g = this.raiseShape();
          }
        }
        raiseShape = onKubb(g, x, y) ? g : null;
      }
    } else if (this.phase === "play") kind = "none";
    if (!kind) return;
    e.preventDefault();
    // Keep the original ground projection for inkasts. Baton drags use
    // a fixed pair of ground axes, even as the aim camera turns.
    this.lens = null;
    const aim = this.out?.aim;
    const dragCamera = this.aimCameraShown();
    const axes =
      (kind === "target" || (touch && kind === "tap")) &&
      aim?.marker &&
      aim.marker.shown !== false &&
      aim.projectile === "baton" &&
      !this.wide &&
      dragCamera &&
      aimAxes(dragCamera);
    let rel: any = null;
    if (touch && (kind === "target" || kind === "tap")) {
      const at = this.screenOf(this.out?.aim?.marker);
      if (at) rel = { x: at.x, y: at.y, cam: this.aimCameraShown() };
    }
    this.ptr = {
      id: e.pointerId,
      kind,
      x0: x,
      y0: y,
      x,
      y,
      moved: false,
      rel,
      axes,
      lastTime: e.timeStamp,
      raiseShape,
      stroke,
      t0: e.timeStamp / 1000,
    };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* a synthetic pointer has nothing to capture */
    }
  }

  shownTerrain() {
    const pitch = this.pitchForScene(this.stage?.id);
    return pitch ? terrainView(pitch, this.pitchFrame()) : null;
  }

  aimCameraShown() {
    return this.shownAim(this.out?.camera);
  }

  // Compare first contact with the original arc until the shot changes.
  drawHandContact(aim: any) {
    if (!this.comparison) return;
    if (this.comparison.key !== handLine(aim)?.key) {
      this.comparison = null;
      return;
    }
    if (this.activeThrowLevel === "hard") return;
    if (aim.marker.blocker) this.comparison.hint = "blocked";
    const ctx = this.ctx;
    // The world already draws the planned arc, including its ground track.
    const contact = this.screenOf(
      aim.marker.blocker ?? this.comparison.contact,
    );
    if (!contact) return;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(contact.x, contact.y, 6, 0, 2 * Math.PI);
    ctx.fillStyle = "#efae28";
    ctx.fill();
    ctx.strokeStyle = "#271d15";
    ctx.stroke();
    ctx.restore();
  }

  // A ground point under the displayed aim camera, in CSS pixels.
  screenOf(pt: Record<string, any>) {
    const camera = this.aimCameraShown();
    if (!pt || !camera) return null;
    const p = projectView(
      this.view,
      camera,
      pt.x,
      pt.y,
      this.shownTerrain()?.height(pt.x, pt.y) ?? 0,
    );
    return p ? { x: p[0], y: p[1] } : null;
  }

  // A standing piece's box on the screen (CSS px) under the displayed aim camera:
  // its foot and its top, hw either side of its middle (the king: 0.3 m tall with its
  // crown, 0.09 m across), or null.
  pieceBox(pt: any, { hw = 0.06, h = 0.34 }: { hw?: number; h?: number } = {}) {
    const camera = this.aimCameraShown();
    if (!pt || !camera) return null;
    const xs: any[] = [];
    const ys: any[] = [];
    for (const dx of [-hw, hw])
      for (const dy of [-hw, hw])
        for (const z of [0, h]) {
          const p = projectView(this.view, camera, pt.x + dx, pt.y + dy, z);
          if (p) (xs.push(p[0]), ys.push(p[1]));
        }
    if (!xs.length) return null;
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  // The target's ring on the screen as the aim draws it (target-ring.ts), or null.
  // The king's box (pieceBox) and the target ring's, as one box: the line from the
  // stance runs through both, so under it is under the king and beside it clears both.
  coachAvoid() {
    const k = this.pieceBox(
      this.items?.find((it: Record<string, any>) => it.kind === "king"),
    );
    const ring = this.targetRing();
    if (!k || !ring?.outline?.length) return k;
    const xs = ring.outline.map((p) => p.x).concat([k.x, k.x + k.width]);
    const ys = ring.outline.map((p) => p.y).concat([k.y, k.y + k.height]);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    return {
      x,
      y,
      width: Math.max(...xs) - x,
      height: Math.max(...ys) - y,
    };
  }

  targetRing() {
    const cam = this.aimCameraShown();
    if (!cam) return null;
    const terrain = this.shownTerrain();
    return targetRing(this.out?.aim?.marker, (x, y) =>
      projectView(this.view, cam, x, y, terrain?.height(x, y) ?? 0),
    );
  }

  near(pt: any, x: number, y: number, r: number) {
    const p = this.screenOf(pt);
    return !!p && Math.hypot(p.x - x, p.y - y) <= r;
  }

  // For a baton tap, try the visible wood before the ground behind it.
  // Drags never come through here and keep their precise offsets.
  tapPoint(x: number, y: number) {
    const aim = this.out?.aim;
    const cam = this.aimCameraShown();
    if (cam && !this.wide && aim?.projectile === "baton") {
      const piece = visibleWoodAt(
        this.view,
        cam,
        this.items,
        this.engine.geometry,
        x,
        y,
      );
      if (
        piece &&
        !piece.toppled &&
        (piece.kind === "kubb" || piece.kind === "king") &&
        piece.y > Math.max(0.5, aim.forwardY ?? 0)
      )
        return piece;
    }
    return this.ground(x, y, cam);
  }

  ground(x: number, y: number, cam: any = this.aimCameraShown()) {
    return cam ? groundUnder(this.view, cam, x, y) : null;
  }

  // Where a finger's aim drag puts the circle: the circle's screen point at
  // the press plus half the finger's travel since (tune.touchAim), on the
  // ground under the camera of the press (the aim camera follows the circle,
  // so the press's camera keeps the drag steady). As the iPhone's: a tap
  // places, a drag nudges.
  relAim(p: Record<string, any>) {
    const k = tune.touchAim;
    return this.ground(
      p.rel.x + (p.x - p.x0) * k,
      p.rel.y + (p.y - p.y0) * k,
      p.rel.cam,
    );
  }

  move(e: PointerEvent) {
    if (this.freeCam.pointers.has(e.pointerId)) {
      const { x, y } = this.pos(e);
      if (this.freeOn()) this.freeCam.move({ id: e.pointerId, x, y });
      e.preventDefault();
      return;
    }
    const p = this.ptr;
    if (p?.kind === "two") return this.twoMove(p, e);
    if (!p || p.id !== e.pointerId) return;
    const { x, y } = this.pos(e);
    const dx = x - p.x,
      dy = y - p.y,
      dt = e.timeStamp - p.lastTime;
    p.lastTime = e.timeStamp;
    p.x = x;
    p.y = y;
    const travel = Math.hypot(x - p.x0, y - p.y0);
    const starting = !p.moved;
    if (travel > tune.tapSlop) p.moved = true;
    if (p.axes) {
      if (
        !p.moved ||
        this.phase !== "aim" ||
        !this.mayAct() ||
        !this.out?.aim?.marker
      )
        return;
      p.kind = "target";
      const m = this.out.aim.marker;
      const delta = Math.hypot(dx, dy);
      const speed = (delta * 1000) / Math.max(1, dt);
      const scale =
        aimScale(this.items, m, speed) *
        (starting ? Math.min(1, (travel - tune.tapSlop) / delta) : 1);
      const a = p.axes;
      this.aimResult(
        this.engine.setTarget(
          m.x + (dx * a.x + dy * a.y) * scale,
          m.y + (dx * a.y - dy * a.x) * scale,
          false,
        ),
      );
      const at = this.screenOf(this.out.aim.marker);
      if (
        at &&
        (!this.lens ||
          Math.hypot(x - this.lens.x, y - this.lens.y) < this.lens.r + 30 ||
          Math.hypot(at.x - this.lens.x, at.y - this.lens.y) < this.lens.r + 34)
      ) {
        this.lens = {
          ...lensPlace(this.W, this.H, at, p, this.L.pitch),
          axes: a,
        };
      }
      return;
    }
    if (p.kind === "tap" && p.moved && p.rel) {
      // a finger's drag anywhere on the pitch moves the circle (relAim)
      p.kind = "target";
      const g = this.relAim(p);
      if (g) this.aimResult(this.engine.setTarget(g.x, g.y, false));
    } else if (p.kind === "target") {
      if (p.rel && !p.moved) return; // a finger on the circle: a tap, so far
      const g = p.rel ? this.relAim(p) : this.ground(x, y);
      if (g) this.aimResult(this.engine.setTarget(g.x, g.y, false));
    } else if (p.kind === "stance") {
      const g = this.ground(x, y);
      if (g) this.aimResult(this.engine.setStance(g.x, g.y));
    } else if (p.kind === "punish") this.punishPointer(x, y);
    else if (p.kind === "raise" && p.moved && p.raiseShape) this.raiseDragTo(p);
  }

  up(e: { pointerId: number }, cancelled: boolean) {
    if (this.freeCam.up({ id: e.pointerId })) return;
    const p = this.ptr;
    if (p?.kind === "two") {
      // either finger lifted ends the stance swipe
      if (p.at.has(e.pointerId)) {
        this.ptr = null;
        this.standPeekUntil = performance.now() + tune.standPeek * 1000;
      }
      return;
    }
    if (!p || p.id !== e.pointerId) return;
    this.ptr = null;
    if (p.axes && p.moved) {
      // The engine already has the last point drawn. Never recast the
      // release through a camera that moved, or snap a deliberate offset.
      if (cancelled) this.lens = null;
      else if (this.lens) this.lens.until = performance.now() + 350;
      return;
    }
    if (p.kind === "target" && p.moved && !cancelled) {
      const g = p.rel ? this.relAim(p) : this.ground(p.x, p.y);
      if (g) this.aimResult(this.engine.setTarget(g.x, g.y, true));
    } else if (
      (p.kind === "tap" || p.kind === "target") &&
      !p.moved &&
      !cancelled
    ) {
      const g = this.tapPoint(p.x, p.y);
      if (g && (g.y > 0.5 || (p.kind === "target" && !p.rel)))
        this.aimResult(this.engine.setTarget(g.x, g.y, true));
    } else if (p.kind === "raise") {
      // a drag on the kubb: past half way it stands on the end it was tipped
      // toward; short of that it lies back down and nothing is sent
      const drag = this.raiseDrag;
      this.raiseDrag = null;
      this.raiseSel = null;
      if (cancelled || this.phase !== "raise") return;
      if (!p.moved) {
        const i = this.raisePick(p.x, p.y);
        if (i != null) this.raiseTap(i);
      } else if (drag && drag.t >= raiseTune.stand) this.raiseTap(drag.i);
    }
  }

  punishPointer(x: number, y: number) {
    const g = this.ground(x, y, punishCamera(this.need));
    if (g) this.punishMove(g.x, g.y);
  }

  aimResult(r: Record<string, any>) {
    if (r && r.aim) this.out = { ...this.out, aim: r.aim, camera: r.camera };
  }

  // THROW with the timed power (timed.ts beginDescent): the ring starts down.
  // `count`: started by the count of a throw to go (togo-count.ts), which nothing else starts.
  startDescent(t: number, count = false) {
    if (!count && this.togo.waits()) return false;
    // a let-down's half second: the fumbled swing's next tap starts nothing
    if (!timedRearmed(this.timedLast, performance.now())) return false;
    this.cancelSwipe();
    const timing = this.out?.dial?.timing;
    if (this.hand4 && !timing) return false;
    this.timedSwing = beginDescent(t, this.activeThrowLevel);
    if (this.hand4) {
      this.timedSwing.descent = timing.descent;
      this.timedSwing.sweep = timing.sweep;
      if (this.lesson === "guided") this.timedSwing.guide = timing;
      this.lastLine = handLine(this.out.aim);
      this.comparison = null;
    }
    if (this.handLook) {
      this.slide = this.standDrag = null;
      this.hud.tray.setOpen(null);
    }
    this.timedLast = null;
    this.planOff();
    this.nudge.meterPressed();
    return true;
  }

  // The THROW button (the hint in the throw tray or the rail, hud.ts; web 3.1.15):
  // one press is THROW, then POWER and RELEASE, as Space is, at time t (s). The bar
  // comes up at its home, clear of the finger on the button. False when it took
  // nothing (not this player's throw, a card or the menu over the pitch).
  throwButton(t: number, lag = 0) {
    this.sound?.unlock();
    if (this.modal || this.phase !== "aim" || !this.mayAct()) return false;
    // a mode's card over the pitch (Baseball's between halves): THROW ends it, as its
    // own button does, and the next press throws
    if (this.modeHost?.holding) return this.modeHost.skip();
    if (
      this.out?.aim?.watching ||
      this.racePausedAt != null ||
      this.pendingHand ||
      this.frozen
    )
      return false;
    const stroke = this.timedSwing;
    if (stroke) {
      // Only the two taps judged against the picture are corrected.
      t -= lag;
      stroke.lag = lag;
      if (stroke.guide && !atMark(stroke, t)) return true;
      if (this.hand4 && timedLate(stroke, t)) {
        this.timedDial({}, t + lag);
        return true;
      }
      this.timedSwing = null;
      if (stroke.phase === "descent") this.timedPowerTap(stroke, t);
      else this.timedTap(stroke, t);
      return true;
    }
    if (this.ptr) return false;
    this.aimInput();
    this.nudge.input();
    if (this.startDescent(t) && lag) this.timedSwing.lag = lag;
    return true;
  }

  // POWER: the tap's depth is the pull; the forward swing starts from it, and the
  // next tap is the release (timedTap). A tap too soon lets the throw down.
  timedPowerTap(stroke: Stroke, t: number) {
    const r = powerTap(stroke, t, this.out?.dial);
    if (r.why) {
      if (this.lesson) this.fumbles++;
      else learning.letDown(this);
      this.timedLast = {
        words: timedWords(r),
        letDown: true,
        miss: "start",
        arm: timedArm(stroke, t),
        back: 0,
        at: performance.now(),
      };
      return;
    }
    this.timedSwing = stroke;
  }

  // The tap: the throw as touch samples, fed to the engine on the next frame.
  timedTap(stroke: Stroke, t: number) {
    const r = timedRelease(stroke, t);
    const plan = this.out?.aim?.plan;
    const off = r.why ? null : timedOff(stroke, r.stop!, plan);
    this.timedLast = {
      words: timedWords(r, off),
      off,
      back: stroke.back,
      stop: r.stop,
      letDown: !!r.why,
      miss: r.why ? (r.why === "early" ? "soon" : "release") : null,
      arm: timedArm(stroke, t),
      bands: this.throwBands ? { ...this.throwBands } : null,
      at: performance.now(),
    };
    if (r.why) {
      if (this.lesson) this.fumbles++;
      else learning.letDown(this);
      return;
    }
    if (this.hand4) {
      this.pendingHand = r;
      this.fumbles = 0;
      this.nudgeEnd = true;
      return;
    }
    const size = this.targetSize();
    const made = size > 1 ? nearerTaps(r, this.out?.dial, size) : r;
    this.touchSamples.push(...timedSamples(made, this.out?.dial));
    this.nudgeEnd = true;
  }

  // The throw being made here is let go of: a timed swing let go and sweeping, the
  // keys' pull, and a tap's samples not yet fed (the engine hears a cancel).
  cancelSwipe() {
    this.pendingHand = null;
    this.timedSwing = null;
    if (this.touchSamples.length) this.touchSamples = [{ phase: "cancel" }];
  }

  // The wheel over the pitch: the free camera's closer and farther, and nothing else.
  // Where the thrower stands without a control (the owner, 2026-12-04: "stand, we're
  // going to make a 2-finger scroll, and ... left and right scroll on the web for
  // that"): two fingers swiped across the screen, or a sideways scroll (a trackpad's
  // two fingers, a mouse's tilt wheel), walk the stance along the line, the whole
  // screen's width the whole line. With the timed release (src/game/timed.ts).
  standWanted() {
    return (
      !this.handLocked() &&
      this.phase === "aim" &&
      !this.modal &&
      this.mayAct() &&
      !this.freeOn() &&
      !this.out?.aim?.watching
    );
  }

  // px sideways along the line; py up the screen steps forward (toward the
  // advantage line), down steps back: the screen's width is the line, its height the
  // ground from the farthest back to the farthest forward
  standBy(px: number, py = 0) {
    const span = standSpan(this.out?.aim);
    this.standStep(
      (px / Math.max(1, this.W)) * (span.x1 - span.x0),
      (-py / Math.max(1, this.H)) * (span.yFront - span.yBack),
    );
  }

  // A second finger down while the first is on the pitch: the first's press is let
  // go of, and the two walk the stance.
  twoFingers(e: PointerEvent) {
    if (e.pointerType !== "touch" || e.pointerId === this.ptr.id) return false;
    if (!this.standWanted()) return false;
    const first = this.ptr;
    if (first.kind !== "tap" && !(first.kind === "target" && first.axes))
      return false;
    this.lens = null;
    e.preventDefault();
    const { x, y } = this.pos(e);
    const at = new Map([
      [first.id, [first.x ?? first.x0 ?? x, first.y ?? first.y0 ?? y]],
      [e.pointerId, [x, y]],
    ]);
    this.timedLast = null;
    this.ptr = { kind: "two", id: first.id, at };
    this.nudge.input();
    return true;
  }

  twoMove(p: Record<string, any>, e: PointerEvent) {
    if (!p.at.has(e.pointerId)) return;
    e.preventDefault();
    const { x, y } = this.pos(e);
    const [x0, y0] = p.at.get(e.pointerId);
    p.at.set(e.pointerId, [x, y]);
    // the middle of the two moves by half of one finger's move
    if ((x !== x0 || y !== y0) && this.standWanted())
      this.standBy((x - x0) / 2, (y - y0) / 2);
  }

  wheel(e: WheelEvent) {
    if (
      !this.freeOn() &&
      Math.abs(e.deltaX) > Math.abs(e.deltaY) &&
      this.standWanted()
    ) {
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
      this.standBy(px);
      return;
    }
    if (!this.freeOn()) return;
    e.preventDefault();
    this.freeCam.wheel(e.deltaY, e.deltaMode);
  }

  releaseAll() {
    this.lens = null;
    this.freeCam.cancel();
    this.cancelSwipe();
    this.keys.clear();
    this.planHeld = false;
    this.slide = null;
    if (this.ptr) {
      this.ptr = null;
    }
  }

  // Space or Enter on the throw: true when the key was the throw's. Space on a
  // focused button or field is that control's, never a throw (one that has just given
  // the focus up is no longer: game-input.ts letGo).
  keyThrow(e: KeyboardEvent) {
    const t = document.activeElement as HTMLElement;
    if (
      isTyping(t) ||
      (t &&
        t !== document.body &&
        t !== this.canvas &&
        t.closest?.("button, a, select, [role=button], [role=slider]"))
    )
      return false;
    if (e.repeat) {
      if (this.timedSwing) e.preventDefault();
      return !!this.timedSwing;
    }
    const t1 = e.timeStamp / 1000;
    if (this.hand4) {
      const handled = this.throwButton(t1);
      if (handled) e.preventDefault();
      return handled;
    }
    if (this.timedSwing) {
      e.preventDefault();
      const stroke = this.timedSwing;
      this.timedSwing = null;
      if (this.phase === "aim" && this.mayAct()) {
        if (stroke.phase === "descent") this.timedPowerTap(stroke, t1);
        else this.timedTap(stroke, t1);
      }
      return true;
    }
    if (
      this.phase !== "aim" ||
      !this.mayAct() ||
      this.ptr ||
      this.out?.aim?.watching
    )
      return false;
    e.preventDefault();
    // Space is THROW, POWER and RELEASE: three presses
    this.startDescent(t1);
    return true;
  }

  keyDown(e: KeyboardEvent) {
    // scenery (the game's home) takes no keys: the page's menu keeps them all
    if (this.scenery) return;
    if (this.modal || e.metaKey || e.ctrlKey || e.altKey) return;
    const code = e.code;
    // the throw from the keyboard: Space (or Enter) is THROW, then the power tap,
    // then the release tap
    if (keyIs("throw", e) && this.keyThrow(e)) return;
    if (this.handLocked()) return;
    // a watched raise: a key skips to its end
    if (
      this.phase === "lift" &&
      !isTyping(e.target) &&
      !e.repeat &&
      !keyIs("focus", e) &&
      e.key !== "Shift"
    ) {
      if (this.skipLifts()) {
        e.preventDefault();
        return;
      }
    }
    // a watcher's camera keys (docs/OBSERVER.md); never while typing
    if (this.freeOn() && !isTyping(e.target) && this.freeCam.key(code, true)) {
      e.preventDefault();
      return;
    }
    this.nudge.input();
    if (!isTyping(e.target)) this.aimInput();
    if (HELD.some((action) => keyIs(action, e))) {
      this.keys.add(code);
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if (keyIs("arcUp", e)) this.planStep("arc", 1);
    else if (keyIs("arcDown", e)) this.planStep("arc", -1);
    else if (keyIs("sideLeft", e)) this.planStep("side", -1);
    else if (keyIs("sideRight", e)) this.planStep("side", 1);
    else if (keyIs("planHold", e)) {
      this.planHeld = true;
      const up = (u: Record<string, any>) => {
        if (u.code === code) {
          this.planHeld = false;
          window.removeEventListener("keyup", up);
        }
      };
      window.addEventListener("keyup", up);
    } else if (keyIs("skip", e) && this.phase === "play") this.skip();
    else return;
    e.preventDefault();
  }
}

// The keys held while pressed (Game.keys): the aim's and the stand's.
const HELD = [
  "aimLeft",
  "aimRight",
  "aimUp",
  "aimDown",
  "standLeft",
  "standRight",
  "standUp",
  "standDown",
];

// The throw's distance as the meter shows it beside the prompt, on an inverted
// tab: the plan's own distance, from the stance to the circle (session aimView's
// plan.dist), else the two points' (an older engine), in the canvas's capitals.
// metresWords says how it is rounded.
export function distanceWords(aim: Record<string, any> | null) {
  const p = aim?.plan;
  let d = Number.isFinite(p?.dist) ? p.dist : null;
  if (d == null && aim?.marker && aim?.thrower)
    d = Math.hypot(aim.marker.x - aim.thrower.x, aim.marker.y - aim.thrower.y);
  return metresWords(d);
}

// A distance in metres as the meter's tab writes it: to the tenth under
// `tenthsUnder` (a field kubb close in, where half a metre is a third of the
// throw: 1.5 m was read "2 M", a QA note of 2026-11-22), as the rail's "TARGET
// 2.3 M" and STAND's "0.8 M RIGHT" write theirs; to the whole metre from there
// out ("8 M"), where a tenth changes nothing a thrower does. Never under 0.1 M;
// null for no distance.
export const tenthsUnder = 5;
export function metresWords(d: number | null | undefined) {
  if (!Number.isFinite(d) || d <= 0) return null;
  const tenth = Math.max(0.1, Math.round(d * 10) / 10);
  return tenth < tenthsUnder
    ? `${decimal(tenth.toFixed(1))} M`
    : `${Math.round(d)} M`;
}

// A key pressed in a text box is the text's, not the camera's.
function isTyping(t: any) {
  const tag = t?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || !!t?.isContentEditable;
}
