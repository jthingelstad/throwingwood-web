// The gift card (web 3.2; the gift screen canvas's Main, EmoteGift and Several boards):
// the gifts of chips and emotes Throwing Wood gave a signed-in player since they last
// looked (backend/api/API.md "Gifts", src/net/news.ts), shown once over the home when
// the page loads, never during a match. A paper card over the page dimmed with ink; a
// wood band in label type ("A gift from Throwing Wood", or "Gifts" for several); then
//
//   chips      the chip on a baton disc, the gift's title, "+1,000 chips", its message,
//              the balance, LATER and OPEN THE SHOP
//   an emote   the emote in a baton frame, played once without its sound (its still with
//              reduced motion), the gift's title ("A new emote" without one), its name
//              and tier, the message, LATER and SEE IT IN THE LOCKER
//   several    "While you were away", a row each (art, amount or name, or both, the message),
//              the balance, LATER and OPEN THE SHOP
//
// The go button is the card's one marigold; LATER is quiet. Either button, and Escape
// (LATER), closes the card; the caller marks every gift shown as seen. Focus moves into
// the card and goes back where it was afterwards; Tab stays inside it.
//
//   giftView(gifts, cat, { shop, locker })  what the card shows (pure). A gift whose
//              emote cannot be shown (no catalog yet, or one that does not know it and no
//              chips to show in its place) is held back: not on the card, not in `ids`, so
//              never marked seen before the player saw it. null when none is left
//   const g = openGiftCard(host, { gifts, balance, cat, shop, locker, onChoose })
//     gifts      src/net/news.ts giftsOf(answer), at least one
//     balance    the chips after them, or null
//     cat        the emote catalog (src/net/emotes.ts readCatalog), or null
//     shop       the Shop can open (the Locker tab is there)
//     locker     the Locker can open on the emote (emotes are on)
//     onChoose   ("later" | "shop" | "locker" | "ok", view) once, as it closes
//   -> { el, view, close() }
//
//   await whenQuiet(ok, { stop })  true once nothing else is over the page (the
//                            opening gone, no other dialog showing) and ok() says yes;
//                            false once stop() does
import { phrase, sentence, wordTable } from "../../game/translate.ts";
import { keyNamed } from "../../game/inputs.ts";
import { render } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { chipArt } from "../chip-art.ts";
import { EMOTES_TEXT, emotePreview } from "../emotes.ts";
import { chipsWords } from "./bars.tsx";

export const GIFT_TEXT = wordTable({
  band: "A gift from Throwing Wood",
  bandMany: "Gifts from Throwing Wood",
  chips: (n: number) =>
    n === 1 ? phrase("+1 chip") : sentence`+${chipsWords(n)} chips`,
  newEmote: "A new emote",
  several: "While you were away",
  yourChips: "Your chips",
  later: "LATER",
  shop: "OPEN THE SHOP",
  locker: "SEE IT IN THE LOCKER",
  ok: "GOT IT",
  tier: (e: any) =>
    e?.flag
      ? phrase("Flag")
      : e?.tier
        ? (EMOTES_TEXT.tiers[e.tier] ?? null)
        : null,
});
const T = GIFT_TEXT;

// What the card shows: one gift with an emote the catalog knows is the emote card,
// one gift otherwise the chips card, more the list. The go button opens the Shop, or
// for the emote card the Locker on that emote's own card; GOT IT where neither can be
// done. (Not ADD TO FAVORITES: every player starts with the free eight as the
// favorites, the most there can be, so for nearly everyone it starred nothing.)
export function giftView(
  gifts: any,
  cat: Record<string, any>,
  { shop = true, locker = true }: { shop?: boolean; locker?: boolean } = {},
) {
  const showable = (g: Record<string, any>) =>
    !g.emote || cat?.byId?.has(g.emote) || (!!cat && g.chips > 0);
  const items = (gifts ?? [])
    .filter(showable)
    .map((g: Record<string, any>) => ({
      id: g.id,
      chips: Number.isSafeInteger(g.chips) && g.chips > 0 ? g.chips : 0,
      emote: (g.emote && cat?.byId?.get(g.emote)) || null,
      title: typeof g.title === "string" ? g.title : "",
      message: typeof g.message === "string" ? g.message : "",
    }));
  if (!items.length) return null;
  const one = items.length === 1 ? items[0] : null;
  const kind = !one ? "several" : one.emote ? "emote" : "chips";
  const go =
    kind === "emote" ? (locker ? "locker" : "ok") : shop ? "shop" : "ok";
  return {
    kind,
    items,
    ids: items.map((i: Record<string, any>) => i.id),
    go,
    // the balance shows wherever chips came
    chips: items.some((i: Record<string, any>) => i.chips > 0),
  };
}

