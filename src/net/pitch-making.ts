// Making a pitch (2.1.2, src/ui/make-pitch.ts): the record of what is being made, the
// card that makes it, the code the api gives, and the scene and name it opens with.
// Methods of Pitch (src/net/pitch.ts mixes them in), so `this` is the pitch.
import type { Pitch } from "./pitch.ts";
import { PITCH_CODE, REVISION_CARDS } from "./pitch-client.ts";
import { findingApi, makerProof } from "./finding.ts";
import { accountApi } from "./account.ts";
import { pitchFixed } from "./lobby.ts";
import { makePitchCard } from "../ui/make-pitch.ts";
import { prefs } from "../game/prefs.ts";
import { sceneId } from "../render/scenes.ts";
import { wordTable } from "../game/translate.ts";
import { spinPitchName } from "./pitch-names.ts";
import { socialOn } from "./social.ts";
import { pitchBody, makeError } from "./pitch-rules.ts";
import { namesOn, previewOptions } from "./pitch-lines.ts";

// PLAY A FRIEND: a game with a friend is played in your Backyard (Jamie, 2026-12-27).
export const FRIEND_WORDS = wordTable({
  title: "Play a friend",
  text: "Sign in and you have a Backyard to invite friends to. They can play without an account.",
  signIn: "SIGN IN",
  failed: "Your Backyard did not open",
  failedText: "Check your connection, then try again.",
  again: "TRY AGAIN",
  home: "HOME",
});

export class PitchMaking {
  // ---------- making a pitch (2.1.2, src/ui/make-pitch.ts) ----------

  // 3.0, the pitch record (API.md "The pitch record"): START A PITCH comes as
  // /p/<any code>?make=1, and while the `pitches` and `accounts` switches are on and the
  // newest engine fixes a pitch's fields, the making card comes before any join and the
  // api makes the pitch. Otherwise the card is shown over the new pitch, as in 2.1.2.
  recordMaking(this: Pitch) {
    return (
      !this.observe &&
      !!this.pitches &&
      !!this.accounts &&
      !!this.signIn &&
      !!this.accountUrl &&
      !!this.pitchUrl &&
      pitchFixed() &&
      new URLSearchParams(location.search).get("make") === "1"
    );
  }

  // The making card before the pitch exists: MAKE THE PITCH asks the api for it (POST
  // pitches), then this page takes its code. Resolves true once made; CANCEL goes home.
  // PLAY A FRIEND (`friend=1`) makes none: it goes to the player's own, their Backyard.
  async makeRecord(this: Pitch): Promise<any> {
    const q = new URLSearchParams(location.search);
    if (q.get("friend") === "1") {
      const there = await this.toBackyard();
      if (there != null) return there;
    }
    const open = q.get("open") === "1";
    return new Promise((resolve) => this.showRecordCard({ open, resolve }));
  }

  // The player's Backyard (API.md "Backyards"), theirs for as long as their account is. A
  // guest has none and is asked to sign in first. Null for an account with no player card
  // yet, which has none either: it makes a pitch.
  async toBackyard(this: Pitch): Promise<boolean | null> {
    const api = accountApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
    let code: any;
    try {
      const account = await api.me();
      if (this.mode === "gone") return false;
      if (!account) return this.askSignIn();
      code = (await api.backyard())?.code;
    } catch (err) {
      if (this.mode === "gone") return false;
      if (err?.code === "no-card") return null;
      const close = this.cards.notice({
        title: FRIEND_WORDS.failed,
        text: FRIEND_WORDS.failedText,
        actions: [
          [
            FRIEND_WORDS.again,
            () => {
              close();
              void this.begin();
            },
            "go",
          ],
          [FRIEND_WORDS.home, this.home],
        ],
        test: "friend-failed",
      });
      return false;
    }
    if (this.mode === "gone") return false;
    if (!PITCH_CODE.test(code ?? "")) return null;
    this.takeCode(code);
    this.fixed = true;
    this.wants = true;
    this.inviting = true;
    return true;
  }
  // PLAY A FRIEND came to a pitch with nobody else on it: the link to send is up at once.
  // Asked once, so closing it is the end of it.
  inviteFriend(this: Pitch) {
    if (!this.inviting) return;
    this.inviting = false;
    const others = this.room.members.some(
      (m: Record<string, any>) => m.connected && m.id !== this.you,
    );
    if (this.mode === "lobby" && !others) this.share();
  }
  // A guest at PLAY A FRIEND: signed in, the page begins again as they are now.
  askSignIn(this: Pitch) {
    const close = this.cards.notice({
      title: FRIEND_WORDS.title,
      text: FRIEND_WORDS.text,
      actions: [
        ...(this.accounts && this.signIn
          ? [
              [
                FRIEND_WORDS.signIn,
                async () => {
                  if (!(await this.signIn()) || this.mode === "gone") return;
                  close();
                  void this.begin();
                },
                "go",
              ],
            ]
          : []),
        [FRIEND_WORDS.home, this.home],
      ],
      test: "friend-sign-in",
    });
    return false;
  }

