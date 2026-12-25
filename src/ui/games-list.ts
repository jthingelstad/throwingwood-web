// A pitch's games (src/replay/games.ts; 2.1.2, the canvas's "A pitch over time"): THIS
// PITCH'S GAMES in the lobby and on the watch card once the pitch has a game, in place
// of WATCH THE LAST MATCH, opens the pitch's games over the card: "<Pitch>'s games"
// with DONE, its scene and how long it stays open, then each evening under its heading
// ("TONIGHT · TEAM A 2 · TEAM B 1", or its day's), newest first; each game its number,
// who won (with STREAK on the game that ends a run of three or more wins by one side),
// who played and how long, REPLAY (its replay, where its own SHARE, score sheet and
// embed are) and SHARE (its own link: /t/<TAG> when the game has a tag, 3.0, else
// /p/<code>#<n>). Each game's tag shows small under its words, with COPY.
import type { KeptGame } from "../net/api-answers.ts";
import { localeFor, phrase, sentence, wordTable } from "../game/translate.ts";
import { keyNamed } from "../game/inputs.ts";
import { h, button, clear } from "./dom.ts";
import { evenings, eveningTitle, streaks } from "../replay/games.ts";
import { shownSide } from "./bot-words.ts";
import { tagLine } from "./tag-line.ts";
import { tagLink } from "../net/tags.ts";
import { linkOrigin } from "../site/config.ts";

// Availability belongs to the pitch. A replay can outlive it.
export function availability(record: Record<string, any> | null) {
  if (!record || record.faded != null) return null;
  if (record.quick) return phrase("today only");
  return Number.isFinite(record.fadesAt)
    ? GAMES_WORDS.until(record.fadesAt)
    : null;
}

export const GAMES_WORDS = wordTable({
  open: "THIS PITCH'S GAMES",
  title: (name: string | null) =>
    name ? sentence`${name}'s games` : phrase("This pitch's games"),
  done: "DONE",
  replay: "REPLAY",
  share: "SHARE",
  won: (line: KeptGame) =>
    line.winner ? sentence`Team ${line.winner} won` : phrase("Over"),
  who: (line: KeptGame) =>
    [
      // a side the game played is its bot, not "Computer" (src/ui/bot-words.ts)
      sentence`${shownSide(line.names.A, null)} v ${shownSide(line.names.B, null)}`,
      line.turn
        ? line.turn === 1
          ? phrase("1 turn")
          : sentence`${line.turn} turns`
        : null,
    ]
      .filter(Boolean)
      .join(" · "),
  until: (t: number) =>
    sentence`open until ${new Date(t).toLocaleDateString(localeFor("en-GB"), { day: "numeric", month: "short" })}`,
});

export class GamesList {
  declare link: any;
  declare now: any;
  declare root: any;
  declare watch: any;
  declare lines: any;
  declare name: any;
  declare scene: any;
  declare sheet: any;
  declare status: any;
  declare el: any;
  declare availability: any;

  // link(n): game n's address; watch(n): play game n's replay; root(): where the sheet
  // goes; now(): the time
  constructor({
    link,
    now = () => Date.now(),
    root = () => document.getElementById("ui") ?? document.body,
  }: {
    link?: any;
    now?: (...args: any[]) => any;
    root?: (...args: any[]) => any;
  }) {
    this.link = link;
    this.now = now;
    this.root = root;
    this.watch = null;
    this.lines = [];
    this.name = null;
    this.scene = null;
    this.sheet = null;
    this.status = h("p.sheet-status", { role: "status" });
    this.el = h(
      "div.pitch-games",
      { "data-test": "pitch-games", hidden: true },
      button(GAMES_WORDS.open, () => this.open(), "small", {
        "data-test": "pitch-games-open",
        "aria-haspopup": "dialog",
      }),
    );
  }

  // the pitch's name and its scene's name, for the sheet's head
  setPitch({
    name = null,
    scene = null,
    record = null,
  }: { name?: any; scene?: any; record?: any } = {}) {
    const when = availability(record);
    if (
      name === this.name &&
      scene === this.scene &&
      when === this.availability
    )
      return;
    this.name = name;
    this.scene = scene;
    this.availability = when;
    if (this.sheet) this.drawSheet();
  }

