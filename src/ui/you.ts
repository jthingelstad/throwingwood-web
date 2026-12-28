// You, other players and your pitches (Throwing Wood 3.0 polish, 2026-12-11: the
// canvas's Profile, Player, YourPitches, Confirms and Identity boards). One look for a
// player and a pitch wherever they show: a face, a name and a tag; a pitch's flat scene
// picture, its name (else its tag) and one line that starts with the scene's name. A tap
// on a face or a name opens the player; a tap on a pitch row opens the pitch's card.
//
//   profileTop({ kicker, name, king, line, tag, edit, share, withYou })
//                        the top of a profile: "What players see" with EDIT on your
//                        own, the face, the name, "Snow king · Bemidji, MN", the tag
//                        chip with COPY and, on your own, SHARE (your /t/ link)
//   badgeShelf({ model, own, onAll, onBadge })
//                        the newest earned badges in a row that scrolls sideways, then
//                        an ALL tile; "No badges yet." when there are none
//   pitchRow(p, { line, open })   one pitch: picture, name or tag chip, line, chevron
//   personRow(r, { line, open, note })  one player: face, name, line, chevron
//   openPlayer(root, { tag, api, ... })  another player's profile, from their tag
//   openYourPitches(root, { list, open })  Made by you, Played on, Following
//   confirmSheet(root, { title, lines, act, onAct })  asking first (the Confirms
//                        board): CANCEL the quiet word at the left, the act a plain
//                        button, never marigold
//   youSheet(root, { kicker, close, head, body, foot, test })  the sheet they share:
//                        a fixed head, a body that scrolls, a fixed foot
//
// The words are YOU_TEXT; the iPhone and the TV mirror them (docs/MULTIPLAYER.md "What
// the iPhone app mirrors").
import { localeFor, phrase, sentence, wordTable } from "../game/translate.ts";
import { keyNamed } from "../game/inputs.ts";
import { slide } from "./push.ts";
import { h, button, clear } from "./dom.ts";
import { hasMode, playedName, playedPicture } from "../modes/index.ts";
import { scenePicture } from "./scene-picture.ts";
import { avatarImg, avatarName, faceImg } from "./art.ts";
import { tagLine } from "./tag-line.ts";
import { badgesModel, coin, levelWord, openBadges } from "./badges-board.ts";
import { SCENE_INFO } from "./scene-tiles.ts";
import { sceneName } from "../render/scenes.ts";
import { LEVEL_NAMES } from "../net/badges.ts";
import { badgeList as servedBadges, loadBadgeList } from "../net/badge-list.ts";
import { readTag, tagCode } from "../net/tags.ts";
import { openPitchCard } from "./pitch-card.ts";
import { emotesOn } from "../net/emotes.ts";
import { mostUsedSection } from "./emotes.ts";

export const YOU_TEXT = wordTable({
  whatPlayersSee: "What players see",
  player: "Player",
  edit: "EDIT",
  share: "SHARE",
  shared: "LINK COPIED",
  done: "DONE",
  back: "BACK",
  cancel: "CANCEL",
  badges: "Badges",
  // your own: "8 of 27 · newest first"; another player's: "12 · newest first"
  badgesOwn: (n: number, of: number) => sentence`${n} of ${of} · newest first`,
  badgesTheirs: (n: number) => sentence`${n} · newest first`,
  all: "ALL",
  noBadgesOwn: "No badges yet. Win a game to earn your first one.",
  noBadgesTheirs: "No badges yet. Every game counts toward one.",
  pitches: "Pitches",
  playsOn: "Plays on",
  pitchCount: (n: number) =>
    n === 1 ? phrase("1 pitch") : sentence`${n} pitches`,
  seeAll: (n: number) => sentence`SEE ALL ${n}`,
  noPitchesOwn: "No pitches yet. Pitches you make and play on show here.",
  noPitchesTheirs: "No pitches yet.",
  withYou: (n: number) =>
    n === 1 ? phrase("1 game with you") : sentence`${n} games with you`,
  games: (n: number) => (n === 1 ? phrase("1 game") : sentence`${n} games`),
  madeIt: "made it",
  youPlayHere: "you play here too",
  following: "following",
  lastGame: (when: string) => sentence`last game ${when}`,
  noGames: "no games yet",
  loading: "Loading...",
  failed: "Couldn't load this player. Check the connection and try again.",
  gone: "Nobody has that tag.",
  tryAgain: "TRY AGAIN",
  guest: "Guest · no profile yet",
  // Your pitches, the full list
  yourTitle: "Your pitches",
  yourLead: (n: number) =>
    n === 1
      ? phrase("1 pitch. The ones you made come first.")
      : sentence`${n} pitches. The ones you made come first.`,
  madeByYou: "Made by you",
  playedOn: "Played on",
  followingGroup: "Following",
  showMore: (n: number) => sentence`SHOW ${n} MORE`,
  youPlayedCap: (n: number) => sentence`You played ${n}`,
  lastGameCap: (when: string) => sentence`Last game ${when}`,
  noGamesCap: "No games yet",
  fadesIn: (d: number) =>
    d <= 1 ? phrase("Fades in 1 day") : sentence`Fades in ${d} days`,
  withoutGame: "without a game",
  faded: "Faded",
  pin: "PIN",
});
const T = YOU_TEXT;