  async showRecordCard(
    this: Pitch,
    { open, resolve }: { open?: any; resolve?: any },
  ) {
    const api = findingApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
    const account = accountApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
    let signedIn = false;
    try {
      signedIn = !!(await account.me());
    } catch {
      signedIn = false;
    }
    if (this.mode !== "lobby") return;
    const card = makePitchCard({
      mode: open ? "open" : "invite",
      nearby: true,
      signedIn,
      pin: true,
      // a guest signs in here, and the card comes back
      onSignIn: async () => {
        if (!(await this.signIn())) return false;
        if (this.mode !== "lobby") return true;
        closeCard();
        await this.showRecordCard({ open, resolve });
        return true;
      },
      // 3.0: a lasting pitch's maker may type its name (the api judges it), or leave
      // it empty and the pitch goes by its tag; nothing is spun (Jamie, 2026-12-10)
      typed: namesOn() && socialOn("typedNames"),
      // this.names is set only after the record is made: the game's own door
      names: this.game.names,
      places: account,
      onCancel: () => this.home(),
      onMake: async ({
        mode,
        name,
        pin,
        point,
      }: {
        mode?: any;
        name?: any;
        pin?: any;
        point?: any;
      }) => {
        const played = this.playsFirst();
        let rec;
        try {
          rec = await api.makePitch(
            pitchBody({ name: name ?? null, mode, pin, point, played }),
          );
        } catch (err) {
          throw makeError(err);
        }
        if (!PITCH_CODE.test(rec?.code ?? "")) throw makeError(null);
        this.takeCode(rec.code);
        this.fixed = true;
        this.madePin = pin || null;
        this.pinDigits = this.madePin;
        this.madeWith = {
          scene: typeof rec.scene === "string" ? rec.scene : played.scene,
          open: typeof rec.open === "boolean" ? rec.open : mode !== "invite",
          name: typeof rec.name === "string" ? rec.name : null,
          tag: typeof rec.tag === "string" ? rec.tag : null,
        };
        closeCard();
        resolve(true);
      },
    });
    const closeCard = this.cards.show(card.el, this.game);
  }
  // What a new pitch plays first: Kubb, in the scene this player last picked.
  playsFirst(this: Pitch): Record<string, any> {
    return {
      scene: sceneId(previewOptions(prefs.get("pitchOptions", {})).scene),
    };
  }

  // The api's code becomes this page's: its address, /p/<code>, without what it was opened to do
  takeCode(this: Pitch, code: string) {
    this.code = code;
    try {
      const q = new URLSearchParams(location.search);
      q.delete("make");
      q.delete("open");
      q.delete("friend");
      q.delete("pick");
      const rest = q.toString();
      history.replaceState(
        history.state,
        "",
        `/p/${code}${rest ? `?${rest}` : ""}${location.hash}`,
      );
    } catch {
      // a page that cannot change its address keeps the old one; the pitch is the same
    }
  }

