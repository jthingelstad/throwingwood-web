// A game mode over the pitch (docs/MODES.md "The module"): the one place the game and a
// mode's module (src/modes/<id>/) meet. The Game holds a host while it plays a mode
// (Game.useMode) and tells it each view it takes; the host mounts the module's parts over
// the canvas, hands them the engine's `need().variant`, plays the moments of what the last
// action caused, and shows the end. It knows no mode by name.
import type { Action, Need, View } from "../engine/answers.ts";
import { h } from "../ui/dom.ts";
import { keyNamed } from "./inputs.ts";

// The longest the game stands still for one moment, ms: a part that never finishes must
// not stop a match.
export const MOMENT_MAX_MS = 8000;

// The maker of a mode's scene: the one named (a match's `scene`) when it is the mode's,
// else its first.
export function sceneMaker(mod: Record<string, any> | null, id: any = null) {
  const scenes = mod?.scenes ?? {};
  return (
    (Object.hasOwn(scenes, id ?? "") ? scenes[id] : null) ??
    Object.values(scenes)[0] ??
    null
  );
}

// A revised race can have the same winner but different times, splits
// or standings. In that case the original card and its pending best are stale.
const resultOf = (need: any) =>
  JSON.stringify([
    need?.winner?.winner ?? need?.winner ?? null,
    need?.winner?.how ?? need?.how ?? null,
    need?.variant?.order,
    need?.variant?.lanes,
  ]);

export class ModeHost {
  declare game: any;
  declare mod: any;
  declare actions: any;
  declare root: any;
  declare holding: boolean;
  declare seen: string | null;
  declare gone: boolean;
  declare view: any;
  declare parts: any;
  declare picking: any;
  declare ended: boolean;
  declare wholeWas: any;
  declare layer: any;
  declare slots: any;
  declare dressed: any;
  declare closeHow: any;
  declare endEarly: boolean;
  declare endOf: string | null;
  declare playing: any;
  declare turn: any;
  declare holds: Set<any> | null;
  declare runCap: any;

  // game: the Game. mod: the module. root: the page's #ui. actions: what the shell offers
  // at the end ({ again, home, games }, each a function or absent).
  constructor(
    game: Record<string, any>,
    mod: Record<string, any>,
    { root, actions = {} }: { root?: any; actions?: any } = {},
  ) {
    this.game = game;
    this.mod = mod;
    this.actions = actions;
    this.root = root;
    this.holding = false; // a moment is playing: no aim, no computer, no input
    this.seen = null; // the action whose events were played (stampOf)
    this.gone = false;
    this.view = null;
    this.parts = {};
    this.picking = null;
    this.ended = false;
    this.wholeWas = undefined; // the pitch view to go back to, while whole(true)
    this.layer = h("div.mode-layer", { "data-test": "mode" });
    this.slots = {};
    for (const part of ["hud", "moments", "end", "how"]) {
      this.slots[part] = h(`div.mode-${part}`, {
        "data-test": `mode-${part}`,
      });
      this.layer.append(this.slots[part]);
    }
    if (mod.css)
      this.layer.prepend(h("style", { "data-mode": mod.id }, mod.css));
    root.append(this.layer);
    // the page's own parts that are Kubb's alone hide by these (styles/game/modes.css)
    root.dataset.variant = mod.id;
    if (mod.strip === false) root.dataset.variantStrip = "off";
    // nobody's turn to say (a race)
    if (mod.turns === false) root.dataset.variantTurns = "off";
    this.dress(game.viewData?.scene);
    this.parts.hud = mod.hud?.(this.context("hud"));
    this.parts.moments = mod.moments?.(this.context("moments"));
  }

  // How the game paces this mode's throws: "race" (src/game/game.ts racePace), or null.
  get pace() {
    return this.mod.pace ?? null;
  }

  // The pitch in the mode's own scene.
  dress(id: string) {
    const make = sceneMaker(this.mod, id);
    if (!make || make === this.dressed) return;
    this.dressed = make;
    this.game.useLook(make({ reduced: !!this.game.reducedMotion?.matches }));
  }

