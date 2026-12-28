// Accounts on the web game (Throwing Wood 2.1; the plan's "Accounts": Making an account,
// Signing in, The player card, Leaving; Jamie, 2026-12-08). Everything here is shown
// only while socialOn("accounts") (src/net/social.ts); with it off, nothing about
// accounts shows anywhere. The api is src/net/account.ts; docs/CLIENT.md "Accounts".
//
//   accountModel({ root, api, names, engine, turnstile, device, onCard, onAccount })
//                   the account the You and Settings tabs show, and what they do
//                   with it (src/ui/look/you.tsx, settings.tsx)
//   openSignIn(root, { api, turnstile, onSignedIn })
//                   the sign-in sheet: email (SEND stays off until the address looks
//                   right), the newsletter (unticked), the Turnstile check, then the
//                   six-digit code
//   openCardEditor(root, { api, names, engine, account, name, first, onSaved })
//                   the player card: the name row, the nine kings, a city search
//                   (optional since 2.1.2: REMOVE takes it off)
//
// Accounts are optional, and nothing about age is asked (Jamie, 2026-12-11). The card's name is generated, its king is picked, and its city is picked from the
// api's search answers. From 3.0, while socialOn("typedNames"), the player may type their
// name instead (src/ui/typed-name.ts); the api judges it before it is kept, and nothing
// else typed here reaches another player.
import type { Backyard } from "../net/api-answers.ts";
import { phrase, sentence, wordRows, wordTable } from "../game/translate.ts";
import { language } from "../game/language.ts";
import { keyNamed } from "../game/inputs.ts";
import { h, button } from "./dom.ts";
import { offerPlayer } from "./new-player.tsx";
import { AppleAccess } from "./apple-access.tsx";
import { mount } from "./preact/bridge.ts";
import { nameBuilder } from "./name-row.ts";
import { typedNameField } from "./typed-name.ts";
import { socialOn } from "../net/social.ts";
import { kingPicker, kingChoices } from "./king-picker.ts";
import { avatarChoices, avatarName } from "./art.ts";
import { SCENE_NAMES, confirmSheet, openYourPitches, shareTag } from "./you.ts";
import { openPitchCard } from "./pitch-card.ts";
import { badgeList as servedBadges, loadBadgeList } from "../net/badge-list.ts";
import {
  accountWords,
  canSend,
  cityText,
  cleanCode,
  validCode,
} from "../net/account.ts";
import { mountTurnstile } from "../net/turnstile.ts";
import { notePreview } from "../net/emotes.ts";

// The words, in one place (docs/SYSTEM.md "Words", Accounts).
export const ACCOUNT_TEXT = wordTable({
  section: "Account",
  // the pitches you play on most (Jamie, 2026-12-11), SEE ALL for every one
  pitches: "Pitches you play on most",
  earnTitle: "Earn badges",
  signedOut:
    "Sign in to use your own name, earn badges, keep your pitches and play as you on any device.",
  signIn: "SIGN IN",
  sheetTitle: "Sign in",
  sheetLead:
    "We send a six-digit code to your email. No player ever sees your email.",
  email: "Email",
  newsletter: "Send me the newsletter",
  send: "SEND CODE",
  notNow: "NOT NOW",
  back: "BACK",
  codeTitle: "Check your email",
  codeLead: (email: string) =>
    sentence`We sent a code to ${email}. Type it here, or tap the link in the email.`,
  code: "Six-digit code",
  codeWorks: "The code works for 15 minutes.",
  newCode: "Send a new one",
  newCodeNow: "Send a new code",
  codeWrong: "That code didn't work. Check the newest email.",
  signedInAs: (email: string) => sentence`Signed in as ${email}.`,
  linkCopied: "Your profile's link is copied.",
  editCard: "EDIT",
  makeCard: "MAKE YOUR PROFILE",
  noCard: "No profile yet. Make one so players see your name and king.",
  newsletterRow: "Newsletter",
  signOut: "SIGN OUT",
  signOutEverywhere: "SIGN OUT EVERYWHERE",
  download: "DOWNLOAD MY DATA",
  remove: "DELETE ACCOUNT",
  // asking first (the Confirms board)
  removeTitle: "Delete your account?",
  removeGoes: "Your name, profile, badges and pitches go for good.",
  removeStays: (tag: string) =>
    sentence`Games you played stay in the other players' logs under your tag, ${tag}.`,
  removeFinal: "This can't be undone.",
  everywhereTitle: "Sign out everywhere?",
  everywhereLead:
    "Every phone and browser signed in as you signs out. Your games and badges stay.",
  cardTitle: "Your profile",
  cardLead: "This is what other players see.",
  name: "Your name",
  nameNote: "Your real name or a nickname. We check every name is kind.",
  unkind: "Pick another name. That one isn't kind.",
  king: "Your king",
  kingFirst: "Pick a king to save.",
  kingNote: (name: string, n: any) =>
    name
      ? sentence`${name}. ${n} to pick from, swipe for more.`
      : sentence`${n} to pick from, swipe for more.`,
  city: "City",
  skip: "(you can skip it)",
  cityRemove: "REMOVE",
  cityPrompt: "Search for your city",
  cityNone: "No city by that name. Try another spelling.",
  save: "SAVE",
  later: "LATER",
});
const T = ACCOUNT_TEXT;

