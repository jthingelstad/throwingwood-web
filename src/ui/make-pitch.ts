// Making a pitch (2.1.2; Jamie, 2026-12-10: "the pitch and the game are different. The
// pitch is the scene, its mode, a possible PIN code. Those are not changeable. A game
// (progressive open, auto Kubb raise) are per game and changeable by the players.").
//
// The card the maker of a new pitch sees once, over the pitch, before its lobby: the
// scene (the grouped tiles, as the scene picker draws them), an optional typed name, who
// can find it (Invite only, Open, or Open, nearby: the
// listing for Pitches near me, which needs a signed-in maker and where the pitch is: USE
// MY LOCATION or a town), and an optional PIN. MAKE writes them, and the lobby
// then shows them without a way to change them. The game's options stay in the lobby.
//
//   makePitchCard({ choices, scene, mode, game, nearby, signedIn, typed, names, places,
//                   locate, onPreview, onMake, onCancel })
//     -> { el, close() }
//
// nearby: whether Open, nearby is offered at all (the `pitches` switch and an api).
// pin: whether the connection can set a PIN (protocol revision 3); false, no PIN step.
// onMake({ scene, mode, name, pin, point }) is awaited: a throw with an api `code` is
// said in the card (MAKE_WORDS.errors, else FIND_WORDS.placeWords), and the card stays
// to try again.
//
// Two kinds of pitch (3.0; Jamie, 2026-12-10). A signed-in maker makes a lasting pitch:
// every choice above. A guest starts a Quick Pitch, at once, with no sign-in: the scene
// only; it is Invite only, never listed, with no place and no PIN. The card says so and
// offers SIGN IN: onSignIn(scene) opens the sign-in sheet and, once signed in, the
// caller shows the card again for a lasting pitch, on the scene picked. With accounts
// off (no onSignIn) the card asks every choice it can, as before.
//
// The name (3.0; Jamie, 2026-12-10: "the pitches should either be known by their tag, or
// a name given to them. Never the name generator."): nothing is spun. A lasting pitch's
// maker may type one (socialOn("typedNames"): `typed` true and `names`, the engine's
// names door; the field is src/ui/typed-name.ts), or leave it empty, and the pitch goes
// by its tag. The api judges a typed one on MAKE; a refusal is said under the
// field with its suggestions. A Quick Pitch has no name: it goes by its tag.
import { wordRows, wordTable } from "../game/translate.ts";
import { keyNamed } from "../game/inputs.ts";
import { h, button } from "./dom.ts";
import { typedNameField } from "./typed-name.ts";
import { segBar } from "./seg.ts";
import { citySearch } from "./account.ts";
import { isPin } from "./pin.ts";
import { FIND_WORDS as W } from "../net/finding.ts";
import { locate as deviceLocation } from "../net/where.ts";

export const MAKE_WORDS = wordTable({
  kicker: "NEW PITCH",
  title: "New pitch",
  lead: "You can't change who can join or the PIN later.",
  name: "Name",
  skip: "(optional)",
  namePlaceholder: "Like Lakeside Lawn",
  nameNote: "If you leave this empty, the pitch uses its tag.",
  // the api could not check a name, or typing is off: no name, its tag
  nameUnchecked:
    "Names can't be checked right now. Leave it empty and the pitch will use its tag.",
  mode: W.visTitle,
  // the three choices, one size each (the Make a pitch board)
  modes: wordRows([
    ["invite", "Invite"],
    ["open", "Open"],
    ["nearby", "Nearby"],
  ]),
  modeNote: wordTable({
    invite: "Only people with the link can join.",
    open: "Listed for everyone. Anyone can find it and join.",
    nearby:
      "Open, and listed near its place. Anyone close by can find it and join.",
  }),
  pin: "PIN to get in",
  pinOff: wordRows([
    ["off", "Off"],
    ["on", "On"],
  ]),
  pinNote: "Needed to play or watch.",
  badPin: "A PIN is four numbers. Or turn it off.",
  make: "MAKE",
  making: "MAKING…",
  cancel: "CANCEL",
  failed: "Couldn't reach the server. Check the connection and try again.",
  signIn: "SIGN IN",
  guest:
    "Sign in to make a pitch. Your friends can play on it without an account.",
  notSignedIn: "Not signed in.",
  // the api's answers to MAKE (3.0, POST pitches) the card says itself
  errors: wordTable({
    "make-signed-out": "You were signed out. Sign in again to make this pitch.",
    "make-failed": "Couldn't make the pitch. Try again.",
    "bad-pin": "A PIN is four numbers. Or turn it off.",
    "slow-down": "Too many new pitches from here. Try again in a while.",
  }),
});
const M = MAKE_WORDS;