function Still({ e, w, h }: { e?: any; w?: any; h?: any }) {
  return (
    <img
      class="lk-gift-still"
      src={e.still}
      alt=""
      width={w}
      height={h}
      decoding="async"
      draggable={false}
    />
  );
}

// The one emote, played once as the card opens (src/ui/emotes.ts emotePreview, with no
// sound: nobody asked for one), its still before and after
function Played({ e }: { e?: any }) {
  const [anim, setAnim] = useState<any>(null);
  const started = useRef<any>(null);
  useLayoutEffect(() => {
    const preview = emotePreview();
    preview.play(e, (url, go) => {
      started.current = go ?? null;
      setAnim(url);
    });
    return () => preview.stop();
  }, [e.id]);
  return anim ? (
    <img
      class="lk-gift-still"
      data-test="gift-playing"
      src={anim}
      alt=""
      width={246}
      height={186}
      draggable={false}
      onLoad={() => started.current?.()}
    />
  ) : (
    <Still e={e} w={246} h={186} />
  );
}

function Chip({ px }: { px?: any }) {
  return (
    <img
      class="lk-gift-chip"
      {...chipArt(px)}
      decoding="async"
      draggable={false}
    />
  );
}

function Balance({ balance }: { balance?: any }) {
  if (!Number.isFinite(balance)) return null;
  return (
    <div class="lk-gift-balance" data-test="gift-balance">
      <span class="lk-gift-label">{T.yourChips}</span>
      <span class="lk-gift-count">{chipsWords(balance)}</span>
    </div>
  );
}