// How many avatars there are to pick from
const avatarCount = (choices: any[] | undefined) =>
  avatarChoices(choices).length;

export const NEWSLETTER = wordRows([
  ["on", "On"],
  ["off", "Off"],
]);

// A card over everything under `root`, modal: the rest is inert while it is open,
// Escape and a tap outside close it, and the keyboard goes back where it was.
export function overlay(
  root: any,
  body: Record<string, any>,
  { onClose = null, test = null }: { onClose?: any; test?: any } = {},
) {
  const opener = document.activeElement as HTMLElement;
  const scrim = h("div.scrim.account-scrim", test ? { "data-test": test } : {});
  scrim.append(body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    onClose?.();
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  };
  scrim.addEventListener("keydown", (e: any) => {
    if (!keyNamed("back", e)) return;
    // the card's own: the Settings card and the menu under it keep theirs
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e: any) => {
    if (e.target === scrim) close();
  });
  scrim.closeLayer = close;
  root.append(scrim);
  const quieted = [...root.children].filter((el) => el !== scrim && !el.inert);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() =>
    (
      body.querySelector("[data-first]") ??
      body.querySelector("[data-default]:not([disabled])")
    )?.focus({ preventScroll: true }),
  );
  return { close, scrim };
}

const status = (test: string) =>
  h("p.account-status", { role: "status", "data-test": test });

function check(label: Record<string, any>, test: string) {
  const input = h("input.account-check", {
    type: "checkbox",
    "data-test": test,
  });
  return {
    input,
    el: h("label.account-check-row", input, h("span", label)),
  };
}

// ---------- signing in ----------

