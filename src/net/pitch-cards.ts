// Finding a game (2.1, while socialOn("pitches")): the player cards on a pitch, the
// faces beside each name, the player sheet, following, and the house copy that opens
// in place of a full one. Methods of Pitch (src/net/pitch.ts mixes them in), so `this`
// is the pitch.
import type { Need } from "../engine/answers.ts";
import type { Pitch } from "./pitch.ts";

import { PitchError, PITCH_CODE } from "./pitch-client.ts";
import { cardOf, cardPayload } from "./finding.ts";
import { openPlayerSheet } from "../ui/player-sheet.ts";
import { openPlayer } from "../ui/you.ts";
import { accountApi } from "./account.ts";
import { openPitchCard } from "../ui/pitch-card.ts";
import { webPush } from "./web-push.ts";
import { kingChoices } from "../ui/king-picker.ts";
import { lobbyOf, isSeat } from "./lobby.ts";
import { mayAct, shownActor } from "./seats.ts";
import { LOBBY_TEXT } from "../ui/lobby.ts";
import { profileName } from "../game/profile.ts";
import { goTo } from "../game/leave-guard.ts";
import { counter } from "./counts.ts";
import { badgeList } from "./badge-list.ts";
import { sidesIn } from "./sides.ts";

export class PitchCards {
  // ---------- finding a game (2.1, while socialOn("pitches")) ----------

  // A house copy that would make this player wait named the next: the page opens it,
  // with the same name and options, and nothing else is said (PROTOCOL.md 4b).
  toHouseCopy(this: Pitch, go: any) {
    if (this.wentOn || !PITCH_CODE.test(go ?? "")) return;
    this.wentOn = true;
    clearTimeout(this.stuckTimer);
    clearInterval(this.timer);
    clearInterval(this.aimTimer);
    this.stopEmotes?.();
    this.mode = "gone";
    this.note("house-copy", go);
    const u = new URL(location.href);
    u.pathname = `/p/${go}`;
    goTo(u.toString());
  }

  // The card's name, everywhere this page shows the player's own (the lobby's and the
  // welcome card's You row, ownName and what is sent as me.name).
  setCardName(this: Pitch, n: string | null) {
    this.cardName = n;
    this.lobby?.setProfile?.(n);
    this.welcome?.setProfile?.(n);
    this.shownCache = null;
    this.sayName();
    if (this.mode === "lobby") this.renderLobby();
  }

  // The card asked for at the join came after the wait (tune.cardWaitMs): its name, and
  // the pitch joined again with it, so the others see the card and its games carry the
  // account.
  cardCame(this: Pitch, token: string | null) {
    // refused after the wait because another device is in use (Codex on #556): the
    // guest joined meanwhile does not play on, the player is told, with USE HERE
    if (
      !token &&
      !this.observe &&
      this.cardKeep?.elsewhere?.() &&
      !this.wentOn
    ) {
      this.room?.close();
      this.joinFailed(new PitchError("elsewhere", ""));
      return;
    }
    const n = cardPayload(token)?.name ?? null;
    if (!n || n === this.cardName || this.wentOn) return;
    this.setCardName(n);
    this.room?.rejoin();
  }

  // The profile changed in Settings (src/game/profile.ts): signed in, a new profile, a
  // name saved, or signed out. A fresh card (none when signed out) and the pitch joined
  // again with it.
  async profileChanged(this: Pitch) {
    if (!this.cardKeep) return;
    // the page's first ask for the profile (main.js loadProfileOnce) naming the card
    // this pitch already joined with: nothing changed
    if (profileName() === this.cardName && this.cardKeep.get()) return;
    // or that card still on its way: it names the same player, and what the page has
    // read of the pitch is already theirs
    const first = await this.cardKeep.ensure();
    if (first && cardPayload(first)?.name === profileName())
      return this.cardCame(first);
    let token: any = null;
    try {
      token = await this.cardKeep.renew();
    } catch {
      token = null;
    }
    this.setCardName(cardPayload(token)?.name ?? null);
    this.room?.rejoin();
    // signed in or out here: FOLLOW follows the account (Codex on #555). The card
    // token says so with no call of its own (an account with no card yet plays as a
    // guest, and follows nothing from here until it has one)
    this.signedIn = !!token;
    // signed in, out or as someone else: whether this account owns the pitch (Codex
    // on #411)
    void this.loadRecord();
    // and its emotes for the picker, none of the last account's kept
    this.emoteMine = null;
    this.loadEmoteMine();
  }