function Body({ view, balance }: { view?: any; balance?: any }) {
  if (view.kind === "several")
    return (
      <>
        <h1 id="gift-title" class="lk-gift-title">
          {T.several}
        </h1>
        <ul class="lk-gift-list" data-test="gift-list">
          {view.items.map((i: Record<string, any>) => (
            <li class="lk-gift-row" key={i.id} data-gift={i.id}>
              <span
                class={`lk-gift-thumb${i.emote ? " lk-gift-thumb-emote" : ""}`}
                aria-hidden="true"
              >
                {i.emote ? (
                  <Still e={i.emote} w={54} h={41} />
                ) : (
                  <Chip px={36} />
                )}
              </span>
              <span class="lk-gift-row-words">
                <span class="lk-gift-row-what">
                  {i.emote ? phrase(i.emote.name) : T.chips(i.chips)}
                </span>
                {i.emote && i.chips ? (
                  <span class="lk-gift-plus-sm">{T.chips(i.chips)}</span>
                ) : null}
                <span class="lk-gift-row-note">
                  {[i.title, i.message].filter(Boolean).join(". ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
        {view.chips ? <Balance balance={balance} /> : null}
      </>
    );
  const g = view.items[0];
  if (view.kind === "emote") {
    const tier = T.tier(g.emote);
    return (
      <>
        <div class="lk-gift-frame" aria-hidden="true">
          <Played e={g.emote} />
        </div>
        <h1 id="gift-title" class="lk-gift-title">
          {g.title || T.newEmote}
        </h1>
        <p class="lk-gift-name">
          <span data-test="gift-emote">{phrase(g.emote.name)}</span>
          {tier ? <span class="lk-gift-tier">{tier}</span> : null}
        </p>
        {g.chips ? <p class="lk-gift-plus-sm">{T.chips(g.chips)}</p> : null}
        {g.message ? (
          <p id="gift-message" class="lk-gift-message">
            {g.message}
          </p>
        ) : null}
        {view.chips ? <Balance balance={balance} /> : null}
      </>
    );
  }
  return (
    <>
      <span class="lk-gift-disc" aria-hidden="true">
        <Chip px={72} />
      </span>
      {g.title ? (
        <h1 id="gift-title" class="lk-gift-title">
          {g.title}
        </h1>
      ) : null}
      <p class="lk-gift-plus" data-test="gift-chips">
        {T.chips(g.chips)}
      </p>
      {g.message ? (
        <p id="gift-message" class="lk-gift-message">
          {g.message}
        </p>
      ) : null}
      <Balance balance={balance} />
    </>
  );
}

export function GiftCard({
  view,
  balance = null,
  onChoose,
}: {
  view?: any;
  balance?: any;
  onChoose?: any;
}) {
  const card = useRef<any>(null);
  // the go button has focus the moment the card is drawn
  useLayoutEffect(() => {
    card.current?.querySelector?.(".lk-gift-go")?.focus?.();
  }, []);
  const single = view.items.length === 1;
  const labelled =
    view.kind === "chips" && !view.items[0].title
      ? { "aria-label": T.band }
      : { "aria-labelledby": "gift-title" };
  return (
    <div
      class="lk-scrim lk-gift-scrim"
      data-test="gift-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onChoose("later");
      }}
    >
      <div
        ref={card}
        class={`lk-gift lk-gift-${view.kind}`}
        role="dialog"
        aria-modal="true"
        {...labelled}
        aria-describedby={
          single && view.items[0].message ? "gift-message" : undefined
        }
        data-test="gift-card"
        data-kind={view.kind}
      >
        <p class="lk-gift-band">{single ? T.band : T.bandMany}</p>
        <div class="lk-gift-body">
          <Body view={view} balance={balance} />
          <div class="lk-gift-actions">
            <button
              class="lk-gift-later"
              type="button"
              data-test="gift-later"
              onClick={() => onChoose("later")}
            >
              {T.later}
            </button>
            <button
              class="lk-big lk-big-go lk-big-md lk-gift-go"
              type="button"
              data-test="gift-go"
              data-go={view.go}
              onClick={() => onChoose(view.go)}
            >
              {T[view.go]}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function openGiftCard(
  host: any,
  {
    gifts,
    balance = null,
    cat = null,
    shop = true,
    locker = true,
    onChoose = null,
  }: {
    gifts?: any;
    balance?: any;
    cat?: any;
    shop?: boolean;
    locker?: boolean;
    onChoose?: any;
  },
) {
  const view = giftView(gifts, cat, { shop, locker });
  if (!view || !host) return null;
  const doc = globalThis.document;
  const back = doc?.activeElement ?? null;
  const el = doc.createElement("div");
  el.className = "lk-gift-host";
  host.append(el);
  let done = false;
  const keys = (e: any) => {
    if (keyNamed("back", e)) {
      e.stopPropagation?.();
      e.preventDefault?.();
      choose("later");
      return;
    }
    if (!keyNamed("focus", e)) return;
    // Tab and Shift-Tab go round the card's two buttons
    const stops = [...(el.querySelectorAll?.("button") ?? [])];
    if (!stops.length) return;
    const at = stops.indexOf(doc.activeElement as any);
    const next = e.shiftKey
      ? at <= 0
        ? stops.length - 1
        : at - 1
      : at === -1 || at === stops.length - 1
        ? 0
        : at + 1;
    e.preventDefault?.();
    stops[next].focus?.();
  };
  function close() {
    if (done) return;
    done = true;
    doc?.removeEventListener?.("keydown", keys, true);
    render(null, el);
    el.remove();
    // focus goes back where it was, when that is still on the page
    if (back?.isConnected && back !== doc.body) (back as HTMLElement).focus?.();
  }
  function choose(why: string) {
    if (done) return;
    close();
    onChoose?.(why, view);
  }
  doc?.addEventListener?.("keydown", keys, true);
  render(<GiftCard view={view} balance={balance} onChoose={choose} />, el);
  return { el, view, close };
}

// Nothing else over the page: the opening (public/js/opening.js) has gone, no other
// dialog shows, the page is in view, and ok() agrees; asked again every `every` ms.
// Resolves true then, or false as soon as stop() says the card is no longer wanted.
export function whenQuiet(
  ok: (...args: any[]) => any = () => true,
  {
    stop = () => false,
    every = 400,
    doc = globalThis.document,
  }: { stop?: (...args: any[]) => any; every?: number; doc?: any } = {},
) {
  const shows = (el: Record<string, any>) =>
    (el.getClientRects?.().length ?? 1) > 0;
  const quiet = () =>
    !doc?.querySelector?.("dialog.opening") &&
    ![
      ...(doc?.querySelectorAll?.('[aria-modal="true"], .mode-how') ?? []),
    ].some(shows) &&
    doc?.visibilityState !== "hidden" &&
    ok();
  return new Promise((resolve) => {
    const look = () => {
      if (stop()) return resolve(false);
      if (quiet()) return resolve(true);
      setTimeout(look, every);
    };
    look();
  });
}
