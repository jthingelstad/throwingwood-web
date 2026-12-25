// A shared pitch's emotes (3.0; docs/EMOTES.md, docs/CLIENT.md "Emotes"): who may send,
// the button each frame, what plays where, what is kept for the replay, and the bots'
// answers. Methods of Pitch (src/net/pitch.ts mixes them in), so `this` is the pitch.
import type { Pitch } from "./pitch.ts";
import { shownSide } from "../ui/bot-words.ts";
import { REVISION_CARDS } from "./pitch-client.ts";
import { subscribeEmotes } from "./pitch-subscriptions.ts";
import { playingSide } from "./seats.ts";
import { crowdSide, coveredByCard, prefetchQuick } from "../ui/emotes.ts";
import {
  emotesOn as emotesSwitch,
  emoteCatalog,
  emotesApi,
  learnPreview,
  emoteTune,
  placeOf,
} from "./emotes.ts";
import { socialOn } from "./social.ts";
import { tune } from "./pitch-tune.ts";
import { LANE } from "./sides.ts";

export class PitchEmotes {
  // ---------- emotes (3.0; docs/EMOTES.md, docs/CLIENT.md "Emotes") ----------

  // Shown while the switch is on (or the account sees them first) on a pitch with
  // revision 3 and accounts
  emotesOn(this: Pitch) {
    return !!this.pitches && !!this.accounts && emotesSwitch();
  }

  // Once, as the pitch starts: the account's emotes for the picker, the preview asked
  // when the switch is off, and a new card after a purchase in the shop
  startEmotes(this: Pitch) {
    this.emoteMine = null;
    this.emotesWere = this.emotesOn();
    // the switch or the preview turned on or off while here: joined again, so the
    // pitch sends emotes to this connection or stops
    this.stopEmotes?.();
    this.stopEmotes = subscribeEmotes(this);
    if (!this.pitches || !this.accounts || !this.accountUrl) return;
    if (!socialOn("emotes"))
      learnPreview({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      });
    if (this.emotesOn()) this.loadEmoteMine();
  }

  // The account's emotes: what is owned, the favorites and the counts (the picker's
  // order); the quick eight fetched ahead
  async loadEmoteMine(this: Pitch) {
    // only the newest ask counts (the account may change while one is out)
    const n = (this.emoteMineAsk = (this.emoteMineAsk ?? 0) + 1);
    if (!this.accountUrl || !this.emotesOn()) return;
    try {
      const mine = await emotesApi({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      }).mine();
      if (n !== this.emoteMineAsk) return;
      this.emoteMine = mine;
      if (mine) {
        await emoteCatalog().load();
        prefetchQuick(emoteCatalog(), mine, {
          sounds: !!this.game?.sound && !this.game.sound.muted,
        });
      }
    } catch {
      // the free eight until it answers
    }
  }

  // A card that knows what this player owns: after a purchase (bought), or when the
  // pitch said an emote is not owned or there is no card. At most once in 10 seconds
  // for a refusal, so a card that still does not own it is not asked for again and again.
  async emoteCardAgain(this: Pitch, bought = false) {
    if (!this.cardKeep) return;
    const now = Date.now();
    if (!bought && now - (this.emoteCardAt ?? 0) < tune.emoteCardGapMs) return;
    this.emoteCardAt = now;
    let token: any = null;
    try {
      token = await this.cardKeep.renew();
    } catch {
      token = null;
    }
    if (token) this.room?.rejoin();
    this.loadEmoteMine();
  }

  // May this browser send emotes now: a signed-in member (a card) of a match, joined
  // at revision 3. The match's end card is part of it (mode "match" until the next
  // game or the lobby): between games an emote is tallied, not kept (docs/EMOTES.md)
  mayEmote(this: Pitch) {
    return (
      this.emotesOn() &&
      this.mode === "match" &&
      !!this.cardKeep?.get() &&
      (this.room?.rev ?? 0) >= REVISION_CARDS &&
      !!this.room?.joined
    );
  }

  // Each frame: the button while it may send, through your own aim too (web 3.0.28);
  // quiet while a card, sheet or the menu covers the pitch
  emoteFrame(this: Pitch) {
    this.watchersFrame();
    if (!this.emoteBar) return;
    this.emoteBar.show(this.mayEmote());
    this.emoteBar.quiet(coveredByCard(this.ui));
    if (this.mode !== "match") this.emotePlaces?.clearAll();
    this.botEmoteFrame();
  }

  // ---- the bots' emotes (engine 3.2.1 `banter`, docs/EMOTES.md "Bots") ----
  // A house's bots (or any bot seat) react to the match's moments. Every client asks its
  // own engine after each action: the draws come from the match seed and the actions, so
  // they agree, and nothing goes on the wire. Never while a throw is in flight.
  botEmotesMay(this: Pitch) {
    return (
      this.emotesOn() &&
      this.mode === "match" &&
      !!this.game?.engine?.has?.("banter")
    );
  }

