// Your games (the 3.0 polish's Games board, Jamie, 2026-12-11): who you played and where.
// YOUR GAMES at the foot of Pick a pitch opens it (#games, src/site/landing.ts
// homeScreen); BACK goes home.
//
//   The log       signed in: GET account/games (backend/api/API.md "Your games"), newest
//                 first, 20 a page with SHOW 20 MORE. Each row is the pitch (its scene's
//                 picture and its name, a Quick Pitch's tag, "Backyard" for a game on
//                 this device) and the people: "Won with Kai · vs Jo, Noor", "Lost vs
//                 Sam", "Watched · Ana vs Lukas", and the day (Today, Yesterday, a
//                 weekday this week, else "2 Dec"). A tap opens the one game.
//   One game      the game's tag (GET tag/<TAG>) and its pitch's record: the pitch at the
//                 top (a tap opens its card; FOLLOW for one you do not follow, signed in),
//                 "You won", "Today at 7:40 PM · 2 v 2 · king down on turn 11.", the
//                 players by team ("You", "14 games with you"; a tap on a player opens
//                 their profile, /t/<TAG>; a guest or a bot has no chevron, a deleted
//                 account shows its #tag with none), REPLAY, SHARE and PLAY HERE AGAIN
//                 (the pitch's lobby). A pitch that faded shows its picture faded, with
//                 no FOLLOW and no PLAY HERE AGAIN.
//   No games yet  one line and the Backyard row with PLAY.
//   A guest       the games this device played today as a guest (src/net/guest-games.ts)
//                 and one wood strip: "Sign in to keep your games." SIGN IN.
//
//   mountYourGames(section, { api, tags, finding, me, guest, onSignIn, openPitch,
//                             sceneName, backyard, now })
//     api        { games(cursor) } -> { games, next }, or null (accounts off)
//     tags       tagApi (src/net/tags.ts), for one game
//     finding    findingApi or null: pitchRecord(code), watching(), watch(code)
//     me()       { signedIn: true | false | null, tag, king }
//     guest()    today's guest games, newest first
//     onSignIn() the page's SIGN IN
//     openPitch({ code, tag }) the pitch's card
//   -> { show(), draw() }
import { localeFor, phrase, sentence, wordTable } from "../game/translate.ts";
import { h, button, clear } from "./dom.ts";
import { faceImg } from "./art.ts";
import { scenePicture } from "./scene-picture.ts";
import { tagCode, tagLink } from "../net/tags.ts";
import { linkOrigin } from "../site/config.ts";

export const GAMES_TEXT = wordTable({
  back: "BACK",
  title: "Your games",
  more: "SHOW 20 MORE",
  backyard: "Backyard",
  aPitch: "A pitch",
  won: "Won",
  lost: "Lost",
  played: "Played",
  watched: "Watched",
  empty: "Games you play or watch show here, with who was in them and where.",
  play: "PLAY",
  you: "You",
  withYou: (n: number) =>
    n === 1 ? phrase("1 game with you") : sentence`${n} games with you`,
  team: (s: string) => sentence`Team ${s}`,
  youWon: "You won",
  youLost: "You lost",
  sideWon: (s: string) => sentence`Team ${s} won`,
  over: "Game over",
  madeBy: (name: string) => sentence`made by ${name}`,
  follow: "FOLLOW",
  following: "FOLLOWING",
  replay: "REPLAY",
  share: "SHARE",
  again: "PLAY HERE AGAIN",
  copied: "Copied the link.",
  guestStrip: "Sign in to keep your games.",
  guestCome: (n: number) =>
    n === 1
      ? phrase("Today's game comes with you.")
      : sentence`Today's ${NUMBER[n] ?? n} come with you.`,
  signIn: "SIGN IN",
  failed: "Your games did not load. Try again in a moment.",
  tryAgain: "TRY AGAIN",
  gone: "That game is not kept any more.",
  how: {
    king: (t: number) => sentence`king down on turn ${t}`,
    "king toppled early": (t: number) =>
      sentence`king down too soon on turn ${t}`,
    "king toppled by a thrown kubb": (t: number) =>
      sentence`king down by a kubb on turn ${t}`,
    resigned: (t: number) => sentence`resigned on turn ${t}`,
  },
});
const T = GAMES_TEXT;
const NUMBER = wordTable([
  "none",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
]);