export function makePitchCard({
  mode = "invite",
  game = null,
  nearby = false,
  signedIn = false,
  pin: pinOffered = true,
  onSignIn = null,
  typed = false,
  names = null,
  places = null,
  locate = deviceLocation,
  onMake,
  onCancel,
}: any) {
  const modes = nearby
    ? M.modes
    : M.modes.filter(([v]: any[]) => v !== "nearby");
  // a guest has none of their own: the card asks them to sign in
  const guest = !signedIn && !!onSignIn;
  let chosen = modes.some(([v]: any[]) => v === mode) ? mode : "invite";
  let point: any = null;

  const said = h("p.make-said", {
    role: "status",
    "data-test": "make-pitch-said",
  });
  // The buttons stay at the foot of a phone's screen, over a card taller than it: a
  // refusal is scrolled out from behind them.
  const refuse = (words: string) => {
    said.textContent = words;
    said.scrollIntoView?.({ block: "nearest" });
  };

  // the name: typed, or none (a lasting pitch only, while typing is on)
  const field =
    typed && names && !guest
      ? typedNameField({
          names,
          kind: "pitch",
          label: M.name,
          key: "make-pitch-name",
          hint: M.nameNote,
          placeholder: M.namePlaceholder,
          why: { unavailable: M.nameUnchecked, off: M.nameUnchecked },
        })
      : null;
  const nameRow = field
    ? h(
        "div.opt.make-pitch-name-row",
        { "data-test": "make-pitch-name" },
        h(
          "label.opt-label",
          { for: "make-pitch-name-typed" },
          M.name,
          " ",
          h("span.you-aside", M.skip),
        ),
        field.el,
      )
    : null;

  // who can find it, with the note under it
  const modeNote = h("p.opt-note", { "data-test": "make-pitch-mode-note" });
  const modeBar = segBar({
    choices: modes,
    value: chosen,
    key: "make-mode",
    labelledBy: "make-mode-label",
    onPick: (v: any) => {
      chosen = v;
      said.textContent = "";
      drawMode();
    },
  });

  // Open, nearby: where the pitch is (signed in), or the line asking to sign in
  const whereSaid = h("p.pitch-place-where", {
    role: "status",
    "data-test": "make-pitch-where",
  });
  const here = button(W.placeUseHere, () => useHere(), "small", {
    "data-test": "make-pitch-here",
  });
  async function useHere() {
    here.disabled = true;
    whereSaid.textContent = "";
    try {
      point = await locate();
      whereSaid.textContent = W.placeHereSet;
    } catch (err) {
      whereSaid.textContent =
        err?.code === "denied" ? W.placeWords.denied : W.placeWords.noFix;
    } finally {
      here.disabled = false;
    }
  }
  const town =
    signedIn && places
      ? citySearch({
          api: places,
          onPick: (c: Record<string, any>) => {
            point = c ? { lat: c.lat, lon: c.lon } : null;
            whereSaid.textContent = "";
          },
        })
      : null;
  const placeBox = h(
    "div.make-pitch-place",
    { "data-test": "make-pitch-place", hidden: true },
    signedIn
      ? [
          h("div.opt", h("span.opt-label", W.placeWhere), here, whereSaid),
          town
            ? h("div.opt", h("span.opt-label", W.placeOrTown), town.el)
            : null,
          h("p.opt-note", W.placeKept),
        ]
      : h("p.opt-note", { "data-test": "make-pitch-sign-in" }, W.visSignIn),
  );
  function drawMode() {
    modeNote.textContent = M.modeNote[chosen];
    placeBox.hidden = chosen !== "nearby";
    makeBtn.disabled = busy || (chosen === "nearby" && !signedIn);
  }

  // the PIN: Off or On, then four boxes over one real field
  let pinOn = false;
  const pinInput = h("input.account-code-input", {
    type: "text",
    inputmode: "numeric",
    maxlength: "4",
    autocomplete: "off",
    id: "make-pitch-pin",
    "aria-label": M.pin,
    "aria-describedby": "make-pitch-pin-note",
    "data-test": "make-pitch-pin",
  });
  const pinCells = Array.from({ length: 4 }, () => h("span.account-code-box"));
  const pinBoxes = h(
    "div.account-code-boxes.pin-boxes",
    { "data-test": "make-pitch-pin-boxes", hidden: true },
    pinCells,
    pinInput,
  );
  const paintPin = () => {
    const v = pinInput.value;
    pinCells.forEach((c, i) => {
      c.textContent = v[i] ?? "";
      c.classList.toggle(
        "next",
        document.activeElement === pinInput && i === Math.min(v.length, 3),
      );
    });
  };
  pinInput.addEventListener("input", () => {
    const v = pinInput.value.replace(/\D/g, "").slice(0, 4);
    if (v !== pinInput.value) pinInput.value = v;
    paintPin();
  });
  pinInput.addEventListener("focus", paintPin);
  pinInput.addEventListener("blur", paintPin);
  pinInput.addEventListener("keydown", (e: any) => {
    if (keyNamed("submit", e)) make();
  });
  const pinBar = segBar({
    choices: M.pinOff,
    value: "off",
    key: "make-pin",
    labelledBy: "make-pin-label",
    onPick: (v: string) => {
      pinOn = v === "on";
      said.textContent = "";
      pinBoxes.hidden = !pinOn;
      if (pinOn) pinInput.focus();
    },
  });

  const signInBtn = guest
    ? button(
        M.signIn,
        async () => {
          if (busy) return;
          busy = true;
          signInBtn.disabled = true;
          said.textContent = "";
          let ok = false;
          try {
            ok = !!(await onSignIn());
          } catch {
            ok = false;
          }
          busy = false;
          signInBtn.disabled = false;
          drawMode();
          if (!ok) refuse(M.notSignedIn);
        },
        "go",
        { "data-default": true, "data-test": "make-pitch-sign-in-go" },
      )
    : null;

  let busy = false;
  const makeBtn = button(M.make, () => make(), "go", {
    "data-default": true,
    "data-test": "make-pitch-go",
  });
  const cancelBtn = button(M.cancel, () => onCancel?.(), "quiet", {
    "data-test": "make-pitch-cancel",
  });

  const el = h(
    "div.card.make-pitch",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "make-pitch-title",
      "data-test": "make-pitch",
    },
    h("h2.display", { id: "make-pitch-title" }, M.title),
    h("p.opt-note.make-pitch-lead", guest ? M.guest : M.lead),
    guest
      ? null
      : [
          nameRow && h("section.make-pitch-step", nameRow),
          h(
            "section.make-pitch-step",
            h("h3.opt-label", { id: "make-mode-label" }, M.mode),
            modeBar.el,
            modeNote,
            placeBox,
          ),
          pinOffered &&
            h(
              "section.make-pitch-step",
              { "data-test": "make-pitch-pin-row" },
              h("h3.opt-label", { id: "make-pin-label" }, M.pin),
              pinBar.el,
              pinBoxes,
              h("p.opt-note", { id: "make-pitch-pin-note" }, M.pinNote),
            ),
        ],
    said,
    h("div.card-foot", cancelBtn, signInBtn ?? makeBtn),
  );

  async function make() {
    if (busy || guest) return;
    said.textContent = "";
    const pin = !pinOffered || !pinOn ? "" : pinInput.value;
    if ((pinOn && pinOffered && !pin) || (pin && !isPin(pin))) {
      refuse(M.badPin);
      return;
    }
    if (chosen === "nearby" && !signedIn) {
      refuse(W.visSignIn);
      return;
    }
    if (chosen === "nearby" && !point) {
      refuse(W.placeWords["bad-point"]);
      return;
    }
    // an empty name is none: the pitch goes by its tag
    const typedName = field?.filled ? field : null;
    if (typedName && !typedName.check()) return;
    busy = true;
    makeBtn.disabled = true;
    makeBtn.textContent = M.making;
    try {
      await onMake({
        mode: chosen,
        name: typedName ? typedName.text : null,
        pin: pin || null,
        point: chosen === "nearby" ? point : null,
      });
    } catch (err) {
      // a typed name the api refused: said under the field, with its suggestions
      if (typedName && typedName.refused(err)) return;
      refuse(
        M.errors[err?.code] ??
          W.placeWords[err?.code] ??
          (err?.code === "access" ? W.visFailed : M.failed),
      );
    } finally {
      busy = false;
      makeBtn.textContent = M.make;
      drawMode();
    }
  }

  drawMode();
  return { el };
}