  // joined's answer about the card: one that ran out is asked for again, once, and the
  // player joins again with it; any other refusal leaves them a guest on this pitch.
  async onCard(this: Pitch, c: Record<string, any>) {
    this.note("card", c?.taken ? "taken" : (c?.why ?? "?"));
    if (c?.taken || c?.why !== "expired" || this.cardRenewed || !this.cardKeep)
      return;
    this.cardRenewed = true;
    const token = await this.cardKeep.renew();
    if (token) this.room?.rejoin();
  }

  // A member's card as the lobby shows it: { king, country } or null; the lobby draws
  // the avatar (`king`, src/ui/art.ts) before the name, not its words (3.0).
  cardShown(this: Pitch, id: string) {
    const c = cardOf(
      this.room?.members.find((m: Record<string, any>) => m.id === id),
    );
    if (!c) return null;
    return { king: c.king ?? null, country: c.country ?? null };
  }

  // The picture beside a name where a player acts (src/ui/art.ts faceImg, Throwing
  // Wood 3.0): { card } a signed-in member's, { bot: level } a bot seat's, {} a guest's
  // grey mark. A match keeps each of its players' as it was at START (takeFaces), so
  // one who drops keeps theirs to the winner card. Only while socialOn("pitches").
  faceOf(this: Pitch, id: string | null, level: any = null) {
    if (!this.pitches || !id) return null;
    return this.liveFace(id, level) ?? this.faces?.get(id) ?? {};
  }

  liveFace(this: Pitch, id: string, level: any = null) {
    if (isSeat(id))
      return {
        bot:
          level ??
          this.room?.doc?.computers?.[id]?.level ??
          this.botLevel() ??
          "club",
      };
    const card = cardOf(
      this.room?.members.find((m: Record<string, any>) => m.id === id),
    );
    return card ? { card } : null;
  }

  // Each player's picture as the match starts, by `match.players` id.
  takeFaces(this: Pitch, match: Record<string, any>) {
    this.faces = new Map<any, any>();
    for (const side of sidesIn(match?.players))
      for (const p of match?.players?.[side] ?? [])
        if (typeof p?.id === "string")
          this.faces.set(p.id, this.liveFace(p.id, p.level ?? null) ?? {});
  }

  // The picture of whoever the whose-turn line names (whoWords), for the header and that
  // line: the thrower's (YOUR THROW FOR them on this browser), the one throwing for them
  // when they are away (the engine's shownActor: a teammate or the host), a bot's, or
  // the one player of a side that raises or places; none for a side of several that
  // acts together. With owner, the thrower's own picture even when someone throws for
  // them: the header and the moment row name the throw's owner (Session:railName).
  actorFace(
    this: Pitch,
    need: Need,
    { owner = false }: { owner?: boolean } = {},
  ) {
    if (!this.pitches || this.mode !== "match" || !need) return null;
    if (need.kind === "over" || need.kind === "togo") return null;
    const th = need.kind === "throw" ? need.setup?.thrower : null;
    const ctx = this.ctx();
    if (th?.cpu || need.cpu || ctx.cpu === need.side)
      return { bot: th?.level ?? this.botLevel() ?? "club" };
    if (th?.key) {
      const mine = owner || (!this.refused && mayAct(need, ctx, this.you));
      const actor = mine ? null : shownActor(need, ctx);
      return actor && actor !== "cpu" && actor !== th.key
        ? this.faceOf(actor)
        : this.faceOf(th.key, th.level ?? null);
    }
    const actor = shownActor(need, ctx);
    if (!actor) return null;
    if (actor === "cpu") return { bot: this.botLevel() ?? "club" };
    if (need.kind !== "throw" && ctx.players[need.side!]?.length > 1)
      return null;
    return this.faceOf(actor);
  }