export function openSignIn(
  root: any,
  {
    api,
    turnstile = null,
    onSignedIn = null,
    onClose = null,
    email: startEmail = "",
  }: {
    api?: any;
    turnstile?: any;
    onSignedIn?: any;
    onClose?: any;
    email?: string;
  },
) {
  const body = h("div.card.account-card.you-form", {
    "data-test": "signin-sheet",
    role: "dialog",
    "aria-label": T.sheetTitle,
  });
  let widget: any = null;
  let unmountApple: any = null;
  const ov = overlay(root, body, {
    onClose: () => {
      unmountApple?.();
      widget?.remove();
      onClose?.();
    },
  });
  askEmail(startEmail);

  function askEmail(value: string) {
    let token: any = null;
    let appleBusy = false;
    const email = h("input.account-field", {
      type: "email",
      autocomplete: "email",
      inputmode: "email",
      spellcheck: "false",
      autocapitalize: "off",
      maxlength: "254",
      "data-test": "signin-email",
      "data-first": true,
      id: "signin-email",
    });
    email.value = value;
    const news = check(T.newsletter, "signin-newsletter");
    const box = h("div.account-turnstile", { "data-test": "signin-turnstile" });
    const said = status("signin-status");
    // SEND CODE is plain until it can send, then the go button
    const send = button(T.send, () => go(), "", {
      "data-default": true,
      "data-test": "signin-send",
      disabled: true,
    });
    const update = () => {
      send.disabled =
        appleBusy ||
        !canSend({
          email: email.value,
          turnstile: token,
        });
      send.classList.toggle("go", !send.disabled);
    };
    email.addEventListener("input", update);
    email.addEventListener("keydown", (e: any) => {
      if (keyNamed("submit", e) && !send.disabled) go();
    });
    body.replaceChildren(
      h("h2.display", T.sheetTitle),
      h("p.you-muted", T.sheetLead),
      h(
        "label.account-label",
        { for: "signin-email" },
        h("span.opt-label", T.email),
      ),
      email,
      news.el,
      box,
      said,
      h(
        "div.card-foot",
        button(T.notNow, () => ov.close(), "quiet", {
          "data-test": "signin-back",
        }),
        send,
      ),
    );
    if (socialOn("appleSignIn")) {
      const host = h("div.apple-host");
      email.removeAttribute("data-first");
      host.tabIndex = -1;
      host.setAttribute("data-first", "");
      body.firstChild.after(host);
      unmountApple = mount(
        AppleAccess,
        {
          api,
          onBusy: (busy: boolean) => {
            appleBusy = busy;
            body.classList.toggle("apple-busy", busy);
            email.disabled = news.input.disabled = busy;
            update();
          },
          onEmail: () => email.focus(),
          onSignedIn: (account: any) => {
            ov.close();
            onSignedIn?.(account);
          },
        },
        host,
      );
    }
    widget?.remove();
    widget = null;
    if (turnstile?.sitekey && turnstile?.script)
      mountTurnstile(box, {
        sitekey: turnstile.sitekey,
        script: turnstile.script,
        onToken: (t: any) => {
          token = t;
          update();
        },
        onLost: () => {
          token = null;
          update();
        },
      })
        .then((w) => (widget = w))
        .catch(() => {
          said.textContent = phrase(
            "The check before we send could not load. Check the connection and try again.",
          );
        });
    else said.textContent = phrase("Signing in is not available here.");

    let sending = false;
    async function go() {
      if (sending || send.disabled) return;
      sending = true;
      const host = body.querySelector(".apple-host");
      if (host) host.inert = true;
      send.disabled = true;
      said.textContent = phrase("Sending...");
      const address = email.value.trim();
      try {
        await api.start({
          email: address,
          turnstile: token,
          newsletter: news.input.checked,
          language: language.code,
        });
        if (!body.isConnected) return;
        unmountApple?.();
        unmountApple = null;
        widget?.remove();
        widget = null;
        askCode(address);
      } catch (err) {
        if (host) host.inert = false;
        said.textContent = accountWords(err);
        token = null;
        widget?.reset();
        update();
      } finally {
        sending = false;
      }
    }
  }

  // The code: six boxes over one real field (it takes a paste and the code a phone
  // offers), the next box ringed in marigold
  function askCode(address: any) {
    const code = h("input.account-code-input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "one-time-code",
      maxlength: "7",
      spellcheck: "false",
      "aria-label": T.code,
      "data-test": "signin-code",
      "data-first": true,
      id: "signin-code",
    });
    const cells = Array.from({ length: 6 }, () => h("span.account-code-box"));
    const boxes = h(
      "div.account-code-boxes",
      { "data-test": "signin-boxes" },
      cells,
      code,
    );
    const paint = () => {
      const digits = cleanCode(code.value).replace(/\D/g, "").slice(0, 6);
      cells.forEach((c, i) => {
        c.textContent = digits[i] ?? "";
        c.classList.toggle(
          "next",
          document.activeElement === code && i === Math.min(digits.length, 5),
        );
      });
    };
    const said = h("p.account-ink", {
      role: "status",
      "data-test": "signin-status",
    });
    const again = button(
      T.newCode,
      () => askEmail(address),
      "quiet you-inline",
      {
        "data-test": "signin-again",
      },
    );
    const enter = button(T.signIn, () => go(), "go", {
      "data-default": true,
      "data-test": "signin-verify",
      disabled: true,
    });
    const update = () => {
      enter.disabled = !validCode(code.value);
      paint();
    };
    // the sixth digit signs in by itself, typed, pasted or offered by the phone; the
    // button is for trying the same code again (no server)
    let full = false;
    code.addEventListener("input", () => {
      said.textContent = "";
      update();
      const was = full;
      full = validCode(code.value);
      if (full && !was) go();
    });
    code.addEventListener("focus", paint);
    code.addEventListener("blur", paint);
    code.addEventListener("keydown", (e: any) => {
      if (keyNamed("submit", e) && !enter.disabled) go();
    });
    const works = h(
      "p.you-muted",
      { "data-test": "signin-works" },
      T.codeWorks,
      " ",
      again,
    );
    body.replaceChildren(
      h("h2.display", T.codeTitle),
      h("p.you-muted", { "data-test": "signin-sent" }, T.codeLead(address)),
      boxes,
      said,
      works,
      h(
        "div.card-foot",
        button(T.back, () => askEmail(address), "quiet", {
          "data-test": "signin-code-back",
        }),
        enter,
      ),
    );
    // ready to type at once, as the email field was
    code.focus({ preventScroll: true });
    paint();
    let busy = false;
    async function go() {
      if (busy || enter.disabled) return;
      busy = true;
      enter.disabled = true;
      said.textContent = phrase("Signing in...");
      try {
        const { account } = await api.verify({
          email: address,
          code: code.value,
        });
        ov.close();
        onSignedIn?.(account);
      } catch (err) {
        if (err?.code === "no-player" && err.body?.proof) {
          if (!code.isConnected) return;
          offerPlayer(body, {
            api,
            email: address,
            proof: err.body.proof,
            onBack: () => {
              askEmail(address);
              body.querySelector("[data-first]").focus();
            },
            onSignedIn: (account: any) => {
              ov.close();
              onSignedIn?.(account);
            },
          });
          return;
        }
        // a wrong code and an old one get the same line, the boxes empty, and SEND A
        // NEW CODE sits right under it
        if (err?.code === "bad-code" || err?.code === "expired") {
          said.textContent = T.codeWrong;
          code.value = "";
          full = false;
          again.textContent = T.newCodeNow;
          works.replaceChildren(again);
          code.focus();
          update();
        } else {
          said.textContent = accountWords(err);
          enter.disabled = !validCode(code.value);
        }
      } finally {
        busy = false;
      }
    }
  }
  return ov;
}