  // The card over a new pitch's lobby, for its maker. MAKE THE PITCH lists it first
  // (Open, nearby: the place, from the maker's proof), then writes the document (the
  // scene, open or invite only, the name), then the PIN; a refused listing leaves the
  // card up and nothing written. A guest's card asks them to sign in. The choices go into the document and
  // the pitch server as today; the api's pitch record (a later step) takes them from
  // the same onMake.
  async showMaking(
    this: Pitch,
    { options, open, made }: { options?: any; open?: any; made?: any },
  ) {
    const room = this.room;
    // the lobby waits under the card: nothing shows it until the pitch is made
    this.lobby.held = true;
    this.lobby.hide();
    let signedIn = false;
    const nearby = !!(this.pitches && this.finding);
    if (this.accounts) {
      try {
        signedIn = !!(await accountApi({
          base: this.accountUrl,
          ...(this.fetch ? { fetch: this.fetch } : {}),
        }).me());
      } catch {
        signedIn = false;
      }
    }
    if (this.mode !== "lobby" || this.room !== room) return;
    // a place this card listed (Open, nearby) whose pitch was not yet made
    let listedAs: any = null;
    const scene = sceneId(options.scene);
    const card = makePitchCard({
      mode: open ? "open" : "invite",
      nearby,
      signedIn,
      // a PIN is set only over revision 3 (PROTOCOL.md 4c): with the pitches switch off
      // this page joins with 2, so the card offers none
      pin: (room.rev ?? 0) >= REVISION_CARDS,
      // a guest signs in here and the card comes back
      onSignIn:
        this.accounts && this.signIn
          ? async () => {
              if (!(await this.signIn())) return false;
              if (this.mode !== "lobby" || this.room !== room) return true;
              closeCard();
              this.making = null;
              // the pitch knows a member's account only from its join: ask for the
              // card again and join with it, before anything is written
              await this.joinSignedIn(room);
              if (this.mode !== "lobby" || this.room !== room) return true;
              // the pitch's panel was drawn signed out (FOLLOW): draw it again
              if (this.findingOn) {
                this.findingOn = false;
                await this.mountFinding();
              }
              await this.showMaking({ options, open, made });
              return true;
            }
          : null,
      // no name on this card: nothing is spun (Jamie, 2026-12-10), and a pitch made
      // here before 3.0's record takes no typed one
      places: accountApi({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      }),
      onCancel: () => this.home(),
      onMake: async ({
        mode,
        name,
        pin,
        point,
      }: {
        mode?: any;
        name?: any;
        pin?: any;
        point?: any;
      }) => {
        const place = async (p: Record<string, any>, listed: any) =>
          this.finding.setPlace(this.code, {
            ...p,
            listed,
            proof: await makerProof(this.code, room.key ?? null),
          });
        if (mode === "nearby") {
          // a listing from before 3.0 needs a name the game makes (PUT place): one
          // spun from the scene's words, which no list shows (the api answers it as
          // none) and the document never keeps
          const listed =
            name ??
            spinPitchName(sceneId(scene), Math.floor(Math.random() * 2 ** 31))
              ?.name ??
            null;
          await place({ name: listed, scene, point }, true);
          listedAs = { name: listed, scene, point };
        } else if (listedAs) {
          // an earlier try listed it, then failed: this pitch is not nearby
          await place(listedAs, false);
          listedAs = null;
        }
        const ok = await made({ scene, open: mode !== "invite", name });
        // the document was not written: nothing stays listed for a pitch not made
        if (!ok && listedAs) {
          try {
            await place(listedAs, false);
            listedAs = null;
          } catch {
            // kept in listedAs: the next try unlists it first
          }
        }
        if (!ok) {
          const err: any = new Error("access");
          err.code = "access";
          throw err;
        }
        if (pin) this.setPin(pin);
        closeCard();
        this.making = null;
        this.lobby.held = false;
        this.lobby.show();
        this.renderLobby();
        void this.loadRecord();
        this.lookForReplay();
      },
    });
    const closeCard = this.cards.show(card.el, this.game);
    this.making = { close: closeCard };
  }

  // Signed in while on the pitch (the making card): the card token kept while signed
  // out is renewed and the pitch joined again with it, so the games played here carry
  // the account (PROTOCOL.md 3b). Waits, a few seconds at most, for the new connection's
  // `joined` (rejoin() leaves the status "open" while its new socket connects).
  async joinSignedIn(this: Pitch, room: Record<string, any>) {
    if (!this.cardKeep || !this.pitches) return;
    let token: any = null;
    try {
      token = await this.cardKeep.renew();
    } catch {
      token = null;
    }
    if (!token || this.room !== room) return;
    room.rejoin();
    for (let i = 0; i < 40 && !(room.joined && room.status === "open"); i++)
      await new Promise((r) => setTimeout(r, 100));
  }
}
