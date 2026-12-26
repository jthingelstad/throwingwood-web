// Emotes where there is no pitch server (web 3.0.28; docs/EMOTES.md "Off a pitch",
// docs/CLIENT.md "Emotes"): a match against bots (the Backyard), practice and watching
// the computer. The same button, picker and favorites as on a pitch, from the account's
// own emotes (GET account/emotes), for a signed-in player while emotes are on. A send
// plays here only: at your place (near) when you play, at the crowd's when you only
// watch, with its sound by the same rules. Nothing goes anywhere and nothing is counted
// in Most used (for now). A match's own emotes ride along in the REPLAY its end card
// offers (kept the way a pitch keeps them), never in its record or its share.
//
// The bots emote too (engine 3.2.1 `banter`, docs/EMOTES.md "Bots"): after each action of
// a match against bots, and when you send one, the engine says whether a bot reacts;
// it plays at the bot's place with its name after the engine's delay, unless a throw is
// in flight by then or a card covers the pitch. For everyone while emotes are on (a guest
// sees emotes too). A bot owns no chips: nothing is counted or sent.
//
//   new LocalEmotes({ game, ui, base, place, when })
//     place()   "near" or "crowd": where your emotes play
//     when()    whether this page is in a match you are in now (the button may show)
//   .tick()     each 100 ms (start() runs it): the button shown or not, the account's
//               emotes asked when someone signs in
//   .keptFor(trail)   the emotes sent in that match, as a replay keeps them, or null
import {
  EmoteBar,
  EmotePlaces,
  coveredByCard,
  prefetchQuick,
} from "../ui/emotes.ts";
import {
  emotesOn,
  emoteCatalog,
  emotesApi,
  emoteTune,
  learnPreview,
  onEmotesBought,
  onEmotesFavSaved,
  onEmotesGate,
} from "../net/emotes.ts";
import { shownSide } from "../ui/bot-words.ts";
import { socialOn } from "../net/social.ts";
import { profileSignedIn } from "./profile.ts";

export const localEmotesTune = { tickMs: 100 };

export class LocalEmotes {
  declare mine: any;
  declare ask: number;
  declare was: boolean | null;
  declare kept: any;
  declare playing: any;
  declare acts: any;
  declare actAt: any;
  declare botKey: string | null;
  declare botN: number;
  declare botTimer: any;
  declare places: EmotePlaces;
  declare bar: EmoteBar;
  declare stops: any;
  declare timer: any;
  declare base: any;
  declare accounts: any;
  declare signedIn: any;
  declare when: any;
  declare fetch: any;
  declare ui: any;
  declare game: any;
  declare place: any;
  declare now: any;
  declare catalog: any;

  constructor({
    game,
    ui,
    base = null,
    place = () => "near",
    when = () => true,
    fetch = null,
    signedIn = profileSignedIn,
    accounts = () => socialOn("accounts"),
    catalog = emoteCatalog(),
    now = Date.now,
  }: {
    game?: any;
    ui?: any;
    base?: any;
    place?: (...args: any[]) => any;
    when?: (...args: any[]) => any;
    fetch?: any;
    signedIn?: (...args: any[]) => any;
    accounts?: (...args: any[]) => any;
    catalog?: any;
    now?: (...args: any[]) => any;
  }) {
    Object.assign(this, {
      game,
      ui,
      base,
      place,
      when,
      fetch,
      signedIn,
      accounts,
      catalog,
      now,
    });
    this.mine = null; // the account's emotes answer (the picker's favorites)
    this.ask = 0;
    this.was = null; // signed in at the last tick
    this.playing = null; // the match or practice on the screen at the last tick (its trail)
    this.kept = null; // { start, list }: this match's emotes for its replay
    this.acts = 0; // the match's actions at the last tick, and when that changed
    this.actAt = now();
    this.botKey = null; // the match and action the engine was last asked about
    this.botN = 0; // the bot emote waiting its delay (a newer one replaces it)
    this.botTimer = null;
    this.places = new EmotePlaces({ catalog, sound: game?.sound ?? null });
    this.bar = new EmoteBar({
      ui,
      catalog,
      mine: () => this.mine,
      send: (id: any) => this.send(id),
    });
    ui.append(this.places.el, this.bar.bar);
    this.stops = [
      onEmotesGate(() => {
        if (!this.on()) this.places.clearAll();
        else this.load();
      }),
      onEmotesFavSaved((mine) => {
        if (!mine || !this.on()) return;
        this.ask++; // a read still out began before this save
        this.mine = mine;
      }),
      onEmotesBought(() => this.load()),
    ];
    const back = () => {
      if (document.visibilityState === "visible") this.again();
    };
    document.addEventListener?.("visibilitychange", back);
    this.stops.push(() =>
      document.removeEventListener?.("visibilitychange", back),
    );
  }

  start() {
    this.tick();
    this.timer = setInterval(() => this.tick(), localEmotesTune.tickMs);
    return this;
  }

  // Emotes shown for this player at all: the switch (or the preview), accounts on and
  // signed in, with an api to ask for their emotes
  on() {
    return (
      !!this.base && this.accounts() && emotesOn() && this.signedIn() === true
    );
  }

  // May this browser send one now: emotes on, and a match (or practice) is on the pitch
  may() {
    return this.on() && !!this.when();
  }

