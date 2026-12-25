// Sharing a pitch (the 3.0 polish's Join board, "The owner shares"; Jamie, 2026-12-11).
// SHARE in the lobby opens one small sheet: "Share Kelp Cove", the message that goes
// ("Come throw some wood on Kelp Cove." and the link), and for a pitch with a PIN one
// question for its owner: "Let the link skip the PIN", on by default. On, the PIN rides
// in the link's fragment (/p/<code>#pin=4821), which never reaches a server or a link
// preview; the page that opens it joins with it and takes it out of the address
// (pinInHash, dropPinFromHash). Anyone but the owner never sees the box: their link asks
// for the PIN, and the sheet says who to ask. A pitch with no PIN has no box. SHARE hands
// the message to the device's share sheet, or copies it.
//
//   openSharePitch(root, { name, link, pin, owner, maker, onClose })
//     name    the pitch's name (null: a Quick Pitch or one with none)
//     link    the pitch's link, without a fragment
//     pin     the four digits the owner may put in the link, or null; with `owner`
//             false, true when the pitch has a PIN
//     maker   who to ask for the PIN, or null
//     title, text  the sheet's title and the message, where Kubb's do not fit
//   -> { el, close, message() }
//
//   pinInHash(hash)        the four digits in "#pin=4821", else null
//   linkWithPin(link, pin) the link with its PIN fragment
import { localize } from "../game/messages.ts";
import { keyNamed } from "../game/inputs.ts";
import { h, button } from "./dom.ts";

const word = (key: string, name?: string | null) =>
  localize("sharePitch." + key, { name });
export const SHARE_TEXT = {
  title: (name: string) => word(name ? "title" : "titleQuick", name),
  message: (name: string | null) =>
    word(name ? "message" : "messageQuick", name),
  get skip() {
    return word("skip");
  },
  get skipOn() {
    return word("skipOn");
  },
  get skipOff() {
    return word("skipOff");
  },
  askMaker: (name: string) => word(name ? "askMaker" : "askOwner", name),
  get share() {
    return word("share");
  },
  get close() {
    return word("close");
  },
  get copied() {
    return word("copied");
  },
};
const T = SHARE_TEXT;

export const pinInHash = (hash: string | null | undefined) => {
  const m = /^#pin=(\d{4})$/.exec(hash ?? "");
  return m ? m[1] : null;
};
export const linkWithPin = (link: string, pin: any) =>
  /^\d{4}$/.test(pin ?? "") ? `${link}#pin=${pin}` : link;

export function openSharePitch(
  root: any,
  {
    name = null,
    link,
    pin = null,
    owner = false,
    maker = null,
    title = T.title(name),
    text = T.message(name),
    onClose = null,
  }: {
    name?: any;
    link?: any;
    pin?: any;
    owner?: boolean;
    maker?: any;
    title?: any;
    text?: any;
    onClose?: any;
  },
) {
  const opener = document.activeElement as HTMLElement;
  const ownPin = owner && /^\d{4}$/.test(pin ?? "");
  let skip = ownPin;
  const url = () => (skip ? linkWithPin(link, pin) : link);
  const message = () => `${text}\n${url()}`;
  const linkText = h("span.share-pitch-link", { "data-test": "share-link" });
  const box = h(
    "div.share-pitch-message",
    { "data-test": "share-message" },
    h("span", text),
    linkText,
  );
  const note = h("p.share-pitch-note", { "data-test": "share-note" });
  const draw = () => {
    // the link as it shows: no scheme, never the digits (they ride along unseen)
    linkText.textContent = link.replace(/^https?:\/\//, "");
    note.textContent = ownPin
      ? skip
        ? T.skipOn
        : T.skipOff
      : pin
        ? T.askMaker(maker)
        : "";
    note.hidden = !note.textContent;
  };
  const check = ownPin
    ? h(
        "label.share-pitch-skip",
        h("input", {
          type: "checkbox",
          checked: true,
          "data-test": "share-skip",
          onchange: (e: any) => {
            skip = e.target.checked;
            draw();
          },
        }),
        h("span", T.skip),
      )
    : null;
  const status = h("p.share-pitch-status", { role: "status" });
  const body = h(
    "div.card.share-pitch",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "share-pitch-title",
      "data-test": "share-pitch",
    },
    h(
      "div.share-pitch-head",
      h("h2.display", { id: "share-pitch-title" }, title),
      button(T.close, () => close(), "quiet small", {
        "data-test": "share-close",
      }),
    ),
    box,
    check,
    note,
    button(T.share, () => send(), "go wide", {
      "data-default": true,
      "data-test": "share-send",
    }),
    status,
  );
  const scrim = h("div.scrim.share-scrim", body);
  const quieted = [...root.children].filter((el) => !el.inert);
  let open = true;
  function close() {
    if (!open) return;
    open = false;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
    onClose?.();
  }
  async function send() {
    try {
      if (navigator.share) {
        await navigator.share({ text, url: url() });
        close();
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(message());
      status.textContent = T.copied;
    } catch {
      status.textContent = url();
    }
  }
  scrim.addEventListener("keydown", (e: any) => {
    if (!keyNamed("back", e)) return;
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e: any) => {
    if (e.target === scrim) close();
  });
  draw();
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() =>
    body.querySelector("[data-default]")?.focus({ preventScroll: true }),
  );
  return { el: scrim, close, message };
}
