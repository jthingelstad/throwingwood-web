// The lobby of a shared pitch: writing its document (compare-and-set), the player's name
// and the pitch's own, teams and computer seats, the game's options, the names shown on
// each seat, and drawing it (src/ui/lobby.ts). Methods of Pitch (src/net/pitch.ts mixes
// them in), so `this` is the pitch.
import type { Doc, Member } from "./types.ts";
import type { Pitch } from "./pitch.ts";
import { phrase, sentence } from "../game/translate.ts";
import { botName } from "../ui/bot-words.ts";
import { linkOrigin } from "../site/config.ts";
import { cardOf } from "./finding.ts";
import { cardLine } from "../ui/player-sheet.ts";
import {
  lobbyOf,
  joinTeam,
  setOptions,
  lineup,
  setTeamName,
  optionsOf,
  addComputer,
  setComputerLevel,
  moveComputer,
  removeComputer,
  isSeat,
  openListing,
  carriedBy,
  gameOptions,
  ENGINE,
} from "./lobby.ts";
import { SEAT_SAYS } from "../ui/lobby.ts";
import { openSharePitch } from "../ui/share-pitch.ts";
import { prefs } from "../game/prefs.ts";

import { readTag } from "./tags.ts";
import { sceneId } from "../render/scenes.ts";
import { apartNames, playerDefault, teamDefault } from "../game/names.ts";
import {
  pitchNameOf,
  pitchSafeName,
  typedSafe,
  checkedLineup,
  withCardNames,
  themesSafe,
} from "./pitch-names.ts";
import { plainError, namesOn } from "./pitch-lines.ts";
import { sidesIn } from "./sides.ts";

export class PitchLobby {
  // ---------- writing the document ----------

  // The lobby document through fn, compare-and-set (pitch.update), with the errors
  // turned into a word in the lobby; resolves the result or null.
  async write(this: Pitch, fn: (...args: any[]) => any) {
    try {
      return await this.room.update(fn);
    } catch (err) {
      this.note("write", err.code);
      if (err.code === "uncertain" || err.code === "busy") this.room.resync();
      else if (this.lobby?.shown) this.lobby.say(plainError(err));
      return null;
    }
  }

  // ---------- the lobby ----------

  // A name picked in the lobby's name row: kept on the device, which tells
  // nameChanged.
  setName(this: Pitch, text: string) {
    if (text == null) return;
    this.game.setPlayerName(text);
  }

  // The device's name changed (MENU, or picked in the lobby).
  nameChanged(this: Pitch, v: any) {
    const name = v;
    this.lobby?.setName(name);
    this.welcome?.setName(name);
    if (name === this.name) return;
    this.name = name;
    const w = this.wireName(this.ownName(name));
    if (w === this.sentName) return;
    this.sentName = w;
    this.room?.setMe({ name: w });
  }

  // This player's own name on the pitch: their card's when signed in (PROTOCOL.md 3b,
  // typed or made), else the device's.
  ownName(this: Pitch, name: any = this.name) {
    return this.cardName ?? name;
  }

  // ---------- names and the 1.13 engine (src/net/pitch-names.ts) ----------

  // May a name with a themed word (engine 2.1) go on this pitch now: the next match's
  // engine has them and so does every other member. False until the pitch is open.
  themesSafe(this: Pitch) {
    const r = this.room;
    if (!r || r.status !== "open") return false;
    return themesSafe({
      engine: this.roomEngine().engine,
      members: r.members,
      you: r.you,
      carriedOf: (m: Record<string, any>) => carriedBy(m.me),
    });
  }

  // The device's name as this browser sends it onto the pitch: in classic words
  // (names.fallback) unless themesSafe.
  wireName(this: Pitch, text: string, kind = "player") {
    return pitchSafeName(
      this.names,
      kind,
      text,
      this.themesSafe(),
      this.typedSafe(),
    );
  }

