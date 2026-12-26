// The home's game modes (docs/MODES.md "Home"): the mode's
// picture floating in the open middle with an arrow either side, the picker of them all,
// and a mode's own card in the Backyard's place. Kubb is the first of the list, with no id.
//
//   <ModeCarousel modes={modes} mode={id} dir onMode={(id, dir) => ...} onAll={...} />
//   <ModePicker modes mode onMode onClose />
//   <ModeCard mode level botArt href onLevel change chips />, <LevelCard ... />, <GamesScreen ... />
//
//   modes  [{ id, name, line, about, art, home, locked }], Kubb's id null. A locked one is
//          shown and starts nothing: it says what opens it
import { phrase, sentence, wordTable } from "../../game/translate.ts";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { keyNamed } from "../../game/inputs.ts";
import { botName } from "../bot-words.ts";
import { Card, PopTitle } from "./parts.tsx";
import kubbScenery from "./kubb-home-background.svg";
import kubbArt from "./kubb-mode.svg";

export const MODES_TEXT = wordTable({
  kubb: "Kubb",
  kubbLine: "The standard game",
  kubbAbout: "Scenes, wind and stacking.",
  region: (name: any) =>
    sentence`Game mode: ${name}. Use the arrow keys to change it`,
  all: (name: any) => sentence`${name}. Show all modes`,
  prev: (name: any) => sentence`Previous mode: ${name}`,
  next: (name: any) => sentence`Next mode: ${name}`,
  title: "Choose a mode",
  sub: "The same wood and the same throw, with different rules.",
  close: "CLOSE",
  now: "PLAYING NOW",
  locked: "Finish a game of Kubb to open this mode.",
  // (a mode with no line of its own: the sentence starts here; the dot stays with its line)
  versus: (line: any, bot: any) => {
    const said = sentence`you vs ${bot}`;
    return line
      ? `${line}\u00a0· ${said}`
      : said[0].toLocaleUpperCase() + said.slice(1);
  },
  play: "PLAY",
  how: "How it plays",
  howLine: "What changes from Kubb",
  games: "Games",
  gamesOpen: (n: any) =>
    n ? sentence`Games: ${n} to finish` : phrase("Games"),
  open: "To finish",
  done: "Finished",
  resume: "RESUME",
  none: (name: any) => sentence`No games of ${name} yet.`,
  levels: "Who do you play?",
  notices: "Get a note when it is your turn.",
  noticesOn: "You get a note when it is your turn.",
  noticesDenied:
    "This browser does not let us tell you when it is your turn. Its settings for this site can.",
  noticesFailed: "That did not work. Try again.",
  turnOn: "TURN ON",
  turnOff: "TURN OFF",
});

// Kubb as the first of the modes.
export const KUBB_MODE = {
  id: null,
  name: MODES_TEXT.kubb,
  get line() {
    return MODES_TEXT.kubbLine;
  },
  get about() {
    return MODES_TEXT.kubbAbout;
  },
  art: kubbArt,
  home: { scenery: { src: kubbScenery, base: "#7ca838" } },
};

// The mode `by` steps from `id`, round the end.
export function modeBeside(modes: any[], id: any, by: number) {
  const i = Math.max(
    0,
    modes.findIndex((m: Record<string, any>) => m.id === id),
  );
  return modes[(i + by + modes.length) % modes.length];
}

// How far a finger goes sideways before it is a swipe, px.
const SWIPE = 40;
// and how far before the page may no longer take it for a scroll, px: Safari otherwise ends
// a swipe that slants a little (a pointercancel), and nothing moves.
const SIDEWAYS = 4;

function Arrow({ dir }: { dir?: any }) {
  const d = dir < 0 ? "M22 8 8 36l14 28" : "M10 8l14 28-14 28";
  return (
    <svg viewBox="0 0 34 74" aria-hidden="true">
      <path d={d} class="lk-arrow-ink" transform="translate(2 2)" />
      <path d={d} class="lk-arrow-ink" />
      <path d={d} class="lk-arrow-paper" />
    </svg>
  );
}