  botFlying(this: Pitch) {
    const g = this.game;
    return g?.phase === "play" || g?.phase === "lift" || !!g?.engine?.job;
  }

  botEmoteFrame(this: Pitch) {
    if (!this.botEmotesMay() || this.botFlying()) return;
    // an action received but not yet played (a throw waits for its aim to play out,
    // drain) is not asked about until it is in the engine, or this page would ask about
    // the state before it and then never about its result
    if (this.queue.length || this.game?.play?.pending) return;
    const key = `${this.h0}|${this.head?.seq ?? 0}`;
    if (key === this.botEmoteKey) return;
    this.botEmoteKey = key;
    this.botEmoteAsk({});
  }

  botEmoteAsk(this: Pitch, arg: any) {
    let r: any = null;
    try {
      r = this.game.engine.call("banter", arg);
    } catch {
      return;
    }
    const e = r?.emote;
    if (typeof e?.id !== "string") return;
    const n = (this.botEmoteN = (this.botEmoteN ?? 0) + 1);
    clearTimeout(this.botEmoteTimer);
    this.botEmoteTimer = setTimeout(
      () => {
        if (n !== this.botEmoteN || !this.botEmotesMay() || this.botFlying())
          return;
        if (coveredByCard(this.ui)) return;
        this.emotePlaces?.play(
          placeOf(e.side, this.nearSide()),
          e.id,
          shownSide(e.name, e.level) ?? null,
        );
      },
      Math.max(0, Number(e.delay) || 0),
    );
  }

  // A player's emote: a bot across may answer (a watcher's is left alone)
  botEmoteAnswer(this: Pitch, from: any, id: string) {
    if (!this.botEmotesMay() || this.isWatcher(from) || this.game.engine.job)
      return;
    const side = playingSide(this.ctx(), from);
    if (side !== "A" && side !== "B") return;
    this.botEmoteAsk({ emote: id, side, now: Date.now() });
  }

  sendEmote(this: Pitch, id: string) {
    if (!this.mayEmote() || this.emoteBar.resting()) return;
    // a tap: the game's sound may start (browsers ask for a gesture)
    this.game?.sound?.unlock();
    if (!this.room.sendEmote(id)) return;
    this.note("emote", id);
    this.emoteBar.rest();
    // the sender's own plays here at once (the pitch does not echo it)
    this.playEmote(this.you, id);
    this.keepEmote(this.you, id);
    this.botEmoteAnswer(this.you, id);
  }

  // Someone else's (PROTOCOL.md section 5 "emote"): in a match, at their place
  onEmote(this: Pitch, e: Record<string, any>) {
    if (!this.emotesOn() || this.mode !== "match") return;
    if (!emoteCatalog().current()?.byId.has(e.id) && emoteCatalog().current())
      return; // an id this page does not know
    this.playEmote(e.from, e.id);
    this.keepEmote(e.from, e.id);
    this.botEmoteAnswer(e.from, e.id);
  }

  // An emote kept for the replay offered at the match's end, as the pitch keeps it
  // (PROTOCOL.md section 5 "Kept with the game"): after action s, d ms on, by a side
  // or "w". While the log here is whole and the match runs, at most emotesKept a match.
  keepEmote(this: Pitch, from: string, id: string) {
    if (!this.acts || !this.emotesHere) return;
    // the match is over: the pitch tallies it, it is not in the game's replay
    if (this.game?.need?.kind === "over") return;
    if (this.emotesHere.length >= emoteTune.kept) return;
    const side = this.isWatcher(from) ? null : playingSide(this.ctx(), from);
    this.emotesHere.push({
      s: this.acts.length,
      d: Math.max(0, Date.now() - (this.actAt ?? Date.now())),
      by: LANE.test(side ?? "") ? side : "w",
      id,
    });
  }

  // Where a member's emote plays: a watcher's in the crowd's bubble, a player's on
  // the near side when theirs is at the bottom of this view, else the far
  emotePlace(this: Pitch, from: any) {
    if (this.isWatcher(from)) return "crowd";
    const side = playingSide(this.ctx(), from);
    return placeOf(side ?? "w", this.nearSide());
  }

  // The side at the bottom of this view: yours, or for a watcher (or a replay) the
  // wide view's Team A, or the thrower's side in the thrower's view
  nearSide(this: Pitch) {
    const mine = this.sideHere();
    if (mine) return mine;
    if (this.game?.wide) return "A";
    const s = this.game?.need?.side;
    return s === "A" || s === "B" ? s : "A";
  }

  // A watcher's comes in from a side of the screen, the same side each time for the
  // same watcher (crowdSide), so nobody takes it for a player's
  playEmote(this: Pitch, from: any, id: string) {
    const place = this.emotePlace(from);
    this.emotePlaces?.play(
      place,
      id,
      from === this.you ? null : this.nameOf(from),
      place === "crowd" ? { side: crowdSide(from) } : {},
    );
  }
}