// ---------- the player card ----------

// A city search: a field, the api's answers as buttons, the city picked. Only a picked
// answer is ever kept: the typed text is a search and goes nowhere else.
export function citySearch({
  api,
  value = null,
  onPick = null,
  delayMs = 300,
  // REMOVE beside a picked city (the profile's, optional since 2.1.2): onPick(null)
  removable = false,
}: {
  api?: any;
  value?: any;
  onPick?: any;
  delayMs?: number;
  removable?: boolean;
}) {
  let picked = value;
  const field = h("input.account-field", {
    type: "search",
    autocomplete: "off",
    spellcheck: "false",
    maxlength: "80",
    placeholder: T.cityPrompt,
    "aria-label": T.cityPrompt,
    "data-test": "card-city-search",
  });
  const shown = h("p.account-city", { "data-test": "card-city" });
  const list = h("div.account-places", { "data-test": "card-places" });
  const said = status("card-city-status");
  // REMOVE: no city on the card (optional since 2.1.2: the profile's "city optional")
  const remove = button(
    T.cityRemove,
    () => {
      picked = null;
      draw();
      onPick?.(null);
    },
    "quiet small",
    { "data-test": "card-city-remove" },
  );
  const draw = () => {
    shown.textContent = picked ? cityText(picked) : "";
    shown.hidden = !picked;
    remove.hidden = !removable || !picked;
  };
  let timer: any = 0;
  let asked = 0;
  field.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(search, delayMs);
  });
  async function search() {
    const q = field.value;
    const mine = ++asked;
    if (q.trim().length < 2) {
      list.replaceChildren();
      said.textContent = "";
      return;
    }
    try {
      const places = await api.places(q);
      if (mine !== asked) return;
      said.textContent = places.length ? "" : T.cityNone;
      list.replaceChildren(
        ...places.map((p: Record<string, any> | null, i: any) =>
          button(
            cityText(p),
            () => {
              picked = p;
              list.replaceChildren();
              field.value = "";
              draw();
              onPick?.(p);
            },
            "small",
            { "data-test": `card-place-${i}` },
          ),
        ),
      );
    } catch (err) {
      if (mine === asked) said.textContent = accountWords(err);
    }
  }
  draw();
  return {
    el: h(
      "div.account-city-search",
      h("div.account-city-picked", shown, remove),
      field,
      said,
      list,
    ),
    value: () => picked,
  };
}

