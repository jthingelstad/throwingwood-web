import { seatLabel } from "./bot-words.ts";
// Pick a pitch, the game's first screen (Throwing Wood 3.0 polish; the Pitches, Filters,
// Kinds and States boards; Jamie, 2026-12-11). The page draws it with no script
// (src/site/landing.ts homeScreen): the title, NEW PITCH, the one field, the filters and
// the Backyard's row. This fills in the rest:
//
// - the Backyard row's picture and line from the kept lineup (prefs "solo"); it is the
//   first row under All only, and needs no signal;
// - the list, the api's ranked one (GET /api/pitches/list, src/net/pitch-list.ts), 20 a
//   page with SHOW 20 MORE, asked again every 30 seconds while the first page is on
//   screen, and once more when the tab comes back. The client never reorders it;
// - the filters (Yours, Following and Played on ask to sign in when signed out; Near me
//   asks for the device's place; By scene shows the nine tiles), and the field: a name
//   searches the filter that is on, a #tag goes to its page, a code or a pitch's link
//   joins it;
// - the states: Finding pitches…, Can't reach the pitches (Try again), No signal (the
//   field and filters dimmed), an empty filter with its line and, for Playing now and
//   Need players, the house pitch rows the api sends as `fallback`.
//
//   mountPickPitch(root, { base, carry, sceneName, saved, level, signedIn, onSignIn,
//                          openCard, go, fetch, locate, online })
//     -> { setSignedIn(bool), setHouse(names), setMode(id, line), refresh(),
//          stop() }
import { language } from "../game/language.ts";
import { phrase } from "../game/translate.ts";
import { keyNamed } from "../game/inputs.ts";
import { h, button } from "./dom.ts";
import { lockIcon } from "./pin.ts";
import { playedPicture } from "../modes/index.ts";
import { fillScenePicture, scenePicture } from "./scene-picture.ts";
import type { ApiAnswers } from "../net/api-answers.ts";
import { apiCall } from "../net/api.ts";
import { reads } from "../net/read-cache.ts";
import { locate as locateHere } from "../net/where.ts";
import { tagCode } from "../net/tags.ts";
import { seatNames, lineupOf } from "../game/backyard.ts";
import {
  FILTERS,
  FILTERS_SHOWN,
  appendRows,
  LIST_EVERY_MS,
  PICK_WORDS as W,
  SCENE_ORDER,
  SIGNED_IN_FILTERS,
  countWords,
  emptyWords,
  fieldIntent,
  listQuery,
  pitchPath,
  readList,
  rowAction,
  rowCard,
  rowLine,
  rowTitle,
  searchText,
  sameHouse,
} from "../net/pitch-list.ts";

const SEARCH_MS = 300;
const CHEVRON = () => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 12 20");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "20");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", "M2 2l8 8-8 8");
  p.setAttribute("fill", "none");
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "3");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.append(p);
  return svg;
};

// The Backyard's line: "Beach · you vs Club Bot", "Park · 2 v 2 with bots".
export function backyardLine(
  saved: Record<string, any>,
  sceneName: (...args: any[]) => any,
) {
  const lineup = lineupOf(saved ?? {});
  const scene = sceneName(saved?.scene ?? "day");
  const vs =
    lineup.A.length === 0 && lineup.B.length === 1
      ? W.youVs(seatLabel(seatNames(lineup).B[0]))
      : W.sidesWithBots(lineup.A.length + 1, lineup.B.length);
  return `${scene} · ${vs}`;
}

