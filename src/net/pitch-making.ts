// Making a pitch (2.1.2, src/ui/make-pitch.ts): the record of what is being made, the
// card that makes it, the code the api gives, and the scene and name it opens with.
// Methods of Pitch (src/net/pitch.ts mixes them in), so `this` is the pitch.
import type { Pitch } from "./pitch.ts";
import { PITCH_CODE, REVISION_CARDS } from "./pitch-client.ts";
import { findingApi, makerProof } from "./finding.ts";
import { accountApi } from "./account.ts";
import { pitchFixed, optionRows } from "./lobby.ts";
import { makePitchCard } from "../ui/make-pitch.ts";
import { prefs } from "../game/prefs.ts";
import { sceneId, sceneName } from "../render/scenes.ts";
import { spinPitchName } from "./pitch-names.ts";
import { socialOn } from "./social.ts";
import { pitchBody, makeError } from "./pitch-rules.ts";
import { namesOn, previewOptions } from "./pitch-lines.ts";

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

  // The making card before the pitch exists: MAKE THE PITCH asks the api for it
  // (POST pitches: a lasting pitch signed in, a Quick Pitch as a guest), then this page
  // takes its code. Resolves true once made; CANCEL goes home.
  makeRecord(this: Pitch) {
    const saved = prefs.get("pitchOptions", {});
    const scene = previewOptions(saved).scene;
    const open = new URLSearchParams(location.search).get("open") === "1";
    return new Promise((resolve) =>
      this.showRecordCard({ scene, open, resolve }),
    );
  }

  async showRecordCard(
    this: Pitch,
    { scene, open, resolve }: { scene?: any; open?: any; resolve?: any },
  ) {
    const api = findingApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
    const account = accountApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
    let choices;
    try {
      choices = optionRows(sceneId(scene)).rows.find(
        ([k]: any[]) => k === "scene",
      )?.[2];
    } catch {
      choices = null;
    }
    choices ??= [[sceneId(scene), sceneName(sceneId(scene))]];
    let signedIn = false;
    try {
      signedIn = !!(await account.me());
    } catch {
      signedIn = false;
    }
    if (this.mode !== "lobby") return;
    const card = makePitchCard({
      choices,
      scene: sceneId(scene),
      mode: open ? "open" : "invite",
      game: this.game,
      nearby: true,
      signedIn,
      pin: true,
      // a guest makes a Quick Pitch, or signs in here for a lasting one: the card
      // comes back, signed in, on the scene picked
      onSignIn: async (sc: any) => {
        if (!(await this.signIn())) return false;
        if (this.mode !== "lobby") return true;
        closeCard();
        await this.showRecordCard({ scene: sc, open, resolve });
        return true;
      },
      // 3.0: a lasting pitch's maker may type its name (the api judges it), or leave
      // it empty and the pitch goes by its tag; nothing is spun (Jamie, 2026-12-10)
      typed: namesOn() && socialOn("typedNames"),
      // this.names is set only after the record is made: the game's own door
      names: this.game.names,
      places: account,
      onPreview: (sc: any) => this.game.showScene?.(sc),
      onCancel: () => this.home(),
      onMake: async ({
        scene: sc,
        mode,
        name,
        pin,
        point,
      }: {
        scene?: any;
        mode?: any;
        name?: any;
        pin?: any;
        point?: any;
      }) => {
        // a typed name, or none: the pitch goes by its tag (a Quick Pitch has none)
        const pitchName = !signedIn ? null : (name ?? null);
        const quick = !signedIn;
        const body = pitchBody({
          quick,
          name: pitchName,
          scene: sc,
          mode,
          pin,
          point,
        });
        let rec;
        try {
          rec = await api.makePitch(body);
        } catch (err) {
          throw makeError(err);
        }
        if (!PITCH_CODE.test(rec?.code ?? "")) throw makeError(null);
        // the scene this maker picks first next time
        prefs.set("pitchOptions", {
          ...prefs.get("pitchOptions", {}),
          scene: sc,
        });
        this.takeCode(rec.code);
        this.fixed = true;
        this.madePin = quick ? null : pin || null;
        this.pinDigits = this.madePin;
        this.madeWith = {
          scene: typeof rec.scene === "string" ? rec.scene : sc,
          open: typeof rec.open === "boolean" ? rec.open : mode !== "invite",
          name: typeof rec.name === "string" ? rec.name : null,
          tag: typeof rec.tag === "string" ? rec.tag : null,
        };
        closeCard();
        resolve(true);
      },
    });
    const closeCard = this.cards.show(card.el, this.game, {
      onClose: () => card.close(),
    });
  }

  // The api's code becomes this page's: its address, /p/<code>, without make= and open=
  takeCode(this: Pitch, code: string) {
    this.code = code;
    try {
      const q = new URLSearchParams(location.search);
      q.delete("make");
      q.delete("open");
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
  // card up and nothing written. A guest's card makes a Quick Pitch (3.0): the scene
  // only, Invite only, unless they sign in on it. The choices go into the document and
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
    let choices;
    try {
      choices = optionRows(sceneId(options.scene)).rows.find(
        ([k]: any[]) => k === "scene",
      )?.[2];
    } catch {
      choices = null;
    }
    choices ??= [[sceneId(options.scene), sceneName(sceneId(options.scene))]];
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
    const card = makePitchCard({
      choices,
      scene: sceneId(options.scene),
      mode: open ? "open" : "invite",
      game: this.game,
      nearby,
      signedIn,
      // a PIN is set only over revision 3 (PROTOCOL.md 4c): with the pitches switch off
      // this page joins with 2, so the card offers none
      pin: (room.rev ?? 0) >= REVISION_CARDS,
      // 3.0 (Jamie, 2026-12-10): a guest starts a Quick Pitch (Invite only, no PIN, never
      // listed) or signs in here for a lasting one; the card comes back, signed in, on
      // the scene picked
      onSignIn:
        this.accounts && this.signIn
          ? async (scene: string) => {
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
              await this.showMaking({
                options: { ...options, scene },
                open,
                made,
              });
              return true;
            }
          : null,
      // no name on this card: nothing is spun (Jamie, 2026-12-10), and a pitch made
      // here before 3.0's record takes no typed one
      places: accountApi({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      }),
      onPreview: (scene: string) => this.game.showScene?.(scene),
      onCancel: () => this.home(),
      onMake: async ({
        scene,
        mode,
        name,
        pin,
        point,
      }: {
        scene?: any;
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
        // the scene this host picks first next time, as the lobby kept it before
        if (ok)
          prefs.set("pitchOptions", {
            ...prefs.get("pitchOptions", {}),
            scene,
          });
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
        this.loadOwned();
        this.lookForReplay();
      },
    });
    const closeCard = this.cards.show(card.el, this.game, {
      onClose: () => card.close(),
    });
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