const DAY = 864e5;
const dayStart = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

// "Today", "Yesterday", a weekday this week ("Tue"), else "2 Dec"
export function dayWords(at: number, now = Date.now()) {
  const days = Math.round((dayStart(now) - dayStart(at)) / DAY);
  if (days <= 0) return phrase("Today");
  if (days === 1) return phrase("Yesterday");
  if (days < 7)
    return new Date(at).toLocaleDateString(localeFor("en-GB"), {
      weekday: "short",
    });
  return new Date(at).toLocaleDateString(localeFor("en-GB"), {
    day: "numeric",
    month: "short",
  });
}

// "Today at 7:40 PM", "Tue at 7:40 PM", "2 Dec at 7:40 PM"
export function whenWords(at: number, now = Date.now()) {
  const time = new Date(at).toLocaleTimeString(localeFor("en-US"), {
    hour: "numeric",
    minute: "2-digit",
  });
  return sentence`${dayWords(at, now)} at ${time}`;
}

// A player as a row says them: a bot by its name ("Club Bot"), a deleted account by its
// tag, a guest by their generated name.
// A guest's own list keeps names alone.
export const personName = (p: Record<string, any>) =>
  typeof p === "string"
    ? p
    : (p?.gone ? p?.tag : p?.name) || p?.tag || phrase("Guest");

// The pitch a row is: its name, a Quick Pitch's tag, "Backyard" for a game on a device.
export const pitchTitle = (g: Record<string, any>) =>
  g?.pitch?.name ||
  g?.pitch?.tag ||
  (g?.pitch || g?.kind === "pitch" ? T.aPitch : T.backyard);

// "Won with Kai · vs Jo, Noor", "Lost vs Sam", "Watched · Ana vs Lukas"
export function rowWords(g: Record<string, any>) {
  const names = (xs: any[] | undefined) =>
    (Array.isArray(xs) ? xs : []).map(personName);
  if (g?.kind === "watched") {
    const vs = names(g.vs);
    // the api's `split` is where side A ends; an answer without it, half
    const half =
      Number.isSafeInteger(g.split) && g.split >= 0 && g.split <= vs.length
        ? g.split
        : Math.ceil(vs.length / 2);
    const sides = vs.length
      ? sentence`${vs.slice(0, half).join(", ")} vs ${vs.slice(half).join(", ")}`
      : "";
    return sides ? `${T.watched} · ${sides}` : T.watched;
  }
  const result = g?.won === true ? T.won : g?.won === false ? T.lost : T.played;
  const mates = names(g?.with);
  const them = names(g?.vs).join(", ");
  const head = mates.length
    ? sentence`${result} with ${mates.join(", ")}`
    : result;
  if (!them) return head;
  return mates.length
    ? sentence`${head} · vs ${them}`
    : sentence`${head} vs ${them}`;
}

// "Today at 7:40 PM · 2 v 2 · king down on turn 11."
export function gameLine(game: Record<string, any>, now = Date.now()) {
  const seats = Array.isArray(game?.players) ? game.players : [];
  const a = seats.filter((p: { side: string }) => p.side === "A").length;
  const b = seats.filter((p: { side: string }) => p.side === "B").length;
  const turn = game?.result?.turn;
  const how = game?.result?.how;
  const ended =
    Number.isInteger(turn) && turn > 0
      ? (T.how[how] ?? T.how.king)(turn)
      : null;
  return `${[
    Number.isFinite(game?.at) ? whenWords(game.at, now) : null,
    a && b ? sentence`${a} v ${b}` : null,
    ended,
  ]
    .filter(Boolean)
    .join(" · ")}.`;
}