  // The picture of a side's first player, for the score strip (game.ts sideLook).
  sideFace(this: Pitch, X: string) {
    if (!this.pitches || this.mode !== "match") return null;
    const p = this.match?.players?.[X]?.[0];
    return p ? this.faceOf(p.id, p.level ?? null) : null;
  }

  // the avatars' scene names, asked of the engine once
  kingNamesOf(this: Pitch) {
    this.kingNames ??= (() => {
      try {
        return kingChoices(this.game.engine);
      } catch {
        return [];
      }
    })();
    return this.kingNames;
  }

  // A player's sheet (src/ui/player-sheet.ts, the Player board): a member's card (their
  // whole profile behind VIEW PROFILE), a guest's, or a bot seat's. Everything on it is
  // what the pitch already shows of them (PROTOCOL.md 3b).
  openPlayer(
    this: Pitch,
    id: string,
    {
      side = null,
      level = null,
      page = false,
    }: { side?: any; level?: any; page?: boolean } = {},
  ) {
    this.playerSheet?.close();
    this.kingNamesOf();
    let list: any = null;
    try {
      list = this.game.engine.call("badges.list", {});
      if (!list?.badges) list = null;
    } catch {
      list = null;
    }
    // the served list when it is in (src/net/badge-list.ts), on an engine with badges
    if (list) list = badgeList(list);
    const team = side === "A" || side === "B" ? side : null;
    let who;
    if (isSeat(id)) who = { kind: "bot", level: level ?? "club", team };
    else if (!this.pitches)
      who = { kind: "plain", name: this.lobbyNameOf(id), team };
    else {
      const card = cardOf(
        this.room?.members.find((m: Record<string, any>) => m.id === id),
      );
      const name = this.lobbyNameOf(id);
      who = card
        ? { kind: "player", name, card, team }
        : { kind: "guest", name, team };
    }
    // the end card (the MatchEnd board: "Every face and name opens that player's
    // profile"): another account's Player page from their tag (the Identity board)
    if (
      page &&
      who.kind === "player" &&
      who.card?.tag &&
      id !== this.you &&
      this.finding?.lookup
    ) {
      this.playerSheet = openPlayer(this.ui, {
        tag: who.card.tag,
        api: this.finding,
        game: this.game,
      });
      return this.playerSheet;
    }
    this.playerSheet = openPlayerSheet(this.ui, {
      who,
      list,
      sceneNames: this.kingNames,
    });
    return this.playerSheet;
  }

  // The pitch's record (API.md "The pitch record") for the lobby's head: its mode, PIN,
  // whether it is a Quick Pitch, and whether this account owns it. Asked for everyone
  // since the 3.0 polish (the head says "Nearby · PIN"); the pitch's place and FOLLOW
  // moved to the pitch's card, behind the head's picture.
  async mountFinding(this: Pitch): Promise<any> {
    if (!this.pitches || !this.finding || this.observe || this.findingOn)
      return;
    this.findingOn = true;
    let signedIn = false;
    if (this.accounts) {
      try {
        // the page asked as it opened (main.ts loadProfileOnce): that answer
        const acc = await accountApi({
          base: this.accountUrl,
          ...(this.fetch ? { fetch: this.fetch } : {}),
        }).me({
          cached: true,
          onFresh: (now: any) => {
            if (this.signedIn === !!now) return;
            this.signedIn = !!now;
            void this.loadRecord();
          },
        });
        signedIn = !!acc;
      } catch {
        signedIn = false;
      }
    }
    this.signedIn = signedIn;
    void this.loadRecord();
  }

  // The head's picture: the pitch's card, while the pitch has a lasting record. The
  // lobby keeps the handle, so the card closes with the lobby (a match starting).
  openCard(this: Pitch) {
    const rec = this.record;
    if (!rec || rec.quick || !this.finding) return null;
    return openPitchCard(this.ui, {
      code: this.code,
      api: this.finding,
      game: this.game,
      onChanged: () => this.loadRecord(),
    });
  }