// Rows a group of Your pitches shows before SHOW n MORE
export const GROUP_SHOWS = 10;
// The newest badges on a profile's shelf
export const SHELF_SHOWS = 8;
// Rows on a profile before SEE ALL
export const PROFILE_PITCHES = 3;
// A made pitch says when it fades once it is this close (days)
export const FADES_SOON_DAYS = 14;

const DAY = 86400000;

// When something was, in a few words: "today", "yesterday", "Tuesday" within the week,
// "last week", else "in October" (and the year when it was not this one).
export function agoWords(at: number, now = Date.now()) {
  const t = typeof at === "number" ? at : Number(at);
  if (!Number.isFinite(t) || t <= 0) return "";
  const start = (x: number) => {
    const d = new Date(x);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((start(now) - start(t)) / DAY);
  const d = new Date(t);
  if (days <= 0) return phrase("today");
  if (days === 1) return phrase("yesterday");
  if (days < 7)
    return d.toLocaleDateString(localeFor("en-US"), { weekday: "long" });
  if (days < 14) return phrase("last week");
  const month = d.toLocaleDateString(localeFor("en-US"), { month: "long" });
  return d.getFullYear() === new Date(now).getFullYear()
    ? sentence`in ${month}`
    : sentence`in ${month} ${d.getFullYear()}`;
}

// The scene's name, or null for one the game does not know
export const sceneWord = (id: string) =>
  id && Object.hasOwn(SCENE_INFO, id) ? sceneName(id) : null;

// The engine's scene names without the engine, for avatar names ("Snow king")
export const SCENE_NAMES = Object.keys(SCENE_INFO).map((id) => [
  id,
  sceneName(id),
]);

// A city as a profile line says it: "Duluth, Minnesota" (the card's name and region)
export const cityWords = (city: Record<string, any>) =>
  city && typeof city === "object"
    ? [city.name, city.region]
        .filter((p) => typeof p === "string" && p)
        .join(", ")
    : "";

// "Camping king · Duluth, Minnesota": the avatar's name and the city when it is set
export function kingLine(
  king: string,
  city: any,
  sceneNames: any = SCENE_NAMES,
) {
  return [avatarName(king, sceneNames), cityWords(city)]
    .filter(Boolean)
    .join(" · ");
}

// A pitch's picture: of what is played there, as the Pick a pitch list shows it
// (src/ui/scene-picture.ts)
export function pitchPic(p: Record<string, any> | null) {
  const id = playedPicture(p);
  return scenePicture(hasMode(id) || sceneWord(id) ? id : "day", {
    cls: "pick-pic you-pic",
  });
}
// What is played there, for its line: the mode's game, or Kubb's scene
export const playedWord = (p: Record<string, any>) =>
  playedName(p) ?? sceneWord(p?.scene);

const chevron = () => h("span.you-chevron", { "aria-hidden": "true" }, "›");

// A pitch's title in a row: its name in display type, else its tag as a chip
function pitchName(p: Record<string, any>) {
  if (typeof p?.name === "string" && p.name)
    return h("span.you-row-name", { "data-test": "you-row-name" }, p.name);
  const tag = readTag(p?.tag);
  return tag
    ? h("span.you-chip", { "data-test": "you-row-name" }, tag)
    : h(
        "span.you-row-name",
        { "data-test": "you-row-name" },
        phrase("A pitch"),
      );
}

// One pitch as a row: the whole row is the tap (no buttons on rows)
// note: a few muted words at the right of the name's row (your games there on your
// profile), so the line under it keeps the row's width
export function pitchRow(
  p: Record<string, any>,
  {
    line,
    note = null,
    open = null,
    test = "you-pitch",
  }: { line?: any; note?: any; open?: any; test?: string },
) {
  const inner = [
    pitchPic(p),
    h(
      "span.you-row-words",
      note
        ? h(
            "span.you-row-top",
            pitchName(p),
            h("span.you-row-note", { "data-test": `${test}-note` }, note),
          )
        : pitchName(p),
      h("span.you-row-line", { "data-test": `${test}-line` }, line),
    ),
    open ? chevron() : null,
  ];
  return h(
    "li.you-row-item",
    { "data-test": test, "data-code": p?.code ?? null },
    open
      ? h("button.you-row", { type: "button", onclick: () => open(p) }, inner)
      : h("div.you-row", inner),
  );
}

// One player as a row: face, name, one line (or a note at the right), and the chevron
// when the row opens them
export function personRow(
  r: Record<string, any>,
  {
    line = null,
    note = null,
    open = null,
    test = "you-person",
    you = false,
    chevron: arrow = true,
  }: {
    line?: any;
    note?: any;
    open?: any;
    test?: string;
    you?: boolean;
    chevron?: boolean;
  },
) {
  const face = r?.bot ? faceImg({ bot: r.bot }, 40) : avatarImg(r?.king, 40);
  face.classList.add("you-face");
  const inner = [
    face,
    h(
      "span.you-row-words",
      h("span.you-person-name", { "data-test": `${test}-name` }, r?.name ?? ""),
      line ? h("span.you-row-line", line) : null,
    ),
    note ? h("span.you-row-note", note) : null,
    open && arrow ? chevron() : null,
  ];
  return h(
    "li.you-row-item",
    { "data-test": test, "data-you": you ? "1" : null },
    open
      ? h(
          "button.you-row.you-person",
          { type: "button", onclick: () => open(r) },
          inner,
        )
      : h("div.you-row.you-person", inner),
  );
}

// A section's head: the label at the left, a muted count at the right
export function sectionHead(
  label: string,
  right: any = null,
  test: any = null,
) {
  return h(
    "p.you-section-head",
    test ? { "data-test": test } : {},
    h("span.you-label", label),
    right != null ? h("span.you-muted", right) : null,
  );
}

// The top of a profile (yours, or another player's): "What players see"
export function profileTop({
  kicker = T.whatPlayersSee,
  close = null,
  edit = null,
  name,
  king,
  line = "",
  tag = null,
  share = null,
  withYou = 0,
  test = "you-top",
}: {
  kicker?: any;
  close?: any;
  edit?: any;
  name?: any;
  king?: any;
  line?: string;
  tag?: any;
  share?: any;
  withYou?: number;
  test?: string;
}) {
  const face = avatarImg(king, 76);
  face.classList.add("you-big-face");
  const tagRow = readTag(tag)
    ? h(
        "div.you-tag-row",
        tagLine(tag, { test: `${test}-tag` }),
        share
          ? button(T.share, share, "quiet small you-push", {
              "data-test": `${test}-share`,
            })
          : null,
      )
    : null;
  return h(
    "div.you-top",
    { "data-test": test },
    h(
      "p.you-top-head",
      h("span.you-label", kicker),
      edit
        ? button(T.edit, edit, "quiet small", { "data-test": `${test}-edit` })
        : null,
      close,
    ),
    h(
      "div.you-who",
      face,
      h(
        "div.you-who-words",
        h(
          "h2.display.you-name",
          { "data-test": `${test}-name`, id: `${test}-name` },
          name,
        ),
        line ? h("p.you-muted", { "data-test": `${test}-line` }, line) : null,
        withYou > 0
          ? h(
              "p.you-muted",
              { "data-test": `${test}-with-you` },
              T.withYou(withYou),
            )
          : null,
      ),
    ),
    tagRow,
  );
}

// The newest earned badges, then ALL. model: badgesModel's; own: your own (the count
// says "8 of 27"), else another player's ("12").
export function badgeShelf({
  model,
  own = true,
  onAll = null,
  onBadge = null,
}: {
  model?: any;
  own?: boolean;
  onAll?: any;
  onBadge?: any;
}) {
  const earned = model.badges.filter((b: Record<string, any>) => b.level > 0);
  const newest = newestFirst(earned).slice(0, SHELF_SHOWS);
  const head = sectionHead(
    T.badges,
    earned.length
      ? own
        ? T.badgesOwn(earned.length, model.badges.length)
        : T.badgesTheirs(earned.length)
      : null,
    "you-badges-count",
  );
  if (!earned.length)
    return h(
      "section.you-section",
      { "data-test": "you-badges" },
      head,
      h(
        "p.you-empty",
        { "data-test": "you-badges-none" },
        own ? T.noBadgesOwn : T.noBadgesTheirs,
      ),
    );
  return h(
    "section.you-section.you-shelf-section",
    { "data-test": "you-badges" },
    head,
    h(
      "ul.you-shelf",
      newest.map((b: Record<string, any>) =>
        h(
          "li",
          { "data-test": "you-badge", "data-badge": b.id },
          h(
            "button.you-shelf-btn",
            {
              type: "button",
              "aria-label": `${b.name}, ${levelWord(b.level, b.steps)}`,
              onclick: () => onBadge?.(b.id),
            },
            coin(b.id, b.level, 64, b.steps),
            h("b", b.name),
            h("span", shelfLevel(b)),
          ),
        ),
      ),
      onAll
        ? h(
            "li",
            h(
              "button.you-shelf-btn.you-shelf-all",
              {
                type: "button",
                "data-test": "you-badges-all",
                onclick: () => onAll(),
              },
              h(
                "span.you-shelf-n",
                String(own ? model.badges.length : earned.length),
              ),
              h("b", T.all),
            ),
          )
        : null,
    ),
  );
}

// A one-level badge says "Got it"; the rest their level
const shelfLevel = (b: Record<string, any>) =>
  b.steps.length === 1 ? LEVEL_NAMES.one : levelWord(b.level, b.steps);

// Newest level first, by when each badge's latest level came
export function newestFirst(badges: Record<string, any>[]) {
  const sec = (v: number) => (v > 1e11 ? v / 1000 : v);
  const last = (b: Record<string, any>) =>
    Math.max(
      0,
      ...Object.values(b.earned ?? {})
        .filter(Number.isFinite)
        .map(sec),
    );
  return badges
    .map((b: Record<string, any>, i: number) => ({ b, t: last(b), i }))
    .sort((x, y) => y.t - x.t || y.b.level - x.b.level || x.i - y.i)
    .map((x: Record<string, any>) => x.b);
}

// ---------- the sheet ----------

// A sheet from the bottom over everything under `root`: a fixed head (the kicker and
// one quiet word, then anything that must not scroll), a body that scrolls, a fixed
// foot. Escape and a tap outside close the top one.
//
// Keep only the current history branch. Forward rebuilds a page through its opener
// so that listeners, focus and current data are restored along with the DOM.
const pages: any[] = [];
let pageDepth = 0;
let restoring = false;
function navigatePages() {
  // A reload preserves history entries but creates a new document without the
  // previous page openers. Only this document's entries can restore a page.
  const depth =
    history.state?.youDocument === performance.timeOrigin
      ? history.state.youDepth
      : 0;
  while (pageDepth > depth) {
    const entry = pages[--pageDepth];
    entry.close("back");
    entry.close = null;
  }
  restoring = true;
  try {
    while (pageDepth < depth && pages[pageDepth]) {
      const before = pageDepth;
      pages[before].reopen();
      if (pageDepth === before) break;
    }
  } finally {
    restoring = false;
  }
}
function pushPage(reopen: any, close: any) {
  if (!pages.length) addEventListener("popstate", navigatePages);
  if (!restoring) {
    pages.length = pageDepth;
    history.pushState(
      {
        ...history.state,
        youDocument: performance.timeOrigin,
        youDepth: pageDepth + 1,
      },
      "",
    );
  }
  pages[pageDepth++] = { reopen, close };
}

// `page`: a function to reopen a page of its own instead, pushed: it slides in from the right and back out
// (src/ui/push.ts; Jamie, 2026-12-11) (Jamie, 2026-12-11: a pitch's card "would be better
// to pull up a new page"): the whole screen on a phone and a computer, the same head,
// body and foot, and an entry in the browser's history, so its back closes it as the
// head's word does, and what opened it is as it was (the list at its scroll and
// filter). Nothing outside it to tap.
//
// `tab`: the page is a tab's screen in the new look (src/ui/look/shell.js): drawn as a
// page, but it neither slides nor takes a history entry; the tab bar opens and closes
// it (docs/CLIENT.md "The new look").
export function youSheet(
  root: any,
  {
    kicker = "",
    close: [word, wordTest] = [T.done, null],
    head = [],
    body = [],
    foot = null,
    test,
    band = false,
    labelledBy = null,
    onClose = null,
    role = "dialog",
    page = false,
    tab = false,
  }: {
    kicker?: string;
    close?: any;
    head?: any[];
    body?: any[];
    foot?: any;
    test?: any;
    band?: boolean;
    labelledBy?: any;
    onClose?: any;
    role?: string;
    page?: any;
    tab?: boolean;
  },
) {
  if (tab) page = page || true;
  const opener = document.activeElement as HTMLElement;
  const top = h(
    "div.you-sheet-head",
    band ? { class: "you-band" } : {},
    h(
      "p.you-sheet-bar",
      h("span.you-label", kicker),
      word
        ? button(word, () => close(), "quiet small", {
            "data-test": wordTest ?? `${test}-close`,
            "data-default": true,
          })
        : null,
    ),
    head,
  );
  const inner = h("div.you-sheet-body", body);
  const footEl = foot ? h("div.you-sheet-foot", foot) : null;
  const el = h(
    "div.you-sheet",
    {
      role: tab ? "region" : role,
      ...(tab ? {} : { "aria-modal": "true" }),
      "data-test": test,
      ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
    },
    top,
    inner,
    footEl,
  );
  if (page) el.classList.add("you-page");
  if (tab) el.classList.add("you-tab");
  const scrim = h(
    `div.scrim.player-scrim.you-scrim${page ? ".you-page-scrim" : ""}`,
    el,
  );
  const quieted = [...root.children].filter((c) => !c.inert);
  let closed = false;
  const tracked = page && !tab && globalThis.history?.pushState;
  if (tracked) pushPage(page, close);
  function close(why = "close") {
    if (closed) return;
    closed = true;
    if (tracked && why !== "back") history.back();
    document.removeEventListener("keydown", onKey, true);
    // a page takes what it opened over itself with it (the card editor, a confirm, a
    // picker), so the browser's back never leaves one standing over the list; a page
    // above closes on its own history entry
    if (page) closeAbove();
    for (const c of quieted) c.inert = false;
    // a page slides out to the right (src/ui/push.ts); a sheet just goes
    if (page && !tab) slide(() => scrim.remove(), { back: true });
    else scrim.remove();
    onClose?.(why);
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  }
  function closeAbove() {
    const all = [...root.children];
    const above = all.slice(all.indexOf(scrim) + 1).reverse();
    for (const c of above) {
      if (!c.classList.contains("scrim")) continue;
      if (c.classList.contains("you-page-scrim")) continue;
      if (c.closeLayer) c.closeLayer("parent");
      else c.remove();
    }
  }
  scrim.closeLayer = (why: string | undefined) => close(why);
  const onKey = (e: any) => {
    // a tab's screen stays until another tab is picked
    if (!keyNamed("back", e) || tab) return;
    // only the sheet on top: a picker or confirm opened over this one (the scene
    // picker from CHANGE SCENE, a confirm) takes its own Escape first
    const tops = [...document.querySelectorAll(".scrim:not([hidden])")];
    if (tops.at(-1) !== scrim) return;
    e.stopPropagation();
    close("escape");
  };
  document.addEventListener("keydown", onKey, true);
  scrim.addEventListener("pointerdown", (e: any) => {
    if (e.target === scrim && !page) close("scrim");
  });
  for (const c of quieted) c.inert = true;
  const focus = () =>
    requestAnimationFrame(() =>
      el.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
  // a page slides in from the right, what was there moving left (src/ui/push.ts)
  if (page && !tab)
    slide(() => {
      if (!closed) root.append(scrim);
    }).then(focus);
  else {
    root.append(scrim);
    focus();
  }
  return {
    el: scrim,
    sheet: el,
    head: top,
    body: inner,
    foot: footEl,
    close,
    focus,
    get closed() {
      return closed;
    },
  };
}

// ---------- asking first ----------

// The Confirms board: a short sheet over the screen, which dims. The title asks; the
// lines say what stops and what stays; CANCEL (quiet, left, the default) and the act
// (plain, right). onAct is awaited: a throw's words (sayFail(err)) show in the sheet.
export function confirmSheet(
  root: any,
  {
    title,
    lines = [],
    act,
    onAct,
    sayFail = () => "",
    test,
    cancel = T.cancel,
  }: {
    title?: any;
    lines?: any[];
    act?: any;
    onAct?: any;
    sayFail?: (...args: any[]) => any;
    test?: any;
    cancel?: any;
  },
) {
  const said = h("p.you-said", { role: "status", "data-test": `${test}-said` });
  let busy = false;
  const yes = button(
    act,
    async () => {
      if (busy) return;
      busy = true;
      yes.disabled = true;
      said.textContent = "";
      try {
        await onAct();
        sheet.close("done");
      } catch (err) {
        said.textContent = sayFail(err) || "";
        yes.disabled = false;
      } finally {
        busy = false;
      }
    },
    "",
    { "data-test": `${test}-yes` },
  );
  const no = button(cancel, () => sheet.close("cancel"), "quiet", {
    "data-test": `${test}-no`,
    "data-default": true,
  });
  const sheet = youSheet(root, {
    kicker: "",
    close: [null, null],
    // the sheet is "<test>-confirm" (as before the polish); its buttons "<test>-yes"
    // and "<test>-no"
    test: `${test}-confirm`,
    role: "alertdialog",
    labelledBy: `${test}-title`,
    head: [
      h(
        "h2.display.you-ask",
        { id: `${test}-title`, "data-test": `${test}-title` },
        title,
      ),
    ],
    body: [...lines.map((l) => h("p.you-ask-line", l)), said],
    foot: [no, yes],
  });
  sheet.sheet.classList.add("you-confirm");
  // a confirm stands above every sheet and page (game.css --layer-confirm)
  sheet.el.classList.add("you-confirm-scrim");
  return sheet;
}

// ---------- another player ----------

// Another player's profile, from their tag (GET tag/<TAG>, API.md "Tags"): the top of
// their profile (face, name, king and city when set, "14 games with you", tag and
// COPY), their earned badges newest first (the board opens on Earned, with no
// progress), and the Open pitches they play on (at most 3 from the api), each opening
// the pitch's card. api: findingApi (src/net/finding.ts), with `lookup`; mine: the codes
// of your own pitches (for "you play here too"), or null.
export function openPlayer(
  root: any,
  {
    tag,
    api,
    mine = null,
    game = null,
    pitchHref = null,
  }: { tag?: any; api?: any; mine?: any; game?: any; pitchHref?: any },
) {
  const sheet = youSheet(root, {
    kicker: T.player,
    close: [T.done, "player-done"],
    test: "player-page",
    band: true,
    labelledBy: "player-page-top-name",
  });
  sheet.sheet.classList.add("you-player");
  const said = (text: any, again = false) => {
    clear(sheet.body);
    sheet.body.append(
      h("p.you-empty", { "data-test": "player-page-said" }, text),
      again
        ? button(T.tryAgain, load, "small", {
            "data-test": "player-page-again",
          })
        : "",
    );
  };
  async function load() {
    said(T.loading);
    let out;
    try {
      out = await api.lookup(tag);
    } catch {
      out = { kind: "failed" };
    }
    if (sheet.closed) return;
    if (out?.kind === "found" && out.answer?.kind === "player") {
      const list = await loadBadgeList().catch(() => null);
      if (sheet.closed) return;
      let codes = mine;
      if (codes == null && api.myPitches)
        codes = await api
          .myPitches()
          .then(
            (l: any[]) =>
              new Set(
                l
                  .filter((p: Record<string, any>) => p.plays > 0)
                  .map((p: Record<string, any>) => p.code),
              ),
          )
          .catch(() => new Set());
      if (sheet.closed) return;
      drawPlayer(out.answer.player ?? {}, list ?? servedBadges(null), codes);
    } else if (out?.kind === "none") said(T.gone);
    else said(T.failed, true);
  }
  function drawPlayer(
    p: Record<string, any>,
    list: Record<string, any>,
    codes: Record<string, any>,
  ) {
    const top = profileTop({
      kicker: null,
      name: p.name || phrase("A player"),
      king: p.king,
      line: kingLine(p.king, p.city),
      tag: p.tag ?? tag,
      withYou: Number.isSafeInteger(p.withYou) ? p.withYou : 0,
      test: "player-page-top",
    });
    top.querySelector(".you-top-head")?.remove();
    sheet.head.append(top);
    clear(sheet.body);
    // their badges: the card's { id: [count, level] } with the api's earned times
    const known = p.badges && typeof p.badges === "object" ? p.badges : {};
    const earnedAt = p.earned && typeof p.earned === "object" ? p.earned : {};
    const mineShape = {
      badges: Object.entries(known).map(([id, v]) => ({
        id,
        count: Array.isArray(v) ? v[0] : 0,
        level: Array.isArray(v)
          ? (["beginner", "club", "pro"][v[1] - 1] ?? null)
          : null,
        earned: Number.isFinite(earnedAt[id]) ? { at: earnedAt[id] } : {},
      })),
    };
    const model = list ? badgesModel(list, mineShape) : null;
    if (model)
      sheet.body.append(
        badgeShelf({
          model,
          own: false,
          onAll: () =>
            openBadges(root, { list, mine: mineShape, theirs: true }),
          onBadge: (id: any) =>
            openBadges(root, {
              list,
              mine: mineShape,
              theirs: true,
              start: id,
            }),
        }),
      );
    else
      sheet.body.append(
        h(
          "section.you-section",
          { "data-test": "you-badges" },
          sectionHead(T.badges),
          h("p.you-empty", T.noBadgesTheirs),
        ),
      );
    // their three most used emotes (3.0), while emotes are shown
    const used = emotesOn()
      ? mostUsedSection(p.emotes, { test: "player-page-emotes" })
      : null;
    if (used) sheet.body.append(used);
    const pitches = Array.isArray(p.pitchList) ? p.pitchList : [];
    const total = Number.isSafeInteger(p.pitchesTotal)
      ? p.pitchesTotal
      : pitches.length;
    sheet.body.append(
      h(
        "section.you-section",
        { "data-test": "player-page-pitches" },
        sectionHead(T.playsOn, total ? T.pitchCount(total) : null),
        pitches.length
          ? h(
              "ul.you-rows",
              pitches.map((x: Record<string, any>) =>
                pitchRow(x, {
                  line: [
                    playedWord(x),
                    x.made ? T.madeIt : null,
                    Number.isSafeInteger(x.games) ? T.games(x.games) : null,
                    codes?.has?.(x.code) ? T.youPlayHere : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  open:
                    typeof x.code === "string" && x.code
                      ? () =>
                          openPitchCard(root, {
                            code: x.code,
                            api,
                            game,
                            href: pitchHref
                              ? pitchHref(x.code)
                              : `/p/${x.code}`,
                          })
                      : null,
                  test: "player-page-pitch",
                }),
              ),
            )
          : h("p.you-empty", T.noPitchesTheirs),
      ),
    );
    sheet.focus();
  }
  load();
  return sheet;
}

// Who a tag opens, from a row or a name: another player's page, or nothing for a guest
// or a bot (they have no tag).
export function playerOpener(
  root: any,
  api: Record<string, any>,
  extra: any = {},
) {
  return (r: Record<string, any>) => {
    const tag = readTag(r?.tag);
    if (!tag || !api?.lookup) return null;
    return openPlayer(root, { tag, api, ...extra });
  };
}

// ---------- your pitches ----------

// The three groups of account/pitches: a pitch is in one only, made beats played and
// played beats following.
export function groupPitches(list: Record<string, any>[]) {
  const made: any[] = [];
  const played: any[] = [];
  const following: any[] = [];
  for (const p of Array.isArray(list) ? list : []) {
    if (p?.mine) made.push(p);
    else if (p?.played || p?.plays > 0) played.push(p);
    else if (p?.followed) following.push(p);
  }
  return { made, played, following };
}

const MODE_WORD = wordTable({
  invite: "Invite",
  open: "Open",
  nearby: "Open, nearby",
});

// The line under a pitch in Your pitches
export function yourLine(
  p: Record<string, any>,
  group: string,
  now = Date.now(),
) {
  const scene = playedWord(p);
  const last = p.last ? agoWords(p.last, now) : null;
  if (group === "made") {
    const days = Number.isFinite(p.fadesAt)
      ? Math.ceil((p.fadesAt - now) / DAY)
      : null;
    if (p.faded != null && p.faded !== false)
      return [scene, T.faded].filter(Boolean).join(" · ");
    if (days != null && days <= FADES_SOON_DAYS)
      return {
        soon: true,
        text: [scene, `${T.fadesIn(Math.max(1, days))} ${T.withoutGame}`]
          .filter(Boolean)
          .join(" · "),
        scene,
        fades: T.fadesIn(Math.max(1, days)),
      };
    return [
      scene,
      last ? T.lastGameCap(last) : T.noGamesCap,
      MODE_WORD[p.mode] ?? null,
      p.pin ? T.pin : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (group === "played")
    return [scene, T.youPlayedCap(p.plays ?? 0), last]
      .filter(Boolean)
      .join(" · ");
  return [scene, last ? T.lastGameCap(last) : T.noGamesCap]
    .filter(Boolean)
    .join(" · ");
}

// The pitches you play on most, for your profile (Jamie, 2026-12-11): your games there
// first, then the newest game; the count shows at the row's right (profileNote)
export function playedMost(list: Record<string, any>[], n = PROFILE_PITCHES) {
  const plays = (p: Record<string, any>) =>
    Number.isSafeInteger(p?.plays) ? p.plays : 0;
  return (Array.isArray(list) ? list : [])
    .slice()
    .sort((a, b) => plays(b) - plays(a) || (b?.last ?? 0) - (a?.last ?? 0))
    .slice(0, n);
}
export const profileNote = (p: Record<string, any>) =>
  Number.isSafeInteger(p?.plays) && p.plays > 0 ? T.games(p.plays) : null;

// The line under a pitch on your profile: "Beach · made it · last game today"; your
// games there are the row's note at the right, not in the line
export function profileLine(p: Record<string, any>, now = Date.now()) {
  // "last game today" after "made it"; the day alone after "following" or nothing
  const last = !p.last
    ? T.noGames
    : p.mine
      ? T.lastGame(agoWords(p.last, now))
      : agoWords(p.last, now);
  const role = p.mine
    ? T.madeIt
    : !(p.plays > 0) && p.followed
      ? T.following
      : null;
  return [playedWord(p), role, last].filter(Boolean).join(" · ");
}

// A line that says a made pitch fades soon: "Fades in 9 days" in ink
function lineEl(v: any) {
  if (typeof v === "string") return v;
  return [
    v.scene ? `${v.scene} · ` : "",
    h("b.you-ink", v.fades),
    ` ${T.withoutGame}`,
  ];
}

export function openYourPitches(
  root: any,
  { list, open }: { list?: any; open?: any },
) {
  const groups = groupPitches(list);
  const total =
    groups.made.length + groups.played.length + groups.following.length;
  const section = (key: string, label: any, rows: any[]) => {
    if (!rows.length) return null;
    const ul = h("ul.you-rows");
    const more = button("", () => draw(rows.length), "wide", {
      "data-test": `your-pitches-more-${key}`,
    });
    const draw = (n: number) => {
      ul.replaceChildren(
        ...rows.slice(0, n).map((p: Record<string, any>) => {
          const v = yourLine(p, key);
          const row = pitchRow(p, {
            line: "",
            open,
            test: "your-pitches-row",
          });
          row.querySelector(".you-row-line").append(...[lineEl(v)].flat());
          return row;
        }),
      );
      more.hidden = n >= rows.length;
      more.textContent = T.showMore(rows.length - n);
    };
    draw(GROUP_SHOWS);
    return h(
      "section.you-section.you-group",
      { "data-test": `your-pitches-${key}` },
      h(
        "p.you-section-head.you-sticky",
        h("span.you-label.you-ink", label),
        h("span.you-muted", String(rows.length)),
      ),
      ul,
      more,
    );
  };
  return youSheet(root, {
    kicker: "",
    close: [T.done, "your-pitches-done"],
    test: "your-pitches",
    labelledBy: "your-pitches-title",
    head: [
      h("h2.display.you-title", { id: "your-pitches-title" }, T.yourTitle),
      h("p.you-muted", { "data-test": "your-pitches-lead" }, T.yourLead(total)),
    ],
    body: [
      section("made", T.madeByYou, groups.made),
      section("played", T.playedOn, groups.played),
      section("following", T.followingGroup, groups.following),
    ].filter(Boolean),
  });
}

// Your profile link (/t/<tag>) to share: the system's sheet where there is one, else
// the clipboard. Resolves to "shared", "copied" or null.
export async function shareTag(
  tag: string | null | undefined,
  { origin = globalThis.location?.origin ?? "" }: { origin?: string } = {},
) {
  const code = tagCode(tag);
  if (!code) return null;
  const url = `${origin}/t/${code}`;
  try {
    if (navigator.share) {
      await navigator.share({ url });
      return "shared";
    }
  } catch (err) {
    if (err?.name === "AbortError") return null;
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return null;
  }
}