  // May a typed name (3.0) go on this pitch now: the next match's engine and every
  // other member's take typed names (pitch-names.ts typedSafe).
  typedSafe(this: Pitch) {
    const r = this.room;
    if (!r || r.status !== "open") return false;
    return typedSafe({
      engine: this.roomEngine().engine,
      members: r.members,
      you: r.you,
      carriedOf: (m: Record<string, any>) => carriedBy(m.me),
    });
  }

  // Send the name again when what the pitch may take changed (a member on 1.13 came or
  // went, the next match's engine moved): only when it differs from what this page last
  // sent itself (`sentName`, from the join on).
  sayName(this: Pitch) {
    const room = this.room;
    if (!room || this.observe || this.name == null) return;
    const w = this.wireName(this.ownName());
    if (w === this.sentName) return;
    this.sentName = w;
    room.setMe({ name: w });
  }

  // ---------- the pitch's own name (2.1, only while accounts are on) ----------

  // The name the lobby shows: a house pitch's fixed one, else the document's when the
  // engine takes it.
  pitchName(this: Pitch) {
    if (!namesOn()) return null;
    return pitchNameOf(this.room?.doc ?? null);
  }

  // Its tag (3.0, the engine's `pitchTag`, from the record), or null. Only a tag in its
  // one form: a document is anyone's to write, and before 3.0's record the pitch server
  // does not judge pitchTag, so other text never stands in for the pitch's name.
  pitchTag(this: Pitch) {
    if (!namesOn()) return null;
    const t = this.room?.doc?.pitchTag;
    return readTag(t) === t ? t : null;
  }

  // The tag of the game on screen once the api has kept it (a replay's `tag`, else the
  // pitch's games line for the last game), or null while it is being played: for an
  // error report (src/game/error-game.ts), the game's own tag, never a player's.
  gameTag(this: Pitch) {
    const n = this.replay?.data?.n ?? this.local?.n;
    const t =
      this.replay?.data?.tag ??
      (n
        ? this.pitchGames?.find?.((l: Record<string, any>) => l.n === n)?.tag
        : null);
    return readTag(t) === t ? t : null;
  }

  // What the pitch goes by: its name, else its tag, else null.
  pitchTitle(this: Pitch) {
    return this.pitchName() ?? this.pitchTag();
  }

  // The person's throw changed (Settings, MENU, the lobby): me.throw, null for Standard
  // (a merge: the field goes when it is null).
  throwChanged(this: Pitch, t: string) {
    this.lobby?.setThrow?.(t);
    this.room?.setMe({ throw: t === "standard" ? null : t });
  }

  async pickTeam(this: Pitch, side: string) {
    const doc = this.room.doc;
    const full = side && lobbyOf(doc).teams[side].length >= this.seatsMost;
    const r = await this.write((d) => joinTeam(d, this.you, side));
    if (!r && full) this.lobby.say(sentence`Team ${side} is full.`);
    this.renderLobby();
  }

  // ---------- computer seats (engine 0.17; docs/MULTIPLAYER.md "Computer players") ----------
  // The host's: a seat added, re-levelled, moved or removed is a document write like a
  // team change, through the engine's reducers; each says what it did once to a screen
  // reader (docs/SYSTEM.md "Computer seats").

  async addSeat(this: Pitch, side: string, level = "club") {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    // no name and no seed (engine 3.0.3): the seat has none in the document, and the
    // lineup names it ("Club Bot", or a generated name while a member takes none)
    let id: any = null;
    const r = await this.write((d) => {
      const before = new Set(Object.keys(lobbyOf(d).computers ?? {}));
      const out = addComputer(d, side, level);
      id = out
        ? (Object.keys(out.computers ?? {}).find((k) => !before.has(k)) ?? null)
        : null;
      return out;
    });
    if (!r) {
      if (lobbyOf(this.room.doc).teams[side]?.length >= this.seatsMost)
        this.lobby.say(sentence`Team ${side} is full.`);
      return;
    }
    this.renderLobby();
    if (id) this.lobby.announce(SEAT_SAYS.add(this.seatName(id), side, level));
  }