// "You won", "You lost", or for a game you watched, the side that won
export function resultWords(game: Record<string, any>, mySide: string | null) {
  const w = game?.result?.winner;
  if (w !== "A" && w !== "B") return T.over;
  if (mySide === "A" || mySide === "B")
    return w === mySide ? T.youWon : T.youLost;
  return T.sideWon(w);
}

const pic = (scene: any, faded = false) =>
  scenePicture(scene || "day", {
    cls: `pick-pic games-pic${faded ? " games-faded" : ""}`,
  });

export function mountYourGames(
  section: any,
  {
    api = null,
    tags = null,
    finding = null,
    me = () => ({ signedIn: null, tag: null }),
    guest = () => [],
    onSignIn = () => {},
    openPitch = () => {},
    sceneName = (id) => id,
    backyard = { href: "/p/?solo=1&play=1", line: "" },
    now = () => Date.now(),
  }: {
    api?: any;
    tags?: any;
    finding?: any;
    me?: (...args: any[]) => any;
    guest?: (...args: any[]) => any;
    onSignIn?: (...args: any[]) => any;
    openPitch?: (...args: any[]) => any;
    sceneName?: (...args: any[]) => any;
    backyard?: any;
    now?: (...args: any[]) => any;
  } = {},
) {
  if (!section) return null;
  const state: Record<string, any> = {
    games: [],
    next: null,
    loaded: false,
    asking: null,
  };
  const status = h("p.games-status", { role: "status" });

  const back = (run: ((...args: any[]) => any) | null | undefined) =>
    run
      ? button(T.back, run, "plain games-back", { "data-test": "games-back" })
      : h("a.games-back", { href: "#", "data-test": "games-back" }, T.back);

  const backyardRow = () =>
    h(
      "li.pick-row.games-row",
      { "data-test": "games-backyard" },
      h(
        "a.pick-row-main",
        { href: backyard.href },
        pic(backyard.scene ?? "day"),
        h(
          "span.pick-row-text",
          h("b.pick-row-name", T.backyard),
          h("span.pick-row-line", backyard.line),
        ),
      ),
      h(
        "a.pick-act",
        { href: backyard.href, "data-test": "games-backyard-play" },
        T.play,
      ),
    );

  // a row opens its game (signed in), or a guest's pitch game its replay
  const row = (g: Record<string, any>, open: any) =>
    h(
      "li.pick-row.games-row",
      { "data-test": "games-row", "data-tag": g.tag ?? null },
      h(
        open
          ? "button.pick-row-main"
          : g.code
            ? "a.pick-row-main"
            : "div.pick-row-main",
        open
          ? { type: "button", onclick: () => open(g) }
          : g.code
            ? { href: `/p/${g.code}#${g.n}`, "data-test": "games-row-replay" }
            : {},
        pic(g.pitch?.scene ?? g.scene, g.pitch?.faded === true),
        h(
          "span.pick-row-text",
          h("b.pick-row-name", pitchTitle(g)),
          h("span.pick-row-line", rowWords(g)),
        ),
        h("span.games-day", dayWords(g.at, now())),
      ),
    );

  function head() {
    return [
      back(null),
      h("h2.display.games-title", { id: "games-title" }, T.title),
    ];
  }

  function drawLog() {
    clear(section);
    const who = me();
    const rows = h("ul.pick-list.games-list", { "data-test": "games-list" });
    section.append(...head(), rows);
    if (who.signedIn !== true) {
      const list = guest();
      for (const g of list) rows.append(row(g, null));
      if (!list.length) {
        section.insertBefore(h("p.games-empty", T.empty), rows);
        rows.append(backyardRow());
      }
      if (who.signedIn === false && api)
        section.append(
          h(
            "div.games-guest",
            { "data-test": "games-guest" },
            h("b", T.guestStrip),
            list.length ? h("p", T.guestCome(list.length)) : null,
            button(T.signIn, onSignIn, "small", {
              "data-test": "games-signin",
            }),
          ),
        );
      return;
    }
    if (!state.loaded) {
      section.append(status);
      if (state.failed && !state.asking)
        section.append(
          button(T.tryAgain, () => more(true), "quiet", {
            "data-test": "games-retry",
          }),
        );
      return;
    }
    if (!state.games.length) {
      section.insertBefore(h("p.games-empty", T.empty), rows);
      rows.append(backyardRow());
      return;
    }
    for (const g of state.games) rows.append(row(g, g.tag ? drawGame : null));
    if (state.next)
      section.append(
        button(T.more, () => more(), "games-more", {
          "data-test": "games-more",
        }),
      );
    section.append(status);
  }

  async function more(first = false) {
    if (!api || state.asking) return;
    const cursor = first ? null : state.next;
    state.asking = api
      .games(cursor)
      .then((r: Record<string, any>) => {
        const list = Array.isArray(r?.games) ? r.games : [];
        state.games = first ? list : state.games.concat(list);
        state.next = typeof r?.next === "string" ? r.next : null;
        state.loaded = true;
        state.failed = false;
        status.textContent = "";
      })
      .catch(() => {
        // a first load that failed is not an empty log: it says so, with TRY AGAIN
        if (first || !state.loaded) state.failed = true;
        status.textContent = T.failed;
      })
      .finally(() => {
        state.asking = null;
        if (!section.dataset.game) drawLog();
      });
    return state.asking;
  }

  // One game: the row's own fields (the pitch's scene, code, faded; the people's faces)
  // with the tag's answer (the result and every seat) and the pitch's record (its maker).
  async function drawGame(g: Record<string, any>) {
    section.dataset.game = g.tag;
    clear(section);
    section.append(
      back(() => close()),
      status,
    );
    status.textContent = "";
    let found: any = null;
    try {
      found = await tags?.lookup(g.tag);
    } catch {
      found = null;
    }
    if (section.dataset.game !== g.tag) return;
    const game = found?.kind === "found" ? found.answer?.game : null;
    if (!game) {
      status.textContent = found?.kind === "none" ? T.gone : T.failed;
      return;
    }
    const code = g.pitch?.code ?? null;
    let record: any = null;
    if (code && finding) {
      try {
        record = await finding.pitchRecord(code);
      } catch {
        record = null;
      }
    }
    if (section.dataset.game !== g.tag) return;
    drawOne(g, game, record, found.answer?.replay != null);
  }

  function drawOne(
    g: Record<string, any>,
    game: Record<string, any>,
    record: Record<string, any>,
    kept = false,
  ) {
    clear(section);
    const who = me();
    const faded = g.pitch?.faded === true;
    const code = faded ? null : (g.pitch?.code ?? null);
    const scene = g.pitch?.scene ?? record?.scene ?? g.scene ?? null;
    const seats = Array.isArray(game.players) ? game.players : [];
    const mine = seats.find(
      (p: Record<string, any>) => p.tag && p.tag === who.tag,
    );
    const mySide = g.kind === "watched" ? null : (mine?.side ?? null);
    const faces = new Map<any, any>();
    for (const p of [...(g.with ?? []), ...(g.vs ?? [])])
      if (p?.tag && p.king) faces.set(p.tag, p.king);

    const top = h(
      code ? "button.games-pitch" : "div.games-pitch",
      code
        ? {
            type: "button",
            "data-test": "games-pitch",
            onclick: () => openPitch({ code, tag: g.pitch?.tag }),
          }
        : { "data-test": "games-pitch" },
      pic(scene, faded),
      h(
        "span.games-pitch-text",
        h("b.display.games-pitch-name", pitchTitle(g)),
        h(
          "span.games-pitch-line",
          [
            scene ? sceneName(scene) : null,
            record?.maker?.name ? T.madeBy(record.maker.name) : null,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      ),
    );
    const follow = h("span.games-follow");
    const pitchHead = h("div.games-pitch-head", top, follow);
    if (
      code &&
      finding &&
      who.signedIn === true &&
      g.pitch &&
      !record?.quick &&
      !record?.house
    )
      offerFollow(follow, code);

    const person = (p: Record<string, any>) => {
      const isMe = mine && p === mine;
      const name = p.bot ? p.name || phrase("Bot") : personName(p);
      const king = isMe ? (who.king ?? null) : p.tag ? faces.get(p.tag) : null;
      const face = faceImg(
        p.bot ? { bot: p.level ?? "club" } : king ? { card: { king } } : null,
        40,
      );
      const line = isMe
        ? T.you
        : Number.isInteger(p.withYou) && p.withYou > 0
          ? T.withYou(p.withYou)
          : null;
      const link = !p.bot && !p.gone && p.tag && !isMe;
      const body = [
        face,
        h(
          "span.games-person-text",
          h("b", name),
          line ? h("span", line) : null,
        ),
        link ? h("span.games-chevron", { "aria-hidden": "true" }, "›") : null,
      ];
      return h(
        "li.games-person",
        { "data-test": `games-person-${p.side}` },
        link
          ? h(
              "a.games-person-main",
              {
                href: `/t/${tagCode(p.tag)}`,
                "data-test": "games-person-open",
              },
              ...body,
            )
          : h("div.games-person-main", ...body),
      );
    };
    const team = (side: string) => {
      const ps = seats.filter((p: Record<string, any>) => p.side === side);
      if (!ps.length) return null;
      return h(
        "section.games-team",
        h("p.games-team-name", T.team(side)),
        h("ul.games-people", ps.map(person)),
      );
    };

    // REPLAY only when the game keeps one: a Backyard game has none (replay: null,
    // expired), and a pitch game's runs out after its days
    const canReplay = game.expired !== true && kept;
    const replayHref = g.pitch?.code
      ? `/p/${g.pitch.code}#${game.n}`
      : tagLink("", game.tag);
    const share = async () => {
      const url = tagLink(linkOrigin(), game.tag);
      if (!url) return;
      try {
        if (navigator.share) {
          await navigator.share({ title: pitchTitle(g), url });
          return;
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
      try {
        await navigator.clipboard.writeText(url);
        status.textContent = T.copied;
      } catch {
        status.textContent = url;
      }
    };
    const pair = h(
      "div.games-pair",
      canReplay
        ? h(
            "a.btn",
            { href: replayHref, "data-test": "games-replay" },
            T.replay,
          )
        : null,
      button(T.share, share, "", { "data-test": "games-share" }),
    );
    section.append(
      back(() => close()),
      pitchHead,
      h("h2.display.games-result", resultWords(game, mySide)),
      h("p.games-line", { "data-test": "games-line" }, gameLine(game, now())),
      team("A"),
      team("B"),
      h(
        "div.games-acts",
        pair,
        code
          ? h(
              "a.btn.go.games-again",
              { href: `/p/${code}`, "data-test": "games-again" },
              T.again,
            )
          : null,
      ),
      status,
    );
    status.textContent = "";
  }

  async function offerFollow(slot: any, code: any) {
    let list: any = null;
    try {
      list = await finding.watching();
    } catch {
      return;
    }
    if (
      !slot.isConnected ||
      list.some((w: Record<string, any>) => w.code === code)
    )
      return;
    const b = button(
      T.follow,
      async () => {
        b.disabled = true;
        try {
          await finding.watch(code);
          b.textContent = T.following;
        } catch {
          b.disabled = false;
        }
      },
      "small games-follow-btn",
      { "data-test": "games-follow" },
    );
    slot.append(b);
  }

  function close() {
    delete section.dataset.game;
    drawLog();
    section.focus?.({ preventScroll: true });
  }

  // the list again from its first page each time the section opens
  function show() {
    delete section.dataset.game;
    if (me().signedIn === true && api) {
      if (!state.loaded) drawLog();
      more(true);
    } else drawLog();
  }

  return { show, draw: drawLog };
}