  // What a part is given: its own element, and the game through a few calls. A part keeps
  // to these; it never reaches for the Game.
  context(part: string) {
    const { game } = this;
    const host = this;
    return {
      root: this.slots[part],
      // the engine's words now
      view: () => host.view,
      need: () => game.need,
      // whether this device acts now, the side it plays ("A", "B", or null watching) and
      // a side's { name, face, said? } as the score strip has them
      mayAct: () => game.mayAct() && !host.holding,
      // whether what is asked now is this player's, a moment playing or not: on a team it
      // is one player's
      myTurn: () => game.mayAct(),
      // the hand is up: the next press is POWER's or RELEASE's
      swinging: () => !!game.timedSwing,
      mySide: () => game.mySide(),
      side: (X: string) => game.sideLook(X),
      // the mode's own action: act({ act: "choose", bat: "last" }) -> { ok, why? }
      act: (action: Action) => host.act(action),
      // the next tap on the pitch, for a move that is aimed: { kubb } or { x, y } in the
      // frame the view is in, or null when it is given up (cancelPick, Escape)
      pick: (kind: string) => host.pick(kind),
      cancelPick: () => host.endPick(null),
      // the whole pitch on the screen, a phone's too, while a move is aimed; as it was on
      // whole(false), the next view, or when the mode goes
      whole: (on: boolean) => host.whole(!!on),
      // a ground point ({ x, y }, the view's frame) on the screen, CSS px, or null
      screenOf: (pt: any) => game.screenOf(pt),
      items: () => game.items,
      // a race (pace "race"): its clock, ms since GO, and the other lanes' pieces
      // a race's clock, ms since GO; null for any other mode
      clock: () => (game.racing ? game.raceNow() : null),
      // on a shared pitch, where the race is everybody's to the end
      shared: () => !!game.raceSince,
      // whether the person in a lane has gone from it
      away: (L: any) => game.laneAway?.(L) === true,
      lanes: () => game.raceLanes ?? null,
      lanesFrame: () => game.raceFrame ?? "A", // the frame those pieces are in
      // a lane's last throw as it was `t` s after its release: { items, done, view
      // ("B": the items are in that side's frame), ... }
      laneAt: (L: string, t: number) => game.engine?.showAt(t, L) ?? null,
      // the minimap's box on the screen, CSS px ({ x, y, width, height }), or null
      minimap: () => game.L?.minimap ?? null,
      // a race against the computer held while the page is away, and let go: pause()
      // says whether it paused (a shared pitch's never does). The game itself holds one
      // while the menu or a sheet is open (Game.raceHold)
      pause: () => game.racePause(),
      paused: () => game.racePausedAt != null,
      resume: () => game.raceBack(),
      sound: game.sound,
      reduced: () => !!game.reducedMotion?.matches,
      openHow: () => host.showHow(),
      actions: this.actions,
      ...(part === "moments" ? { hold: () => host.hold() } : {}),
    };
  }

  whole(on: boolean) {
    const { game } = this;
    if (on === (this.wholeWas !== undefined)) return;
    if (on) {
      this.wholeWas = game.pitchView;
      game.setPitchView(true);
    } else {
      // (null, "this device's own", is not setPitchView's to give)
      game.pitchView = this.wholeWas;
      this.wholeWas = undefined;
      game.resize?.();
    }
  }

  // Escape, or a controller's back, before it is the menu's: whether the mode took it.
  back() {
    if (this.parts.how) {
      this.closeHow();
      return true;
    }
    if (this.picking) {
      this.endPick(null);
      return true;
    }
    return !!this.parts.hud?.back?.();
  }

  // The mode has something of its own open on the pitch: a controller's stick and D-pad
  // move about in it, and A picks.
  choosing() {
    return !this.parts.how && !!this.parts.hud?.choosing?.();
  }

  // A controller's press on the pitch, before the game's: whether the mode took it.
  pad(action: string | undefined) {
    return !!this.parts.hud?.pad?.(action);
  }

  // What tells one action's events from the next: how many actions the match has had. A
  // view is read again for many reasons (a new seat, a new camera) with the same events.
  stampOf() {
    const t = this.game.trail;
    return `${t?.start?.length ?? 0}:${t?.actions?.length ?? 0}`;
  }