export function openCardEditor(
  root: any,
  {
    api,
    names,
    engine,
    account,
    name,
    first = false,
    onSaved = null,
    onClose = null,
    typed = socialOn("typedNames"),
  }: {
    api?: any;
    names?: any;
    engine?: any;
    account?: any;
    name?: any;
    first?: boolean;
    onSaved?: any;
    onClose?: any;
    typed?: boolean;
  },
) {
  const card = account?.card ?? null;
  const body = h("div.card.account-card.you-form", {
    "data-test": "card-editor",
    role: "dialog",
    "aria-label": T.cardTitle,
  });
  const ov = overlay(root, body, { onClose });
  // The name (the SignIn board's step 3): a field to type it, judged by the api, while
  // typed names are on; else the picker the game's own names come from
  // (src/ui/name-row.ts), which gives a generated name's text.
  const row = typed
    ? null
    : nameBuilder({
        names,
        kind: "player",
        text: card?.name ?? name,
        label: T.name,
        key: "card-name",
      });
  const field = typed
    ? typedNameField({
        names,
        kind: "player",
        text: card?.name ?? "",
        label: T.name,
        key: "card-name",
        hint: T.nameNote,
        why: { words: T.unkind, judged: T.unkind, never: T.unkind },
      })
    : null;
  const said = status("card-status");
  // SAVE is plain until a name passes and a king is picked, then the go button
  const save = button(T.save, () => go(), "", {
    "data-default": true,
    "data-test": "card-save",
    disabled: true,
  });
  let king = card?.king ?? null;
  const choices = kingChoices(engine);
  const kingSaid = h("p.you-muted", { "data-test": "card-king-said" });
  const hasName = () => (field ? field.text != null : !!row?.text);
  // what is still missing, once there is a name to save
  const missing = () => {
    said.textContent = hasName() && !king ? T.kingFirst : "";
  };
  const update = () => {
    const named = hasName();
    save.disabled = !king;
    save.classList.toggle("go", !!king && named);
    kingSaid.textContent = T.kingNote(
      king ? avatarName(king, choices) : null,
      avatarCount(choices),
    );
  };
  field?.el.addEventListener("input", () => {
    update();
    missing();
  });
  const kings = kingPicker({
    choices,
    value: king,
    onPick: (v: any) => {
      king = v;
      update();
      missing();
    },
  });
  const city = citySearch({
    api,
    value: card?.city ?? null,
    onPick: update,
    removable: true,
  });
  update();
  body.replaceChildren(
    h("h2.display", T.cardTitle),
    h("p.you-muted", T.cardLead),
    h(
      "div.opt.opt-name",
      { "data-test": "card-name-row" },
      h("label.opt-label", { for: "card-name-typed" }, T.name),
      row?.el,
      field?.el,
    ),
    h(
      "div.opt.you-kings",
      { "data-test": "card-king" },
      h("span.opt-label", { id: "card-king-label" }, T.king),
      kings.el,
      kingSaid,
    ),
    h(
      "div.opt",
      { "data-test": "card-city-row" },
      h("span.opt-label", T.city, " ", h("span.you-aside", T.skip)),
      city.el,
    ),
    said,
    h(
      "div.card-foot",
      button(first ? T.later : T.back, () => ov.close(), "quiet", {
        "data-test": "card-back",
      }),
      save,
    ),
  );
  kings.el.setAttribute("aria-labelledby", "card-king-label");
  // the row opens on the king that is picked, not on the first
  requestAnimationFrame?.(() => {
    const tile = kings.el.querySelector?.('[aria-checked="true"]');
    if (tile)
      kings.el.scrollLeft +=
        tile.getBoundingClientRect().left -
        kings.el.getBoundingClientRect().left -
        (kings.el.clientWidth - tile.offsetWidth) / 2;
  });
  let busy = false;
  async function go() {
    if (busy || save.disabled) return;
    if (field && !field.check()) return;
    busy = true;
    save.disabled = true;
    said.textContent = phrase("Saving...");
    try {
      const r = await api.saveCard({
        name: field ? field.text : row!.text,
        king,
        city: city.value() ?? null,
      });
      onSaved?.(r.account);
      ov.close();
    } catch (err) {
      // a typed name the api refused: said under the field, in one friendly line
      if (field?.refused(err)) said.textContent = "";
      else said.textContent = accountWords(err);
      update();
    } finally {
      busy = false;
    }
  }
  return ov;
}