export function mountPickPitch(
  root: any,
  {
    base = null,
    carry = "",
    sceneName = (id) => id,
    saved = null,
    level = null,
    signedIn = null,
    onSignIn = null,
    openCard = null,
    go = (href) => globalThis.location.assign(href),
    fetch = globalThis.fetch,
    locate = locateHere,
    online = () => globalThis.navigator?.onLine !== false,
    everyMs = LIST_EVERY_MS,
    // the kept first pages (src/net/read-cache.ts); null keeps none
    cache = reads(),
    // false while its tab is not the one shown: nothing is asked until setShown(true)
    shown = true,
    // this page plays every mode, so the list has the pitches of all of them
    modes = false,
  }: {
    base?: any;
    carry?: string;
    sceneName?: (...args: any[]) => any;
    saved?: any;
    level?: any;
    signedIn?: any;
    onSignIn?: any;
    openCard?: any;
    go?: (...args: any[]) => any;
    fetch?: (...args: any[]) => any;
    locate?: (...args: any[]) => any;
    online?: (...args: any[]) => any;
    everyMs?: number;
    cache?: any;
    shown?: boolean;
    modes?: boolean;
  } = {},
) {
  const list = root.querySelector("[data-pick-list]");
  const backyard = root.querySelector("[data-backyard]");
  const status = root.querySelector("[data-pick-status]");
  const more = root.querySelector("[data-pick-more]");
  const form = root.querySelector("[data-pick-find]");
  const field = form?.querySelector("input");
  const filtersEl = root.querySelector("[data-pick-filters]");
  const scenesEl = root.querySelector("[data-pick-scenes]");
  const link = (path: any) =>
    carry ? `${path}${path.includes("?") ? "&" : "?"}${carry}` : path;

  // the Backyard row: its scene's picture and the lineup's line
  if (backyard) {
    const pic = backyard.querySelector("[data-backyard-pic]");
    if (pic) {
      pic.dataset.scene = saved?.scene ?? "day";
      fillScenePicture(pic);
    }
    const line = backyard.querySelector("[data-backyard-line]");
    if (line) line.textContent = backyardLine(saved, sceneName);
    for (const a of backyard.querySelectorAll("a[href]"))
      if (carry && !a.dataset.pitch) a.href = link(a.getAttribute("href"));
  }
  // It plays the mode picked on PLAY, as that tab does: Kubb with the lineup set there, a
  // mode against its bot
  let modeLine: string | null = null;
  function drawBackyard() {
    if (!backyard) return;
    const pic = backyard.querySelector("[data-backyard-pic]");
    const at = playedPicture({ variant: mode, scene: saved?.scene });
    if (pic && pic.dataset.scene !== at) {
      pic.dataset.scene = at;
      fillScenePicture(pic);
    }
    const line = backyard.querySelector("[data-backyard-line]");
    if (line) line.textContent = modeLine ?? backyardLine(saved, sceneName);
    const now = mode ? `&variant=${mode}` : "";
    for (const a of backyard.querySelectorAll("a[data-pitch]")) {
      const play = (q: string) =>
        q.replace(/&variant=\w+/, "").replace("solo=1", `solo=1${now}`);
      a.setAttribute("href", play(a.getAttribute("href")));
      // (public/js/start.js points the link again from this as it is pressed)
      a.dataset.pitch = play(a.dataset.pitch);
    }
  }

  // Signed in, the row has the way to play a friend there too: the player's own pitch
  // (API.md "Backyards"), which is this row and so not one of the list's as well
  let yard: string | null = null;
  const inviteEl = h(
    "a.pick-act",
    { "data-test": "pick-backyard-invite", hidden: true },
    W.invite,
  );
  backyard?.append(inviteEl);

  // the mode picked on PLAY: what a new pitch plays first, and whose games the foot opens
  let mode: string | null = null;
  const newHref = () => link(`/p/?make=1${mode ? `&variant=${mode}` : ""}`);

  let filter = "all";
  let scene: any = null;
  let q: string | undefined = "";
  let house: Record<string, any> = {};
  let you = signedIn; // null: not known yet
  let rows: any[] = [];
  let next: any = null;
  let total: any = null;
  let fallback: any[] = [];
  let asking = 0; // the newest ask's number: an older answer is dropped
  let state = "loading";
  let point: any = null;
  let timer: any = null;
  let searchTimer: any = null;
  let stopped = false;
  let owed = false; // an ask that waits for the list to be shown
  let heard = 0; // when the list last came
  let paged = false; // SHOW 20 MORE was pressed: the list is no longer asked again

  // ---- drawing ----

  // each scene's own picture (src/ui/scene-picture.ts), as everywhere else
  const pic = (id: string) => scenePicture(id ?? "day", { cls: "pick-pic" });
  const lineEl = (row: any) => {
    const parts = rowLine(row, { sceneName, filter });
    const out: any[] = [];
    parts.forEach((p, i) => {
      if (i) out.push(" · ");
      if (p?.pin) out.push(lockIcon(), W.pin);
      else out.push(p);
    });
    return h("span.pick-row-line", out);
  };
  const rowEl = (
    row: Record<string, any>,
    { fallbackRow = false }: { fallbackRow?: boolean } = {},
  ) => {
    const t = rowTitle(row, house);
    const act = rowAction(row);
    const href = link(pitchPath(row, { observe: act === "watch" }));
    const title = t.tag
      ? h("b.pick-row-name", h("span.tag", t.text))
      : h("b.pick-row-name", t.text);
    // a wide screen's card says more (rowCard); a phone's row hides both (game.css)
    const card = rowCard(row, { sceneName, filter });
    const facts = card.facts.length
      ? h(
          "span.pick-row-facts",
          { "data-test": "pick-row-facts" },
          card.facts.join(" · "),
        )
      : null;
    const badge = card.badge
      ? h(
          `span.pick-badge${card.badge.live ? ".pick-badge-live" : ""}`,
          { "data-test": "pick-row-badge" },
          card.badge.score
            ? [card.badge.words, h("b", card.badge.score)]
            : card.badge.words,
        )
      : null;
    // the row itself opens the pitch's card (its facts, follow, the owner's tools);
    // JOIN and WATCH are the action beside it. A house has no card (no pitch record):
    // its row goes in, as JOIN does
    const main =
      openCard && !row.house
        ? h(
            "button.pick-row-main",
            {
              type: "button",
              "data-test": "pick-row-open",
              onclick: () => openCard(row),
            },
            pic(playedPicture(row)),
            h("span.pick-row-text", title, lineEl(row), facts),
          )
        : h(
            "a.pick-row-main",
            { href, "data-test": "pick-row-open" },
            pic(playedPicture(row)),
            h("span.pick-row-text", title, lineEl(row), facts),
          );
    const action =
      act === "join" || act === "watch"
        ? h(
            "a.pick-act",
            {
              href,
              "data-test": `pick-row-${act}`,
              "aria-label": `${act === "join" ? W.join : W.watch}, ${t.text}`,
            },
            act === "join" ? W.join : W.watch,
          )
        : h(
            "button.pick-act.pick-chevron",
            {
              type: "button",
              "data-test": "pick-row-card",
              "aria-label": t.text,
              onclick: () => (openCard ? openCard(row) : go(href)),
            },
            CHEVRON(),
          );
    return h(
      "li.pick-row",
      {
        "data-test": fallbackRow ? "pick-fallback-row" : "pick-row",
        "data-code": row.code,
        "data-why": row.why,
      },
      main,
      badge,
      action,
    );
  };

  const statusEl = (
    {
      title,
      text = null,
      actions = [],
    }: { title?: any; text?: any; actions?: any[] },
    test: string,
  ) =>
    h(
      "div.pick-state",
      { "data-test": test },
      h("p.pick-state-title", title),
      text ? h("p.pick-state-text", text) : null,
      actions.length ? h("div.pick-state-acts", actions) : null,
    );

  const tryAgain = (go = false) =>
    button(W.tryAgain, () => retry(), go ? "" : "quiet", {
      "data-test": "pick-try-again",
    });

  const draw = () => {
    const searching = !!q;
    if (backyard) backyard.hidden = filter !== "all" || searching;
    for (const el of list.querySelectorAll("li:not([data-backyard])"))
      el.remove();
    status.replaceChildren();
    root.classList.toggle("pick-offline", state === "offline");
    more.hidden = true;
    if (state === "loading") {
      status.append(
        h("p.pick-loading", { "data-test": "pick-loading" }, W.loading),
      );
      return;
    }
    if (state === "offline") {
      status.append(
        statusEl(
          { title: W.offline, text: W.offlineMore, actions: [tryAgain(true)] },
          "pick-offline",
        ),
      );
      return;
    }
    if (state === "failed") {
      status.append(
        statusEl(
          { title: W.failed, text: W.failedMore, actions: [tryAgain(false)] },
          "pick-failed",
        ),
      );
      return;
    }
    if (state === "near-ask") {
      status.append(
        statusEl(
          { title: W.nearAsk, text: W.nearAskMore, actions: [tryAgain(false)] },
          "pick-near-ask",
        ),
      );
      return;
    }
    if (state === "bad-tag") {
      status.append(statusEl({ title: W.badTag }, "pick-bad-tag"));
      return;
    }
    if (state === "no-code") {
      status.append(statusEl({ title: W.noCode }, "pick-no-code"));
      return;
    }
    if (state === "signed-out") {
      const e = emptyWords(filter, { signedIn: false });
      status.append(
        statusEl(
          {
            title: e.title,
            actions: [
              button(W.signIn, () => onSignIn?.(), "", {
                "data-test": "pick-sign-in",
              }),
            ],
          },
          "pick-signed-out",
        ),
      );
      return;
    }
    if (filter === "scene" && !scene) return;
    for (const r of rows)
      if (r.code !== yard || !backyard || backyard.hidden)
        list.append(rowEl(r));
    if (!rows.length) {
      const e = emptyWords(filter, { q, scene, sceneName });
      // the line says why first, then the house pitch rows the api sends to fill it
      list.append(
        h(
          "li.pick-state-row",
          statusEl(
            {
              title: e.title,
              text: e.text,
              actions: e.make
                ? [
                    h(
                      "a.btn",
                      {
                        href: newHref(),
                        "data-test": "pick-empty-new",
                      },
                      W.newPitch,
                    ),
                  ]
                : e.code
                  ? [
                      button(W.join, () => openTyped(e.code!), "go", {
                        "data-test": "pick-code-join",
                      }),
                    ]
                  : [],
            },
            "pick-empty",
          ),
        ),
      );
      for (const r of fallback) list.append(rowEl(r, { fallbackRow: true }));
      return;
    }
    if (next) {
      more.hidden = false;
      return;
    }
    const count = countWords(filter, total ?? rows.length, { q });
    if (count)
      status.append(h("p.pick-count", { "data-test": "pick-count" }, count));
  };

  // ---- asking ----

  const schedule = () => {
    clearTimeout(timer);
    timer = null;
    if (stopped || !shown || !everyMs) return;
    timer = setTimeout(() => {
      // only the first page, only while it is seen
      if (globalThis.document?.hidden || paged) return schedule();
      ask({ quiet: true });
    }, everyMs);
  };

  async function ask({
    quiet = false,
    cursor = null,
  }: { quiet?: boolean; cursor?: any } = {}) {
    const n = ++asking;
    clearTimeout(timer);
    if (!shown) {
      owed = true;
      return;
    }
    owed = false;
    if (!cursor) paged = false;
    if (!online()) {
      state = "offline";
      rows = [];
      draw();
      return;
    }
    if (SIGNED_IN_FILTERS.includes(filter) && you === false) {
      state = "signed-out";
      draw();
      return;
    }
    if (filter === "scene" && !scene) {
      state = "ready";
      rows = [];
      draw();
      return;
    }
    if (!base) {
      state = "failed";
      draw();
      return;
    }
    const query = listQuery({
      filter,
      q,
      scene,
      level,
      point,
      cursor,
      modes,
    });
    // a filter's first page as it was last heard, shown at once and asked for again
    // behind it (no search and no place: those are asked each time)
    const key =
      cache && !cursor && !query.q && !query.lat
        ? `pitches/list?${new URLSearchParams(query)}`
        : null;
    const had = key ? cache.peek(key) : undefined;
    if (had && !quiet) {
      show(had, null);
      quiet = true;
    }
    if (!quiet && !cursor) {
      state = "loading";
      draw();
    }
    let answer: ApiAnswers["GET /pitches/list"];
    try {
      answer = await apiCall<ApiAnswers["GET /pitches/list"]>({
        base,
        call: "pitches/list",
        query,
        credentials: "same-origin",
        fetch,
      });
    } catch (err) {
      if (n !== asking) return;
      if (err?.code === "signed-out" || err?.status === 401) {
        you = false;
        state = "signed-out";
      } else if (err?.code === "bad-place") state = "near-ask";
      else if (!online()) state = "offline";
      else if (!quiet || state !== "ready") state = "failed";
      draw();
      if (state === "ready") schedule();
      return;
    }
    if (n !== asking) return;
    heard = Date.now();
    if (key) cache.put(key, answer);
    show(answer, cursor);
    if (!cursor) schedule();
  }

  // A typed code opens its pitch. One that names none says so here: at /p/ the pitch server
  // opens any unused code, and a slip of the thumb would be a new pitch of your own with
  // no friend on it. An api that does not answer leaves it to that page.
  async function openTyped(code: string) {
    const n = asking;
    const ask = <K extends keyof ApiAnswers>(call: string, query: any) =>
      apiCall<ApiAnswers[K]>({
        base,
        call,
        query,
        credentials: "same-origin",
        fetch,
      });
    let known = true;
    if (base && online())
      try {
        await ask<"GET /pitch/{code}">(`pitch/${code}`, { variant: "any" });
      } catch (err) {
        // a house has no record, nor has a pitch from before 3.0, which its link opens
        if (err?.status === 404)
          known = await ask<"GET /pitches/list">("pitches/list", {
            filter: "house",
          }).then(
            (a) =>
              readList(a).pitches.some((p: any) => sameHouse(p?.code, code)),
            () => true,
          );
      }
    if (n !== asking) return;
    if (known) return go(link(`/p/${code}`));
    state = "no-code";
    draw();
  }

  function show(answer: Record<string, any> | null, cursor: any) {
    const a = readList(answer);
    rows = appendRows(cursor ? rows : [], a.pitches);
    next = a.next;
    total = a.total;
    fallback = a.fallback;
    state = "ready";
    draw();
  }

  // ---- the controls ----

  // MORE (web 3.1.3): the filters past the segmented bar in a centered card; it reads
  // the one picked from there, and is pressed while one is
  const moreBtn = filtersEl?.querySelector("[data-pick-more-open]");
  const moreCard = filtersEl?.querySelector("[data-pick-more-card]");
  let moreWord = phrase("More");
  const shownFilters = new Set(
    FILTERS.slice(0, FILTERS_SHOWN).map(([id]) => id),
  );
  const moreKey = (e: any) => {
    if (!keyNamed("back", e)) return;
    e.stopPropagation?.();
    showMore(false);
  };
  function showMore(on: boolean) {
    if (!moreCard) return;
    moreCard.hidden = !on;
    moreBtn?.setAttribute("aria-expanded", String(on));
    if (on) {
      globalThis.document?.addEventListener?.("keydown", moreKey, true);
      moreCard
        .querySelector('[aria-pressed="true"], [data-filter]')
        ?.focus?.({ preventScroll: true });
    } else {
      globalThis.document?.removeEventListener?.("keydown", moreKey, true);
      if (moreCard.contains?.(globalThis.document?.activeElement))
        moreBtn?.focus?.({ preventScroll: true });
    }
  }
  moreCard?.addEventListener("pointerdown", (e: any) => {
    if (e.target === moreCard) showMore(false);
  });
  moreCard
    ?.querySelector("[data-pick-more-close]")
    ?.addEventListener("click", () => showMore(false));
  moreBtn?.addEventListener("click", () => showMore(moreCard?.hidden ?? false));

  const pressFilter = (id: string) => {
    filter = id;
    for (const b of filtersEl.querySelectorAll("[data-filter]"))
      b.setAttribute("aria-pressed", String(b.dataset.filter === id));
    if (moreBtn) {
      const extra = !shownFilters.has(id);
      moreBtn.setAttribute("aria-pressed", String(extra));
      moreBtn.textContent = extra
        ? (FILTERS.find(([f]) => f === id)?.[1] ?? moreWord)
        : moreWord;
    }
    if (scenesEl) scenesEl.hidden = id !== "scene";
    if (id !== "near") point = null;
  };
  // Near me asks for the device's place each time it is pressed or tried again
  // (a player may have allowed it since)
  async function askNear() {
    state = "loading";
    draw();
    try {
      point = await locate();
    } catch {
      point = null; // the api may still have the player's card's place
    }
    if (filter === "near") ask();
  }
  function retry() {
    if (filter === "near" && !point) return askNear();
    return ask();
  }
  filtersEl?.addEventListener("click", (e: any) => {
    const b = e.target.closest("[data-filter]");
    if (b && moreCard?.contains?.(b)) showMore(false);
    if (!b || b.dataset.filter === filter) return;
    pressFilter(b.dataset.filter);
    if (filter === "near") askNear();
    else ask();
  });

  // By scene: the nine as tiles, one press picks
  if (scenesEl) {
    scenesEl.replaceChildren(
      ...SCENE_ORDER.map((id) =>
        h(
          "button.pick-scene",
          {
            type: "button",
            "data-scene": id,
            "aria-pressed": "false",
            "data-test": `pick-scene-${id}`,
            onclick: () => {
              scene = id;
              for (const b of scenesEl.querySelectorAll("[data-scene]"))
                b.setAttribute("aria-pressed", String(b.dataset.scene === id));
              ask();
            },
          },
          pic(id),
          h("span.pick-scene-name", sceneName(id)),
        ),
      ),
    );
  }

  more?.addEventListener("click", () => {
    if (!next) return;
    paged = true;
    more.disabled = true;
    ask({ cursor: next }).finally(() => (more.disabled = false));
  });

  field?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const text = searchText(field.value);
      if (text === q) return;
      q = text;
      ask();
    }, SEARCH_MS);
  });
  form?.addEventListener("submit", (e: any) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    const typed = field.value;
    const text = searchText(typed);
    const intent = fieldIntent(typed, {
      rows: text && text === q && state === "ready" ? rows : null,
    });
    if (intent.kind === "tag") return go(link(`/t/${tagCode(intent.tag)}`));
    if (intent.kind === "bad-tag") {
      state = "bad-tag";
      draw();
      return;
    }
    if (intent.kind === "code") {
      // a word that could be either: search first (unless this text's search has
      // already answered), and join only if no pitch has it
      if (text && (text !== q || state !== "ready")) {
        q = text;
        return ask().then(() => {
          if (q !== text || field.value !== typed) return;
          // joins only once a search answered with no pitch of that name (or the
          // filter on asks to sign in, so nothing was searched); a failed search stays,
          // with its TRY AGAIN
          if (state !== "ready" && state !== "signed-out") return;
          const found = state === "ready" ? rows : [];
          if (fieldIntent(typed, { rows: found }).kind === "code")
            return openTyped(intent.code!);
        });
      }
      // a pasted link says it all, a watch link's and a game's too
      return text ? openTyped(intent.code!) : go(link(`/p/${intent.code}`));
    }
    if (intent.q !== q) {
      q = intent.q;
      ask();
    }
  });

  const onVisible = () => {
    if (!globalThis.document?.hidden && !paged) ask({ quiet: true });
  };
  globalThis.document?.addEventListener?.("visibilitychange", onVisible);
  const onOnline = () => ask();
  globalThis.addEventListener?.("online", onOnline);
  globalThis.addEventListener?.("offline", onOnline);

  // The no-script launcher ships in English. Only bind the known controls,
  // never card names, search input, or lists filled by the server.
  function captions() {
    const put = (sel: string, text: string | null | undefined) => {
      const el = root.querySelector(sel);
      if (el) el.textContent = phrase(text);
    };
    put(".pick-title", "Pitches");
    put(".pick-new", "New pitch");
    put("#pick-more-title", "More filters");
    put("[data-backyard] .pick-row-name", "Backyard");
    put("[data-test=pick-backyard-play]", "Play");
    put("[data-test=pick-backyard-invite]", "Invite");
    put("[data-pick-more]", "Show 20 more");
    put("[data-test=home-games]", "Your games");
    put("[data-install-button]", "Install");
    put(
      "[data-install-ios]",
      "To install the game, tap Share, then Add to Home Screen.",
    );
    put("#games-title", "Your games");
    put("[data-test=games-back]", "Back");
    field?.setAttribute("placeholder", phrase("Name, code or #tag"));
    field?.setAttribute("aria-label", phrase("Name, code or #tag"));
    filtersEl?.setAttribute("aria-label", phrase("Filters"));
    moreCard
      ?.querySelector("[data-pick-more-close]")
      ?.setAttribute("aria-label", phrase("Close"));
    for (const [id, label] of FILTERS) {
      const b = filtersEl?.querySelector(`[data-filter="${id}"]`);
      if (b) b.textContent = label;
    }
    drawBackyard();
    moreWord = phrase("More");
    if (moreBtn)
      moreBtn.textContent = shownFilters.has(filter)
        ? moreWord
        : (FILTERS.find(([f]) => f === filter)?.[1] ?? moreWord);
  }
  captions();
  let spoken = language.code;
  const unlisten = language.subscribe(() => {
    if (language.code === spoken) return;
    spoken = language.code;
    captions();
    draw();
  });
  ask();

  return {
    setSignedIn(v: boolean) {
      const was = you;
      you = !!v;
      // a sign-in here (or out) asks again: the list is ranked for the player
      if (was !== null && was !== you) ask();
      else if (state === "signed-out" && you) ask();
    },
    setHouse(names: Record<string, any>) {
      house = names ?? {};
      if (state === "ready") draw();
    },
    setBackyard(code: string | null) {
      if (code === yard) return;
      yard = code;
      inviteEl.hidden = !yard;
      if (yard) inviteEl.setAttribute("href", link(`/p/${yard}`));
      if (state === "ready") draw();
    },
    // the Pitches tab shows, or another does: the list is asked for when it first shows,
    // and again when it is older than its half minute
    setShown(on: boolean) {
      if (on === shown) return;
      shown = on;
      clearTimeout(timer);
      if (!on) return;
      if (owed) void ask({ quiet: state === "ready" });
      else if (paged) return;
      else if (Date.now() - heard >= everyMs) void ask({ quiet: true });
      else schedule();
    },
    // line: what the Backyard's row says of the mode ("Ballpark · you vs Club Bot")
    setMode(id: string | null, line: string | null = null) {
      if (id === mode && line === modeLine) return;
      mode = id;
      modeLine = line;
      drawBackyard();
      root
        .querySelector("[data-test=pick-new]")
        ?.setAttribute("href", newHref());
      root
        .querySelector("[data-test=home-games]")
        ?.setAttribute("href", mode ? "#mode-games" : "#games");
      if (state === "ready") draw();
    },
    refresh: () => ask(),
    filters: () => FILTERS,
    stop() {
      stopped = true;
      unlisten();
      clearTimeout(timer);
      clearTimeout(searchTimer);
      globalThis.document?.removeEventListener?.("visibilitychange", onVisible);
      globalThis.removeEventListener?.("online", onOnline);
      globalThis.removeEventListener?.("offline", onOnline);
    },
  };
}