function Lock() {
  return (
    <svg class="lk-lock" viewBox="0 0 20 24" aria-hidden="true">
      <rect x="2" y="10" width="16" height="12" rx="2" fill="currentColor" />
      <path
        d="M6 10V7a4 4 0 0 1 8 0v3"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
      />
    </svg>
  );
}

export function ModeCarousel({
  modes,
  mode,
  dir = 0,
  onMode,
  onAll,
}: {
  modes?: any;
  mode?: any;
  dir?: number;
  onMode?: any;
  onAll?: any;
}) {
  const press = useRef<any>(null);
  const swiped = useRef(false);
  const at = modes.find((m: Record<string, any>) => m.id === mode) ?? modes[0];
  const step = (by: number) => onMode(modeBeside(modes, at.id, by).id, by);
  return (
    <section
      class="lk-modes"
      tabIndex={0}
      aria-roledescription={phrase("carousel")}
      aria-label={
        at.locked
          ? `${MODES_TEXT.region(at.name)}. ${MODES_TEXT.locked}`
          : MODES_TEXT.region(at.name)
      }
      data-sideways
      data-test="modes"
      onKeyDown={(e) => {
        const by = keyNamed("right", e) ? 1 : keyNamed("left", e) ? -1 : 0;
        if (!by && e.target === e.currentTarget && keyNamed("select", e)) {
          e.preventDefault();
          if (!e.repeat) onAll();
        }
        if (!by) return;
        e.preventDefault();
        step(by);
      }}
      // a controller's A, pressed on the picture itself (game-focus.ts): no pointer was down
      onClick={(e) => {
        if (e.target === e.currentTarget && !e.detail) onAll();
      }}
      onPointerDown={(e) => {
        press.current = { x: e.clientX, y: e.clientY };
        swiped.current = false;
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        if (!p) return;
        const dx = e.clientX - p.x;
        if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(e.clientY - p.y))
          return;
        swiped.current = true;
        step(dx < 0 ? 1 : -1);
      }}
      onPointerCancel={() => (press.current = null)}
      onTouchMove={(e) => {
        const p = press.current;
        const t = e.touches[0];
        if (!p || !t || e.touches.length > 1 || !e.cancelable) return;
        const dx = Math.abs(t.clientX - p.x);
        if (dx > SIDEWAYS && dx > Math.abs(t.clientY - p.y)) e.preventDefault();
      }}
    >
      <button
        type="button"
        class="lk-arrow"
        aria-label={MODES_TEXT.prev(modeBeside(modes, at.id, -1).name)}
        data-test="modes-prev"
        onClick={() => step(-1)}
      >
        <Arrow dir={-1} />
      </button>
      <button
        type="button"
        key={at.id ?? "kubb"}
        class={`lk-mode${dir ? (dir > 0 ? " lk-from-right" : " lk-from-left") : ""}${at.locked ? " lk-locked" : ""}`}
        aria-label={
          at.locked
            ? `${MODES_TEXT.all(at.name)}. ${MODES_TEXT.locked}`
            : MODES_TEXT.all(at.name)
        }
        data-test="mode-now"
        data-mode={at.id ?? "kubb"}
        onClick={() => {
          // the click that ends a swipe is not a tap
          if (!swiped.current) onAll();
          swiped.current = false;
        }}
      >
        {at.art ? (
          <img class="lk-mode-art" src={at.art} alt="" draggable={false} />
        ) : (
          <span class="lk-mode-art" />
        )}
        {at.locked ? <Lock /> : null}
        <span class="lk-mode-name lk-pop">{at.name}</span>
        {at.line ? <span class="lk-mode-line">{at.line}</span> : null}
      </button>
      <button
        type="button"
        class="lk-arrow"
        aria-label={MODES_TEXT.next(modeBeside(modes, at.id, 1).name)}
        data-test="modes-next"
        onClick={() => step(1)}
      >
        <Arrow dir={1} />
      </button>
    </section>
  );
}