  // The Game took a view (Game.enter).
  enter(need: Need) {
    const view = need?.variant ?? null;
    if (this.gone) return;
    // practice behind a card (a pitch's lobby, a kept game's) is no mode's game
    this.layer.hidden = !view;
    if (!view) {
      if (this.ended) this.dropEnd();
      return;
    }
    this.view = view;
    const stamp = this.stampOf();
    const first = this.seen === null;
    // a match opened part way (a reload, a pitch joined) does not play its last moment
    const { trail } = this.game;
    const partWay = trail?.partWay === true || trail?.actions?.length !== 0;
    const events =
      stamp !== this.seen && !(first && partWay) ? (view.events ?? []) : [];
    this.seen = stamp;
    this.dress(this.game.viewData?.scene);
    this.endPick(null);
    this.whole(false);
    this.parts.hud?.update?.(view, need);
    // done: over, or (against the computer) the mode's player done before the rest
    const done = need.kind === "over" || this.doneEarly(view);
    // a match that is not over after all (a new game on the same page)
    if (!done && this.ended) this.dropEnd();
    // over another way than the end shown says (a shared race made again from the pitch's
    // log): that end goes, and the right one shows
    if (need.kind === "over" && this.ended && !this.endEarly)
      if (this.endOf !== resultOf(need)) this.dropEnd(true);
    // the end shown early, and now the match is over: the end again, with what that adds
    if (need.kind === "over" && this.endEarly) {
      this.endEarly = false;
      this.endOf = resultOf(need);
      this.parts.end?.show?.(need, view);
    }
    this.playing = this.play(events, view)
      .catch((err) => this.game.onError?.(err))
      .then(() => {
        // (the same view read again while its moments play waits for them)
        if (this.gone || this.holding) return;
        const over = this.game.need?.kind === "over";
        if (!over && !this.doneEarly(this.view)) return;
        this.showEnd(!over);
      });
  }

  async play(events: Record<string, any>[], view: View) {
    if (!events.length || !this.parts.moments?.play) return;
    const turn = (this.turn = (this.turn ?? 0) + 1);
    this.holding = true;
    try {
      for (const event of events) {
        await this.within(() => this.parts.moments.play(event, view));
        // a newer action's moments took over, or the mode is gone
        if (this.gone || turn !== this.turn) return;
      }
    } finally {
      if (turn === this.turn) {
        this.holding = false;
        if (!this.gone) this.game.modeReleased?.();
      }
    }
  }

  // One moment, MOMENT_MAX_MS at most. That time does not run while the moment holds the
  // game for a person who is reading (ctx.hold), and starts again once it lets go.
  async within(play: (...args: any[]) => any) {
    const holds = (this.holds = new Set<any>());
    let timer: any;
    let out: any;
    const late = new Promise((done) => (out = done));
    const run = (this.runCap = () => {
      clearTimeout(timer);
      if (!holds.size) timer = setTimeout(out, MOMENT_MAX_MS);
    });
    run();
    try {
      await Promise.race([Promise.resolve(play()), late]);
    } finally {
      clearTimeout(timer);
      if (this.runCap === run) this.holds = this.runCap = null;
    }
  }

  // Keeps the game waiting on the moment that is playing; the answer lets it go.
  hold() {
    const { holds, runCap } = this;
    if (!holds) return () => {};
    const mine: Record<string, any> = {};
    holds.add(mine);
    runCap();
    return () => {
      if (holds.delete(mine) && this.holds === holds) runCap();
    };
  }

  // Ends the moment that is playing, for a player who is ready. False when the mode's
  // moments cannot be cut short.
  skip() {
    const { moments } = this.parts;
    if (!this.holding || !moments?.skip) return false;
    moments.skip();
    return true;
  }

  act(action: Action) {
    const { game } = this;
    if (this.holding) return { ok: false, why: "wait" };
    if (!game.mayAct()) return { ok: false, why: "not yours" };
    return game.actVariant(action);
  }