// ---------- leaving ----------

// DELETE ACCOUNT asks first (the Confirms board): what goes, what stays, CANCEL quiet
// and DELETE ACCOUNT plain, never marigold.
export function confirmDelete(
  root: any,
  { api, onGone, tag = null }: { api?: any; onGone?: any; tag?: any },
) {
  return confirmSheet(root, {
    title: T.removeTitle,
    lines: [
      T.removeGoes,
      tag ? T.removeStays(tag) : null,
      T.removeFinal,
    ].filter(Boolean),
    act: T.remove,
    test: "delete",
    sayFail: (err) => accountWords(err),
    onAct: async () => {
      await api.remove();
      onGone?.();
    },
  });
}

// SIGN OUT EVERYWHERE asks first, the same way. onYes() does it.
export function confirmSignOutAll(root: any, { onYes }: { onYes?: any }) {
  return confirmSheet(root, {
    title: T.everywhereTitle,
    lines: [T.everywhereLead],
    act: T.signOutEverywhere,
    test: "signout-all",
    onAct: async () => onYes(),
  });
}

// Everything the api keeps about the account, as a file.
export function saveFile(name: any, data: any) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2) + "\n"], {
      type: "application/json",
    }),
  );
  const a = h("a", { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- the account, for the You and Settings tabs ----------

// The signed-in account and everything the tabs show of it, with no drawing of its own
// (web 3.1.3): the You tab (src/ui/look/you.tsx) shows the profile, the badges' strip
// and the rows; Settings (src/ui/look/settings.tsx) the Account rows. Both read the
// same model and hear each change with listen(fn).
//
// root: where the sheets open (the page's #ui). device: the device's settings
// (src/ui/settings.ts prefsDevice), for the name a new card starts from and to take the
// card's name when it is saved. save(name, data): a download (tests).
//
//   model.account     undefined until the api answers, null signed out, else the account
//   model.badges      the api's badges answer, once in (null while badges are off)
//   model.pitches     account/pitches, once in
//   model.chips       account/chips, once in
//   model.backyard    their Backyard with `hidden`, once in (null without a profile)
//   model.said        the last thing to tell the player ("Signed out.")
//   model.badgeList() every badge (the served list, else the engine's)
//   model.sceneNames()
//   signIn() editCard(first) signOut() signOutAll() download() setNewsletter(on)
//   hideBackyard(hidden) remove() share() openPitch(p) allPitches()
export function accountModel({
  root,
  api,
  names,
  engine,
  turnstile = null,
  device = null,
  onCard = null,
  // onAccount(account|null): each time the account changes (the first answer, signing
  // in or out, a profile saved, deleting); the page's profile name follows it
  onAccount = null,
  save = saveFile,
  // badges (src/net/badges.ts badgesApi), while they are on
  badges = null,
  // the pitch record's calls (src/net/finding.ts findingApi), while pitches are on
  pitches = null,
  // chips (src/net/chips.ts chipsApi), while badges are on
  chips = null,
  // { load(id), changed(b) }: a page's own copy of the Backyard, else the api's
  backyard = null,
  game = null,
  // a pitch's link from its code (the page's local overrides carried)
  pitchHref = (code) => `/p/${code}`,
}: {
  root?: any;
  api?: any;
  names?: any;
  engine?: any;
  turnstile?: any;
  device?: any;
  onCard?: any;
  onAccount?: any;
  save?: (...args: any[]) => any;
  badges?: any;
  pitches?: any;
  chips?: any;
  backyard?: {
    load: (id: string) => Promise<Backyard | null>;
    changed?: (b: Backyard) => void;
  } | null;
  game?: any;
  pitchHref?: (...args: any[]) => any;
}) {
  let account: any;
  let mine: any = null; // the api's badges answer, once in
  let listed: any = null; // account/pitches (3.0), once in
  let earned: any = null; // account/chips, once in
  let said = "";
  const listeners = new Set<any>();
  const changed = () => {
    for (const fn of [...listeners]) fn();
  };
  const say = (words: string) => {
    said = words;
    changed();
  };

  const sceneNames = () => {
    try {
      return engine ? kingChoices(engine) : SCENE_NAMES;
    } catch {
      return SCENE_NAMES;
    }
  };
  // every badge: the served list (/badges.json, src/net/badge-list.ts) once it is in,
  // else the newest engine's (badges.list, read once)
  let defs: any;
  const badgeList = () => {
    if (defs === undefined) {
      try {
        const r = engine?.call("badges.list", {}) ?? null;
        defs = r?.badges ? r : (r?.value ?? null);
      } catch {
        defs = null;
      }
    }
    return servedBadges(defs);
  };

  const openCard = (p: Record<string, any>) =>
    openPitchCard(root, {
      code: p.code,
      api: pitches,
      game,
      href: pitchHref(p.code),
      onFaded: () => loadPitches(account),
      onChanged: () => loadPitches(account),
    });

  function set(next: any, words = "") {
    account = next;
    said = words;
    changed();
    onAccount?.(account ?? null);
  }

  async function run(fn: (...args: any[]) => any) {
    try {
      const r = await fn();
      set(r.account ?? account);
    } catch (err) {
      say(accountWords(err));
      if (err?.code === "signed-out") {
        loadPitches(null);
        set(null, accountWords(err));
      }
    }
  }

  function signIn() {
    openSignIn(root, {
      api,
      turnstile,
      onSignedIn: (acc: Record<string, any>) => {
        loadPitches(acc);
        set(acc);
        if (!acc?.card) editCard(true);
      },
    });
  }

  function editCard(first: boolean) {
    openCardEditor(root, {
      api,
      names,
      engine,
      account,
      name: device?.name,
      first,
      onSaved: (acc: Record<string, any>) => {
        set(acc);
        // the device keeps generated names alone: a typed card name stays the card's
        if (acc?.card?.name && names?.passes?.("player", acc.card.name))
          device?.setName?.(acc.card.name);
        onCard?.(acc);
      },
    });
  }

  // The pitches belong to one account: cleared when it changes, fetched for the new one,
  // and an earlier account's late answer is dropped.
  let pitchesFor = 0;
  function loadPitches(acc: any) {
    loadChips(acc);
    loadBackyard(acc);
    const ask = ++pitchesFor;
    listed = null;
    if (!acc || !pitches) return;
    const fresh = (list: any) => {
      if (ask !== pitchesFor) return;
      listed = list;
      if (account) changed();
    };
    pitches
      .myPitches({ cached: true, onFresh: fresh })
      .then((list: any) => {
        if (ask !== pitchesFor) return;
        listed = list;
        if (account) changed();
      })
      .catch(() => {});
  }

  // The Backyard, for its one setting
  let yard: Backyard | null = null;
  let yardFor: string | null = null;
  function loadBackyard(acc: any) {
    if (yardFor === (acc?.id ?? null)) return;
    const whose = (yardFor = acc?.id ?? null);
    yard = null;
    if (!whose) return;
    (backyard?.load(whose) ?? api.backyard())
      .then((b: Backyard | null) => {
        if (whose !== yardFor) return;
        yard = b;
        changed();
      })
      .catch(() => {
        if (whose === yardFor) yardFor = null;
      });
  }

  // Chips the same way, one account's at a time.
  let chipsFor = 0;
  function loadChips(acc: any) {
    const ask = ++chipsFor;
    earned = null;
    if (!chips) return;
    if (!acc) {
      // signed out: no preview of emotes on this device
      if (acc === null) notePreview(null);
      return;
    }
    chips
      .mine({
        cached: true,
        onFresh: (answer: Record<string, any> | null) => {
          if (ask !== chipsFor) return;
          earned = answer;
          notePreview(answer);
          if (account) changed();
        },
      })
      .then((answer: Record<string, any> | null) => {
        if (ask !== chipsFor) return;
        earned = answer;
        notePreview(answer);
        if (account) changed();
      })
      .catch(() => {});
  }

  async function signOut(everywhere = false) {
    try {
      await api.signOut(everywhere);
      loadPitches(null);
      set(
        null,
        everywhere
          ? phrase("Signed out on every device.")
          : phrase("Signed out."),
      );
    } catch (err) {
      say(accountWords(err));
    }
  }

  async function changedMethods(id: any, pending: any) {
    const result = await pending;
    if (account?.id === id && result.account?.id === id) set(result.account);
  }

  async function download() {
    try {
      save("throwing-wood-account.json", await api.exportData());
      say(phrase("Saved throwing-wood-account.json."));
    } catch (err) {
      say(accountWords(err));
    }
  }

  // the kept answers at once (src/net/read-cache.ts), each asked again behind them;
  // a different account in the fresh answer starts over with it
  const heardAccount = (acc: Record<string, any>) => {
    loadPitches(acc);
    set(acc);
    if (acc && badges) {
      const fresh = (b: any) => {
        if (account?.id !== acc.id) return;
        mine = b;
        changed();
      };
      badges
        .mine({ cached: true, onFresh: fresh })
        .then((b: any) => {
          mine = b;
          if (account) changed();
        })
        .catch(() => {});
      loadBadgeList().then((l: any) => {
        if (l && mine && account) changed();
      });
    }
  };
  api
    .me({
      cached: true,
      onFresh: (acc: Record<string, any>) => {
        if ((acc?.id ?? null) !== (account?.id ?? null)) heardAccount(acc);
        else set(acc);
      },
    })
    .then(heardAccount)
    .catch((err: any) => {
      set(null, accountWords(err));
    });
  return {
    get account() {
      return account;
    },
    get badges() {
      return mine;
    },
    get pitches() {
      return listed;
    },
    get chips() {
      return earned;
    },
    get backyard() {
      return yard;
    },
    get said() {
      return said;
    },
    badgeList,
    sceneNames,
    signIn,
    appleApi: api,
    async appleLinked(id: any) {
      const updated = await api.me();
      if (
        account?.id !== id ||
        updated?.id !== id ||
        !updated.linked?.includes("apple")
      )
        throw new Error("Player changed");
      set(updated);
    },
    // the card editor; first: a first sign-in's card (the SignIn board's step 3)
    editCard: (first = false) => editCard(first),
    signOut: () => signOut(false),
    signOutAll: () => confirmSignOutAll(root, { onYes: () => signOut(true) }),
    download,
    startRecovery: (id: any, email: any) => api.startRecovery(id, email),
    verifyRecovery: (id: any, email: any, code: any) =>
      changedMethods(id, api.verifyRecovery(id, email, code)),
    checkDisconnect: (id: any, method: any) => api.checkDisconnect(id, method),
    disconnect: (id: any, method: any) =>
      changedMethods(id, api.disconnect(id, method)),
    setNewsletter: (on: any) => run(() => api.setNewsletter(!!on)),
    hideBackyard: (hidden: boolean) =>
      run(async () => {
        const whose = yardFor;
        const b = await api.hideBackyard(hidden);
        if (whose === yardFor) {
          yard = b;
          backyard?.changed?.(b);
        }
        return {};
      }),
    remove: () =>
      confirmDelete(root, {
        api,
        tag: account?.tag,
        onGone: () => set(null, "Your account is deleted."),
      }),
    share: async () => {
      if (!account?.tag) return;
      const got = await shareTag(account.tag);
      if (got === "copied") say(T.linkCopied);
    },
    openPitch: openCard,
    allPitches: () =>
      listed && openYourPitches(root, { list: listed, open: openCard }),
    listen(fn: any) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