export function ModePicker({
  modes,
  mode,
  onMode,
  onClose,
}: {
  modes?: any;
  mode?: any;
  onMode?: any;
  onClose?: any;
}) {
  const first = useRef<any>(null);
  // presses on a locked one: the line is said again, to a screen reader too
  const [presses, setPresses] = useState(0);
  useLayoutEffect(() => {
    first.current
      ?.querySelector("[aria-pressed=true]")
      ?.focus({ preventScroll: true });
    const key = (e: any) => {
      if (!keyNamed("back", e)) return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div
      class="lk-modes-all"
      role="dialog"
      aria-modal="true"
      aria-label={MODES_TEXT.title}
      data-test="modes-all"
      ref={first}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <h2>{MODES_TEXT.title}</h2>
      <p>{MODES_TEXT.sub}</p>
      <div class="lk-modes-grid">
        {modes.map((m: Record<string, any>) => (
          <button
            type="button"
            key={m.id ?? "kubb"}
            class={m.locked ? "lk-mode lk-locked" : "lk-mode"}
            aria-pressed={m.locked ? undefined : m.id === mode}
            aria-disabled={m.locked ? "true" : undefined}
            data-mode={m.id ?? "kubb"}
            onClick={() => (m.locked ? setPresses((n) => n + 1) : onMode(m.id))}
          >
            {m.art ? (
              <img class="lk-mode-art" src={m.art} alt="" />
            ) : (
              <span class="lk-mode-art" />
            )}
            {m.locked ? <Lock /> : null}
            <span class="lk-mode-name lk-pop">{m.name}</span>
            <span class="lk-mode-about">{m.about ?? m.line}</span>
            <span class="lk-mode-status">
              {m.locked
                ? MODES_TEXT.locked
                : m.beta
                  ? phrase("Preview")
                  : m.id === mode
                    ? MODES_TEXT.now
                    : ""}
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        class="lk-link lk-modes-close"
        data-test="modes-close"
        onClick={onClose}
      >
        {MODES_TEXT.close}
      </button>
      <span class="visually-hidden" role="status" data-test="locked-said">
        {presses ? <span key={presses}>{MODES_TEXT.locked}</span> : null}
      </span>
    </div>
  );
}

// A locked mode's card: what opens it. There is nothing on it to press.
export function LockedCard({ mode }: { mode?: any }) {
  return (
    <section class="lk-backyard" data-test="mode-locked">
      <div class="lk-backyard-head">
        <span class="lk-backyard-bot lk-mode-place lk-lock-place">
          <Lock />
        </span>
        <div class="lk-backyard-words">
          <h2>{mode.home?.place ?? mode.name}</h2>
          <p data-test="mode-locked-line">{MODES_TEXT.locked}</p>
        </div>
      </div>
    </section>
  );
}

// The mode's card, where Kubb's Backyard card is.
export function ModeCard({
  mode,
  level,
  botArt,
  href,
  onLevel,
  change,
  chips = null,
}: {
  mode?: any;
  level?: any;
  botArt?: any;
  href?: any;
  onLevel?: any;
  change?: any;
  chips?: any;
}) {
  const home = mode.home ?? {};
  return (
    <section class="lk-backyard" data-test="mode-card">
      {mode.beta ? <span class="lk-mode-tag">{phrase("Preview")}</span> : null}
      <div class="lk-backyard-head">
        <img
          class="lk-backyard-bot lk-mode-place"
          src={home.scenery?.src ?? botArt(level)}
          alt=""
          width="52"
          height="52"
        />
        <div class="lk-backyard-words">
          <h2>{home.place ?? mode.name}</h2>
          <p data-test="mode-card-line">
            {mode.resumeOnly
              ? phrase("Your game is waiting")
              : MODES_TEXT.versus(home.line, botName(level))}
          </p>
        </div>
        {!mode.resumeOnly ? (
          <button
            type="button"
            class="lk-change"
            data-test="mode-level"
            onClick={onLevel}
          >
            {change}
          </button>
        ) : null}
      </div>
      <a class="lk-big lk-big-go lk-big-xl" href={href} data-test="mode-play">
        {mode.resumeOnly ? MODES_TEXT.resume : (home.go ?? MODES_TEXT.play)}
      </a>
      {chips}
    </section>
  );
}

// How well the computer plays in a mode, the levels its engine has.
export function LevelCard({
  levels,
  level,
  botArt,
  title,
  onPick,
  onClose,
}: {
  levels?: any;
  level?: any;
  botArt?: any;
  title?: any;
  onPick?: any;
  onClose?: any;
}) {
  return (
    <Card title={title} onClose={onClose} test="mode-levels">
      <div class="lk-levels" role="group" aria-label={title}>
        {levels.map((id: any) => (
          <button
            type="button"
            key={id}
            class="lk-level"
            aria-pressed={id === level}
            data-level={id}
            onClick={() => onPick(id)}
          >
            <img src={botArt(id)} alt="" width="52" height="52" />
            {botName(id)}
          </button>
        ))}
      </div>
    </Card>
  );
}

// A mode's Games (docs/MODES.md "Games"): the ones to go back to, then the finished ones.
//   games  [{ key, href, name, line, when, open }], newest first
//   notices  { state, failed, onSet(on) }: the "your turn" notices (src/modes/turn-notices.ts)
export function GamesScreen({
  mode,
  games,
  playHref,
  notices = null,
}: {
  mode?: any;
  games?: any;
  playHref?: any;
  notices?: any;
}) {
  const open = games.filter((g: Record<string, any>) => g.open);
  const done = games.filter((g: Record<string, any>) => !g.open);
  const list = (rows: any[], title: any) =>
    rows.length ? (
      <section class="lk-games-part">
        <h2>{title}</h2>
        <ul>
          {rows.map((g: Record<string, any>) => (
            <li key={g.key}>
              <a
                class="lk-game"
                href={g.href || undefined}
                data-test="mode-game"
              >
                <span class="lk-game-words">
                  <b>{g.name}</b>
                  <span>{[g.line, g.when].filter(Boolean).join(" · ")}</span>
                </span>
                {g.open ? (
                  <span class="lk-game-go">{g.go ?? MODES_TEXT.resume}</span>
                ) : null}
              </a>
            </li>
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <section class="lk-games" data-test="mode-games">
      <PopTitle as="h1" size={44}>
        {MODES_TEXT.games}
      </PopTitle>
      {games.length ? (
        <>
          {list(open, MODES_TEXT.open)}
          {list(done, MODES_TEXT.done)}
        </>
      ) : (
        <div class="lk-games-none">
          <p>{MODES_TEXT.none(mode.name)}</p>
          <a class="lk-big lk-big-go lk-big-lg" href={playHref}>
            {mode.home?.go ?? MODES_TEXT.play}
          </a>
        </div>
      )}
      {notices?.state ? (
        <div class="lk-games-notices" data-test="mode-notices">
          <p role="status">
            {notices.failed
              ? MODES_TEXT.noticesFailed
              : (
                  {
                    on: MODES_TEXT.noticesOn,
                    off: MODES_TEXT.notices,
                    denied: MODES_TEXT.noticesDenied,
                  } as Record<string, any>
                )[notices.state]}
          </p>
          {notices.state === "denied" ? null : (
            <button
              type="button"
              class="lk-game-go"
              data-test="mode-notices-set"
              onClick={() => notices.onSet(notices.state !== "on")}
            >
              {notices.state === "on" ? MODES_TEXT.turnOff : MODES_TEXT.turnOn}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