  // ---------- picking on the pitch ----------

  pick(kind: string) {
    this.endPick(null);
    return new Promise((done) => {
      const { game } = this;
      const at = (e: { clientX: number; clientY: number }) => {
        const box = game.canvas.getBoundingClientRect();
        const x = e.clientX - box.left;
        const y = e.clientY - box.top;
        const got = kind === "kubb" ? this.kubbAt(x, y) : this.pointAt(x, y);
        // a tap on nothing leaves the pick open: the next tap may hit
        if (got) this.endPick(got);
      };
      const cover = h("div.mode-pick", { "data-test": "mode-pick" });
      cover.addEventListener("pointerup", at);
      const key = (e: KeyboardEvent) => {
        if (!keyNamed("back", e)) return;
        e.stopPropagation();
        this.endPick(null);
      };
      addEventListener("keydown", key, true);
      this.layer.prepend(cover);
      this.picking = (got: Record<string, any> | null) => {
        removeEventListener("keydown", key, true);
        cover.remove();
        done(got);
      };
    });
  }

  endPick(got: Record<string, any> | null) {
    const end = this.picking;
    this.picking = null;
    end?.(got);
  }

  // The kubb whose box on the screen holds the tap, a finger's width round it, nearest
  // first.
  kubbAt(x: number, y: number, slack = 14) {
    let best: any = null;
    for (const it of this.game.items ?? []) {
      if (it?.kind !== "kubb" || it.id == null) continue;
      const b = this.game.pieceBox(it, { h: 0.16 });
      if (!b) continue;
      const dx = Math.max(b.x - x, 0, x - (b.x + b.width));
      const dy = Math.max(b.y - y, 0, y - (b.y + b.height));
      const d = Math.hypot(dx, dy);
      if (d <= slack && (!best || d < best.d)) best = { d, kubb: it.id };
    }
    return best && { kubb: best.kubb };
  }

  pointAt(x: number, y: number) {
    const g = this.game.ground(x, y);
    return g ? { x: g.x, y: g.y } : null;
  }

  // ---------- the end and the rules ----------

  // A mode's player done before its match is over (`doneEarly(view)`: out of a race the
  // computers play on in), at Home only: a shared pitch's match is everybody's to the end.
  doneEarly(view: View) {
    if (!view || !this.mod.doneEarly) return false;
    if (this.game.raceSince) return false;
    return !!this.mod.doneEarly(view);
  }

  showEnd(early = false) {
    if (this.ended) return;
    this.ended = true;
    this.endEarly = early;
    this.endOf = resultOf(this.game.need);
    // a race held while the page was away, and ended by the throw then in the air
    this.game.raceResume?.();
    // the rest of the match runs out behind the end, fast (Game.raceRush)
    if (early) this.game.raceRush?.();
    this.parts.end ??= this.mod.end?.(this.context("end"));
    this.parts.end?.show?.(this.game.need, this.view);
  }

  // replaced: the match ended another way than this end says, so what it says never was
  dropEnd(replaced = false) {
    this.ended = false;
    this.endEarly = false;
    this.endOf = null;
    this.parts.end?.destroy?.({ replaced });
    this.parts.end = null;
    this.slots.end.replaceChildren();
  }

  showHow() {
    if (this.parts.how || !this.mod.how) return;
    this.game.modal++;
    const close = () => {
      if (!this.parts.how) return;
      this.parts.how.destroy?.();
      this.parts.how = null;
      this.slots.how.replaceChildren();
      this.game.modal = Math.max(0, this.game.modal - 1);
    };
    this.closeHow = close;
    this.parts.how = this.mod.how({ ...this.context("how"), close }) ?? {};
  }

  destroy() {
    if (this.gone) return;
    this.endPick(null);
    this.whole(false);
    this.closeHow?.();
    this.gone = true;
    this.holding = false;
    for (const part of Object.values(this.parts)) part?.destroy?.();
    this.layer.remove();
    delete this.root.dataset.variant;
    delete this.root.dataset.variantStrip;
    delete this.root.dataset.variantTurns;
    if (this.dressed) this.game.useLook(null);
  }
}
