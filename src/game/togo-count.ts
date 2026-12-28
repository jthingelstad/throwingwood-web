// The throw to go with both sides at once (the engine's docs/SESSION.md "The throw to go
// together"): 3, 2, 1, then the swing starts by itself, on every device at the same moment.
// The aim may be set before the count and during it. A swing let go by is a miss.
//
// On a pitch the count is the pitch's (PROTOCOL.md 5c `togo`); in a game on this device
// alone it is made here, a moment after the baton is up (LEAD_MS), and begins again after
// whatever came over the pitch.
import type { Game } from "./game.ts";
import { h } from "../ui/dom.ts";
import { phrase } from "./translate.ts";

const LEAD_MS = 1500; // before a count made here: the words of what is being thrown for
const GO_MS = 700; // how long GO stands
// Later than this after GO a swing cannot be started and still be in for everyone
// (somebody who came back late): it is let go by.
export const LATEST_MS = 2500;

// The count as a pitch says it: when both swings start, on this page's clock (ms, as
// performance.now()), or null while somebody is awaited; and the sides whose baton is in.
export type TogoClock = {
  round: number | null;
  at: number | null;
  held: string[];
};

// What the count shows `t` ms from GO: 3, 2, 1, 0 for GO, or null for nothing.
export function countShown(t: number | null, count = 3000) {
  if (t === null || t < -count || t >= GO_MS) return null;
  return t >= 0 ? 0 : Math.min(3, Math.ceil((-t / count) * 3));
}

const keyOf = (n: Record<string, any>) => `${n.round}:${n.side ?? ""}`;

export class TogoCount {
  game: Game;
  key = ""; // the round and the side whose baton this is
  at: number | null = null; // GO, on this page's clock
  begun = 0; // when this baton's swing was started, on the same clock, or 0
  sent = new Set<string>(); // the batons, and misses, that have gone from here
  shown: number | null = null;
  el: HTMLElement | null = null;

  constructor(game: Game) {
    this.game = game;
  }

  // A match begun, taken or left.
  forget() {
    this.key = "";
    this.at = null;
    this.begun = 0;
    this.sent.clear();
    this.show(null);
  }

  get need(): any {
    const n = this.game.need;
    return this.game.mode === "match" && n?.kind === "togo" && n.together
      ? n
      : null;
  }

  // The pitch's count for this round, or null (none yet, or a game on this device alone).
  clock(n: any = this.need): TogoClock | null {
    const c = this.game.togoClock?.() ?? null;
    return c && c.round === n?.round ? c : null;
  }

  // Whether the baton this device would throw has gone already.
  done(n: any = this.need) {
    if (!n?.together || !n.side) return false;
    return this.sent.has(keyOf(n)) || !!this.clock(n)?.held.includes(n.side);
  }

  // The sides still to throw, for the line that says who is waited for.
  owe(n: any): string[] {
    const held = [...(this.clock(n)?.held ?? []), n.together?.held];
    return (n.owe ?? []).filter(
      (s: string) => !held.includes(s) && !this.sent.has(`${n.round}:${s}`),
    );
  }

  // Whether THROW does nothing: the swing starts by itself.
  waits() {
    return !!this.need && !this.game.timedSwing;
  }

  // Each frame of the game's.
  tick(now = performance.now()) {
    const { game } = this;
    const n = this.need;
    if (!n || game.phase === "play") return this.show(null);
    const key = keyOf(n);
    if (this.key !== key) {
      this.key = key;
      this.at = null;
      this.begun = 0;
    }
    const shared = !!game.togoClock?.();
    const mine = game.phase === "aim" && game.mayAct() && !this.done(n);
    const busy = !!(game.timedSwing || game.pendingHand || game.nudgeEnd);
    // (thrown already, on this pitch: a page that came back knows only now)
    if (game.phase === "aim" && !busy && this.done(n))
      game.enter(game.engine.view());
    const held = !!(game.modal || game.modeHost?.holding || game.frozen);
    if (shared) this.at = this.clock(n)?.at ?? null;
    else if (!mine || (held && !busy)) this.at = null;
    else this.at ??= now + LEAD_MS + n.together.count;
    const t = this.at === null ? null : now - this.at;
    this.show(countShown(t, n.together.count));
    if (!mine || t === null || t < 0 || busy || game.engine.job) return;
    const last = game.timedLast;
    const letDown = this.begun && last?.letDown && last.at >= this.begun;
    if (letDown || t > LATEST_MS)
      return game.sendBaton({ type: "togoMiss", side: n.side, round: n.round });
    if (held) return;
    // (from GO itself, so both swings are at the same place at the same moment)
    if (game.startDescent((t < 200 ? this.at! : now) / 1000, true))
      this.begun = now;
  }

  show(n: number | null) {
    if (n === this.shown) return;
    this.shown = n;
    this.el?.remove();
    this.el = null;
    const { game } = this;
    if (n === null || !game.ui || game.quiet) return;
    this.el = h(
      `div.togo-count${n ? "" : ".go"}${game.reduced ? ".calm" : ""}`,
      { "data-test": "togo-count", "aria-live": "assertive" },
      n ? String(n) : phrase("GO"),
    );
    game.ui.append(this.el!);
    if (n) game.sound?.zap?.(0.5);
    else {
      game.sound?.chord?.();
      globalThis.navigator?.vibrate?.(40);
    }
  }
}