  tick() {
    const signed = this.signedIn() === true;
    if (signed !== this.was) {
      this.was = signed;
      this.mine = null;
      if (signed && this.base && this.accounts()) {
        // the switch off: the chips answer says whether this account sees them first
        if (!socialOn("emotes"))
          learnPreview({
            base: this.base,
            ...(this.fetch ? { fetch: this.fetch } : {}),
          }).then(() => this.load());
        else this.load();
      }
    }
    // the favorites are the account's: a match starting takes what another device chose
    // (PLAY AGAIN never leaves the match on the screen: each one has a trail of its own)
    const playing = this.when() ? (this.game?.trail ?? true) : null;
    if (playing && playing !== this.playing) this.again();
    this.playing = playing;
    const may = this.may();
    this.bar.show(may);
    // a card over the pitch, a sheet, the menu or a replay: no button (the end card
    // leaves the pitch above it, so the button stays)
    this.bar.quiet(coveredByCard(this.ui));
    if (!may && !this.botsMay()) this.places.clearAll();
    this.track();
    this.botTick();
  }

  // ---- the bots' emotes ----

  // A match against bots on the pitch, emotes on, and this page plays in it
  botsMay() {
    const g = this.game;
    return (
      emotesOn() &&
      g?.mode === "match" &&
      !!g.engine?.has?.("banter") &&
      this.place() !== "crowd" &&
      !!this.when()
    );
  }

  // Is a throw in flight, or the engine busy with one?
  flying() {
    const g = this.game;
    return g.phase === "play" || g.phase === "lift" || !!g.engine?.job;
  }

  // After each action (once it has settled), ask the engine whether a bot reacts
  botTick() {
    const g = this.game;
    if (!this.botsMay() || this.flying()) return;
    const trail = g.trail;
    if (trail?.kind !== "match") return;
    const key = `${trail.start}|${trail.actions?.length ?? 0}`;
    if (key === this.botKey) return;
    this.botKey = key;
    this.botAsk({});
  }

  botAsk(arg: any) {
    let r: any = null;
    try {
      r = this.game.engine.call("banter", arg);
    } catch {
      return;
    }
    if (r?.emote) this.botShow(r.emote);
  }

  // One bot emote, after its delay: at the near place for a bot on your side, else far
  botShow(e: Record<string, any>) {
    if (typeof e?.id !== "string") return;
    const n = ++this.botN;
    clearTimeout(this.botTimer);
    this.botTimer = setTimeout(
      () => {
        if (n !== this.botN || !this.botsMay() || this.flying()) return;
        if (coveredByCard(this.ui)) return;
        // a bot on your side (a teammate) at your place, else across the pitch
        const mine = this.game.mySide?.();
        const place = (mine ? e.side === mine : e.withPerson === true)
          ? "near"
          : "far";
        // the bot as the header names it ("Beginner Bot", not the match's "Computer")
        this.places.play(place, e.id, shownSide(e.name, e.level) ?? null);
        this.keep(place, e.id, e.side);
      },
      Math.max(0, Number(e.delay) || 0),
    );
  }

  // The match's actions, so an emote is kept after the last one, `d` ms on
  track() {
    const trail = this.game?.trail;
    const n = trail?.kind === "match" ? (trail.actions?.length ?? 0) : 0;
    if (n !== this.acts) {
      this.acts = n;
      this.actAt = this.now();
    }
  }

  // Asked again, once there is an answer to replace: the old one stays until it comes
  again() {
    if (this.mine) this.load();
  }

  // The account's emotes: the favorites for the picker, the quick eight fetched ahead
  async load() {
    const n = ++this.ask;
    if (!this.on()) return;
    try {
      const mine = await emotesApi({
        base: this.base,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      }).mine();
      if (n !== this.ask) return;
      this.mine = mine;
      if (mine) {
        await this.catalog.load();
        prefetchQuick(this.catalog, mine, {
          sounds: !!this.game?.sound && !this.game.sound.muted,
        });
      }
    } catch {
      // the free eight until it answers
    }
  }

  // One from the picker: it plays here, at your place, and goes nowhere
  send(id: string) {
    if (!this.may() || this.bar.resting()) return;
    // a tap: the game's sound may start (browsers ask for a gesture)
    this.game?.sound?.unlock();
    this.bar.rest();
    const place = this.place();
    this.places.play(place, id, null);
    this.keep(place, id);
    // a bot may answer
    if (place !== "crowd" && this.botsMay() && !this.game.engine.job)
      this.botAsk({
        emote: id,
        side: this.game.mySide?.() ?? "A",
        now: this.now(),
      });
  }

  // Kept for the REPLAY on the end card, as a pitch keeps one: after action s, d ms on,
  // by your side (A), a bot's side, or "w" when you only watch; never once the match is
  // over
  keep(place: string, id: string, side = "A") {
    const trail = this.game?.trail;
    if (trail?.kind !== "match" || this.game.need?.kind === "over") return;
    this.track();
    if (this.kept?.start !== trail.start)
      this.kept = { start: trail.start, list: [] };
    if (this.kept.list.length >= emoteTune.kept) return;
    this.kept.list.push({
      s: this.acts,
      d: Math.max(0, this.now() - this.actAt),
      by: place === "crowd" ? "w" : side === "B" ? "B" : "A",
      id,
    });
  }

  keptFor(trail: Record<string, any>) {
    return trail && this.kept?.start === trail.start && this.kept.list.length
      ? this.kept.list.slice()
      : null;
  }

  destroy() {
    clearInterval(this.timer);
    clearTimeout(this.botTimer);
    for (const stop of this.stops) stop();
    this.bar.destroy();
    this.places.destroy();
  }
}