  async seatLevel(this: Pitch, id: string, level: any) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    const r = await this.write((d) => setComputerLevel(d, id, level));
    this.renderLobby();
    if (r) this.lobby.announce(SEAT_SAYS.level(this.seatName(id), level));
  }

  async moveSeat(
    this: Pitch,
    id: string,
    side: string,
    index: number,
    how: string,
  ) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    const r = await this.write((d) => moveComputer(d, id, side, index));
    this.renderLobby();
    if (!r) return;
    const name = this.seatName(id);
    this.lobby.announce(
      how === "across"
        ? SEAT_SAYS.across(name, side)
        : (SEAT_SAYS as Record<string, any>)[how]?.(name),
    );
  }

  async removeSeat(this: Pitch, id: string) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    const name = this.seatName(id);
    const r = await this.write((d) => removeComputer(d, id));
    this.renderLobby();
    if (r) this.lobby.announce(SEAT_SAYS.remove(name));
  }

  // A seat's name as the lobby shows it: the lineup's (engine 3.0.3: "Club Bot" by its
  // level, a kept generated name, or one rolled from the seat while a member takes no
  // bot names), when it passes the engine's check; else the level's bot words.
  seatName(this: Pitch, id: string) {
    const p = (this.lobbyLineup()?.players?.[this.seatSide(id)] ?? []).find(
      (x: Record<string, any>) => x.cpu && x.id === id,
    );
    const n = p?.name;
    // "Computer" (a 1.13 or 2.1 pitch's seat with no name) is shown as its level's bot
    if (
      typeof n === "string" &&
      n !== "Computer" &&
      (this.names.isBot(n) || this.names.passes("player", n))
    )
      return n;
    return botName(this.room?.doc?.computers?.[id]?.level);
  }

  seatSide(this: Pitch, id: string) {
    const t = lobbyOf(this.room?.doc).teams ?? {};
    return t.A?.includes(id) ? "A" : "B";
  }

  // The lineup as the lobby shows it and START takes it (pitch.lineup, engine 3.0.3):
  // every member on the pitch, watchers too, as the pitch has them (not speakAs's
  // copy), on the next match's engine. Kept while the document, members and engine are
  // the same.
  lobbyLineup(this: Pitch) {
    const r = this.room;
    if (!r?.doc) return null;
    const engine = this.roomEngine().engine ?? null;
    const k = this.lineupKey;
    if (k && k.doc === r.doc && k.members === r.members && k.engine === engine)
      return k.value;
    let value: any = null;
    try {
      value = lineup(r.doc, r.members, engine);
    } catch {
      value = null;
    }
    this.lineupKey = { doc: r.doc, members: r.members, engine, value };
    return value;
  }

  async setOption(this: Pitch, k: string, v: string) {
    // the scene is the pitch's, chosen when it was made (2.1.2; src/ui/make-pitch.ts)
    if (!this.room.isHost() || k === "scene") return;
    const mm = this.roomEngine().engine ?? ENGINE;
    // The options on screen belong to the negotiated engine. A new page can
    // still host a match on an older engine when a teammate carries only that one.
    // A common row can be picked while that engine is loading.
    try {
      if (!(await this.engineOf(mm))) return;
    } catch (err) {
      this.note("engine-failed", mm, String(err?.message || err));
      this.lobby.say(
        phrase(
          "This pitch's engine could not be loaded. Try again in a moment.",
        ),
      );
      return;
    }
    prefs.set("pitchOptions", {
      ...prefs.get("pitchOptions", {}),
      [k]: v,
    });
    // before engine 3.0 every write names the scene (0.14): the engine holds the
    // surface and set to it; 3.0 is sent the game's options alone (gameOptions)
    return this.write((d: Doc) => {
      // Someone can join or leave between a pick and its compare-and-set.
      // A stale pick must not change the new catalogue's options.
      if (!this.room.isHost() || (this.roomEngine().engine ?? ENGINE) !== mm)
        return;
      return setOptions(
        d,
        gameOptions({ [k]: v }, sceneId(optionsOf(d, mm).scene), mm),
        mm,
      );
    });
  }

  // The host keeps the open games list in step with the document: { seats, state }
  // on every change (the pitch server counts who is on it and says it again while
  // listed). Anyone else sends nothing.
  publishOpen(this: Pitch) {
    const room = this.room;
    if (!room || !room.isHost() || room.status !== "open") return;
    const listed = openListing(room.doc, room.members, {
      over:
        this.mode === "replay" ||
        (this.mode === "match" && this.game.need?.kind === "over"),
    });
    const info = listed ? { seats: listed.seats, state: listed.state } : null;
    if (info) this.sawOpen = true;
    else if (!this.sawOpen) return; // never open here: nothing to take off
    const key = JSON.stringify(info);
    if (key === this.openKey) return;
    if (room.setOpen(info)) this.openKey = key;
  }

  // SHARE in the lobby (the Join board, "The owner shares"): the sheet with the message,
  // and for the owner of a pitch with a PIN, "Let the link skip the PIN"
  // (src/ui/share-pitch.ts).
  share(this: Pitch) {
    const rec = this.record;
    const owner = rec ? rec.mine === true : !!this.room?.isHost?.();
    const hasPin = rec?.pin === true || !!this.room?.pinOn;
    const digits = owner ? (rec?.pinCode ?? this.pinDigits ?? null) : null;
    openSharePitch(this.ui, {
      name: rec?.quick ? null : this.pitchTitle(),
      link: linkOrigin() + location.pathname,
      pin: digits ?? (hasPin ? true : null),
      owner: !!digits,
      maker: owner ? null : (rec?.maker?.name ?? null),
    });
  }

  // A member's name as this page shows it (docs/MULTIPLAYER.md "Names"): their
  // presence's name when it is a generated name or a default, else the default for
  // their place, "Player n" (n their place on their team, as the engine's lineup
  // numbers a player with no name; a watcher, their place on the pitch). Never the
  // text that failed. Kept per members, document and match.
  nameOf(this: Pitch, id: string) {
    if (!id) return "";
    return this.shownNames().plain.get(id) ?? phrase("Someone");
  }

  // The same in the lobby, where two members with one name are told apart: the
  // second shows "II" (src/game/names.ts apartNames). Never a changed name.
  lobbyNameOf(this: Pitch, id: string) {
    if (!id) return "";
    return this.shownNames().apart.get(id) ?? phrase("Someone");
  }

  // The engine's verdict on the pitch's document and members (names.check, since
  // 0.13.4): the places of every name that passes (a generated name or a default),
  // kept per document and members. Its places are the engine's paths
  // (`members[i].me.name`, `teamNames.A`, `match.players.A[k].name`); a name that is
  // not among them is shown as the default for its place.
  docNames(this: Pitch) {
    const r = this.room;
    const members = r?.members ?? [];
    const doc = r?.doc ?? null;
    const c = this.docCheck;
    if (c && c.members === members && c.doc === doc) return c.passing;
    const passing = new Set<any>();
    try {
      const out = this.game.engine.call("names.check", {
        document: doc ?? {},
        members: members.map((m: Record<string, any>) => ({
          id: m.id,
          me: m.me ?? {},
        })),
      });
      const refused = new Set(
        (out.refused ?? []).map((x: Record<string, any>) => x.from),
      );
      for (const n of out.names ?? [])
        if ((n.ok || n.default) && !refused.has(n.from)) passing.add(n.from);
    } catch {
      // nothing passes: every name shows its default
    }
    this.docCheck = { members, doc, passing };
    return passing;
  }

  // Who keeps their name as it is before the others with the same one, by id, in order.
  apartFirst(): string[] {
    return [];
  }

  shownNames(this: Pitch) {
    const r = this.room;
    const members = r?.members ?? [];
    const doc = r?.doc ?? null;
    const c = this.shownCache;
    if (c && c.members === members && c.doc === doc && c.match === this.match)
      return c;
    const passing = this.docNames();
    const teams = doc ? lobbyOf(doc).teams : { A: [], B: [] };
    const placeOf = (id: string, i: number) => {
      for (const s of ["A", "B"]) {
        const k = teams[s].indexOf(id);
        if (k >= 0) return k + 1;
      }
      return i + 1;
    };
    const plain = new Map<any, any>();
    members.forEach((m: Record<string, any>, i: number) => {
      const n = m?.me?.name;
      // a signed-in member is their card's name (Jamie, 2026-12-10: "All account holders
      // use their username"), never the classic stand-in their me.name may carry
      const own = this.cardNameOf(m);
      if (own) plain.set(m.id, own);
      else if (
        typeof n === "string" &&
        n &&
        passing.has(`members[${i}].me.name`)
      )
        plain.set(m.id, n);
      else plain.set(m.id, playerDefault(placeOf(m.id, i)));
    });
    // a player of the match who has left: the match's own name for them, as checked
    for (const s of sidesIn(this.match?.players))
      (this.match?.players?.[s] ?? []).forEach(
        (p: Record<string, any>, k: number) => {
          if (p?.id && !plain.has(p.id))
            plain.set(p.id, this.headerName(s, k, p.name));
        },
      );
    const first = this.apartFirst().filter((id) => plain.has(id));
    const apart = apartNames(
      [...new Set([...first, ...plain.keys()])].map((id) => ({
        id,
        name: plain.get(id),
      })),
    );
    this.shownCache = { members, doc, match: this.match, plain, apart };
    return this.shownCache;
  }

  // A member's card name (PROTOCOL.md 3b), when they have a card and this page's engine
  // takes the name: one the game makes, or (3.0) a typed name in the engine's shape. The
  // pitch server let it through from a signed card; the api judged it. Else null.
  cardNameOf(this: Pitch, m: Record<string, any>) {
    const n = cardOf(m as Member)?.name;
    if (typeof n !== "string" || !n) return null;
    if (this.names.passes("player", n)) return n;
    return this.names.typed("player", n)?.ok ? n : null;
  }

  // A player of the match header as shown: the document's verdict on it when the
  // header is the document's, else its default ("Player n").
  headerName(this: Pitch, side: string, k: number, name: string) {
    const header = this.room?.doc?.match;
    const ok =
      header?.players?.[side]?.[k]?.name === name &&
      this.docNames().has(`match.players.${side}[${k}].name`);
    return ok ? name : playerDefault(k + 1);
  }

  // A side's team name as the lobby shows it: the document's when the engine passes
  // it (a generated team name), else "Team A" / "Team B".
  teamNameOf(this: Pitch, side: string) {
    const t = this.room?.doc?.teamNames?.[side];
    return typeof t === "string" && this.docNames().has(`teamNames.${side}`)
      ? t
      : teamDefault(side);
  }

  // The host picks a side's team name in the lobby (a side of several plays under it).
  setTeamName(this: Pitch, side: string, text: string) {
    if (!this.room?.isHost() || !this.names.valid("team", text).ok) return;
    const t = this.wireName(text, "team");
    this.write((d) => setTeamName(d, side, t));
  }

  // The host, in the lobby: a side of several with no team name gets one rolled, once,
  // so everyone sees what it will play as (docs/MULTIPLAYER.md "Names").
  rollTeamNames(this: Pitch) {
    const r = this.room;
    if (!r?.isHost() || this.mode !== "lobby" || r.status !== "open") return;
    const l = lobbyOf(r.doc);
    const ids = new Set(r.members.map((m: Record<string, any>) => m.id));
    for (const side of ["A", "B"]) {
      // people and computer seats together (a team of three computers plays under a
      // team name too)
      const several =
        l.teams[side].filter((id: string) => ids.has(id) || isSeat(id)).length >
        1;
      const has = r.doc?.teamNames?.[side];
      if (several && !this.names.valid("team", has).ok) {
        // one write at a time, and a few tries at most should writes fail
        if (this.rollingTeam || (this.teamRolls ?? 0) >= 3) return;
        const text = this.names.roll("team").text;
        this.rollingTeam = true;
        this.teamRolls = (this.teamRolls ?? 0) + 1;
        this.write((d) => setTeamName(d, side, text)).then((ok) => {
          this.rollingTeam = false;
          if (ok) this.teamRolls = 0;
          this.renderLobby();
        });
        return;
      }
    }
  }

  // The lineup with every name checked (pitch-names.ts checkedLineup): a typed name
  // stays when the engine passed it on its member, as the lobby shows it.
  checkedLineup(this: Pitch, lu: Record<string, any>) {
    const cards = this.cardNames();
    return checkedLineup(withCardNames(lu, cards), {
      members: this.room?.members ?? [],
      passing: this.docNames(),
      passes: (name: string) => this.names.passes("player", name),
      bot: (name) => this.names.isBot(name),
      fallback: playerDefault,
      cards,
    });
  }

  // The members' card names (cardNameOf), by member id.
  cardNames(this: Pitch) {
    const out = new Map<any, any>();
    for (const m of this.room?.members ?? []) {
      const n = this.cardNameOf(m);
      if (n) out.set(m.id, n);
    }
    return out;
  }

  // The lineup with every name in classic words (names.fallback): for a match on an
  // engine before 2.1. A classic name, a default and a seat's rolled name stay as they are.
  classicLineup(this: Pitch, lu: any): any {
    if (!lu) return lu;
    const players: Record<string, any> = {};
    for (const s of sidesIn(lu.players))
      players[s] = (lu.players[s] ?? []).map((p: Record<string, any>) => {
        const name = this.names.classic("player", p.name);
        return name === p.name ? p : { ...p, name };
      });
    return { ...lu, players };
  }

  renderLobby(this: Pitch) {
    if (!this.lobby || this.mode !== "lobby") return;
    const r = this.room;
    if (this.welcoming) this.welcomeHost();
    this.lobby.setHead?.(this.headOf());
    this.lobby.update({
      // a game mode's own rows and places, null for Kubb
      play: this.playFacts(),
      you: r.you,
      host: r.host,
      members: r.members,
      doc: r.doc,
      status: r.status,
      nameOf: (id: any) => this.lobbyNameOf(id),
      // the pitch's own name (a typed one, or a house pitch's) and its tag (3.0): a
      // pitch with no name goes by its tag (Jamie, 2026-12-10)
      pitchName: this.pitchName(),
      pitchTag: this.pitchTag(),
      pitchRecord: this.record,
      teamName: (side: any) => this.teamNameOf(side),
      seatName: (id: any) => this.seatName(id),
      // the name says Bot itself ("Club Bot", engine 3.0.3): no bot mark beside it
      seatIsBot: (id: string) => this.names.isBot(this.seatName(id)),
      // 2.1: the others' cards and the bot mark (socialOn("pitches"))
      bots: !!this.pitches,
      cardOf: this.pitches ? (id: any) => this.cardShown(id) : null,
      // a card's line on its seat card: "Beach king · Göteborg, Sweden"
      cardLine: this.pitches
        ? (card: any) => cardLine(card, this.kingNamesOf())
        : null,
      // the picture before each name (3.0): a card's avatar, a guest's grey mark
      faceOf: this.pitches ? (id: any) => this.faceOf(id) : null,
      // the next match's engine: its options are the rows (the computer's level on 0.9)
      engine: this.roomEngine().engine,
      // the owner may change the scene between games (3.0, server 32)
      ownScene: this.picksGame(),
    });
    this.lobbyEngine();
    this.rollTeamNames();
    this.startAgain();
  }
}