  // lines: [{ n, v, winner, turn, names }]; THIS PITCH'S GAMES from one game
  set(lines: any, watch: any) {
    this.watch = watch;
    this.lines = lines ?? [];
    this.el.hidden = !this.lines.length;
    if (this.sheet) this.drawSheet();
    return !this.el.hidden;
  }

  open() {
    if (this.sheet) return;
    const opener = document.activeElement as HTMLElement;
    const body = h("div.card.pitch-games-sheet", {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "pitch-games-title",
      "data-test": "pitch-games-sheet",
    });
    const scrim = h("div.scrim.games-scrim", body);
    const root = this.root();
    const quieted = [...root.children].filter((el) => !el.inert);
    const close = () => {
      if (!this.sheet) return;
      this.sheet = null;
      scrim.remove();
      for (const el of quieted) el.inert = false;
      if (opener && opener !== document.body && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
    scrim.addEventListener("keydown", (e: any) => {
      if (!keyNamed("back", e)) return;
      e.stopPropagation();
      close();
    });
    scrim.addEventListener("pointerdown", (e: any) => {
      if (e.target === scrim) close();
    });
    this.sheet = { body, close };
    this.drawSheet();
    root.append(scrim);
    for (const el of quieted) el.inert = true;
    requestAnimationFrame(() =>
      body.querySelector("[data-default]")?.focus({ preventScroll: true }),
    );
  }

  // the sheet goes, if it is up (its lobby or watch card closed under it)
  close() {
    this.sheet?.close();
  }

  drawSheet() {
    const { body, close } = this.sheet;
    const marks = streaks(this.lines);
    const head = [this.scene, this.availability].filter(Boolean).join(" · ");
    clear(body);
    body.append(
      h(
        "div.pitch-games-head",
        h(
          "h2.display",
          { id: "pitch-games-title" },
          GAMES_WORDS.title(this.name),
        ),
        button(GAMES_WORDS.done, close, "quiet small", {
          "data-default": true,
          "data-test": "pitch-games-done",
        }),
      ),
      head ? h("p.pitch-games-sub", head) : "",
      ...evenings(this.lines).map((e) =>
        h(
          "section.pitch-evening",
          { "data-test": "pitch-evening" },
          h("p.opt-label.pitch-evening-title", eveningTitle(e, this.now())),
          h(
            "ol.pitch-games-evening",
            e.lines.map((line: Record<string, any>) =>
              h(
                "li.pitch-game",
                { "data-test": "pitch-game", "data-n": String(line.n) },
                h("span.pitch-game-n", String(line.n)),
                h(
                  "span.pitch-game-words",
                  h(
                    "b",
                    GAMES_WORDS.won(line),
                    marks.has(line.n)
                      ? h(
                          "span.tag.pitch-streak",
                          { "data-test": "pitch-streak" },
                          sentence`STREAK ${marks.get(line.n)}`,
                        )
                      : null,
                  ),
                  h("span.pitch-game-who", GAMES_WORDS.who(line)),
                  tagLine(line.tag, { test: "pitch-game-tag" }),
                ),
                button(
                  GAMES_WORDS.replay,
                  () => {
                    close();
                    this.watch?.(line.n);
                  },
                  "small",
                  { "data-test": "pitch-game-watch" },
                ),
                button(
                  GAMES_WORDS.share,
                  () => this.share(line.n),
                  "small quiet",
                  {
                    "data-test": "pitch-game-share",
                  },
                ),
              ),
            ),
          ),
        ),
      ),
      this.status,
    );
  }

  // game n's link: its tag's page when it has a tag, else the pitch's link with #<n>
  linkFor(n: any) {
    const line = this.lines.find((l: Record<string, any>) => l.n === n);
    return tagLink(linkOrigin(), line?.tag) ?? this.link(n);
  }

  async share(n: any) {
    const url = this.linkFor(n);
    try {
      if (navigator.share) {
        await navigator.share({
          title: sentence`Kubb: Throwing Wood, game ${n}`,
          url,
        });
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      this.status.textContent = sentence`Copied the link to game ${n}.`;
    } catch {
      this.status.textContent = url;
    }
  }
}