  // What the lobby's head says (src/ui/lobby.ts headFacts): the record's mode and PIN,
  // else the document's open; a house pitch's level; a Quick Pitch's own words.
  headOf(this: Pitch) {
    const doc = this.room?.doc;
    const rec = this.record;
    const house = doc?.house?.level ?? null;
    const quick = !house && rec?.quick === true;
    const mode = house
      ? null
      : (rec?.mode ??
        (doc && lobbyOf(doc).open ? "open" : doc ? "invite" : null));
    return {
      mode,
      pin: !house && !quick && (rec?.pin === true || !!this.room?.pinOn),
      quick,
      house,
      card: !!rec && !quick && rec.faded == null,
      signedIn: !!this.signedIn || !!this.cardName,
      // the PIN's digits, to its owner only (the menu shows them, never changes them)
      pinCode:
        !house && !quick && rec?.mine === true
          ? (rec?.pinCode ?? this.pinDigits ?? null)
          : !house && !quick && this.room?.isHost?.()
            ? (this.pinDigits ?? null)
            : null,
      maker: rec?.maker?.name ?? null,
      // FOLLOW: null when not offered (a guest, a Quick Pitch, a house pitch, a faded
      // one, your own), else whether you follow it
      following:
        this.signedIn &&
        !house &&
        !quick &&
        rec &&
        rec.faded == null &&
        !rec.mine
          ? (this.following ?? null)
          : null,
      followBusy: !!this.followBusy,
      followSaid: this.followSaid ?? "",
    };
  }

  // FOLLOW / FOLLOWING in the lobby's head (Jamie, 2026-12-19: "I could not see any way
  // in the game to 'follow' a pitch and get a push notification when a player comes to
  // the pitch"). Following asks this browser for notifications from the same tap
  // (src/net/web-push.ts) and says what came of it; unfollowing leaves the browser's
  // subscription alone (other pitches may be followed).
  async toggleFollow(this: Pitch) {
    if (!this.finding || this.following == null || this.followBusy) return;
    const on = !this.following;
    this.followBusy = true;
    this.followSaid = "";
    this.renderLobby();
    const T = LOBBY_TEXT;
    try {
      // the permission is asked first, while the tap still counts
      const asked = on
        ? webPush({
            base: this.accountUrl,
            ...(this.fetch ? { fetch: this.fetch } : {}),
          }).enable()
        : null;
      if (on) await this.finding.watch(this.code);
      else await this.finding.unwatch(this.code);
      this.following = on;
      if (on) counter().action("pitch_followed");
      const push = on ? await asked : null;
      this.followSaid = !on
        ? T.unfollowed
        : push === "on"
          ? T.followOn
          : push === "denied"
            ? T.followDenied
            : push === "unsupported"
              ? T.followNoPush
              : T.followQuiet;
    } catch (err) {
      this.followSaid =
        (
          {
            "too-many": T.followTooMany,
            pin: T.followPin,
            "taken-off": T.followOff,
          } as Record<string, any>
        )[err?.code] ?? T.followFailed;
    } finally {
      this.followBusy = false;
      this.renderLobby();
    }
  }

  countPushOpened(this: Pitch) {
    const loc = globalThis.location;
    if (this.pushCounted || !loc) return;
    const url = new URL(loc.href);
    if (url.searchParams.get("from") !== "push") return;
    this.pushCounted = true;
    counter().action("push_opened");
    url.searchParams.delete("from");
    try {
      globalThis.history?.replaceState(
        globalThis.history.state,
        "",
        url.pathname + url.search + url.hash,
      );
    } catch {
      // the address keeps it: nothing reads it again
    }
  }

  // Whether the signed-in player follows this pitch (GET account/watch), for FOLLOW.
  async loadFollowing(this: Pitch) {
    const rec = this.record;
    // (only where the head offers FOLLOW: headOf)
    if (
      !this.signedIn ||
      !this.finding?.watching ||
      !rec ||
      rec.mine ||
      rec.quick ||
      rec.faded != null
    ) {
      this.following = null;
      return;
    }
    try {
      const list = await this.finding.watching();
      this.following = list.some(
        (w: Record<string, any>) => w.code === this.code,
      );
    } catch {
      this.following = null;
    }
  }
}
